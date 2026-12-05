import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));
export const fixture = name => join(root, "fixtures", name);
export const LC = fixture("inputs/land-cruiser.json");
export const BK = fixture("inputs/bicycle-fitment.json");
export const SAMPLE = fixture("recordings/sample-replay.land-cruiser.json");
export const readJson = path => JSON.parse(readFileSync(path, "utf8"));
export const tmp = () => mkdtempSync(join(tmpdir(), "rdl-test-"));
export function writeJson(dir, name, value) {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(value, null, 2));
  return path;
}

// A minimal valid input with one case and caller-supplied passages and labels.
export function miniInput({ passages, kase = {}, label }) {
  const base = { id: "c1", question: "What rear axle fits?", scope: { model: "a", year: 2024 }, topic: "wheels", k: 2, as_of: "2026-12-04", covers: [] };
  return {
    format: "retrieval-decision-lab/input@1",
    dataset: { id: "mini", title: "mini", synthetic: true, provenance: "test" },
    scope_fields: ["model", "year"],
    passages,
    cases: [{ ...base, ...kase }],
    labels: { c1: label },
    policy: { min_recall_gain: 0.05, max_false_answer_increase: 0, max_correct_hold_decrease: 0 },
  };
}

export const passage = (id, overrides = {}) => ({
  id, source_id: "s", title: `title ${id}`, text: "rear axle text", scope: { model: "a", year: 2024 }, topic: "wheels",
  attribute: "rear_axle", value: "12x148", review: { state: "reviewed", valid_through: "2027-12-31" }, ...overrides,
});
