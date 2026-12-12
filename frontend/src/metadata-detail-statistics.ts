import type {MetadataNavigationRow,MetadataObject} from './metadata-editor.types';

export function metadataDetailStatistics(
  nodes:MetadataObject[],
  classificationNavigation:MetadataNavigationRow[],
  hierarchyNavigation:MetadataNavigationRow[]
) {
  const kinds=new Map(nodes.map(node=>[node.id,node.kind]));
  const groupLevels=(rows:MetadataNavigationRow[],kind:string,valueName:'positions'|'subdossiers')=>{
    const counts=new Map<number,number>();
    for(const row of rows){
      if(kinds.get(row.object_id)===kind)counts.set(row.depth,(counts.get(row.depth)||0)+1);
    }
    return [...counts].sort(([left],[right])=>left-right)
      .map(([level,count])=>({level,[valueName]:count}));
  };
  const filesByParent=new Map<string,number>();
  for(const row of hierarchyNavigation){
    if(row.parent_key && kinds.get(row.object_id)==='datei'){
      filesByParent.set(row.parent_key,(filesByParent.get(row.parent_key)||0)+1);
    }
  }
  const documentsByFileCount=new Map<number,number>();
  for(const row of hierarchyNavigation){
    if(kinds.get(row.object_id)!=='dokument')continue;
    const fileCount=filesByParent.get(row.key)||0;
    documentsByFileCount.set(fileCount,(documentsByFileCount.get(fileCount)||0)+1);
  }
  return {
    classificationLevels:groupLevels(classificationNavigation,'ordnungssystemposition','positions'),
    subdossierLevels:groupLevels(hierarchyNavigation,'subdossier','subdossiers'),
    documentsByFileCount:[...documentsByFileCount].sort(([left],[right])=>left-right)
      .map(([files,documents])=>({files,documents}))
  };
}