"""Optional, user-authorized handoff to the configured ingest bridge."""
import os
import secrets
import ssl
import time
from urllib.parse import urlsplit
from uuid import UUID, uuid4

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from .auth import Principal, require
from .store import Conflict

router = APIRouter()
_preview_key = secrets.token_bytes(32)
_limit = 8 * 1024 * 1024


class PreviewRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')
    archival_parent_id: UUID


class SubmitRequest(PreviewRequest):
    preview_token: str


def _url() -> str:
    value = os.getenv('INGEST_BRIDGE_URL', '').strip().rstrip('/')
    if not value:
        raise HTTPException(503, 'Ingest bridge is not configured')
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError as exc:
        raise HTTPException(503, 'Invalid ingest bridge URL') from exc
    if (parts.scheme not in ('http', 'https') or not parts.hostname or parts.username
            or parts.password or parts.query or parts.fragment or parts.path
            or (port is not None and not 1 <= port <= 65535)):
        raise HTTPException(503, 'Invalid ingest bridge URL')
    if parts.scheme == 'http' and parts.hostname not in ('localhost', '127.0.0.1', 'host.containers.internal', 'bridge'):
        raise HTTPException(503, 'Ingest bridge requires HTTPS outside local development')
    return value


def _call(method: str, path: str, authorization: str, *, data=None, files=None):
    submission = method == 'POST' and path == '/api/v1/ingests'
    uncertain = '; submission outcome may be unknown. Check the bridge before retrying.'
    verify = True
    ca_file = os.getenv('INGEST_BRIDGE_CA_FILE', '').strip()
    if ca_file:
        try:
            verify = ssl.create_default_context()
            verify.load_verify_locations(cafile=ca_file)
        except (OSError, ssl.SSLError) as exc:
            raise HTTPException(503, 'Invalid ingest bridge CA configuration') from exc
    try:
        with httpx.Client(timeout=120, follow_redirects=False, trust_env=False, verify=verify) as client:
            with client.stream(method, _url() + path, headers={'Authorization': authorization},
                               data=data, files=files) as response:
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > _limit:
                        raise HTTPException(502, 'Ingest bridge response exceeds limit' + (uncertain if submission else ''))
                status = response.status_code
        if status < 200 or status >= 300:
            detail = 'Ingest bridge request failed'
            try:
                parsed = httpx.Response(status, content=bytes(body)).json()
                if isinstance(parsed, dict) and isinstance(parsed.get('detail'), str):
                    detail = parsed['detail'][:1000]
            except ValueError:
                pass
            if submission and (status >= 500 or status < 400):
                detail += uncertain
            raise HTTPException(status if 400 <= status <= 599 else 502, detail)
        if status != (202 if submission else 200):
            raise HTTPException(502, 'Unexpected ingest bridge response status' + (uncertain if submission else ''))
        try:
            return httpx.Response(status, content=bytes(body)).json()
        except ValueError as exc:
            raise HTTPException(502, 'Invalid ingest bridge response' + (uncertain if submission else '')) from exc
    except httpx.RequestError as exc:
        detail = 'Ingest bridge unavailable'
        if submission:
            detail += uncertain
        raise HTTPException(503, detail) from exc


def _service():
    from .main import service
    return service


def _output(ident: str, output_id: str, user: Principal):
    transfer = _service().get(ident, user.tenant)
    output = next((item for item in transfer['outputs'] if item['id'] == output_id), None)
    if output is None:
        raise HTTPException(404, 'Output not found')
    if output.get('profile') != 'urn:ch-archive:aip-profile:5.0.0':
        raise HTTPException(422, 'The bridge requires a profile 5.0.0 candidate')
    return output


def _authorization(request: Request) -> str:
    value = request.headers.get('authorization')
    if not value:
        raise HTTPException(401, 'Bearer token required')
    return value


def _record(ident: str, user: Principal, kind: str, detail: dict, outcome: str):
    from .service import event
    service = _service()
    transfer = service.get(ident, user.tenant)
    if kind == 'bridge-submission-started' and any(
        entry['type'] == kind and entry['detail'].get('preview_id') == detail['preview_id']
        for entry in transfer['events']
    ):
        raise HTTPException(409, 'This preview was already submitted; check the bridge before retrying')
    revision = transfer['revision']
    event(transfer, kind, user.sub, detail, outcome)
    service.store.save(transfer, revision)


@router.get('/api/bridge/archival-parents')
def parents(request: Request, user: Principal = Depends(require('archive-operator'))):
    result = _call('GET', '/api/v1/ingest/archival-parents', _authorization(request))
    if not isinstance(result, list):
        raise HTTPException(502, 'Invalid ingest bridge parent list')
    return result


@router.get('/api/transfers/{ident}/outputs/{output_id}/bridge-jobs/{job_id}')
def job_status(ident: str, output_id: str, job_id: UUID, request: Request,
               user: Principal = Depends(require('archive-operator'))):
    _output(ident, output_id, user)
    transfer = _service().get(ident, user.tenant)
    if not any(
        entry['type'] == 'bridge-submission-result' and entry['outcome'] == 'success'
        and entry['detail'].get('output_id') == output_id
        and entry['detail'].get('job_id') == str(job_id)
        for entry in transfer['events']
    ):
        raise HTTPException(404, 'Bridge job not found for this candidate')
    result = _call('GET', f'/api/v1/ingests/{job_id}', _authorization(request))
    if (not isinstance(result, dict) or result.get('id') != str(job_id)
            or not isinstance(result.get('status'), str) or not result['status']):
        raise HTTPException(502, 'Invalid ingest bridge job status')
    return result


@router.post('/api/transfers/{ident}/outputs/{output_id}/bridge-preview')
def preview(ident: str, output_id: str, data: PreviewRequest, request: Request,
            user: Principal = Depends(require('archive-operator'))):
    output = _output(ident, output_id, user)
    package = _service().blob(output['sha256'])
    result = _call('POST', '/api/v1/ingests/preview', _authorization(request),
                   data={'archival_parent_id': str(data.archival_parent_id)},
                   files={'file': (f'AIP-candidate-{output_id}.zip', package, 'application/zip')})
    if (not isinstance(result, dict) or result.get('version_id') != output_id
            or not isinstance(result.get('archival_parent'), dict)
            or result['archival_parent'].get('id') != str(data.archival_parent_id)):
        raise HTTPException(502, 'Bridge preview does not match the candidate')
    token = jwt.encode({'sub': user.sub, 'tenant': user.tenant, 'transfer': ident,
                        'output': output_id, 'sha256': output['sha256'],
                        'parent': str(data.archival_parent_id), 'jti': str(uuid4()),
                        'exp': int(time.time()) + 600},
                       _preview_key, algorithm='HS256')
    return {'preview': result, 'preview_token': token}


@router.post('/api/transfers/{ident}/outputs/{output_id}/bridge-submit', status_code=202)
def submit(ident: str, output_id: str, data: SubmitRequest, request: Request,
           user: Principal = Depends(require('archive-operator'))):
    output = _output(ident, output_id, user)
    try:
        claims = jwt.decode(data.preview_token, _preview_key, algorithms=['HS256'],
                            options={'require': ['exp', 'sub', 'jti']})
    except jwt.PyJWTError as exc:
        raise HTTPException(409, 'Preview expired or invalid; preview again') from exc
    expected = {'sub': user.sub, 'tenant': user.tenant, 'transfer': ident, 'output': output_id,
                'sha256': output['sha256'], 'parent': str(data.archival_parent_id)}
    if any(claims.get(key) != value for key, value in expected.items()):
        raise HTTPException(409, 'Preview does not match this candidate and parent')
    _url()
    package = _service().blob(output['sha256'])
    authorization = _authorization(request)
    attempt = {'attempt_id': str(uuid4()), 'preview_id': claims['jti'],
               'output_id': output_id, 'sha256': output['sha256'],
               'archival_parent_id': str(data.archival_parent_id)}
    _record(ident, user, 'bridge-submission-started', attempt, 'pending')
    try:
        result = _call('POST', '/api/v1/ingests', authorization,
                       data={'archival_parent_id': str(data.archival_parent_id)},
                       files={'file': (f'AIP-candidate-{output_id}.zip', package, 'application/zip')})
        if (not isinstance(result, dict) or not isinstance(result.get('job'), dict)
                or not result['job'].get('id') or not isinstance(result.get('preview'), dict)
                or result['preview'].get('version_id') != output_id
                or not isinstance(result['preview'].get('archival_parent'), dict)
                or result['preview']['archival_parent'].get('id') != str(data.archival_parent_id)):
            raise HTTPException(502, 'Invalid bridge submission response; outcome may be unknown')
    except HTTPException as exc:
        outcome = 'uncertain' if exc.status_code >= 500 else 'failure'
        try:
            _record(ident, user, 'bridge-submission-result', {**attempt, 'http_status': exc.status_code}, outcome)
        except Conflict as record_error:
            raise HTTPException(503, 'Submission result could not be recorded; check the bridge before retrying') from record_error
        raise
    try:
        _record(ident, user, 'bridge-submission-result',
                {**attempt, 'job_id': result['job']['id'], 'status': result['job'].get('status'),
                 'reused': result.get('reused')}, 'success')
    except Conflict as exc:
        raise HTTPException(503, 'Submission result could not be recorded; check the bridge before retrying') from exc
    return result
