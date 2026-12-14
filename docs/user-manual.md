# Ingest Workbench user manual

This guide walks an archivist through a local reference workflow: receiving
eCH-0160 submissions, inspecting and preparing them, and combining one or more
SIPs into one AIP candidate per transfer. It uses the English interface; some workspace
controls also offer German, French and Italian.

> **Important:** This is an educational reference application, not a production
> archival acceptance system. Receipt checks, optional SIP validation,
> independent review, candidate authorization, institutional approval and
> archival acceptance are different decisions. Building a candidate does not
> deposit it in a repository or accept it in a descriptive system.

The [specification](specification.md) defines the product contract, local
operations and current limitations. Screenshots show demonstration transfers
using sample SIPs; names, counts and dates will differ in your work.

## Contents

- [Get started](#get-started)
- [Receive a SIP](#receive-a-sip)
- [Explore the Ingest Packager](#explore-the-ingest-packager)
- [Prepare metadata and structure](#prepare-metadata-and-structure)
- [Inspect validation results](#inspect-validation-results)
- [Freeze, validate and select a prepared version](#freeze-validate-and-select-a-prepared-version)
- [Arrange, review and build](#arrange-review-and-build)
- [Evidence and preservation context](#evidence-and-preservation-context)
- [Troubleshooting](#troubleshooting)

## Get started

1. Start the local stack as described in the [README](../README.md#start-with-podman).
   On Windows, run `./scripts/start_local.ps1` from the repository root.
2. Open [the workbench](http://localhost:4200/) and sign in through Keycloak.
   Use an account provisioned in the shared mor-oais realm. A realm administrator
   must configure the workbench client and roles before the first sign-in.
3. Use an operator account to create transfers, prepare submissions and build
   candidates. Independent review is disabled by default; a separate authorized
   reviewer is needed only when enabled in server configuration. A reader can
   inspect evidence but cannot perform operator actions.

The **Transfers** overview lets you search by title or status and sort by title,
status, SIP count or revision. Select a row to open it. Scroll the list or use
**Load more transfers** for additional results. **Refresh** reloads current
data; the list is not a frozen snapshot.

To try the same kind of example shown below, obtain the eCH 1.3 FILES reference
SIP using the [fixture instructions](specification.md#reference-sip-fixtures).
The sample ZIPs are distributed separately. For your own work, use a SIP you
are authorized to inspect; do not upload sensitive material to a shared demo.

## Receive a SIP

![Packages view showing a received SIP, its original filename, digest and three dossier summaries](images/packages.png)

1. In **Transfers**, enter a **New transfer title** and select **Create**.
   The new transfer opens at **Packages**.
2. Under **Add an eCH-0160 SIP**, select the profile declared by the
   submission, choose the ZIP and select **Inspect & add SIP**. The local
   compressed upload limit is 64 MiB.
3. Read any error or finding before continuing. On success the SIP card shows
   **Internal checks passed**, the original upload filename, SHA-256 digest,
   payload count and top-level dossiers. Expand a dossier to inspect its
   submitted metadata.
4. Repeat for additional SIPs in the same transfer while receipt remains
   available. Each SIP keeps its own profile and source evidence.

Select the actual eCH profile: the workbench does not automatically upgrade
submissions. Internal checks include ZIP safety, trusted schema validation,
submitted fixity, inventory and references. A pass is not a format-validation
verdict or archival acceptance. The original bytes remain retained.

## Explore the Ingest Packager

Select **Open Ingest Packager** on a SIP card.

![Ingest Packager with expanded classification and dossier navigators, metadata fields and the sampling panel](images/workspace.png)

| Area | Use |
| --- | --- |
| **Classification navigator** | Expand or collapse the classification hierarchy and select a record or referenced file. |
| **Dossiers** | Browse dossier descendants and referenced files, with reference, date and medium columns. |
| **Package content** | Browse the physical package and its folder/file hierarchy. |
| Upper-right editor | View the currently selected object's fields; **Secondary fields** reveals more available fields. Select another object in the navigator to switch; there are no open-object tabs to manage. |
| Lower-right tools | Open Validation help, sampling, notes, changes, metadata search or edit history. Object creation and reordering controls open through the navigator actions. |
| Bottom status bar | See pending proposals and enter the **Editing context / reason** used for attributable actions. |

The **Overview** header shows the **Package type** and summarizes the record
media declared in the metadata. The medium is blank if none is declared.
The **Package** panel also
appears below **Submission** and **Provenance** and shows this read-only value. Expand **Secondary
fields** for the accession dossier reference, the read-only schema version
declared by the SIP, and additional metadata, in that order.

The **Submission** form starts with **Submitting organisation**, **Submission
number** and **Submission type**. Expand **Secondary fields** for submission
parts, offer number, remarks, appraisal decision and closure form references,
and additional metadata.

The **Classification scheme** form shows **Name**, **Generation**, **Period of
use**, **Shared use** and **Remarks**, in that order. Other available fields
remain under **Secondary fields**.

If an optional group such as **Creation date range** is empty, choose **Add value**
to reveal its fields. Use the main toolbar's **Save** to persist the change.

Under **Secondary fields**, **Additional metadata** shows a read-only summary
box that stays blank when there are no characteristics. Use **Edit additional
metadata...** to open the dialog and edit characteristic
names and values; add or remove rows, or use **Move up** and **Move down**
to change their order. **Cancel** (or Escape) leaves
the current proposal unchanged. The dialog's **Save** updates the pending
proposal; use **Save** in the main toolbar and provide an editing reason to
persist it. The full-width **+ Characteristic** button adds another row.
Removing every row removes the optional additional-metadata container.

![Additional metadata dialog with characteristic names, values, and controls to add, move, or remove rows](images/additional-metadata.png)

The **File** form shows **Name** and **ID** first. Expand **Secondary fields**
for **Properties**, **Original name**, **Checksum algorithm** and **Checksum**,
in that order. Name, ID and fixity fields remain protected. **Edit file
properties...** uses the same compact name/value dialog and pending-proposal
workflow as additional metadata; removing every row removes all properties.

![File metadata with protected name and ID above the secondary properties, original name and checksum fields](images/file-metadata.png)

![Selected file with classification navigator, contextual breadcrumb trail and metadata editor](images/nested-records.png)

The navigators are independently scrollable. Expand branches to follow nested
dossiers, folders, documents and files. Selecting an item in the classification
navigator reveals and scrolls to it in the active Dossiers or Package content
view, expanding its ancestors and clearing a filter if it hides the selection.
The view switches only if the item is available exclusively in the other view.
The same file can appear
under more than one logical owner without becoming a different file.
The breadcrumb trail below the package summary shows the selected object's
path, with type badges and separators. Click an ancestor to open its metadata;
the final item marks the current object. The path follows the navigator used
to select the object, so logical references and physical package paths remain
distinct.
Use the horizontal splitter between the editor and tools to give either pane
more space. The search box in the lower navigator filters that navigator;
**Search metadata** searches applied metadata values in the lower-right tools
pane, leaving both navigators and the editor visible. The query and match count
sit above the results table. Selecting an object name opens its metadata in the
editor without closing the search or discarding its results. The header search
box opens the same search pane; results update as you type.

Expand **Search filters** to combine object type, metadata field, name/identifier/
path and an inclusive date period. Dates match an overlapping known date or
period on the object; unknown dates are not treated as matches. **Reset filters**
clears these restrictions without clearing the text query. The version line
identifies the applied working head and metadata digest (full identifiers appear
in its tooltip); unsaved proposals and historical versions are not searched.
Finding severity filters are available only when the selected validation
report matches this exact input, including its original/frozen artifact identity.
A report from another artifact is not substituted even when the ZIP digests match.

![Metadata search with combined object, field, identifier and date filters and the applied-version identity](images/metadata-search.png)

![Package content navigator expanded through the package header and schema folder](images/package-content.png)

For the retained source rather than working metadata, choose **Package** >
**Inspect original**. The read-only view offers classification and ZIP-member
navigation, source metadata, original downloads and supported text previews.
Switch back to **Edit working metadata** to continue preparation. A prompt
protects unsaved proposals when leaving the editor.

### Rename or replace payload files

Select a payload file in either navigator. **Rename...** in its context menu or
toolbar opens a reviewed filename change; **Replace file content** selects new
bytes without implicitly renaming the file. The Name, ID and checksum fields
remain protected in the metadata form. Header and schema files cannot be changed.

Enter an **Editing context / reason**, choose **Preview content change**, and
review the before/after paths, sizes and SHA-256 digests. Preview does not retain
an operation. Editing the filename, source or reason invalidates that preview.
**Apply content change** records one attributable, retryable operation and one
undo step. Replacement recomputes the submitted checksum using the file's existing
declared algorithm; file IDs, logical references and existing notes remain linked.
Original and replaced bytes stay retained in the preparation evidence.
If an Apply acknowledgement is lost, keep the proposal unchanged and retry
**Apply content change**; the server deduplicates the operation. Closing the
local proposal does not undo an operation already retained by the server.

Use **Package > Download working SIP** for the selected package's current applied
head, excluding pending proposals. Historical file-change events also offer that
exact version's working SIP. This download is not a freeze or an approval.
After applying changes, freeze a successor before candidate creation; when
independent review is enabled, review and authorize it again. **Preview original content** still deliberately shows
the retained original file, not its replacement.

Local limits remain 256 MiB expanded SIP, 64 MiB SIP ZIP and 256 MiB replacement
source. Preparation/freeze evidence has additional 256 MiB expanded / 64 MiB ZIP
limits. A working SIP below its size limit can therefore still exceed the frozen
evidence limit, which includes the prepared SIP and retained history. Refusal
does not discard applied work or publish a partial freeze; earlier versions and
Undo remain available. These are bounded local workflows, not large-scale
streaming qualification.

![Replacement review showing retained file identity, reason and before/after byte digests before Apply](images/content-editing.png)

### Preview original file content

Select a file and choose **Preview original content**, then **Load preview**.
The same action is available in **Inspect original**. The dialog always identifies
the retained original SIP and file SHA-256, even when opened from the working
metadata editor. Opening or closing it does not discard unsaved metadata proposals
or record a preparation change.

- Images: PNG, JPEG, GIF, WebP, supported classic TIFF and gray/RGB boxed
  JPEG-2000 (`.jp2`), up to 8 MiB, 8192 pixels per side and 16,000,000 pixels.
  Only the first image/TIFF/animation frame is shown.
- PDF: up to 12 MiB and 200 pages. Use **Previous** and **Next** to change pages.
  Pages are painted onto a canvas; submitted scripts, links, forms and annotations
  are not exposed as interactive content.
- Audio/video: supported WAV, MP3, Vorbis/Opus Ogg, M4A, MP4 and WebM files,
  up to 32 MiB and two hours, using the browser's available codecs and native
  controls. Playback never starts automatically. Video uses the same dimension
  limits as images.

Preview loading/rendering has a 20-second deadline per operation. Source size and
SHA-256 are checked before decoding. Unsupported content, HTML, SVG, oversized
files and decoder errors remain downloadable originals, with an explicit reason
instead of an invented preview. Closing the dialog stops playback and releases
preview resources.

Previews can omit unsupported or oversized content, especially within PDFs;
they are neither fidelity/completeness checks nor format validation. Browser-side
limits are not malware quarantine or isolated parser memory quotas. Previewing
does not change receipt checks, SIP-Validation, candidate authorization or
external archival acceptance.

![Read-only original TIFF preview with source digests, explicit limits and download controls](images/content-preview.png)

### Inspect preparation statistics

Select **Statistics** below the metadata editor. The panels reflect applied
metadata; unsaved proposals do not contribute.

- **Time periods** compares the earliest start and latest end for records
  creators, submissions, classification systems, dossiers (including subdossiers)
  and documents. The shared axis shows **open** at both ends. An explicit
  **keine Angabe** extends the bar to the dashed boundary on that side.
  For an end date given only as a year, the axis marks the start of the next
  year so the bar covers the whole stated year. A missing period has no bar.
  Periods with missing, invalid or reversed bounds are excluded and counted.
  Gaps between separate periods are not shown.
- **Closure periods** groups submissions, classification positions and dossiers
  (including subdossiers) by their recorded closure category and period. Blank
  fields stay blank; the table does not infer or calculate closure periods.
- **Filing structure** reports classification-position, top-level dossier,
   document and folder counts, plus the deepest classification-position and
   subdossier levels. Depth follows the relevant navigator tree: first-level
   classification positions and subdossiers are level 1. The document count
   excludes documents inside a Mappe, including nested Mappen.
- **Technical details** shows the applied `metadata.xml` size in MB, rounded to
   two decimal places, and a count of files in the original ZIP excluding its
   `metadata.xml`, XSD files, and XML files with a PREMIS root and namespace.
   Other XML files, including those that cannot be parsed, remain counted. This
   is an approximate comparison, not a validated reference-application rule.
- **Classification system details** and **Dossier details** count positions and
   subdossiers by hierarchy level. **Document details** groups documents by how
   many files they reference, excluding documents inside a Mappe. References to
   PREMIS files are counted for the remaining documents.
Inspect SIP validation reports in **Validation help** and use metadata search
to find objects by their findings. Receipt checks and archival acceptance have
their own workflows.

![Preparation statistics showing time periods, closure periods, filing structure and the filtered technical file count](images/preparation-statistics.png)

## Prepare metadata and structure

### Change metadata

1. Select an object in a navigator and edit an available field. Required fields
   are marked with an asterisk. Use **Secondary fields** where appropriate.
2. Open **Changes** to inspect pending proposals and their before/after values.
   Proposals remain in the browser until applied or discarded.
3. Select **Save** and supply an **Editing context / reason** when prompted.
   Wait for the operation to finish and check any reported error. Applied
   changes are attributable and retained; the original SIP is not overwritten.
4. Use **Edit history** to inspect events, actors, values and checksums. Reorders
   show a short position summary instead of old and new field values. Open the
   reorder event and expand **Order details** to see both full sequences. Open an
   event for details, comparison and evidence downloads. **Undo**, **Redo** and
   supported restore actions require a reason and add history rather than
   erasing it.

**Save** applies all pending field proposals across the opened SIP as one atomic
operation, with one reason, revision and undo step. Its history and METS/PREMIS
evidence retain every field's object identity and before/after values. If any
proposal fails validation or the working baseline changed, none are applied and
the proposals remain available for review. After a lost acknowledgement,
retrying the unchanged save retrieves the same retained operation rather than
applying it again. Reloading or leaving can discard unsaved proposals.

### Apply a reviewed bulk metadata change

1. Save or discard other proposals, then use **Search metadata** and its filters
   to identify the objects to change. **Bulk change…** is available for 1-200
   distinct matching objects with a common editable scalar, single-valued field.
   Protected, structured, attributed and repeated fields are excluded.
2. Select **Bulk change…**, choose the **Metadata field**, enter the **New value
   for all matching objects**, and supply an **Editing context / reason**.
3. Select **Preview bulk change**. The server validates the complete proposal
   against the current baseline and trusted schema without saving it. Review
   every object's **Before** and **After** values. Already-equal values are
   skipped; a proposal with no changes cannot be applied.
4. Select **Apply reviewed changes**. Changing the field, value or reason requires
   a new preview. A stale baseline or invalid field rejects the entire change.

The applied batch retains a shared actor and reason, per-object field evidence,
one revision and one undo step. After a lost acknowledgement, retry **Apply
reviewed changes** without changing the proposal to retrieve the same operation.
This action changes metadata only; it does not rename or move payload files.

![Reviewed bulk metadata proposal listing every dossier's before and after title, proposed metadata digest and explicit Apply action](images/bulk-metadata.png)

### Import and review external metadata

1. Save or discard other proposals, then select **Tools > Import metadata**.
   Download a CSV, XLSX or JSON template for the selected object, or
   **metadata.xml** for the complete current metadata document.
2. Select an **External metadata file**, supply an **Editing context / reason**,
   and select **Retain import proposal**. This retains the exact original bytes
   and SHA-256 without changing the working XML or adding an undo step.
3. Review every source row, its identity/conflict status, current **Before**
   value and imported **After** value. Resolve unknown identities with
   **Target object** and **Metadata field**. Canonical editor IDs and unique
   native XML IDs are supported. Choose **Use imported value**, or **Exclude**
   with a **Reason for exclusion**, for every row. An external baseline conflict
   is not accepted automatically; protected or unsupported XML changes must be
   excluded.
4. Select **Preview reviewed import**. Review every actual change and the
   proposed metadata digest, then select **Apply reviewed changes**. Changing
   decisions, mappings, exclusion reasons or the editing reason requires another
   preview. A late invalid value rejects the entire application.
5. **Undo** reverses the complete applied import in one step. If all rows are
   excluded, **Retain review without metadata changes** preserves those
   decisions without rewriting XML or adding an undo step.

Supported sources are UTF-8 CSV/JSON (a BOM is accepted), text-only single-sheet
XLSX without formulas, and eCH-0160 XML matching the SIP's trusted profile.
Table rows use `object_id`, `field`, `value` and optional `before`; JSON is an
array of these records. CSV templates use JSON-string `value_json`/`before_json`
columns to preserve exact text without spreadsheet-formula execution. XLSX
templates contain text cells. Limits are 256 KiB per original source, 2,000
source rows, 200 changed/unresolved fields and 4 MiB expanded XLSX data.

Application currently supports editable scalar, single-valued fields only,
not structured/repeated fields, IDs, payload paths, hierarchy or file changes.
An intervening operation makes a proposal historical: use **Create successor
for current version** and review it against the current baseline. Original
sources and prior decisions remain retained in history and METS/PREMIS evidence.
Use **Download original source** to retrieve the exact submitted file. After a
lost acknowledgement, retry the unchanged Retain/Apply action to retrieve the
same operation. None of these preparation decisions is archival acceptance.

![External metadata import showing retained source identities, explicit conflict mapping, protected-field exclusion and reviewed before/after changes](images/metadata-import.png)

### Work with hierarchy, notes and samples

- Select a suitable parent and use the navigator's **+** button to see available object
  creation actions. Supply the required fields and reason, **Preview
  creation**, inspect the proposal, then **Create objects**. Available object
  types depend on the selected parent and profile.
- Drag a row above or below a sibling of the same kind in the navigator.
  Dropping saves the order immediately, without a preview, note or reason prompt.
  Use **Move up** or **Move down** in the row's context menu as an alternative.
  Save or discard other pending changes first.
  Existing process and activity notes follow their objects when they are reordered,
  even where the SIP schema does not define an XML ID. Cross-parent moves are not
  part of this action.
- Select an object and use **New note** or **Notes** to record object-linked
  preparation context. Notes can be internal or marked as a description
  candidate; they are not published automatically.
- In **Sample**, choose a count or percentage, enter a size and select
  **Draw**. Select a result to open its dossier, or **Export** the CSV.
  Expand **Criteria and seed** to restrict dossier names/references or supply a
  reproducible seed; a blank seed produces a new random seed. Percentage sizes
  round up and the local limit is 500 selections. The result identifies its
  population, algorithm, seed and exact applied metadata version.
- **Draw** remains read-only. To retain its exact selections, use **Retain
  sample** and provide a reason. **Retained samples** reopens earlier draws.
  Unsaved field proposals must be saved or discarded before retaining a draw.
- For a retained sample, choose **Review sample**. Record **Checked** or
  **Issue found** for every selected dossier; issues require a comment. Add a
  reason and use **Retain review**. Actor, time, reason, selections and per-item
  outcomes remain in the preparation history. **Cancel** discards only the
  unapplied review notes.
- **Download sample evidence** downloads METS/PREMIS-linked preparation evidence
  through the latest retained review, or the draw if not yet reviewed. CSV
  export contains the selected names/references, not the complete review
  evidence. Later edits preserve earlier selections, labels and review notes;
  a warning identifies differing current metadata. Selecting an old result
  opens the current object only if that identity still exists.

![Retained sample review with explicit per-dossier outcomes, issue comments and an editing reason](images/sample-review.png)

Sampling and sample-review notes support preparation. They do not replace full
validation, an independent review when required, candidate authorization or
external archival acceptance.

![Edit history showing a sibling move from position 1 to 3, its undo and redo, and a separate note event](images/sibling-reorder-history.png)

To see the exact sequence, click a reorder, undo or redo event in **Edit
history** and expand **Order details**. The numbered **Before** and **After**
lists describe that event, not the current navigator order.

![An undo event with Order details expanded to show both numbered sibling sequences](images/sibling-reorder-details.png)

See the [package preparation contract](specification.md#package-preparation-contract)
for current limits.

## Inspect validation results

Open **Validation** in the upper editor and choose a version from **Validated
artifact**. **Validation help** (**Validierungshilfe** in German) shows the
selected version’s internal findings and KOST report together in the lower
pane. Select **Internal findings** or **KOST findings** to expand or collapse
its section. Choose **Internal**, **KOST**, or **Both** under **Checks to run**, then
click **Run checks**. With **Working version**
selected, KOST checks the saved work directly. The workbench retains the SIP
bytes for that run. Use **Refresh SIP Validator status** to check for updates
to an existing KOST run.
The optional external validator provides advisory results for the exact SIP
bytes it assessed. Each new snapshot has its own validation status.
**SIP Validator service is not configured** means the SIP is unassessed by
the external service. The integration uses the separately operated
[sip-validator service](https://github.com/baddonkey/sip-validator).

A snapshot has the same label wherever it appears, for example
**Snapshot 2 · f06e77de**. The number follows creation order and the suffix
comes from its retained ID. **Validation help** also shows its creation time
and reason. In **SIP Snapshot**, use **Inspect this version’s results** to
select that artifact and display its findings. **Shown in Validation help**
marks the selected card while the lower panel is open. Switching tabs
preserves the artifact selection.

**Validation overview** (**Validierungsübersicht** in German) groups the selected
artifact’s checks below the selector. The **Source** column identifies the
workbench’s internal checks and the external KOST checks. After saving metadata
changes, **Working version** shows the internal checks for the applied SIP.
The **BAR SIP 4.2**
label identifies rules specific to that reference. Click a nonzero internal
count to filter the internal findings to that check. Use **All findings** in
**Validation help** to clear the filter. Checksum results use
the verification recorded at receipt or freeze. **Folder name length** shows
**Not assessed** because the Release 2022 manual specifies a full-path limit.

Each KOST check shows totals for invalid results, errors, warnings, and validator
errors. Choose an earlier **Validation run** beside **Validated artifact** to see
its summary and findings. **Latest run** shows when the most recent run for the
selected SIP or saved working version was requested. Earlier working versions are
labeled in the list. Use **Load older runs** when the list has more results.

The validation figures show an example KOST report for the saved sample SIP.

![Validation overview for a saved working SIP with a timestamped KOST run, check totals by source and Validation help below](images/validation-overview.png)

When a report is available, filter the package/file table by outcome, severity
or text, expand findings and select a mapped file where available. Download the
selected run’s retained XML from the **Validation help** header.

![Validation help with Internal findings collapsed and KOST findings open, showing report filters and the XML download](images/validation-help.png)

The KOST-specific overview and help regions can also be captured independently
when documenting a deployment or updating the example report:

![KOST validation overview with per-check outcome totals](images/validation-overview-kost.png)

![KOST Validation help with report findings and download controls](images/validation-help-kost.png)

Recognized, not assessed, invalid, service error and validator error are not
passes. An uncertain submission may already have created a remote job: a
confirmed re-run can create a duplicate. Consult the
[KOST operations guidance](specification.md#advisory-kost-sip-validation)
before configuring or troubleshooting the integration.

## Freeze, validate and select a prepared version

Open **SIP Snapshot** beside **Validation** in the upper editor. The
**Freeze & validate** shortcut in **Validation** opens the snapshot form.

1. Save or discard pending proposals. The view explains what prevents freezing
   and offers those actions beside the working-state status.
2. Enter a **Snapshot reason**, then select **Freeze & validate**. An unchanged
   submission can be frozen directly: the workbench records its initial
   checkpoint automatically. Named checkpoints remain available in **Edit
   history**, but are not a manual prerequisite.
3. Wait for the frozen-version card. Freezing constructs an immutable prepared
   SIP, runs ZIP safety, trusted XSD, submitted-checksum, inventory and reference
   checks, and retains preparation evidence. A failed operation displays an
   error instead of a completed version. Expand **Version identity and SHA-256**
   to inspect its exact identity.
4. Inspect the validation status. A successful freeze selects the new snapshot
   in **Validation** and opens **Validation help** below. When configured, the
   external validator automatically queues a run for the frozen version. The
   external results are advisory for arrangement.
5. When satisfied, select **Use this version for AIP candidate**. Candidate creation
   opens with that exact version selected; this does not save the inputs or
   authorize a candidate. Use **Download prepared SIP** and **Download
   METS/PREMIS evidence** as needed.

![SIP Snapshot showing the selected snapshot, its version identity and its matching findings in Validation help](images/frozen-version.png)

Further editing remains possible. Pending proposals or a later applied edit
make the old results inapplicable to the current working state. After saving
changes, freeze and validate a successor before using it for arrangement.
Earlier snapshots remain available under **Previous frozen versions**, collapsed
by default, with their own results and downloads. Historical versions cannot
be handed off as the current input. A later checkpoint also creates a new review
boundary, even when the XML bytes are unchanged.

Freezing and its checks do not authorize a candidate or imply archival acceptance.

## Arrange, review and build

### Create one candidate from the transfer

![Single candidate creation with two SIP inputs, expanded metadata and candidate download](images/mapping.png)

1. Receive all SIPs intended for this candidate in the **same transfer**, before
   saving candidate inputs. For a separate candidate, create another transfer.
2. Prepare each SIP as needed. Save any edits, then use **SIP Snapshot →
   Freeze & validate** with a **Snapshot reason**. Inspect the results. An
   unchanged SIP may use its submitted original; preparation history requires
   a current frozen version.
3. Select **Use this version for AIP candidate**, or open the transfer's
   **Create AIP candidate** tab. The current frozen inputs are preselected when
   available. Check the selection for **every** SIP.
4. Confirm the single **Target AIP** label and **Reason for restructuring**.
   All dossier units are included automatically; there is no per-dossier
   assignment or split into separate candidates.
5. Click **Save candidate inputs**, then **Build AIP candidate**.
   By default, the same operator can do both without signing out for a review.
6. Click **Download AIP candidate**. Alternatively, open **AIP candidates**,
   inspect status and fixity, and use **Verify package** or **Download candidate**.
   This is the candidate ZIP, not the prepared SIP or a separate evidence ZIP.

To send a profile 5.0.0 candidate, open **AIP candidates**, select **Submit
via ingest bridge**, choose an **Archival parent** and select **Preview
submission**. Review the bridge response, then select **Submit candidate**
and confirm. The bridge and shared account must be configured and the account
must have both workbench operator and AIS archivist/admin permissions.
The job ID is recorded in **Evidence**. While the bridge panel is open, its
status refreshes automatically until completion or failure. Use **Refresh job
status** to check again or retry a failed status check. Reopen the panel to
check the candidate's latest recorded job after leaving the page. A completed
job is not archival acceptance. If a submission response is lost or reported
uncertain, check the bridge before retrying.

Build stays disabled while selections are invalid, inputs are unsaved, or an
operation is running. If independent review is configured, review and
authorization are also required. Later edits or checkpoints require a new
freeze and a newly saved plan; existing candidate bytes remain unchanged.

### Optional independent review

Set `AIP_REQUIRE_INDEPENDENT_REVIEW=true` in the existing `.env` and recreate
the services (Windows: `.\scripts\start_local.ps1 -Recreate`). The default is
`false`; do not replace the rest of your configuration.

When enabled, a *different* authorized reviewer opens **Create AIP candidate**,
enters an **Independent review reason**, and selects **Record independent
preparation review**. They then enter a **Candidate authorization reason** and
select **Authorize AIP candidate**. The operator can then build and download.
Roles, current revisions and independence are checked by the server.

### Hand off to the AIS Turbo Ingest Bridge

Give your bridge the downloaded `AIP-candidate-<version-id>.zip` as its payload.
To produce multiple candidate ZIPs, repeat the workflow in separate transfers;
the bridge can accept them together if its own interface supports that.
Do not substitute **Download prepared SIP**, freeze evidence, or review evidence.

The ZIP contains `aip.json`, selected payload under `objects/`, source hierarchy
and lineage, METS/PREMIS, a SHA-256 manifest, and embedded preparation evidence.
With review disabled it uses local profile **5.0.0**, explicitly recording that
independent review was not required. Reviewed candidates keep profile **4.0.0**.
The bridge must support the relevant contract; this workbench does not implement
or certify AIS Turbo's importer, API, or descriptive-field mapping.

Verification and structural validity are not institutional approval or
preservation readiness. Upload, repository deposit and AIS Turbo acceptance are
separate external steps.

## Evidence and preservation context

The transfer's **Evidence** tab displays the persisted event chain. Expand
**Event details & fixity** for details and the event hash. Packager **Edit
history**, frozen-version evidence and review evidence provide additional
version-specific downloads.

To find a reorder in a frozen version's **Download METS/PREMIS evidence** ZIP:

1. Read `freeze.json` to find the working operation ID bound to the snapshot.
2. Open `preparation.zip` inside the download, then open its
   `metadata/premis.xml`. Search for the operation ID or `structure-reorder`.
   The event detail contains the full `before_order` and `after_order` arrays
   of stable object IDs. For a more readable view, open the inner `history.json`.
3. Use the outer `metadata/premis.xml` for the freeze event itself. It does not
   repeat the inner edit history.

In **AIP profile**, record archive identity, designated community and
knowledge base; preserve supporting documentation and import structured
preservation-context JSON when appropriate. **Check institutional AIP gate**
reports the configured gate; missing rights or format knowledge stays
unassessed. The shipped policy is not institutionally approved. See the
[AIP candidate contract](specification.md#aip-candidates) for details.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Workbench or login page unavailable | Check that Podman Machine is running on Windows, then use the Windows launcher and its readiness messages. See [local operations](specification.md#local-development-and-checks). |
| Upload is rejected | Check the selected profile, ZIP size and displayed findings. Do not relabel or upgrade a SIP to bypass validation. |
| A control is disabled | Check your role, transfer state, pending changes, required reason, current version and whether an operation is still running. |
| Freeze & validate is disabled | Read the explanation beside the action: wait for an operation, save or discard proposals, supply a snapshot reason, or use the already-frozen current version. An unchanged submission needs no manual edit or checkpoint. |
| Candidate inputs or review are stale | Reload, select the current frozen input and save the inputs again. When independent review is enabled, obtain a fresh review and authorization. |
| SIP Validator is unavailable or a submission is uncertain | Inspect the artifact status and service configuration; do not treat an error or missing report as a pass. Review the uncertain-submission warning before a re-run. |
| A change or save reports an error | Read the message and retained history before retrying. Do not assume a failed response means no operation was recorded. |

Preserve existing `.env` settings and named volumes when restarting. For
recovery, upgrades, PostgreSQL and other operational procedures, follow the
[specification](specification.md) rather than removing data.
