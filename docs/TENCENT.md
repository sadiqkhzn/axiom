# Enterprise decision assurance — Hunyuan-powered

> **Go live easily:** set `OPENROUTER_API_KEY` and the reasoner runs Tencent's Hunyuan models through OpenRouter (`tencent/hy4-flash`), no Tencent Cloud account needed. `HUNYUAN_API_KEY` uses Tencent Cloud directly. Without either, a deterministic fallback runs.


Tencent use case #01. The point: a model deciding **alone** will approve a counterparty it cannot actually
check; the **same model on independently verified Telegraph evidence** stops it. `src/assurance.ts` runs both and
shows the comparison, so you see the intelligence change the decision.

Reasoning runs on **Tencent Hunyuan** when `HUNYUAN_API_KEY` is set (OpenAI-compatible Chat Completions). Without a
key it falls back to a deterministic reasoner, so the flow runs now and is honest about which was used.

```bash
node src/assurance.ts                 # demo: a sanctioned party (decision flips) + a clean one
node src/assurance.ts "Siemens AG"
```

```
Enterprise decision assurance — Rosoboronexport
  model alone (no evidence): GO
  model + Telegraph evidence: STOP   ← decision flipped
  basis: Sanctions screen — Listed. Matches "JSC ROSOBORONEXPORT" on the EU and US OFAC lists. Block.

Enterprise decision assurance — Siemens AG
  model alone: GO · model + Telegraph evidence: GO
```

The blind approval flipped to a stop only because of the independently verified intelligence — each line backed by
a Telegraph receipt (see the clearance evidence pack).

## Go live on Hunyuan

Set in the environment (no code change):

```
HUNYUAN_API_KEY=...            # required — Tencent Cloud
HUNYUAN_BASE_URL=...           # optional — default https://api.hunyuan.cloud.tencent.com/v1
HUNYUAN_MODEL=...              # optional — default hunyuan-turbos-latest
```

The clearance agent (#01), continuous monitor (#02) and verifier (#03) all compose the same Telegraph evidence;
`src/assurance.ts` is where the Hunyuan reasoning plugs into the decision.
