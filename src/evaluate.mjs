import { readFileSync } from "node:fs";
import { basename, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { digest } from "./canonical.mjs";
import { eligibleIds, exclusionReason } from "./eligibility.mjs";
import { loadInput } from "./input.mjs";
import { adapterMethod, bindRecording, loadRecording } from "./methods/adapter.mjs";
import { makeChallenger } from "./methods/challenger.mjs";
import * as exact from "./methods/exact.mjs";
import * as keyword from "./methods/keyword.mjs";
import { outcomeOf, runCase } from "./pipeline.mjs";

export const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const LAB_VERSION = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")).version;
export const FORMAT = "retrieval-decision-lab/decision-receipt@1";

export function displayPath(path) {
  const rel = relative(ROOT, resolve(path));
  return rel.startsWith("..") || rel === "" ? `external/${basename(path)}` : rel.split(sep).join("/");
}

const emptyMetrics = () => ({
  cases: 0, eligible_recall: { hits: 0, denominator: 0, value: null }, final_wrong_scope_selections: 0, pre_gate_out_of_scope: 0,
  false_answers: 0, correct_answers: 0, correct_holds: 0, wrong_holds: 0, missed_answers: 0, hold_reason_matches: 0, fewer_than_k_cases: 0, unavailable_cases: 0,
});
const OUTCOME_KEY = { correct_answer: "correct_answers", false_answer: "false_answers", correct_hold: "correct_holds", wrong_hold: "wrong_holds", missed_answer: "missed_answers", unavailable: null };
const round4 = value => Math.round(value * 10000) / 10000;

function chooseBaseline(metrics) {
  const order = ["exact", "keyword"].sort((a, b) => {
    const x = metrics[a], y = metrics[b];
    return x.false_answers - y.false_answers
      || (y.eligible_recall.value ?? -1) - (x.eligible_recall.value ?? -1)
      || y.correct_holds - x.correct_holds
      || (a === "keyword" ? -1 : 1);
  });
  return order[0];
}

function recommend(candidate, baseline, metrics, policy) {
  const c = metrics[candidate], b = metrics[baseline];
  if (c.unavailable_cases > 0) {
    return { candidate, baseline, verdict: "insufficient_evidence", reasons: [`candidate was unavailable for ${c.unavailable_cases} of ${c.cases} case(s); it cannot be judged on cases it did not run`] };
  }
  const reasons = [];
  const gain = (c.eligible_recall.value ?? 0) - (b.eligible_recall.value ?? 0);
  const rules = [
    [c.final_wrong_scope_selections === 0, `final wrong-scope selections ${c.final_wrong_scope_selections} (must be 0)`],
    [c.false_answers - b.false_answers <= policy.max_false_answer_increase, `false answers ${c.false_answers} vs baseline ${b.false_answers} (max increase ${policy.max_false_answer_increase})`],
    [b.correct_holds - c.correct_holds <= policy.max_correct_hold_decrease, `correct holds ${c.correct_holds} vs baseline ${b.correct_holds} (max decrease ${policy.max_correct_hold_decrease})`],
    [c.correct_answers >= b.correct_answers, `correct answers ${c.correct_answers} vs baseline ${b.correct_answers} (must not decrease)`],
    [c.false_answers < b.false_answers || gain >= policy.min_recall_gain, `benefit: false answers ${c.false_answers} vs ${b.false_answers}; eligible recall gain ${round4(gain)} (min ${policy.min_recall_gain})`],
  ];
  for (const [ok, text] of rules) reasons.push(`${ok ? "pass" : "fail"}: ${text}`);
  return { candidate, baseline, verdict: rules.every(([ok]) => ok) ? "adopt_candidate" : "keep_baseline", reasons };
}

function scoreMethod(method, inputs) {
  const m = emptyMetrics();
  for (const { input } of inputs) {
    for (const kase of input.cases) {
      const label = input.labels[kase.id];
      const relevant = new Set(label.relevant);
      const result = runCase(method, input, kase);
      const outcome = outcomeOf(result, label.expected);
      m.cases += 1;
      if (OUTCOME_KEY[outcome]) m[OUTCOME_KEY[outcome]] += 1;
      if (relevant.size) { m.eligible_recall.hits += result.selected.filter(id => relevant.has(id)).length; m.eligible_recall.denominator += relevant.size; }
      const byId = new Map(input.passages.map(passage => [passage.id, passage]));
      m.final_wrong_scope_selections += result.selected.filter(id => exclusionReason(byId.get(id), kase, input.scope_fields) === "wrong_scope").length;
      m.pre_gate_out_of_scope += result.pre_gate_out_of_scope;
      if (outcome === "correct_hold") m.hold_reason_matches += 1;
      if (result.available && result.fewer_than_k) m.fewer_than_k_cases += 1;
      if (!result.available) m.unavailable_cases += 1;
    }
  }
  m.eligible_recall.value = m.eligible_recall.denominator ? round4(m.eligible_recall.hits / m.eligible_recall.denominator) : null;
  return m;
}

export function evaluate({ inputPaths, recordingPaths = [], expectAdapters = [] }) {
  const inputs = inputPaths.map(path => ({ path, input: loadInput(path) }));
  const policy = inputs[0].input.policy;
  if (inputs.some(({ input }) => digest(input.policy) !== digest(policy))) throw new Error("all inputs in one run must carry identical policy objects");
  const datasetIds = inputs.map(({ input }) => input.dataset.id);
  if (new Set(datasetIds).size !== datasetIds.length) throw new Error("duplicate dataset id across inputs");

  const loaded = recordingPaths.map(path => ({ path, ...loadRecording(path) }));
  const adapterIds = new Set(expectAdapters);
  for (const item of loaded) if (item.recording) adapterIds.add(item.recording.adapter.id);
  const adapters = [...adapterIds].sort();

  const recordings = [];
  const methodsFor = new Map();
  for (const { input } of inputs) {
    const list = [exact, keyword, makeChallenger()];
    for (const adapterId of adapters) {
      const candidates = loaded.filter(item => item.recording?.adapter.id === adapterId && item.recording.input.dataset_id === input.dataset.id);
      const bound = candidates.length ? bindRecording(candidates[0], input) : { status: "unavailable", detail: "recording_missing" };
      if (candidates.length) recordings.push({ adapter_id: adapterId, dataset_id: input.dataset.id, path: displayPath(candidates[0].path), sha256: candidates[0].sha256, status: bound.status, detail: bound.detail });
      else recordings.push({ adapter_id: adapterId, dataset_id: input.dataset.id, path: "(none)", sha256: null, status: "unavailable", detail: "recording_missing" });
      list.push(adapterMethod(adapterId, bound));
    }
    methodsFor.set(input.dataset.id, list);
  }
  for (const item of loaded.filter(entry => !entry.recording)) {
    recordings.push({ adapter_id: "(unknown)", dataset_id: null, path: displayPath(item.path), sha256: item.sha256, status: "unavailable", detail: item.detail });
  }
  recordings.sort((a, b) => `${a.adapter_id}|${a.dataset_id}|${a.path}`.localeCompare(`${b.adapter_id}|${b.dataset_id}|${b.path}`, "en"));

  const methodIds = ["exact", "keyword", "challenger", ...adapters];
  const metrics = Object.fromEntries(methodIds.map(methodId => [methodId, emptyMetrics()]));
  const cases = [];
  for (const { input } of inputs) {
    const fields = input.scope_fields;
    const byId = new Map(input.passages.map(passage => [passage.id, passage]));
    for (const kase of input.cases) {
      const label = input.labels[kase.id];
      const relevant = new Set(label.relevant);
      const byMethod = {};
      for (const method of methodsFor.get(input.dataset.id)) {
        const result = runCase(method, input, kase);
        const outcome = outcomeOf(result, label.expected);
        const hits = result.selected.filter(passageId => relevant.has(passageId)).length;
        const wrongScope = result.selected.filter(passageId => exclusionReason(byId.get(passageId), kase, fields) === "wrong_scope").length;
        const m = metrics[method.id];
        m.cases += 1;
        if (OUTCOME_KEY[outcome]) m[OUTCOME_KEY[outcome]] += 1;
        if (relevant.size) { m.eligible_recall.hits += hits; m.eligible_recall.denominator += relevant.size; }
        m.final_wrong_scope_selections += wrongScope;
        m.pre_gate_out_of_scope += result.pre_gate_out_of_scope;
        const reasonMatch = result.available && result.decision === "hold" && label.expected.decision === "hold" ? result.hold_reason === label.expected.hold_reason : null;
        if (outcome === "correct_hold") m.hold_reason_matches += 1;
        if (result.available && result.fewer_than_k) m.fewer_than_k_cases += 1;
        if (!result.available) m.unavailable_cases += 1;
        byMethod[method.id] = {
          decision: result.decision, value: result.value, hold_reason: result.hold_reason, selected: result.selected, hits, outcome,
          hold_reason_match: reasonMatch, fewer_than_k: result.available ? result.fewer_than_k : false,
          pre_gate_out_of_scope: result.pre_gate_out_of_scope, explanation: result.explanation,
        };
      }
      cases.push({
        dataset_id: input.dataset.id, case_id: kase.id, covers: kase.covers, k: kase.k,
        eligible_count: eligibleIds(input.passages, kase, fields).length, relevant_count: relevant.size,
        expected: label.expected, by_method: byMethod,
      });
    }
  }
  for (const m of Object.values(metrics)) {
    m.eligible_recall.value = m.eligible_recall.denominator ? round4(m.eligible_recall.hits / m.eligible_recall.denominator) : null;
  }

  const baseline = chooseBaseline(metrics);
  const candidates = ["challenger", ...adapters];
  const good = new Set(["correct_answer", "correct_hold"]);
  const decisionChanges = [];
  for (const row of cases) {
    for (const candidate of candidates) {
      const before = row.by_method[baseline].outcome;
      const after = row.by_method[candidate].outcome;
      if (before === after || before === "unavailable" || after === "unavailable") continue;
      const direction = !good.has(before) && good.has(after) ? "improved" : good.has(before) && !good.has(after) ? "regressed" : "changed";
      decisionChanges.push({ dataset_id: row.dataset_id, case_id: row.case_id, candidate, baseline_outcome: before, candidate_outcome: after, direction });
    }
  }
  const available = methodId => metrics[methodId].cases - metrics[methodId].unavailable_cases;
  // Only recordings that contributed ranked output (loaded, bound and with an ok case) can change the evidence label.
  const contributing = [...methodsFor.values()].flat().filter(method => method.kind === "adapter" && method.contributes).map(method => method.synthetic);
  const evidence = inputs.every(({ input }) => input.dataset.synthetic) && contributing.every(Boolean) ? "synthetic" : "mixed";

  // Glossary ablation: the challenger's alias glossary and the cases share an author, so the verdict is also reported without it.
  const ablation = scoreMethod(makeChallenger({ glossary: false, id: "challenger" }), inputs);
  const ablationRec = recommend("challenger", baseline, { ...metrics, challenger: ablation }, policy);
  const sensitivity = [{
    candidate: "challenger", variant: "no_glossary",
    description: "challenger with an empty alias glossary (src/methods/aliases.json groups = [])",
    metrics: ablation, verdict: ablationRec.verdict, reasons: ablationRec.reasons,
  }];

  const receipt = {
    format: FORMAT,
    lab_version: LAB_VERSION,
    evidence,
    inputs: inputs.map(({ path, input }) => ({ dataset_id: input.dataset.id, path: displayPath(path), sha256: digest(input), passages: input.passages.length, cases: input.cases.length })),
    recordings,
    policy,
    baseline,
    methods: methodIds.map(methodId => ({
      id: methodId, kind: methodId === "challenger" ? "challenger" : adapters.includes(methodId) ? "adapter" : "baseline",
      available_cases: available(methodId), metrics: metrics[methodId],
    })),
    cases,
    decision_changes: decisionChanges,
    recommendations: candidates.map(candidate => recommend(candidate, baseline, metrics, policy)),
    sensitivity,
    passed: methodIds.every(methodId => metrics[methodId].final_wrong_scope_selections === 0),
  };
  return { ...receipt, digest: digest(receipt) };
}
