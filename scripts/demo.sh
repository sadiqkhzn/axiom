#!/usr/bin/env bash
# Axiom — one-command reproducible demo. No wallet, no key.
#   git clone https://github.com/sadiqkhzn/axiom && cd axiom && bash scripts/demo.sh
#
# Hits the live, public endpoints with fresh inputs and prints each decision plus a receipt/signal hash you can
# re-check on a public Telegraph node. Testnet only.
set -u
B="${AXIOM_BASE:-https://axiom-telegraph.vercel.app}"
NODE="https://devnode.telegraphprotocol.com/engine/v1/signal"
bold(){ printf "\033[1m%s\033[0m\n" "$1"; }
dim(){ printf "\033[2m%s\033[0m\n" "$1"; }

# Read a field from JSON on stdin using a JS expression over `d`. Needs node (this is a Node project); else prints raw.
jget(){ # $1=json  $2=js-expr
  if command -v node >/dev/null 2>&1; then
    printf '%s' "$1" | node -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>{try{const d=JSON.parse(s);const v=eval(process.argv[1]);console.log(v==null?'':v)}catch(e){console.log('(parse error)')}})" "$2"
  else
    printf '%s' "$1" | head -c 80
  fi
}
post(){ curl -s -m 90 -X POST "$B$1" -H "Content-Type: application/json" -d "$2"; }

bold "Axiom — verified answers & decisions, with receipts   ($B)"; echo

bold "1 · Ask anything -> cited answer + a quality-guarded receipt"
R=$(post /api/ask '{"task":"Is binance.com safe right now?"}')
echo "   Q: Is binance.com safe right now?"
echo "   A: $(jget "$R" "(d.answer||'').slice(0,88)")"
echo "   guard: $(jget "$R" "d.check&&d.check.verdict")   signal: $(jget "$R" "(d.signalHash||'').slice(0,24)")…"
echo

bold "2 · Clear a counterparty before a payment (GO / STOP)"
for name in "Siemens AG" "Rosoboronexport"; do
  R=$(post /api/agent "{\"counterparty\":\"$name\"}")
  echo "   $name -> $(jget "$R" "d.decision")"
done
echo

bold "3 · Catch a sanctioned name typed in its own script (multilingual)"
R=$(post /api/multilingual '{"name":"Рособоронэкспорт"}')
echo "   Рособоронэкспорт (Cyrillic) -> $(jget "$R" "d.decision")   romanized: $(jget "$R" "d.romanized")"
echo

bold "4 · A mission decision: cross-chain settlement"
R=$(post /api/crosschain '{"payee":"Siemens AG","amountUsd":250000}')
echo "   Settle \$250k to Siemens AG -> $(jget "$R" "d.action")   rail: $(jget "$R" "d.recommended&&d.recommended.label")"
echo

bold "5 · Blockchain infrastructure assurance (no wallet)"
R=$(curl -s -m 60 "$B/api/rpc")
echo "   Ethereum Sepolia RPCs -> $(jget "$R" "d.chains&&(d.chains[0].healthy+'/'+d.chains[0].total+' healthy')")"
echo

bold "6 · Enterprise service assurance — measured, not guessed (Statseeker #39-44)"
R=$(post /api/rpc '{"service":"www.cvs.com","samples":3}')
echo "   www.cvs.com -> $(jget "$R" "d.services&&d.services[0].verdict")   $(jget "$R" "d.services&&d.services[0].useCases&&d.services[0].useCases['#43 Capacity planning']")"
echo

bold "7 · Staking & validator assurance — real Solana data (P2P.org #45-48)"
R=$(post /api/rpc '{"staking":true,"top":5}')
echo "   $(jget "$R" "d.network&&(d.network.validators+' active + '+d.network.delinquents+' delinquent, RPC '+d.network.rpcConsensus)")"
echo "   allocation -> $(jget "$R" "d.allocation&&d.allocation.verdict")   top pick $(jget "$R" "d.allocation&&d.allocation.top&&(d.allocation.top[0].votePubkey.slice(0,8)+'… ('+d.allocation.top[0].reliability+')')")"
echo

dim "Re-check any answer on the public node (no wallet):  GET $NODE/<signalHash>"
dim "One-liner for your own agent:  npx axiom-telegraph ask \"Is binance.com safe right now?\""
dim "Testnet only · spend caps \$0.05/call, \$2/day · repo: github.com/sadiqkhzn/axiom"
