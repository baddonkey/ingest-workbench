"""Package Handler checks over received, working and frozen SIP versions."""
import io
import re
import string
import zipfile
from collections import defaultdict
from datetime import date

from . import content_editing as content
from .editor_fields import A, current_identities, identity_path, object_title
from .package_handler import key
from .packages import MAX_XML, PackageError, inspect, sha, text, xml
from .prepared_inputs import find
from .working_metadata import baseline, history, sip_for

MAX_DETAILS = 100
MAX_BAR_BYTES = 8_000_000_000
BAR_PATH_LIMIT = 180
NAME_CHARACTERS = frozenset(string.ascii_letters + string.digits + ' !#$%()+,-.=@[]{}~_')
PERIOD_FIELDS = ('entstehungszeitraum', 'anwendungszeitraum', 'existenzzeitraum')
CHECKS = (
    'validationOpenPeriod', 'validationFolderNameLength', 'validationPositionNumber',
    'validationPositionDossiers', 'validationPackageSize', 'validationPathLength',
    'validationChecksums', 'validationSipName', 'validationProtectionPeriod',
    'validationDisallowedFile', 'validationCharacterSet', 'validationPeriod',
    'validationExtraFile', 'validationExtraFolder',
    'validationZipSafety', 'validationSchema', 'validationInventory', 'validationReferences',
)
BAR_CHECKS = {
    'validationOpenPeriod', 'validationPackageSize', 'validationPathLength',
    'validationSipName', 'validationProtectionPeriod',
}


def directory_paths(files, explicit):
    directories = set(explicit)
    for path in files | explicit:
        parent = path.rpartition('/')[0]
        while parent and parent not in directories:
            directories.add(parent)
            parent = parent.rpartition('/')[0]
    return directories


def inventory_paths(root, prefix):
    inventory = root.find(A + 'inhaltsverzeichnis')
    parents = {inventory: prefix.rstrip('/')}
    entries = {}
    for element in inventory.iterdescendants(A + 'ordner', A + 'datei'):
        parent = parents[element.getparent()]
        path = (parent + '/' if parent else '') + text(element, 'name')
        entries[path] = element
        if element.tag == A + 'ordner':
            parents[element] = path
    return entries


def sip_name_matches(name, submission_number):
    if submission_number and re.fullmatch(r'[0-9]{4}/[0-9]+', submission_number) is None:
        return False
    match = re.fullmatch(r'SIP_([0-9]{8})_([^/]+)', name)
    if match is None:
        return False
    try:
        date.fromisoformat(match[1])
    except ValueError:
        return False
    number = re.escape(submission_number.replace('/', '_')) if submission_number else r'[0-9]{4}_[0-9]+'
    return re.fullmatch(r'.+_' + number + r'(?:_.+)?', match[2]) is not None


def inspect_structure(root, files, directories, size, metadata_path, add):
    prefix = metadata_path.removesuffix('header/metadata.xml')
    package_name = prefix.rstrip('/')
    submission = root.find(A + 'ablieferung')
    number = text(submission, 'ablieferungsnummer').strip()
    listed = inventory_paths(root, prefix)

    if size > MAX_BAR_BYTES:
        add('validationPackageSize', 'validationPackageTooLarge', size, element=root)
    if not sip_name_matches(package_name, number):
        add('validationSipName', 'validationSipNameInvalid', package_name, element=root)

    for path in sorted(files | directories):
        element = listed.get(path)
        if len(path) >= BAR_PATH_LIMIT:
            add('validationPathLength', 'validationPathTooLong', len(path), element=element, path=path)
        if set(path.rsplit('/', 1)[-1]) - NAME_CHARACTERS:
            add('validationCharacterSet', 'validationCharactersInvalid', element=element, path=path)
        if path.startswith(prefix) and '/' not in path[len(prefix):]:
            if path not in {prefix + 'header', prefix + 'content'} or path in files:
                add('validationDisallowedFile', 'validationTopLevelEntry', element=element, path=path)

    for path in sorted(files - listed.keys() - {metadata_path}):
        add('validationExtraFile', 'validationFileNotListed', path=path)
    structural = {package_name, prefix + 'header', prefix + 'header/xsd', prefix + 'content'}
    for path in sorted(directories - listed.keys() - structural):
        add('validationExtraFolder', 'validationFolderNotListed', path=path)


def inspect_classification(root, add):
    for scheme in root.iter(A + 'ordnungssystem'):
        by_number = defaultdict(list)
        for position in scheme.iter(A + 'ordnungssystemposition'):
            number = text(position, 'nummer').strip()
            if number:
                by_number[number].append(position)
            if position.find(A + 'ordnungssystemposition') is not None and position.find(A + 'dossier') is not None:
                add('validationPositionDossiers', 'validationMixedPosition', element=position)
        for number, positions in by_number.items():
            if len(positions) > 1:
                for position in positions:
                    add('validationPositionNumber', 'validationDuplicatePosition', number, element=position)


def date_bounds(value):
    match = re.fullmatch(r'(-?[0-9]{4,})(?:-([0-9]{2})-([0-9]{2}))?(?:Z|[+-][0-9]{2}:[0-9]{2})?', value)
    if match is None:
        return None
    year = int(match[1])
    if match[2]:
        point = (year, int(match[2]), int(match[3]))
        return point, point
    return (year, 1, 1), (year, 12, 31)


def inspect_periods(root, add):
    creation_periods = {}
    for element in root.iter(A + 'provenienz', A + 'ablieferung', A + 'ordnungssystem', A + 'dossier', A + 'dokument'):
        for field in PERIOD_FIELDS:
            period = element.find(A + field)
            if period is None:
                continue
            start, end = (' '.join(period.findtext(A + bound + '/' + A + 'datum', '').split())
                          for bound in ('von', 'bis'))
            bounds = date_bounds(start), date_bounds(end)
            lower, upper = bounds
            value = f'{start} – {end}'
            if field == 'entstehungszeitraum' and element.tag == A + 'dossier' and end == 'keine Angabe':
                add('validationOpenPeriod', 'validationUnknownEnd', value, element=element)
            if lower and upper and lower[0] > upper[1]:
                add('validationPeriod', 'validationReversedPeriod', value, element=element)
            elif field == 'entstehungszeitraum':
                parent = next((creation_periods[p] for p in element.iterancestors() if p in creation_periods), None)
                if parent and element.tag in (A + 'dossier', A + 'dokument'):
                    parent_lower, parent_upper, parent_value = parent
                    # A year-only bound can denote any day in that year.
                    if any(bound and ((parent_lower and bound[1] < parent_lower[0])
                                      or (parent_upper and bound[0] > parent_upper[1])) for bound in bounds):
                        add('validationPeriod', 'validationPeriodOutsideParent', value,
                            element=element, reference=parent_value)
                if lower or upper:
                    creation_periods[element] = lower, upper, value


def inspect_protection_periods(root, add):
    submission = root.find(A + 'ablieferung')
    entries = set()
    for element in submission.iter(A + 'ablieferung', A + 'ordnungssystemposition', A + 'dossier'):
        category = text(element, 'schutzfristenkategorie').strip()
        duration = text(element, 'schutzfrist').strip()
        if category or duration:
            entries.add(element)
            if not (category and duration):
                add('validationProtectionPeriod',
                    'validationMissingDuration' if category else 'validationMissingCategory',
                    category or duration, element=element)
    if not entries:
        add('validationProtectionPeriod', 'validationMissingProtectionPeriod', element=submission)
        return
    owners = dict.fromkeys(next(ref.iterancestors(A + 'dossier'), None) for ref in submission.iter(A + 'dateiRef'))
    for dossier in owners:
        # Ancestors may supply a pair. A partial pair already has its own finding.
        if dossier is not None and dossier not in entries and not any(ancestor in entries for ancestor in dossier.iterancestors()):
            add('validationProtectionPeriod', 'validationMissingProtectionPeriod', element=dossier)


def inspect_archive(data, metadata_path, identities):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive, archive.open(metadata_path) as source:
            metadata = source.read(MAX_XML + 1)
            entries = archive.infolist()
    except (KeyError, zipfile.BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise PackageError('Cannot read selected SIP for validation checks') from exc
    root = xml(metadata)
    checks = {
        name: {'check': name, 'bar': name in BAR_CHECKS, 'assessed': name != 'validationFolderNameLength',
               'errors': 0, 'findings': []}
        for name in CHECKS
    }

    def add(check, code, value='', *, element=None, path='', reference=''):
        result = checks[check]
        result['errors'] += 1
        if len(result['findings']) < MAX_DETAILS:
            title = path or (object_title(element) if element is not None else '')
            node_id = key('logical', identity_path(element, identities=identities)) if element is not None else None
            result['findings'].append({'code': code, 'object': title[:1200], 'node_id': node_id,
                                       'value': str(value)[:1200], 'reference': reference[:1200]})

    files = {entry.orig_filename for entry in entries if not entry.is_dir()}
    explicit = {entry.orig_filename.rstrip('/') for entry in entries if entry.is_dir()}
    directories = directory_paths(files, explicit)
    inspect_structure(root, files, directories, sum(entry.file_size for entry in entries), metadata_path, add)
    inspect_classification(root, add)
    inspect_periods(root, add)
    inspect_protection_periods(root, add)
    # Callers validate ZIP safety, XSD, checksums, inventory and references.
    return {'metadata_sha256': sha(metadata), 'checks': list(checks.values())}


def artifact_checks(service, ident, tenant, sip_id, prepared_id, *, working=False):
    if working and prepared_id is not None:
        raise PackageError('Select either the working SIP or a frozen SIP')
    body = service.get(ident, tenant)
    sip = sip_for(body, sip_id)
    if working:
        _, metadata, state = baseline(service, body, sip)
        records = history(body, sip_id)
        archive = content.prepared(service.blob, sip, records, metadata)
        verified = inspect(archive, sip['profile'], service.schemas)
        if verified['schema_bundle_sha256'] != sip['schema_bundle_sha256']:
            raise PackageError('Trusted schema bundle changed since receipt')
        report = inspect_archive(archive, sip['metadata_path'], current_identities(records))
        return {**report, 'sip_id': sip_id, 'prepared_id': None, 'input_sha256': verified['sha256'],
                'working': {'source_sha256': sip['sha256'], 'operation_id': state['head']}}

    selected = sip
    identities = {}
    if prepared_id is not None:
        selected = find(body, sip_id, prepared_id)
        records = history(body, sip_id)
        index = next(i for i, record in enumerate(records) if record['id'] == selected['operation_id'])
        identities = current_identities(records[:index + 1])
    report = inspect_archive(service.blob(selected['sha256']), selected['metadata_path'], identities)
    return {**report, 'sip_id': sip_id, 'prepared_id': prepared_id, 'input_sha256': selected['sha256']}
