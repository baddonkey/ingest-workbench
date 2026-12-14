"""Package Handler checks are bound to the selected SIP version."""
import copy
import io
import zipfile
from unittest.mock import patch

from fastapi.testclient import TestClient

from app import main
from app.auth import Principal, principal
from app.sip_validation_checks import inspect_archive
from test_prepared_inputs import PreparedFixture


class SipValidationChecksTests(PreparedFixture):
    def test_saved_protection_period_clears_only_the_working_sip_finding(self):
        self.operation('checkpoint', name='Retain the initial metadata')
        frozen = self.freeze()['prepared_input']
        path = f"/api/transfers/{self.transfer['id']}/sips/{self.sip['id']}/validation-checks"
        reader = Principal('reader', 'archive-a', frozenset({'archive-reader'}))

        def protection(report):
            return next(check for check in report['checks'] if check['check'] == 'validationProtectionPeriod')

        with patch.object(main, 'service', self.service), patch.dict(main.app.dependency_overrides, {principal: lambda: reader}):
            with TestClient(main.app) as client:
                initial = client.get(path, params={'working': True})
                self.assertEqual(initial.status_code, 200)
                self.assertEqual(protection(initial.json())['errors'], 1)
                self.edit('ablieferung', 'schutzfristenkategorie', 'C3')
                partial = client.get(path, params={'working': True}).json()
                self.assertEqual(protection(partial)['findings'][0]['code'], 'validationMissingDuration')
                self.edit('ablieferung', 'schutzfrist', '20')
                before = self.current()
                working = client.get(path, params={'working': True})
                self.assertEqual(client.get(path, params={'working': True, 'prepared_id': frozen['id']}).status_code, 422)
                received = client.get(path)
                snapshot = client.get(path, params={'prepared_id': frozen['id']})
        self.assertEqual(working.status_code, 200)
        self.assertEqual(working.json()['working'], {
            'source_sha256': self.sip['sha256'], 'operation_id': self.document()['state']['head'],
        })
        self.assertEqual(working.json()['metadata_sha256'], self.document()['state']['metadata_sha256'])
        self.assertEqual(protection(working.json())['errors'], 0)
        self.assertEqual(protection(received.json())['errors'], 1)
        self.assertEqual(protection(snapshot.json())['errors'], 1)
        self.assertEqual(self.current(), before)

    def test_read_only_endpoint_compares_received_and_frozen_metadata(self):
        node, field = self.find_field('dossier', 'entstehungszeitraum')
        proposed = copy.deepcopy(field['values'])
        proposed[0]['children']['bis'][0]['children']['datum'][0]['text'] = 'keine Angabe'
        self.operation(node_id=node['id'], field_id=field['id'], before=field['values'], values=proposed)
        frozen = self.freeze()['prepared_input']
        self.operation('undo')

        before = self.current()
        path = f"/api/transfers/{self.transfer['id']}/sips/{self.sip['id']}/validation-checks"
        reader = Principal('reader', 'archive-a', frozenset({'archive-reader'}))
        with patch.object(main, 'service', self.service), patch.dict(main.app.dependency_overrides, {principal: lambda: reader}):
            with TestClient(main.app) as client:
                received = client.get(path)
                snapshot = client.get(path, params={'prepared_id': frozen['id']})
                self.assertEqual(client.get(path, params={'prepared_id': 'unrelated'}).status_code, 404)
        self.assertEqual(received.status_code, 200)
        self.assertEqual(snapshot.status_code, 200)
        self.assertEqual(snapshot.headers['cache-control'], 'no-store')
        source_report, frozen_report = received.json(), snapshot.json()
        self.assertEqual(source_report['input_sha256'], self.sip['sha256'])
        self.assertEqual(frozen_report['input_sha256'], frozen['sha256'])
        self.assertEqual(frozen_report['metadata_sha256'], frozen['metadata_sha256'])
        source_checks = {check['check']: check for check in source_report['checks']}
        frozen_checks = {check['check']: check for check in frozen_report['checks']}
        self.assertEqual(source_checks['validationOpenPeriod']['errors'], 0)
        self.assertEqual(frozen_checks['validationOpenPeriod']['errors'], 1)
        self.assertEqual(frozen_checks['validationOpenPeriod']['findings'][0]['node_id'], node['id'])
        self.assertFalse(frozen_checks['validationFolderNameLength']['assessed'])
        self.assertEqual(frozen_checks['validationChecksums']['errors'], 0)
        self.assertEqual(self.current(), before)

    def test_findings_include_structure_ranges_and_protection_fields(self):
        root = 'SIP_20261213_BAR_2026_7'
        metadata_path = root + '/header/metadata.xml'
        long_folder = root + '/content/' + 'x' * (180 - len(root + '/content/'))
        metadata = '''<paket xmlns="http://bar.admin.ch/arelda/v4">
          <ablieferung>
            <ablieferungsnummer>2026/7</ablieferungsnummer>
            <entstehungszeitraum><von><datum>2002-03-11</datum></von><bis><datum>2020</datum></bis></entstehungszeitraum>
            <ordnungssystem>
              <ordnungssystemposition id="parent">
                <nummer>A</nummer>
                <ordnungssystemposition id="child"><nummer>A</nummer></ordnungssystemposition>
                <dossier id="open">
                  <entstehungszeitraum><von><datum>2002</datum></von><bis><datum>keine Angabe</datum></bis></entstehungszeitraum>
                  <schutzfristenkategorie>BGA Art. 9</schutzfristenkategorie>
                </dossier>
                <dossier id="outside">
                  <entstehungszeitraum><von><datum>1999</datum></von><bis><datum>2002</datum></bis></entstehungszeitraum>
                </dossier>
                <dossier id="reversed">
                  <entstehungszeitraum><von><datum>2012</datum></von><bis><datum>2010</datum></bis></entstehungszeitraum>
                </dossier>
              </ordnungssystemposition>
            </ordnungssystem>
          </ablieferung>
          <inhaltsverzeichnis><ordner><name>content</name></ordner></inhaltsverzeichnis>
        </paket>'''
        stream = io.BytesIO()
        with zipfile.ZipFile(stream, 'w') as archive:
            archive.writestr(metadata_path, metadata)
            archive.writestr(root + '/unlisted.txt', b'')
            archive.writestr(root + '/content/Ordner ä/', b'')
            archive.writestr(long_folder + '/', b'')

        result = inspect_archive(stream.getvalue(), metadata_path, {})
        checks = {row['check']: row for row in result['checks']}
        self.assertEqual({name: row['errors'] for name, row in checks.items() if row['errors']}, {
            'validationOpenPeriod': 1, 'validationPositionNumber': 2, 'validationPositionDossiers': 1,
            'validationPathLength': 1, 'validationProtectionPeriod': 1, 'validationDisallowedFile': 1,
            'validationCharacterSet': 1, 'validationPeriod': 2, 'validationExtraFile': 1,
            'validationExtraFolder': 2,
        })
        self.assertEqual(checks['validationPathLength']['findings'][0]['object'], long_folder)
        self.assertEqual({f['code'] for f in checks['validationPeriod']['findings']},
                         {'validationPeriodOutsideParent', 'validationReversedPeriod'})
