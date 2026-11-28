# Treasury Steward — GNOME Tavern Hackathon (Gno.land)

Autonomous treasury steward on Gno.land testnet (Onyx): a policy-gated
treasury vault managed by an off-chain AI agent. Every agent action is
constrained on-chain (spend cap, allowlist, timelock, owner veto /
kill-switch) and every decision is written to an on-chain receipt log
with its reasoning, so the agent is auditable.

Targets: Bounty 1 (Best AI x Gno) + Bounty 7 (Best AI Agent Hack),
plus Main Track (and Bounty 9 / Bounty 13 as bonuses).

## Layout

- `realms/vault/` — treasury vault realm (holds GNOT + GRC20, no free withdrawal)
- `realms/policy/` — policy realm (spend cap, allowlist, timelock, kill-switch)
- `realms/receipt/` — receipt log realm (decision audit trail + Render dashboard)
- `bot/` — off-chain TypeScript agent (gno-js-client + Groq/Gemini LLM)
- `docs/` — design notes
- `DEPLOY.md` — live realm addresses + tx hashes on Onyx

## Status

- **Fase 1–2 SELESAI (28 Nov 2026):** toolchain gno/gnokey v1.8.0, 3 realm
  ditulis fresh, `gno test` 26/26 PASS. Lihat `DEPLOY.md`.
- **Fase 3 SELESAI (28 Nov 2026, dry-run):** bot agen TypeScript di `bot/`
  + dashboard statis di `dashboard/`. Bot membaca state live Onyx
  (pool WUGNOT:GNS, vault, policy, saldo bank), memutuskan rebalance
  (aturan deterministik target 50% GNOT + review LLM Groq/Gemini),
  memvalidasi dengan guardrail keras, dan mencatat receipt ke
  `bot/receipts.jsonl` + `dashboard/data.json`.
  - Dry-run end-to-end terverifikasi: siklus real → HOLD (vault belum
    ter-deploy, treasury kosong); siklus simulasi treasury 100 GNOT →
    SWAP 2 GNOT → 8,61 GNS @ 4,3052 (slippage 0,32% vs spot).
  - Session keys: kode + perintah `gnokey maketx session create` siap
    (`bot/SESSIONKEYS.md`); keypair session baru sudah di-generate
    (privkey `bot/session-key.json` mode 600, gitignored).
  - Mode live **terkunci** sampai realm ter-deploy (lihat `bot/src/index.ts`).
- **TERTAHAN — deploy realm:** saldo owner 0 GNOT; klaim faucet Onyx
  (300 GNOT) gagal via browser 28 Nov 18:44 WIB, menunggu user.
  Tanpa dana: tidak ada deploy, tidak ada session on-chain, tidak ada
  eksekusi live. Stop-loss: 8 Des 2026. Deadline submit: 18 Des 2026 08:00 WIB.

## Menjalankan bot

```bash
cd bot && npm install && npm run cycle        # dry-run (default, tanpa tx)
npm run cycle -- --simulate-treasury 100      # demo jalur rebalance
npm run session:create                        # perintah otorisasi session key
```

Dashboard: buka `dashboard/index.html` (data dari `dashboard/data.json`,
ditulis ulang tiap siklus bot).
