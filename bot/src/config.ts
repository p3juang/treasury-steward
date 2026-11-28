// Shared constants for the Treasury Steward bot.
// All chain values were verified live against Onyx (onyx-1) on 2026-11-28.
// Units: GNOT amounts in this file are human units; on-chain they are ugnot
// (1 GNOT = 1_000_000 ugnot). GNS has 6 decimals as well.

export const CHAIN_ID = "onyx-1";

// RPC: the local onyx-proxy (see ../onyx-proxy.go) forwards to the Onyx RPC.
// The Gno toolchain and Node fetch both reach the chain through it, because
// direct TLS to the public RPC is intercepted on this VM. Override with
// ONYX_RPC_URL if a direct endpoint works from your machine.
export const RPC_URL =
  process.env.ONYX_RPC_URL ?? "http://127.0.0.1:26657";

// Direct public RPC (works with curl; kept as fallback documentation).
export const RPC_URL_DIRECT = "https://rpc.latest.testnets.gno.land:443";

export const OWNER_ADDRESS = "g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt";
export const AGENT_ADDRESS = "g1shremhu3jvezn7qcwyuymehzfytl070tdwn5gx";

export const REALM_BASE = `gno.land/r/${OWNER_ADDRESS}`;
export const POLICY_REALM = `${REALM_BASE}/policy`;
export const RECEIPT_REALM = `${REALM_BASE}/receipt`;
export const VAULT_REALM = `${REALM_BASE}/vault`;

// GnoSwap (verified live 2026-11-28). NOTE: token paths carry the symbol
// suffix — "gno.land/r/gnoland/wugnot" alone does NOT resolve a pool.
export const POOL_REALM = "gno.land/r/gnoswap/pool";
export const ROUTER_REALM = "gno.land/r/gnoswap/router";
export const WUGNOT_TOKEN = "gno.land/r/gnoland/wugnot.wugnot";
export const GNS_TOKEN = "gno.land/r/gnoswap/gns.GNS";
export const POOL_FEE = 3000; // 0.30%
export const POOL_PATH = `${WUGNOT_TOKEN}:${GNS_TOKEN}:${POOL_FEE}`;
export const POOL_ADDRESS = "g1dexaf6aqkkyr9yfy9d5up69lsn7ra80af34g5v";

// sqrtPriceLimitX96 bounds from the pool contract. DrySwap rejects a limit
// equal to the bound itself (strict inequality), so use bound +/- 1.
export const MIN_SQRT_RATIO = "4295128739";
export const MAX_SQRT_RATIO =
  "1461446703485210103287273052203988822378723970342";
export const MIN_SQRT_LIMIT = "4295128740"; // MIN + 1, for zeroForOne=true
export const MAX_SQRT_LIMIT =
  "1461446703485210103287273052203988822378723970341"; // MAX - 1

// GnoSwap router realm address (package address, verified from the
// gnoweb router page https://onyx.testnets.gno.land/r/gnoswap/router).
// Needed for the WUGNOT Approve call (the router is the spender).
export const ROUTER_ADDRESS = "g1vc883gshu5z7ytk5cdynhc8c2dh67pdp4cszkp";
// WUGNOT token realm (no symbol suffix — this is the package path,
// unlike WUGNOT_TOKEN which is the token key with the .wugnot suffix).
export const WUGNOT_REALM = "gno.land/r/gnoland/wugnot";

// Live execution signs with the agent key in the local gnokey keybase
// (see src/index.ts executeLive). The keybase password lives in the
// operator-owned file below (mode 600); it is piped to gnokey stdin
// and never logged. The session keypair (bot/session-key.json) CANNOT
// call vault.Execute: the deployed vault hardcodes agentAddr =
// steward-agent, and steward-agent itself cannot be a session
// subaccount (the chain rejects it: "session key address collides
// with existing account"). The authorized session (g1rl5k...) stays
// valid on-chain for future use; live execution signs as steward-agent.
export const AGENT_KEY_NAME = "steward-agent";
export const GNOKEY_BIN =
  process.env.GNOKEY_BIN ?? "/home/hatch/workspace/tools/gno/bin/gnokey";
export const GNOKEY_PASSWORD_FILE = new URL(
  "../../gnokey-secrets/password.txt",
  import.meta.url,
).pathname;
export const LIVE_GAS_WANTED = 10_000_000;
export const LIVE_GAS_FEE = "2000000ugnot"; // 0.2 ugnot/unit at 10M wanted
// (vault.Execute simulates at ~5.7M gas — the first live attempt failed
// out-of-gas at 5M wanted, before broadcast, so nothing moved.)
// The GnoSwap router swap simulates at ~126M gas (fixed overhead, not
// size-dependent: 0.1 GNOT costs 125.2M, 2 GNOT costs 126.3M). Node gas
// price is 1ugnot/1000gas, so a 150M-wanted swap only needs ~150k ugnot
// minimum fee; 1M ugnot is a comfortable margin.
export const SWAP_GAS_WANTED = 150_000_000;
export const SWAP_GAS_FEE = "1000000ugnot";

// Policy defaults from realms/policy/policy.gno (used while the realm is not
// yet deployed; once deployed, the bot reads the live values instead).
export const POLICY_DEFAULTS = {
  spendCapGnot: 10, // 10 GNOT per period
  periodSeconds: 86_400, // 24h
  thresholdGnot: 5, // >5 GNOT needs a timelocked proposal
  delaySeconds: 3_600, // 1h timelock
} as const;

// Bot guardrails — stricter than the on-chain policy.
export const BOT_LIMITS = {
  minActionGnot: 0.1, // smallest rebalance worth doing
  maxActionGnot: 2, // largest single rebalance (slippage guard, thin pool)
  maxSlippagePct: 2, // reject a quote worse than 2% vs spot
  rebalanceDriftPct: 10, // act only if allocation drifts >10% from target
  targetGnotSharePct: 50, // target: 50% of treasury value in GNOT
  defaultGasFee: "1000000ugnot",
} as const;

// LLM (free connectors; keys are NEVER in this repo — the helper CLIs
// resolve them through the secure credential store).
export const GROQ_HELPER =
  process.env.GROQ_HELPER ??
  "/home/hatch/workspace/custom-connectors/custom.groq/bin/test_api.py";
export const GEMINI_HELPER =
  process.env.GEMINI_HELPER ??
  "/home/hatch/workspace/custom-connectors/custom.gemini/bin/test_api.py";
export const GROQ_MODEL = "openai/gpt-oss-120b";
export const GEMINI_MODEL = "gemini-3.1-flash-lite";

// Receipt log (local mirror of the on-chain receipt realm format).
export const RECEIPTS_FILE = new URL("../receipts.jsonl", import.meta.url)
  .pathname;
export const DASHBOARD_DATA_FILE = new URL(
  "../../dashboard/data.json",
  import.meta.url,
).pathname;
