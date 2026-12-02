import { classify } from "./mock-ai.mjs";

const topics = new Set(["delivery", "pricing", "other"]);
const modelTimeoutMs = 300;

export async function triage(text) {
  try {
    const raw = await classify(text, { signal: AbortSignal.timeout(modelTimeoutMs) });
    const result = typeof raw === "string" ? JSON.parse(raw) : null;
    if (topics.has(result?.topic) && typeof result.draft === "string" && result.draft.trim()) {
      return { status: "ready", topic: result.topic, draft: result.draft };
    }
  } catch {
    // A provider error, timeout or malformed JSON takes the same manual path below.
  }
  return { status: "manual_review", topic: null, draft: null };
}
