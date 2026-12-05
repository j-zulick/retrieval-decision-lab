// Keyword baseline: count of distinct question words present in title+text (Vehicle RAG rankKeywords semantics).
import { baselineWords } from "../text.mjs";

export const id = "keyword";
export const kind = "baseline";

export function rank({ kase, passages }) {
  const terms = [...new Set(baselineWords(kase.question))];
  const ranked = passages.map(passage => {
    const words = new Set(baselineWords(`${passage.title} ${passage.text}`));
    const matched = terms.filter(term => words.has(term));
    return { passage, matched };
  }).filter(match => match.matched.length > 0)
    .sort((a, b) => b.matched.length - a.matched.length || a.passage.id.localeCompare(b.passage.id, "en"))
    .map(({ passage, matched }) => ({ id: passage.id, explanation: `keyword overlap ${matched.length}/${terms.length}: ${matched.join(", ")}` }));
  return { available: true, detail: "ok", ranked };
}
