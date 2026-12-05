// Offline challenger: BM25 over title+text with a fixed alias glossary, light plural folding,
// a scope-agreement feature and a query-coverage floor. Every score is decomposed in its explanation.
import { readFileSync } from "node:fs";
import { tokens } from "../text.mjs";


const K1 = 1.2;
const B = 0.75;
const SCOPE_WEIGHT = 2;
const COVERAGE_FLOOR = 0.5;
const STOPWORDS = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "did", "do", "does", "for", "from", "had", "has", "have", "how", "in", "is", "it", "its", "of", "on", "or", "s", "that", "the", "this", "to", "u", "was", "were", "what", "which", "with"]);
const GLOSSARY = JSON.parse(readFileSync(new URL("./aliases.json", import.meta.url), "utf8")).groups;
const fold = word => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
// Plural folding runs before alias matching on both sides, so "tires" and "tire" reach the same concept.
const phrasesFor = groups => groups.flatMap(group => group.phrases.map(phrase => ({ words: tokens(phrase).map(fold), concept: `~${group.concept}` })))
  .sort((a, b) => b.words.length - a.words.length);
const FULL = phrasesFor(GLOSSARY);

export function analyze(text, phrases = FULL) {
  const raw = tokens(text);
  const words = raw.map(fold);
  const out = [];
  const aliases = [];
  for (let i = 0; i < words.length;) {
    const hit = phrases.find(phrase => phrase.words.every((word, offset) => words[i + offset] === word));
    if (hit) {
      out.push(hit.concept);
      aliases.push(`${hit.words.join(" ")}→${hit.concept}`);
      i += hit.words.length;
      continue;
    }
    if (!STOPWORDS.has(raw[i])) out.push(words[i]);
    i += 1;
  }
  return { terms: out, aliases };
}

const round = value => Math.round(value * 1000) / 1000;

function rankWith(phrases, { kase, passages, scopeFields }) {
  const docs = passages.map(passage => ({ passage, terms: analyze(`${passage.title} ${passage.text}`, phrases).terms }));
  const avgdl = docs.reduce((sum, doc) => sum + doc.terms.length, 0) / docs.length;
  const df = new Map();
  for (const doc of docs) for (const term of new Set(doc.terms)) df.set(term, (df.get(term) ?? 0) + 1);
  const idf = term => Math.log(1 + (docs.length - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
  // Query terms absent from the whole corpus carry no evidence either way; they are reported but not weighed.
  const allTerms = [...new Set(analyze(kase.question, phrases).terms)];
  const query = allTerms.filter(term => df.has(term));
  const ignored = allTerms.filter(term => !df.has(term));
  const mass = query.reduce((sum, term) => sum + idf(term), 0);

  const scored = docs.map(({ passage, terms }) => {
    const tf = new Map();
    for (const term of terms) tf.set(term, (tf.get(term) ?? 0) + 1);
    const parts = query.filter(term => tf.has(term)).map(term => {
      const f = tf.get(term);
      return { term, score: idf(term) * (f * (K1 + 1)) / (f + K1 * (1 - B + B * terms.length / avgdl)) };
    });
    const bm25 = parts.reduce((sum, part) => sum + part.score, 0);
    const agree = scopeFields.filter(field => passage.scope[field] === kase.scope[field]).length;
    const scope = SCOPE_WEIGHT * agree / scopeFields.length;
    const coverage = mass ? parts.reduce((sum, part) => sum + idf(part.term), 0) / mass : 0;
    const missing = query.filter(term => !tf.has(term));
    return { passage, parts, bm25, scope, agree, coverage, missing, total: bm25 + scope };
  });

  const ranked = scored.filter(item => item.parts.length > 0 && item.coverage >= COVERAGE_FLOOR)
    .sort((a, b) => b.total - a.total || a.passage.id.localeCompare(b.passage.id, "en"))
    .map(item => ({
      id: item.passage.id,
      explanation: `bm25 ${round(item.bm25)} [${item.parts.map(part => `${part.term} ${round(part.score)}`).join(", ")}]`
        + ` + scope ${item.agree}/${scopeFields.length} ${round(item.scope)} = ${round(item.total)};`
        + ` coverage ${round(item.coverage)}${item.missing.length ? ` (missing: ${item.missing.join(", ")})` : ""}`
        + (ignored.length ? `; not in corpus: ${ignored.join(", ")}` : ""),
    }));
  return { available: true, detail: "ok", ranked };
}

// glossary: false runs the identical method with an empty alias glossary (used for the reported ablation).
export function makeChallenger({ glossary = true, id = "challenger" } = {}) {
  const phrases = glossary ? FULL : [];
  return { id, kind: "challenger", rank: request => rankWith(phrases, request) };
}

export const id = "challenger";
export const kind = "challenger";
export const rank = request => rankWith(FULL, request);
