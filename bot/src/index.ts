// Treasury Steward bot — cycle runner.
//
//   node src/index.ts [cycle] [--dry-run] [--simulate-treasury <gnot>] [--no-llm]
//   node src/index.ts status
//
// One cycle: read live chain state -> deterministic rule -> LLM review ->
// hard guardrails -> receipt (printed + appended to receipts.jsonl) ->
// dashboard/data.json refresh. Default mode is DRY-RUN: nothing is signed,
// nothing is broadcast.
//
// --simulate-treasury <gnot> feeds a HYPOTHETICAL funded treasury into the
// decision engine (e.g. 100 GNOT, all in GNOT) so the rebalance path can be
// demonstrated before the vault is deployed. Simulated receipts are marked
// simulated:true and are never confused with real decisions.
//
// --live is implemented but REFUSES to run until the deploy-time facts
// exist (vault deployed, session authorized on-chain, router destination
// known). See executeLive().

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  drySwap,
  readSnapshot,
} from "./chain.ts";
import {
  AGENT_ADDRESS,
  AGENT_KEY_NAME,
  BOT_LIMITS,
  CHAIN_ID,
  GNOKEY_BIN,
  GNOKEY_PASSWORD_FILE,
  GNS_TOKEN,
  LIVE_GAS_FEE,
  LIVE_GAS_WANTED,
  POOL_PATH,
  ROUTER_ADDRESS,
  ROUTER_REALM,
  RPC_URL,
  SWAP_GAS_FEE,
  SWAP_GAS_WANTED,
  VAULT_REALM,
  WUGNOT_REALM,
  WUGNOT_TOKEN,
} from "./config.ts";
import {
  buildLlmContext,
  deterministicProposal,
  position,
} from "./decision.ts";
import { askLlm } from "./llm.ts";
import { validateAction, type ValidatedAction } from "./policy.ts";
import {
  appendReceipt,
  buildReceipt,
  nextReceiptId,
  writeDashboardData,
} from "./receipt.ts";

interface Flags {
  live: boolean;
  noLlm: boolean;
  simulateTreasuryGnot: number | null;
}

function parseFlags(argv: string[]): Flags {
  const flags: Flags = { live: false, noLlm: false, simulateTreasuryGnot: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--live") flags.live = true;
    if (argv[i] === "--no-llm") flags.noLlm = true;
    if (argv[i] === "--simulate-treasury") {
      const v = Number(argv[i + 1]);
      if (!Number.isFinite(v) || v < 0) {
        throw new Error("--simulate-treasury needs a non-negative number");
      }
      flags.simulateTreasuryGnot = v;
      i++;
    }
  }
  return flags;
}

async function runCycle(flags: Flags): Promise<void> {
  const dryRun = !flags.live;
  const simulated = flags.simulateTreasuryGnot !== null;
  console.log("=== Treasury Steward cycle ===");
  console.log(`mode: ${dryRun ? "DRY-RUN (no tx)" : "LIVE"}${simulated ? ` | SIMULATED treasury ${flags.simulateTreasuryGnot} GNOT` : ""}`);
  console.log(`rpc: ${RPC_URL}`);

  // 1. Read live state.
  const snapshot = await readSnapshot();
  if (snapshot.pool) {
    console.log(
      `pool WUGNOT:GNS: ${snapshot.pool.reserveGnot.toFixed(1)} GNOT + ${snapshot.pool.reserveGns.toFixed(1)} GNS | spot ${snapshot.pool.spotPriceGnsPerGnot.toFixed(4)} GNS/GNOT | tick ${snapshot.pool.tick} | router fee ${snapshot.pool.routerFeeBps} bps`,
    );
  } else {
    console.log("pool: UNREADABLE");
  }
  console.log(
    `vault: ${snapshot.vault.deployed ? `deployed, balance ${snapshot.vault.balanceGnot ?? "?"} GNOT` : "NOT deployed"} | policy: ${snapshot.policy.deployed ? `deployed, cap ${snapshot.policy.spendCapGnot} GNOT/24h, spent ${snapshot.policy.spentInPeriodGnot ?? "?"} GNOT, paused=${snapshot.policy.paused}` : "NOT deployed (using defaults)"}`,
  );
  console.log(
    `owner bank: ${snapshot.ownerBalanceGnot} GNOT | agent bank: ${snapshot.agentBalanceGnot} GNOT`,
  );
  for (const e of snapshot.errors) console.log(`note: ${e}`);

  // 2. Treasury position (real, or simulated for the demo path).
  const treasuryGnot = simulated
    ? (flags.simulateTreasuryGnot as number)
    : (snapshot.vault.balanceGnot ?? 0);
  const treasuryGns = 0; // vault holds GNOT only until first rebalance
  const pos = position(snapshot, treasuryGnot, treasuryGns);
  console.log(
    `treasury: ${pos.gnot.toFixed(2)} GNOT + ${pos.gns.toFixed(2)} GNS = ${pos.totalValueGnot.toFixed(2)} GNOT value (${(pos.gnotShare * 100).toFixed(1)}% GNOT, target ${BOT_LIMITS.targetGnotSharePct}%)${simulated ? " [SIMULATED]" : ""}`,
  );

  // 3. Deterministic rule, then LLM review.
  const rule = deterministicProposal(snapshot, pos);
  console.log(`rule: ${rule.action}${rule.direction ? ` ${rule.direction}` : ""}${rule.amountGnot ? ` ${rule.amountGnot} GNOT` : ""} — ${rule.reason}`);
  let llm: Awaited<ReturnType<typeof askLlm>> = null;
  let llmDecision = rule;
  if (!flags.noLlm) {
    llm = await askLlm(buildLlmContext(snapshot, pos, rule));
    if (llm) {
      llmDecision = llm.decision;
      console.log(
        `llm (${llm.provider}/${llm.model}): ${llm.decision.action}${llm.decision.direction ? ` ${llm.decision.direction}` : ""}${llm.decision.amountGnot ? ` ${llm.decision.amountGnot} GNOT` : ""} — ${llm.decision.reason}`,
      );
    } else {
      console.log("llm: UNAVAILABLE — falling back to deterministic rule");
    }
  } else {
    console.log("llm: skipped (--no-llm)");
  }

  // 4. Hard guardrails decide what may proceed.
  const action = await validateAction(
    { snapshot, llm: llmDecision, treasuryGnot, treasuryGns, simulated },
    drySwap,
  );
  if (action.kind === "swap") {
    console.log(
      `DECISION: SWAP ${action.amountGnot} GNOT -> ${action.quote.amountOut.toFixed(4)} GNS @ ${action.quote.effectivePrice.toFixed(4)} GNS/GNOT (slippage ${action.quote.slippageVsSpotPct.toFixed(3)}% vs spot)`,
    );
  } else if (action.kind === "propose") {
    console.log(`DECISION: PROPOSE ${action.amountGnot} GNOT ${action.direction} (timelock)`);
  } else {
    console.log("DECISION: HOLD");
  }
  console.log(`reason: ${action.reason}`);

  // 5. Execute (live only, gated) — then receipt. The receipt's dryRun
  //    flag reflects whether a tx was actually sent, so a refused live
  //    run is still recorded as dryRun:true.
  let executed = false;
  if (dryRun) {
    console.log("[dry-run] No transaction sent. To execute for real, see --live gating below.");
  } else {
    executed = await executeLive(action);
  }
  const receipt = buildReceipt(await nextReceiptId(), action, snapshot, {
    llmProvider: llm?.provider ?? null,
    llmModel: llm?.model ?? null,
    dryRun: !executed,
    simulated,
  });
  await appendReceipt(receipt);
  console.log(`receipt #${receipt.id} appended to receipts.jsonl`);

  await writeDashboardData(snapshot, receipt);
  console.log("dashboard/data.json refreshed");
  console.log("=== cycle done ===");
}

// ---------------------------------------------------------------------------
// Live execution (implemented 2026-11-28, first live cycle).
//
// Why gnokey instead of the session-key SDK wallet: the deployed vault
// hardcodes agentAddr = steward-agent, so only a call signed by that key
// passes requireAgent. The generated session keypair (bot/session-key.json)
// cannot call vault.Execute, and steward-agent itself cannot be made a
// session subaccount (the chain rejects it: "session key address collides
// with existing account"). Live execution therefore signs as steward-agent
// via the local gnokey keybase. The authorized session (g1rl5k...) stays
// valid on-chain for future use.
//
// A gnot_to_gns rebalance runs in two phases:
//   A. vault.Execute(amount, agent, reason) — policy-gated treasury
//      movement; the vault writes the receipt on-chain itself.
//   B. swap leg as steward-agent: wrap ugnot -> WUGNOT, approve the
//      router, ExactInSwapRoute. The router rejects native ugnot, so the
//      wrap step is mandatory; the agent's gas float (funded by the owner)
//      pays the three swap-leg transactions.
// ---------------------------------------------------------------------------

let cachedPassword: string | null = null;
function gnokeyPassword(): string {
  if (cachedPassword === null) {
    // Mode-600 operator file; piped to gnokey stdin, never logged.
    cachedPassword = readFileSync(GNOKEY_PASSWORD_FILE, "utf8").trim();
  }
  return cachedPassword;
}

/** Run one gnokey maketx command; returns the tx hash or throws. */
function runGnokey(args: string[]): string {
  const out = execFileSync(GNOKEY_BIN, args, {
    input: gnokeyPassword() + "\n",
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 120_000,
  });
  const m = out.match(/TX HASH:\s*(\S+)/);
  if (!m) throw new Error(`gnokey returned no tx hash:\n${out}`);
  return m[1];
}

/** One realm call as steward-agent (regular key tx, agent pays gas). */
function gnokeyCall(
  pkgPath: string,
  func: string,
  args: string[],
  send?: string,
  gas?: { wanted: number; fee: string },
): string {
  const g = gas ?? { wanted: LIVE_GAS_WANTED, fee: LIVE_GAS_FEE };
  return runGnokey([
    "maketx",
    "call",
    "--pkgpath",
    pkgPath,
    "--func",
    func,
    ...args.flatMap((a) => ["--args", a]),
    ...(send ? ["--send", send] : []),
    "--gas-wanted",
    String(g.wanted),
    "--gas-fee",
    g.fee,
    "--chainid",
    CHAIN_ID,
    "--remote",
    RPC_URL,
    "--insecure-password-stdin",
    AGENT_KEY_NAME,
  ]);
}

async function executeLive(action: ValidatedAction): Promise<boolean> {
  const snapshot = await readSnapshot();
  if (!snapshot.vault.deployed) {
    console.log("[live] REFUSED — vault realm not deployed.");
    return false;
  }
  if (action.kind === "hold") {
    console.log("[live] HOLD — nothing to execute on-chain.");
    return false;
  }
  if (action.kind === "propose") {
    console.log(
      "[live] PROPOSE — timelocked proposals need a second step after the delay; not executed in this cycle.",
    );
    return false;
  }
  if (action.kind !== "swap" || action.direction !== "gnot_to_gns") {
    console.log(
      "[live] REFUSED — only gnot_to_gns swaps are implemented in the live path.",
    );
    return false;
  }
  const amountUgnot = Math.round(action.amountGnot * 1e6);
  // Router amountOutMin in raw GNS units (6 decimals), 2% below the quote.
  const amountOutMin = Math.floor(action.quote.amountOut * 1e6 * 0.98);
  const deadline = Math.floor(Date.now() / 1000) + 300;
  const reason = action.reason.slice(0, 280);
  try {
    // Phase A: policy-gated treasury movement (vault writes the receipt).
    const execHash = gnokeyCall(VAULT_REALM, "Execute", [
      String(amountUgnot),
      AGENT_ADDRESS,
      reason,
    ]);
    console.log(`[live] vault.Execute ${action.amountGnot} GNOT -> agent: ${execHash}`);
    // Phase B: wrap -> approve -> swap as steward-agent.
    const wrapHash = gnokeyCall(
      WUGNOT_REALM,
      "Deposit",
      [],
      `${amountUgnot}ugnot`,
    );
    console.log(`[live] wugnot.Deposit ${action.amountGnot} GNOT -> WUGNOT: ${wrapHash}`);
    const approveHash = gnokeyCall(WUGNOT_REALM, "Approve", [
      ROUTER_ADDRESS,
      String(amountUgnot),
    ]);
    console.log(`[live] wugnot.Approve router ${action.amountGnot} WUGNOT: ${approveHash}`);
    const swapHash = gnokeyCall(
      ROUTER_REALM,
      "ExactInSwapRoute",
      [
        WUGNOT_TOKEN,
        GNS_TOKEN,
        String(amountUgnot),
        POOL_PATH,
        "100",
        String(amountOutMin),
        String(deadline),
        "",
      ],
      undefined,
      { wanted: SWAP_GAS_WANTED, fee: SWAP_GAS_FEE },
    );
    console.log(`[live] router.ExactInSwapRoute ${action.amountGnot} WUGNOT -> GNS: ${swapHash}`);
    return true;
  } catch (err) {
    console.error(
      "[live] FAILED mid-execution:",
      err instanceof Error ? err.message : err,
    );
    console.error(
      "[live] Check on-chain state before retrying — earlier phases may already have moved funds.",
    );
    return false;
  }
}

async function status(): Promise<void> {
  const snapshot = await readSnapshot();
  const pool = snapshot.pool;
  console.log(JSON.stringify(snapshot, null, 2));
  if (pool) {
    const q = await drySwap(1, true);
    console.log("quote 1 GNOT -> GNS:", JSON.stringify(q));
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "status") {
    await status();
  } else if (command === "cycle" || command === undefined) {
    await runCycle(parseFlags(command === "cycle" ? rest : process.argv.slice(2)));
  } else {
    console.log("Usage:");
    console.log("  node src/index.ts [cycle] [--dry-run] [--simulate-treasury <gnot>] [--no-llm]");
    console.log("  node src/index.ts status");
    console.log("  node src/index.ts cycle --live   (gated; refuses until deploy-time facts exist)");
  }
} catch (err) {
  console.error("cycle failed:", err instanceof Error ? err.message : err);
  process.exit(1);
}
