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

Phase 1-2 (toolchain + realms + Onyx deploy) in progress.
Stop-loss: 8 Dec 2026 — if realms are not live on Onyx with one
end-to-end agent action by then, submission is cancelled.
Deadline: 18 Dec 2026 08:00 WIB.
