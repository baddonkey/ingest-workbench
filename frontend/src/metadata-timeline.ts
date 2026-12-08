import {MetadataObject,MetadataRow} from './metadata-editor.types';

type TimelineDate = {value:number;axisValue:number;label:string};
type TimelineBound = TimelineDate|'open';
type TimelineRow = {kind:string;start:TimelineBound|null;end:TimelineBound|null;omitted:number};

const groups = [
  {kind:'provenienz',tag:'existenzzeitraum'},
  {kind:'ablieferung',tag:'entstehungszeitraum'},
  {kind:'ordnungssystem',tag:'anwendungszeitraum'},
  {kind:'dossier',tag:'entstehungszeitraum'},
  {kind:'dokument',tag:'entstehungszeitraum'}
];

function bound(point:MetadataRow|undefined,end:boolean):TimelineBound|null {
  const raw=point?.children['datum']?.[0]?.text.trim().replace(/\s+/g,' ')||'';
  if(raw==='keine Angabe')return 'open';
  const match=/^(\d{4})(?:-(\d{2})-(\d{2}))?(?:Z|[+-]\d{2}:\d{2})?$/.exec(raw);
  if(!match)return null;
  const year=Number(match[1]),month=match[2]?Number(match[2]):end?12:1,day=match[3]?Number(match[3]):end?31:1;
  if(year===0)return null;
  const parsed=new Date(0);
  parsed.setUTCFullYear(year,month-1,day);parsed.setUTCHours(0,0,0,0);
  if(parsed.getUTCFullYear()!==year || parsed.getUTCMonth()!==month-1 || parsed.getUTCDate()!==day)return null;
  const approximate=['true','1'].includes(point?.children['ca']?.[0]?.text.trim()||'');
  const value=parsed.getTime();
  // A year-only end reaches the boundary at the start of the following year.
  if(end && !match[2])parsed.setUTCFullYear(year+1,0,1);
  return {value,axisValue:parsed.getTime(),label:(approximate?'ca. ':'')+raw};
}

export function metadataTimeline(nodes:MetadataObject[]) {
  const rows:TimelineRow[]=groups.map(({kind,tag})=>{
    let start:TimelineBound|null=null,end:TimelineBound|null=null,omitted=0;
    for(const node of nodes.filter(node=>node.kind===kind || (kind==='dossier' && node.kind==='subdossier'))){
      for(const range of node.fields.find(field=>field.tag===tag)?.values||[]){
        const from=bound(range.children['von']?.[0],false),to=bound(range.children['bis']?.[0],true);
        if(!from || !to || (from!=='open' && to!=='open' && from.value>to.value)){omitted++;continue;}
        if(from==='open' || !start || (start!=='open' && from.value<start.value))start=from;
        if(to==='open' || !end || (end!=='open' && to.value>end.value))end=to;
      }
    }
    return {kind,start,end,omitted};
  });
  const dates=[...new Set(rows.flatMap(row=>[row.start,row.end].flatMap(bound=>bound && bound!=='open'?[bound.axisValue]:[])))].sort((a,b)=>a-b);
  // Reserve space at each open edge and between adjacent date labels.
  const ticks=dates.map((date,index)=>({
    date,position:dates.length===1?50:6+5*index+((date-dates[0])/(dates[dates.length-1]-dates[0]))*(88-5*(dates.length-1))
  }));
  const positions=new Map(ticks.map(tick=>[tick.date,tick.position]));
  const position=(date:TimelineBound,end:boolean)=>{
    if(date==='open')return end?100:0;
    return positions.get(date.axisValue)!;
  };
  return {ticks,hasBars:rows.some(row=>row.start && row.end),rows:rows.map(row=>({
    ...row,bar:row.start && row.end?{start:position(row.start,false),end:position(row.end,true)}:null
  }))};
}
