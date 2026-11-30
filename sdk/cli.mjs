#!/usr/bin/env node
// axiom-telegraph CLI:  npx axiom-telegraph ask "Is Rosoboronexport sanctioned?"
//                       npx axiom-telegraph clear "Siemens AG" --website siemens.com --order 250000
import { Axiom } from './index.mjs';

function flag(args, name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

const [cmd, ...rest] = process.argv.slice(2);
const base = flag(rest, 'base');
const ax = new Axiom(base ? { baseUrl: base } : {});
const positional = rest.filter((a, i) => !a.startsWith('--') && rest[i - 1] !== '--website' && rest[i - 1] !== '--order' && rest[i - 1] !== '--base');
const subject = positional.join(' ').trim();

function out(v) { console.log(JSON.stringify(v, null, 2)); }
function fail(m) { console.error(m); process.exit(1); }

try {
  if (cmd === 'ask') {
    if (!subject) fail('usage: axiom-telegraph ask "<question>"');
    out(await ax.ask(subject));
  } else if (cmd === 'clear') {
    if (!subject) fail('usage: axiom-telegraph clear "<counterparty>" [--website <domain>] [--order <usd>]');
    const order = flag(rest, 'order');
    out(await ax.clear(subject, { website: flag(rest, 'website'), orderUsd: order ? Number(order) : undefined }));
  } else {
    fail('usage: axiom-telegraph <ask|clear> ...  [--base <url>]');
  }
} catch (e) {
  fail(`error: ${e.message}`);
}
