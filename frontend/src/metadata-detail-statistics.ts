import type {MetadataNavigationRow,MetadataObject} from './metadata-editor.types';

export function documentsInFolders(nodes:MetadataObject[],...navigations:MetadataNavigationRow[][]) {
  const kinds=new Map(nodes.map(node=>[node.id,node.kind]));
  const rows=navigations.flat();
  const byKey=new Map(rows.map(row=>[row.key,row]));
  const folderAncestry=new Map<string,boolean>();
  const excluded=new Set<string>();
  for(const row of rows){
    if(kinds.get(row.object_id)!=='dokument')continue;
    const visited:string[]=[];
    let parent=row.parent_key;
    while(parent && !folderAncestry.has(parent)){
      const ancestor=byKey.get(parent);
      if(!ancestor)break;
      visited.push(parent);
      if(kinds.get(ancestor.object_id)==='mappe'){
        folderAncestry.set(parent,true);
        break;
      }
      parent=ancestor.parent_key;
    }
    const inside=parent ? folderAncestry.get(parent)===true : false;
    for(const key of visited)folderAncestry.set(key,inside);
    if(inside)excluded.add(row.object_id);
  }
  return excluded;
}

export function metadataDetailStatistics(
  nodes:MetadataObject[],
  classificationNavigation:MetadataNavigationRow[],
  hierarchyNavigation:MetadataNavigationRow[]
) {
  const kinds=new Map(nodes.map(node=>[node.id,node.kind]));
  const excludedDocuments=documentsInFolders(nodes,classificationNavigation,hierarchyNavigation);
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
    if(kinds.get(row.object_id)!=='dokument' || excludedDocuments.has(row.object_id))continue;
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