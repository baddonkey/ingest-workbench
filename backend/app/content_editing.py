"""Retained payload changes; originals and prior content remain immutable."""
import base64
import binascii
import copy
import hashlib
import io
import unicodedata
import zipfile
from lxml import etree as ET
from . import editor_fields as fields
from .hierarchy_editing import ident
from .packages import MAX_EXPANDED, PackageError, inspect, members, sha, text, xml
from .sip_exports import member_manifest
from .json_codec import canonical
from .evidence_codec import Decoder, encode_zip

KIND = 'content-edit'
MAX_ADDED_FILES = 20
MAX_ADDED_BYTES = 64 * 1024 * 1024


def filename(value):
    if (not isinstance(value,str) or not value or len(value)>200 or value in ('.','..')
            or any(c in value for c in '/\\:') or any(ord(c)<32 for c in value)
            or unicodedata.normalize('NFC',value)!=value):
        raise PackageError('A content filename must be a safe NFC basename (200 characters maximum)')
    try:ET.Element('name').text=value
    except ValueError as error:raise PackageError('Filename contains characters forbidden in XML') from error
    return value


def source(value):
    if not isinstance(value,dict) or set(value)!={'filename','data_base64'}:
        raise PackageError('A replacement needs its original filename and exact bytes')
    filename(value['filename'])
    encoded=value['data_base64']
    if not isinstance(encoded,str) or len(encoded)>4*((MAX_EXPANDED+2)//3):
        raise PackageError('Replacement exceeds the package expanded-byte limit')
    try:
        data=base64.b64decode(encoded,validate=True)
    except (ValueError,binascii.Error) as error:
        raise PackageError('Replacement is not canonical base64') from error
    if len(data)>MAX_EXPANDED or base64.b64encode(data).decode()!=encoded:
        raise PackageError('Replacement is not bounded canonical base64')
    return data


def snapshots(records, source_sha256):
    current=source_sha256;result={}
    for record in records:
        before=current
        if record['kind']==KIND:
            current=record['changes']['content']['after_archive_sha256']
        elif record['kind'] in ('undo','redo','restore'):
            target=result.get(record['changes']['related_operation_id'])
            if target is None:raise PackageError('Content history has an unknown compensation target')
            current=target[0 if record['kind']=='undo' else 1]
        result[record['id']]=(before,current)
    return result


def current(records, source_sha256):
    versions=snapshots(records,source_sha256)
    return versions[records[-1]['id']][1] if records else source_sha256


def has_changes(blob, sip, records):
    if not any(r['kind']==KIND for r in records):return False
    before,old_comment=inventory(blob(sip['sha256']))
    after,new_comment=inventory(blob(current(records,sip['sha256'])))
    return ([e for e in before if e['path']!=sip['metadata_path']]
            !=[e for e in after if e['path']!=sip['metadata_path']] or old_comment!=new_comment)


def rewrite(archive_data, metadata_path, metadata, old_path=None, new_path=None, replacement=None, *, additions=None):
    members(archive_data)
    stream=io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(archive_data)) as original,zipfile.ZipFile(stream,'w') as result:
        result.comment=original.comment
        for entry in original.infolist():
            path=entry.orig_filename;content=original.read(entry)
            if path==metadata_path:content=metadata
            elif path==old_path and replacement is not None:content=replacement
            updated=copy.copy(entry)
            if path==old_path:updated.filename=updated.orig_filename=new_path
            result.writestr(updated,content)
        for path, data in (additions or {}).items():
            result.writestr(zipfile.ZipInfo(path), data, zipfile.ZIP_DEFLATED)
    data=stream.getvalue();members(data)
    return data


def prepared(blob, sip, records, metadata):
    data=blob(current(records,sip['sha256']))
    return data if members(data)[sip['metadata_path']]==metadata else rewrite(data,sip['metadata_path'],metadata)


def inventory(archive_data):
    contents=members(archive_data)
    with zipfile.ZipFile(io.BytesIO(archive_data)) as archive:
        return [{'path':e.orig_filename,'directory':e.is_dir(),
                 'sha256':sha(b'' if e.is_dir() else contents[e.orig_filename]),
                 'size':0 if e.is_dir() else len(contents[e.orig_filename])} for e in archive.infolist()],archive.comment


def lineage(source_data, prepared_data):
    before,old_comment=inventory(source_data);after,new_comment=inventory(prepared_data)
    old={e['path']:e for e in before};new={e['path']:e for e in after}
    return {'source_order':[e['path'] for e in before],'prepared_order':[e['path'] for e in after],
            'source_comment_sha256':sha(old_comment),'comment_sha256':sha(new_comment),
            'members':[{'path':path,'source':old.get(path),'prepared':new.get(path)}
                       for path in dict.fromkeys([*old,*new])]}


def inventory_path(sip, node):
    prefix=sip['metadata_path'].removesuffix('header/metadata.xml')
    folders=[text(parent,'name') for parent in node.iterancestors(fields.A+'ordner')]
    return prefix+'/'.join([*reversed(folders),text(node,'name')])


def payload_path(sip, node):
    prefix=sip['metadata_path'].removesuffix('header/metadata.xml')
    path=inventory_path(sip,node)
    return path if path.startswith(prefix+'content/') else None


def content_folders(root, sip, identities):
    content=sip['metadata_path'].removesuffix('header/metadata.xml')+'content'
    table=root.find(fields.A+'inhaltsverzeichnis')
    return {ident(folder,identities):(folder,path) for folder in table.iter(fields.A+'ordner')
            if (path:=inventory_path(sip,folder))==content or path.startswith(content+'/')}


def require_folder(root, sip, node_id, identities):
    folder=content_folders(root,sip,identities).get(node_id)
    if folder is None:
        raise PackageError('Select the content folder or one of its subfolders')
    return folder


def add_target(node, info):
    if node.tag not in {fields.A + kind for kind in ('dossier', 'mappe', 'dokument')}:
        return None
    if not any(parent.tag == fields.A+'dossier' for parent in [node, *node.iterancestors()]):
        return None
    node_type = fields.type_name(node, info)
    if info.element(node_type, 'dateiRef') is not None:
        return 'dateiRef'
    document = info.element(node_type, 'dokument')
    if document and info.element(document.type, 'dateiRef'):
        return 'dokument'
    return None


def append_ordered(parent, tag, info, **attributes):
    order = [item.name for item in info.elements(fields.type_name(parent, info))]
    later = set(order[order.index(tag)+1:])
    index = next((index for index, child in enumerate(parent)
                  if isinstance(child.tag, str) and ET.QName(child).localname in later), len(parent))
    child = ET.Element(fields.A+tag, **attributes)
    parent.insert(index, child)
    return child


def create_folder(archive_data, sip, schemas, request, root, identities):
    from .sip_validation_checks import NAME_CHARACTERS
    name=filename(request.get('content_name'))
    if set(name)-NAME_CHARACTERS or name!=name.strip() or name.endswith('.'):
        raise PackageError('Use a folder name without unsupported characters or trailing spaces or dots')
    if request.get('content_source') is not None:
        raise PackageError('Folder creation does not accept replacement bytes')
    parent,path=require_folder(root,sip,request['node_id'],identities)
    if any(text(child,'name').casefold()==name.casefold()
           for child in parent if child.tag in (fields.A+'ordner',fields.A+'datei')):
        raise PackageError('A file or folder with that name already exists here')
    info=fields.schema(schemas,sip)
    folder=append_ordered(parent,'ordner',info)
    append_ordered(folder,'name',info).text=name
    if info.element(fields.type_name(folder,info),'originalName'):
        append_ordered(folder,'originalName',info).text=name
    metadata=fields.validate(root,schemas,sip)
    folder_path=path+'/'+name+'/'
    archive=rewrite(archive_data,sip['metadata_path'],metadata,additions={folder_path:b''})
    inspect(archive,sip['profile'],schemas,allow_empty='draft_title' in sip)
    return {'content':{'action':'mkdir','node_id':request['node_id'],'folder_path':folder_path,
                       'before_archive_sha256':sha(archive_data),'after_archive_sha256':sha(archive)}},metadata,archive


def assignment_target(root, info, node_id, identities):
    node = next((element for element in root.iter()
                 if isinstance(element.tag,str) and add_target(element,info)
                 and ident(element,identities)==node_id),None)
    if node is None:
        raise PackageError('Select a file-bearing dossier, folder or document')
    return node


def assign(node, info, file_id, name, document_id):
    target = node
    if add_target(node,info)=='dokument':
        target = append_ordered(node,'dokument',info,id=document_id)
        append_ordered(target,'titel',info).text = name
        append_ordered(target,'erscheinungsform',info).text = 'digital'
    append_ordered(target,'dateiRef',info).text = file_id


def link(archive_data, sip, schemas, request, root, contents, identities):
    info = fields.schema(schemas,sip)
    target = assignment_target(root,info,request['node_id'],identities)
    file_node = next((node for node in root.iter(fields.A+'datei')
                      if ident(node,identities)==request.get('content_link_id')),None)
    path = payload_path(sip,file_node) if file_node is not None else None
    if path not in contents:
        raise PackageError('Select an existing payload file from Package contents')
    file_id = file_node.get('id')
    if any(file_id in (reference.text or '').split() for reference in target.iter(fields.A+'dateiRef')):
        raise PackageError('This file is already assigned under the selected object')
    name = text(file_node,'name')
    document_id = 'linked-'+request['request_id'].replace('-','')
    assign(target,info,file_id,name,document_id)
    metadata = fields.validate(root,schemas,sip)
    archive = rewrite(archive_data,sip['metadata_path'],metadata)
    inspect(archive,sip['profile'],schemas)
    return {'content':{'action':'link','node_id':request['node_id'],'file_node_id':request['content_link_id'],
                       'files':[{'path':path,'filename':name,'size':len(contents[path]),'sha256':sha(contents[path])}],
                       'before_archive_sha256':sha(archive_data),'after_archive_sha256':sha(archive)}},metadata,archive


def add(archive_data, sip, schemas, request, root, contents, identities):
    info = fields.schema(schemas, sip)
    node = assignment_target(root,info,request['node_id'],identities)
    sources = request.get('content_sources')
    if (not sources or len(sources)>MAX_ADDED_FILES or request.get('content_source') is not None
            or request.get('content_name') or not isinstance(sources, list)):
        raise PackageError('Select between 1 and 20 files to add')
    if sum(len(item['data_base64']) for item in sources)>4*((MAX_ADDED_BYTES+2)//3)+4*MAX_ADDED_FILES:
        raise PackageError('Combined file upload exceeds 64 MiB')
    uploads = [(item['filename'],source(item)) for item in sources]
    if sum(len(data) for _,data in uploads)>MAX_ADDED_BYTES:
        raise PackageError('Combined file upload exceeds 64 MiB')
    # Allocate stable paths and native IDs so preview and history replay yield the same edit.
    operation = request['request_id'].replace('-', '')
    folder_id=request.get('content_folder_id')
    if folder_id:
        subfolder,destination=require_folder(root,sip,folder_id,identities)
    else:
        table=root.find(fields.A+'inhaltsverzeichnis')
        folder=next((element for element in table.findall(fields.A+'ordner') if text(element,'name')=='content'),None)
        if folder is None:
            folder=append_ordered(table,'ordner',info)
            ET.SubElement(folder,fields.A+'name').text='content'
        subfolder=append_ordered(folder,'ordner',info)
        ET.SubElement(subfolder,fields.A+'name').text='added-'+operation
        destination=inventory_path(sip,subfolder)
    additions, files = {}, []
    for index, (name, data) in enumerate(uploads, 1):
        digest = sha(data)
        native_id = f'added-{operation}-{index}'
        path = destination+'/'+name
        if path in additions or path in contents:
            raise PackageError('Filename collides with another uploaded file')
        if any(text(child,'name').casefold()==name.casefold()
               for child in subfolder if child.tag in (fields.A+'ordner',fields.A+'datei')):
            raise PackageError('A file or folder with that name already exists here')
        entry = append_ordered(subfolder, 'datei', info, id=native_id)
        for tag, value in [('name',name),('originalName',name),('pruefalgorithmus','SHA-256'),('pruefsumme',digest)]:
            ET.SubElement(entry, fields.A+tag).text = value
        assign(node,info,native_id,name,native_id+'-document')
        additions[path] = data
        files.append({'path':path,'filename':name,'size':len(data),'sha256':digest})
    metadata = fields.validate(root,schemas,sip)
    data = rewrite(archive_data,sip['metadata_path'],metadata,additions=additions)
    inspect(data,sip['profile'],schemas)
    change={'action':'add','node_id':request['node_id'],'files':files,
            'before_archive_sha256':sha(archive_data),'after_archive_sha256':sha(data)}
    if folder_id:change['folder_id']=folder_id
    return {'content':change},metadata,data


def apply(archive_data, sip, schemas, request, identities=None):
    contents=members(archive_data);root=xml(contents[sip['metadata_path']])
    if request.get('content_action')=='add':
        return add(archive_data,sip,schemas,request,root,contents,identities)
    if request.get('content_sources'):
        raise PackageError('Only a file addition accepts multiple sources')
    if request.get('content_action')=='mkdir':
        return create_folder(archive_data,sip,schemas,request,root,identities)
    if request.get('content_action')=='link':
        if request.get('content_source') is not None or request.get('content_name'):
            raise PackageError('A logical assignment cannot change the file')
        return link(archive_data,sip,schemas,request,root,contents,identities)
    node=next((e for e in root.iter(fields.A+'datei') if ident(e)==request.get('node_id')),None)
    if node is None:raise PackageError('Unknown content file')
    path=payload_path(sip,node)
    if path not in contents:
        raise PackageError('Only retained payload files can be changed')
    action=request.get('content_action');new_path=path;replacement=None
    if action=='rename':
        if request.get('content_source') is not None:raise PackageError('A rename cannot include replacement bytes')
        name=filename(request.get('content_name'))
        if name==text(node,'name'):raise PackageError('No filename change to apply')
        if any(sibling is not node and sibling.tag in (fields.A+'ordner',fields.A+'datei')
               and unicodedata.normalize('NFC',text(sibling,'name')).casefold()==name.casefold()
               for sibling in node.getparent()):
            raise PackageError('Filename collides with an existing file or folder')
        new_path=path.rsplit('/',1)[0]+'/'+name
        node.find(fields.A+'name').text=name
    elif action=='replace':
        if request.get('content_name'):raise PackageError('Replacement cannot implicitly rename a file')
        replacement=source(request.get('content_source'))
        if replacement==contents[path]:raise PackageError('Replacement bytes are unchanged')
        algorithm={'MD5':'md5','SHA-1':'sha1','SHA-256':'sha256','SHA-512':'sha512'}.get(text(node,'pruefalgorithmus'))
        if algorithm is None:raise PackageError('Unsupported checksum algorithm')
        node.find(fields.A+'pruefsumme').text=hashlib.new(algorithm,replacement,usedforsecurity=False).hexdigest()
    else:raise PackageError('Unknown content-edit action')
    metadata=fields.validate(root,schemas,sip)
    data=rewrite(archive_data,sip['metadata_path'],metadata,path,new_path,replacement)
    report=inspect(data,sip['profile'],schemas)
    if report['schema_bundle_sha256']!=sip['schema_bundle_sha256']:
        raise PackageError('Content edit changed the trusted schema')
    after=contents[path] if replacement is None else replacement
    change={'action':action,'node_id':request['node_id'],'before_path':path,'after_path':new_path,
            'before_sha256':sha(contents[path]),'after_sha256':sha(after),
            'before_size':len(contents[path]),'after_size':len(after),
            'upload_filename':request['content_source']['filename'] if action=='replace' else None,
            'before_archive_sha256':sha(archive_data),'after_archive_sha256':sha(data)}
    return {'content':change},metadata,data


def verify(record, previous, blob, sip, schemas, identities=None):
    if record.get('version')!=9 or set(record['changes'])!={'content'}:
        raise PackageError('Unknown retained content-edit contract')
    change=record['changes']['content']
    before=blob(change['before_archive_sha256']);after=blob(change['after_archive_sha256'])
    if sha(before)!=change['before_archive_sha256'] or sha(after)!=change['after_archive_sha256']:
        raise PackageError('Content archive fixity mismatch')
    member_manifest(blob(previous),before,sip['metadata_path'])
    if members(before)[sip['metadata_path']]!=blob(record['before_metadata_sha256']):
        raise PackageError('Content edit metadata baseline mismatch')
    request={'node_id':change['node_id'],'content_action':change['action']}
    if change['action']=='rename':request['content_name']=change['after_path'].rsplit('/',1)[-1]
    if change['action']=='replace':
        request['content_source']={'filename':change['upload_filename'],
                                  'data_base64':base64.b64encode(members(after)[change['after_path']]).decode()}
    if change['action']=='add':
        files=members(after)
        request['request_id']=record['id']
        request['content_sources']=[{'filename':item['filename'],'data_base64':base64.b64encode(files[item['path']]).decode()}
                                    for item in change['files']]
        if 'folder_id' in change:request['content_folder_id']=change['folder_id']
    if change['action']=='mkdir':request['content_name']=change['folder_path'].rstrip('/').rsplit('/',1)[-1]
    if change['action']=='link':
        request.update(request_id=record['id'],content_link_id=change['file_node_id'])
    expected,metadata,rebuilt=apply(before,sip,schemas,request,identities)
    if ({k:v for k,v in expected['content'].items() if k!='after_archive_sha256'}
            !={k:v for k,v in change.items() if k!='after_archive_sha256'}
            or metadata!=blob(record['after_metadata_sha256']) or inventory(rebuilt)!=inventory(after)):
        raise PackageError('Retained content edit changed unapproved bytes, paths or metadata')


def evidence_sources(records, blob):
    digests=archive_digests(records)
    if not digests:return {}
    baseline=evidence_baseline(records,blob)
    result={}
    for digest in digests:
        path='content/'+digest
        if digest in baseline or path in result or path+'.zip-recipe.json' in result:continue
        data=blob(digest);encoded=encode_zip(data)
        if encoded is None:result[path]=data;continue
        recipe,contents=encoded
        result[path+'.zip-recipe.json']=canonical(recipe)
        for member,data in contents.items():
            path='content/'+member
            if member not in baseline and path+'.zip-recipe.json' not in result:result[path]=data
    return result


def archive_digests(records):
    return list(dict.fromkeys(r['changes']['content'][key] for r in records if r['kind']==KIND
                             for key in ('before_archive_sha256','after_archive_sha256')))


def evidence_baseline(records, blob):
    original=blob(records[0]['source_sha256'])
    result={sha(original):original}|{sha(data):data for data in members(original).values()}
    for r in records:
        for key in ('before_metadata_sha256','after_metadata_sha256'):result[r[key]]=blob(r[key])
    return result


def evidence_archives(records, payload):
    if not archive_digests(records):
        if any(path.startswith('content/') for path in payload):raise PackageError('Unexpected content evidence')
        return {}
    def metadata(digest):
        if digest==records[0]['source_sha256']:return payload['original.zip']
        return payload['versions/'+digest+'.xml']
    baseline=evidence_baseline(records,metadata)
    decoder=Decoder({'content/'+digest:data for digest,data in baseline.items()}|payload,'content/')
    archives={digest:decoder(digest) for digest in archive_digests(records)}
    if {p for p in payload if p.startswith('content/')}!=decoder.used & set(payload):
        raise PackageError('Unreferenced content evidence')
    return archives
