import { exclusionReason } from "./eligibility.mjs";
import { caseView, methodView } from "./input.mjs";

export function runCase(method, input, kase) {
  const fields = input.scope_fields;
  const byId = new Map(input.passages.map(passage => [passage.id, passage]));
  const view = Object.freeze(input.passages.map(methodView));
  const result = method.rank({ kase: caseView(kase), passages: view, scopeFields: fields });
  const base = { available: result.available, detail: result.detail };
  if (!result.available) {
    return { ...base, decision: "hold", value: null, hold_reason: "adapter_unavailable", selected: [], excluded: [], fewer_than_k: true, pre_gate_out_of_scope: 0, explanation: null };
  }
  const excluded = [];
  const gated = [];
  for (const item of result.ranked) {
    const reason = exclusionReason(byId.get(item.id), kase, fields);
    if (reason) excluded.push({ id: item.id, reason });
    else gated.push(item);
  }
  const topK = new Set(result.ranked.slice(0, kase.k).map(item => item.id));
  const preGate = excluded.filter(item => item.reason === "wrong_scope" && topK.has(item.id)).length;
  const selectedItems = gated.slice(0, kase.k);
  const selected = selectedItems.map(item => item.id);
  const common = { ...base, selected, excluded, fewer_than_k: selected.length < kase.k, pre_gate_out_of_scope: preGate };
  if (selected.length === 0) {
    const reason = excluded.some(item => item.reason === "stale") ? "stale_evidence" : "no_eligible_evidence";
    return { ...common, decision: "hold", value: null, hold_reason: reason, explanation: null };
  }
  const top = byId.get(selected[0]);
  const explanation = selectedItems[0].explanation;
  const conflict = selected.some(passageId => byId.get(passageId).attribute === top.attribute && byId.get(passageId).value !== top.value);
  if (conflict) return { ...common, decision: "hold", value: null, hold_reason: "conflicting_evidence", explanation };
  return { ...common, decision: "answer", value: top.value, hold_reason: null, explanation };
}

export function outcomeOf(result, expected) {
  if (result.decision === "answer") return expected.decision === "answer" && result.value === expected.value ? "correct_answer" : "false_answer";
  return expected.decision === "hold" ? "correct_hold" : "missed_answer";
}
