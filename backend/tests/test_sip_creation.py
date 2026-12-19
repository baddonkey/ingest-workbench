import tempfile
import unittest
from base64 import b64encode
from pathlib import Path
from uuid import uuid4

from app import candidate_workflow, content_editing, prepared_inputs, prepared_review, working_metadata as working
from app.packages import PROFILES, PackageError, inspect, members, sha
from app.service import Service
from app.sip_creation import package
from app.store import Conflict


ROOT = Path(__file__).resolve().parents[2]


class SipCreationTests(unittest.TestCase):
    def test_created_sip_is_valid_for_every_supported_profile(self):
        with tempfile.TemporaryDirectory() as temporary:
            service = Service(Path(temporary), ROOT / 'schemas')
            for profile in PROFILES:
                for kind in ('GEVER', 'FILES'):
                    with self.subTest(profile=profile, kind=kind):
                        self.exercise_draft(service, profile, kind)

    def test_frozen_draft_can_be_used_to_build_a_candidate(self):
        with tempfile.TemporaryDirectory() as temporary:
            service = Service(Path(temporary), ROOT / 'schemas')
            service.require_independent_review = False
            ident, frozen = self.exercise_draft(service, '1.3.0', 'GEVER')
            current = service.get(ident, 'tenant')
            plan = candidate_workflow.plan(service, ident, 'tenant', 'operator', current['revision'],
                'New records', 'Prepare saved SIP', [{'sip_id':frozen['sip_id'],'prepared_id':frozen['id']}])
            candidate = service.build(ident, 'tenant', 'operator', plan['revision'])
            self.assertTrue(candidate['outputs'][0]['conformance']['structural_valid'])

    def test_assign_existing_file_preserves_one_physical_copy(self):
        with tempfile.TemporaryDirectory() as temporary:
            service = Service(Path(temporary),ROOT/'schemas')
            ident, frozen = self.exercise_draft(service,'1.3.0','GEVER')
            sid = frozen['sip_id']
            before = working.workspace(service,ident,'tenant',sid)
            target = next(node for node in before['nodes'] if node['kind']=='dokument' and node['title']=='second.pdf')
            file_id = next(node_id for node_id,file in before['content_files'].items() if file['path'].endswith('/first.txt'))
            request = dict(request_id=str(uuid4()), revision=before['revision'], source_sha256=before['source_sha256'],
                           base_operation_id=before['state']['head'],kind='content-edit',reason='Assign existing record',
                           node_id=target['id'],content_action='link',content_link_id=file_id)
            result = working.command(service,ident,'tenant','operator',sid,request)
            after = working.workspace(service,ident,'tenant',sid)
            self.assertEqual(after['content_files'],before['content_files'])
            archive = working.artifact(service,ident,'tenant',sid,result['operation']['id'],'archive')
            report = inspect(archive,'1.3.0',service.schemas)
            native_id = next(file_id for file_id,file in report['files'].items() if file['path'].endswith('/first.txt'))
            self.assertEqual(sum(ref['file_id']==native_id for ref in report['references']),2)
            body = service.get(ident,'tenant')
            working.validate_retained(body,service.blob,service.schemas)
            with self.assertRaisesRegex(PackageError,'already assigned'):
                working.command(service,ident,'tenant','operator',sid,{**request,'request_id':str(uuid4()),
                    'revision':after['revision'],'base_operation_id':after['state']['head']})
            linked = prepared_inputs.create(service,ident,'tenant','operator',sid,dict(
                request_id=str(uuid4()),revision=after['revision'],source_sha256=after['source_sha256'],
                operation_id=after['state']['head'],reason='Freeze logical assignment'))['prepared_input']
            self.assertEqual(members(service.blob(linked['sha256'])),members(archive))

    def exercise_draft(self, service, profile, kind):
        archive = package(profile, kind, 'New SIP', 'Submitting Office', '')
        with self.assertRaisesRegex(PackageError, 'No payload files'):
            inspect(archive, profile, service.schemas)
        self.assertEqual([path.partition('/')[2] for path in members(archive)], ['header/metadata.xml'])
        tenant, actor = 'tenant', 'operator'
        transfer = service.create('Transfer', tenant, actor)
        ident = transfer['id']
        transfer = service.upload(ident, tenant, actor, 0, profile, archive, draft_title='New SIP')
        sip = transfer['sips'][0]
        sid = sip['id']
        workspace = working.workspace(service, ident, tenant, sid)
        destination = next(node['id'] for node in workspace['nodes'] if node['kind']=='dossier')
        self.assertIn(destination, workspace['content_add_targets'])
        self.assertFalse(workspace['content_files'])
        with self.assertRaisesRegex(Conflict, 'validated frozen version'):
            prepared_review.inputs(service, transfer, [{'sip_id':sid,'prepared_id':None}])
        files = {'first.txt': b'First record', 'second.pdf': b'Second record'}
        request = dict(request_id=str(uuid4()), revision=transfer['revision'], source_sha256=sip['sha256'],
                       base_operation_id=None, kind='content-edit', reason='Add records', node_id=destination,
                       content_action='add', content_sources=[
                           {'filename': name, 'data_base64': b64encode(data).decode()} for name,data in files.items()])
        with self.assertRaisesRegex(PackageError, 'safe NFC basename'):
            working.command(service, ident, tenant, actor, sid, {
                **request,'content_sources':[{'filename':'../record.txt','data_base64':'YQ=='}]})
        preview, _, _ = content_editing.apply(archive,sip,service.schemas,request)
        self.assertEqual(service.get(ident,tenant)['revision'], transfer['revision'])
        result = working.command(service, ident, tenant, actor, sid, request)
        self.assertEqual(result['operation']['changes'],preview)
        self.assertTrue(working.command(service, ident, tenant, actor, sid, request)['replayed'])
        with self.assertRaises(Conflict):
            working.command(service, ident, tenant, actor, sid, {**request,'request_id':str(uuid4())})
        current = working.workspace(service, ident, tenant, sid)
        self.assertEqual({file['sha256'] for file in current['content_files'].values()},
                         {sha(data) for data in files.values()})
        frozen = prepared_inputs.create(service, ident, tenant, actor, sid, dict(
            request_id=str(uuid4()), revision=result['revision'], source_sha256=sip['sha256'],
            operation_id=result['operation']['id'], reason='Validate and freeze'))['prepared_input']
        exported = members(service.blob(frozen['sha256']))
        self.assertEqual({path.rsplit('/',1)[-1]: data for path,data in exported.items()
                          if '/content/' in path}, files)
        self.assertEqual(service.blob(sip['sha256']), archive)
        return ident, frozen


if __name__ == '__main__':
    unittest.main()
