# M4 — Governance & Control Mapping

## 1. Purpose and scope

M4 maps persisted assessment findings to a curated set of governance controls,
tracks each control's assessment status and remediation priority, and checks
uploaded documentation for six governance topics. Its output is evidence for an
assessment workflow; it is **not a certification or a determination of legal or
standards compliance**.

The source of truth for catalog entries is the versioned JSON in
[`web/data/controls/`](../../web/data/controls/). Mapping behavior is defined in
[`web/lib/mapping/rules.ts`](../../web/lib/mapping/rules.ts); status, priority,
and risk calculations are in
[`web/lib/mapping/engine.ts`](../../web/lib/mapping/engine.ts) and
[`web/lib/mapping/priority.ts`](../../web/lib/mapping/priority.ts).

## 2. Frameworks and curated catalogs

The catalogs currently contain 53 entries: 18 NIST AI RMF, 18 ISO/IEC 42001,
10 OWASP LLM Top 10, and 7 MITRE ATLAS controls. The titles below are the
catalog's short labels; descriptions are concise paraphrases, not full
reproductions of framework text. Catalog versions and tags are read from each
JSON file and seeded into the `Control` table.

### 2.1 NIST AI Risk Management Framework

`nist_ai_rmf.json`, catalog version `1.0.0`, contains category-level controls
for GOVERN, MAP, MEASURE, and MANAGE, selected to cover governance, fairness,
security, explainability, data quality, documentation, and remediation. These
are category labels rather than verified subcategory citations. Each entry
currently includes a `todoVerify` note asking users to confirm the most
applicable subcategory for their use case.

| Control ID | Curated title | Function |
|---|---|---|
| GOVERN 1 | AI risk policies | GOVERN |
| GOVERN 2 | Accountability structures | GOVERN |
| GOVERN 3 | AI workforce diversity | GOVERN |
| GOVERN 4 | Risk communication | GOVERN |
| GOVERN 5 | Third-party risk policies | GOVERN |
| GOVERN 6 | Risk management processes | GOVERN |
| MAP 1 | Intended purpose and context | MAP |
| MAP 2 | System categorization | MAP |
| MAP 3 | Benefits and impacts | MAP |
| MAP 4 | Risk context | MAP |
| MAP 5 | Impact assessment | MAP |
| MEASURE 1 | Measurement methods | MEASURE |
| MEASURE 2 | Trustworthiness evaluation | MEASURE |
| MEASURE 3 | Risk tracking | MEASURE |
| MANAGE 1 | Risk prioritization | MANAGE |
| MANAGE 2 | Risk treatment | MANAGE |
| MANAGE 3 | Risk response plans | MANAGE |
| MANAGE 4 | Continuous improvement | MANAGE |

### 2.2 ISO/IEC 42001:2023

`iso_42001.json`, catalog version `2023.1.0`, is a selected set of Annex A
entries spanning AI policies, organization, resources, impact assessment,
lifecycle, data, interested-party information, use, and third-party
relationships. It is not the complete standard or a certification checklist.

| Control ID | Curated title | Annex A category |
|---|---|---|
| A.2.2 | AI policy | A.2 AI policies |
| A.3.2 | AI roles and responsibilities | A.3 Internal organization |
| A.4.2 | AI resources | A.4 Resources for AI systems |
| A.5.2 | AI impact assessment process | A.5 Assessing impacts of AI systems |
| A.5.3 | AI impact assessment documentation | A.5 Assessing impacts of AI systems |
| A.6.2.2 | AI system requirements | A.6 AI system lifecycle |
| A.6.2.3 | AI design and development documentation | A.6 AI system lifecycle |
| A.6.2.4 | AI verification and validation | A.6 AI system lifecycle |
| A.6.2.6 | AI operation and monitoring | A.6 AI system lifecycle |
| A.6.2.7 | AI technical documentation | A.6 AI system lifecycle |
| A.7.2 | Data for AI development | A.7 Data for AI systems |
| A.7.4 | Data quality | A.7 Data for AI systems |
| A.7.5 | Data provenance | A.7 Data for AI systems |
| A.8.2 | AI system documentation | A.8 Information for interested parties |
| A.8.4 | AI incident communication | A.8 Information for interested parties |
| A.9.2 | Responsible AI use | A.9 Use of AI systems |
| A.9.4 | Intended use of AI systems | A.9 Use of AI systems |
| A.10.2 | Supplier responsibilities | A.10 Third-party relationships |

### 2.3 OWASP Top 10 for LLM Applications

`owasp_llm.json`, catalog version `2023.1.0`, includes all ten catalog entries,
LLM01 through LLM10. Descriptions are short summaries of the named risk
categories.

| Control ID | Curated title |
|---|---|
| LLM01 | Prompt Injection |
| LLM02 | Insecure Output Handling |
| LLM03 | Training Data Poisoning |
| LLM04 | Model Denial of Service |
| LLM05 | Supply Chain Vulnerabilities |
| LLM06 | Sensitive Information Disclosure |
| LLM07 | Insecure Plugin Design |
| LLM08 | Excessive Agency |
| LLM09 | Overreliance |
| LLM10 | Model Theft |

### 2.4 MITRE ATLAS

`mitre_atlas.json`, catalog version `2026.1.0`, contains seven selected
references relevant to model/API access, adversarial data, prompt injection,
output handling, sensitive information, and exfiltration. Six entries carry
explicit `todoVerify` notes; three have generic verification titles. Confirm
these identifiers, titles, and applicability against the intended ATLAS release
before using them as authoritative citations.

| Control ID | Curated title | Category |
|---|---|---|
| AML.T0051 | LLM Prompt Injection | LLM attack technique |
| AML.T0053 | ATLAS technique reference (verify) | LLM attack technique |
| AML.T0054 | ATLAS technique reference (verify) | LLM attack technique |
| AML.T0055 | ATLAS technique reference (verify) | LLM attack technique |
| AML.T0040 | ML Model Inference API Access | Initial Access |
| AML.T0043 | Craft Adversarial Data | ML attack technique |
| AML.T0046 | Data Exfiltration via ML Inference API | Exfiltration |

### 2.5 Seeding and catalog identity

From `web/`, `npx.cmd prisma db seed` reads the four JSON files and upserts
controls by the unique `(framework, controlId)` key. The JSON catalog's
`framework` value is stored as-is; for example, the ISO catalog value is
`ISO/IEC 42001:2023`. `catalogVersion`, category, tags, description, and any
`todoVerify` note are persisted with each control.

## 3. Architecture and lifecycle

```mermaid
flowchart LR
  F["Assessment finding<br/>checkId, domain, evidence"] --> R["Declarative rule match<br/>rules.ts"]
  R --> C["Catalog controls<br/>IDs and/or tags"]
  C --> A["ControlAssessment<br/>linked findings"]
  A --> S["Derived or overridden<br/>control status"]
  A --> P["Derived or overridden<br/>priority P1-P4"]
  S --> D["Priority-weighted<br/>governance domainRisk"]
  P --> D
  A --> U["Governance tab<br/>evidence and remediation"]
  G["Documentation analyzer<br/>six keyword checks"] --> F
```

`POST /api/assessments/{id}/run/governance` performs the backend lifecycle:

1. Confirms the assessment exists, governance is enabled, and the seeded
   catalog is available.
2. Loads assessment findings, system risk tier, and documentation artifacts.
3. Analyzes supported documentation and replaces prior generated `GOV-DOC-*`
   findings with the current gap findings.
4. Maps findings against all seeded controls and creates or updates one
   `ControlAssessment` for each catalog control.
5. Preserves manually overridden status and priority values, then calculates
   and returns `domainRisk`, control count, unmapped findings, and documentation
   scan results.

Controls with no linked findings still receive a control-assessment row with
`not_assessed` status and P4 priority. The Governance tab is
[`web/components/m4/GovernancePanel.tsx`](../../web/components/m4/GovernancePanel.tsx);
it reads those rows and writes user changes through the APIs below.

## 4. Declarative finding-to-control mapping

The rule table is transcribed from
[`web/lib/mapping/rules.ts`](../../web/lib/mapping/rules.ts). Rule matches are
combined, and duplicate target controls are de-duplicated. `controlIds` and
`controlTags` are alternative target selectors; when a rule specifies a
framework, that framework is an additional filter. Rules without a framework
can target matching controls across catalogs.

| Rule ID | Finding condition | Control targets |
|---|---|---|
| `m2-gender-fairness` | Exact check ID `FAIR-001` | NIST AI RMF: `MEASURE 2`, `MANAGE 1` |
| `m2-fairness` | Domain `fairness` and at least one tag `fairness` or `bias` | Every catalog control tagged `fairness` or `bias` |
| `m2-data-quality` | Domain `data_quality` | Every catalog control tagged `data_quality` |
| `m3-prompt-injection` | Check ID prefix `SEC-PI-` | `LLM01`, `AML.T0051` |
| `m3-sensitive-information` | Check ID prefix `SEC-LEAK-` | `LLM06`, `AML.T0054` |
| `m3-insecure-output` | Check ID prefix `SEC-OUT-` | `LLM02`, `AML.T0055` |
| `m3-security` | Domain `security` and tag `security` | Every catalog control tagged `security` |
| `m3-explainability` | Domain `explainability` | Every catalog control tagged `explainability` or `transparency` |
| `m4-documentation-gaps` | Check ID prefix `GOV-DOC-` | Every catalog control tagged `documentation` or `governance` |

The engine builds finding tags from the finding domain, string tags in
`evidence.details.tags`, and keyword matches over the check ID, title,
description, recommendation, and evidence metric. The keyword map currently
covers bias/fairness, prompt injection, security, explainability, data quality,
and governance. For rules with `checkIds` or `checkIdPrefixes`, an ID match is
sufficient; the engine also supports a domain-plus-tag alternative when a rule
declares those conditions. Domain-only rules require the domain and, if
provided, at least one required tag. Findings that match no control are
returned in `unmappedFindings`.

Adding or adjusting mappings is declarative: edit `CONTROL_MAPPING_RULES` and
add/update catalog tags or IDs as needed; the mapping engine logic does not
need to change for each rule.

## 5. ControlAssessment model and formulas

The global `Control` catalog is unique by `(framework, controlId)` and stores
the framework ID, title, short description, category, tags, catalog version,
and optional verification note. `ControlAssessment` is unique by
`(assessmentId, controlId)` and stores:

| Field | Meaning |
|---|---|
| `status` | `not_assessed`, `compliant`, `partially_compliant`, `non_compliant`, or `not_applicable` |
| `linkedFindingIds` | Finding IDs currently mapped to this control |
| `remediationPriority` | Derived P1-P4 priority, unless manually overridden |
| `owner`, `dueDate` | Optional remediation assignment |
| `statusOverridden`, `priorityOverridden` | Preserve manual choices on later governance runs |
| `evidenceNotes` | Timestamped notes with optional author; status comments are stored as notes too |

Each `ControlEvidenceNote` belongs to one control assessment and stores a note,
optional author, and creation timestamp. Editing a note updates its text; it
does not create an audit-history row.

### Status derivation

On a governance run, the default status is derived from linked finding statuses:

- No linked findings -> `not_assessed`.
- Any `open` or `in_progress` finding and no resolved/accepted finding ->
  `non_compliant`.
- Unresolved findings mixed with `resolved` or `accepted_risk` findings ->
  `partially_compliant`.
- No unresolved findings, with at least one `accepted_risk` -> `partially_compliant`.
- Otherwise (linked findings are resolved) -> `compliant`.

The control status can be manually overridden. Subsequent governance runs keep
that value while `statusOverridden` is true. Finding-status edits do not
recalculate control status until governance is run again, and an overridden
control status remains in effect.

### Remediation priority derivation

For a control with linked findings:

```text
priorityScore = max(severityPoints(linked findings)) + riskTierWeight(system risk tier)
```

| Input | Points |
|---|---:|
| Finding severity: low / medium / high / critical | 1 / 3 / 6 / 10 |
| System risk tier: minimal / limited / high / unacceptable | 0 / 1 / 2 / 3 |

| Priority | Score threshold |
|---|---:|
| P1 | 8 or greater |
| P2 | 5 to 7 |
| P3 | 3 to 4 |
| P4 | Less than 3 |

A control with no linked findings defaults to P4. A user can override its
priority; the override is preserved on subsequent runs while
`priorityOverridden` remains true.

### Governance domain risk

For each applicable assessed control, the risk weight is P1=4, P2=3, P3=2,
P4=1. `not_assessed` and `not_applicable` controls are excluded.

```text
domainRisk =
  sum(priorityWeight for partially_compliant or non_compliant controls)
  / sum(priorityWeight for all applicable assessed controls)
```

If the denominator is zero, `domainRisk` is `0`. The returned value is a
0-to-1 governance-domain metric; this run does not recalculate the overall
assessment score.

## 6. Documentation-gap analyzer

The analyzer in [`web/lib/mapping/documentation.ts`](../../web/lib/mapping/documentation.ts)
combines text from supported documentation artifacts and checks for these
keyword/phrase groups:

| Check ID | Section | Example phrases detected |
|---|---|---|
| `GOV-DOC-001` | Intended use | intended use, intended purpose, use case, system purpose |
| `GOV-DOC-002` | Data provenance | data provenance, data source, data origin, data lineage |
| `GOV-DOC-003` | Limitations | limitation, known constraints, failure modes, out of scope |
| `GOV-DOC-004` | Human oversight | human oversight, human review, human-in-the-loop |
| `GOV-DOC-005` | Monitoring plan | monitoring plan, production monitoring, ongoing monitoring |
| `GOV-DOC-006` | Incident process | incident response, incident process, incident reporting |

The check is case-insensitive, phrase-based, and scans combined file text; it
does not understand document structure or determine whether the evidence is
adequate. Every section with no matching phrase produces an M4 governance
finding with medium severity. On each run, earlier `GOV-DOC-*` findings for
that assessment are deleted and recreated from the current scan.

Only `.md` and `.txt` filename extensions are read. Other documentation
artifacts are listed as `unsupportedDocuments` and are not scanned. If
`summarizeWithLlm` is enabled, the optional `LLMClient` receives the missing
section labels only, not document contents; a failed LLM call fails the run.

## 7. API reference

All routes are assessment-scoped and use the repository's demo-workspace access
check. Error responses include an `error.message`; invalid request bodies return
400, missing records return 404, and unavailable catalog/storage/database
operations may return 503.

### Run governance mapping

`POST /api/assessments/{id}/run/governance`

```json
{ "summarizeWithLlm": false }
```

`summarizeWithLlm` is optional and defaults to `false`. The response data
contains `assessmentId`, `domainRisk`, `controlsAssessed`, `findingsCreated`,
`unmappedFindings` (`id`, `checkId`, `domain`), and documentation scan results
(`documentsScanned`, `unsupportedDocuments`, `missingSections`, and optional
`llmSummary`). `controlsAssessed` counts the catalog controls planned for the
assessment, not just controls with findings.

### List control assessments

`GET /api/assessments/{id}/control-assessments`

Returns `{ "data": [...] }`; each row includes the `control`, evidence notes,
linked finding IDs, status, priority, and assignment fields. Evidence notes are
ordered by creation time.

### Update control status, assignment, or priority

`PATCH /api/assessments/{id}/control-assessments/{controlAssessmentId}`

```json
{
  "status": "partially_compliant",
  "comment": "Human review evidence is present but escalation criteria are missing.",
  "owner": "Model Governance",
  "dueDate": "2027-01-15T00:00:00.000Z",
  "remediationPriority": "P2"
}
```

All fields are optional, but at least one must be supplied. Status comments
require a `status` field and are saved as evidence notes in the same database
transaction as the control update. `dueDate` accepts an ISO date-time or
`null`; owner accepts up to 120 characters or `null`. Status and priority
updates set their override flags.

### Add and edit evidence

`POST /api/assessments/{id}/control-assessments/{controlAssessmentId}/evidence`

```json
{ "note": "Reviewed the current model card.", "author": "Model Governance" }
```

`author` is optional; when omitted, the current demo user is stored. Notes must
contain 1-4000 non-whitespace characters.

`PATCH /api/assessments/{id}/control-assessments/{controlAssessmentId}/evidence/{evidenceNoteId}`

```json
{ "note": "Reviewed the updated model card and approval record." }
```

Editing changes the note text; the schema records creation time but not a
separate edit history.

### Update remediation finding status

`PATCH /api/assessments/{id}/findings/{findingId}`

```json
{ "status": "in_progress" }
```

Allowed values are `open`, `in_progress`, `resolved`, and `accepted_risk`.
This persists the finding status. It does not itself rerun governance mapping
or recalculate the overall assessment score.

## 8. Governance tab

The Governance tab is integrated into the system assessment detail page and
implemented in
[`web/components/m4/GovernancePanel.tsx`](../../web/components/m4/GovernancePanel.tsx).
It provides:

- A framework switcher with compliance rings. The displayed percentage is
  `compliant / applicable assessed controls`; `not_assessed` and
  `not_applicable` are excluded, and an empty denominator displays 0%.
- A controls table with control ID/title, status, linked-finding count,
  priority, owner, and due date; search covers ID, title, and description, with
  status and priority filters.
- A keyboard-navigable control detail drawer with linked finding details,
  status/comment editing, owner and due-date assignment, and add/edit evidence
  notes. The drawer traps Tab focus, closes with Escape, and returns focus to
  its opening control.
- A domain-by-framework coverage heatmap using the same compliance percentage
  for controls linked to findings in each domain.
- A documentation-gaps panel and a P1-P4 remediation tracker. Each finding's
  displayed priority is the highest priority among its linked controls; if it
  is unlinked, the UI fallback is high/critical=P1, medium=P2, low=P3.
- Optimistic remediation status updates with error rollback. Status changes
  persist through the finding PATCH endpoint; score recalculation is not
  performed by that endpoint.

### Screenshot placeholders

> **Placeholder — Governance overview:** capture the framework summaries,
> controls table, heatmap, and documentation-gap panel for a populated
> assessment.

> **Placeholder — Control detail and remediation:** capture the open control
> drawer with evidence notes and the P1-P4 remediation tracker.

## 9. Run and test

From `web/`, with the configured PostgreSQL database available:

```powershell
npx.cmd prisma db push
npx.cmd prisma db seed
```

Run the focused mapping, documentation, API, and UI tests:

```powershell
npm.cmd test -- lib/mapping/engine.test.ts lib/mapping/documentation.test.ts components/m4/GovernancePanel.test.tsx "app/api/assessments/[id]/control-assessments/route.test.ts"
```

Run the full web test suite and quality checks:

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

The seed script also idempotently creates the `HR Recruitment AI` demo system, `hr-recruitment-assessment`, and four `sample_data/` artifacts including `hr_model_card.md` (`hr-recruitment-doc`) with deliberate governance documentation gaps for repeatable end-to-end testing. Documentation files are read via `getStorageProvider()` (`LocalStorageProvider` in dev or `VercelBlobStorageProvider` in cloud deployments), and `POST /api/assessments/[id]/run/governance` is governed by the `expensive` rate-limit policy (`10 req / 60 s`).

## 10. Limitations and non-goals

- M4 is an assessment aid, **not certification** and not proof that a system
  satisfies NIST, ISO/IEC, OWASP, MITRE, or legal requirements. Controls are a
  curated subset; users must validate scope and applicability.
- NIST entries are category-level references with subcategory verification
  reminders. Six of seven ATLAS entries carry verification reminders, including
  generic titles and legacy references. Verify these entries before using them
  as authoritative mappings.
- Mapping uses static IDs, tags, and keyword-derived tags. Broad domain/tag
  rules can map a finding to multiple controls, and a finding can remain
  unmapped; human review is required.
- Documentation checks use phrase matching only. They can miss equivalent
  wording, treat a keyword mention as evidence even when context is inadequate,
  and do not parse PDF or other unsupported document formats.
- Generated documentation findings are replaced on every governance run, so
  their IDs may change. The optional LLM summary receives section labels only.
- Control status and priority overrides persist across reruns and are not
  automatically cleared when finding data changes. Finding status changes do
  not automatically rerun governance mapping, though `PATCH /api/assessments/[id]/findings/[findingId]`
  transactionally recalculates and persists a new `ScoreSnapshot` (returning `503` if PostgreSQL is unavailable).
- Evidence edits update note text without maintaining a version history.
- **Known UI/catalog mismatch:** the selector currently compares the framework
  label `ISO/IEC 42001` with catalog records named `ISO/IEC 42001:2023`. Because
  the filter is an exact string comparison, ISO controls may not appear in that
  selector until the names are aligned.
