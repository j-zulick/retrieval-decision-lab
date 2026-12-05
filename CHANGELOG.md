# Changelog

## 0.1.0 — 2026-12-04 (private local candidate)

- Formats v1 frozen at `72deb24` (`docs/FORMATS.md`, `schemas/`).
- Erratum 1 to the recommendation rule, made before any recording was consumed. A candidate unavailable on any case is `insufficient_evidence`, and adoption also requires no fewer correct answers than the baseline. The tests found that an always-hold or mostly-unavailable method could otherwise be adopted. Schemas, input and recording formats are unchanged.
- Exact and keyword baselines, explainable offline BM25 challenger, recorded-adapter replay, decision receipt and markdown report.
- Synthetic Land Cruiser (9 cases) and fictional bicycle fitment (10 cases) inputs.
- Challenger token-handling fixes made after the first evaluation run, before tests were written; no labels or thresholds changed:
  1. Plural folding now runs before alias matching, so "tires" and "tire" reach the same concept.
  2. Stopwords are checked on the raw token. Folding had turned "does" into "doe", which then counted as a content word.

  The first evaluation run, before fixes, showed challenger recall 16/17 with 2 false answers. After fix 1 alone it was 15/17, with 1 false answer and 2 missed answers. After both fixes it is 17/17 with 1 false answer.
