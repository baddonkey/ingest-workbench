import {Component, inject, signal} from '@angular/core';
import {ArchiveApi} from './archive-api';
import {EditorLanguage,editorText} from './metadata-editor.locale';
import {PackageNodeDetail} from './package-handler.types';
import {RichPreview} from './rich-preview';

export function openFilePreview(transfer:string,sip:string,file:string,working:boolean,language:EditorLanguage='en'){
  const query = new URLSearchParams({preview:working?'working':'original',transfer,sip,file,language});
  window.open('/?'+query,'_blank','noopener');
}

@Component({
  selector:'archive-app',
  imports:[RichPreview],
  template:`
    <main class="preview-page">
      @if(detail();as content){
        <header><h1>{{content.file?.title}}</h1><button type="button" (click)="download()">{{text(working?'contentDownload':'previewDownload')}}</button></header>
        @if(content.preview?.available){
          <pre>{{content.preview?.text}}</pre>
          @if(content.preview?.truncated){<p>{{text('previewTextTruncated')}}</p>}
        }@else if(content.rich_preview?.available){
          <archive-rich-preview [detail]="content" [contentPath]="contentPath" [language]="language" [autoLoad]="true" [working]="working"/>
        }@else{
          <p role="status">{{text('previewUnavailable')}}</p>
        }
      }@else if(!error()){<p role="status">{{text('previewLoading')}}</p>}
      @if(error()){<p role="alert">{{error()}}</p>}
    </main>`,
  styles:`
    .preview-page{max-width:1100px;margin:0 auto;padding:24px}
    header{display:flex;gap:16px;align-items:center;justify-content:space-between;height:auto;margin-bottom:20px}
    h1{font-size:22px;overflow-wrap:anywhere}
    button{flex:none}
    pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:none;background:white;padding:16px}
  `,
})
export class FilePreviewTab {
  private readonly api=inject(ArchiveApi);
  private readonly query=new URLSearchParams(location.search);
  readonly detail=signal<PackageNodeDetail|null>(null);
  readonly error=signal('');
  readonly language:EditorLanguage=({de:'de',fr:'fr',it:'it'} as const)[this.query.get('language') as 'de'|'fr'|'it'] ?? 'en';
  readonly working=this.query.get('preview')==='working';
  readonly contentPath:string;

  constructor(){
    const [transfer,sip,file]=['transfer','sip','file'].map(key=>encodeURIComponent(this.query.get(key)||''));
    const base='/api/transfers/'+transfer+'/sips/'+sip;
    const details=this.working?base+'/preparation/files/'+file+'/preview':base+'/nodes/'+file;
    this.contentPath=this.working?base+'/preparation/files/'+file:details+'/content';
    if(transfer&&sip&&file)void this.load(details);
    else this.error.set(this.text('previewUnavailable'));
  }

  text(key:string){return editorText(key,this.language);}

  private async load(path:string){
    try{
      const detail=await this.api.request<PackageNodeDetail>(path,{signal:AbortSignal.timeout(20_000)});
      if(!detail.file)throw new Error(this.text('previewUnavailable'));
      document.title=detail.file.title+' · Ingest Workbench';
      this.detail.set(detail);
    }catch(error){
      console.debug('File preview unavailable',error);
      this.error.set(this.text('previewUnavailable'));
    }
  }

  async download(){
    const file=this.detail()?.file;
    if(!file)return;
    try{await this.api.download(this.contentPath,file.title);}
    catch(error){this.showError(error);}
  }

  private showError(error:unknown){
    this.error.set(error instanceof Error?error.message:this.text('previewFailed'));
  }
}
