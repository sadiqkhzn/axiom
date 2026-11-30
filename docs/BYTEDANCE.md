# ByteDance — verified-intelligence-gated ad creative (#04 / #05 / #06)

ByteDance's commercial use cases are about autonomous ad creative on ModelArk (Doubao LLM, Seedream image,
Seedance video). Axiom's angle is to make that creative **provably compliant**: every campaign is grounded in,
and gated by, real paid Telegraph calls on the advertiser and landing URL.

- **#04 Autonomous Advertising Campaigns** — clear the advertiser (sanctions + legal identity) and the landing URL
  on Telegraph, then generate a creative package: ad copy (with `#ad` + AI-generated disclosure), a Seedream image
  prompt, and a Seedance video storyboard. **Clearance is a hard gate** — Axiom will not generate a campaign for a
  sanctioned advertiser or an unsafe landing.
- **#05 Creative QA** — grade any creative (ours or a third party's) for brand safety: advertiser OFAC-clear, legal
  identity verified, landing URL safe, disclosure present → `APPROVED_FOR_AD_RELEASE` / `REJECTED_BRAND_SAFETY_HOLD`.
- **#06 Continuous Creative Intelligence** — re-check a live campaign and flag drift (URL safety, advertiser
  standing, creative age), regenerating it when it goes stale.

The creative model is **ByteDance ModelArk (Doubao)** when `ARK_API_KEY` is set; otherwise the package is
synthesised deterministically from the verified Telegraph intelligence, so the whole pipeline runs with no
ByteDance key. The key simply upgrades the copy step to a live call — the shape, the gate and the receipts are the
same either way.

- **Env:** `ARK_API_KEY` | `BYTEDANCE_ARK_API_KEY` (optional), `ARK_BASE_URL` (default BytePlus international
  ModelArk), `BYTEDANCE_MODEL` (default `deepseek-v4-flash-260425`). The model must be **activated** on the ARK
  account — an unactivated model returns `ModelNotOpen` and the pipeline falls back deterministically. The same
  account also exposes Seedream (image) and Seedance (video) models for real creative generation once activated.

## Run it

```bash
node src/bytedance.ts "Siemens AG" --url siemens.com        # #04 → GO, creative generated + QA approved
node src/bytedance.ts "Rosoboronexport" --url rostec.ru     # #04 → STOP, brand-safety HOLD, no creative
node src/bytedance.ts --qa "Siemens AG" --url siemens.com   # #05 creative QA grade
```

Verified with real paid calls (deterministic-fallback mode, no ByteDance key):

```
Siemens AG      -> GO   -> creative generated, QA APPROVED_FOR_AD_RELEASE   (3 verified receipts)
Rosoboronexport -> STOP -> no creative, QA REJECTED_BRAND_SAFETY_HOLD        (SANCTIONED_ADVERTISER)
```

Each verdict carries the sanctions, identity and website receipt hashes, independently checkable at
`GET /engine/v1/signal/<hash>`. The gate is what makes this more than a creative generator: the advertising never
runs ahead of the compliance.
