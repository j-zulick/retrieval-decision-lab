// Renders decision-report.md from the receipt alone.
const recall = r => r.denominator ? `${r.hits}/${r.denominator} (${r.value.toFixed(4)})` : "n/a (0 relevant)";
const cell = value => String(value ?? "—").replaceAll("|", "\\|");
const VERDICT = { adopt_candidate: "Adopt candidate", keep_baseline: "Keep baseline", insufficient_evidence: "Insufficient evidence" };
const describe = r => r.decision === "answer" ? `answer "${r.value}"` : `hold: ${r.hold_reason}`;

export function renderReport(receipt) {
  const lines = [];
  const push = (...rows) => lines.push(...rows);
  push(`# Retrieval decision report`, "");
  push(`**Evidence: ${receipt.evidence.toUpperCase()}.** ${receipt.evidence === "synthetic"
    ? "Every passage, case and recording in this run is original synthetic or fictional material written for this lab. It shows how the methods behave on these constructed cases; it is not a measurement of real catalog quality."
    : "This run includes at least one non-synthetic recording; check each recording's provenance before relying on it."}`, "");
  push(`Lab ${receipt.lab_version} · receipt digest \`${receipt.digest}\` · run ${receipt.passed ? "**passed**" : "**FAILED** (wrong-scope selection reached a final answer)"}`, "");

  push(`## Decision`, "");
  push(`The question: does a candidate retrieval method earn its dependency over the better baseline? The baseline for this run is **${receipt.baseline}** (fewer false answers, then higher eligible recall, then more correct holds). Keeping the baseline is a valid result.`, "");
  push(`| Candidate | Verdict | Why |`, `| --- | --- | --- |`);
  for (const rec of receipt.recommendations) push(`| ${rec.candidate} | **${VERDICT[rec.verdict]}** | ${rec.reasons.map(cell).join("<br>")} |`);
  push("", `Policy: a candidate unavailable for any case is insufficient evidence. Otherwise adopt only with zero final wrong-scope selections, at most ${receipt.policy.max_false_answer_increase} more false answers, at most ${receipt.policy.max_correct_hold_decrease} fewer correct holds, no fewer correct answers, and either fewer false answers or an eligible-recall gain of at least ${receipt.policy.min_recall_gain}.`, "");

  push(`## Method results`, "");
  push(`| Method | Kind | Cases run | Eligible recall (hits/denominator) | Final wrong-scope selections | Near matches ranked in top k before gate | False answers | Correct answers | Correct holds | Missed answers | Fewer than k | Unavailable |`);
  push(`| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |`);
  for (const method of receipt.methods) {
    const m = method.metrics;
    push(`| ${method.id} | ${method.kind} | ${method.available_cases}/${m.cases} | ${recall(m.eligible_recall)} | ${m.final_wrong_scope_selections} | ${m.pre_gate_out_of_scope} | ${m.false_answers} | ${m.correct_answers} | ${m.correct_holds} | ${m.missed_answers} | ${m.fewer_than_k_cases} | ${m.unavailable_cases} |`);
  }
  push("", `Eligible recall counts labelled relevant passages that were selected after the eligibility gate. The denominator sums relevant passages over cases that have any; cases with zero eligible relevant evidence are excluded from it and judged by their hold instead.`, "");

  push(`## Case-level decision changes against ${receipt.baseline}`, "");
  if (!receipt.decision_changes.length) push(`No candidate changed any case outcome.`, "");
  else {
    push(`| Dataset | Case | Candidate | Baseline outcome | Candidate outcome | Direction |`, `| --- | --- | --- | --- | --- | --- |`);
    for (const change of receipt.decision_changes) push(`| ${change.dataset_id} | ${change.case_id} | ${change.candidate} | ${change.baseline_outcome} | ${change.candidate_outcome} | ${change.direction} |`);
    push("");
  }

  push(`## Cases`, "");
  const methodIds = receipt.methods.map(method => method.id);
  push(`| Dataset | Case | Covers | k | Eligible | Relevant | Expected | ${methodIds.join(" | ")} |`);
  push(`| ${["---", "---", "---", "---", "---", "---", "---", ...methodIds.map(() => "---")].join(" | ")} |`);
  for (const row of receipt.cases) {
    const expected = row.expected.decision === "answer" ? `answer "${row.expected.value}"` : `hold: ${row.expected.hold_reason}`;
    const cells = methodIds.map(methodId => {
      const r = row.by_method[methodId];
      return `${r.outcome === "correct_answer" || r.outcome === "correct_hold" ? "✓" : "✗"} ${cell(describe(r))}`;
    });
    push(`| ${row.dataset_id} | ${row.case_id} | ${row.covers.join(", ")} | ${row.k} | ${row.eligible_count} | ${row.relevant_count} | ${cell(expected)} | ${cells.join(" | ")} |`);
  }
  push("");

  push(`## Inputs and recordings`, "");
  for (const input of receipt.inputs) push(`- input \`${input.path}\` — dataset \`${input.dataset_id}\`, ${input.passages} passages, ${input.cases} cases, sha256 \`${input.sha256}\``);
  for (const rec of receipt.recordings) push(`- recording ${rec.adapter_id} for \`${rec.dataset_id ?? "?"}\`: ${rec.status} (${rec.detail}) \`${rec.path}\``);
  push("");
  return lines.join("\n");
}
