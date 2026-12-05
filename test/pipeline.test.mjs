import assert from "node:assert/strict";
import { test } from "node:test";
import { eligibleIds, exclusionReason } from "../src/eligibility.mjs";
import { adapterMethod } from "../src/methods/adapter.mjs";
import * as challenger from "../src/methods/challenger.mjs";
import * as exact from "../src/methods/exact.mjs";
import * as keyword from "../src/methods/keyword.mjs";
import { outcomeOf, runCase } from "../src/pipeline.mjs";
import { LC, miniInput, passage, readJson } from "./helpers.mjs";

const fixed = ranked => ({ id: "fixed", kind: "adapter", rank: () => ({ available: true, detail: "ok", ranked: ranked.map(id => ({ id, explanation: `fixed ${id}` })) }) });
const hold = { relevant: [], expected: { decision: "hold", hold_reason: "no_eligible_evidence" }, note: "" };

test("eligibility reasons are checked in the frozen order", () => {
  const kase = { scope: { model: "a", year: 2024 }, topic: "wheels", as_of: "2026-12-04" };
  const fields = ["model", "year"];
  assert.equal(exclusionReason(passage("p", { scope: { model: "a", year: "2024" }, topic: "x" }), kase, fields), "wrong_scope");
  assert.equal(exclusionReason(passage("p", { topic: "x", review: { state: "unreviewed", valid_through: "2000-01-01" } }), kase, fields), "wrong_topic");
  assert.equal(exclusionReason(passage("p", { review: { state: "unreviewed", valid_through: "2000-01-01" } }), kase, fields), "unreviewed");
  assert.equal(exclusionReason(passage("p", { review: { state: "reviewed", valid_through: "2026-12-03" } }), kase, fields), "stale");
  assert.equal(exclusionReason(passage("p", { review: { state: "reviewed", valid_through: "2026-12-04" } }), kase, fields), null);
});

test("eligibility does not depend on corpus order or on any method", () => {
  const input = readJson(LC);
  for (const kase of input.cases) {
    const forward = eligibleIds(input.passages, kase, input.scope_fields).sort();
    const reversed = eligibleIds([...input.passages].reverse(), kase, input.scope_fields).sort();
    assert.deepEqual(forward, reversed);
  }
});

test("wrong-scope near match ranked first never reaches the final selection", () => {
  const input = miniInput({
    passages: [passage("near", { scope: { model: "a", year: 2025 }, value: "12x157" }), passage("p1")],
    label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" },
  });
  const result = runCase(fixed(["near", "p1"]), input, input.cases[0]);
  assert.deepEqual(result.selected, ["p1"]);
  assert.equal(result.pre_gate_out_of_scope, 1);
  assert.deepEqual(result.excluded, [{ id: "near", reason: "wrong_scope" }]);
  assert.equal(result.value, "12x148");
});

test("fewer than k eligible passages still answers and flags it", () => {
  const input = miniInput({ passages: [passage("p1")], kase: { k: 3 }, label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" } });
  const result = runCase(exact, input, input.cases[0]);
  assert.equal(result.decision, "answer");
  assert.equal(result.fewer_than_k, true);
  assert.equal(result.selected.length, 1);
});

test("zero eligible evidence holds; stale-only evidence holds as stale", () => {
  const zero = miniInput({ passages: [passage("p1", { scope: { model: "b", year: 2024 } })], label: hold });
  assert.equal(runCase(fixed(["p1"]), zero, zero.cases[0]).hold_reason, "no_eligible_evidence");
  const stale = miniInput({ passages: [passage("p1", { review: { state: "reviewed", valid_through: "2026-01-01" } })], label: { ...hold, expected: { decision: "hold", hold_reason: "stale_evidence" } } });
  const result = runCase(fixed(["p1"]), stale, stale.cases[0]);
  assert.equal(result.hold_reason, "stale_evidence");
  assert.equal(outcomeOf(result, stale.labels.c1.expected), "correct_hold");
});

test("conflicting eligible values for the top attribute hold instead of answering", () => {
  const input = miniInput({ passages: [passage("p1"), passage("p2", { value: "12x142" })], label: { relevant: ["p1", "p2"], expected: { decision: "hold", hold_reason: "conflicting_evidence" }, note: "" } });
  const result = runCase(fixed(["p1", "p2"]), input, input.cases[0]);
  assert.equal(result.hold_reason, "conflicting_evidence");
  const differentAttribute = miniInput({ passages: [passage("p1"), passage("p2", { attribute: "front_axle", value: "15x110" })], label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" } });
  assert.equal(runCase(fixed(["p1", "p2"]), differentAttribute, differentAttribute.cases[0]).decision, "answer");
});

test("an unavailable adapter holds every case without throwing", () => {
  const input = miniInput({ passages: [passage("p1")], label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" } });
  const missing = adapterMethod("deepsearcher", { status: "unavailable", detail: "recording_missing" });
  const result = runCase(missing, input, input.cases[0]);
  assert.equal(result.available, false);
  assert.equal(result.hold_reason, "adapter_unavailable");
  assert.equal(outcomeOf(result, input.labels.c1.expected), "unavailable");
  const unbound = adapterMethod("deepsearcher", undefined);
  assert.equal(runCase(unbound, input, input.cases[0]).hold_reason, "adapter_unavailable");
});

test("a method that mutates its view cannot change eligibility", () => {
  const input = miniInput({ passages: [passage("p1")], label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" } });
  const vandal = { id: "vandal", kind: "adapter", rank: ({ kase, passages }) => { kase.scope.year = 1999; passages[0].scope.year = 1999; return { available: true, detail: "ok", ranked: [{ id: "p1", explanation: "x" }] }; } };
  assert.equal(runCase(vandal, input, input.cases[0]).decision, "answer");
  assert.equal(input.passages[0].scope.year, 2024);
  assert.equal(input.cases[0].scope.year, 2024);
});

test("wrong-reason holds are not correct holds", () => {
  assert.equal(outcomeOf({ available: true, decision: "hold", hold_reason: "no_eligible_evidence" }, { decision: "hold", hold_reason: "stale_evidence" }), "wrong_hold");
  assert.equal(outcomeOf({ available: true, decision: "hold", hold_reason: "stale_evidence" }, { decision: "hold", hold_reason: "stale_evidence" }), "correct_hold");
  assert.equal(outcomeOf({ available: false, decision: "hold", hold_reason: "adapter_unavailable" }, { decision: "hold", hold_reason: "stale_evidence" }), "unavailable");
});

test("methods never see attribute, value or labels", () => {
  const input = readJson(LC);
  const seen = [];
  const spy = { id: "spy", kind: "adapter", rank: ({ kase, passages }) => { seen.push({ kase, passages }); return { available: true, detail: "ok", ranked: [] }; } };
  runCase(spy, input, input.cases[0]);
  assert.deepEqual(Object.keys(seen[0].kase).sort(), ["id", "k", "question", "scope", "topic"]);
  for (const view of seen[0].passages) assert.deepEqual(Object.keys(view).sort(), ["id", "scope", "text", "title", "topic"]);
});

test("baselines and challenger rank deterministically and explain every result", () => {
  const input = readJson(LC);
  for (const method of [exact, keyword, challenger]) {
    for (const kase of input.cases) {
      const a = method.rank({ kase, passages: input.passages, scopeFields: input.scope_fields });
      const b = method.rank({ kase, passages: input.passages, scopeFields: input.scope_fields });
      assert.deepEqual(a, b);
      for (const item of a.ranked) assert.ok(item.explanation.length > 0);
    }
  }
});

test("challenger alias glossary maps spelled-out and abbreviated forms to one concept", () => {
  assert.deepEqual(challenger.analyze("Active Height Control").terms, challenger.analyze("AHC").terms);
  assert.deepEqual(challenger.analyze("tires").terms, challenger.analyze("tire").terms);
  assert.ok(!challenger.analyze("Which rear axle does it take?").terms.includes("doe"));
});
