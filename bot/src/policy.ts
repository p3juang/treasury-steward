// Hard guardrails for the Treasury Steward bot.
// These run AFTER any LLM suggestion and BEFORE any action is printed or
// executed. The LLM advises; these rules decide. They mirror the on-chain
// policy realm (spend cap, threshold/timelock, allowlist, pause) and add
// the bot's own slippage/size limits for the thin GnoSwap pool.
//
// Every rejection produces a reason string that goes into the receipt, so
// a refused action is always explainable on-chain later.

import { BOT_LIMITS } from "./config.ts";
import type { ChainSnapshot, SwapQuote } from "./chain.ts";
import type { LlmDecision } from "./llm.ts";

export type ValidatedAction =
  | { kind: "hold"; reason: string }
  | {
      kind: "swap";
      direction: "gnot_to_gns" | "gns_to_gnot";
      amountGnot: number;
      quote: SwapQuote;
      reason: string;
    }
  | {
      kind: "propose";
      direction: "gnot_to_gns" | "gns_to_gnot";
      amountGnot: number;
      reason: string;
    };

export interface ValidationInput {
  snapshot: ChainSnapshot;
  llm: LlmDecision | null;
  /** Treasury used for the decision (real vault balance, or a simulated one). */
  treasuryGnot: number;
  treasuryGns: number;
  simulated: boolean;
}

/**
 * Validate a proposed action against every hard rule.
 * Returns the action that may proceed (possibly downgraded to HOLD).
 */
export async function validateAction(
  input: ValidationInput,
  getQuote: (
    amountGnot: number,
    sellGnot: boolean,
  ) => Promise<SwapQuote | null>,
): Promise<ValidatedAction> {
  const { snapshot, llm, treasuryGnot, treasuryGns } = input;
  const hold = (reason: string): ValidatedAction => ({ kind: "hold", reason });

  // 1. Vault must exist and hold funds — unless this is a simulation,
  //    which by definition assumes a deployed vault holding the simulated
  //    treasury (used to demo the rebalance path before deploy).
  if (!snapshot.vault.deployed && !input.simulated) {
    return hold(
      "Vault realm not deployed yet — treasury is empty, nothing to rebalance.",
    );
  }
  if (treasuryGnot + treasuryGns <= 0) {
    return hold("Treasury is empty — nothing to rebalance.");
  }

  // 2. Policy pause wins over everything.
  if (snapshot.policy.paused) {
    return hold("Policy realm is PAUSED — all spending blocked.");
  }

  // 3. No LLM decision (or LLM said hold) -> hold with the LLM's reason.
  if (!llm) {
    return hold("LLM unavailable — deterministic fallback: hold (no signal).");
  }
  if (llm.action === "hold") {
    return hold(`LLM decision: hold. ${llm.reason}`);
  }

  // 4. Direction + amount must be present and sane.
  const direction = llm.direction;
  const rawAmount = llm.amountGnot;
  if (!direction || typeof rawAmount !== "number" || !Number.isFinite(rawAmount)) {
    return hold("LLM decision missing direction/amount — hold.");
  }

  // 5. Clamp to the bot's per-action size limits (0.1–2 GNOT).
  const amount = Math.min(
    BOT_LIMITS.maxActionGnot,
    Math.max(BOT_LIMITS.minActionGnot, rawAmount),
  );
  const clamped = amount !== rawAmount;

  // 6. Spend cap: remaining = cap - spent this period.
  const spent = snapshot.policy.spentInPeriodGnot ?? 0;
  const remaining = snapshot.policy.spendCapGnot - spent;
  if (amount > remaining) {
    return hold(
      `Spend cap exceeded: ${amount} GNOT requested, only ${remaining.toFixed(2)} GNOT left in this 24h period.`,
    );
  }

  // 7. Timelock: amounts above the policy threshold become proposals.
  if (amount > snapshot.policy.thresholdGnot) {
    return {
      kind: "propose",
      direction,
      amountGnot: amount,
      reason: `${amount} GNOT exceeds the ${snapshot.policy.thresholdGnot} GNOT timelock threshold — must go through a ${snapshot.policy.delaySeconds}s timelocked proposal.`,
    };
  }

  // 8. The treasury must actually hold what we want to sell.
  if (direction === "gnot_to_gns" && amount > treasuryGnot) {
    return hold(
      `Insufficient GNOT: ${amount} requested, treasury holds ${treasuryGnot.toFixed(2)} GNOT.`,
    );
  }
  if (direction === "gns_to_gnot") {
    const gnsNeeded = amount * (snapshot.pool?.spotPriceGnsPerGnot ?? 0);
    if (gnsNeeded > treasuryGns) {
      return hold(
        `Insufficient GNS: need ~${gnsNeeded.toFixed(2)} GNS for ${amount} GNOT, treasury holds ${treasuryGns.toFixed(2)} GNS.`,
      );
    }
  }

  // 9. Quote + slippage guard against the thin pool.
  const quote = await getQuote(amount, direction === "gnot_to_gns");
  if (!quote) {
    return hold("No DrySwap quote available — hold (cannot price the trade).");
  }
  if (quote.slippageVsSpotPct > BOT_LIMITS.maxSlippagePct) {
    return hold(
      `Slippage guard: quote is ${quote.slippageVsSpotPct.toFixed(2)}% off spot (limit ${BOT_LIMITS.maxSlippagePct}%) — pool too thin for ${amount} GNOT now.`,
    );
  }

  return {
    kind: "swap",
    direction,
    amountGnot: amount,
    quote,
    reason: `${llm.reason}${clamped ? ` (amount clamped ${rawAmount} -> ${amount} GNOT by bot limits)` : ""}`,
  };
}
