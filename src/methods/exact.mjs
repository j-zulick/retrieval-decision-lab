// Exact baseline: structured exact match on every scope field and the topic; corpus order. Ignores question text.
export const id = "exact";
export const kind = "baseline";

export function rank({ kase, passages, scopeFields }) {
  const ranked = passages
    .map((passage, index) => ({ passage, index }))
    .filter(({ passage }) => passage.topic === kase.topic && scopeFields.every(field => passage.scope[field] === kase.scope[field]))
    .map(({ passage, index }) => ({ id: passage.id, explanation: `exact scope+topic match; corpus position ${index + 1}` }));
  return { available: true, detail: "ok", ranked };
}
