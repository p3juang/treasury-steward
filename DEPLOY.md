# Treasury Steward — Deploy status (Onyx testnet)

**Status (28 Nov 2026 ~07:45 WIB): REALMS READY, DEPLOY BLOCKED ON FAUCET.**
`gno test` 26/26 green, `gno fmt` + `gno lint` clean. The deploy path
(gnokey → local proxy → Onyx RPC) is proven end-to-end: a dry-run
`maketx addpkg --simulate only` reached the chain and failed only with
`unknown address error` — the deployer account has never been funded.

## Keys (testnet only, no real money)

| Role | Address |
|---|---|
| owner / deployer (`steward-owner`) | `g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt` |
| agent / bot key (`steward-agent`) | `g1shremhu3jvezn7qcwyuymehzfytl070tdwn5gx` |

Key password: `gnokey-secrets/password.txt` (mode 600). Never paste it
in chat. `gnokey` commands below read it via
`(cat gnokey-secrets/password.txt; echo) | ... --insecure-password-stdin`
(the file has no trailing newline; the `echo` adds it).

## Realms to deploy (in order: policy → receipt → vault)

| Realm | Path |
|---|---|
| policy | `gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/policy` |
| receipt | `gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/receipt` |
| vault | `gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/vault` |

Policy and receipt have no cross-realm imports; vault imports both, so
deploy policy + receipt first (any order between them), vault last.

## Blocker: fund the owner address from the faucet

The Onyx faucet is a web UI with an **hCaptcha challenge — it needs a
browser session, it cannot be claimed from this shell**:

1. Open https://faucet.gno.land/ → select **Onyx Faucet** (chain `onyx-1`).
2. Address: `g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt`
3. Amount: **100 / 200 / 300 GNOT** (options confirmed in the faucet-hub
   JS; confirm the actual drip received at first claim).
4. Solve the hCaptcha, submit, and note the tx hash if shown.

Verify funding afterwards (expect `[]` → non-empty):

```sh
curl -s -X POST "https://rpc.latest.testnets.gno.land:443/" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":"1","method":"abci_query","params":{"path":"bank/balances/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt"}}'
```

## RPC access from this VM: onyx-proxy (required)

The Gno toolchain ignores the `HTTPS_PROXY` env var and dials direct,
but this VM's egress intercepts direct TLS (Go gets "first record does
not look like a TLS handshake"). `onyx-proxy.go` (in this repo) is a
local reverse proxy: plain HTTP on `127.0.0.1:26657` → HTTPS to the
Onyx RPC through the egress proxy. **All gnokey commands below must
use `--remote 127.0.0.1:26657` while the proxy runs.**

Start it (if not already running):

```sh
export PATH=$HOME/workspace/tools/go/bin:$PATH
export GOPATH=$HOME/workspace/tools/gopath GOCACHE=$HOME/workspace/tools/gocache GOTMPDIR=$HOME/workspace/tools/gotmp
cd ~/workspace/gnome-tavern/treasury-steward
go run onyx-proxy.go   # or: go build -o /tmp/onyx-proxy onyx-proxy.go && /tmp/onyx-proxy
```

Check it: `curl -s http://127.0.0.1:26657/status` should return Onyx
`node_info` (chain `onyx-1`, height ~1,463,246 at last check 28 Nov).

## Deploy commands (run AFTER funding)

From `~/workspace/gnome-tavern/treasury-steward`, with the proxy running:

```sh
export PATH=$HOME/workspace/tools/gno/bin:$PATH

(cat gnokey-secrets/password.txt; echo) | gnokey maketx addpkg \
  --pkgpath "gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/policy" \
  --pkgdir realms/policy \
  --gas-wanted 10000000 --gas-fee 10000000ugnot \
  --chainid onyx-1 --remote 127.0.0.1:26657 \
  --insecure-password-stdin steward-owner

(cat gnokey-secrets/password.txt; echo) | gnokey maketx addpkg \
  --pkgpath "gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/receipt" \
  --pkgdir realms/receipt \
  --gas-wanted 10000000 --gas-fee 10000000ugnot \
  --chainid onyx-1 --remote 127.0.0.1:26657 \
  --insecure-password-stdin steward-owner

(cat gnokey-secrets/password.txt; echo) | gnokey maketx addpkg \
  --pkgpath "gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/vault" \
  --pkgdir realms/vault \
  --gas-wanted 10000000 --gas-fee 10000000ugnot \
  --chainid onyx-1 --remote 127.0.0.1:26657 \
  --insecure-password-stdin steward-owner
```

Gas: 1 ugnot/unit assumed (testnet default). If the node rejects with
a minimum-gas-price error, raise `--gas-fee` accordingly; the faucet
drip (100+ GNOT = 100M+ ugnot) covers several deploys at this price.

## Verify live (after deploy)

```sh
# Realm renders via qeval (note: path `vm/qeval`, NO leading slash;
# data format `<pkgpath>.<expression>`, DOT separator; result in
# responseBase.data, base64).
curl -s -X POST "https://rpc.latest.testnets.gno.land:443/" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":"1","method":"abci_query","params":{"path":"vm/qeval","data":"gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/vault.Render(\"\")"}}'
```

Also open each realm in the Onyx explorer and record the tx hashes
below.

## Deployed (fill in after deploy)

| Realm | Tx hash | Explorer link |
|---|---|---|
| policy | _pending faucet_ | — |
| receipt | _pending faucet_ | — |
| vault | _pending faucet_ | — |

## Test evidence (local, 28 Nov 2026)

- `gno test .` per realm: **policy 12/12, receipt 5/5, vault 9/9 — all PASS**,
  including rejection tests (over-cap, non-allowlist, non-agent,
  non-owner, timelock, double-execute, paused, duplicate destination).
- `gno fmt ./...` clean; `gno lint .` clean per realm.
- Test-only tricks worth knowing (see `*_test.gno` comments):
  `testing.SetRealm` must be called by a function that receives `cur`
  (it mutates the shared cur struct; a cur-less helper's switch dies
  with its frame), and cross-realm panics are aborts catchable only
  via `revive()`, not `recover()`. Tests use local helpers only — no
  `gno.land/p/...` imports, so they run offline.
