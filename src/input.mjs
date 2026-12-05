import { readFileSync } from "node:fs";
import { exclusionReason } from "./eligibility.mjs";
import { validate } from "./validate.mjs";

export function checkInput(input) {
  const errors = validate("input", input);
  if (errors.length) return errors;
  const fields = input.scope_fields;
  const sameKeys = scope => Object.keys(scope).length === fields.length && fields.every(field => field in scope);
  const passageIds = new Set();
  for (const passage of input.passages) {
    if (passageIds.has(passage.id)) errors.push(`duplicate passage id ${passage.id}`);
    passageIds.add(passage.id);
    if (!sameKeys(passage.scope)) errors.push(`passage ${passage.id}: scope keys must equal scope_fields`);
  }
  const caseIds = new Set();
  for (const kase of input.cases) {
    if (caseIds.has(kase.id)) errors.push(`duplicate case id ${kase.id}`);
    caseIds.add(kase.id);
    if (!sameKeys(kase.scope)) errors.push(`case ${kase.id}: scope keys must equal scope_fields`);
  }
  for (const key of Object.keys(input.labels)) if (!caseIds.has(key)) errors.push(`label for unknown case ${key}`);
  const byId = new Map(input.passages.map(passage => [passage.id, passage]));
  for (const kase of input.cases) {
    const label = input.labels[kase.id];
    if (!label) { errors.push(`case ${kase.id}: missing label`); continue; }
    const { expected, relevant } = label;
    if (expected.decision === "answer" && (expected.value === undefined || expected.hold_reason !== undefined)) errors.push(`case ${kase.id}: answer needs value and no hold_reason`);
    if (expected.decision === "hold" && (expected.hold_reason === undefined || expected.value !== undefined)) errors.push(`case ${kase.id}: hold needs hold_reason and no value`);
    if (expected.decision === "answer" && relevant.length === 0) errors.push(`case ${kase.id}: answer needs at least one relevant passage`);
    for (const passageId of relevant) {
      const passage = byId.get(passageId);
      if (!passage) { errors.push(`case ${kase.id}: unknown relevant passage ${passageId}`); continue; }
      const reason = exclusionReason(passage, kase, fields);
      if (reason) errors.push(`case ${kase.id}: relevant passage ${passageId} is not eligible (${reason})`);
      if (expected.decision === "answer" && passage.value !== expected.value) errors.push(`case ${kase.id}: relevant passage ${passageId} value differs from expected`);
    }
  }
  return errors;
}

export function loadInput(path) {
  const input = JSON.parse(readFileSync(path, "utf8"));
  const errors = checkInput(input);
  if (errors.length) {
    const error = new Error(`invalid input ${path}:\n  ${errors.join("\n  ")}`);
    error.errors = errors;
    throw error;
  }
  return input;
}

// What a method may see: no attribute, value or labels.
export const methodView = passage => ({ id: passage.id, title: passage.title, text: passage.text, scope: passage.scope, topic: passage.topic });
export const caseView = kase => ({ id: kase.id, question: kase.question, scope: kase.scope, topic: kase.topic, k: kase.k });
