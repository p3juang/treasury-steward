# Session keys — cara pakai (Treasury Steward)

Session key Gno (#5307, live di Onyx) adalah akun terbatas yang dibuat
owner untuk bot: bot menandatangani transaksi sebagai subaccount, chain
menegakkan batasnya (expiry, spend limit, allow-path). Owner bisa revoke
kapan saja.

## Status saat ini (28 Nov 2026)

**Belum ada session di chain.** Membuat session butuh transaksi dari owner
yang terdanai — saldo owner masih 0 GNOT (faucet belum diklaim). Semua di
bawah ini adalah persiapan; tidak ada yang dieksekusi sampai ada dana.

## Opsi A — pakai key `steward-agent` yang sudah ada (disarankan)

Key `steward-agent` (`g1shremhu3jvezn7qcwyuymehzfytl070tdwn5gx`) sudah ada di
keybase gnokey. Owner mengotorisasinya sebagai session subaccount:

```bash
cd bot
npm run session:create
# salin perintah gnokey yang dicetak, jalankan setelah owner terdanai
```

Perintah yang dicetak (parameter sudah diisi):

- `--pubkey gpub1pgfj7...` (pubkey steward-agent, cek ulang via `gnokey list`)
- `--allow-paths vm/exec:gno.land/r/<owner>/vault` — hanya vault
- `--allow-paths vm/exec:gno.land/r/<owner>/receipt` — hanya receipt
- `--allow-paths vm/exec:gno.land/r/<owner>/policy` — baca status policy
- `--spend-limit 10000000ugnot` (10 GNOT) `--spend-period 86400` (24j)
- `--expires-at 7d`

Bot lalu mengeksekusi lewat `gnokey maketx call --master steward-owner`
dengan key `steward-agent` (butuh password keybase saat jalan — dipegang
operator, bukan bot).

## Opsi B — keypair session baru (jalur otonom)

Bot generate keypair sendiri; privkey disimpan lokal mode 600, bot
menandatangani sendiri via SDK:

```bash
cd bot
npm run session:create -- --keypair
# cetak perintah gnokey yang sama dengan pubkey baru, jalankan setelah owner terdanai
```

File yang dibuat:

- `bot/session-key.json` — **privkey, mode 600, gitignored, JANGAN commit/bagikan**
- `bot/session.json` — info publik (address, pubkey, limit)

## Cek & cabut

```bash
npm run session:status   # daftar session on-chain milik owner (read-only)
npm run session:revoke   # cetak perintah revoke / revokeall
```

Atau langsung:

```bash
gnokey maketx session revoke --pubkey <pubkey-session> steward-owner
gnokey maketx session revokeall steward-owner
```

## Batas yang ditegakkan chain

| Batas | Nilai | Keterangan |
| --- | --- | --- |
| Allow-paths | vault, receipt, policy | Bot tidak bisa memanggil realm lain |
| Spend limit | 10 GNOT / 24j | Sama dengan cap policy realm |
| Expiry | 7 hari | Perpanjang dengan session baru |
| Ukuran aksi bot | 0,1–2 GNOT | Guardrail bot (lebih ketat dari chain) |

Catatan: spend limit session TIDAK menggantikan policy realm — vault tetap
menolak aksi di atas cap / di luar allowlist / saat paused. Dua lapis
perlindungan: session key (chain) + policy realm (kontrak).
