# NVIDIA-powered specialist

NVIDIA use cases #16 / #17 / #18. A small, fast NVIDIA model (NIM / Nemotron) runs as a specialist on one
commercial Telegraph task — **routing**: classify any plain-language task to a Telegraph intent and extract its
subject. It is accurate, fast and cheap where a general heuristic is not, which is exactly the use case's premise.

- **Model:** `nvidia/nemotron-3.5-bolt-e4b` (via NVIDIA NIM, `integrate.api.nvidia.com`), ~0.5 s/call.
- **Env:** `NVIDIA_NIM_KEY` (required), `NVIDIA_NIM_BASE`, `NVIDIA_NIM_MODEL` (optional).

## Live endpoint & CLI

```bash
curl -s -X POST https://axiom-telegraph.vercel.app/api/nvidia -d '{"task":"convert 14,400 USD to CNY"}'
# -> {"intent":"CURRENCY_EXCHANGE_CONVERT","subject":"14,400 USD to CNY","latencyMs":559,"model":"nvidia/nemotron-3.5-bolt-e4b"}

node src/nvidia.ts "is the TLS certificate on siemens.com valid"
node src/nvidia.ts --benchmark
```

## Benchmark — specialised NVIDIA model vs the general baseline (#18)

The baseline is the regex router in `src/direct.ts`, which only knows our own three specialists. On eight tasks
spanning the network's intents:

```
Accuracy — regex baseline 3/8, NVIDIA nemotron-3.5-bolt-e4b 7/8 · avg 520ms/call
  convert 14,400 USD to CNY           regex NONE ✗   ·   NVIDIA CURRENCY_EXCHANGE_CONVERT ✓
  is the TLS certificate on siemens…  regex URL_SAFE ✗ ·  NVIDIA SSL_VERIFICATION_CERT ✓
  what is the US stock price of NVDA  regex NONE ✗   ·   NVIDIA STOCK_PRICE_US_EQUITY ✓
  transaction risk of swapping USDC…  regex NONE ✗   ·   NVIDIA TRANSACTION_RISK_GENERAL ✓
  did it actually rain in Berlin …    regex NONE ✗   ·   NVIDIA WEATHER_FORECAST_VERIFY_GENERAL ✓
```

The small NVIDIA model more than doubles the baseline's accuracy on the routing task while staying sub-second —
accurate, fast and economical, the three axes the use case asks a specialist to compete on. Deployed to the
devnode it is a miner competing on the routing intent; agents discover and consume it live at `/api/nvidia` (#17),
and the benchmark is contributed evaluation material (#16/#18).
