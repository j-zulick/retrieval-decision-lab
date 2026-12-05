# Changelog

## Unreleased (after accepted candidate `1c657de`, private, not reviewed)

- Test isolation: the two CLI tests that run the default `evaluate` now pin the recording set to an absent file. Before this, a real recording placed in `recordings/` made `npm test` fail (29/30), because the default run then reported `Evidence: MIXED`. Lab code, formats, fixtures and the default receipt are unchanged.
- README wording (independent review of `1b540a0`, doc-only FIX): states exactly what the held-out author read, and that the in-sample DeepSearcher result held across 6 runs while the held-out result is one run.
- README: adds the blind held-out results (`heldout/`, frozen at `5823283`) and the live DeepSearcher results. Keep the keyword baseline: neither candidate's in-sample lead transferred.

## 0.1.0 — 2026-12-04 (private local candidate)

### Review fixes (independent review of `4c400dd`, verdict FIX)

- F1, Erratum 2: a hold is `correct_hold` only with the expected reason. A hold with another reason is `wrong_hold`, and a method that did not run gets `unavailable` with no credit. `decision_changes` skip unavailable cases. Before this, the unavailable deepsearcher was credited with 6 correct holds and listed as "improved" on 2 cases. exact, keyword and challenger numbers are unchanged.
- F2: the receipt gains `sensitivity[]` with a glossary-free challenger run. On these fixtures it flips the verdict to keep_baseline (recall 14/17, false answers 2, correct answers 9 vs 10). The report, README and candidate receipt say so.
- F3, Erratum 2: `evidence` counts only recordings that are loaded, bound and have at least one ok case.
- N22 (re-review of `bc361779`): `npm test` now runs `node --test test/*.test.mjs`. Node 22 treated the bare `test/` directory as a module path.
- Nits: method views are deep copies per run, and REVIEWER-START no longer calls `git bundle verify` outside a repo.
- The decision-receipt schema changed (Erratum 2). The input and adapter-recording formats are unchanged.

### Initial candidate (`4c400dd`)

- Formats v1 frozen at `72deb24` (`docs/FORMATS.md`, `schemas/`).
- Erratum 1 to the recommendation rule, made before any recording was consumed. A candidate unavailable on any case is `insufficient_evidence`, and adoption also requires no fewer correct answers than the baseline. The tests found that an always-hold or mostly-unavailable method could otherwise be adopted. Schemas, input and recording formats are unchanged.
- Exact and keyword baselines, explainable offline BM25 challenger, recorded-adapter replay, decision receipt and markdown report.
- Synthetic Land Cruiser (9 cases) and fictional bicycle fitment (10 cases) inputs.
- Challenger token-handling fixes made after the first evaluation run, before tests were written; no labels or thresholds changed:
  1. Plural folding now runs before alias matching, so "tires" and "tire" reach the same concept.
  2. Stopwords are checked on the raw token. Folding had turned "does" into "doe", which then counted as a content word.

  The first evaluation run, before fixes, showed challenger recall 16/17 with 2 false answers. After fix 1 alone it was 15/17, with 1 false answer and 2 missed answers. After both fixes it is 17/17 with 1 false answer.
