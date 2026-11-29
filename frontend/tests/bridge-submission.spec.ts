import {test,expect} from '@playwright/test';
import {existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';

test('bridge preview is required before explicit candidate submission',async({page})=>{
  test.skip(!process.env['ARCHIVE_UI_BUILT'],'Uses the built UI and entirely simulated services');
  const assets=resolve('dist','workbench','browser'),files=new Set(readdirSync(assets));
  const cors={'access-control-allow-origin':'http://localhost:4200','access-control-allow-credentials':'true','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
  const parent='dce01406-e226-4e88-9a7f-d8ebcbb05d35',output='7a5a188a-39e8-455a-a499-d977fdd3101d';
  const transfer={id:'transfer',title:'Test transfer',state:'AIP_CANDIDATE',revision:0,sips:[],events:[] as {type:string;outcome:string;detail:{output_id:string;job_id:string;status:string;reused:boolean}}[],plan:null,outputs:[{id:output,label:'Test candidate',status:'CANDIDATE',files:1,size:1,sha256:'0'.repeat(64)}]};
  let nonce:string|null=null,submissions=0,statusReads=0,failStatus=false,returnProcessing=false;
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
    if(url.origin==='http://localhost:4200'){
      const name=path.slice(1)||'index.html',file=resolve(assets,name);
      if(files.has(name)&&existsSync(file)){const contentType=name.endsWith('.html')?'text/html':name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':'image/svg+xml';await route.fulfill({path:file,contentType});return;}
    }
    if(url.origin==='http://localhost:8080'&&path.endsWith('/auth')){
      nonce=url.searchParams.get('nonce');const redirect=new URL(url.searchParams.get('redirect_uri')!);
      redirect.hash=new URLSearchParams({state:url.searchParams.get('state')!,code:'test-code'}).toString();
      await route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(redirect.href)+')</script>'});return;
    }
    if(url.origin==='http://localhost:8080'&&path.endsWith('/token')){
      const jwt=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url'),now=Math.floor(Date.now()/1000);
      const token=jwt({alg:'none'})+'.'+jwt({iat:now,exp:now+3600,preferred_username:'operator',sub:'test',nonce})+'.x';
      await route.fulfill({headers:cors,json:{access_token:token,id_token:token,refresh_token:token,token_type:'Bearer',expires_in:3600}});return;
    }
    if(url.origin==='http://localhost:8000'){
      if(method==='OPTIONS'){await route.fulfill({status:204,headers:cors});return;}
      let result:unknown;
      if(path==='/api/public-config')result={keycloak_url:'http://localhost:8080',realm:'ingest-workbench',client_id:'archive-workbench'};
      else if(path==='/api/transfer-pages')result={items:[transfer],total:1,matched:1,next_offset:null};
      else if(path==='/api/transfers/transfer')result=transfer;
      else if(path==='/api/bridge/archival-parents')result=[{id:parent,reference_code:'A.1',title:{en:'Records'},level_of_description:'fonds'}];
      else if(path.endsWith('/bridge-preview')){expect(route.request().postDataJSON().archival_parent_id).toBe(parent);result={preview:{label:'Reviewed candidate'},preview_token:'proof'};}
      else if(path.endsWith('/bridge-submit')){
        submissions++;expect(route.request().postDataJSON()).toEqual({archival_parent_id:parent,preview_token:'proof'});
        transfer.events.push({type:'bridge-submission-result',outcome:'success',detail:{output_id:output,job_id:'job-1',status:'queued',reused:false}});
        result={job:{id:'job-1',status:'queued'},reused:false};
      }
      else if(path.endsWith('/bridge-jobs/job-1')){
        statusReads++;
        if(failStatus){await route.fulfill({status:503,headers:cors,json:{detail:'Bridge unavailable'}});return;}
        result={id:'job-1',status:statusReads===1 || returnProcessing?'processing':'completed',created_records:8,uploaded_objects:27};
      }
      else throw new Error('Unexpected request: '+method+' '+path);
      await route.fulfill({headers:cors,json:result});return;
    }
    await route.abort();
  });
  page.on('dialog',dialog=>dialog.accept());
  await page.goto('/');
  await page.getByRole('button',{name:'Test transfer'}).click();
  await page.getByRole('button',{name:'AIP candidates'}).click();
  await page.getByRole('button',{name:'Submit via ingest bridge'}).click();
  await expect(page.getByRole('button',{name:'Preview submission'})).toBeDisabled();
  await page.getByLabel('Archival parent').selectOption(parent);
  expect(submissions).toBe(0);
  await page.getByRole('button',{name:'Preview submission'}).click();
  await expect(page.getByText('Reviewed candidate')).toBeVisible();
  expect(submissions).toBe(0);
  await page.getByRole('button',{name:'Submit candidate',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('processing');
  await expect(page.getByRole('status')).toContainText('completed',{timeout:15000});
  await expect(page.getByRole('status')).toContainText('8 records, 27 objects');
  failStatus=true;
  await page.getByRole('button',{name:'Refresh job status'}).click();
  await expect(page.getByRole('alert')).toContainText('Bridge unavailable');
  await expect(page.getByRole('status')).toContainText('completed');
  failStatus=false;
  returnProcessing=true;
  await page.getByRole('button',{name:'Refresh job status'}).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('processing');
  await page.getByRole('button',{name:'Packages',exact:true}).click();
  const readsBeforeLeaving=statusReads;
  await page.waitForTimeout(5500);
  expect(statusReads).toBe(readsBeforeLeaving);
  returnProcessing=false;
  await page.getByRole('button',{name:'AIP candidates'}).click();
  await page.getByRole('button',{name:'Submit via ingest bridge'}).click();
  await expect(page.getByRole('status')).toContainText('completed');
  expect(submissions).toBe(1);
});
