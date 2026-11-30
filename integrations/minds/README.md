# Axiom Skill for Animoca Minds (#57)

A reusable [Minds](https://hellominds.com) Skill — **Asset & Counterparty Risk** — that gives Minds agents
verified digital-asset, trading-risk and entity intelligence, bought through Telegraph with a re-checkable receipt
on every answer. The same capability earns inside Minds (as a Skill) **and** through external intelligence sales:
its underlying services are registered Telegraph Providers, so independent apps outside Minds buy the same
intelligence directly.

## The three Skill tools (see [`skill.json`](./skill.json))

| Tool | Intelligence area | Backed by |
|------|-------------------|-----------|
| `screen_token_or_site` | Digital-asset / trading risk — scam, phishing, typosquat on a token site | miner 731006 (url-scan) |
| `screen_counterparty` | Counterparty / trading-partner sanctions (OFAC/EU/UN/UK) | miner 731002 (sanctions) |
| `resolve_entity` | Player-market / entity identity + LEI (GLEIF, non-Latin names) | miner 731005 (b2b-enrich) |

## Dual commercial value (the #57 ask)

- **Inside Minds:** import this Skill; agents call the tools during game-economy, portfolio or trading-risk work.
- **Outside Minds:** the callable services are registered Telegraph Providers (miners `731002` / `731005` /
  `731006`), so any independent application, tool or agent buys the same intelligence through Telegraph — the
  capability generates revenue on both sides.

## Proof, not assertion

Every answer carries a receipt and signal hash re-checkable at
`GET https://devnode.telegraphprotocol.com/engine/v1/signal/<hash>` — no wallet, no trust in the Skill. Testnet only.
