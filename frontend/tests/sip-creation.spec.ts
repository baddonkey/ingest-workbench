import {test, expect} from '@playwright/test';
import {createHash, randomUUID} from 'node:crypto';

test.use({actionTimeout:15_000});
test('create a SIP, assign files and open a working file preview', async ({context,page}) => {
  test.setTimeout(90_000);
  const isolatedApi=process.env['ARCHIVE_BROWSER_ISOLATED_API'];
  const username=process.env['ARCHIVE_BROWSER_USERNAME'];
  const password=process.env['ARCHIVE_BROWSER_PASSWORD'];
  const archiveId=process.env['ARCHIVE_BROWSER_ARCHIVE_ID'];
  test.skip(!isolatedApi && !(username && password && archiveId),
    'Configure the isolated API or provide browser credentials and an approved test archive.');
  if(isolatedApi){
    const api=new URL(isolatedApi);
    expect(['127.0.0.1','localhost']).toContain(api.hostname);
    const cors={'access-control-allow-origin':'http://localhost:4200','access-control-allow-credentials':'true'};
    await context.route('http://localhost:8000/api/**', async route=>{
      const url=new URL(route.request().url());
      await route.fulfill({response:await route.fetch({url:new URL(url.pathname+url.search,api).href})});
    });
    await context.route('http://localhost:8000/api/public-config',route=>route.fulfill({headers:cors,json:{
      keycloak_url:'http://localhost:8080',realm:'sip-test',client_id:'archive-workbench',
    }}));
    let nonce:string|null=null;
    await context.route('http://localhost:8080/**/auth?**',route=>{
      const parameters=new URL(route.request().url()).searchParams;
      nonce=parameters.get('nonce');
      const redirect=new URL(parameters.get('redirect_uri')!);
      expect(redirect.href).toBe('http://localhost:4200/');
      redirect.hash=new URLSearchParams({state:parameters.get('state')!,code:'test-code'}).toString();
      return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(redirect.href)+')</script>'});
    });
    await context.route('http://localhost:8080/**/token',route=>{
      expect(new URLSearchParams(route.request().postData()||'').get('redirect_uri')).toBe('http://localhost:4200/');
      const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url');
      const now=Math.floor(Date.now()/1000);
      const claims={sub:'operator',preferred_username:'operator',iat:now,exp:now+3600,nonce,
        realm_access:{roles:['archive-reader','archive-operator']}};
      const token=encode({alg:'none'})+'.'+encode(claims)+'.x';
      return route.fulfill({headers:cors,json:{access_token:token,id_token:token,refresh_token:token,expires_in:3600}});
    });
    await page.goto('/');
  }else{
    const token=page.waitForResponse(response=>response.url().endsWith('/protocol/openid-connect/token') && response.ok());
    await page.goto('/');
    await page.getByRole('textbox', {name:'Username or email'}).fill(username!);
    await page.getByRole('textbox', {name:'Password', exact:true}).fill(password!);
    await page.getByRole('button', {name:'Sign In', exact:true}).click();
    const claims=JSON.parse(Buffer.from((await (await token).json()).access_token.split('.')[1],'base64url').toString());
    expect(claims.archive_id).toBe(archiveId);
  }
  await page.getByRole('textbox', {name:'New transfer title'}).fill('SIP draft test '+randomUUID());
  await page.getByRole('button', {name:'Create', exact:true}).click();
  await page.getByRole('button', {name:'Create new SIP', exact:true}).click();
  const creation=page.getByRole('dialog', {name:'Create new eCH-0160 SIP'});
  await creation.getByLabel('Submission type').selectOption('GEVER');
  await creation.getByLabel('SIP title').fill('New records');
  await creation.getByLabel('Submitting organisation').fill('Example office');
  const [created]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith('/sips/create') && response.request().method()==='POST'),
    creation.getByRole('button', {name:'Create SIP draft'}).click(),
  ]);
  expect(created.status()).toBe(201);
  const transfer=await created.json();
  const sip=transfer.sips.at(-1);
  expect(sip.files).toEqual({});
  const preparation='/api/transfers/'+transfer.id+'/sips/'+sip.id+'/preparation';
  const editor=page.getByRole('region', {name:'Versioned metadata editor'});
  await expect(editor).toBeVisible();
  await editor.getByRole('combobox',{name:'Language',exact:true}).selectOption('de');
  const classification=editor.getByRole('navigation',{name:'Ordnungssystem-Navigator',exact:true});
  const position=classification.locator('.metadata-object').filter({has:page.locator('[data-kind="ordnungssystemposition"]')}).first();
  await position.click();
  await position.focus();
  await position.press('Shift+F10');
  const menu=editor.getByRole('menu');
  const entries=menu.locator('[role="menuitem"],[role="separator"]');
  await expect(entries).toHaveText([
    'Neue Notiz','','Neue Mappe','Neues Dossier','Neue Unterposition',
    '','Umbenennen…','Nach oben','Nach unten','','Im Editor anzeigen','Name kopieren','Kennung kopieren','Metadaten-Historie',
  ]);
  await expect(menu.getByRole('separator')).toHaveCount(3);
  await expect(menu.getByRole('menuitem',{name:'Neue Notiz',exact:true})).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem',{name:'Neue Mappe',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(position).toBeFocused();
  await position.click({button:'right'});
  await menu.getByRole('menuitem',{name:'Neues Dossier',exact:true}).click();
  const blank=classification.getByRole('button',{name:'Dossier',exact:true});
  await expect(blank).toHaveAttribute('aria-current','true');
  await expect(blank.locator('.node-label')).toBeEmpty();
  const form=editor.locator('.object-editor');
  const title=form.getByRole('textbox',{name:'Titel',exact:true});
  await expect(title).toHaveValue('');
  await expect(title).toBeFocused();
  await expect(editor.locator('.creation-proposal')).toHaveCount(0);
  await editor.getByRole('textbox',{name:'Bearbeitungsgrund',exact:true}).fill('Create an additional dossier');
  const save=editor.locator('.reference-toolbar').getByRole('button',{name:'Speichern',exact:true});
  const [invalid]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith(preparation+'/commands')),
    save.click(),
  ]);
  expect(invalid.ok()).toBe(false);
  await expect(blank).toHaveAttribute('aria-current','true');
  await title.fill('Additional dossier');
  await form.getByRole('textbox',{name:'Aktenzeichen',exact:true}).fill('DOS-002');
  const dates=form.locator('[data-field-tag="entstehungszeitraum"]').getByRole('textbox',{name:'Datum',exact:true});
  await dates.nth(0).fill('2020');
  await dates.nth(1).fill('2021');
  const [createdDossier]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith(preparation+'/commands')),
    save.click(),
  ]);
  expect(createdDossier.ok(),await createdDossier.text()).toBe(true);
  const {operation}=await createdDossier.json();
  expect(operation.changes.parent_id).toBe(await position.getAttribute('data-object-id'));
  const dossierId=operation.changes.objects[0].id;
  const dossier=editor.locator('.classification-pane [data-object-id="'+dossierId+'"]');
  await expect(dossier).toHaveAttribute('aria-current','true');
  await expect(title).toHaveValue('Additional dossier');
  const fieldTags=(fields:typeof form)=>fields.evaluateAll(elements=>elements.map(element=>element.getAttribute('data-field-tag')));
  const dossierFields=form.locator('.record .working-field');
  const primaryTags=['titel','aktenzeichen','entstehungszeitraum','erscheinungsform','id'];
  expect(await fieldTags(dossierFields.filter({visible:true}))).toEqual(primaryTags);
  const idField=form.locator('[data-field-tag="id"] input');
  await expect(idField).toHaveValue(operation.changes.objects[0].source_id);
  await expect(idField).not.toBeEditable();
  await form.getByRole('button',{name:/Weitere Angaben/}).click();
  await expect.poll(()=>fieldTags(dossierFields.filter({visible:true}))).toEqual([
    ...primaryTags,'abschlussdatum','bemerkung','datenschutz','entstehungszeitraumAnmerkung','eroeffnungsdatum',
    'federfuehrendeOrganisationseinheit','formInhalt','inhalt','klassifizierungskategorie','oeffentlichkeitsstatus',
    'oeffentlichkeitsstatusBegruendung','schutzfrist','schutzfristenBegruendung','schutzfristenkategorie',
    'sonstigeBestimmungen','zusatzDaten','zusatzmerkmal',
  ]);
  await dossier.click({button:'right'});
  await expect(entries).toHaveText([
    'Neue Notiz','','Neue Mappe','Neues Dossier','Neues Dokument','Dateien hinzufügen…',
    '','Umbenennen…','Nach oben','Nach unten','','Im Editor anzeigen','Name kopieren','Kennung kopieren','Metadaten-Historie',
  ]);
  await page.keyboard.press('Escape');
  await editor.getByRole('combobox',{name:'Sprache',exact:true}).selectOption('en');
  const files=['first.txt','second.txt'].map(name=>({name,mimeType:'text/plain',buffer:Buffer.from('Record '+name)}));
  const fileDrop=await page.evaluateHandle(files=>{
    const data=new DataTransfer();
    for(const {name} of files)data.items.add(new File(['Record '+name],name,{type:'text/plain'}));
    return data;
  },files.map(({name})=>({name})));
  await dossier.dispatchEvent('dragover',{dataTransfer:fileDrop});
  await expect(dossier.locator('xpath=../..')).toHaveClass(/content-drop-target/);
  await dossier.dispatchEvent('drop',{dataTransfer:fileDrop});
  const upload=editor.getByRole('dialog', {name:'Add files…'});
  await upload.getByRole('textbox', {name:'Editing context / reason'}).fill('Add original records');
  await upload.getByRole('button', {name:/preview/i}).click();
  for(const file of files)await expect(upload.getByText(createHash('sha256').update(file.buffer).digest('hex'), {exact:false})).toBeVisible();
  await upload.getByRole('button', {name:'Save files'}).click();
  await expect(upload).toBeHidden();
  await page.getByRole('button', {name:'Back',exact:true}).click();
  const [reopened]=await Promise.all([
    page.waitForResponse(response=>response.url().endsWith(preparation) && response.ok()),
    page.getByRole('button', {name:'Open Ingest Packager'}).click(),
  ]);
  const saved=await reopened.json();
  expect(saved.nodes).toContainEqual(expect.objectContaining({id:dossierId,title:'Additional dossier'}));
  expect(Object.values(saved.content_files)).toEqual(expect.arrayContaining(files.map(file=>expect.objectContaining({
    path:expect.stringMatching('/'+file.name+'$'),sha256:createHash('sha256').update(file.buffer).digest('hex'),
  }))));
  const inventory=editor.getByRole('button',{name:'Package content',exact:true});
  await inventory.click();
  await expect(inventory).toHaveAttribute('aria-pressed','true');
  const inventoryFile=(name:string)=>editor.locator('.content-pane').getByRole('button',{name,exact:true})
    .filter({has:page.locator('[data-kind="datei"]')});
  for(const file of files)await expect(inventoryFile(file.name)).toBeVisible();
  const physicalFirst=inventoryFile('first.txt');
  const logicalSecond=editor.locator('.classification-pane').getByRole('button',{name:'second.txt',exact:true})
    .filter({has:page.locator('[data-kind="dokument"]')});
  await physicalFirst.dragTo(logicalSecond);
  const assignment=editor.getByRole('dialog',{name:'Assign file to logical structure…'});
  await expect(assignment.getByLabel('Logical destination').locator('option:checked')).toHaveText(/second\.txt/);
  await assignment.getByRole('textbox',{name:'Editing context / reason'}).fill('Also assign first.txt to the second document');
  await assignment.getByRole('button',{name:/preview/i}).click();
  await assignment.getByRole('button',{name:'Save',exact:true}).click();
  await expect(assignment).toBeHidden();
  await expect(editor.locator('.classification-pane .metadata-object [data-kind="datei"]')).toHaveCount(3);
  await expect(inventory).toHaveAttribute('aria-pressed','true');
  await expect(editor.locator('.content-pane .metadata-object [data-kind="datei"]')).toHaveCount(2);
  const [preview]=await Promise.all([context.waitForEvent('page'),inventoryFile('first.txt').dblclick()]);
  await expect(preview.getByRole('heading',{name:'first.txt',exact:true})).toBeVisible();
  await expect(preview).toHaveURL(/\?preview=working&/);
  await expect(preview.locator('pre')).toHaveText('Record first.txt');
  await preview.close();
  if(isolatedApi)await context.unrouteAll({behavior:'wait'});
});
