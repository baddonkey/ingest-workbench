"""Creation of a minimal, editable eCH-0160 SIP."""
from __future__ import annotations

import io
import zipfile
from datetime import date
from uuid import uuid4

from lxml import etree as ET

from .packages import NS, PROFILES, PackageError

XSI = 'http://www.w3.org/2001/XMLSchema-instance'


def _tag(name: str) -> str:
    return '{' + NS['a'] + '}' + name


def package(profile: str, kind: str, title: str, organisation: str, creator: str) -> bytes:
    """Create an XSD-valid starting point with no fabricated payload."""
    schema_version = PROFILES[profile]
    title, organisation, creator = (value.strip() for value in (title, organisation, creator))
    if not title or not organisation:
        raise PackageError('A SIP title and submitting organisation are required')
    position_id = 'position-' + uuid4().hex
    dossier_id = 'dossier-' + uuid4().hex
    today = date.today()
    prefix = f'SIP_{today:%Y%m%d}_Workbench_{today:%Y}_{uuid4().int % 10**10}/'
    root = ET.Element(
        _tag('paket'),
        nsmap={None: NS['a'], 'xsi': XSI},
        attrib={'schemaVersion': schema_version, '{' + XSI + '}type': 'paketSIP'},
    )
    ET.SubElement(root, _tag('paketTyp')).text = 'SIP'

    index = ET.SubElement(root, _tag('inhaltsverzeichnis'))
    content = ET.SubElement(index, _tag('ordner'))
    ET.SubElement(content, _tag('name')).text = 'content'
    delivery = ET.SubElement(root, _tag('ablieferung'), attrib={'{' + XSI + '}type': f'ablieferung{kind.title()}SIP'})
    ET.SubElement(delivery, _tag('ablieferungstyp')).text = kind
    ET.SubElement(delivery, _tag('ablieferndeStelle')).text = organisation
    provenance = ET.SubElement(delivery, _tag('provenienz'))
    ET.SubElement(provenance, _tag('aktenbildnerName')).text = creator or organisation
    if kind == 'GEVER':
        ET.SubElement(provenance, _tag('registratur')).text = ''
    classification = ET.SubElement(delivery, _tag('ordnungssystem'))
    ET.SubElement(classification, _tag('name')).text = title
    position = ET.SubElement(classification, _tag('ordnungssystemposition'), id=position_id)
    if kind == 'GEVER':
        ET.SubElement(position, _tag('nummer')).text = '1'
    ET.SubElement(position, _tag('titel')).text = title
    dossier = ET.SubElement(position, _tag('dossier'), id=dossier_id)
    ET.SubElement(dossier, _tag('titel')).text = title
    period = ET.SubElement(dossier, _tag('entstehungszeitraum'))
    for bound in ('von', 'bis'):
        point = ET.SubElement(period, _tag(bound))
        ET.SubElement(point, _tag('datum')).text = 'keine Angabe'
    if kind == 'GEVER':
        ET.SubElement(dossier, _tag('aktenzeichen')).text = ''

    metadata = ET.tostring(root, encoding='UTF-8', xml_declaration=True)
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(prefix+'header/metadata.xml', metadata)
        archive.writestr(prefix+'content/', b'')
    return output.getvalue()
