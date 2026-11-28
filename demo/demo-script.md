# Treasury Steward — Demo Video Script

**Project:** Treasury Steward — autonomous treasury agent on Gno.land (Onyx testnet, `onyx-1`)
**Event:** GNOME Tavern (DoraHacks) — targeting Bounty 1 (Best AI × Gno) + Bounty 7 (Best AI Agent Hack)
**Language:** English (narration via TTS, voice Helio `avocado_v2:MAI_03`)
**Target length:** 2–3 minutes. All numbers verified live against the Onyx public RPC
(`https://rpc.latest.testnets.gno.land`) on 28 Nov 2026, or taken from the on-chain
receipt (`bot/receipts.jsonl` #11, `dryRun: false`).

## Scene 1 — Title (~12 s)

> Treasury Steward. An autonomous treasury agent on Gno.land — live on the Onyx testnet.
> Built for GNOME Tavern.

On screen: title card. Realm paths:
`gno.land/r/g1k4p2jyd566xm45jsvdna0fpsp8xg80kup3rtvt/{policy, receipt, vault}`.

## Scene 2 — The problem (~30 s)

> Every DAO has the same problem: somebody has to manage the treasury. Rebalance when
> the allocation drifts. React when the market moves. Give a bot a private key, and it
> can do anything — including draining the treasury. A trading bot is fast, but it is
> not accountable. What a DAO actually needs is an agent that can act — but cannot
> break the rules.

On screen: problem card — "A bot with a private key can do anything." / "A DAO needs
an agent that can act — but cannot break the rules."

## Scene 3 — Architecture (~35 s)

> Treasury Steward splits the job into three on-chain realms. The vault holds the
> funds — only the agent can execute, and only through the policy. The policy is the
> law: a ten GNOT spend cap per day, a one-hour timelock on any move over five GNOT,
> an allowlist of destinations, and an owner kill-switch. And the receipt realm
> records every decision on-chain, with its reason. The rules live on-chain, not in
> the bot — so even a compromised bot, or a hallucinating language model, cannot
> overspend. The model proposes. The policy disposes.

On screen: architecture card — VAULT / POLICY / RECEIPT boxes + guardrail list
(spend cap 10 GNOT/24h · timelock 1h over 5 GNOT · allowlist · kill-switch ·
max 2 GNOT per action · session key 7-day expiry).
LLM: Groq `openai/gpt-oss-120b` (Gemini fallback). Tests: `gno test` 26/26 PASS.

## Scene 4 — Live demo (~55 s)

> This is not a simulation. On November 28th, the vault was funded with one hundred
> GNOT on the Onyx testnet, and a session key was authorised for the agent. The agent
> read the pool, saw a fifty percent drift from its fifty-fifty target, and proposed
> a rebalance. The policy approved — two GNOT, inside the daily cap — and the agent
> executed on-chain: vault dot execute, wrap, approve, swap. Two GNOT became eight
> point five nine seven five G N S, at zero point three two percent slippage. The
> receipt is on-chain — entry number one — and the policy shows two of ten GNOT
> spent. Vault balance: ninety-eight GNOT.

On screen: real dashboard screenshot (vault 98.00 GNOT, price 4.3172 GNS/GNOT,
cap left 8.00 GNOT, receipt #11), then evidence card with the real transaction
hashes (base64, as printed by gnokey) and block heights:

| Step | Tx hash (base64) | Height |
|---|---|---|
| Fund vault (100 GNOT) | — (recorded in live run) | 1479418 |
| Authorise session key | — (recorded in live run) | 1479434 |
| vault.Execute | `HKA5v+zQxUBHPzrX0E+8Dx5nblxT9TTUzc90sHaHbBI=` | 1479551 |
| router swap (2 GNOT → 8.5975 GNS) | `Vv0odGv2p+ALNHk9KlDUecsgMlwCtZqjodUqQJ+He2E=` | 1479584 |

Also on screen: wrap `vgzFSF/ysPO0Y/mX1S4BTVPasMDH2xj4ZkNJxzzXMi0=` and approve
`ltG4aYJY9B7pViqjQIciA2h0aEqxVBHzMIkXCB9a1kM=` (same 4-tx chain, receipt #11).
Net received 8.597504 GNS (8.610419 gross, 0.012915 protocol fee). Pool at the
time: 1,167.0 GNOT + 5,483.6 GNS, spot 4.3172 GNS/GNOT, router fee 15 bps.

## Scene 5 — Closing (~20 s)

> Treasury Steward is live end-to-end on Onyx: three realms, one autonomous agent,
> and every move provable on-chain. Open source, built for GNOME Tavern — Bounty
> One, Best A I times Gno, and Bounty Seven, Best A I Agent Hack.

On screen: closing card — "Proven end-to-end on Onyx testnet" · 3 realms live ·
1 live rebalance · every decision receipted on-chain · repo:
`github.com` (public repo pending — see README) · Bounty 1 + Bounty 7.

## Facts deliberately NOT claimed

- No prize amounts (banner "$40,000" is the GNOT pool at ~$0.045/GNOT ≈ $1,800 real
  value; not stated in the video).
- No mainnet claims — everything is Onyx testnet.
- No performance/return claims — one rebalance, 2 GNOT, slippage 0.32%.
