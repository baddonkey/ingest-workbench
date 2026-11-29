import { bootstrapApplication } from '@angular/platform-browser';
import Keycloak from 'keycloak-js';
import { AppComponent, KEYCLOAK } from './workbench';

fetch('http://localhost:8000/api/public-config')
  .then(response => {
    if (!response.ok) throw new Error('Identity configuration unavailable');
    return response.json() as Promise<{keycloak_url:string;realm:string;client_id:string}>;
  })
  .then(async config => {
    const keycloak = new Keycloak({url:config.keycloak_url,realm:config.realm,clientId:config.client_id});
    await keycloak.init({onLoad:'login-required',pkceMethod:'S256',checkLoginIframe:false});
    return bootstrapApplication(AppComponent,{providers:[{provide:KEYCLOAK,useValue:keycloak}]});
  })
  .catch(() => {document.body.textContent='Sign-in unavailable. Start Keycloak, then reload this page.';});
