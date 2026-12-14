import {Component,OnChanges,OnDestroy,SimpleChanges,computed,inject,input,output,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {ArchiveApi} from './archive-api';
import {KEYCLOAK} from './identity';
import {KostEntry,KostReport,KostWorkingVersion,kostOutcome,sameKostWorkingVersion,summarizeKostChecks} from './kost-report.types';
import {KostFileFindings} from './kost-file-findings';
import {EditorLanguage,editorText} from './metadata-editor.locale';
import {PreparedInput} from './metadata-editor.types';

interface KostRun {
  id:string;state:string;result:'valid'|'invalid'|'error'|null;remote_status?:string;
  created:number;started:number|null;finished:number|null;actor:string;trigger:string;
  input_sha256:string;message:string|null;last_error:string|null;
  working?:KostWorkingVersion;
  errors:{module:string;message:string}[];report_sha256:string|null;report_status:string;
}
interface KostTarget {target_id:string;prepared_id:string|null;input_sha256:string|null;label:string;latest:KostRun|null;working?:KostWorkingVersion}
interface KostInventory {enabled:boolean;advisory:boolean;targets:KostTarget[]}
interface KostHistory {runs:KostRun[];next:string|null}

@Component({selector:'archive-kost-validation',standalone:true,imports:[CommonModule,KostFileFindings],
  templateUrl:'./kost-validation.html',styleUrls:['./kost-validation.css','./validation-findings.css']})
export class KostValidation implements OnChanges,OnDestroy {
  transferId=input.required<string>();sipId=input.required<string>();revision=input.required<number>();
  sourceSha256=input('');
  language=input<EditorLanguage>('en');
  targetLabels=input<Record<string,string>>({});
  preparedInputs=input<PreparedInput[]>([]);
  workingVersion=input<KostWorkingVersion|null>(null);
  runSelectorActive=input(false);
  statuses=output<Record<string,string>>();
  serviceEnabled=output<boolean>();
  reportChanged=output<KostReport|null>();
  fileSelected=output<{path:string;input_sha256:string}>();
  private readonly api=inject(ArchiveApi);
  private readonly identity=inject(KEYCLOAK);
  readonly inventory=signal<KostInventory|null>(null);
  readonly chosen=signal<string|null>(null);
  readonly targetId=computed(()=>this.chosen() ?? 'received');
  readonly selected=computed(()=>{
    const target=this.inventory()?.targets.find(item=>item.target_id===this.targetId());
    if(target?.working && !sameKostWorkingVersion(target.working,this.workingVersion()))return null;
    return target ?? null;
  });
  readonly selectedSnapshot=computed(()=>this.preparedInputs().find(record=>record.id===this.targetId())||null);
  readonly targetLabel=computed(()=>this.targetId()==='working' ? this.text('working') : this.targetId()==='received' ? this.text('receivedSip') :
    this.targetLabels()[this.targetId()] ?? this.selected()?.label ?? '');
  readonly artifactSha256=computed(()=>this.currentRun()?.input_sha256 ?? this.selectedSnapshot()?.sha256 ?? this.selected()?.input_sha256 ??
    (this.targetId()==='received' ? this.sourceSha256() : ''));
  readonly kostFindingsExpanded=signal(true);
  private readonly runs=signal<KostRun[]>([]);
  readonly next=signal<string|null>(null);
  readonly error=signal('');readonly working=signal(false);readonly historyBusy=signal(false);
  readonly downloading=signal(false);
  readonly report=signal<KostReport|null>(null);readonly reportBusy=signal(false);readonly reportError=signal('');
  readonly viewingRun=signal<KostRun|null>(null);readonly focusedPath=signal('');
  readonly currentRun=computed(()=>this.viewingRun() ?? this.selected()?.latest ?? null);
  readonly runOptions=computed(()=>{
    const latestId=this.selected()?.latest?.id;
    const options=this.runs().filter(run=>run.id!==latestId);
    const viewed=this.viewingRun();
    if(viewed && !options.some(run=>run.id===viewed.id))options.push(viewed);
    return options;
  });
  readonly overview=computed(()=>{
    if(this.reportBusy())return {message:this.text('validationReportLoading')};
    const reportError=this.reportError();
    if(reportError)return {message:reportError};
    const report=this.report(),run=this.currentRun();
    if(report && run && report.run_id===run.id && report.report_sha256===run.report_sha256 &&
       report.prepared_id===this.selected()?.prepared_id){
      if(!report.available)return {message:report.reason || this.text('validationReportMissing')};
      const checks=summarizeKostChecks(report.entries ?? [],this.language());
      return checks.length ? {checks} : {message:this.text('validationReportEmpty')};
    }
    const error=this.error(),inventory=this.inventory();
    if(error)return {message:error};
    if(!inventory)return {message:this.text('validatorLoading')};
    if(this.working() || this.active(run))return {message:this.text('validationReportPending')};
    if(!run)return {message:this.text(inventory.enabled ? 'kostNotRun' : 'validatorDisabled')};
    return {message:this.text('validationReportMissing')};
  });
  readonly outcomeFilter=signal('all');readonly severityFilter=signal('all');readonly search=signal('');
  readonly entryLimit=signal(100);readonly outcome=kostOutcome;
  readonly filteredEntries=computed(()=>{
    const query=this.search().trim().toLocaleLowerCase();
    return (this.report()?.entries||[]).filter(entry=>
      (this.outcomeFilter()==='all' || entry.outcome===this.outcomeFilter()) &&
      (this.severityFilter()==='all' || entry.findings.some(finding=>finding.severity===this.severityFilter())) &&
      (!query || [entry.path||entry.reported_path,entry.check,...entry.findings.map(finding=>finding.module+' '+finding.message)]
        .some(value=>value.toLocaleLowerCase().includes(query))));
  });
  private reportSequence=0;private reportKey='';
  private generation=0;private fetchSequence=0;private historySequence=0;
  private historyLoaded=false;
  private timer:ReturnType<typeof setTimeout>|undefined;
  private controller:AbortController|null=null;
  private attempt:{target:string;body:object}|null=null;
  canRun(){return this.identity.hasRealmRole('archive-operator');}
  readonly runDisabled=computed(()=>!this.inventory()?.enabled || this.working() || !this.selected() || this.active(this.selected()?.latest));
  isPreviousWorkingVersion(run:KostRun|null){return !!run?.working && !sameKostWorkingVersion(run.working,this.workingVersion());}
  text(key:string){return editorText(key,this.language());}
  base(){return '/api/transfers/'+this.transferId()+'/sips/'+this.sipId()+'/kost-validations';}
  active(run:KostRun|null|undefined){return !!run && run.state!=='COMPLETE' && run.state!=='SUBMISSION_UNKNOWN';}
  status(run:KostRun|null|undefined):string {
    if(!run)return 'Not run';
    if(run.state==='SUBMISSION_UNKNOWN')return 'Submission uncertain';
    if(run.result)return ({valid:'Valid',invalid:'Invalid',error:'Service error'})[run.result];
    if(run.state==='SUBMITTING')return 'Submitting';
    if(run.remote_status==='running')return 'Running';
    return 'Queued';
  }
  ngOnChanges(changes:SimpleChanges){
    const workspaceChanged=changes['transferId'] || changes['sipId'];
    if(workspaceChanged){
      this.generation++;this.controller?.abort();clearTimeout(this.timer);
      this.inventory.set(null);this.chosen.set(null);this.resetTarget();
      this.error.set('');this.working.set(false);this.downloading.set(false);
      this.serviceEnabled.emit(false);
    }else if(changes['workingVersion'] && this.targetId()==='working')this.resetTarget();
    if(this.sipId() && (workspaceChanged || changes['revision'] || changes['preparedInputs'] || changes['workingVersion']))void this.refresh();
    if(changes['runSelectorActive'] && this.runSelectorActive())void this.loadHistory();
  }
  ngOnDestroy(){this.generation++;this.controller?.abort();clearTimeout(this.timer);}
  async refresh(reloadRuns=false){
    clearTimeout(this.timer);
    const generation=this.generation,sequence=++this.fetchSequence;
    this.controller?.abort();const controller=new AbortController();this.controller=controller;
    try{
      const inventory=await this.api.request<KostInventory>(this.base(),{signal:controller.signal});
      if(generation!==this.generation || sequence!==this.fetchSequence)return;
      const previousTarget=this.selected();
      this.inventory.set(inventory);this.error.set('');
      this.serviceEnabled.emit(inventory.enabled);
      this.statuses.emit(Object.fromEntries(inventory.targets.map(target=>[target.target_id,this.status(target.latest)])));
      const selected=this.selected(),latest=selected?.latest;
      if(latest)this.runs.update(runs=>runs.map(run=>run.id===latest.id?latest:run));
      const viewed=this.viewingRun();
      if(viewed?.working && this.active(viewed)){
        const updated=await this.api.request<KostRun>(this.base()+'/runs/'+viewed.id,{signal:controller.signal});
        if(generation!==this.generation || sequence!==this.fetchSequence)return;
        if(this.viewingRun()?.id===viewed.id){
          this.viewingRun.set(updated);
          this.runs.update(runs=>runs.map(run=>run.id===updated.id?updated:run));
        }
      }
      const reportRun=this.currentRun();
      if(reportRun?.report_sha256)void this.loadReport(reportRun);
      else if(this.reportKey)this.resetReport();
      if(this.runSelectorActive() && selected && (reloadRuns || (!this.historyLoaded && !this.historyBusy()) ||
          previousTarget?.latest?.id!==latest?.id)){
        void this.loadHistory();
      }
    }catch(error){
      if(generation===this.generation && sequence===this.fetchSequence && !controller.signal.aborted)
        this.error.set(error instanceof Error?error.message:'Validation status unavailable');
    }finally{
      if(generation===this.generation && sequence===this.fetchSequence && !controller.signal.aborted &&
        (this.error() || this.active(this.viewingRun()) || this.inventory()?.targets.some(target=>this.active(target.latest))))
        this.timer=setTimeout(()=>void this.refresh(),5000);
    }
  }
  private resetTarget(){
    this.attempt=null;
    this.historySequence++;
    this.historyLoaded=false;
    this.historyBusy.set(false);
    this.runs.set([]);
    this.next.set(null);
    this.resetReport();
  }
  choose(id:string){
    this.chosen.set(id);
    this.resetTarget();
    const run=this.selected()?.latest;
    if(run?.report_sha256)void this.loadReport(run);
    if(this.runSelectorActive())void this.loadHistory();
  }
  show(id?:string){
    if(id!==undefined){
      if(id===this.targetId())this.chosen.set(id);
      else this.choose(id);
    }
    void this.refresh();
  }
  async run(){
    const target=this.selected();
    if(!target || !this.canRun() || this.runDisabled())return;
    const uncertain=target.latest?.state==='SUBMISSION_UNKNOWN';
    if(uncertain && !window.confirm('The previous submission may still be running in KOST. Submit another job and retain the uncertain attempt?'))return;
    const scope=target.working ? {working:target.working} : {prepared_id:target.prepared_id,input_sha256:target.input_sha256};
    const attemptKey=JSON.stringify(scope);
    if(this.attempt?.target!==attemptKey)this.attempt={target:attemptKey,body:{
      request_id:crypto.randomUUID(),...scope,acknowledge_uncertain:uncertain}};
    const generation=this.generation;
    this.kostFindingsExpanded.set(true);
    this.working.set(true);this.error.set('');
    try{
      await this.api.request<KostRun>(this.base(),{method:'POST',body:JSON.stringify(this.attempt.body)});
      if(generation!==this.generation)return;
      this.attempt=null;
      if(this.viewingRun())this.resetReport();
      await this.refresh();
    }catch(error){if(generation===this.generation)this.error.set(error instanceof Error?error.message:'Unable to queue validation');}
    finally{if(generation===this.generation)this.working.set(false);}
  }
  async loadHistory(append=false){
    const target=this.selected();if(!target)return;
    const generation=this.generation,sequence=++this.historySequence;
    const query=new URLSearchParams();if(target.prepared_id)query.set('prepared_id',target.prepared_id);
    if(target.working)query.set('working','true');
    if(append && this.next())query.set('before',this.next()!);
    this.historyBusy.set(true);
    try{
      const history=await this.api.request<KostHistory>(this.base()+'/runs?'+query);
      if(generation!==this.generation || sequence!==this.historySequence || this.targetId()!==target.target_id)return;
      this.runs.set(append?[...this.runs(),...history.runs]:history.runs);this.next.set(history.next);
      this.historyLoaded=true;
    }catch(error){if(generation===this.generation && sequence===this.historySequence && this.targetId()===target.target_id)this.error.set(error instanceof Error?error.message:'Run history unavailable');}
    finally{if(generation===this.generation && sequence===this.historySequence)this.historyBusy.set(false);}
  }
  async download(run:KostRun){
    const generation=this.generation;this.downloading.set(true);
    try{await this.api.download(this.base()+'/runs/'+run.id+'/report','kost-'+run.id+'.xml');}
    catch(error){if(generation===this.generation)this.error.set(error instanceof Error?error.message:'Report download failed');}
    finally{if(generation===this.generation)this.downloading.set(false);}
  }
  private resetReport(){
    this.reportSequence++;this.reportKey='';this.report.set(null);this.reportChanged.emit(null);
    this.viewingRun.set(null);this.focusedPath.set('');this.reportError.set('');this.reportBusy.set(false);
    this.outcomeFilter.set('all');this.severityFilter.set('all');this.search.set('');this.entryLimit.set(100);
  }
  async loadReport(run:KostRun){
    const key=run.id+':'+run.report_sha256;
    if(this.reportKey===key)return;
    this.reportKey=key;const generation=this.generation,sequence=++this.reportSequence;
    this.reportBusy.set(true);this.reportError.set('');
    try{
      const report=await this.api.request<KostReport>(this.base()+'/runs/'+run.id+'/findings');
      if(generation!==this.generation || sequence!==this.reportSequence)return;
      if(report.run_id!==run.id || report.input_sha256!==run.input_sha256 || report.report_sha256!==run.report_sha256
        || !sameKostWorkingVersion(report.working,run.working))
        throw new Error('Validation report binding does not match the selected run');
      this.report.set(report);this.reportChanged.emit(report);
    }catch(error){if(generation===this.generation && sequence===this.reportSequence){this.reportKey='';this.reportError.set(error instanceof Error?error.message:'Structured findings unavailable');}}
    finally{if(generation===this.generation && sequence===this.reportSequence)this.reportBusy.set(false);}
  }
  selectRun(id:string){
    const run=id==='latest' ? null : this.runOptions().find(option=>option.id===id);
    if(run===undefined)return;
    this.kostFindingsExpanded.set(true);
    this.resetReport();
    this.viewingRun.set(run);
    const selected=this.currentRun();
    if(selected?.report_sha256)void this.loadReport(selected);
    else if(run?.working && this.active(run))void this.refresh();
  }
  openFile(entry:KostEntry){
    if(!entry.path)return;
    this.focusedPath.set(entry.path);
    const report=this.report();
    if(report && !report.working && !report.prepared_id && report.input_sha256===this.sourceSha256())
      this.fileSelected.emit({path:entry.path,input_sha256:report.input_sha256});
  }
}
