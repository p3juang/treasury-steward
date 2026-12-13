# Treasury Steward — an AI treasury agent that cannot overspend

DAOs and small teams want an agent that keeps a treasury balanced, but
nobody should hand an AI a private key with unlimited spending power.
Treasury Steward solves this on Gno.land: the agent proposes, but three
on-chain realms decide what is allowed.

Built for the Gnome Tavern Hackathon (Gno.land, DoraHacks).

## Live on Onyx testnet

Same owner/agent addresses and realm paths are prepared for mainnet
deployment; no code change is needed to publish the identical realms.

- **Vault** — https://onyx.testnets.gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/vault
- **Policy** — https://onyx.testnets.gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/policy
- **Receipts** — https://onyx.testnets.gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/receipt
- **Demo video** — `demo/treasury-steward-demo.mp4` (2:07, 1080p, English
  narration, every figure checked against the chain)

## How it works

| Component | Role |
|---|---|
| `realms/vault/` | Holds the funds (GNOT + GRC20). No free withdrawal path for the agent; the owner keeps a separate withdrawal right. |
| `realms/policy/` | Enforces the rules on-chain: hard spend cap (10 GNOT / 24h), destination allowlist, timelock with owner veto for large moves, kill-switch (pause). |
| `realms/receipt/` | Writes every executed action on-chain together with the agent's written reasoning — a public audit trail, rendered as a dashboard page. |
| `bot/` | Off-chain TypeScript agent. Reads live pool/vault/policy state, decides with deterministic rules plus an LLM review (Groq/Gemini), validates against hard guardrails, and only then signs — through a session key with its own spend limit and expiry. |
| `dashboard/` | Static dashboard rendered from the bot's recorded cycles. |
| `DEPLOY.md` | Realm addresses, deploy transaction hashes, and live-verification evidence. |

Most agent demos ask you to trust the agent. Treasury Steward assumes the
agent will eventually make a bad call — and makes the bad call impossible
to execute beyond limits the owner set on-chain.

## Proven live, not a mockup

- **28 Nov 2026** — all three realms deployed and verified live on Onyx
  (`policy` → `receipt` → `vault`; tx hashes and heights in `DEPLOY.md`).
- **28 Nov 2026, first live action** — vault funded with 100 GNOT, session
  key authorized on-chain (10 GNOT/24h limit, 7-day expiry), agent
  executed a real rebalance: **swap 2 GNOT → 8.5975 GNS** (0.32%
  slippage). Receipt #1 records the action and its reasoning on-chain;
  policy spend moved to 2/10 GNOT. Tx heights: fund 1479418, session
  1479434, vault.Execute 1479551, swap 1479584.
- **Tests** — 26 realm tests (policy 12, receipt 5, vault 9), including
  rejection tests: over-cap, non-allowlisted destination, non-agent
  caller, non-owner admin, timelock not yet elapsed, double-execute,
  paused policy, duplicate destination. Re-run 13 Dec 2026: all three
  realms `ok`.
- **Known limitation, documented honestly** — the session keypair cannot
  call `vault.Execute` (the vault hardcodes the agent address and the
  chain rejects the agent as its own session subaccount), so live
  execution signs directly as `steward-agent`, still bounded by the
  policy realm. See `bot/SESSIONKEYS.md`.

## Run the bot

```bash
cd bot && npm install && npm run cycle        # dry-run (default, no tx)
npm run cycle -- --simulate-treasury 100      # demo the rebalance path (dry-run)
npm run cycle -- --live                       # LIVE: one real cycle on Onyx (sends tx)
npm run session:create                        # authorize a session key on-chain
npm run session:status                        # check the session on-chain
```

Dashboard: open `dashboard/index.html` (data from `dashboard/data.json`,
rewritten every bot cycle).

## Roadmap

- **Mainnet** — publish the identical three realms with the same key that
  deployed on testnet; add the mainnet link and realm path to the
  hackathon submission before the deadline.
- **Month 3** — mainnet vault with real users, monthly releases, richer
  policy templates (recurring payments, multi-asset bands).
- **Month 6** — public dashboard, third-party integrations, community
  treasury pilots.

## License

MIT — see `LICENSE`.
