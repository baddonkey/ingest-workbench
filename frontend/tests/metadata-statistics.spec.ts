import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {resolve} from 'node:path';
import type {MetadataField,MetadataObject,MetadataRow,MetadataWorkspace} from '../src/metadata-editor.types';
import {metadataTimeline} from '../src/metadata-timeline';
import {metadataClosurePeriods} from '../src/metadata-closure-periods';
import {metadataFilingStatistics} from '../src/metadata-filing-statistics';
import {metadataDetailStatistics} from '../src/metadata-detail-statistics';

test.use({actionTimeout:20_000});
test('closure periods group the recorded pair and count only the displayed object kinds',()=>{
  const node=(kind:string,fields:Record<string,string>={}):MetadataObject=>({
    id:kind,kind,label:kind,title:kind,path:'',source_id:null,depth:0,
    fields:Object.entries(fields).map(([tag,text])=>({
      tag,label:tag,type:'text',minimum:0,maximum:1,choices:[],choice_only:false,
      max_length:100,children:[],attributes:[],date:false,values:[{id:tag,text,attributes:{},children:{}}]
    }))
  });
  const closure=(schutzfristenkategorie:string,schutzfrist:string)=>({schutzfristenkategorie,schutzfrist});
  const groups=metadataClosurePeriods([
    node('ablieferung'),node('dossier',closure(' ',' ')),
    node('ordnungssystemposition',closure('A','30')),node('subdossier',closure('A','30')),
    node('dossier',closure('A','5')),node('dossier',closure('A','')),
    node('dossier',closure('B','30')),node('dokument',closure('A','30'))
  ],'de');
  expect(groups.map(({category,period,ablieferung,ordnungssystemposition,dossier})=>
    [category,period,ablieferung,ordnungssystemposition,dossier]
  )).toEqual([['','',1,0,1],['A','',0,0,1],['A','5',0,0,1],['A','30',0,1,1],['B','30',0,0,1]]);
});

test('time periods plot explicit open bounds on either side without plotting missing or invalid dates',()=>{
  const row=(text='',children:Record<string,MetadataRow[]>={}):MetadataRow=>({id:'',text,attributes:{},children});
  const period=(from:string,to:string,approximate=false)=>row('',{
    von:[row('',{datum:[row(from)],ca:[row(approximate?'true':'false')]})],
    bis:[row('',{datum:[row(to)]})]
  });
  const node=(kind:string,tag:string,values:MetadataRow[]):MetadataObject=>({
    id:kind,kind,label:kind,title:kind,path:'',source_id:null,depth:0,
    fields:[{tag,values} as MetadataField]
  });
  const timeline=metadataTimeline([
    node('provenienz','existenzzeitraum',[period('1900','2000',true)]),
    node('ablieferung','entstehungszeitraum',[period('2000','keine Angabe')]),
    node('dossier','entstehungszeitraum',[period('2005-01-02','2010-03-01'),period('keine Angabe','2012')]),
    node('subdossier','entstehungszeitraum',[period('2001','2015')]),
    node('dokument','entstehungszeitraum',[period('2020','2019'),period('2021-02-29','2022'),period('','2030')])
  ]);
  expect(timeline.rows[0].start).toMatchObject({label:'ca. 1900'});
  expect(timeline.rows[1]).toMatchObject({end:'open',omitted:0,bar:{end:100}});
  expect(timeline.rows[1].bar?.start).toBeGreaterThan(0);
  expect(timeline.rows[2]).toMatchObject({bar:null,omitted:0});
  expect(timeline.rows[3]).toMatchObject({start:'open',end:{label:'2015'},omitted:0,bar:{start:0,end:94}});
  expect(timeline.rows[4]).toMatchObject({bar:null,omitted:3});
  expect(timeline.ticks.map(tick=>tick.date)).toEqual([
    Date.UTC(1900,0,1),Date.UTC(2000,0,1),Date.UTC(2001,0,1),Date.UTC(2016,0,1)
  ]);
  expect(metadataTimeline([node('dokument','entstehungszeitraum',[period('keine Angabe','keine Angabe')])]))
    .toMatchObject({ticks:[],hasBars:true,rows:[{},{},{},{},{bar:{start:0,end:100}}]});
});

test('filing statistics count hierarchy objects and normalize maximum depth',()=>{
  const node=(kind:string,depth:number):MetadataObject=>({
    id:kind+depth,kind,label:kind,title:kind,path:'',source_id:null,depth,fields:[]
  });
  expect(metadataFilingStatistics([
    node('ordnungssystemposition',3),node('ordnungssystemposition',4),
    node('dossier',5),node('subdossier',6),node('subdossier',7),
    node('dokument',6),node('mappe',6),node('datei',7)
  ],[
    {key:'position-1',object_id:'ordnungssystemposition3',parent_key:null,depth:1},
    {key:'position-2',object_id:'ordnungssystemposition4',parent_key:'position-1',depth:2}
  ],[
    {key:'dossier',object_id:'dossier5',parent_key:null,depth:0},
    {key:'subdossier-1',object_id:'subdossier6',parent_key:'dossier',depth:1},
    {key:'subdossier-2',object_id:'subdossier7',parent_key:'subdossier-1',depth:2}
  ])).toEqual({
    classificationPositions:2,dossiers:1,maxClassificationDepth:2,
    maxSubdossierDepth:2,documents:1,folders:1
  });
  expect(metadataFilingStatistics([],[],[])).toEqual({
    classificationPositions:0,dossiers:0,maxClassificationDepth:0,
    maxSubdossierDepth:0,documents:0,folders:0
  });
});

test('detail statistics group positions and subdossiers by level and documents by referenced files',()=>{
  const node=(id:string,kind:string):MetadataObject=>({
    id,kind,label:kind,title:kind,path:'',source_id:null,depth:0,fields:[]
  });
  const nodes=[node('p1','ordnungssystemposition'),node('p2','ordnungssystemposition'),node('p3','ordnungssystemposition'),
    node('d1','dossier'),node('sd1','subdossier'),node('sd2','subdossier'),
    node('doc1','dokument'),node('doc2','dokument'),node('doc3','dokument'),
    ...Array.from({length:11},(_,index)=>node('file'+index,'datei'))];
  const classification=[
    {key:'p1',object_id:'p1',parent_key:null,depth:1},
    {key:'p2',object_id:'p2',parent_key:'p1',depth:1},
    {key:'p3',object_id:'p3',parent_key:'p1',depth:2}
  ];
  const hierarchy=[
    {key:'d1',object_id:'d1',parent_key:null,depth:0},
    {key:'sd1',object_id:'sd1',parent_key:'d1',depth:1},
    {key:'sd2',object_id:'sd2',parent_key:'sd1',depth:2},
    {key:'doc1',object_id:'doc1',parent_key:'d1',depth:1},
    {key:'doc2',object_id:'doc2',parent_key:'d1',depth:1},
    {key:'doc3',object_id:'doc3',parent_key:'d1',depth:1},
    ...[2,4,5].flatMap((count,document)=>Array.from({length:count},(_,index)=>({
      key:`file-${document}-${index}`,object_id:`file${[0,2,6][document]+index}`,
      parent_key:`doc${document+1}`,depth:2
    })))
  ];
  expect(metadataDetailStatistics(nodes,classification,hierarchy)).toEqual({
    classificationLevels:[{level:1,positions:2},{level:2,positions:1}],
    subdossierLevels:[{level:1,subdossiers:1},{level:2,subdossiers:1}],
    documentsByFileCount:[{files:2,documents:1},{files:4,documents:1},{files:5,documents:1}]
  });
});

test('preparation statistics bind applied metadata and drill down without including pending changes',async({page})=>{
  test.setTimeout(120_000);
  const username=process.env['ARCHIVE_BROWSER_USERNAME'];
  const password=process.env['ARCHIVE_BROWSER_PASSWORD'];
  const archiveId=process.env['ARCHIVE_BROWSER_ARCHIVE_ID'];
  test.skip(!username || !password || !archiveId,'Set shared-realm credentials and the explicitly approved ARCHIVE_BROWSER_ARCHIVE_ID.');
  const api=process.env['ARCHIVE_BROWSER_API']||'http://localhost:8000';
  if(api!=='http://localhost:8000')await page.route('http://localhost:8000/api/**',route=>route.continue({url:route.request().url().replace('http://localhost:8000',api)}));
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  const tokenResponse=page.waitForResponse(response=>response.url().endsWith('/protocol/openid-connect/token')&&response.ok());
  await page.goto('/');await page.getByRole('textbox',{name:'Username or email'}).fill(username!);await page.getByRole('textbox',{name:'Password',exact:true}).fill(password!);await page.getByRole('button',{name:'Sign In',exact:true}).click();
  const tokenBody=await (await tokenResponse).json();
  const accessToken=tokenBody.access_token as string;
  const claims=JSON.parse(Buffer.from(accessToken.split('.')[1],'base64url').toString('utf8')) as {
    archive_id?:string;realm_access?:{roles?:string[]};aud?:string|string[];azp?:string
  };
  const audiences=Array.isArray(claims.aud)?claims.aud:[claims.aud];
  await test.step('archive_id claim',async()=>expect(claims.archive_id===archiveId).toBe(true));
  await test.step('realm roles',async()=>expect(['archive-reader','archive-operator'].every(role=>claims.realm_access?.roles?.includes(role))).toBe(true));
  await test.step('archive-api audience',async()=>expect(audiences.includes('archive-api')).toBe(true));
  await test.step('archive-workbench authorized party',async()=>expect(claims.azp==='archive-workbench').toBe(true));
  await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeEnabled();await page.getByRole('textbox',{name:'New transfer title'}).fill('Version-bound statistics '+randomUUID());await page.getByRole('button',{name:'Create',exact:true}).click();
  await page.locator('input[type=file]').first().setInputFiles(resolve('..','fixtures','reference-1.3.zip'));await page.getByRole('button',{name:'Inspect & add SIP'}).click();await expect(page.getByText('Internal checks passed',{exact:true})).toBeVisible();
  const loaded=page.waitForResponse(response=>response.url().endsWith('/preparation')&&response.ok());await page.getByRole('button',{name:'Open Ingest Packager',exact:true}).click();
  const response=await loaded,base=new URL(response.url()).pathname,doc:MetadataWorkspace=await response.json();
  const editor=page.getByRole('region',{name:'Versioned metadata editor'}),statistics=editor.getByRole('region',{name:'Statistics',exact:true});
  const row=(name:string)=>statistics.getByRole('row').filter({has:page.getByRole('rowheader',{name,exact:true})});
  const openStatistics=()=>editor.locator('.editor-type-tabs').getByRole('button',{name:'Statistics',exact:true}).click();
  await openStatistics();await expect(statistics).toContainText(doc.statistics.binding.metadata_sha256);
  const periods=statistics.locator('.statistics-timeline');
  await expect(periods.locator('summary')).toHaveText('Time periods');
  await expect(periods.locator('.timeline-row')).toHaveCount(5);
  await expect(periods.locator('.timeline-guide.open')).toHaveText(['open','open']);
  await expect(periods.locator('.timeline-guide:not(.open)')).toHaveText([
    '01.01.1966','01.01.2000','01.01.2004','01.01.2006','01.01.2022'
  ]);
  for(const label of ['1966 – open','2000 – open']){
    const bar=periods.getByTitle(label,{exact:true}).locator('.timeline-bar');
    const bounds=await bar.boundingBox(),axis=await periods.locator('.timeline-guides').boundingBox();
    expect(bounds).not.toBeNull();expect(axis).not.toBeNull();
    expect(Math.abs(bounds!.x+bounds!.width-axis!.x-axis!.width)).toBeLessThan(1);
  }
  await periods.locator('summary').click();await expect(periods.locator('.timeline-chart')).toBeHidden();
  await periods.locator('summary').click();await expect(periods.locator('.timeline-chart')).toBeVisible();
  const closurePanel=editor.locator('.statistics-timeline + .statistics-closure-periods');
  const filingPanel=editor.locator('.statistics-closure-periods + .statistics-filing');
  const filing=metadataFilingStatistics(doc.nodes,doc.navigation.classification,doc.navigation.hierarchy);
  await expect(filingPanel.locator('summary')).toHaveText('Filing structure');
  await expect(filingPanel.locator('tbody th')).toHaveText([
    'Classification positions','Dossiers (excluding subdossiers)',
    'Maximum classification position depth','Maximum subdossier depth','Documents','Folders'
  ]);
  await expect(filingPanel.locator('tbody td')).toHaveText([
    String(filing.classificationPositions),String(filing.dossiers),
    String(filing.maxClassificationDepth),String(filing.maxSubdossierDepth),
    String(filing.documents),String(filing.folders)
  ]);
  const technicalPanel=editor.locator('.statistics-filing + .statistics-technical');
  await expect(technicalPanel.locator('summary')).toHaveText('Technical details');
  await expect(technicalPanel.locator('tbody th')).toHaveText(['metadata.xml size (MB)','Files in package']);
  await expect(technicalPanel.locator('tbody td')).toHaveText([
    (doc.statistics.metadata_bytes/1048576).toFixed(2),String(doc.statistics.zip_members)
  ]);
  const details=metadataDetailStatistics(doc.nodes,doc.navigation.classification,doc.navigation.hierarchy);
  const classificationDetails=editor.locator('.statistics-classification-details');
  await expect(classificationDetails.locator('summary')).toHaveText('Classification system details');
  await expect(classificationDetails.locator('thead th')).toHaveText(['Classification level','Positions']);
  await expect(classificationDetails.locator('tbody tr')).toHaveCount(details.classificationLevels.length);
  await expect(classificationDetails.locator('tbody td')).toHaveText(
    details.classificationLevels.flatMap(row=>[String(row.level),String(row.positions)])
  );
  const dossierDetails=editor.locator('.statistics-dossier-details');
  await expect(dossierDetails.locator('summary')).toHaveText('Dossier details');
  await expect(dossierDetails.locator('thead th')).toHaveText(['Subdossier level','Subdossiers']);
  await expect(dossierDetails.locator('tbody tr')).toHaveCount(details.subdossierLevels.length);
  await expect(dossierDetails.locator('tbody td')).toHaveText(
    details.subdossierLevels.flatMap(row=>[String(row.level),String(row.subdossiers)])
  );
  const documentDetails=editor.locator('.statistics-document-details');
  await expect(documentDetails.locator('summary')).toHaveText('Document details');
  await expect(documentDetails.locator('thead th')).toHaveText(['Files per document','Documents']);
  await expect(documentDetails.locator('tbody tr')).toHaveCount(details.documentsByFileCount.length);
  await expect(documentDetails.locator('tbody td')).toHaveText(
    details.documentsByFileCount.flatMap(row=>[String(row.files),String(row.documents)])
  );
  await editor.getByRole('combobox',{name:'Language',exact:true}).selectOption('de');
  const closureTable=closurePanel.getByRole('table',{name:'Schutzfristen',exact:true});
  const headers=closureTable.getByRole('columnheader');
  await expect(headers).toHaveCount(5);
  for(const [index,heading] of ['Schutzfristenkategorie','Schutzfrist','Ablieferung','Ordnungssystempositionen','Dossiers'].entries()){
    await expect(headers.nth(index)).toHaveAccessibleName(heading);
  }
  await expect(closureTable.locator('tbody tr')).toHaveCount(1);
  await expect(closureTable.getByRole('cell')).toHaveText(['','','1','2','5']);
  const headerHeights=await headers.evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().height));
  expect(Math.max(...headerHeights)).toBeLessThanOrEqual(22);
  await closurePanel.locator('summary').click();await expect(closureTable).toBeHidden();
  await closurePanel.locator('summary').click();await expect(closureTable).toBeVisible();
  await editor.getByRole('combobox',{name:'Sprache',exact:true}).selectOption('en');
  await expect(row('Content files').getByRole('button')).toHaveText(String(doc.statistics.payload_files.length));
  await expect(row('Broken file references').getByRole('button')).toHaveText('0');
  await expect(statistics.getByText('Format assessment entries for this input',{exact:true})).toHaveCount(0);
  await row('Dossier').getByRole('button').click();
  const dialog=editor.getByRole('dialog',{name:'Statistics · Dossier',exact:true});
  await expect(dialog.locator('tbody tr')).toHaveCount(doc.statistics.objects['dossier'].length);
  const dossier=doc.statistics.objects['dossier'][0];
  await dialog.getByRole('button',{name:dossier.title,exact:true}).click();await expect(dialog).toBeHidden();
  await editor.getByRole('textbox',{name:'Title',exact:true}).fill('Pending statistics title <literal>');
  await openStatistics();await row('Dossier').getByRole('button').click();
  await expect(dialog).toContainText(dossier.title);await expect(dialog).not.toContainText('Pending statistics title');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await editor.locator('.workspace-status input').fill('Review exact-version statistics after one applied title change.');
  const reloaded=page.waitForResponse(response=>response.url().endsWith(base)&&response.ok());
  await editor.locator('.reference-toolbar').getByRole('button',{name:'Save',exact:true}).click();
  const applied:MetadataWorkspace=await (await reloaded).json();
  expect(applied.statistics.binding.metadata_sha256).not.toBe(doc.statistics.binding.metadata_sha256);
  expect(applied.statistics.binding.operation_id).toBe(applied.history[0].id);
  expect(applied.statistics.payload_bytes).toBe(doc.statistics.payload_bytes);
  await openStatistics();await expect(statistics).toContainText(applied.statistics.binding.metadata_sha256);
  await row('Dossier').getByRole('button').click();await expect(dialog).toContainText('Pending statistics title <literal>');
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await row('Empty scalar schema fields').getByRole('button').click();
  const empty=editor.getByRole('dialog',{name:'Statistics · Empty scalar schema fields',exact:true});
  const count=applied.statistics.empty_scalar_fields.length;
  await expect(empty.locator('tbody tr')).toHaveCount(Math.min(100,count));
  if(count>100){
    await empty.getByRole('button',{name:'Next',exact:true}).click();
    await expect(empty.locator('tbody tr')).toHaveCount(Math.min(100,count-100));
    await empty.getByRole('button',{name:'Previous',exact:true}).click();
  }
  const target=applied.statistics.empty_scalar_fields[0];
  await empty.locator('tbody tr').first().getByRole('button').click();await expect(empty).toBeHidden();
  const node=applied.nodes.find(node=>node.id===target.node_id)!,field=node.fields.find(field=>field.id===target.field_id)!;
  await expect(editor.locator('[data-node-id="'+node.id+'"] [data-field-tag="'+field.tag+'"]')).toBeInViewport();
  if(process.env['ARCHIVE_UPDATE_DOCS']==='true'){
    const viewport=page.viewportSize()!;await page.setViewportSize({width:1600,height:1300});await editor.getByRole('separator').press('End');await openStatistics();
    await page.screenshot({path:resolve('..','docs','images','preparation-statistics.png'),fullPage:true});await page.setViewportSize(viewport);
  }
  expect(errors).toEqual([]);
});
