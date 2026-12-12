import type {MetadataNavigationRow,MetadataObject} from './metadata-editor.types';
import {documentsInFolders} from './metadata-detail-statistics';

export function metadataFilingStatistics(
  nodes:MetadataObject[],
  classificationNavigation:MetadataNavigationRow[],
  hierarchyNavigation:MetadataNavigationRow[]
) {
  const positions=nodes.filter(node=>node.kind==='ordnungssystemposition');
  const dossiers=nodes.filter(node=>node.kind==='dossier');
  const kinds=new Map(nodes.map(node=>[node.id,node.kind]));
  const excludedDocuments=documentsInFolders(nodes,classificationNavigation,hierarchyNavigation);
  const positionDepths=classificationNavigation
    .filter(row=>kinds.get(row.object_id)==='ordnungssystemposition')
    .map(row=>row.depth);
  const subdossierDepths=hierarchyNavigation
    .filter(row=>kinds.get(row.object_id)==='subdossier')
    .map(row=>row.depth);
  return {
    classificationPositions:positions.length,
    dossiers:dossiers.length,
    maxClassificationDepth:Math.max(0,...positionDepths),
    maxSubdossierDepth:Math.max(0,...subdossierDepths),
    documents:nodes.filter(node=>node.kind==='dokument' && !excludedDocuments.has(node.id)).length,
    folders:nodes.filter(node=>node.kind==='mappe').length
  };
}