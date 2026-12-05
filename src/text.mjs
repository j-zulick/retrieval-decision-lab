// Vehicle RAG keyword-baseline stopwords (reference: scoped-retrieval.mjs), reproduced as the keyword baseline.
export const BASELINE_STOPWORDS = new Set(["a", "an", "and", "are", "did", "for", "in", "is", "of", "on", "the", "was", "were", "what"]);

export const tokens = value => value.toLowerCase().match(/[a-z0-9]+/g) ?? [];
export const baselineWords = value => tokens(value).filter(word => !BASELINE_STOPWORDS.has(word));
