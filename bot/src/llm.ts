// LLM calls for the Treasury Steward bot.
// Primary: Groq (openai/gpt-oss-120b). Fallback: Gemini (gemini-3.1-flash-lite).
// Both go through the connector helper CLIs, which resolve the API key from
// the secure credential store. NO key is ever read, printed, or stored here.
// The helpers print the provider's standard chat-completion JSON; we parse
// choices[0].message.content and extract the first {...} JSON object.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { GEMINI_HELPER, GEMINI_MODEL, GROQ_HELPER, GROQ_MODEL } from "./config.ts";

const execFileAsync = promisify(execFile);

export interface LlmDecision {
  action: "swap" | "hold" | "propose";
  direction?: "gnot_to_gns" | "gns_to_gnot";
  amountGnot?: number;
  reason: string;
  confidence?: number;
}

function runHelper(
  helper: string,
  prompt: string,
  model: string,
  timeoutMs = 45_000,
): Promise<string> {
  return execFileAsync("python3", [helper, "chat", prompt, model], {
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
  }).then(({ stdout }) => stdout);
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Extract a JSON string field value from raw (possibly truncated) helper
 * output. The helpers print `json.dumps(out)[:2000]`, so a long `reasoning`
 * field from gpt-oss-120b truncates the JSON and JSON.parse fails — but the
 * `content`/`text` field comes first, so it is intact. This regex pulls it
 * out and unescapes it with JSON.parse on the captured literal.
 */
function extractStringField(raw: string, field: string): string | null {
  const re = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`);
  const m = raw.match(re);
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return null;
  }
}

function parseCompletion(raw: string): LlmDecision | null {
  let content: string | null = null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    content =
      (parsed as { choices?: { message?: { content?: string } }[] })
        .choices?.[0]?.message?.content ??
      (parsed as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      }).candidates?.[0]?.content?.parts?.[0]?.text ??
      null;
  } catch {
    // Truncated helper output (2000-char cap): fall back to regex.
    content =
      extractStringField(raw, "content") ?? extractStringField(raw, "text");
  }
  if (!content) return null;
  const obj = extractJson(content) as Partial<LlmDecision> | null;
  if (!obj || typeof obj !== "object") return null;
  if (!["swap", "hold", "propose"].includes(String(obj.action))) return null;
  if (typeof obj.reason !== "string" || obj.reason.length === 0) return null;
  return {
    action: obj.action as LlmDecision["action"],
    direction: obj.direction as LlmDecision["direction"],
    amountGnot:
      typeof obj.amountGnot === "number" ? obj.amountGnot : undefined,
    reason: obj.reason,
    confidence:
      typeof obj.confidence === "number" ? obj.confidence : undefined,
  };
}

const SYSTEM_PROMPT = `You are the decision brain of "Treasury Steward", an autonomous
treasury agent on the Gno.land Onyx testnet. The treasury holds GNOT and GNS
tokens. The on-chain policy realm enforces: spend cap 10 GNOT per 24h,
actions above 5 GNOT need a 1h timelocked proposal, and only the router
allowlist destination may receive swaps. The GnoSwap pool is THIN (about
$115 TVL): never recommend more than 2 GNOT per action, and prefer HOLD
unless the allocation drift clearly justifies a rebalance.
Reply with EXACTLY one JSON object, no other text, no reasoning preamble:
{"action": "swap"|"hold"|"propose", "direction": "gnot_to_gns"|"gns_to_gnot",
 "amountGnot": <number, 0.1-2>, "reason": "<one sentence>", "confidence": <0-1>}`;

/** Ask the LLM for a rebalance decision. Returns null on any failure. */
export async function askLlm(context: string): Promise<{
  decision: LlmDecision;
  provider: string;
  model: string;
} | null> {
  const prompt = `${SYSTEM_PROMPT}\n\nLive state:\n${context}`;
  // Primary: Groq.
  try {
    const raw = await runHelper(GROQ_HELPER, prompt, GROQ_MODEL);
    const decision = parseCompletion(raw);
    if (decision) return { decision, provider: "groq", model: GROQ_MODEL };
    console.error("[llm] Groq returned unparseable output, trying Gemini");
  } catch (err) {
    console.error(
      "[llm] Groq failed:",
      err instanceof Error ? err.message : err,
    );
  }
  // Fallback: Gemini.
  try {
    const raw = await runHelper(GEMINI_HELPER, prompt, GEMINI_MODEL);
    const decision = parseCompletion(raw);
    if (decision) return { decision, provider: "gemini", model: GEMINI_MODEL };
    console.error("[llm] Gemini returned unparseable output");
  } catch (err) {
    console.error(
      "[llm] Gemini failed:",
      err instanceof Error ? err.message : err,
    );
  }
  return null;
}
