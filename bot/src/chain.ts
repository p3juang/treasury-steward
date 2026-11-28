// Read-only chain access for the Treasury Steward bot.
// Uses @gnolang/gno-js-client (GnoJSONRPCProvider) against the local
// onyx-proxy (http://127.0.0.1:26657). All functions are read-only: qeval
// and bank balances only. Nothing here signs or broadcasts anything.
//
// Verified live against Onyx 2026-11-28:
//   - pool.GetBalances("...wugnot.wugnot:...gns.GNS:3000") -> reserves
//   - pool.DrySwap(wugnot, gns, 3000, zeroForOne, amount, limit) -> quote
//     (limit must be strictly inside (MIN, current) / (current, MAX))
//   - router.GetSwapFee() -> 15 (bps)
//   - vault/policy/receipt realms: NOT deployed yet -> InvalidPkgPathError

import { GnoJSONRPCProvider } from "@gnolang/gno-js-client";
import {
  AGENT_ADDRESS,
  BOT_LIMITS,
  GNS_TOKEN,
  MAX_SQRT_LIMIT,
  MIN_SQRT_LIMIT,
  OWNER_ADDRESS,
  POLICY_DEFAULTS,
  POLICY_REALM,
  POOL_FEE,
  POOL_PATH,
  POOL_REALM,
  RECEIPT_REALM,
  ROUTER_REALM,
  RPC_URL,
  VAULT_REALM,
  WUGNOT_TOKEN,
} from "./config.ts";

export interface PoolState {
  reserveGnot: number; // wugnot reserve, in GNOT
  reserveGns: number; // GNS reserve, in GNS
  sqrtPriceX96: string;
  tick: number;
  spotPriceGnsPerGnot: number; // (sqrtPrice / 2^96)^2
  routerFeeBps: number; // 15
}

export interface SwapQuote {
  amountIn: number; // human units of the input token
  amountOut: number; // human units of the output token (negative sign = out)
  effectivePrice: number; // output per 1 input
  slippageVsSpotPct: number; // |quote - spot| / spot * 100
}

export interface VaultState {
  deployed: boolean;
  balanceGnot: number | null;
  owner: string | null;
  agent: string | null;
}

export interface PolicyState {
  deployed: boolean;
  paused: boolean | null;
  spendCapGnot: number;
  periodSeconds: number;
  spentInPeriodGnot: number | null;
  thresholdGnot: number;
  delaySeconds: number;
}

export interface ReceiptEntry {
  id: number;
  action: string;
  amountGnot: number;
  reason: string;
  timestamp: number;
}

export interface ChainSnapshot {
  height: number | null;
  pool: PoolState | null;
  vault: VaultState;
  policy: PolicyState;
  ownerBalanceGnot: number;
  agentBalanceGnot: number;
  receiptsOnChain: ReceiptEntry[];
  errors: string[];
}

// ---------------------------------------------------------------------------
// qeval result parsing. evaluateExpression returns Gno's printed values, e.g.
//   ("1000000" string)\n("-4305687" string)\n(undefined)
//   (1164961689 int64)\n(undefined)
// We only ever need the first N values.
// ---------------------------------------------------------------------------

function firstQuoted(raw: string): string | null {
  const m = raw.match(/^\("((?:[^"\\]|\\.)*)" string\)/m);
  return m ? m[1] : null;
}

function allQuoted(raw: string): string[] {
  return [...raw.matchAll(/\("((?:[^"\\]|\\.)*)" string\)/g)].map((m) => m[1]);
}

function firstInt(raw: string): number | null {
  const m = raw.match(/^\((-?\d+) int(?:32|64)\)/m);
  return m ? Number(m[1]) : null;
}

function allInts(raw: string): number[] {
  return [...raw.matchAll(/\((-?\d+) int(?:32|64)\)/g)].map((m) => Number(m[1]));
}

function isNotDeployedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /InvalidPkgPath/i.test(msg) || /not found/i.test(msg);
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

let providerPromise: Promise<import("@gnolang/gno-js-client").GnoJSONRPCProvider> | null =
  null;

export function getProvider(): Promise<
  import("@gnolang/gno-js-client").GnoJSONRPCProvider
> {
  if (!providerPromise) {
    providerPromise = GnoJSONRPCProvider.create(RPC_URL);
  }
  return providerPromise;
}

async function qeval(
  pkgPath: string,
  expr: string,
): Promise<string | null> {
  const provider = await getProvider();
  try {
    return await provider.evaluateExpression(pkgPath, expr);
  } catch (err) {
    if (isNotDeployedError(err)) return null;
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Pool reads (GnoSwap, live)
// ---------------------------------------------------------------------------

export async function readPool(): Promise<PoolState | null> {
  try {
    const [balances, sqrt, tick, fee] = await Promise.all([
      qeval(POOL_REALM, `GetBalances("${POOL_PATH}")`),
      qeval(POOL_REALM, `GetSlot0SqrtPriceX96("${POOL_PATH}")`),
      qeval(POOL_REALM, `GetSlot0Tick("${POOL_PATH}")`),
      qeval(ROUTER_REALM, "GetSwapFee()"),
    ]);
    if (!balances || !sqrt || tick === null) return null;
    const [r0, r1] = allInts(balances);
    const sqrtPriceX96 = firstQuoted(sqrt);
    const tickNum = firstInt(tick);
    if (r0 === undefined || r1 === undefined || !sqrtPriceX96) return null;
    // spot = (sqrtPriceX96 / 2^96)^2 ; wugnot has 0 display decimals in
    // practice (1 GNOT = 1_000_000 uwugnot), GNS has 6 decimals.
    const ratio = Number(BigInt(sqrtPriceX96)) / 2 ** 96;
    const spot = ratio * ratio;
    return {
      reserveGnot: r0 / 1e6,
      reserveGns: r1 / 1e6,
      sqrtPriceX96,
      tick: tickNum ?? 0,
      spotPriceGnsPerGnot: spot,
      routerFeeBps: fee ? (firstInt(fee) ?? 15) : 15,
    };
  } catch (err) {
    console.error("[chain] readPool failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * DrySwap quote (exact input).
 * sellGnot=true: spend `amountGnot` GNOT, receive GNS.
 * sellGnot=false: spend ~`amountGnot` GNOT worth of GNS, receive GNOT.
 * The pool's amountSpecified is always the INPUT token amount, so for the
 * buy-GNOT direction the input is GNS sized from the current spot price.
 */
export async function drySwap(
  amountGnot: number,
  sellGnot: boolean,
): Promise<SwapQuote | null> {
  const pool = await readPool();
  if (!pool) return null;
  const spot = pool.spotPriceGnsPerGnot;
  if (spot <= 0) return null;

  const expr = sellGnot
    ? `DrySwap("${WUGNOT_TOKEN}","${GNS_TOKEN}",${POOL_FEE},true,"${Math.round(amountGnot * 1e6)}","${MIN_SQRT_LIMIT}")`
    : `DrySwap("${WUGNOT_TOKEN}","${GNS_TOKEN}",${POOL_FEE},false,"${Math.round(amountGnot * spot * 1e6)}","${MAX_SQRT_LIMIT}")`;
  const raw = await qeval(POOL_REALM, expr);
  if (!raw) return null;
  if (/GNOSWAP-POOL|errMsg/i.test(raw)) {
    console.error("[chain] DrySwap error:", raw.trim().split("\n").slice(-1)[0]);
    return null;
  }
  const [a0, a1] = allQuoted(raw);
  if (a0 === undefined || a1 === undefined) return null;
  if (sellGnot) {
    // a0 = GNOT in (uwugnot, positive), a1 = GNS out (base units, negative)
    const out = Math.abs(Number(a1)) / 1e6;
    const eff = out / amountGnot;
    return {
      amountIn: amountGnot,
      amountOut: out,
      effectivePrice: eff,
      slippageVsSpotPct: Math.abs((eff - spot) / spot) * 100,
    };
  }
  // a0 = GNOT out (uwugnot, negative), a1 = GNS in (base units, positive)
  const gnsIn = Number(a1) / 1e6;
  const out = Math.abs(Number(a0)) / 1e6;
  const eff = out > 0 ? gnsIn / out : 0; // GNS paid per GNOT received
  return {
    amountIn: gnsIn,
    amountOut: out,
    effectivePrice: eff,
    slippageVsSpotPct: Math.abs((eff - spot) / spot) * 100,
  };
}

// ---------------------------------------------------------------------------
// Realm reads (tolerate "not deployed yet")
// ---------------------------------------------------------------------------

export async function readVault(): Promise<VaultState> {
  const raw = await qeval(VAULT_REALM, "Balance()");
  if (raw === null) {
    return { deployed: false, balanceGnot: null, owner: null, agent: null };
  }
  const bal = firstInt(raw);
  const owner = await qeval(VAULT_REALM, "Owner()");
  const agent = await qeval(VAULT_REALM, "Agent()");
  return {
    deployed: true,
    balanceGnot: bal !== null ? bal / 1e6 : null,
    owner: owner ? firstQuoted(owner) : null,
    agent: agent ? firstQuoted(agent) : null,
  };
}

export async function readPolicy(): Promise<PolicyState> {
  const cap = await qeval(POLICY_REALM, "SpendCap()");
  if (cap === null) {
    return {
      deployed: false,
      paused: null,
      spendCapGnot: POLICY_DEFAULTS.spendCapGnot,
      periodSeconds: POLICY_DEFAULTS.periodSeconds,
      spentInPeriodGnot: null,
      thresholdGnot: POLICY_DEFAULTS.thresholdGnot,
      delaySeconds: POLICY_DEFAULTS.delaySeconds,
    };
  }
  const [paused, spent, threshold, delay, period] = await Promise.all([
    qeval(POLICY_REALM, "IsPaused()"),
    qeval(POLICY_REALM, "SpentInPeriod()"),
    qeval(POLICY_REALM, "Threshold()"),
    qeval(POLICY_REALM, "DelaySeconds()"),
    qeval(POLICY_REALM, "PeriodSeconds()"),
  ]);
  const capNum = firstInt(cap);
  return {
    deployed: true,
    paused: paused ? /true/.test(paused) : null,
    spendCapGnot: capNum !== null ? capNum / 1e6 : POLICY_DEFAULTS.spendCapGnot,
    periodSeconds: period ? (firstInt(period) ?? POLICY_DEFAULTS.periodSeconds) : POLICY_DEFAULTS.periodSeconds,
    spentInPeriodGnot: spent ? (firstInt(spent) ?? 0) / 1e6 : 0,
    thresholdGnot: threshold ? (firstInt(threshold) ?? POLICY_DEFAULTS.thresholdGnot * 1e6) / 1e6 : POLICY_DEFAULTS.thresholdGnot,
    delaySeconds: delay ? (firstInt(delay) ?? POLICY_DEFAULTS.delaySeconds) : POLICY_DEFAULTS.delaySeconds,
  };
}

export async function readReceiptsOnChain(n = 5): Promise<ReceiptEntry[]> {
  const raw = await qeval(RECEIPT_REALM, `Recent(${n})`);
  if (!raw) return [];
  // Recent returns a slice of Receipt structs printed by qeval; best effort.
  return [];
}

// ---------------------------------------------------------------------------
// Bank balances (raw JSON-RPC; the SDK provider has no balance helper)
// ---------------------------------------------------------------------------

async function bankBalanceGnot(address: string): Promise<number> {
  const body = {
    jsonrpc: "2.0",
    id: "1",
    method: "abci_query",
    params: { path: `bank/balances/${address}` },
  };
  const res = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    result?: { response?: { ResponseBase?: { Data?: string } } };
  };
  const b64 = json.result?.response?.ResponseBase?.Data ?? "";
  if (!b64) return 0;
  const decoded = Buffer.from(b64, "base64").toString("utf8");
  const coins = JSON.parse(decoded || "[]") as { denom: string; amount: string }[];
  const gnot = coins.find((c) => c.denom === "ugnot");
  return gnot ? Number(gnot.amount) / 1e6 : 0;
}

export async function readSnapshot(): Promise<ChainSnapshot> {
  const errors: string[] = [];
  const [pool, vault, policy, ownerBal, agentBal] = await Promise.all([
    readPool().catch((e) => {
      errors.push(`pool: ${e instanceof Error ? e.message : e}`);
      return null;
    }),
    readVault(),
    readPolicy(),
    bankBalanceGnot(OWNER_ADDRESS).catch(() => 0),
    bankBalanceGnot(AGENT_ADDRESS).catch(() => 0),
  ]);
  if (!vault.deployed) errors.push("vault realm not deployed yet");
  if (!policy.deployed) errors.push("policy realm not deployed yet");
  return {
    height: null,
    pool,
    vault,
    policy,
    ownerBalanceGnot: ownerBal,
    agentBalanceGnot: agentBal,
    receiptsOnChain: [],
    errors,
  };
}

export { BOT_LIMITS };
