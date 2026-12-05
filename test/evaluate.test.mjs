import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { digest } from "../src/canonical.mjs";
import { evaluate } from "../src/evaluate.mjs";
import { validate } from "../src/validate.mjs";
import { BK, LC, SAMPLE, readJson, root, tmp, writeJson } from "./helpers.mjs";

const run = (options = {}) => evaluate({ inputPaths: [BK, LC], recordingPaths: [], expectAdapters: ["deepsearcher"], ...options });

test("every method is evaluated on the same frozen cases and labels", () => {
  const receipt = run();
  const ids = receipt.methods.map(method => method.id);
  assert.deepEqual(ids, ["exact", "keyword", "challenger", "deepsearcher"]);
  assert.equal(receipt.cases.length, 19);
  for (const row of receipt.cases) assert.deepEqual(Object.keys(row.by_method), ids);
  const denominators = new Set(receipt.methods.map(method => method.metrics.eligible_recall.denominator));
  assert.equal(denominators.size, 1);
  assert.equal([...denominators][0], receipt.cases.reduce((sum, row) => sum + row.relevant_count, 0));
});

test("receipt conforms to the frozen schema, has a self-consistent digest and is deterministic", () => {
  const a = run();
  const b = run();
  assert.deepEqual(validate("decision-receipt", a), []);
  const { digest: claimed, ...body } = a;
  assert.equal(digest(body), claimed);
  assert.equal(a.digest, b.digest);
  assert.equal(a.passed, true);
  assert.equal(a.evidence, "synthetic");
  for (const method of a.methods) assert.equal(method.metrics.final_wrong_scope_selections, 0);
});

test("missing DeepSearcher recording yields insufficient_evidence, not a failure", () => {
  const receipt = run();
  const rec = receipt.recommendations.find(item => item.candidate === "deepsearcher");
  assert.equal(rec.verdict, "insufficient_evidence");
  assert.equal(receipt.methods.find(method => method.id === "deepsearcher").available_cases, 0);
  assert.ok(receipt.recordings.every(item => item.status === "unavailable" && item.detail === "recording_missing"));
});

test("sample recording: out-of-scope top result gated, unknown and duplicate ids dropped, unavailable cases hold", () => {
  const receipt = run({ recordingPaths: [SAMPLE], expectAdapters: [] });
  const row = id => receipt.cases.find(item => item.case_id === id).by_method["sample-replay"];
  assert.deepEqual(row("lc-rear-locker-2010-us").selected, ["lc-004", "lc-001"]);
  assert.equal(row("lc-rear-locker-2010-us").pre_gate_out_of_scope, 1);
  assert.equal(row("lc-rear-locker-2010-us").outcome, "correct_answer");
  assert.equal(row("lc-transfer-2010-us").hold_reason, "adapter_unavailable");
  assert.equal(row("lc-crawl-2014-us").hold_reason, "adapter_unavailable");
  assert.equal(row("lc-rear-brakes-2006-us").outcome, "false_answer");
  assert.equal(row("nf-bb-2023-l").hold_reason, "adapter_unavailable");
  const loaded = receipt.recordings.find(item => item.dataset_id === "land-cruiser-synthetic");
  assert.equal(loaded.status, "loaded");
  assert.equal(receipt.methods.find(method => method.id === "sample-replay").metrics.final_wrong_scope_selections, 0);
  assert.equal(receipt.recommendations.find(item => item.candidate === "sample-replay").verdict, "insufficient_evidence");
});

test("a recording bound to a different input digest is treated as unavailable", () => {
  const dir = tmp();
  const recording = readJson(SAMPLE);
  recording.input.sha256 = "0".repeat(64);
  const path = writeJson(dir, "stale.json", recording);
  const receipt = run({ recordingPaths: [path], expectAdapters: [] });
  assert.equal(receipt.recordings.find(item => item.adapter_id === "sample-replay" && item.dataset_id === "land-cruiser-synthetic").detail, "input_digest_mismatch");
  assert.equal(receipt.methods.find(method => method.id === "sample-replay").available_cases, 0);
});

test("an invalid or reserved-id recording does not stop the run", () => {
  const dir = tmp();
  const reserved = readJson(SAMPLE);
  reserved.adapter.id = "keyword";
  const paths = [writeJson(dir, "reserved.json", reserved), writeJson(dir, "broken.json", { format: "nope" })];
  const receipt = run({ recordingPaths: paths });
  assert.equal(receipt.passed, true);
  assert.equal(receipt.recordings.filter(item => item.adapter_id === "(unknown)").length, 2);
});

test("an always-hold method cannot be adopted by avoiding false answers", async () => {
  const input = readJson(LC);
  const recording = {
    format: "retrieval-decision-lab/adapter-recording@1",
    adapter: { id: "always-hold", version: "1", recorded_at: "2026-12-04", synthetic: true, provenance: "test" },
    input: { dataset_id: input.dataset.id, sha256: digest(input) },
    cases: input.cases.map(kase => ({ case_id: kase.id, status: "ok", ranked: [] })),
  };
  const receipt = evaluate({ inputPaths: [LC], recordingPaths: [writeJson(tmp(), "hold.json", recording)] });
  const metrics = receipt.methods.find(method => method.id === "always-hold").metrics;
  assert.equal(metrics.false_answers, 0);
  assert.equal(receipt.recommendations.find(item => item.candidate === "always-hold").verdict, "keep_baseline");
});

test("F1: always-hold and unavailable methods earn no correct holds on conflicting and stale cases", () => {
  const recordingFor = (input, id) => ({
    format: "retrieval-decision-lab/adapter-recording@1",
    adapter: { id, version: "1", recorded_at: "2026-12-04", synthetic: true, provenance: "test" },
    input: { dataset_id: input.dataset.id, sha256: digest(input) },
    cases: input.cases.map(kase => ({ case_id: kase.id, status: "ok", ranked: [] })),
  });
  const dir = tmp();
  const paths = [LC, BK].map(path => writeJson(dir, `hold-${readJson(path).dataset.id}.json`, recordingFor(readJson(path), "always-hold")));
  const receipt = run({ recordingPaths: paths });
  const targets = receipt.cases.filter(row => ["conflicting_evidence", "stale_evidence"].includes(row.expected.hold_reason));
  assert.equal(targets.length, 4);
  for (const row of targets) {
    assert.equal(row.by_method["always-hold"].outcome, "wrong_hold", row.case_id);
    assert.equal(row.by_method.deepsearcher.outcome, "unavailable", row.case_id);
  }
  const hold = receipt.methods.find(method => method.id === "always-hold").metrics;
  assert.equal(hold.correct_holds, 2);
  assert.equal(hold.correct_holds, hold.hold_reason_matches);
  assert.equal(hold.wrong_holds, 4);
  const ds = receipt.methods.find(method => method.id === "deepsearcher").metrics;
  assert.equal(ds.correct_holds + ds.wrong_holds + ds.missed_answers + ds.correct_answers + ds.false_answers, 0);
  assert.equal(ds.unavailable_cases, 19);
  assert.ok(!receipt.decision_changes.some(change => change.candidate === "deepsearcher"));
  for (const method of receipt.methods) assert.equal(method.metrics.correct_holds, method.metrics.hold_reason_matches);
});

test("F2: the glossary ablation is reported and flips the challenger verdict on these fixtures", () => {
  const receipt = run();
  const [row] = receipt.sensitivity;
  assert.equal(row.candidate, "challenger");
  assert.equal(row.variant, "no_glossary");
  assert.equal(receipt.recommendations.find(rec => rec.candidate === "challenger").verdict, "adopt_candidate");
  assert.equal(row.verdict, "keep_baseline");
  assert.deepEqual(row.metrics.eligible_recall, { hits: 14, denominator: 17, value: 0.8235 });
  assert.equal(row.metrics.correct_answers, 9);
  const out = tmp();
  const result = spawnSync(process.execPath, [join(root, "bin/rdl.mjs"), "evaluate", "--recording", join(out, "no-recording.json"), "--out", out, "--quiet"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(join(out, "decision-report.md"), "utf8"), /flips to Keep baseline/);
});

test("F3: a non-synthetic recording with no ok case does not change the evidence label", () => {
  const input = readJson(LC);
  const recording = {
    format: "retrieval-decision-lab/adapter-recording@1",
    adapter: { id: "deepsearcher", version: "1", recorded_at: "2026-12-04", synthetic: false, provenance: "test: no rankings produced" },
    input: { dataset_id: input.dataset.id, sha256: digest(input) },
    cases: input.cases.map(kase => ({ case_id: kase.id, status: "unavailable", error: "provider not run" })),
  };
  const dir = tmp();
  const none = run({ recordingPaths: [writeJson(dir, "none.json", recording)] });
  assert.equal(none.evidence, "synthetic");
  recording.cases[0] = { case_id: input.cases[0].id, status: "ok", ranked: [{ passage_id: "lc-004" }] };
  const some = run({ recordingPaths: [writeJson(dir, "some.json", recording)] });
  assert.equal(some.evidence, "mixed");
});

test("a recording that replays keyword ranking cannot beat the keyword baseline", () => {
  const input = readJson(LC);
  const receipt0 = evaluate({ inputPaths: [LC] });
  assert.equal(receipt0.baseline, "keyword");
  // Build a recording identical to keyword's own ranking for every case.
  return import("../src/methods/keyword.mjs").then(keyword => {
    const recording = {
      format: "retrieval-decision-lab/adapter-recording@1",
      adapter: { id: "keyword-copy", version: "1", recorded_at: "2026-12-04", synthetic: true, provenance: "test" },
      input: { dataset_id: input.dataset.id, sha256: digest(input) },
      cases: input.cases.map(kase => ({ case_id: kase.id, status: "ok", ranked: keyword.rank({ kase, passages: input.passages }).ranked.map(item => ({ passage_id: item.id })) })),
    };
    const path = writeJson(tmp(), "copy.json", recording);
    const receipt = evaluate({ inputPaths: [LC], recordingPaths: [path] });
    const rec = receipt.recommendations.find(item => item.candidate === "keyword-copy");
    assert.equal(rec.verdict, "keep_baseline");
    assert.ok(!receipt.decision_changes.some(change => change.candidate === "keyword-copy"));
  });
});

test("inputs with different policies are rejected", () => {
  const dir = tmp();
  const other = readJson(BK);
  other.policy.min_recall_gain = 0.5;
  const path = writeJson(dir, "other.json", other);
  assert.throws(() => evaluate({ inputPaths: [LC, path] }), /identical policy/);
});

test("CLI evaluate writes receipt and report, validate accepts the receipt", () => {
  // The recording set is pinned to an absent file so real recordings in recordings/ cannot change the evidence label.
  const out = tmp();
  const result = spawnSync(process.execPath, [join(root, "bin/rdl.mjs"), "evaluate", "--recording", join(out, "no-recording.json"), "--out", out, "--quiet"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const report = readFileSync(join(out, "decision-report.md"), "utf8");
  assert.match(report, /Evidence: SYNTHETIC/);
  assert.match(report, /Keep baseline|Adopt candidate/);
  const check = spawnSync(process.execPath, [join(root, "bin/rdl.mjs"), "validate", join(out, "decision-receipt.json")], { encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr);
  const bad = spawnSync(process.execPath, [join(root, "bin/rdl.mjs"), "evaluate", "--input", join(out, "nope.json"), "--out", out], { encoding: "utf8" });
  assert.equal(bad.status, 2);
});
