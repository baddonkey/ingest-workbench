import type Keycloak from 'keycloak-js';

export type PreferenceLanguage = 'de'|'en'|'fr'|'it';
export type SpellLanguage = 'de'|'de-CH'|'en'|'fr'|'it';
const PREFIX='ingest-workbench.preferences.';

function userKey(keycloak:Keycloak){
  const subject=typeof keycloak.tokenParsed?.sub==='string'?keycloak.tokenParsed.sub:'';
  return subject || 'anonymous';
}

export function loadPreference<T>(keycloak:Keycloak,key:string,fallback:T):T{
  try{
    const value=localStorage.getItem(PREFIX+userKey(keycloak)+'.'+key);
    return value===null?fallback:JSON.parse(value) as T;
  }catch{return fallback;}
}

export function savePreference<T>(keycloak:Keycloak,key:string,value:T){
  try{localStorage.setItem(PREFIX+userKey(keycloak)+'.'+key,JSON.stringify(value));}catch{}
}
