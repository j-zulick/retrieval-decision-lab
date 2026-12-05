import { exclusionReason } from "./eligibility.mjs";
import { caseView, methodView } from "./input.mjs";

export function runCase(method, input, kase) {
  const fields = input.scope_fields;
  const byId = new Map(input.passages.map(passage => [passage.id, passage]));
  // Fresh deep copies per run: a method that mutates its view cannot affect eligibility or other methods.
  const view = structuredClone(input.passages.map(methodView));
  const result = method.rank({ kase: structuredClone(caseView(kase)), passages: view, scopeFields: [...fields] });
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

// Erratum 2: a hold is correct only with the expected reason; an unavailable method earns no outcome credit.
export function outcomeOf(result, expected) {
  if (!result.available) return "unavailable";
  if (result.decision === "answer") return expected.decision === "answer" && result.value === expected.value ? "correct_answer" : "false_answer";
  if (expected.decision !== "hold") return "missed_answer";
  return result.hold_reason === expected.hold_reason ? "correct_hold" : "wrong_hold";
}
