import {test,expect} from '@playwright/test';
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

test.use({actionTimeout:20_000});

test('saved protection-period edits refresh working validation findings',async({page})=>{
  const submissions:string[]=[];
  let kostEnabled=false;
  let workingInputSha256='';
  page.on('request',request=>{
    if(request.method()==='POST' && /\/(kost-validations|prepared-inputs)$/.test(request.url()))submissions.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill('operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill('operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  await page.getByRole('textbox',{name:'New transfer title'}).fill('Working validation '+randomUUID());
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));
  const uploaded=page.waitForResponse(response=>response.url().endsWith('/sips') && response.request().method()==='POST' && response.ok());
  await page.getByRole('button',{name:'Inspect & add SIP'}).click();
  const transfer=await (await uploaded).json();
  const sip=transfer.sips[0];
  const base='/api/transfers/'+transfer.id+'/sips/'+sip.id;
  let workingVersion={source_sha256:sip.sha256,operation_id:null as string|null,legacy_draft_id:null};
  const workingRuns:{id:string;input_sha256:string;working:typeof workingVersion;report_sha256:string;state:string;result:string;created:number}[]=[];
  await page.route('**'+base+'/kost-validations**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(request.method()==='POST'){
      const run={id:randomUUID(),input_sha256:workingInputSha256,working:request.postDataJSON().working,
        report_sha256:'c'.repeat(64),state:'COMPLETE',result:'valid',created:Date.now()/1000};
      workingRuns.unshift(run);
      await route.fulfill({status:202,json:run});
      return;
    }
    if(url.pathname.endsWith('/findings')){
      const run=workingRuns.find(item=>item.id===url.pathname.split('/').at(-2))!;
      await route.fulfill({json:{...run,run_id:run.id,prepared_id:null,available:true,reported_result:'valid',
        entries:[{id:'sip-result',scope:'package',path:null,reported_path:'',mapping:'package',
          check:'KOST working SIP',format_version:'',outcome:'valid',findings:[]}]}});
      return;
    }
    if(url.pathname.endsWith('/runs')){
      await route.fulfill({json:{runs:url.searchParams.has('working')?workingRuns:[],next:null}});
      return;
    }
    const latest=workingRuns.find(run=>run.working.operation_id===workingVersion.operation_id) ?? null;
    await route.fulfill({json:{enabled:kostEnabled,targets:[
      {target_id:'received',prepared_id:null,input_sha256:sip.sha256,label:'Received SIP',latest:null},
      {target_id:'working',prepared_id:null,input_sha256:latest?.input_sha256 ?? null,label:'Working version',working:workingVersion,latest},
    ]}});
  });
  await expect(page.getByText('Internal checks passed',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();

  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  const openValidation=editor.locator('.editor-type-tabs').getByRole('button',{name:'Validation',exact:true});
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  const help=editor.getByRole('region',{name:'Validation help',exact:true});
  const internalFindings=help.getByRole('region',{name:'Internal findings',exact:true});
  const workingKostTable=help.getByRole('region',{name:'KOST findings',exact:true}).getByRole('table');
  const artifact=validation.getByRole('combobox',{name:'Validated artifact'});
  const protection=validation.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Protection period',exact:true})});
  const findings=protection.getByRole('button',{name:'Validation findings · Protection period',exact:true});
  await openValidation.click();
  await expect(artifact).toHaveValue('received');
  await findings.click();
  await expect(help).toContainText('Protection period · Received SIP');
  await help.locator('tbody .metadata-search-link').first().click();

  await editor.getByRole('textbox',{name:'Closure category',exact:true}).fill('C3');
  await editor.getByRole('textbox',{name:'Closure period',exact:true}).fill('20');
  await editor.locator('.reference-toolbar').getByRole('button',{name:'Save',exact:true}).click();
  const dialog=editor.getByRole('dialog',{name:'Save metadata changes',exact:true});
  await dialog.getByRole('textbox',{name:'Editing context / reason',exact:true}).fill('Record the reviewed protection period.');
  const edited=page.waitForResponse(response=>response.url().endsWith(base+'/preparation/commands') && response.ok());
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  workingVersion={...workingVersion,operation_id:(await (await edited).json()).operation.id};
  await expect(internalFindings).toContainText('Protection period · Working version');
  await expect(internalFindings.getByRole('status')).toHaveText('No findings.');

  await openValidation.click();
  await expect(artifact).toHaveValue('working');
  const checks=validation.getByRole('combobox',{name:'Checks to run',exact:true});
  await expect(checks).toHaveValue('internal');
  await expect(checks.locator('option[value="kost"]')).toBeDisabled();
  await expect(checks.locator('option[value="both"]')).toBeDisabled();
  const rechecked=page.waitForResponse(response=>response.url().endsWith('/validation-checks?working=true') && response.ok());
  await validation.getByRole('button',{name:'Run checks',exact:true}).click();
  workingInputSha256=(await (await rechecked).json()).input_sha256;
  await expect(protection.getByRole('cell').nth(1)).toHaveText('0');
  const runSelector=validation.getByRole('combobox',{name:'Validation run',exact:true});
  await expect(runSelector).toBeVisible();
  await expect(runSelector).toBeEnabled();
  await expect(runSelector.locator('option:checked')).toHaveText('Latest run');
  await artifact.selectOption('received');
  await expect(runSelector).toBeEnabled();
  await expect(runSelector.locator('option:checked')).toHaveText('Latest run');
  await expect(findings).toHaveText('1');
  expect(submissions).toEqual([]);

  kostEnabled=true;
  await artifact.selectOption('working');
  await expect(checks.locator('option[value="kost"]')).toBeEnabled();
  await checks.selectOption('kost');
  const rerun=page.waitForRequest(request=>request.url().endsWith(base+'/kost-validations') && request.method()==='POST');
  const runChecks=validation.getByRole('button',{name:'Run checks',exact:true});
  await runChecks.click();
  expect((await rerun).postDataJSON()).toMatchObject({working:workingVersion});
  await expect(artifact).toHaveValue('working');
  await expect(workingKostTable).toContainText('KOST working SIP');
  await expect(internalFindings).toBeVisible();

  await checks.selectOption('both');
  const combinedInternal=page.waitForResponse(response=>response.url().endsWith('/validation-checks?working=true') && response.ok());
  const combinedKost=page.waitForRequest(request=>request.url().endsWith(base+'/kost-validations') && request.method()==='POST');
  await runChecks.click();
  expect((await combinedKost).postDataJSON()).toMatchObject({working:workingVersion});
  await combinedInternal;
  await expect(validation.getByRole('rowheader',{name:'KOST working SIP'})).toBeVisible();
  expect(submissions.map(url=>new URL(url).pathname)).toEqual([base+'/kost-validations',base+'/kost-validations']);

  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Overview',exact:true}).click();
  await editor.getByRole('textbox',{name:'Closure period',exact:true}).fill('30');
  const editedAgain=page.waitForResponse(response=>response.url().endsWith(base+'/preparation/commands') && response.ok());
  await editor.locator('.reference-toolbar').getByRole('button',{name:'Save',exact:true}).click();
  workingVersion={...workingVersion,operation_id:(await (await editedAgain).json()).operation.id};
  await openValidation.click();
  await expect(runSelector).toHaveValue('latest');
  const overview=validation.getByRole('region',{name:'Validation overview',exact:true});
  await expect(overview.getByRole('status')).toHaveText('Not run');
  const previousRun=workingRuns[0].id;
  await expect(runSelector.locator(`option[value="${previousRun}"]`)).toContainText('Previous working version');
  await runSelector.selectOption(previousRun);
  await expect(overview.getByText('KOST · Previous working version')).toBeVisible();
  await expect(overview.getByRole('rowheader',{name:'KOST working SIP'})).toBeVisible();
  await expect(help.getByText('KOST · Previous working version')).toBeVisible();
  await expect(internalFindings.getByText('Working version',{exact:true})).toBeVisible();
});

test('inline validation freezes unchanged input, binds findings and hands the exact snapshot to arrangement',async({page})=>{
  const api=process.env['ARCHIVE_BROWSER_API']||'http://localhost:8000';
  let token='';
  page.on('response',async response=>{if(response.url().endsWith('/protocol/openid-connect/token')&&response.ok())token=(await response.json()).access_token;});
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill('operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill('operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  const title='Validation handoff '+randomUUID();
  await page.getByRole('textbox',{name:'New transfer title'}).fill(title);
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));
  await page.getByRole('button',{name:'Inspect & add SIP'}).click();
  await expect(page.getByText('Internal checks passed',{exact:true})).toBeVisible();
  async function get(path:string){const response=await fetch(api+path,{headers:{Authorization:'Bearer '+token}});expect(response.ok).toBeTruthy();return response.json();}
  const transfer=(await get('/api/transfers')).find((t:{title:string})=>t.title===title);
  const sip=transfer.sips[0],base='/api/transfers/'+transfer.id+'/sips/'+sip.id;
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  const workflow=editor.getByRole('region',{name:'SIP Snapshot',exact:true});
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  const help=editor.getByRole('region',{name:'Validation help',exact:true});
  const tabs=editor.locator('.editor-type-tabs');
  const openValidation=tabs.getByRole('button',{name:'Validation',exact:true});
  const artifact=validation.getByRole('combobox',{name:'Validated artifact'});
  await openValidation.click();
  await expect(artifact).toHaveValue('received');
  await expect(help.getByRole('combobox',{name:'Validated artifact'})).toHaveCount(0);
  await validation.getByRole('button',{name:'Freeze & validate',exact:true}).click();
  await expect(workflow.getByRole('textbox',{name:'Snapshot reason',exact:true})).toBeFocused();
  await expect(workflow).toContainText('Unchanged submission; ready to freeze without an edit.');
  await expect(editor.locator('.prepared-versions')).toHaveCount(0);
  const freeze=workflow.getByRole('button',{name:'Freeze & validate',exact:true});
  await expect(freeze).toBeDisabled();
  await expect(workflow).toContainText('Enter a reason for this snapshot.');
  await workflow.getByRole('textbox',{name:'Snapshot reason',exact:true}).fill('Retain unchanged submission for arrangement.');
  await expect(freeze).toBeEnabled();
  await page.route('**'+base+'/prepared-inputs',route=>route.fulfill({status:422,json:{detail:'Internal package checks failed for test'}}),{times:1});
  await freeze.click();await expect(editor.getByRole('alert')).toContainText('Internal package checks failed for test');
  await expect(workflow.locator('.prepared-version')).toHaveCount(0);
  await page.route('**'+base+'/prepared-inputs',async route=>{
    const response=await route.fetch();expect(response.ok()).toBeTruthy();await route.abort('failed');
  },{times:1});
  await freeze.click();
  await expect(editor.getByRole('alert')).toContainText('Failed to fetch',{timeout:30_000});
  await expect(workflow.locator('.prepared-version')).toHaveCount(0);
  const replay=page.waitForResponse(r=>r.url().endsWith(base+'/prepared-inputs')&&r.ok());
  await freeze.click();
  const result=await (await replay).json();expect(result.replayed).toBeTruthy();
  const first=result.prepared_input;
  const card=workflow.locator('[data-prepared-id="'+first.id+'"]');
  await expect(card).toContainText('Internal checks passed:',{timeout:30_000});
  await expect(freeze).toBeDisabled();
  const firstLabel='Snapshot 1 · '+first.id.slice(0,8);
  await expect(help.locator('.selected-snapshot')).toContainText(first.reason);
  await expect(help.getByText(firstLabel,{exact:true})).toHaveAttribute('title','SHA-256 · '+first.sha256);
  await expect(help.getByRole('table',{name:'Validation findings'})).toContainText('The protection category and duration are missing.');
  await openValidation.click();
  await expect(artifact).toHaveValue(first.id);
  await expect(artifact.locator('option:checked')).toHaveText(firstLabel);
  const checks=editor.getByRole('region',{name:'Validation overview',exact:true}).locator('.internal-validation-check');
  await expect(checks).toHaveCount(18);
  await expect(checks.filter({hasText:'File checksums'}).getByRole('cell')).toHaveText(['—','0','0','—','Internal']);
  await checks.getByRole('button',{name:'Validation findings · Protection period',exact:true}).click();
  await expect(help).toContainText('Protection period · '+firstLabel);
  await expect(help.getByRole('table',{name:'Validation findings'})).toContainText('The protection category and duration are missing.');
  await help.getByRole('button',{name:'All findings',exact:true}).click();
  await tabs.getByRole('button',{name:'SIP Snapshot',exact:true}).click();
  await expect(card.locator('.snapshot-label')).toHaveText(firstLabel);
  await expect(card.locator('.snapshot-selection')).toHaveText('Shown in Validation help');
  for(const [name,digest] of [['Download prepared SIP',first.sha256],['Download METS/PREMIS evidence',first.evidence_sha256]]){
    const download=page.waitForEvent('download');await card.getByRole('button',{name,exact:true}).click();
    expect(createHash('sha256').update(readFileSync((await (await download).path())!)).digest('hex')).toBe(digest);
  }
  const doc=await get(base+'/preparation');
  expect(doc.history).toHaveLength(1);expect(doc.history[0].kind).toBe('checkpoint');
  expect(doc.prepared_inputs).toHaveLength(1);
  let serviceState='disabled';
  await page.route('**'+base+'/kost-validations',async route=>{
    if(serviceState==='unavailable'){await route.fulfill({status:503,json:{detail:'Validator unavailable for test'}});return;}
    await route.fulfill({json:{enabled:serviceState!=='disabled',advisory:true,targets:[
      {target_id:first.id,prepared_id:first.id,label:'Frozen test version',input_sha256:first.sha256,
        latest:serviceState==='disabled'?null:{id:randomUUID(),state:serviceState==='uncertain'?'SUBMISSION_UNKNOWN':serviceState==='invalid'?'COMPLETE':'QUEUED',
          result:serviceState==='invalid'?'invalid':null,errors:[],created:Date.now()/1000,report_sha256:null}},
    ]}});
  });
  const inspect=card.getByRole('button',{name:'Inspect this version’s results',exact:true});
  await inspect.click();await expect(card.locator('.external-status')).toContainText('Service not configured; not assessed');
  serviceState='queued';await inspect.click();await expect(card.locator('.external-status')).toContainText('Queued');
  serviceState='invalid';await inspect.click();await expect(card.locator('.external-status')).toContainText('Invalid');
  serviceState='uncertain';await inspect.click();await expect(card.locator('.external-status')).toContainText('Submission uncertain');
  serviceState='unavailable';await inspect.click();await expect(card.locator('.external-status')).toContainText('Status unavailable');
  await openValidation.click();
  await expect(artifact).toHaveValue(first.id);
  await expect(help.locator('.selected-snapshot')).toContainText(first.reason);
  await tabs.getByRole('button',{name:'SIP Snapshot',exact:true}).click();
  await expect(card.getByRole('button',{name:'Use this version for AIP candidate',exact:true})).toBeEnabled();
  serviceState='disabled';await inspect.click();await expect(card.locator('.external-status')).toContainText('not assessed');
  await card.getByRole('button',{name:'Use this version for AIP candidate',exact:true}).click();
  const mapping=page.getByRole('region',{name:'Frozen input arrangement and review'});
  await expect(mapping.locator('[data-input-sip="'+sip.id+'"]')).toHaveValue(first.id);
  await expect(mapping.locator('.selected-binding')).toContainText(first.sha256);
  await mapping.getByRole('textbox',{name:'Reason for restructuring',exact:true}).fill('Use selected frozen version; external results remain advisory.');
  await mapping.getByRole('button',{name:'Save candidate inputs',exact:true}).click();
  await expect(mapping.getByRole('button',{name:'Build AIP candidate',exact:true})).toBeVisible();
  await page.reload();await page.locator('button.transfer').filter({hasText:title}).click();
  await page.getByRole('button',{name:'Create AIP candidate',exact:true}).click();
  await expect(mapping.locator('[data-input-sip="'+sip.id+'"]')).toHaveValue(first.id);
  const retained=await get('/api/transfers/'+transfer.id);
  expect(retained.plan.inputs[0].prepared_id).toBe(first.id);expect(retained.approval).toBeUndefined();expect(retained.sips[0]).toEqual(sip);
});

test('working changes require a successor and historical snapshots stay inspectable without enabling handoff',async({page})=>{
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill('operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill('operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  const title='Successor validation '+randomUUID();
  await page.getByRole('textbox',{name:'New transfer title'}).fill(title);await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));
  await page.getByRole('button',{name:'Inspect & add SIP'}).click();await expect(page.getByText('Internal checks passed',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  const workflow=editor.getByRole('region',{name:'SIP Snapshot',exact:true});
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  const help=editor.getByRole('region',{name:'Validation help',exact:true});
  const tabs=editor.locator('.editor-type-tabs');
  const openValidation=tabs.getByRole('button',{name:'Validation',exact:true});
  const openSnapshot=tabs.getByRole('button',{name:'SIP Snapshot',exact:true});
  const openOverview=tabs.getByRole('button',{name:'Overview',exact:true});
  await openSnapshot.click();await workflow.getByRole('textbox',{name:'Snapshot reason',exact:true}).fill('Retain sample version.');
  const freeze=workflow.getByRole('button',{name:'Freeze & validate',exact:true});
  await freeze.click();await expect(workflow.locator('.prepared-version')).toHaveCount(1,{timeout:30_000});
  await openOverview.click();
  await editor.getByRole('textbox',{name:'Submitting organisation',exact:true}).fill('Prepared sample organisation');
  await openSnapshot.click();
  await expect(freeze).toBeDisabled();await expect(workflow).toContainText('Save or discard pending proposals first.');
  await expect(workflow.getByRole('button',{name:'Use this version for AIP candidate',exact:true})).toBeDisabled();
  await workflow.getByRole('button',{name:'Save',exact:true}).click();
  await expect(freeze).toBeEnabled();
  await expect(workflow).toContainText('Saved changes since the last snapshot.');
  await workflow.getByRole('textbox',{name:'Snapshot reason',exact:true}).fill('Retain successor version.');
  await freeze.click();
  await expect(workflow.locator('.prepared-version')).toHaveCount(2,{timeout:30_000});
  await expect(help.locator('.selected-snapshot')).toContainText('Retain successor version.');
  await expect(workflow.locator('.previous-versions')).not.toHaveAttribute('open','');
  await workflow.locator('.previous-versions>summary').click();
  await expect(workflow.getByText('Previous working state',{exact:true})).toBeVisible();
  const historical=workflow.locator('.previous-versions .prepared-version');
  await expect(historical.getByRole('button',{name:'Use this version for AIP candidate',exact:true})).toBeDisabled();
  await historical.getByRole('button',{name:'Inspect this version’s results',exact:true}).click();
  const historicalId=await historical.getAttribute('data-prepared-id');
  const artifact=validation.getByRole('combobox',{name:'Validated artifact'}),latest=workflow.locator('.prepared-version').first();
  const latestId=await latest.getAttribute('data-prepared-id');
  const historicalLabel='Snapshot 1 · '+historicalId!.slice(0,8);
  await expect(historical.locator('.snapshot-label')).toHaveText(historicalLabel);
  await expect(historical.locator('.snapshot-selection')).toHaveText('Shown in Validation help');
  await expect(latest.locator('.snapshot-selection')).toContainText('showing a different artifact');
  await expect(help.locator('.selected-snapshot')).toContainText('Retain sample version.');
  await openValidation.click();
  await expect(artifact).toHaveValue(historicalId!);
  await expect(artifact.locator('option:checked')).toHaveText(historicalLabel);
  await editor.locator('.tool-tabs').getByRole('button',{name:'Sample',exact:true}).click();
  await editor.locator('.tool-tabs').getByRole('button',{name:'Validation help',exact:true}).click();
  await expect(artifact).toHaveValue(historicalId!);
  await artifact.selectOption('received');
  await expect(help.locator('.selected-snapshot')).toHaveCount(0);
  await expect(help.getByText('Received SIP',{exact:true})).toBeVisible();
  await editor.locator('.tool-tabs').getByRole('button',{name:'Sample',exact:true}).click();
  await editor.locator('.tool-tabs').getByRole('button',{name:'Validation help',exact:true}).click();
  await openSnapshot.click();
  await expect(workflow.getByText('Shown in Validation help',{exact:true})).toHaveCount(0);
  await openValidation.click();
  await expect(artifact).toHaveValue('received');
  await artifact.selectOption(historicalId!);
  await expect(help.locator('.selected-snapshot')).toContainText('Retain sample version.');
  await artifact.selectOption(latestId!);
  await expect(help.locator('.selected-snapshot')).toContainText('Retain successor version.');
  await editor.locator('.workspace-language select').selectOption('de');
  await expect(editor.locator('.tool-tabs').getByRole('button',{name:'Validierungshilfe',exact:true})).toBeVisible();
  await expect(editor.getByRole('region',{name:'Validierungshilfe',exact:true}).locator('.selected-snapshot')).toContainText('Retain successor version.');
  await editor.locator('.workspace-language select').selectOption('en');
  await openSnapshot.click();
  await expect(workflow).toContainText('Results belong only to this snapshot.');
  await workflow.locator('.prepared-version').first().getByRole('button',{name:'Inspect this version’s results',exact:true}).click();
  await expect(latest.locator('.snapshot-label')).toContainText('Snapshot 2');
  await expect(latest.locator('.snapshot-selection')).toHaveText('Shown in Validation help');
  await expect(help.locator('.selected-snapshot')).toContainText('Retain successor version.');
  await page.setViewportSize({width:1600,height:1600});
  const splitter=editor.getByRole('separator',{name:'Resize editor and tools',exact:true});
  await splitter.press('Shift+ArrowDown');await splitter.press('Shift+ArrowDown');await splitter.press('Shift+ArrowDown');await splitter.press('Shift+ArrowDown');
  await workflow.locator('.snapshot-identity>summary').first().click();
  await workflow.evaluate(element=>element.parentElement?.scrollTo(0,0));
  if(process.env['ARCHIVE_UPDATE_DOCS']==='true')
    await editor.screenshot({path:resolve('..','docs','images','frozen-version.png')});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.setViewportSize({width:1280,height:900});
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('textbox',{name:'Username or email'}).fill('auditor');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill('auditor-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await page.setViewportSize({width:1280,height:900});
  await page.locator('button.transfer').filter({hasText:title}).click();
  await page.getByRole('button',{name:'Ingest Packager',exact:true}).click();
  await editor.locator('.reference-toolbar').getByRole('button',{name:'SIP Snapshot',exact:true}).click();
  await expect(freeze).toHaveCount(0);
  await expect(workflow.getByRole('button',{name:'Use this version for AIP candidate',exact:true})).toHaveCount(0);
  const download=page.waitForEvent('download');await workflow.getByRole('button',{name:'Download prepared SIP',exact:true}).click();
  expect((await download).suggestedFilename()).toMatch(/^prepared-/);
});
