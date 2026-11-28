# Treasury Steward — bot agen (fase 3)

Otak off-chain untuk agen Treasury Steward (GNOME Tavern, Onyx testnet).
Bot membaca state live dari chain (saldo vault, policy, harga pool GnoSwap),
memutuskan rebalance lewat aturan deterministik + review LLM gratis,
lalu memvalidasi keputusan itu dengan guardrail keras sebelum mencetak
receipt. **Mode default: dry-run — tidak ada transaksi yang dikirim.**

## Prasyarat

- Node.js ≥ 22.6 (repo memakai TypeScript langsung, tanpa build step)
- `npm install` di folder ini (sudah terpasang: `@gnolang/gno-js-client` 3.1.0)
- RPC Onyx: bot memakai `http://127.0.0.1:26657` (lihat `../onyx-proxy.go` —
  jalankan `go run ../onyx-proxy.go` bila proxy mati). Override:
  `ONYX_RPC_URL=http://127.0.0.1:26657`.

## Menjalankan satu siklus

```bash
cd bot
npm run cycle                 # dry-run: baca -> putuskan -> receipt -> dashboard
npm run cycle -- --no-llm     # tanpa LLM, hanya aturan deterministik
npm run cycle -- --simulate-treasury 100   # demo jalur rebalance dengan treasury hipotetis 100 GNOT (ditandai SIMULASI)
node src/index.ts status      # snapshot state saja + quote 1 GNOT
```

Satu siklus: baca pool WUGNOT:GNS (reserve, spot, DrySwap) + vault/policy
(qeval) + saldo bank owner/agent → aturan deterministik (target 50% nilai
di GNOT, bertindak bila drift > 10%) → review LLM (Groq `gpt-oss-120b`,
fallback Gemini `gemini-3.1-flash-lite`, lewat helper konektor — key tidak
pernah ada di repo/log) → guardrail keras (`src/policy.ts`: vault harus
ter-deploy, tidak paused, cap 24j, threshold timelock, saldo cukup,
slippage ≤ 2%, ukuran aksi 0,1–2 GNOT) → receipt ke `receipts.jsonl` +
refresh `dashboard/data.json`.

## Session keys

Bot mengeksekusi hanya sebagai session subaccount terbatas milik owner
(scope: realm vault + receipt, spend limit 10 GNOT/24j, kedaluwarsa 7 hari).
Membuat session di chain butuh owner yang terdanai — saat ini **tertahan**
(saldo owner 0, faucet belum diklaim). Yang sudah siap: kode + perintahnya.

```bash
npm run session:create          # cetak perintah gnokey untuk otorisasi steward-agent
npm run session:create -- --keypair   # atau: generate keypair session baru (privkey ke session-key.json mode 600)
npm run session:status          # daftar session on-chain milik owner (read-only)
npm run session:revoke          # cetak perintah revoke
```

Detail lengkap: `SESSIONKEYS.md`.

## Mode live (diimplementasikan 28 Nov 2026 — siklus live pertama)

```bash
cd bot
node src/index.ts cycle --live   # baca -> putuskan -> eksekusi on-chain -> receipt
```

Satu siklus live untuk rebalance `gnot_to_gns`: (A) `vault.Execute`
via gnokey sebagai `steward-agent` (pergerakan treasury yang dijaga
policy + receipt tercatat on-chain oleh vault), lalu (B) kaki swap
sebagai `steward-agent`: `wugnot.Deposit` (wrap ugnot → WUGNOT —
router menolak ugnot native), `wugnot.Approve` ke alamat router,
`router.ExactInSwapRoute` (route `POOL_PATH`, `amountOutMin` = 98% dari
quote DrySwap, deadline +300s). HOLD / PROPOSE / arah `gns_to_gnot`
tidak mengeksekusi apa-apa (receipt lokal tetap ditandai dry-run).

Catatan arsitektur (temuan 28 Nov 2026): eksekusi live menandatangani
sebagai `steward-agent` lewat gnokey karena vault yang ter-deploy
meng-hardcode `agentAddr = steward-agent` — hanya panggilan dari key itu
yang lolos `requireAgent`. Keypair session yang di-generate
(`bot/session-key.json`, `g1rl5k...`) TIDAK bisa memanggil
`vault.Execute`, dan `steward-agent` sendiri TIDAK bisa dijadikan
subaccount session (chain menolak: "session key address collides with
existing account"). Session `g1rl5k...` tetap terotorisasi on-chain
(spend limit 10 GNOT/24j, allow-paths ketiga realm) untuk pemakaian
mendatang. Agen butuh float gas sendiri (didanai owner, 5 GNOT) untuk
tiga transaksi kaki swap.

## Dashboard

Buka `dashboard/index.html` di browser (atau sajikan folder `dashboard/`
dengan server statis apa pun). Data berasal dari `dashboard/data.json`
yang ditulis ulang tiap siklus bot.

## File

- `src/config.ts` — alamat realm, pool, limit (semua terverifikasi live 28 Nov 2026)
- `src/chain.ts` — qeval read-only via gno-js-client + saldo bank
- `src/decision.ts` — aturan deterministik + konteks LLM
- `src/llm.ts` — Groq (primer) / Gemini (fallback) via helper konektor
- `src/policy.ts` — guardrail keras (LLM tidak bisa meng-override)
- `src/receipt.ts` — log receipt JSONL + data dashboard
- `src/session.ts` — session keys (generate + perintah gnokey)
- `src/index.ts` — runner siklus + gating live
- `receipts.jsonl` — log receipt lokal (dibuat saat siklus pertama jalan)
- `session-key.json` — **privkey session, mode 600, JANGAN commit** (dibuat oleh `session:create --keypair`)
