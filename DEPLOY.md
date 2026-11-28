# Treasury Steward — Deploy status (Onyx testnet)

**Status (28 Nov 2026 ~23:20 WIB): ALL 3 REALMS DEPLOYED + VERIFIED LIVE.**
Owner funded 300 GNOT via faucet (claimed by user, verified on-chain
`300000000ugnot` before deploy). Deploy ran policy → receipt → vault
via gnokey → onyx-proxy → Onyx RPC. NOTE: gas-wanted 10M in DEPLOY.md
was too low — policy needs 26.1M gas; deploys used
`--gas-wanted 30000000` (policy, receipt) / `40000000` (vault) @ 1 ugnot.
Gas used: policy 26,107,553 / receipt 12,912,167 / vault 19,881,817
(total 58,901,537 ugnot). Owner balance after deploy: **195,187,400
ugnot (195.19 GNOT)** — account sequence 3 (only the 3 deploy txs);
the extra 45,911,063 ugnot deducted beyond gas used is most likely the
addpkg storage deposit for the 3 packages (not separately verified).
All 3 realms verified live via `vm/qeval` (see below); vault qeval
briefly returned `InvalidPkgPathError` right after its block (node
sync lag) and then resolved — Owner()/Agent()/Balance()/Render all
return correct values.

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

## Deployed (28 Nov 2026 ~23:15–23:20 WIB, chain onyx-1)

| Realm | Tx hash (base64, as printed by gnokey) | Height | Gas used |
|---|---|---|---|
| policy | `HGSuCHHph4Sa3RHOYgwQoAe0HkX0yjidS+jYW2SJn08=` (hex `1c64ae0871e987849add11ce620c10a007b41e45f4ca389d4be8d85b64899f4f`) | 1479161 | 26,107,553 |
| receipt | `TCilRxLD7UhXAcnUslmMNE+UdEsMWAGMFwogQaqQi0Y=` (hex `4c28a54712c3ed485701c9d4b2598c344f94744b0c58018c170a2041aa908b46`) | 1479164 | 12,912,167 |
| vault | `DmmjP2TA5dVcfTaeYJ51poYoWoW7UsP2mMjWwsJdfu0=` (hex `0e69a33f64c0e5d55c7d369e609e75a686285a85bb52c3f698c8d6c2c25d7eed`) | 1479166 | 19,881,817 |

Verify a tx: `curl -s "http://127.0.0.1:26657/tx?hash=0x<hex>"` (proxy
must be running) — all three return `success:true`.

Live verification via `vm/qeval` (all via proxy 127.0.0.1:26657):
- policy: `Owner()` → owner address; `SpendCap()` → `10000000 int64`;
  `IsPaused()` → `false`; `ProposalCount()` → `0`; `Render("")` →
  "Status: active, cap 10000000 ugnot / 86400s, spent 0, threshold
  5000000 ugnot delay 3600s, allowlist 0, proposals 0".
- receipt: `Count()` → `0`; `Render("")` → "Total entries: 0 / No
  treasury movements recorded yet."
- vault: `Owner()` → owner address; `Agent()` → agent address
  `g1shremhu3jvezn7qcwyuymehzfytl070tdwn5gx`; `Balance()` → `0 int64`;
  `Render("")` → owner/agent/policy/receipt paths, balance 0 ugnot.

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
