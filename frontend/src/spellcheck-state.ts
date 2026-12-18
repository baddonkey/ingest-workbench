import {Injectable,signal} from '@angular/core';

export interface SpellIssue {key:string;field:string;word:string;message:string;replacements:string[]}

@Injectable({providedIn:'root'})
export class SpellcheckState {
  private values=signal(new Map<string,SpellIssue[]>());
  private ignored=signal(new Set<string>());
  private refresh=signal(0);
  set(key:string,field:string,matches:{offset:number;length:number;message:string;replacements:string[]}[],text:string){this.values.update(values=>{const next=new Map(values);next.set(key,matches.map(match=>({key,field,word:text.slice(match.offset,match.offset+match.length),message:match.message,replacements:match.replacements})));return next;});}
  clear(key:string){this.values.update(values=>{const next=new Map(values);next.delete(key);return next;});this.ignored.update(values=>{const next=new Set(values);next.delete(key);return next;});}
  ignoreWord(key:string,word:string){this.values.update(values=>{const next=new Map(values);const matches=next.get(key)||[];const remaining=matches.filter(match=>match.word.localeCompare(word,undefined,{sensitivity:'accent'})!==0);if(remaining.length)next.set(key,remaining);else next.delete(key);return next;});}
  ignore(key:string){this.ignored.update(values=>new Set(values).add(key));}
  isIgnored(key:string){return this.ignored().has(key);}
  refreshToken(){return this.refresh();}
  recheck(){this.refresh.update(value=>value+1);}
  count(){return [...this.values().entries()].reduce((count,[key,matches])=>count+(this.isIgnored(key)?0:matches.length),0);}
  all(){return [...this.values().entries()].flatMap(([key,matches])=>this.isIgnored(key)?[]:matches);}
}
