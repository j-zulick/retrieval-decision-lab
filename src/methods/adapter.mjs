// Recorded adapter: replays an external retriever's ranked output. No network, key or fork at evaluation time.
import { existsSync, readFileSync } from "node:fs";
import { digest } from "../canonical.mjs";
import { validate } from "../validate.mjs";

const RESERVED = new Set(["exact", "keyword", "challenger"]);

export function loadRecording(path) {
  if (!existsSync(path)) return { status: "unavailable", detail: "recording_missing", recording: null, sha256: null };
  let recording;
  try {
    recording = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return { status: "unavailable", detail: "recording_unreadable", recording: null, sha256: null };
  }
  const sha = digest(recording);
  const errors = validate("adapter-recording", recording);
  if (errors.length) return { status: "unavailable", detail: `recording_invalid: ${errors[0]}`, recording: null, sha256: sha };
  if (RESERVED.has(recording.adapter.id)) return { status: "unavailable", detail: "recording_invalid: reserved adapter id", recording: null, sha256: sha };
  return { status: "loaded", detail: "ok", recording, sha256: sha };
}

export function bindRecording(loaded, input) {
  if (loaded.status !== "loaded") return loaded;
  if (loaded.recording.input.dataset_id !== input.dataset.id) return { ...loaded, status: "unavailable", detail: "dataset_mismatch" };
  if (loaded.recording.input.sha256 !== digest(input)) return { ...loaded, status: "unavailable", detail: "input_digest_mismatch" };
  return loaded;
}

export function adapterMethod(adapterId, bound) {
  const byCase = new Map((bound?.status === "loaded" ? bound.recording.cases : []).map(entry => [entry.case_id, entry]));
  return {
    id: adapterId,
    kind: "adapter",
    // Evidence labelling (Erratum 2): only a bound recording with at least one ok case contributes ranked evidence.
    contributes: bound?.status === "loaded" && bound.recording.cases.some(entry => entry.status === "ok"),
    synthetic: bound?.status === "loaded" ? bound.recording.adapter.synthetic : true,
    rank({ kase, passages }) {
      if (!bound || bound.status !== "loaded") return { available: false, detail: bound?.detail ?? "recording_missing", ranked: [], unknown: 0 };
      const entry = byCase.get(kase.id);
      if (!entry) return { available: false, detail: "case_missing_from_recording", ranked: [], unknown: 0 };
      if (entry.status !== "ok") return { available: false, detail: `case_${entry.status}`, ranked: [], unknown: 0 };
      const known = new Set(passages.map(passage => passage.id));
      const seen = new Set();
      const ranked = [];
      let unknown = 0;
      for (const item of entry.ranked ?? []) {
        if (!known.has(item.passage_id)) { unknown += 1; continue; }
        if (seen.has(item.passage_id)) continue;
        seen.add(item.passage_id);
        ranked.push({ id: item.passage_id, explanation: item.explanation ?? `recorded rank ${ranked.length + 1}${item.score !== undefined ? ` score ${item.score}` : ""}` });
      }
      return { available: true, detail: "ok", ranked, unknown };
    },
  };
}
