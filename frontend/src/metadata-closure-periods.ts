import type {MetadataObject} from './metadata-editor.types';

export function metadataClosurePeriods(nodes:MetadataObject[],language:string) {
  const groups=new Map<string,{
    key:string;category:string;period:string;ablieferung:number;ordnungssystemposition:number;dossier:number
  }>();
  for(const node of nodes){
    const kind=node.kind==='subdossier'?'dossier':node.kind;
    if(kind!=='ablieferung' && kind!=='ordnungssystemposition' && kind!=='dossier')continue;
    const value=(tag:string)=>node.fields.find(field=>field.tag===tag)?.values?.[0]?.text.trim()||'';
    const category=value('schutzfristenkategorie'),period=value('schutzfrist');
    const key=JSON.stringify([category,period]);
    let group=groups.get(key);
    if(!group){
      group={key,category,period,ablieferung:0,ordnungssystemposition:0,dossier:0};
      groups.set(key,group);
    }
    group[kind]++;
  }
  const categoryOrder=new Intl.Collator(language);
  const periodOrder=new Intl.Collator(language,{numeric:true});
  return [...groups.values()].sort((a,b)=>
    categoryOrder.compare(a.category,b.category)||periodOrder.compare(a.period,b.period));
}
