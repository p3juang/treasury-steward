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

import { readFile } from "node:fs/promises";
import {
  drySwap,
  readSnapshot,
} from "./chain.ts";
import {
  BOT_LIMITS,
  RPC_URL,
} from "./config.ts";
import {
  buildLlmContext,
  deterministicProposal,
  position,
} from "./decision.ts";
import { askLlm } from "./llm.ts";
import { validateAction } from "./policy.ts";
import {
  appendReceipt,
  buildReceipt,
  nextReceiptId,
  writeDashboardData,
} from "./receipt.ts";
import { SESSION_KEY_FILE } from "./session.ts";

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
// Live execution (gated — refuses until deploy-time facts exist).
// ---------------------------------------------------------------------------

async function executeLive(
  action: { kind: string },
): Promise<boolean> {
  const blockers: string[] = [];
  const snapshot = await readSnapshot();
  if (!snapshot.vault.deployed) blockers.push("vault realm not deployed");
  let sessionKey: string | null = null;
  try {
    const raw = await readFile(SESSION_KEY_FILE, "utf8");
    sessionKey = (JSON.parse(raw) as { privateKeyHex?: string }).privateKeyHex ?? null;
  } catch {
    blockers.push("no session key file (run: node src/session.ts create --keypair, then authorize on-chain)");
  }
  if (!sessionKey) blockers.push("session private key unreadable");
  // The router realm address (destination of vault.Execute for a swap) is
  // only known after deploy; the swap-via-router call shape is finalized
  // then. Until that constant exists, live mode stays off.
  blockers.push("router destination address not configured (deploy-time fact)");
  if (blockers.length > 0) {
    console.log("[live] REFUSED — blockers:");
    for (const b of blockers) console.log(`  - ${b}`);
    console.log("[live] Nothing was sent; the receipt is recorded as dry-run.");
    return false;
  }
  // Unreachable until the blockers above are cleared one by one at deploy
  // time. Intended shape when live:
  //   const wallet = await GnoWallet.fromPrivateKey(hex(sessionKey));
  //   wallet.connect(await GnoJSONRPCProvider.create(RPC_URL));
  //   await wallet.callMethod(VAULT_REALM, "Execute",
  //     [String(amountUgnot), ROUTER_ADDRESS, reason], "commit");
  //   await wallet.callMethod(RECEIPT_REALM, "Record",
  //     [action, String(amountUgnot), reason], "commit");
  console.log("[live] executed (this line is unreachable until gating is cleared)");
  return true;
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
