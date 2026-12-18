import {Component,ElementRef,OnDestroy,effect,inject,input,output,signal,viewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {MetadataField,MetadataRow} from './metadata-editor.types';
import {EditorLanguage,editorText} from './metadata-editor.locale';
import {ContextMenu,ContextMenuState} from './context-menu';
import {ArchiveApi} from './archive-api';
import {KEYCLOAK} from './identity';
import {SpellLanguage,loadPreference} from './user-preferences';
import {SpellcheckState} from './spellcheck-state';

@Component({selector:'archive-metadata-field',standalone:true,imports:[FormsModule,ContextMenu],styleUrl:'./metadata-field.css',template:`
  @if((field().tag==='zusatzDaten' || field().tag==='eigenschaft') && propertyField();as property){
    <div class="additional-data">
      <textarea class="additional-summary" rows="3" [attr.aria-label]="propertyTitle()" [value]="propertySummary()" readonly></textarea>
      <button type="button" class="additional-edit" [disabled]="disabled()" (click)="openProperties()">{{propertyEditLabel()}}</button>
    </div>
    <dialog #propertiesDialog [attr.aria-label]="propertyEditLabel()" (close)="propertyRows.set([])">
      <h3>{{propertyTitle()}}</h3>
      <form ngNativeValidate (ngSubmit)="saveProperties()">
        <div class="property-rows">
          @for(row of propertyRows();track row.id;let index=$index){
            <div class="property-row">
              <input [name]="'propertyName-'+row.id" [attr.aria-label]="text('name')" [attr.title]="text('name')" [ngModel]="row.attributes['name']" (ngModelChange)="updateProperty(index,'name',$event)" maxlength="8000" required pattern=".*\\S.*" [disabled]="disabled()">
              @if(isMultiline(property)){<textarea class="multiline" rows="3" [name]="'propertyValue-'+row.id" [attr.aria-label]="text('searchValue')" [attr.title]="text('searchValue')" [ngModel]="row.text" (focus)="scheduleSpelling(row.id,row.text)" (ngModelChange)="propertyValue(index,row.id,$event)" [maxlength]="property.max_length" [disabled]="disabled()"></textarea>}@else{<input type="text" [name]="'propertyValue-'+row.id" [attr.aria-label]="text('searchValue')" [attr.title]="text('searchValue')" [ngModel]="row.text" (focus)="scheduleSpelling(row.id,row.text)" (ngModelChange)="propertyValue(index,row.id,$event)" [maxlength]="property.max_length" [disabled]="disabled()">}
              <button type="button" class="property-move" [attr.aria-label]="text('up')" [attr.title]="text('up')" [disabled]="disabled() || index===0" (click)="moveProperty(index,-1)">↑</button>
              <button type="button" class="property-move" [attr.aria-label]="text('down')" [attr.title]="text('down')" [disabled]="disabled() || index===propertyRows().length-1" (click)="moveProperty(index,1)">↓</button>
              <button type="button" class="property-remove" [attr.aria-label]="text('removeEntry')" [attr.title]="text('removeEntry')" [disabled]="disabled()" (click)="removeProperty(index)">&times;</button>
            </div>
          }@empty{@if(field().tag==='eigenschaft'){<p>{{text('noProperties')}}</p>}}
        </div>
        <button type="button" class="property-add" [disabled]="disabled() || propertyRows().length>=(property.maximum || 200)" (click)="addProperty(property)">{{text(field().tag==='eigenschaft' ? 'addProperty' : 'addCharacteristic')}}</button>
        <div class="property-actions"><button type="button" (click)="propertiesDialog.close()">{{text('cancelSave')}}</button><button type="submit" class="property-save" [attr.title]="text('additionalDataProposal')" [disabled]="disabled()">{{text('saveChanges')}}</button></div>
      </form>
    </dialog>
  }@else{
  @for(row of renderRows();track row.id;let index=$index){
    <div class="metadata-row" (contextmenu)="rowContext($event,index)" (keydown)="rowContextKey($event,index)">
      @if(field().children.length){
        @if(dateCore();as core){<div class="date-point"><archive-metadata-field [field]="core" [rows]="row.children[core.tag]" [language]="language()" [disabled]="disabled()" (changed)="children(index,core.tag,$event)"/><details class="date-details"><summary [attr.aria-label]="text('dateAdditional')">⋯</summary>@for(child of field().children;track child.tag){@if(child.tag!==core.tag){<label>{{text(child.tag,child.label)}}</label><archive-metadata-field [field]="child" [rows]="row.children[child.tag]" [language]="language()" [disabled]="disabled()" (changed)="children(index,child.tag,$event)"/>}}</details></div>}
        @else{
        <div [class.span-fields]="field().date">@for(child of field().children;track child.tag){<fieldset><legend>{{text(child.tag,child.label)}} @if(child.minimum){<small>· {{text('required')}}</small>}</legend>
          <archive-metadata-field [field]="child" [rows]="row.children[child.tag]" [language]="language()" [disabled]="disabled()" (changed)="children(index,child.tag,$event)"/>
        </fieldset>}</div>}
      }@else{
        @if(field().choice_only){<select [attr.aria-label]="text(field().tag,field().label)" [ngModel]="row.text" (ngModelChange)="value(index,$event)" [disabled]="disabled()"><option value="" disabled>—</option>@for(choice of field().choices;track choice){<option [value]="choice">{{choice}}</option>}</select>}
        @else{@if(isMultiline(field())){<span class="spell-editor" [class.has-spell-errors]="spellMatches(row.id).length"><span class="spell-overlay" aria-hidden="true">@for(segment of spellSegments(row.id,row.text);track $index){<span [class.spell-underline]="segment.error">{{segment.text}}</span>}</span><textarea class="multiline spell-input" rows="3" [attr.aria-label]="text(field().tag,field().label)" [ngModel]="row.text" (focus)="scheduleSpelling(row.id,row.text)" (ngModelChange)="valueAndCheck(index,row.id,$event)" [disabled]="disabled()" [maxlength]="field().max_length"></textarea></span>}@else{<span class="spell-editor" [class.has-spell-errors]="spellMatches(row.id).length"><span class="spell-overlay" aria-hidden="true">@for(segment of spellSegments(row.id,row.text);track $index){<span [class.spell-underline]="segment.error">{{segment.text}}</span>}</span><input type="text" class="spell-input" [attr.aria-label]="text(field().tag,field().label)" [ngModel]="row.text" (focus)="scheduleSpelling(row.id,row.text)" (ngModelChange)="valueAndCheck(index,row.id,$event)" [disabled]="disabled()" [maxlength]="field().max_length"></span>}}
      }
      @for(attribute of field().attributes;track attribute.name){<label>{{text(attribute.name,attribute.label)}}<input [ngModel]="row.attributes[attribute.name]" (ngModelChange)="attributeValue(index,attribute.name,$event)" [disabled]="disabled()" maxlength="8000"></label>}
    </div>
  }
  @if(!rows().length && (field().maximum!==1 || field().children.length)){<p class="absent">{{text('empty')}}</p>}
  @if(!disabled() && (field().children.length || field().maximum!==1) && rows().length<(field().maximum ?? 200)){<button type="button" class="secondary" (click)="add()"><img src="/package-turbo/file-plus.svg" alt="">{{text('add')}}</button>}
  }
  <archive-context-menu [state]="contextMenu()" (closed)="contextMenu.set(null)"/>
`,styles:[`:host{display:block;min-width:0;font:inherit}textarea,select,input{display:block;width:100%;font:inherit;color:inherit;min-height:24px;height:24px;padding:2px 4px;border:1px solid var(--line,#c2d2cc);border-radius:2px;background:var(--paper,#fcfdfc);margin:0!important}textarea{resize:vertical;line-height:18px}textarea.multiline{height:60px;min-height:60px;overflow-y:auto}textarea:focus{border-color:var(--accent,#16796f)}select{background:var(--control-gradient)}fieldset{border:1px solid var(--line);margin:5px 0;padding:6px;min-width:0}legend,label{font-size:12px}small{display:none}.metadata-row{margin:0}.span-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.span-fields>fieldset{display:flex;align-items:center;gap:4px;border:0;margin:0;padding:0}.span-fields>fieldset>legend{float:left;padding:0;white-space:nowrap;font-weight:400}.span-fields archive-metadata-field{flex:1;min-width:0}.date-point{display:flex;gap:2px;min-width:0;position:relative}.date-point>archive-metadata-field{flex:1;min-width:0}.date-details{flex:none;font-size:11px}.date-details summary{padding:0 3px;min-height:24px;line-height:24px;list-style:none;color:var(--muted)}.date-details[open]{position:absolute;z-index:5;right:0;top:0;background:var(--paper);border:1px solid var(--line);padding:4px;min-width:140px;box-shadow:0 3px 8px #0002}.row-actions{display:none;gap:4px;flex-wrap:wrap}.metadata-row:focus-within>.row-actions,.metadata-row:hover>.row-actions{display:flex}.row-actions button,button{min-height:20px;padding:1px 5px;font-size:10px;border:1px solid var(--line);border-radius:2px;background:var(--control-gradient);color:inherit}img{width:13px;height:13px;vertical-align:middle;margin-right:3px}.absent{font-size:11px;color:var(--muted);margin:2px 0}textarea:disabled,select:disabled{background:var(--workspace);opacity:1;color:inherit}`]})
export class MetadataFieldEditor implements OnDestroy {
  private api=inject(ArchiveApi);private keycloak=inject(KEYCLOAK);private spellState=inject(SpellcheckState);private spellInstance=crypto.randomUUID();
  field=input.required<MetadataField>(); rows=input.required<MetadataRow[]>(); language=input<EditorLanguage>('en'); disabled=input(false);
  private spellLanguage=loadPreference<SpellLanguage>(this.keycloak,'spellLanguage','de-CH');private spellcheck=loadPreference(this.keycloak,'spellcheck',true);private spellResults=signal(new Map<string,{offset:number;length:number;message:string;replacements:string[]}[]>());private spellTimers=new Map<string,number>();private spellSequence=new Map<string,number>();private spellKeys=new Set<string>();
  changed=output<MetadataRow[]>();
  contextMenu=signal<ContextMenuState|null>(null);
  propertiesDialog=viewChild<ElementRef<HTMLDialogElement>>('propertiesDialog');
  propertyRows=signal<MetadataRow[]>([]);
  private spellRowsEffect=effect(()=>{this.spellState.refreshToken();for(const row of this.rows())this.scheduleSpelling(row.id,row.text);});
  ngOnDestroy(){for(const key of this.spellKeys)this.spellState.clear(key);for(const timer of this.spellTimers.values())clearTimeout(timer);}
  propertyTitle(){return this.text(this.field().tag==='eigenschaft'?'fileProperties':'zusatzDaten');}
  propertyEditLabel(){return this.text(this.field().tag==='eigenschaft'?'editFileProperties':'editAdditionalData');}
  propertyField(){return this.field().tag==='eigenschaft'?this.field():this.field().children.find(field=>field.tag==='merkmal');}
  propertyValues(){return this.field().tag==='eigenschaft'?this.rows():this.rows().flatMap(row=>row.children['merkmal']||[]);}
  propertySummary(){return this.propertyValues().map(row=>row.attributes['name']+': '+row.text).join('\n')||(this.field().tag==='eigenschaft'?this.text('noProperties'):'');}
  openProperties(){this.propertyRows.set(structuredClone(this.propertyValues()));this.propertiesDialog()?.nativeElement.showModal();}
  updateProperty(index:number,key:'name'|'value',value:string){this.propertyRows.update(rows=>rows.map((row,i)=>i!==index?row:key==='name'?{...row,attributes:{...row.attributes,name:value}}:{...row,text:value}));}
  addProperty(field:MetadataField){this.propertyRows.update(rows=>[...rows,this.newRow(field)]);}
  removeProperty(index:number){this.propertyRows.update(rows=>rows.filter((_,i)=>i!==index));}
  moveProperty(index:number,delta:number){this.propertyRows.update(rows=>this.reordered(rows,index,delta));}
  saveProperties(){
    if(this.field().tag==='eigenschaft')this.changed.emit(structuredClone(this.propertyRows()));
    else{
      const container=structuredClone(this.rows()[0]||this.newRow(this.field()));
      container.children['merkmal']=structuredClone(this.propertyRows());
      this.changed.emit(this.propertyRows().length?[container]:[]);
    }
    this.propertiesDialog()?.nativeElement.close();
  }
  rowContext(event:MouseEvent|KeyboardEvent,index:number){event.preventDefault();event.stopPropagation();const invoker=event.currentTarget as HTMLElement,bounds=invoker.getBoundingClientRect(),word=this.contextSpellWord(event,index),commands=[
    {label:this.text('copyValue'),icon:'copy',run:()=>{void navigator.clipboard.writeText(this.rows()[index].text).catch(()=>{});}},
    ...(word?[{label:this.text('spellcheckAddWord'),run:()=>{void this.addSpellWord(index,word);}}]:[]),
    {label:this.text('removeEntry'),icon:'x',disabled:this.disabled()||this.rows().length<=this.field().minimum,run:()=>this.remove(index)},
    {label:this.text('up'),disabled:this.disabled()||index===0,run:()=>this.move(index,-1)},
    {label:this.text('down'),disabled:this.disabled()||index===this.rows().length-1,run:()=>this.move(index,1)}];this.contextMenu.set({x:event instanceof MouseEvent?event.clientX:bounds.left,y:event instanceof MouseEvent?event.clientY:bounds.bottom,label:this.text(this.field().tag,this.field().label),invoker,commands});}
  rowContextKey(event:KeyboardEvent,index:number){if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')this.rowContext(event,index);}
  text(key:string,fallback?:string){return editorText(key,this.language(),fallback);}
  isMultiline(field:MetadataField){return field.multiline || field.max_length>200;}
  canSpellcheck(field:MetadataField){return field.spellcheckable && !field.choice_only && !field.date && !field.children.length;}
  spellMatches(id:string){return this.spellState.isIgnored(this.spellKey(id))?[]:this.spellResults().get(id)||[];}
  contextSpellWord(event:MouseEvent|KeyboardEvent,index:number){if(!this.canSpellcheck(this.field()))return '';const row=this.rows()[index];if(!row)return '';const target=event.target as HTMLInputElement|HTMLTextAreaElement|null;let start=-1,end=-1;if(target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement){start=target.selectionStart??-1;end=target.selectionEnd??start;}const matches=this.spellMatches(row.id);const selected=start>=0&&end>start?row.text.slice(start,end).trim():'';const match=matches.find(candidate=>{const word=row.text.slice(candidate.offset,candidate.offset+candidate.length);return selected?word.localeCompare(selected,undefined,{sensitivity:'accent'})===0:start>=candidate.offset&&start<=candidate.offset+candidate.length;});return match?row.text.slice(match.offset,match.offset+match.length):'';}
  async addSpellWord(index:number,word:string){const row=this.rows()[index];if(!row)return;try{await this.api.request('/api/spellcheck/dictionary',{method:'POST',body:JSON.stringify({word,language:this.spellLanguage})});const key=this.spellKey(row.id);this.spellState.ignoreWord(key,word);this.spellResults.update(values=>{const next=new Map(values);const remaining=(next.get(row.id)||[]).filter(match=>row.text.slice(match.offset,match.offset+match.length).localeCompare(word,undefined,{sensitivity:'accent'})!==0);if(remaining.length)next.set(row.id,remaining);else next.delete(row.id);return next;});this.spellState.recheck();}catch{}}
  spellSegments(id:string,text:string){const matches=this.spellMatches(id).filter(match=>match.length>0&&match.offset<text.length).sort((a,b)=>a.offset-b.offset);const segments:{text:string;error:boolean}[]=[];let position=0;for(const match of matches){const start=Math.max(position,match.offset),end=Math.min(text.length,match.offset+match.length);if(start>position)segments.push({text:text.slice(position,start),error:false});if(end>start)segments.push({text:text.slice(start,end),error:true});position=end;}if(position<text.length)segments.push({text:text.slice(position),error:false});return segments.length?segments:[{text,error:false}];}
  scheduleSpelling(id:string,text:string){const previous=this.spellTimers.get(id);if(previous)clearTimeout(previous);if(!this.canSpellcheck(this.field()) || !text.trim()){this.clearSpellResult(id);return;}this.spellTimers.set(id,window.setTimeout(()=>{this.checkSpelling(id,text);},350));}
  spellKey(id:string){return this.spellInstance+':'+id;}
  clearSpellResult(id:string){this.spellResults.update(values=>{const next=new Map(values);next.delete(id);return next;});this.spellState.clear(this.spellKey(id));}
  async checkSpelling(id:string,text:string){if(!this.canSpellcheck(this.field()) || !this.spellcheck || !text.trim()){this.clearSpellResult(id);return;}const sequence=(this.spellSequence.get(id)||0)+1;this.spellSequence.set(id,sequence);try{const result=await this.api.request<{enabled:boolean;available?:boolean;matches:{offset:number;length:number;message:string;replacements:string[]}[]}>('/api/spellcheck',{method:'POST',body:JSON.stringify({text,language:this.spellLanguage})});if(this.spellSequence.get(id)!==sequence)return;const key=this.spellKey(id);this.spellResults.update(values=>{const next=new Map(values);if(result.matches.length){next.set(id,result.matches);this.spellKeys.add(key);this.spellState.set(key,this.text(this.field().tag,this.field().label),result.matches,text);}else{next.delete(id);this.spellState.clear(key);}return next;});}catch{} }
  dateCore(){return this.field().date?this.field().children.find(f=>f.tag==='datum'):undefined;}
  renderRows(){const rows=this.rows();return rows.length?rows:(this.field().maximum===1&&!this.field().children.length?[this.newRow(this.field(),'empty')]:[]);}
  update(index:number,fn:(row:MetadataRow)=>void){const rows=structuredClone(this.rows());fn(rows[index]);this.changed.emit(rows);}
  value(index:number,text:string){if(!this.rows().length){this.emptyValue(text);return;}this.update(index,row=>row.text=text);}
  valueAndCheck(index:number,id:string,text:string){this.value(index,text);this.scheduleSpelling(id,text);}
  propertyValue(index:number,id:string,text:string){this.updateProperty(index,'value',text);this.scheduleSpelling(id,text);}
  emptyValue(text:string){const row=this.newRow(this.field(),'empty');row.text=text;this.changed.emit([row]);}
  attributeValue(index:number,name:string,text:string){this.update(index,row=>row.attributes[name]=text);}
  children(index:number,tag:string,values:MetadataRow[]){this.update(index,row=>row.children[tag]=values);}
  remove(index:number){this.changed.emit(this.rows().filter((_,i)=>i!==index));}
  private reordered(rows:MetadataRow[],index:number,delta:number){const result=[...rows];[result[index],result[index+delta]]=[result[index+delta],result[index]];return result;}
  move(index:number,delta:number){this.changed.emit(this.reordered(this.rows(),index,delta));}
  newRow(field:MetadataField,id='new-'+crypto.randomUUID()):MetadataRow{return {id,text:'',attributes:Object.fromEntries(field.attributes.map(a=>[a.name,''])),children:Object.fromEntries(field.children.map(c=>[c.tag,Array.from({length:c.minimum},()=>this.newRow(c))]))};}
  add(){this.changed.emit([...this.rows(),this.newRow(this.field())]);}
}
