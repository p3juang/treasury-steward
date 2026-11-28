// Session-key tooling for the Treasury Steward bot.
//
// Gno session keys (#5307, live on Onyx) let the bot sign as a LIMITED
// subaccount of the owner: the owner authorizes the session on-chain with
// an expiry, a spend limit, and an allow-path list. The bot can then call
// ONLY the allowed realm methods, ONLY until expiry / spend limit, and the
// owner can revoke the session at any time.
//
// This file NEVER touches the chain by itself: `create` only generates a
// keypair locally (or reuses the existing agent key) and PRINTS the exact
// `gnokey maketx session create` command the owner runs interactively.
// Creating a session on-chain costs gas, so it needs a funded owner —
// which is exactly what is blocked until the faucet is claimed (see DEPLOY.md).
//
// Two subaccount options:
//   A. Existing `steward-agent` gnokey key (default): its bech32 pubkey is
//      printed by `gnokey list`. The bot signs through gnokey in that case.
//   B. Fresh keypair generated here (`create --keypair`): the private key is
//      saved to bot/session-key.json (mode 600, gitignored) and the bot signs
//      with the SDK wallet. This is the autonomous-agent path.
//
// The gpub1 encoding was verified against the real steward-agent key:
// the payload is a protobuf Any { "/tm.PubKeySecp256k1", { key: <33 bytes> } }
// bech32-encoded with HRP "gpub" and a 1000-char limit (BIP-173's 90-char
// limit is too short for the 117-char string).

import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { bech32 } from "bech32";
import { GnoWallet } from "@gnolang/gno-js-client";
import { getProvider } from "./chain.ts";
import {
  AGENT_ADDRESS,
  BOT_LIMITS,
  OWNER_ADDRESS,
  POLICY_REALM,
  RECEIPT_REALM,
  VAULT_REALM,
} from "./config.ts";

// Pubkey of the existing `steward-agent` key, from `gnokey list`
// (2026-11-28). Re-verify with `gnokey list` before running the command.
export const AGENT_PUBKEY_BECH32 =
  "gpub1pgfj7ard9eg82cjtv4u4xetrwqer2dntxyfzxz3pqddu6eul2yfrvzk93eamgzwgkhxhhj8htp8u82sjuqrfgamrfcr3wdnpuk2";

// Session parameters: tight on purpose. The bot only ever calls the vault
// (Execute / ExecuteProposed) and the receipt realm (Record), max 2 GNOT
// per action and 10 GNOT per 24h (mirrors the policy realm cap).
export const SESSION_PARAMS = {
  allowPaths: [
    `vm/exec:${VAULT_REALM}`,
    `vm/exec:${RECEIPT_REALM}`,
    `vm/exec:${POLICY_REALM}`,
  ],
  spendLimit: "10000000ugnot", // 10 GNOT per period
  spendPeriodSeconds: 86_400, // 24h
  expiresAt: "7d",
} as const;

export const SESSION_KEY_FILE = new URL("../session-key.json", import.meta.url)
  .pathname;
export const SESSION_INFO_FILE = new URL("../session.json", import.meta.url)
  .pathname;

/** Encode a 33-byte compressed secp256k1 pubkey as a gpub1 string. */
export function pubkeyToBech32(compressedPubkey: Uint8Array): string {
  if (compressedPubkey.length !== 33) {
    throw new Error(`expected 33-byte compressed pubkey, got ${compressedPubkey.length}`);
  }
  const inner = Buffer.concat([
    Buffer.from([0x0a, 0x21]),
    Buffer.from(compressedPubkey),
  ]);
  const any = Buffer.concat([
    Buffer.from([0x0a, 0x13]),
    Buffer.from("/tm.PubKeySecp256k1", "utf8"),
    Buffer.from([0x12, inner.length]),
    inner,
  ]);
  return bech32.encode("gpub", bech32.toWords(any), 1000);
}

function gnokeySessionCreateCmd(pubkeyBech32: string): string {
  const allow = SESSION_PARAMS.allowPaths
    .map((p) => `  --allow-paths "${p}"`)
    .join(" \\\n");
  return [
    "gnokey maketx session create \\",
    `  --pubkey ${pubkeyBech32} \\`,
    allow + " \\",
    `  --spend-limit ${SESSION_PARAMS.spendLimit} \\`,
    `  --spend-period ${SESSION_PARAMS.spendPeriodSeconds} \\`,
    `  --expires-at ${SESSION_PARAMS.expiresAt} \\`,
    `  --remote 127.0.0.1:26657 --chainid onyx-1 \\`,
    "  steward-owner",
  ].join("\n");
}

async function createKeypair(): Promise<void> {
  const wallet = await GnoWallet.createRandom();
  const signer = wallet.getSigner() as unknown as {
    getPrivateKey: () => Promise<Uint8Array>;
    getPublicKey: () => Promise<Uint8Array>;
  };
  const priv = await signer.getPrivateKey();
  const pub = await signer.getPublicKey();
  const address = await wallet.getAddress();
  const pubkeyBech32 = pubkeyToBech32(pub);

  await mkdir(dirname(SESSION_KEY_FILE), { recursive: true });
  await writeFile(
    SESSION_KEY_FILE,
    JSON.stringify(
      {
        address,
        privateKeyHex: Buffer.from(priv).toString("hex"),
        note: "Session subaccount private key. Low privilege by design (spend limit + allow-paths on-chain), but keep this file mode 600 and NEVER commit it.",
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  await chmod(SESSION_KEY_FILE, 0o600);
  await writeFile(
    SESSION_INFO_FILE,
    JSON.stringify(
      {
        address,
        pubkeyBech32,
        master: OWNER_ADDRESS,
        agent: AGENT_ADDRESS,
        allowPaths: SESSION_PARAMS.allowPaths,
        spendLimit: SESSION_PARAMS.spendLimit,
        spendPeriodSeconds: SESSION_PARAMS.spendPeriodSeconds,
        expiresAt: SESSION_PARAMS.expiresAt,
        maxActionGnot: BOT_LIMITS.maxActionGnot,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("Session keypair generated (offline, no chain interaction).");
  console.log(`  address : ${address}`);
  console.log(`  pubkey  : ${pubkeyBech32}`);
  console.log(`  privkey : saved to bot/session-key.json (mode 600, gitignored)`);
  console.log(`  info    : saved to bot/session.json`);
  console.log("");
  console.log("Owner: run this command (needs the funded owner key) to");
  console.log("authorize the session on-chain:");
  console.log(gnokeySessionCreateCmd(pubkeyBech32));
}

async function printAgentKeyCommand(): Promise<void> {
  console.log("Using the existing `steward-agent` gnokey key as the session");
  console.log("subaccount. Owner: run this command (needs the funded owner");
  console.log("key) to authorize the session on-chain:");
  console.log("");
  console.log(gnokeySessionCreateCmd(AGENT_PUBKEY_BECH32));
  console.log("");
  console.log("Verify the pubkey first with: gnokey list");
  console.log("To revoke later: gnokey maketx session revoke --pubkey <pubkey> steward-owner");
  console.log("To revoke all:   gnokey maketx session revokeall steward-owner");
}

async function status(): Promise<void> {
  const provider = await getProvider();
  try {
    const sessions = await provider.getSessions(OWNER_ADDRESS);
    console.log(`Sessions for master ${OWNER_ADDRESS}: ${sessions.length}`);
    for (const s of sessions) {
      console.log(JSON.stringify(s, null, 2));
    }
    if (sessions.length === 0) {
      console.log("No sessions on-chain (expected: realms not deployed, owner unfunded).");
    }
  } catch (err) {
    // The SDK's getSessions throws when the account has no sessions at all
    // (it maps over a null response). Treat that as "none on-chain".
    const msg = err instanceof Error ? err.message : String(err);
    if (/null|map|not found/i.test(msg)) {
      console.log(`Sessions for master ${OWNER_ADDRESS}: 0 (none on-chain).`);
      console.log("Expected: realms not deployed, owner unfunded.");
    } else {
      console.error("getSessions failed:", msg);
    }
  }
}

// CLI entry point — only when this file is run directly, NOT when imported
// (index.ts imports SESSION_KEY_FILE from here).
const isMain =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("/session.ts") ||
    process.argv[1].endsWith("\\session.ts"));
if (isMain) {
  const cmd = process.argv[2];
  if (cmd === "create" && process.argv.includes("--keypair")) {
    await createKeypair();
  } else if (cmd === "create") {
    await printAgentKeyCommand();
  } else if (cmd === "status") {
    await status();
  } else if (cmd === "revoke") {
    console.log("Owner: run one of these (needs the funded owner key):");
    console.log("");
    console.log("  gnokey maketx session revoke --pubkey <session-pubkey> steward-owner");
    console.log("  gnokey maketx session revokeall steward-owner");
    console.log("");
    console.log("Or from the SDK: wallet.revokeSession(sessionKeyAny, 'commit')");
  } else {
    console.log("Usage: node src/session.ts <create [--keypair] | status | revoke>");
    console.log("  create            print the gnokey command authorizing steward-agent");
    console.log("  create --keypair  generate a fresh session keypair (saved mode 600)");
    console.log("  status            list on-chain sessions for the owner (read-only)");
    console.log("  revoke            print the revoke commands");
  }
}
