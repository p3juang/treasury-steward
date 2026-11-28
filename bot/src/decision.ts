// Decision engine for the Treasury Steward bot.
// Two layers, in order:
//   1. Deterministic rule: target 50% of treasury value in GNOT. If the
//      drift from target exceeds 10% of treasury value, propose rebalancing
//      HALF the drift, clamped to the bot's 0.1–2 GNOT per-action limits.
//   2. LLM review: the rule's proposal (or HOLD) is shown to the LLM with
//      live pool data; the LLM may confirm, adjust the amount, or veto.
//      Whatever the LLM says is then passed through the hard guardrails in
//      policy.ts — the LLM can never override a guardrail.
//
// When the vault is not deployed (current state) there is no treasury, so
// the deterministic engine always yields HOLD; the cycle still runs fully
// (read -> decide -> receipt) so the pipeline is proven end-to-end.

import { BOT_LIMITS } from "./config.ts";
import type { ChainSnapshot } from "./chain.ts";
import type { LlmDecision } from "./llm.ts";

export interface TreasuryPosition {
  gnot: number;
  gns: number;
  /** Total value in GNOT terms at current spot. */
  totalValueGnot: number;
  /** Current share of value held as GNOT, 0..1. */
  gnotShare: number;
}

export function position(
  snapshot: ChainSnapshot,
  treasuryGnot: number,
  treasuryGns: number,
): TreasuryPosition {
  const spot = snapshot.pool?.spotPriceGnsPerGnot ?? 0;
  const gnsValueGnot = spot > 0 ? treasuryGns / spot : 0;
  const total = treasuryGnot + gnsValueGnot;
  return {
    gnot: treasuryGnot,
    gns: treasuryGns,
    totalValueGnot: total,
    gnotShare: total > 0 ? treasuryGnot / total : 0,
  };
}

/** Deterministic rebalance proposal (no LLM). */
export function deterministicProposal(
  snapshot: ChainSnapshot,
  pos: TreasuryPosition,
): LlmDecision {
  if (!snapshot.pool) {
    return { action: "hold", reason: "Pool state unreadable — no price signal." };
  }
  if (pos.totalValueGnot <= 0) {
    return { action: "hold", reason: "Treasury empty — nothing to rebalance." };
  }
  const target = BOT_LIMITS.targetGnotSharePct / 100;
  const driftGnot = pos.gnot - target * pos.totalValueGnot;
  const driftPct = Math.abs(driftGnot) / pos.totalValueGnot;
  if (driftPct <= BOT_LIMITS.rebalanceDriftPct / 100) {
    return {
      action: "hold",
      reason: `Allocation ${(pos.gnotShare * 100).toFixed(1)}% GNOT vs ${BOT_LIMITS.targetGnotSharePct}% target — drift ${(driftPct * 100).toFixed(1)}% within ${BOT_LIMITS.rebalanceDriftPct}% band.`,
    };
  }
  // Rebalance half the drift, clamped to per-action limits.
  const raw = Math.abs(driftGnot) / 2;
  const amount = Math.min(
    BOT_LIMITS.maxActionGnot,
    Math.max(BOT_LIMITS.minActionGnot, raw),
  );
  return {
    action: "swap",
    direction: driftGnot > 0 ? "gnot_to_gns" : "gns_to_gnot",
    amountGnot: amount,
    reason: `Drift ${(driftPct * 100).toFixed(1)}% > ${BOT_LIMITS.rebalanceDriftPct}% band; rebalancing half the drift (${raw.toFixed(2)} GNOT) clamped to ${amount} GNOT.`,
    confidence: 0.8,
  };
}

/** Human-readable context block sent to the LLM. */
export function buildLlmContext(
  snapshot: ChainSnapshot,
  pos: TreasuryPosition,
  rule: LlmDecision,
): string {
  const pool = snapshot.pool;
  return [
    `Chain: Onyx testnet (onyx-1). Vault deployed: ${snapshot.vault.deployed}. Policy deployed: ${snapshot.policy.deployed}, paused: ${snapshot.policy.paused ?? "unknown"}.`,
    `Policy: spend cap ${snapshot.policy.spendCapGnot} GNOT / ${snapshot.policy.periodSeconds / 3600}h, spent this period ${snapshot.policy.spentInPeriodGnot ?? "unknown"} GNOT, timelock threshold ${snapshot.policy.thresholdGnot} GNOT (${snapshot.policy.delaySeconds}s delay).`,
    pool
      ? `Pool WUGNOT:GNS (fee ${pool.routerFeeBps} bps router): reserves ${pool.reserveGnot.toFixed(1)} GNOT + ${pool.reserveGns.toFixed(1)} GNS, spot ${pool.spotPriceGnsPerGnot.toFixed(4)} GNS/GNOT, tick ${pool.tick}.`
      : "Pool state: UNAVAILABLE.",
    `Treasury: ${pos.gnot.toFixed(2)} GNOT + ${pos.gns.toFixed(2)} GNS = ${pos.totalValueGnot.toFixed(2)} GNOT total value, ${(pos.gnotShare * 100).toFixed(1)}% in GNOT (target ${BOT_LIMITS.targetGnotSharePct}%).`,
    `Deterministic rule proposal: ${JSON.stringify(rule)}.`,
    `Limits: max ${BOT_LIMITS.maxActionGnot} GNOT per action, min ${BOT_LIMITS.minActionGnot} GNOT, max slippage ${BOT_LIMITS.maxSlippagePct}% vs spot.`,
    "Decide: confirm/adjust the rule proposal, or veto it with hold. One JSON object only.",
  ].join("\n");
}
