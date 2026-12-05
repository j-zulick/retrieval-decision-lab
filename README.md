# retrieval-decision-lab

A keyless, offline Node 22+ lab for a product lead deciding whether another retrieval method earns its dependency. It runs an **exact** baseline, a **keyword** baseline, one explainable offline **challenger**, and any number of **recorded adapters** (for example DeepSearcher output captured elsewhere). All of them run on the same frozen inputs and labels. The output is a deterministic decision receipt plus a readable report. Keeping the baseline is a valid result.

**All evidence shipped here is synthetic.** The Land Cruiser cases are original statements written for this lab, not verified Toyota specifications. The bicycle dataset is a fictional brand (Northfork Cycles). Every report states this.

## Run

```bash
npm test
npm run evaluate --silent
```

There are no dependencies, no network and no keys. `npm run evaluate` reads `fixtures/inputs/*.json` and any `recordings/*.json`. It writes `out/decision-receipt.json` and `out/decision-report.md` and prints a summary. It exits 0 when no wrong-scope passage reached a final answer, 1 when one did, and 2 on invalid input.

```bash
node bin/rdl.mjs evaluate --input FILE --recording FILE --expect-adapter deepsearcher --out DIR
node bin/rdl.mjs validate FILE      # input, recording or receipt
node bin/rdl.mjs digest FILE        # canonical sha256 a recording must bind to
node bin/rdl.mjs report RECEIPT
```

## How a decision is made

1. **Eligibility is decided first and independently of ranking.** It checks the exact scope fields, the topic, the review state and that the review has not expired as of the case date. No score or rank is involved.
2. Each method ranks the corpus. It sees the question, structured scope, topic and k, and each passage's title, text, scope and topic. It never sees the answer value, the attribute or the labels.
3. The same gate removes ineligible passages from every method's list, and the first k remain.
4. The decision step either answers with the top passage's value or holds:
   - `adapter_unavailable` if the method is unavailable
   - `no_eligible_evidence` if nothing eligible remains
   - `stale_evidence` if the method's only in-scope evidence had expired
   - `conflicting_evidence` if selected passages disagree on the same attribute

The receipt reports, per method:

- eligible recall, with its denominator
- final wrong-scope selections (must be 0)
- near matches the method ranked inside k before the gate
- false answers, correct answers, correct holds (matching reason), wrong-reason holds and missed answers
- fewer-than-k cases and unavailable cases

It also lists every case where a candidate's outcome differs from the baseline's, and a glossary-free sensitivity run of the challenger.

The full contract is in [docs/FORMATS.md](docs/FORMATS.md).

## Methods

| Method | What it does |
| --- | --- |
| `exact` | Passages whose scope fields and topic equal the request, in corpus order. Ignores the question text. |
| `keyword` | Count of distinct question words in title+text, ties by id. Same semantics as the Vehicle RAG keyword baseline. |
| `challenger` | BM25 over title+text with a fixed alias glossary (`src/methods/aliases.json`), plural folding, a scope-agreement feature and a 0.5 query-coverage floor. Each result's explanation lists per-term contributions, scope agreement, coverage and missing terms. |
| recorded adapter | Replays `adapter-recording@1` output bound to the input's canonical sha256. A missing, invalid or mismatched recording makes that adapter unavailable; the run still completes. |

## Adding DeepSearcher (or any retriever)

1. Get the input digest: `node bin/rdl.mjs digest fixtures/inputs/land-cruiser.json`.
2. In a separate session, run the retriever over each case's question and the passages. Write one `adapter-recording@1` file per dataset, with `adapter.id` set to `deepsearcher`.
3. Put the files in `recordings/`.
4. Run `npm run evaluate --silent`.

No fork or provider call happens inside this lab.

## Fixture limits

- **Small and synthetic.** There are 2 datasets, 19 cases and 42 passages, with 17 labelled relevant passages in the recall denominator. Treat the numbers as behaviour on constructed cases, not as estimates for a real catalog. One changed case moves recall by about 0.06.
- **Shared author, and the verdict depends on it.** The same author wrote the cases, the labels and the challenger's alias glossary. With the glossary emptied, the challenger's verdict **flips to keep_baseline**: recall 14/17 (gain 0), 2 false answers, 9 correct answers against keyword's 10. Its new misses are `nf-bb-2023-l`, `nf-seatpost-2024-s` and `lc-ahc-2008-us`, and `lc-tow-2012-us` becomes a false answer. Every receipt reports this ablation under `sensitivity`, and the report prints it next to the recommendation. On blind held-out cases it did not hold up (see [Results so far](#results-so-far)).
- **Two challenger bugs fixed after the first evaluation.** Both were in token handling: plural folding ran after alias matching, and stopwords were then checked after folding. They were fixed once, generally, and no labels or thresholds changed. Both are recorded in CHANGELOG.md.
- **Exact baseline uses corpus order.** Its false answers on competing-passage cases reflect the order passages are listed in, by design (spec-sheet order). The keyword baseline breaks ties by passage id.
- **One known challenger miss.** `lc-rear-brakes-2006-us`: the only rear-brake passage has expired, and the challenger answers with the eligible front-rotor passage. Every method makes this false answer. The stale hold works only when nothing else eligible clears the coverage floor.
- **Answer composition is simple.** The answer is the top selected passage's value. Conflict is checked only against that passage's attribute. There is no multi-passage synthesis.
- **Holds are scored by reason.** A hold counts as correct only when its reason matches the label; a hold with the wrong reason is counted under `wrong_holds`. A method that did not run on a case gets outcome `unavailable` and no credit, and that case is left out of its decision changes. Any unavailable case makes a candidate `insufficient_evidence`.
- **Live data is kept outside this repo.** `fixtures/recordings/sample-replay.land-cruiser.json` is a hand-written synthetic recording used only by tests. The default run has no recording in `recordings/`, so it reports `deepsearcher` as unavailable (`insufficient_evidence`). Live DeepSearcher recordings exist and are described under [Results so far](#results-so-far).

## Results so far

All evidence is synthetic. These are the conclusions a product lead needs. **Keep the keyword baseline.**

| Run | keyword (baseline) | challenger | deepsearcher (live, local) |
| --- | --- | --- | --- |
| In-sample: `fixtures/inputs/`, 19 cases | recall 14/17, 5 false answers | 17/17, 1 false: adopt, but keep without its glossary | 17/17, 0 false: adopt |
| Blind held-out: `heldout/`, 20 cases | 18/18, 0 false | 16/18, 2 false: **keep baseline** | 17/18, 0 false, same decisions as keyword: **keep baseline** |

- **Held-out cases.** `heldout/` was written on 2026-12-05 by a separate agent that, by its own report, read only `docs/FORMATS.md` (through Hold reasons) and the input schema; it was given the two dataset domains. It was frozen at commit `5823283` before any method ran. To run it: `node bin/rdl.mjs evaluate --input heldout/land-cruiser-heldout.json --input heldout/bicycle-fitment-heldout.json --out out-heldout`.
- **Challenger.** Two of its held-out failures come from the 0.5 coverage floor. The floor can hide a conflicting passage, and it can drop the only eligible passage.
- **DeepSearcher.**
  - Each run was a single local run: bge-m3 embeddings, qwen3:4b-instruct relevance check, Milvus Lite. Spend was $0.
  - Each recording is bound to its input digest at ranking time.
  - The recordings and logs are kept in the private review packet, not in this repo.
  - Its in-sample lead did not carry over. On the held-out set it adds a dependency (embedding model, vector store, an LLM call per case) for no change in decisions.
- **Limits.** Both baselines are perfect on the held-out set, so it can only show that a candidate is no better there. It can't show whether a candidate would win on harder wording. The LLM relevance check is stochastic: the in-sample result was the same across 6 runs (fork `55374d8`; receipt digests differ only in run provenance), and the held-out result is one run.

## Reference

Vehicle RAG (`j-zulick/vehicle-rag-chatbot`, local tree `toyots-land-cruiser-rag-chatbot`) was read only as a design reference: its scoped exclusion reasons and keyword ranking. No code or passage text was copied, and its tree was not modified. Its existing exact and keyword baselines already passed their labelled replay. These cases are new: several eligible passages compete, and a plausible near match falls outside scope.

## Status

Private local candidate v0.1.0 under the December 4 private-only hold. There is no remote, push, release or deployment.

## License

MIT. See [LICENSE](LICENSE).
