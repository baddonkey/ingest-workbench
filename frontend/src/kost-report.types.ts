export interface KostFinding {module:string;message:string;severity:'error'|'warning'|'info'|'validator_error'}
export interface KostEntry {
  id:string;scope:'package'|'file';path:string|null;reported_path:string;
  mapping:'matched'|'unmapped'|'package';check:string;format_version:string;
  outcome:'valid'|'invalid'|'recognized'|'not_assessed';findings:KostFinding[];
}
export interface KostWorkingVersion {
  source_sha256:string;
  operation_id:string|null;
  legacy_draft_id:string|null;
}
export function sameKostWorkingVersion(first:KostWorkingVersion|null|undefined,second:KostWorkingVersion|null|undefined){
  if(!first || !second)return !first && !second;
  return first.source_sha256===second.source_sha256 && first.operation_id===second.operation_id
    && first.legacy_draft_id===second.legacy_draft_id;
}
export interface KostReport {
  run_id:string;input_sha256:string;report_sha256:string|null;prepared_id:string|null;
  working?:KostWorkingVersion;
  reported_result:string|null;filename:string|null;available:boolean;reason?:string;parser_version?:number;
  checked_at?:number|null;report_path?:string;
  summary?:string;validator_error?:boolean;entries?:KostEntry[];
  file_counts?:{valid:number;invalid:number;recognized:number;not_assessed:number};
  finding_counts?:{error:number;warning:number;info:number;validator_error:number};
}

interface KostCheckCounts {
  check:string;
  invalid:number;
  error:number;
  warning:number;
  validator_error:number;
}

export function summarizeKostChecks(entries:readonly KostEntry[], language:string):KostCheckCounts[] {
  const countsByCheck=new Map<string,KostCheckCounts>();
  for(const entry of entries){
    const check=entry.check.trim();
    let counts=countsByCheck.get(check);
    if(!counts){
      counts={check,invalid:0,error:0,warning:0,validator_error:0};
      countsByCheck.set(check,counts);
    }
    if(entry.outcome==='invalid')counts.invalid++;
    for(const finding of entry.findings){
      if(finding.severity!=='info')counts[finding.severity]++;
    }
  }
  return [...countsByCheck.values()].sort((first,second)=>{
    const firstHasFailure=first.invalid>0 || first.error>0 || first.validator_error>0;
    const secondHasFailure=second.invalid>0 || second.error>0 || second.validator_error>0;
    if(firstHasFailure!==secondHasFailure)return firstHasFailure ? -1 : 1;
    return first.check.localeCompare(second.check,language);
  });
}

export function kostOutcome(entry:KostEntry):string {
  const outcome=({valid:'Valid',invalid:'Invalid',recognized:'Recognized, not validated',not_assessed:'Not assessed'})[entry.outcome];
  if(entry.findings.some(finding=>finding.severity==='validator_error'))return outcome+' · validator error';
  if(entry.outcome==='valid' && entry.findings.some(finding=>finding.severity==='warning'))return 'Valid with warning';
  return outcome;
}
