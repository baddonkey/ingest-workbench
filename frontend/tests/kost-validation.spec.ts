import {test,expect,type Locator} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';

test.use({actionTimeout:15_000});
test.use({ignoreHTTPSErrors:true});

test('KOST progress, reruns and frozen targets preserve unsaved metadata',async({page})=>{
  test.setTimeout(120_000);
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const now=Date.now()/1000;
  let digest='',internalRequests=0;
  const frozenDigest='b'.repeat(64);
  page.on('request',request=>{
    if(request.url().endsWith('/validation-checks'))internalRequests++;
  });
  const initialId=randomUUID();
  let latest={id:initialId,state:'TRACKING',result:null as string|null,remote_status:'queued',created:now,
    started:now,finished:null as number|null,actor:'automatic',trigger:'upload',input_sha256:digest,
    errors:[] as {module:string;message:string}[],message:null,last_error:null,report_sha256:null as string|null,report_status:'pending'};
  let frozen:typeof latest|null=null;
  const previous:typeof latest[]=[];
  let submitted:Record<string,unknown>|null=null;
  await page.route('**/kost-validations**',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname.endsWith('/findings')){
      const id=url.pathname.split('/').at(-2);
      const run=[latest,...previous,...(frozen?[frozen]:[])].find(item=>item.id===id)!;
      await route.fulfill({json:{run_id:run.id,input_sha256:run.input_sha256,report_sha256:run.report_sha256,
        prepared_id:run===frozen?'frozen-test':null,reported_result:run.result,filename:'test.zip',available:false,reason:'Test report has no structured findings.'}});return;
    }
    if(url.pathname.endsWith('/report')){
      await route.fulfill({status:200,contentType:'application/xml',headers:{'content-disposition':'attachment; filename="kost.xml"'},body:'<report/>'});return;
    }
    if(url.pathname.endsWith('/runs')){
      await route.fulfill({json:{runs:url.searchParams.has('prepared_id')?(frozen?[frozen]:[]):[latest,...previous],next:null}});return;
    }
    if(request.method()==='POST'){
      submitted=request.postDataJSON();
      const next={...latest,id:randomUUID(),created:latest.created+60,state:'QUEUED',result:null,remote_status:'queued',errors:[],report_sha256:null,report_status:'pending'};
      if(submitted?.['prepared_id'])frozen={...next,input_sha256:frozenDigest};
      else{previous.unshift({...latest});latest=next;}
      await route.fulfill({status:202,json:next});return;
    }
    await route.fulfill({json:{enabled:true,advisory:true,targets:[
      {target_id:'received',prepared_id:null,label:'Received SIP',input_sha256:digest,latest},
      {target_id:'frozen-test',prepared_id:'frozen-test',label:'Frozen test version',input_sha256:frozenDigest,latest:frozen},
    ]}});
  });
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill(process.env['ARCHIVE_BROWSER_USERNAME']||'operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill(process.env['ARCHIVE_BROWSER_PASSWORD']||'operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'About',exact:true}).click();
  const about=page.getByRole('dialog',{name:'About Ingest Workbench'});
  await expect(about).toContainText('Version 0.0.1');
  await about.getByRole('button',{name:'Close',exact:true}).click();
  await page.getByRole('textbox',{name:'New transfer title'}).fill('KOST browser '+randomUUID());
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await expect(page.getByRole('button',{name:'Storage & AIS',exact:true})).toHaveCount(0);
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));
  const uploaded=page.waitForResponse(response=>response.url().endsWith('/sips') && response.request().method()==='POST' && response.ok(),{timeout:120_000});
  await page.getByRole('button',{name:'Inspect & add SIP'}).click({timeout:120_000});
  digest=(await (await uploaded).json()).sips[0].sha256;
  latest={...latest,input_sha256:digest};
  await expect(page.getByText('Internal checks passed',{exact:true})).toBeVisible();
  await page.clock.install();
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  await editor.locator('.menubar').getByText('Help',{exact:true}).click();
  await editor.getByRole('button',{name:'About Ingest Workbench',exact:true}).click();
  await expect(about).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(about).toBeHidden();
  const panel=page.getByRole('region',{name:'Validation help',exact:true});
  await expect(editor.locator('.tool-tabs').getByRole('button',{name:'Validation help',exact:true})).toBeVisible();
  expect((await page.request.get('/package-turbo/scan-search.svg')).headers()['content-type']).toContain('image/svg+xml');
  await expect(panel).toBeHidden();
  await editor.locator('.reference-toolbar').getByRole('button',{name:'Validation help',exact:true}).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button',{name:'Validation help',exact:true})).toHaveCount(0);
  const findingsToggle=panel.getByRole('button',{name:'KOST findings',exact:true});
  await expect(findingsToggle).toHaveAttribute('aria-expanded','true');
  await expect(panel.locator('.kost-status')).toHaveText('Queued');
  const toolBody=editor.locator('.tool-body');
  const kostHost=toolBody.locator('archive-kost-validation');
  const toolBodyBox=await toolBody.boundingBox(),kostHostBox=await kostHost.boundingBox();
  expect(toolBodyBox&&kostHostBox).not.toBeNull();
  expect(Math.abs(kostHostBox!.y-toolBodyBox!.y)).toBeLessThan(2);
  expect(Math.abs(kostHostBox!.y+kostHostBox!.height-toolBodyBox!.y-toolBodyBox!.height)).toBeLessThan(2);
  const splitter=editor.getByRole('separator',{name:'Resize editor and tools',exact:true});
  await expect(splitter).toBeVisible();
  const initialPercent=Number(await splitter.getAttribute('aria-valuenow'));
  const splitterBox=await splitter.boundingBox();
  const classification=editor.locator('.classification-pane'),content=editor.locator('.content-pane');
  const classificationBefore=await classification.boundingBox(),contentBefore=await content.boundingBox();
  const objectBefore=await editor.locator('.object-editor').boundingBox(),toolsBefore=await editor.locator('.tools-pane').boundingBox();
  expect(splitterBox).not.toBeNull();
  expect(classificationBefore&&contentBefore&&objectBefore&&toolsBefore).not.toBeNull();
  await page.mouse.move(splitterBox!.x+splitterBox!.width/2,splitterBox!.y+splitterBox!.height/2);
  await page.mouse.down();
  await page.mouse.move(splitterBox!.x+splitterBox!.width/2,splitterBox!.y+splitterBox!.height/2-60);
  await page.mouse.up();
  const draggedPercent=Number(await splitter.getAttribute('aria-valuenow'));
  expect(draggedPercent).toBeLessThan(initialPercent);
  const classificationAfter=await classification.boundingBox(),contentAfter=await content.boundingBox();
  const objectAfter=await editor.locator('.object-editor').boundingBox(),toolsAfter=await editor.locator('.tools-pane').boundingBox();
  expect(classificationAfter&&contentAfter&&objectAfter&&toolsAfter).not.toBeNull();
  for(const [before,after] of [[classificationBefore,classificationAfter],[contentBefore,contentAfter]]){
    expect(Math.abs(before!.y-after!.y)).toBeLessThan(1);
    expect(Math.abs(before!.height-after!.height)).toBeLessThan(1);
  }
  expect(objectAfter!.height).toBeLessThan(objectBefore!.height-40);
  expect(toolsAfter!.height).toBeGreaterThan(toolsBefore!.height+40);
  await splitter.focus();
  await page.keyboard.press('ArrowDown');
  await expect(splitter).toHaveAttribute('aria-valuenow',String(draggedPercent+1));
  const classificationAfterKey=await classification.boundingBox(),contentAfterKey=await content.boundingBox();
  expect(classificationAfterKey&&contentAfterKey).not.toBeNull();
  expect(Math.abs(classificationBefore!.height-classificationAfterKey!.height)).toBeLessThan(1);
  expect(Math.abs(contentBefore!.y-contentAfterKey!.y)).toBeLessThan(1);
  await page.setViewportSize({width:500,height:900});
  await expect(classification).toBeVisible();
  await expect(content).toBeVisible();
  await expect(splitter).toBeHidden();
  expect((await classification.boundingBox())!.height).toBeGreaterThanOrEqual(140);
  expect((await content.boundingBox())!.height).toBeGreaterThanOrEqual(180);
  await page.setViewportSize({width:1280,height:720});
  const topStatus=editor.locator('.kost-top-status');
  await expect(topStatus).toContainText('Advisory');
  await expect(topStatus).toContainText('Received SIP');
  await expect(topStatus).toContainText('Queued');
  const statusBox=await topStatus.boundingBox(),languageBox=await editor.locator('.workspace-language').boundingBox(),searchBox=await editor.locator('.quick-search').boundingBox();
  for(const item of [languageBox,searchBox])expect(statusBox&&item&&Math.abs(statusBox.y+statusBox.height/2-item.y-item.height/2)).toBeLessThan(2);
  const organisation=editor.getByRole('textbox',{name:'Submitting organisation',exact:true});
  await organisation.fill('Unsaved while SIP validation runs');
  latest={...latest,remote_status:'running'};
  await page.clock.fastForward(5100);
  await expect(panel.locator('.kost-status')).toHaveText('Running');
  await expect(organisation).toHaveValue('Unsaved while SIP validation runs');
  await expect(panel.getByRole('button',{name:'Run checks',exact:true})).toHaveCount(0);
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Validation',exact:true}).click();
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  const runSelector=validation.getByRole('combobox',{name:'Validation run',exact:true});
  const latestOption=runSelector.locator('option[value="latest"]');
  const latestRunLabel=(created:number)=>page.evaluate(seconds=>
    'Latest run · '+new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'medium'}).format(seconds*1000),created);
  await expect(latestOption).toHaveText(await latestRunLabel(now));
  const rerun=validation.getByRole('button',{name:'Run checks',exact:true});
  const checks=validation.getByRole('combobox',{name:'Checks to run',exact:true});
  await expect(checks).toHaveValue('internal');
  await expect(validation.getByRole('rowheader',{name:'File checksums',exact:true})).toBeVisible();
  const internalOnly=page.waitForResponse(response=>response.url().endsWith('/validation-checks') && response.ok());
  await rerun.click();
  await internalOnly;
  expect(submitted).toBeNull();
  await checks.selectOption('kost');
  await expect(rerun).toBeDisabled();
  latest={...latest,state:'COMPLETE',result:'invalid',finished:now+10,report_sha256:'c'.repeat(64),report_status:'retained',
    errors:[{module:'SIP',message:'<img src=x onerror="window.kostExecuted=true"> '+ 'Detailed failure '.repeat(30)}]};
  await page.clock.fastForward(5100);
  await expect(panel.locator('.kost-findings').first()).toContainText('<img src=x');
  expect(await page.evaluate(()=>(window as Window & {kostExecuted?:boolean}).kostExecuted)).toBeUndefined();
  const download=page.waitForEvent('download');
  await panel.locator('header').getByRole('button',{name:'Download XML report',exact:true}).click();
  expect((await download).suggestedFilename()).toMatch(/kost-/);
  await expect(findingsToggle).toHaveAttribute('aria-expanded','true');
  const beforeKost=internalRequests;
  await rerun.click();
  await expect(panel.locator('.kost-status')).toHaveText('Queued');
  expect(internalRequests).toBe(beforeKost);
  const overview=validation.getByRole('region',{name:'Validation overview',exact:true});
  const updatedLatestLabel=await latestRunLabel(latest.created);
  await expect(latestOption).toHaveText(updatedLatestLabel);
  await expect(runSelector).toHaveValue('latest');
  await runSelector.selectOption(initialId);
  await expect(latestOption).toHaveText(updatedLatestLabel);
  await expect(panel.locator('.kost-status')).toHaveText('Invalid');
  const earlierDownload=page.waitForEvent('download');
  await panel.getByRole('button',{name:'Download XML report',exact:true}).click();
  expect((await earlierDownload).suggestedFilename()).toBe('kost-'+initialId+'.xml');
  await runSelector.selectOption('latest');
  await expect(panel.locator('.kost-status')).toHaveText('Queued');
  await runSelector.selectOption(initialId);
  latest={...latest,state:'COMPLETE',result:'valid'};
  await page.clock.fastForward(5100);
  await checks.selectOption('both');
  const bothInternal=page.waitForResponse(response=>response.url().endsWith('/validation-checks') && response.ok());
  const bothKost=page.waitForResponse(response=>response.url().endsWith('/kost-validations') && response.request().method()==='POST');
  await rerun.click();
  const [internalResult,kostResult]=await Promise.all([bothInternal,bothKost]);
  expect((await internalResult.json()).input_sha256).toBe(digest);
  expect(kostResult.request().postDataJSON()).toMatchObject({input_sha256:digest,prepared_id:null});
  await expect(runSelector).toHaveValue('latest');
  await expect(panel.locator('.kost-status')).toHaveText('Queued');

  await validation.getByRole('combobox',{name:'Validated artifact'}).selectOption('frozen-test');
  await expect(runSelector).toHaveValue('latest');
  await expect(runSelector.locator('option')).toHaveText(['Latest run']);
  await expect(panel.locator('.kost-status')).toHaveText('Not run');
  await expect(overview.getByRole('status')).toHaveText('Not run');
  await checks.selectOption('kost');
  await rerun.click();
  await expect(panel.locator('.kost-status')).toHaveText('Queued');
  await expect(overview.getByRole('status')).toHaveText('The report will appear when validation completes.');
  expect(submitted?.['prepared_id']).toBe('frozen-test');
  expect(submitted?.['input_sha256']).toBe(frozenDigest);
  await expect(rerun).toBeDisabled();
  await page.setViewportSize({width:390,height:844});
  await expect(validation.getByRole('combobox',{name:'Validated artifact'})).toHaveValue('frozen-test');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.setViewportSize({width:1280,height:720});
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Overview',exact:true}).click();
  await expect(organisation).toHaveValue('Unsaved while SIP validation runs');
  await page.screenshot({path:resolve('..','var','browser','kost-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:resolve('..','var','browser','kost-mobile.png'),fullPage:true});
  expect(errors).toEqual([]);
});

test('structured KOST table links exact files and isolates frozen versions',async({page})=>{
  test.setTimeout(120_000);
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  let token='',sip:any;
  page.on('response',async response=>{if(response.url().endsWith('/protocol/openid-connect/token')&&response.ok())token=(await response.json()).access_token;});
  const receivedId=randomUUID(),frozenId=randomUUID(),earlierId=randomUUID(),reportDigest='d'.repeat(64);
  let frozenDigest='f'.repeat(64);
  const hostile='<img src=x onerror="window.reportExecuted=true">';
  let releaseFrozenReport!:()=>void;
  const frozenReportReady=new Promise<void>(resolve=>{releaseFrozenReport=resolve;});
  const latest=(frozen=false)=>({id:frozen?frozenId:receivedId,state:'COMPLETE',result:'invalid',created:Date.now()/1000,
    started:Date.now()/1000,finished:Date.now()/1000,actor:'operator',trigger:'manual',input_sha256:frozen?frozenDigest:sip.sha256,
    errors:[],message:null,last_error:null,report_sha256:reportDigest,report_status:'retained'});
  const earlier=()=>({...latest(),id:earlierId,created:Date.now()/1000-3600});
  let readmePath='',pdfPath='';
  await page.route('**/kost-validations**',async route=>{
    const url=new URL(route.request().url()),frozen=url.pathname.includes(frozenId)||url.searchParams.has('prepared_id');
    const historical=url.pathname.includes(earlierId);
    const run=historical?earlier():latest(frozen);
    const pdfErrors=!frozen && !historical;
    if(url.pathname.endsWith('/report')){await route.fulfill({contentType:'application/xml',body:'<KOSTValLog/>'});return;}
    if(url.pathname.endsWith('/findings')){
      if(frozen)await frozenReportReady;
      await route.fulfill({json:{run_id:run.id,input_sha256:run.input_sha256,report_sha256:reportDigest,
        prepared_id:frozen?'frozen-report':null,reported_result:'invalid',filename:'reference-1.3.zip',available:true,
        checked_at:Date.now()/1000,report_path:url.pathname.replace('/findings','/report'),
        parser_version:1,validator_error:true,file_counts:{valid:pdfErrors?1:2,invalid:pdfErrors?1:0,recognized:1,not_assessed:0},
        finding_counts:{error:pdfErrors?2:0,warning:1,info:pdfErrors?1:0,validator_error:1},entries:[
          {id:'package',scope:'package',path:null,reported_path:'C:\\Downloads\\reference-1.3.zip',mapping:'package',
            check:'Validation: SIP',format_version:'',outcome:'invalid',findings:[{severity:'validator_error',module:'3C) format validation',message:'Missing resource key '+hostile}]},
          {id:'pdf',scope:'file',path:pdfPath,reported_path:'C:\\temp\\'+pdfPath,mapping:'matched',
            check:'Validation: PDF/A',format_version:'1B',outcome:'valid',findings:[{severity:'warning',module:'Warning',message:'Example warning'}]},
          {id:'pdf-other',scope:'file',path:null,reported_path:'other.pdf',mapping:'unmapped',
            check:'Validation: PDF/A',format_version:'2B',outcome:pdfErrors?'invalid':'valid',findings:pdfErrors?[
              {severity:'error',module:'Validation',message:'Missing metadata'},
              {severity:'error',module:'Validation',message:'Invalid font'},
              {severity:'info',module:'Validation',message:'Format recognized'},
            ]:[]},
          {id:'readme',scope:'file',path:readmePath,reported_path:'C:\\temp\\'+readmePath,mapping:'matched',
            check:'Recognition: TXT',format_version:'',outcome:'recognized',findings:[]},
        ]}});return;
    }
    if(url.pathname.endsWith('/runs')){
      const olderPage=url.searchParams.get('before')===receivedId;
      await route.fulfill({json:{runs:olderPage?[earlier()]:[run],next:frozen || olderPage ? null : receivedId}});
      return;
    }
    await route.fulfill({json:{enabled:true,advisory:true,targets:[
      {target_id:'received',prepared_id:null,label:'Received SIP',input_sha256:sip.sha256,latest:latest()},
      {target_id:'frozen-report',prepared_id:'frozen-report',label:'Frozen version',input_sha256:frozenDigest,latest:latest(true)},
    ]}});
  });
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill(process.env['ARCHIVE_BROWSER_USERNAME']||'operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill(process.env['ARCHIVE_BROWSER_PASSWORD']||'operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  await page.getByRole('textbox',{name:'New transfer title'}).fill('Structured KOST '+randomUUID());
  await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));
  const uploaded=page.waitForResponse(response=>response.url().endsWith('/sips')&&response.request().method()==='POST'&&response.ok());
  await page.getByRole('button',{name:'Inspect & add SIP'}).click();
  const transfer=await (await uploaded).json();sip=transfer.sips[0];frozenDigest=sip.sha256;
  const files=Object.values(sip.files) as {path:string}[];
  readmePath=files.find(file=>file.path.endsWith('ReadMe.txt'))!.path;
  pdfPath=files.find(file=>file.path.endsWith('.pdf'))!.path;
  const preparation=page.waitForResponse(response=>response.url().endsWith('/preparation')&&response.ok());
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const prepared=await (await preparation).json();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  await editor.locator('.reference-toolbar').getByRole('button',{name:'Validation help',exact:true}).click();
  const panel=page.getByRole('region',{name:'Validation help',exact:true});
  const openValidation=editor.locator('.editor-type-tabs').getByRole('button',{name:'Validation',exact:true});
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  const artifact=validation.getByRole('combobox',{name:'Validated artifact'});
  const runSelector=validation.getByRole('combobox',{name:'Validation run',exact:true});
  const overview=validation.getByRole('region',{name:'Validation overview',exact:true});
  const pdfCounts=overview.getByRole('row').filter({hasText:'Validation: PDF/A'}).getByRole('cell');
  const internalFindings=panel.getByRole('region',{name:'Internal findings',exact:true});
  const kostFindings=panel.getByRole('region',{name:'KOST findings',exact:true});
  const internalTable=internalFindings.getByRole('table',{name:'Validation findings'});
  const table=kostFindings.getByRole('table');
  const internalToggle=internalFindings.getByRole('button',{name:'Internal findings',exact:true});
  const kostToggle=kostFindings.getByRole('button',{name:'KOST findings',exact:true});
  const headingStyle=(toggle:Locator)=>toggle.evaluate(button=>{
    const style=getComputedStyle(button);
    const row=button.parentElement!.getBoundingClientRect();
    return {color:style.color,font:style.font,padding:style.padding,rowHeight:row.height,left:row.left};
  });
  await expect(internalTable.getByRole('columnheader')).toHaveText(['Check','Object','Finding']);
  await expect(internalTable).toContainText('The protection category and duration are missing.');
  await expect(table.getByRole('columnheader')).toHaveText(['Scope / object','Check','Outcome','Findings']);
  await expect(table.getByRole('row')).toHaveCount(5);
  await expect(internalToggle).toHaveCSS('font-weight','700');
  await expect(kostToggle).toHaveCSS('font-weight','700');
  await kostToggle.click();
  await expect(kostToggle).toHaveAttribute('aria-expanded','false');
  await expect(table).toBeHidden();
  await expect(internalTable).toBeVisible();
  await expect(panel.getByRole('button',{name:'Download XML report',exact:true})).toBeVisible();
  await internalToggle.press('Space');
  await expect(internalToggle).toHaveAttribute('aria-expanded','false');
  await expect(internalTable).toBeHidden();
  await kostToggle.press('Enter');
  await expect(table).toBeVisible();
  await expect(internalTable).toBeHidden();
  await expect(internalFindings.locator('.findings-heading')).toHaveCSS('height','26px');
  expect(await headingStyle(internalToggle)).toEqual(await headingStyle(kostToggle));
  expect((await panel.locator('.kost-header').boundingBox())!.height).toBeLessThan(40);
  await expect(panel.getByText('Validator error present',{exact:true})).toBeVisible();
  await expect(panel.getByText('KOST reported:',{exact:false})).toHaveCount(0);
  await expect(panel.getByLabel('File assessment counts')).toHaveCount(0);
  await expect(table).toContainText('Valid with warning');
  await expect(table).toContainText('Recognized, not validated');
  await table.getByRole('row').filter({hasText:'Validation: SIP'}).locator('summary').click();
  await expect(table).toContainText(hostile);
  expect(await page.evaluate(()=>(window as Window & {reportExecuted?:boolean}).reportExecuted)).toBeUndefined();
  await kostToggle.click();
  await openValidation.click();
  const internalChecks=overview.locator('.internal-validation-check');
  await expect(internalChecks.getByRole('rowheader')).toHaveText([
    'Open date range','Folder name length','Classification position number','Classification positions and dossiers',
    'Package size','Path length','File checksums','SIP name','Protection period','Disallowed file or folder',
    'Filename characters','Date range','Extra file','Extra folder','ZIP safety','eCH-0160 schema','File inventory','References',
  ]);
  await expect(internalChecks.filter({hasText:'Folder name length'})).toContainText('Not assessed');
  await overview.getByRole('button',{name:'Validation findings · Protection period',exact:true}).click();
  await expect(internalToggle).toHaveAttribute('aria-expanded','true');
  await expect(internalFindings).toContainText('Protection period · Received SIP');
  await expect(internalTable).toContainText('The protection category and duration are missing.');
  await expect(kostToggle).toHaveAttribute('aria-expanded','false');
  await expect(table).toBeHidden();
  await kostToggle.click();
  await expect(table).toBeVisible();
  await internalFindings.getByRole('button',{name:'All findings',exact:true}).click();
  await expect(internalTable.getByRole('columnheader',{name:'Check',exact:true})).toBeVisible();
  await expect(overview.locator('tbody tr:not(.internal-validation-check)').getByRole('rowheader')).toHaveText(['Validation: PDF/A','Validation: SIP','Recognition: TXT']);
  await expect(panel.locator('header').getByRole('button',{name:'Download XML report',exact:true})).toBeVisible();
  await expect(panel.locator('.kost-status')).toHaveCount(0);
  await expect(pdfCounts).toHaveText(['1','2','1','0','KOST']);
  await expect(overview.getByRole('row').filter({hasText:'Validation: SIP'}).getByRole('cell')).toHaveText(['1','0','0','1','KOST']);
  await expect(overview.getByRole('row').filter({hasText:'Recognition: TXT'}).getByRole('cell')).toHaveText(['0','0','0','0','KOST']);
  if(process.env['ARCHIVE_UPDATE_DOCS']==='true'){
    await page.setViewportSize({width:1600,height:1100});
    await page.screenshot({path:resolve('..','docs','images','validation-overview-kost.png'),fullPage:true});
    if(await kostToggle.getAttribute('aria-expanded')!=='true')await kostToggle.click();
    await page.screenshot({path:resolve('..','docs','images','validation-help-kost.png'),fullPage:true});
  }
  await expect(runSelector).toHaveValue('latest');
  await validation.getByRole('button',{name:'Load older runs',exact:true}).click();
  await kostToggle.click();
  await runSelector.selectOption(earlierId);
  await expect(kostToggle).toHaveAttribute('aria-expanded','true');
  await expect(overview.getByText('Historical validation run')).toBeVisible();
  await expect(pdfCounts).toHaveText(['0','0','1','0','KOST']);
  await expect(internalChecks).toHaveCount(18);
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Statistics',exact:true}).click();
  await openValidation.click();
  await expect(validation.getByRole('button',{name:'Load older runs',exact:true})).toBeVisible();
  await expect(runSelector).toHaveValue(earlierId);
  await expect(pdfCounts).toHaveText(['0','0','1','0','KOST']);
  await runSelector.selectOption('latest');
  await expect(pdfCounts).toHaveText(['1','2','1','0','KOST']);
  await panel.getByRole('combobox',{name:'Severity',exact:true}).selectOption('warning');
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(pdfCounts).toHaveText(['1','2','1','0','KOST']);
  await panel.getByRole('combobox',{name:'Severity',exact:true}).selectOption('all');
  await editor.locator('.workspace-language select').selectOption('de');
  await expect(editor.getByRole('region',{name:'Validierung',exact:true}).getByRole('combobox',{name:'Validierungslauf',exact:true})).toHaveValue('latest');
  const germanHelp=editor.getByRole('region',{name:'Validierungshilfe',exact:true});
  await expect(germanHelp.getByRole('region',{name:'Interne Befunde',exact:true})).toBeVisible();
  await expect(germanHelp.getByRole('region',{name:'KOST-Befunde',exact:true})).toBeVisible();
  const germanOverview=editor.getByRole('region',{name:'Validierungsübersicht',exact:true});
  await expect(germanOverview.getByRole('columnheader',{name:'Anzahl Fehler'})).toBeInViewport({ratio:1});
  await expect(germanOverview.getByRole('rowheader',{name:'Validation: PDF/A',exact:true})).toBeInViewport();
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.setViewportSize({width:1280,height:720});
  await editor.locator('.workspace-language select').selectOption('en');
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Statistics',exact:true}).click();
  const statistics=editor.getByRole('region',{name:'Statistics',exact:true});
  await expect(statistics.getByText('Format assessment entries for this input',{exact:true})).toHaveCount(0);
  await editor.locator('.tool-tabs').getByRole('button',{name:'Search metadata',exact:true}).click();
  const searchTools=editor.locator('.tools-pane'),searchFilters=searchTools.locator('.metadata-search-filters');
  await searchFilters.locator('summary').click();
  const findingFilter=searchFilters.getByRole('combobox',{name:'SIP validation finding',exact:true});
  await expect(findingFilter).toBeEnabled();await findingFilter.selectOption('warning');
  const searchRows=searchTools.locator('.metadata-search-table tbody tr');
  await expect(searchRows.first()).toContainText(pdfPath.split('/').at(-1)!);
  expect(await searchRows.locator('.metadata-search-link').allTextContents()).not.toContain('ReadMe.txt');
  await openValidation.click();
  await artifact.selectOption('frozen-report');
  await expect(overview.getByRole('status')).toHaveText('Loading validation report…');
  await expect(overview.getByRole('table')).toHaveCount(0);
  releaseFrozenReport();
  await expect(pdfCounts).toHaveText(['0','0','1','0','KOST']);
  await expect(internalChecks).toHaveCount(0);
  await editor.locator('.tool-tabs').getByRole('button',{name:'Search metadata',exact:true}).click();
  await searchFilters.locator('summary').click();await expect(findingFilter).toBeDisabled();await expect(searchRows).toContainText('No matches.');
  await artifact.selectOption('received');
  await expect(panel).toBeVisible();
  await expect(pdfCounts).toHaveText(['1','2','1','0','KOST']);
  await editor.getByRole('button',{name:'Package content',exact:true}).click();
  const sourceId=Object.entries(sip.files).find(([,file])=>(file as {path:string}).path===readmePath)![0];
  const fileNode=prepared.nodes.find((node:{source_id:string;kind:string})=>node.source_id===sourceId&&node.kind==='datei');
  const file=editor.locator('[data-object-id="'+fileNode.id+'"]').first();
  await file.click();
  const fileFindings=editor.getByRole('region',{name:'File validation results'});
  await expect(fileFindings).toContainText('Recognized, not validated');
  await expect(fileFindings).toContainText('Checked');
  const fileReport=page.waitForEvent('download');
  await editor.getByRole('button',{name:'Download run XML report',exact:true}).click();
  expect((await fileReport).suggestedFilename()).toBe('kost-'+receivedId+'.xml');
  await openValidation.click();
  await artifact.selectOption('frozen-report');
  await file.click();
  await expect(fileFindings).toContainText('another SIP version');
  await table.getByRole('button',{name:pdfPath,exact:true}).click();
  await expect(table.getByRole('row').filter({hasText:pdfPath})).toHaveClass(/selected/);
  await openValidation.click();
  await artifact.selectOption('received');
  await file.click();
  await expect(fileFindings).toContainText('Recognized, not validated');
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Overview',exact:true}).click();
  const organisation=editor.getByRole('textbox',{name:'Submitting organisation',exact:true});
  const original=await organisation.inputValue();
  await organisation.fill('Unsaved alongside report navigation');
  await table.getByRole('button',{name:readmePath,exact:true}).click();
  await expect(organisation).toHaveValue('Unsaved alongside report navigation');
  await organisation.fill(original);
  await expect(editor.locator('.reference-toolbar').getByRole('button',{name:'Save',exact:true})).toBeDisabled();
  await table.getByRole('button',{name:readmePath,exact:true}).click();
  const handler=page.getByRole('region',{name:'Ingest Packager workspace'});
  await expect(handler.locator('.object-heading h3')).toHaveText('ReadMe.txt');
  await expect(handler.locator('.package-editor').getByRole('region',{name:'File validation results'})).toContainText('Recognized, not validated');
  await page.screenshot({path:resolve('..','var','browser','kost-report-desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.screenshot({path:resolve('..','var','browser','kost-report-mobile.png'),fullPage:true});
  const after=await page.request.get('http://localhost:8000/api/transfers/'+transfer.id,{headers:{Authorization:'Bearer '+token}});
  expect((await after.json()).revision).toBe(transfer.revision);
  expect(errors).toEqual([]);
});

test('live KOST service validates a received SIP and retains rerun history',async({page})=>{
  test.skip(process.env['ARCHIVE_KOST_LIVE']!=='true','Opt-in local KOST service qualification');
  test.setTimeout(960_000);
  let token='',refreshToken='',tokenEndpoint='';
  page.on('response',async response=>{
    if(response.url().endsWith('/protocol/openid-connect/token') && response.ok()){
      const body=await response.json();
      token=body.access_token;refreshToken=body.refresh_token||refreshToken;tokenEndpoint=response.url();
    }
  });
  await page.goto('/');
  await page.getByRole('textbox',{name:'Username or email'}).fill(process.env['ARCHIVE_BROWSER_USERNAME']||'operator');
  await page.getByRole('textbox',{name:'Password',exact:true}).fill(process.env['ARCHIVE_BROWSER_PASSWORD']||'operator-local-only');
  await page.getByRole('button',{name:'Sign In',exact:true}).click();
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();
  await page.getByRole('textbox',{name:'New transfer title'}).fill('Live KOST '+randomUUID());
  await page.getByRole('button',{name:'Create',exact:true}).click();
  const corpusSip=resolve('..','fixtures','corpus','SIP_20070923_eCH1.1G_RIS_vorgang.zip');
  await page.getByRole('combobox',{name:'Profile',exact:true}).selectOption('1.1');
  await page.locator('input[type=file]').first().setInputFiles(corpusSip);
  const uploaded=page.waitForResponse(response=>response.url().endsWith('/sips') && response.request().method()==='POST' && response.ok(),{timeout:960_000});
  await page.getByRole('button',{name:'Inspect & add SIP'}).click({timeout:960_000});
  const transfer=await (await uploaded).json();
  expect(transfer.sips[0].original_filename).toBe('SIP_20070923_eCH1.1G_RIS_vorgang.zip');
  const base='http://localhost:8000/api/transfers/'+transfer.id+'/sips/'+transfer.sips[0].id+'/kost-validations';
  const headers={Authorization:'Bearer '+token};
  async function latest(){
    const response=await page.request.get(base,{headers});
    if(response.status()===401 && refreshToken && tokenEndpoint){
      const renewed=await page.request.post(tokenEndpoint,{form:{grant_type:'refresh_token',client_id:'archive-workbench',refresh_token:refreshToken}});
      if(renewed.ok()){
        const body=await renewed.json();token=body.access_token;refreshToken=body.refresh_token||refreshToken;headers.Authorization='Bearer '+token;
        return latest();
      }
    }
    if(!response.ok()){
      console.warn('KOST workbench status request failed',response.status(),await response.text());
      return null;
    }
    return (await response.json()).targets[0].latest;
  }
  await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'});
  await editor.locator('.editor-type-tabs').getByRole('button',{name:'Validation',exact:true}).click();
  const validation=editor.getByRole('region',{name:'Validation',exact:true});
  await expect.poll(async()=>(await latest())?.state,{timeout:960_000,intervals:[1000,3000,5000]}).toBe('COMPLETE');
  const first=await latest();
  expect(['valid','invalid']).toContain(first.result);
  expect(first.input_sha256).toBe(transfer.sips[0].sha256);
  expect(first.filename).toBe(transfer.sips[0].original_filename);
  expect(first.report_sha256).toMatch(/^[a-f0-9]{64}$/);
  const report=await page.request.get(base+'/runs/'+first.id+'/report',{headers});
  expect(report.ok()).toBeTruthy();expect(report.headers()['content-disposition']).toContain('attachment');
  await validation.getByRole('button',{name:'Refresh SIP Validator status',exact:true}).click();
  await validation.getByRole('combobox',{name:'Checks to run',exact:true}).selectOption('kost');
  const queued=page.waitForResponse(response=>response.url()===base && response.request().method()==='POST');
  await validation.getByRole('button',{name:'Run checks',exact:true}).click();
  const second=await (await queued).json();expect(second.id).not.toBe(first.id);
  expect(second.filename).toBe(transfer.sips[0].original_filename);
  await expect.poll(async()=>(await latest())?.state,{timeout:960_000,intervals:[1000,3000,5000]}).toBe('COMPLETE');
  expect((await latest()).remote_id).not.toBe(first.remote_id);
  const history=await page.request.get(base+'/runs',{headers});expect((await history.json()).runs).toHaveLength(2);
  const after=await page.request.get('http://localhost:8000/api/transfers/'+transfer.id,{headers});
  expect((await after.json()).revision).toBe(transfer.revision);
  const splitter=editor.getByRole('separator',{name:'Resize editor and tools',exact:true});
  await splitter.focus();
  for(let i=0;i<5;i++)await page.keyboard.press('ArrowUp');
  await page.setViewportSize({width:1600,height:1200});
  await editor.screenshot({path:resolve('..','var','browser','kost-live.png')});
  if(process.env['ARCHIVE_UPDATE_DOCS']==='true'){
    await editor.screenshot({path:resolve('..','docs','images','validation-overview-kost.png')});
    await editor.locator('.reference-toolbar').getByRole('button',{name:'Validation help',exact:true}).click();
    const kostFindings=page.getByRole('region',{name:'KOST findings',exact:true});
    const kostToggle=kostFindings.getByRole('button',{name:'KOST findings',exact:true});
    if(await kostToggle.getAttribute('aria-expanded')!=='true')await kostToggle.click();
    await editor.screenshot({path:resolve('..','docs','images','validation-help-kost.png')});
  }
});
