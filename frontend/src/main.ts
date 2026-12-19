import { bootstrapApplication } from '@angular/platform-browser';
import Keycloak from 'keycloak-js';
import { AppComponent, KEYCLOAK } from './workbench';
import { FilePreviewTab } from './file-preview-tab';

const previewStorageKey='workbench-preview-callback';
const requestedPreview=new URLSearchParams(location.search).get('preview');
const isPreview=requestedPreview==='working'||requestedPreview==='original';
const callback=new URLSearchParams(location.hash.slice(1));
const isLoginCallback=callback.has('state')&&(callback.has('code')||callback.has('error'));
const previewSearch=isPreview?location.search:isLoginCallback?sessionStorage.getItem(previewStorageKey):null;
if(isPreview)sessionStorage.setItem(previewStorageKey,location.search);

fetch('http://localhost:8000/api/public-config')
  .then(response => {
    if (!response.ok) throw new Error('Identity configuration unavailable');
    return response.json() as Promise<{keycloak_url:string;realm:string;client_id:string}>;
  })
  .then(async config => {
    const keycloak = new Keycloak({url:config.keycloak_url,realm:config.realm,clientId:config.client_id});
    await keycloak.init({
      onLoad:'login-required',pkceMethod:'S256',checkLoginIframe:false,
      // Keycloak registers the Workbench root. Keep the preview selection in this tab.
      ...(previewSearch?{redirectUri:new URL('/',location.origin).href}:{}),
    });
    if(previewSearch){
      sessionStorage.removeItem(previewStorageKey);
      history.replaceState(history.state,'','/'+previewSearch);
    }
    return bootstrapApplication(previewSearch?FilePreviewTab:AppComponent,
      {providers:[{provide:KEYCLOAK,useValue:keycloak}]});
  })
  .catch(() => {document.body.textContent='Sign-in unavailable. Start Keycloak, then reload this page.';});
