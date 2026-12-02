import os,tempfile,unittest
from unittest.mock import patch
from uuid import uuid4
from pathlib import Path
from fastapi.testclient import TestClient
from fastapi import HTTPException
import httpx
from app.auth import principal, Principal
from app.service import Service, put
from app import main
ROOT=Path(__file__).resolve().parents[2]

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.original=main.service;main.service=Service(Path(self.temp.name),ROOT/'schemas')
        self.bridge_env=patch.dict(os.environ,{'INGEST_BRIDGE_URL':'http://bridge:8000'});self.bridge_env.start()
        self.client=TestClient(main.app)
    def tearDown(self):
        main.app.dependency_overrides.clear();main.service=self.original;self.bridge_env.stop();self.temp.cleanup()
    def user(self,name,tenant='demo',roles=('archive-reader','archive-operator')):
        main.app.dependency_overrides[principal]=lambda:Principal(name,tenant,frozenset(roles))
    def test_auth_required(self):self.assertEqual(self.client.get('/api/transfers').status_code,401)
    def test_retired_delivery_routes_are_not_exposed(self):
        routes=main.app.openapi()['paths']
        self.assertFalse(any('delivery-operations' in path or 'crosswalk-exports' in path or path=='/api/delivery/policy' for path in routes))
        from importlib.util import find_spec
        self.assertIsNone(find_spec('app.delivery'))
        self.assertIsNone(find_spec('app.delivery_worker'))
    def test_roles_and_tenant(self):
        self.user('reader',roles=('archive-reader',));self.assertEqual(self.client.post('/api/transfers',json={'title':'x'}).status_code,403)
        self.user('operator');t=self.client.post('/api/transfers',json={'title':'x'}).json()
        self.user('operator','other');self.assertEqual(self.client.get('/api/transfers/'+t['id']).status_code,404)
    def test_paged_transfers_filter_sort_and_tenant(self):
        self.user('operator')
        for i in range(105):main.service.create(f'Transfer {i:03}','demo','operator')
        main.service.create('Special 100% Ä','demo','operator')
        main.service.create('Other tenant','other','operator')
        results=[]
        for offset in range(0,106,20):
            page=self.client.get('/api/transfer-pages',params={'sort':'title','direction':'ascending','offset':offset,'limit':20}).json()
            self.assertEqual((page['total'],page['matched']),(106,106))
            results.extend(t['title'] for t in page['items'])
            self.assertEqual(page['next_offset'],offset+20 if offset+20<106 else None)
        self.assertEqual(len(results),106);self.assertEqual(len(set(results)),106)
        self.assertEqual(results[0],'Special 100% Ä');self.assertEqual(results[-1],'Transfer 104')
        page=self.client.get('/api/transfer-pages',params={'q':'100% ä'}).json()
        self.assertEqual((page['total'],page['matched'],page['items'][0]['title']),(106,1,'Special 100% Ä'))
        self.assertEqual(self.client.get('/api/transfer-pages',params={'q':'received'}).json()['matched'],106)
        self.assertEqual(self.client.get('/api/transfer-pages',params={'limit':101}).status_code,422)
        self.assertEqual(self.client.get('/api/transfer-pages',params={'sort':'invalid'}).status_code,422)
        self.user('reader','other',roles=('archive-reader',))
        page=self.client.get('/api/transfer-pages').json()
        self.assertEqual((page['total'],page['matched'],page['items'][0]['title']),(1,1,'Other tenant'))
    def test_paged_transfer_sort_columns(self):
        self.user('operator')
        alpha=main.service.create('Alpha','demo','operator')
        beta=main.service.create('Beta','demo','operator')
        alpha['state']='INSPECTED';alpha['sips']=[{},{}];main.service.store.save(alpha,0)
        main.service.store.save(alpha,1)
        beta['sips']=[{}];main.service.store.save(beta,0)
        for column,first in [('title','Alpha'),('state','Alpha'),('sips','Beta'),('revision','Beta')]:
            with self.subTest(column=column):
                params={'sort':column,'direction':'ascending','limit':1}
                self.assertEqual(self.client.get('/api/transfer-pages',params=params).json()['items'][0]['title'],first)
                params['direction']='descending'
                self.assertNotEqual(self.client.get('/api/transfer-pages',params=params).json()['items'][0]['title'],first)
    def test_finalization_is_closed(self):
        self.user('reviewer',roles=('archive-reader','archive-operator','archive-approver'))
        t=self.client.post('/api/transfers',json={'title':'x'}).json()
        self.assertEqual(self.client.post('/api/transfers/'+t['id']+'/finalize',json={'revision':0}).status_code,409)
    def test_invalid_profile_is_audited(self):
        self.user('operator');t=self.client.post('/api/transfers',json={'title':'x'}).json()
        with (ROOT/'fixtures/reference-1.3.zip').open('rb') as f:
            result=self.client.post('/api/transfers/'+t['id']+'/sips',data={'profile':'1.1','revision':'0'},files={'file':('reference.zip',f,'application/zip')})
        self.assertEqual(result.status_code,422)
        t=self.client.get('/api/transfers/'+t['id']).json();self.assertEqual(t['revision'],1);self.assertEqual(t['events'][-1]['outcome'],'failure')
    def test_bridge_preview_binds_candidate_parent_and_user_before_submission(self):
        self.user('operator')
        transfer=main.service.create('Bridge', 'demo', 'operator')
        output_id=str(uuid4());parent=str(uuid4());other_parent=str(uuid4())
        digest=put(main.service.data,b'candidate')
        transfer['outputs']=[{'id':output_id,'sha256':digest,'profile':'urn:ch-archive:aip-profile:5.0.0'}]
        main.service.store.save(transfer,0)
        path=f"/api/transfers/{transfer['id']}/outputs/{output_id}/bridge"
        headers={'Authorization':'Bearer test-token'}
        preview={'version_id':output_id,'archival_parent':{'id':parent}}
        with patch('app.bridge._call',return_value=preview) as call:
            response=self.client.post(path+'-preview',json={'archival_parent_id':parent},headers=headers)
            self.assertEqual(response.status_code,200)
            self.assertEqual(call.call_args.kwargs['files']['file'][1],b'candidate')
            token=response.json()['preview_token']
        with patch('app.bridge._call',return_value={'preview':preview,'job':{'id':str(uuid4()),'status':'queued'},'reused':False}) as call:
            bad=self.client.post(path+'-submit',json={'archival_parent_id':other_parent,'preview_token':token},headers=headers)
            self.assertEqual(bad.status_code,409);call.assert_not_called()
            self.user('different')
            bad=self.client.post(path+'-submit',json={'archival_parent_id':parent,'preview_token':token},headers=headers)
            self.assertEqual(bad.status_code,409);call.assert_not_called()
            self.user('operator')
            result=self.client.post(path+'-submit',json={'archival_parent_id':parent,'preview_token':token},headers=headers)
            self.assertEqual(result.status_code,202);self.assertEqual(result.json()['job']['status'],'queued')
            events=main.service.get(transfer['id'],'demo')['events']
            self.assertEqual([item['type'] for item in events[-2:]],['bridge-submission-started','bridge-submission-result'])
            self.assertEqual(events[-1]['detail']['job_id'],result.json()['job']['id'])
            call.reset_mock()
            replay=self.client.post(path+'-submit',json={'archival_parent_id':parent,'preview_token':token},headers=headers)
            self.assertEqual(replay.status_code,409);call.assert_not_called()
    def test_bridge_enforces_roles_tenant_and_matching_preview(self):
        self.user('operator')
        transfer=main.service.create('Bridge', 'demo', 'operator')
        output_id=str(uuid4());parent=str(uuid4())
        digest=put(main.service.data,b'candidate')
        transfer['outputs']=[{'id':output_id,'sha256':digest,'profile':'urn:ch-archive:aip-profile:5.0.0'}]
        main.service.store.save(transfer,0)
        path=f"/api/transfers/{transfer['id']}/outputs/{output_id}/bridge-preview"
        headers={'Authorization':'Bearer test-token'}
        self.user('reader',roles=('archive-reader',))
        self.assertEqual(self.client.post(path,json={'archival_parent_id':parent},headers=headers).status_code,403)
        self.user('operator','other')
        self.assertEqual(self.client.post(path,json={'archival_parent_id':parent},headers=headers).status_code,404)
        self.user('operator')
        with patch('app.bridge._call',return_value={'version_id':output_id,'archival_parent':{'id':str(uuid4())}}):
            self.assertEqual(self.client.post(path,json={'archival_parent_id':parent},headers=headers).status_code,502)
    def test_bridge_uncertain_submission_is_recorded_and_cannot_replay_preview(self):
        self.user('operator')
        transfer=main.service.create('Bridge', 'demo', 'operator')
        output_id=str(uuid4());parent=str(uuid4());digest=put(main.service.data,b'candidate')
        transfer['outputs']=[{'id':output_id,'sha256':digest,'profile':'urn:ch-archive:aip-profile:5.0.0'}]
        main.service.store.save(transfer,0)
        path=f"/api/transfers/{transfer['id']}/outputs/{output_id}/bridge"
        headers={'Authorization':'Bearer test-token'}
        with patch('app.bridge._call',return_value={'version_id':output_id,'archival_parent':{'id':parent}}):
            token=self.client.post(path+'-preview',json={'archival_parent_id':parent},headers=headers).json()['preview_token']
        with patch('app.bridge._call',side_effect=HTTPException(503,'Submission outcome may be unknown')) as call:
            data={'archival_parent_id':parent,'preview_token':token}
            self.assertEqual(self.client.post(path+'-submit',json=data,headers=headers).status_code,503)
            self.assertEqual(main.service.get(transfer['id'],'demo')['events'][-1]['outcome'],'uncertain')
            self.assertEqual(self.client.post(path+'-submit',json=data,headers=headers).status_code,409)
            self.assertEqual(call.call_count,1)
    def test_bridge_job_status_requires_recorded_candidate_and_forwards_user(self):
        from app.service import event
        self.user('operator')
        transfer=main.service.create('Bridge', 'demo', 'operator')
        output_id=str(uuid4());other_output=str(uuid4());job_id=str(uuid4())
        transfer['outputs']=[{'id':output_id,'profile':'urn:ch-archive:aip-profile:5.0.0'},
                             {'id':other_output,'profile':'urn:ch-archive:aip-profile:5.0.0'}]
        event(transfer,'bridge-submission-result','operator',{'output_id':output_id,'job_id':job_id},'success')
        main.service.store.save(transfer,0)
        path=f"/api/transfers/{transfer['id']}/outputs/{output_id}/bridge-jobs/{job_id}"
        headers={'Authorization':'Bearer test-token'}
        with patch('app.bridge._call',return_value={'id':job_id,'status':'completed','created_records':8}) as call:
            response=self.client.get(path,headers=headers)
            self.assertEqual(response.status_code,200);self.assertEqual(response.json()['created_records'],8)
            call.assert_called_once_with('GET',f'/api/v1/ingests/{job_id}','Bearer test-token')
            call.reset_mock()
            self.assertEqual(self.client.get(path.replace(output_id,other_output),headers=headers).status_code,404)
            self.assertEqual(self.client.get(path.replace(job_id,str(uuid4())),headers=headers).status_code,404)
            self.user('reader',roles=('archive-reader',))
            self.assertEqual(self.client.get(path,headers=headers).status_code,403)
            self.user('operator','other')
            self.assertEqual(self.client.get(path,headers=headers).status_code,404)
            call.assert_not_called()
        self.user('operator')
        with patch('app.bridge._call',return_value={'id':str(uuid4()),'status':'completed'}):
            self.assertEqual(self.client.get(path,headers=headers).status_code,502)
        with patch('app.bridge._call',side_effect=HTTPException(503,'Ingest bridge unavailable')):
            self.assertEqual(self.client.get(path,headers=headers).status_code,503)
    def test_bridge_transport_forwards_bearer_and_multipart_without_redirects(self):
        from app.bridge import _call
        requests=[]
        def handler(request):
            requests.append(request)
            self.assertEqual(request.headers['authorization'],'Bearer user-token')
            self.assertIn(b'name="archival_parent_id"',request.read())
            self.assertIn(b'candidate-bytes',request.content)
            return httpx.Response(202,json={'job':{'id':'job'}})
        client=httpx.Client
        transport=httpx.MockTransport(handler)
        with patch.dict(os.environ,{'INGEST_BRIDGE_URL':'http://bridge:8000'}), \
             patch('app.bridge.httpx.Client',side_effect=lambda **kw:client(transport=transport,**kw)) as factory:
            result=_call('POST','/api/v1/ingests','Bearer user-token',data={'archival_parent_id':str(uuid4())},
                         files={'file':('candidate.zip',b'candidate-bytes','application/zip')})
        self.assertEqual(result['job']['id'],'job')
        self.assertFalse(factory.call_args.kwargs['follow_redirects'])
        self.assertFalse(factory.call_args.kwargs['trust_env'])
        self.assertEqual(str(requests[0].url),'http://bridge:8000/api/v1/ingests')

    def test_bridge_transport_uses_configured_ca_and_rejects_missing_ca(self):
        from app.bridge import _call
        import ssl
        context=ssl.create_default_context()
        client=httpx.Client
        transport=httpx.MockTransport(lambda request:httpx.Response(200,json=[]))
        with patch.dict(os.environ,{'INGEST_BRIDGE_CA_FILE':'/trusted/bridge-ca.pem'}), \
             patch('app.bridge.ssl.create_default_context') as create_context, \
             patch('app.bridge.httpx.Client',side_effect=lambda **kw:client(transport=transport,**kw)) as factory:
            create_context.return_value=context
            with patch.object(context,'load_verify_locations') as load:
                self.assertEqual(_call('GET','/api/v1/ingest/archival-parents','Bearer token'),[])
                load.assert_called_once_with(cafile='/trusted/bridge-ca.pem')
            self.assertIs(factory.call_args.kwargs['verify'],context)
        with patch.dict(os.environ,{'INGEST_BRIDGE_CA_FILE':str(Path(self.temp.name)/'missing.pem')}):
            with self.assertRaises(HTTPException) as error:
                _call('GET','/api/v1/ingest/archival-parents','Bearer token')
            self.assertEqual(error.exception.status_code,503)
            self.assertEqual(error.exception.detail,'Invalid ingest bridge CA configuration')

if __name__=='__main__':unittest.main()
