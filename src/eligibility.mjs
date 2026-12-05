// Eligibility is decided from passage metadata and the case request only. No score, rank or method output.
export function exclusionReason(passage, kase, scopeFields) {
  if (!scopeFields.every(field => passage.scope[field] === kase.scope[field])) return "wrong_scope";
  if (passage.topic !== kase.topic) return "wrong_topic";
  if (passage.review.state !== "reviewed") return "unreviewed";
  if (passage.review.valid_through < kase.as_of) return "stale";
  return null;
}

export const eligibleIds = (passages, kase, scopeFields) =>
  passages.filter(passage => exclusionReason(passage, kase, scopeFields) === null).map(passage => passage.id);
