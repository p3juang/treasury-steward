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
- `demo/` — video demo + naskah + bahan render
- `DEPLOY.md` — live realm addresses + tx hashes on Onyx

## Status

- **LIVE on Onyx testnet (29 Nov 2026):** all 3 realms deployed —
  `gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/{policy,receipt,vault}`.
  Deploy tx hashes in `DEPLOY.md`.
- **Fase 1–2 SELESAI (28 Nov 2026):** toolchain gno/gnokey v1.8.0, 3 realm
  ditulis fresh, `gno test` 26/26 PASS.
- **Fase 3 SELESAI — bot + dashboard (28 Nov 2026):** bot agen TypeScript
  di `bot/` + dashboard statis di `dashboard/`. Bot membaca state live
  Onyx (pool WUGNOT:GNS, vault, policy, saldo bank), memutuskan
  rebalance (aturan deterministik target 50% GNOT + review LLM
  Groq/Gemini), memvalidasi dengan guardrail keras, dan mencatat
  receipt ke `bot/receipts.jsonl` + `dashboard/data.json`.
- **Aksi live pertama — BERHASIL (28 Nov 2026 23:42 WIB):** vault didanai
  100 GNOT, session key diotorisasi on-chain (spend-limit 10 GNOT/24j,
  expiry 7 hari), bot mengeksekusi **SWAP 2 GNOT → 8,5975 GNS**
  (slippage 0,32%) dalam 4 tx: vault.Execute, wrap, approve, router
  swap. Receipt #1 tercatat on-chain; policy spent 2/10 GNOT. Saldo
  akhir: vault 98 GNOT, owner 71,14 GNOT, agent 2,67 GNOT + 8,6 GNS.
  Tx heights: fund 1479418, session 1479434, vault.Execute 1479551,
  swap 1479584. Detail di `bot/receipts.jsonl` (#11, `dryRun: false`).
  - Catatan: session keypair TIDAK bisa memanggil `vault.Execute`
    (vault hardcode alamat agent, dan agent tidak bisa jadi subaccount
    session — chain menolak); eksekusi live menandatangani langsung
    sebagai `steward-agent`. Lihat `bot/SESSIONKEYS.md`.
- **Video demo:** `demo/treasury-steward-demo.mp4` (2:07, 1080p, narasi
  Inggris) — naskah di `demo/demo-script.md`.
- **Stop-loss 8 Des 2026: TERPENUHI** (realm live + aksi end-to-end live
  terbukti). Deadline submit DoraHacks: 18 Des 2026 08:00 WIB.
  Target: Bounty 1 (Best AI × Gno) + Bounty 7 (Best AI Agent Hack).

## Menjalankan bot

```bash
cd bot && npm install && npm run cycle        # dry-run (default, tanpa tx)
npm run cycle -- --simulate-treasury 100      # demo jalur rebalance (dry-run)
npm run cycle -- --live                       # LIVE: satu siklus nyata di Onyx (kirim tx)
npm run session:create                        # otorisasi session key on-chain
npm run session:status                        # cek session on-chain
```

Dashboard: buka `dashboard/index.html` (data dari `dashboard/data.json`,
ditulis ulang tiap siklus bot).
