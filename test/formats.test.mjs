import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical, digest } from "../src/canonical.mjs";
import { checkInput } from "../src/input.mjs";
import { check, loadSchema, validate } from "../src/validate.mjs";
import { BK, LC, SAMPLE, miniInput, passage, readJson } from "./helpers.mjs";

test("canonical digest ignores key order and whitespace", () => {
  assert.equal(canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
  assert.equal(digest({ x: 1, y: 2 }), digest(JSON.parse('{ "y": 2,\n "x": 1 }')));
});

test("frozen schemas parse and declare v1 ids", () => {
  assert.equal(loadSchema("input").$id, "retrieval-decision-lab/input@1");
  assert.equal(loadSchema("adapter-recording").$id, "retrieval-decision-lab/adapter-recording@1");
  assert.equal(loadSchema("decision-receipt").$id, "retrieval-decision-lab/decision-receipt@1");
});

test("shipped fixtures are valid, synthetic and cover every required situation", () => {
  const covered = new Set();
  for (const path of [LC, BK]) {
    const input = readJson(path);
    assert.deepEqual(checkInput(input), []);
    assert.equal(input.dataset.synthetic, true);
    for (const kase of input.cases) for (const tag of kase.covers) covered.add(tag);
  }
  for (const tag of ["competing_eligible", "near_match_out_of_scope", "wrong_scope", "fewer_than_k", "zero_eligible", "conflicting_evidence", "stale_evidence", "adapter_unavailable"]) {
    assert.ok(covered.has(tag), `fixtures must cover ${tag}`);
  }
  assert.deepEqual(validate("adapter-recording", readJson(SAMPLE)), []);
});

test("input checker rejects labels that are not eligible, missing labels and wrong formats", () => {
  const stale = miniInput({ passages: [passage("p1", { review: { state: "reviewed", valid_through: "2020-01-01" } })], label: { relevant: ["p1"], expected: { decision: "answer", value: "12x148" }, note: "" } });
  assert.match(checkInput(stale).join("\n"), /not eligible \(stale\)/);
  const missing = miniInput({ passages: [passage("p1")], label: { relevant: [], expected: { decision: "hold", hold_reason: "no_eligible_evidence" }, note: "" } });
  missing.labels = {};
  assert.match(checkInput(missing).join("\n"), /missing label/);
  const wrongFormat = { ...missing, format: "retrieval-decision-lab/input@2" };
  assert.match(checkInput(wrongFormat).join("\n"), /format/);
  const badScope = miniInput({ passages: [passage("p1", { scope: { model: "a" } })], label: { relevant: [], expected: { decision: "hold", hold_reason: "no_eligible_evidence" }, note: "" } });
  assert.match(checkInput(badScope).join("\n"), /scope keys/);
  const valueMismatch = miniInput({ passages: [passage("p1")], label: { relevant: ["p1"], expected: { decision: "answer", value: "other" }, note: "" } });
  assert.match(checkInput(valueMismatch).join("\n"), /value differs/);
});

test("schema checker handles refs, anyOf and type unions", () => {
  const schema = { $defs: { n: { type: "integer" } }, type: "object", properties: { a: { $ref: "#/$defs/n" }, b: { anyOf: [{ type: "null" }, { enum: ["x"] }] } }, additionalProperties: false };
  assert.deepEqual(check(schema, { a: 1, b: null }), []);
  assert.equal(check(schema, { a: 1.5, b: "y", c: 0 }).length, 3);
});
