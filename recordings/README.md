# Recorded adapter output

Put `retrieval-decision-lab/adapter-recording@1` files here (see `docs/FORMATS.md`). `npm run evaluate` loads every `*.json` in this folder.
Each recording must name the `dataset_id` and the canonical input sha256 printed by `node bin/rdl.mjs digest fixtures/inputs/<file>.json`; otherwise that adapter holds as `adapter_unavailable` for the dataset.

The default run expects an adapter named `deepsearcher`. With no recording here it is reported as unavailable, and every one of its cases holds.
