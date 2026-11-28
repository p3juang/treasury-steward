// Receipt logging for the Treasury Steward bot.
// Format mirrors the on-chain receipt realm (realms/receipt/receipt.gno):
//   Receipt { id, action, amount, reason, timestamp }
// plus bot-side fields (price, quote, model, dryRun, simulated) that the
// on-chain Record() call will carry in its `reason` string when live.
//
// Two sinks:
//   1. receipts.jsonl (repo root) — append-only local log, one JSON per line.
//   2. dashboard/data.json — latest snapshot + recent receipts for the
//      static dashboard (written by the cycle runner).

import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DASHBOARD_DATA_FILE, RECEIPTS_FILE } from "./config.ts";
import type { ChainSnapshot } from "./chain.ts";
import type { ValidatedAction } from "./policy.ts";

export interface BotReceipt {
  id: number;
  time: string; // ISO
  action: string; // "hold" | "swap" | "propose"
  amountGnot: number;
  direction: string | null;
  reason: string;
  priceGnsPerGnot: number | null;
  quoteOut: number | null;
  slippagePct: number | null;
  llmProvider: string | null;
  llmModel: string | null;
  dryRun: boolean;
  simulated: boolean;
  vaultDeployed: boolean;
}

export async function nextReceiptId(): Promise<number> {
  try {
    const text = await readFile(RECEIPTS_FILE, "utf8");
    const lines = text.trim().split("\n").filter(Boolean);
    if (lines.length === 0) return 1;
    const last = JSON.parse(lines[lines.length - 1]) as BotReceipt;
    return (last.id ?? 0) + 1;
  } catch {
    return 1;
  }
}

export function buildReceipt(
  id: number,
  action: ValidatedAction,
  snapshot: ChainSnapshot,
  opts: {
    llmProvider: string | null;
    llmModel: string | null;
    dryRun: boolean;
    simulated: boolean;
  },
): BotReceipt {
  const base = {
    id,
    time: new Date().toISOString(),
    priceGnsPerGnot: snapshot.pool?.spotPriceGnsPerGnot ?? null,
    llmProvider: opts.llmProvider,
    llmModel: opts.llmModel,
    dryRun: opts.dryRun,
    simulated: opts.simulated,
    vaultDeployed: snapshot.vault.deployed,
  };
  if (action.kind === "hold") {
    return {
      ...base,
      action: "hold",
      amountGnot: 0,
      direction: null,
      reason: action.reason,
      quoteOut: null,
      slippagePct: null,
    };
  }
  if (action.kind === "propose") {
    return {
      ...base,
      action: "propose",
      amountGnot: action.amountGnot,
      direction: action.direction,
      reason: action.reason,
      quoteOut: null,
      slippagePct: null,
    };
  }
  return {
    ...base,
    action: "swap",
    amountGnot: action.amountGnot,
    direction: action.direction,
    reason: action.reason,
    quoteOut: action.quote.amountOut,
    slippagePct: action.quote.slippageVsSpotPct,
  };
}

export async function appendReceipt(receipt: BotReceipt): Promise<void> {
  await mkdir(dirname(RECEIPTS_FILE), { recursive: true });
  await appendFile(RECEIPTS_FILE, JSON.stringify(receipt) + "\n", "utf8");
}

export async function readReceipts(limit = 20): Promise<BotReceipt[]> {
  try {
    const text = await readFile(RECEIPTS_FILE, "utf8");
    const lines = text.trim().split("\n").filter(Boolean);
    return lines
      .slice(-limit)
      .map((l) => JSON.parse(l) as BotReceipt)
      .reverse();
  } catch {
    return [];
  }
}

/** Rewrite dashboard/data.json from the latest snapshot + receipts. */
export async function writeDashboardData(
  snapshot: ChainSnapshot,
  latestReceipt: BotReceipt | null,
): Promise<void> {
  const receipts = await readReceipts(20);
  const data = {
    generatedAt: new Date().toISOString(),
    chain: "onyx-1",
    vaultDeployed: snapshot.vault.deployed,
    vaultBalanceGnot: snapshot.vault.balanceGnot,
    ownerBalanceGnot: snapshot.ownerBalanceGnot,
    agentBalanceGnot: snapshot.agentBalanceGnot,
    policy: {
      deployed: snapshot.policy.deployed,
      paused: snapshot.policy.paused,
      spendCapGnot: snapshot.policy.spendCapGnot,
      spentInPeriodGnot: snapshot.policy.spentInPeriodGnot,
      thresholdGnot: snapshot.policy.thresholdGnot,
      delaySeconds: snapshot.policy.delaySeconds,
    },
    pool: snapshot.pool
      ? {
          reserveGnot: snapshot.pool.reserveGnot,
          reserveGns: snapshot.pool.reserveGns,
          spotPriceGnsPerGnot: snapshot.pool.spotPriceGnsPerGnot,
          tick: snapshot.pool.tick,
          routerFeeBps: snapshot.pool.routerFeeBps,
        }
      : null,
    errors: snapshot.errors,
    latestReceipt,
    receipts,
  };
  await mkdir(dirname(DASHBOARD_DATA_FILE), { recursive: true });
  await writeFile(DASHBOARD_DATA_FILE, JSON.stringify(data, null, 2), "utf8");
}
