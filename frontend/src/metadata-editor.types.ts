export interface MetadataRow {id:string;text:string;attributes:Record<string,string>;children:Record<string,MetadataRow[]>}
export interface PreparationNote {id:string;node_id:string;text:string;purpose:'internal'|'description-candidate';created:string;created_by:string;updated:string;updated_by:string;revision:number}
export interface ReorderGroup {parent_id:string;child_kind:string;children:{id:string;source_id:string;title:string}[]}
export interface CreationOption {parent_id:string;child_kind:string;maximum:number;fields:MetadataField[]}
export interface MetadataField {id?:string;tag:string;label:string;type:string;minimum:number;maximum:number|null;choices:string[];choice_only:boolean;max_length:number;children:MetadataField[];attributes:{name:string;label:string;required:boolean}[];date:boolean;editable?:boolean;values?:MetadataRow[]}
export interface MetadataObject {id:string;kind:string;label:string;title:string;path:string;source_id:string|null;depth:number;fields:MetadataField[]}
export type MetadataNavigator = 'classification'|'hierarchy'|'inventory';
export interface MetadataNavigationRow {key:string;object_id:string;parent_key:string|null;depth:number}
export interface MetadataTreeObject extends MetadataObject {navigation_key:string;parent_key:string|null;navigation_depth:number}
export interface MetadataFieldChange {node_id:string;field_id:string;tag:string;before:MetadataRow[];proposed:MetadataRow[];after:MetadataRow[]}
export interface MetadataImportSource {filename:string;format:'csv'|'xlsx'|'xml'|'json';data_base64:string;sha256?:string}
export interface MetadataImportRow {id:string;object_id:string;field:string;value:string;external_before:string|null;node_id:string;current:MetadataRow[];status:string;blocked:boolean}
export interface MetadataImportProposal {source:MetadataImportSource;metadata_sha256:string;input_operation_id:string|null;rows:MetadataImportRow[]}
export interface MetadataImportDecision {row_id:string;action:'apply'|'exclude';node_id:string;field:string;reason:string}
export interface MetadataImportApplication {import_id:string;decisions:MetadataImportDecision[];edits:MetadataFieldChange[]}
export interface ContentChange {action:'rename'|'replace';node_id:string;before_path:string;after_path:string;before_sha256:string;after_sha256:string;before_size:number;after_size:number;upload_filename:string|null;before_archive_sha256:string;after_archive_sha256:string}
export interface MetadataOperation {id:string;kind:string;actor:string;created:string;reason:string;before_metadata_sha256:string;after_metadata_sha256:string;evidence_sha256:string;changes:{content?:ContentChange;tag?:string;node_id?:string;before?:MetadataRow[];after?:MetadataRow[];edits?:MetadataFieldChange[];sample?:MetadataSample;sample_review?:MetadataSampleReview;metadata_import_proposal?:MetadataImportProposal;metadata_import?:MetadataImportApplication;name?:string;related_operation_id?:string;note_id?:string;note_before?:PreparationNote|null;note_after?:PreparationNote|null;parent_id?:string;child_kind?:string;before_order?:string[];after_order?:string[];objects?:{id:string;source_id:string;title:string}[]}}
export interface PreparedInput {id:string;sha256:string;evidence_sha256:string;operation_id:string;predecessor_id:string|null;metadata_sha256:string;preparation_sha256:string;actor:string;created:string;reason:string;internal_status:string}
export interface PreparedSelection {sip_id:string;prepared_id:string}
export interface SipValidationFinding {
  code:string;
  object:string;
  node_id:string|null;
  value:string;
  reference:string;
}
export interface SipValidationCheck {
  check:string;
  bar:boolean;
  assessed:boolean;
  errors:number;
  findings:SipValidationFinding[];
}
export interface SipValidationReport {
  sip_id:string;
  prepared_id:string|null;
  input_sha256:string;
  metadata_sha256:string;
  working?:{source_sha256:string;operation_id:string|null};
  checks:SipValidationCheck[];
}
export interface MetadataSample {revision:number;metadata_sha256:string;input_operation_id:string|null;algorithm:string;mode:'absolute'|'percent';size:number;seed:string;name_filter:string;reference_filter:string;population_count:number;population_sha256:string;items:{node_id:string;reference:string;name:string}[]}
export interface MetadataSampleItemReview {node_id:string;outcome:'checked'|'issue';comment:string}
export interface MetadataSampleReview {sample_id:string;metadata_sha256:string;input_operation_id:string|null;population_sha256:string;reviews:MetadataSampleItemReview[]}
export interface MetadataStatisticItem {node_id:string|null;title:string;detail:string;field_id?:string|null}
export interface PreparationStatistics {binding:{source_sha256:string;metadata_sha256:string;operation_id:string|null;revision:number};objects:Record<string,MetadataStatisticItem[]>;payload_files:MetadataStatisticItem[];payload_bytes:number;metadata_bytes:number;zip_members:number;package_file_count:number;scalar_fields:number;populated_scalar_fields:number;empty_scalar_fields:MetadataStatisticItem[];missing_required:MetadataStatisticItem[];broken_references:MetadataStatisticItem[];unreferenced_payload:MetadataStatisticItem[]}
export interface MetadataWorkspace {sip_id:string;source_sha256:string;profile:string;schema_version:string;revision:number;nodes:MetadataObject[];content_files:Record<string,{path:string;sha256:string;size:number}>;statistics:PreparationStatistics;navigation:Record<MetadataNavigator,MetadataNavigationRow[]>;notes:PreparationNote[];reorder_groups:ReorderGroup[];creation_options:CreationOption[];history:MetadataOperation[];prepared_inputs:PreparedInput[];state:{head:string|null;metadata_sha256:string;undo:unknown[];redo:unknown[];changed:boolean;legacy_draft_id:string|null}}
