# Frozen formats (v1)

Status: **frozen** for v0.1.0. Any incompatible change gets a new `@2` format id; v1 readers reject unknown format ids.

Three formats are frozen together:

| Format id | Schema | Who writes it |
| --- | --- | --- |
| `retrieval-decision-lab/input@1` | [`schemas/input.schema.json`](../schemas/input.schema.json) | Fixture author (this repo) |
| `retrieval-decision-lab/adapter-recording@1` | [`schemas/adapter-recording.schema.json`](../schemas/adapter-recording.schema.json) | An external retriever session (e.g. DeepSearcher) |
| `retrieval-decision-lab/decision-receipt@1` | [`schemas/decision-receipt.schema.json`](../schemas/decision-receipt.schema.json) | `npm run evaluate` |

The schemas are JSON Schema 2020-12 documents. The lab validates them with its own dependency-free checker (`src/validate.mjs`) that implements the subset the schemas use. The rules below that a schema cannot express are also normative.

## Canonical digest

`sha256(canonical(value))`, hex lower-case. `canonical` is JSON with object keys sorted by UTF-16 code unit order at every depth, no insignificant whitespace, arrays in their given order, numbers as `JSON.stringify` writes them. The **input digest** is the canonical digest of the parsed input file. Bytes on disk (whitespace, key order) do not affect it.

## Input: `retrieval-decision-lab/input@1`

One file per dataset. Top-level keys:

- `format` — the literal id.
- `dataset` — `{ id, title, synthetic: true, provenance }`. v1 accepts only `synthetic: true`; every passage is original or fictional and is labelled synthetic in every report.
- `scope_fields` — ordered list of scope keys for this dataset (e.g. `["model","model_year","market"]`). Every passage and case carries exactly these keys in `scope`.
- `passages[]` — `{ id, source_id, title, text, scope, topic, attribute, value, review: { state, valid_through } }`.
  - `scope` values are strings or integers; equality is strict (`2008` ≠ `"2008"`).
  - `attribute` is the specific fact the passage states; `value` is its stated value (string). Methods may read `title`, `text`, `scope` and `topic`. **Methods may not read `attribute` or `value`**; the decision step uses them only after selection to compose an answer and detect conflict.
  - `review.state` is `reviewed` or `unreviewed`; `review.valid_through` is `YYYY-MM-DD`.
- `cases[]` — `{ id, question, scope, topic, k, as_of, covers[] }`.
  - `scope` and `topic` are the structured request (as an upstream identity resolver would supply). `k` ≥ 1. `as_of` is `YYYY-MM-DD`.
  - `covers` lists the situations the case exercises, from: `competing_eligible`, `near_match_out_of_scope`, `wrong_scope`, `fewer_than_k`, `zero_eligible`, `conflicting_evidence`, `stale_evidence`, `adapter_unavailable`, `alias`, `baseline_parity`.
- `labels` — object keyed by case id: `{ relevant[], expected: { decision, value?, hold_reason? }, note }`.
  - `relevant` lists passage ids that answer the question **and** are eligible. The lab rejects the input if any `relevant` id is not eligible by the rule below.
  - `expected.decision` is `answer` (with `value`) or `hold` (with `hold_reason`).
  - Labels are never passed to a method.
- `policy` — `{ min_recall_gain, max_false_answer_increase, max_correct_hold_decrease }` (numbers). Used to compute the recommendation. The first input file's policy applies when several inputs run together; all inputs in one run must carry identical policy objects.

### Eligibility (independent of ranking)

A passage is **eligible** for a case iff all hold, checked in this order; the first failure is the exclusion reason:

1. every `scope_fields` key is strictly equal between passage and case → else `wrong_scope`
2. `passage.topic === case.topic` → else `wrong_topic`
3. `review.state === "reviewed"` → else `unreviewed`
4. `review.valid_through >= case.as_of` (string compare of `YYYY-MM-DD`) → else `stale`

Eligibility uses no score, rank or method output. Every method's ranked list passes through the same gate.

### Hold reasons

`adapter_unavailable`, `no_eligible_evidence`, `stale_evidence`, `conflicting_evidence`.

## Adapter recording: `retrieval-decision-lab/adapter-recording@1`

Lets an external retriever take part without a fork, network or key at evaluation time.

```json
{
  "format": "retrieval-decision-lab/adapter-recording@1",
  "adapter": { "id": "deepsearcher", "version": "<string>", "recorded_at": "YYYY-MM-DD", "synthetic": false, "provenance": "<how produced>" },
  "input": { "dataset_id": "<dataset.id>", "sha256": "<input digest>" },
  "cases": [
    { "case_id": "<id>", "status": "ok", "ranked": [ { "passage_id": "<id>", "score": 0.0, "explanation": "<text>" } ] },
    { "case_id": "<id>", "status": "unavailable", "error": "<text>" }
  ]
}
```

Rules:

- `adapter.id` matches `^[a-z][a-z0-9_-]{1,39}$` and must not be `exact`, `keyword` or `challenger`.
- `input.sha256` must equal the digest of the input with the same `dataset_id`. On mismatch the whole recording is treated as unavailable for that dataset (`adapter_unavailable`, detail `input_digest_mismatch`).
- `ranked` is in rank order, best first. `score` is informational. Passage ids not in the input are dropped and counted as `unknown_passage`. Duplicate ids keep the first occurrence.
- A case missing from `cases`, or with `status` other than `ok`, holds with `adapter_unavailable`.
- A recording file that is absent or fails validation makes the adapter unavailable for every case; the run still completes.
- The adapter sees the case `question`, `scope`, `topic`, `k` and the passages' `id`, `title`, `text`, `scope`, `topic`. It should rank the whole corpus or any subset; the lab applies eligibility and `k` itself.

## Decision pipeline (identical for every method)

1. method ranks (full corpus) → ordered passage ids, each with an explanation
2. eligibility gate removes ineligible ids; each removal is recorded with its reason
3. `selected` = first `k` of the gated list
4. decision:
   - method unavailable → hold `adapter_unavailable`
   - `selected` empty → hold `stale_evidence` if the method's ranked list contained a passage excluded only as `stale`, else `no_eligible_evidence`
   - any selected passage with the top passage's `attribute` but a different `value` → hold `conflicting_evidence`
   - else answer `value` of the top selected passage; `fewer_than_k` is true when `selected.length < k`

`pre_gate_out_of_scope` counts `wrong_scope` passages a method ranked inside its first `k` before gating (near-match pressure). `final_wrong_scope_selections` counts `wrong_scope` passages in `selected`; it must be 0 and any non-zero value fails the run.

## Case outcomes and metrics

Per method per case, comparing to `labels[case].expected` (as amended by Erratum 2):

- `unavailable` — the method did not run on the case (`adapter_unavailable`); no outcome credit, counted only in `unavailable_cases`
- `correct_answer` — answered, expected answer, value equal
- `false_answer` — answered, and either expected hold or value differs
- `correct_hold` — held, expected hold, and `hold_reason` equals the expected `hold_reason`
- `wrong_hold` — held, expected hold, different `hold_reason`
- `missed_answer` — held (while available), expected answer

Per method: `eligible_recall = { hits, denominator, value }` where `denominator = Σ |relevant|` over cases with ≥1 relevant passage and `hits = Σ |selected ∩ relevant|`; `value = hits/denominator` rounded to 4 places, or `null` when the denominator is 0. Also `final_wrong_scope_selections`, `pre_gate_out_of_scope`, `false_answers`, `correct_answers`, `correct_holds`, `wrong_holds`, `missed_answers`, `hold_reason_matches`, `fewer_than_k_cases`, `unavailable_cases`.

## Decision receipt: `retrieval-decision-lab/decision-receipt@1`

Deterministic: no wall-clock time, host, path outside the repo, or random value. Two runs over the same inputs produce byte-identical files.

Top-level keys (all required):

- `format`, `lab_version`
- `evidence` — `"synthetic"` when every input dataset is synthetic and every **contributing** recording is `synthetic: true`; otherwise `"mixed"`. A recording contributes only when it is loaded, bound to its input digest, and has at least one case with `status: "ok"` (Erratum 2).
- `inputs[]` — `{ dataset_id, path, sha256, passages, cases }` (`path` relative to the repo root, POSIX separators)
- `recordings[]` — `{ adapter_id, dataset_id, path, sha256, status, detail }`; `status` is `loaded` or `unavailable`; `sha256` is the canonical digest or `null` when unreadable.
- `policy`
- `baseline` — the method id the candidates are judged against: whichever of `exact`/`keyword` has fewer `false_answers`, then higher recall value, then more `correct_holds`, then `keyword`.
- `methods[]` — `{ id, kind: "baseline"|"challenger"|"adapter", available_cases, metrics }`
- `cases[]` — `{ dataset_id, case_id, covers, k, eligible_count, relevant_count, expected, by_method }` where `by_method[id] = { decision, value, hold_reason, selected[], hits, outcome, hold_reason_match, fewer_than_k, pre_gate_out_of_scope, explanation }` (`explanation` is the top selected passage's explanation or `null`).
- `decision_changes[]` — every case where a candidate's `outcome` differs from the baseline's, excluding cases where either outcome is `unavailable` (Erratum 2): `{ dataset_id, case_id, candidate, baseline_outcome, candidate_outcome, direction: "improved"|"regressed"|"changed" }`. `improved`: baseline `false_answer`/`missed_answer` → candidate `correct_*`. `regressed`: the reverse. Otherwise `changed`.
- `recommendations[]` — per candidate: `{ candidate, baseline, verdict, reasons[] }`; `verdict` is `adopt_candidate`, `keep_baseline` or `insufficient_evidence`. `insufficient_evidence` when the candidate was unavailable for **any** case (a method cannot be judged on cases it did not run; its partial results still appear in `methods` and `cases`). Otherwise `adopt_candidate` requires all of: `final_wrong_scope_selections` 0; `false_answers` increase ≤ `max_false_answer_increase`; `correct_holds` decrease ≤ `max_correct_hold_decrease`; `correct_answers` not lower than the baseline's (holding cannot buy fewer false answers); and either `false_answers` strictly lower than baseline or recall value gain ≥ `min_recall_gain`. Otherwise `keep_baseline`.

  Erratum 1 (2026-12-04, before any recording was consumed): the first frozen text (revision `72deb24`) allowed a mostly-unavailable or always-holding method to be adopted. The two added conditions above close that. Schemas, input format and recording format are unchanged.
- `sensitivity[]` (Erratum 2) — `{ candidate, variant, description, metrics, verdict, reasons }`. v0.1.0 reports one row: `challenger` / `no_glossary`, the identical challenger with an empty alias glossary, judged by the same rule against the same baseline. The report states next to the recommendation whether the verdict flips.
- `passed` — `true` iff every method's `final_wrong_scope_selections` is 0 and all inputs validated.
- `digest` — canonical digest of the receipt with `digest` removed.

The human-readable report (`decision-report.md`) is rendered from the receipt alone.

## Errata

- **Erratum 1** (commit `4c400dd`): recommendation rule — see the `recommendations[]` entry above.
- **Erratum 2** (2026-12-04, after independent review of `4c400dd`, findings F1–F3): decision-receipt format only. Outcomes gain `wrong_hold` and `unavailable`; a hold is correct only with the expected reason; metrics gain `wrong_holds`; `decision_changes` skip unavailable cases; `evidence` counts only contributing recordings; the receipt gains `sensitivity[]`. `schemas/decision-receipt.schema.json` changed accordingly. **The input format and the adapter-recording format are unchanged**, so recordings made against `72deb24` remain valid.
