// Offline unit tests for Axiom's deterministic logic — no network, no spend. Run: node --test
//
// These cover the parts that must be correct regardless of any live call: multilingual romanization, OFAC
// digital-currency address screening, and the rail ranking that drives settlement recommendations.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { detectScript, romanize, translateEntity, bestScreeningName } from '../src/multilingual.ts';
import { screenAddress, looksLikeAddress, OFAC_ADDRESS_COUNTS } from '../src/ofac_addresses.ts';
import { checkAnswer } from '../src/answer_check.ts';

const mkResult = (answer: unknown, receiptHash: string | null, signalHash: string | null, error?: string): any =>
  ({ task: '', intent: null, specialist: null, minerId: 'x', answer, costUsd: 0.01, receiptHash, signalHash, verified: null, ms: 1, error });

test('detectScript identifies scripts', () => {
  assert.equal(detectScript('Siemens AG'), 'latin');
  assert.equal(detectScript('Рособоронэкспорт'), 'cyrillic');
  assert.equal(detectScript('روسوبورون'), 'arabic');
  assert.equal(detectScript('杭州海康威视'), 'cjk');
});

test('romanize transliterates Cyrillic toward the listed spelling', () => {
  assert.equal(romanize('Рособоронэкспорт'), 'rosoboroneksport'); // ks→x variant handled in screenMultilingual
  assert.equal(romanize('Гарантекс'), 'garanteks');
});

test('romanize returns null for Latin (nothing to do) and CJK (no faithful name transliteration)', () => {
  assert.equal(romanize('Siemens AG'), null);
  assert.equal(romanize('杭州海康威视'), null);
});

test('detectScript identifies Greek, Hebrew, Arabic', () => {
  assert.equal(detectScript('Ελληνικά'), 'greek');
  assert.equal(detectScript('מזרחי'), 'hebrew');
  assert.equal(detectScript('روسوبورون'), 'arabic');
});

test('translateEntity resolves CJK + Cyrillic names to listed English form', () => {
  assert.equal(translateEntity('杭州海康威视数字技术'), 'Hangzhou Hikvision Digital Technology');
  assert.equal(translateEntity('华为技术'), 'Huawei Technologies');
  assert.equal(translateEntity('Лукойл'), 'Lukoil');
  assert.equal(translateEntity('Siemens AG'), null); // not a mapped high-risk entity
});

test('bestScreeningName returns the listed-form Latin candidate', () => {
  assert.equal(bestScreeningName('杭州海康威视'), 'Hangzhou Hikvision'); // via entity map (exact)
  assert.equal(bestScreeningName('Гарантекс'), 'Garantex'); // entity map pins listed spelling
  assert.equal(bestScreeningName('Рособоронэкспорт'), 'Rosoboronexport'); // map pins exact
  assert.equal(bestScreeningName('Siemens AG'), 'Siemens AG'); // Latin unchanged
});

test('screenAddress flags a currently OFAC-SDN-listed EVM address', () => {
  const r = screenAddress('0x098B716B8Aaf21512996dC57EB0615e2383E2f96');
  assert.equal(r.chain, 'evm');
  assert.equal(r.sanctioned, true);
});

test('screenAddress clears a clean EVM address (and the delisted Tornado router)', () => {
  assert.equal(screenAddress('0x28C6c06298d514Db089934071355E5743bf21d60').sanctioned, false);
  // 0x8589...FDA16 was delisted in 2025 — our list must reflect that.
  assert.equal(screenAddress('0x8589427373D6D84E98730D7795D8f6f8731FDA16').sanctioned, false);
});

test('screenAddress is shape-aware across chains', () => {
  assert.equal(screenAddress('0x28C6c06298d514Db089934071355E5743bf21d60').chain, 'evm');
  assert.equal(screenAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa').chain, 'bitcoin');
  assert.equal(screenAddress('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v').chain, 'solana');
  assert.equal(screenAddress('not-an-address').chain, 'unknown');
});

test('looksLikeAddress distinguishes addresses from names', () => {
  assert.equal(looksLikeAddress('0x098B716B8Aaf21512996dC57EB0615e2383E2f96'), true);
  assert.equal(looksLikeAddress('Siemens AG'), false);
});

test('answer guard rejects junk and unreceipted answers, passes good ones', () => {
  const T = 'What is the gas price on Base?';
  assert.equal(checkAnswer(mkResult('<!doctype html><html><body>PublicNode</body></html>', '0xr', '0xs'), T).verdict, 'REJECT'); // HTML junk
  assert.equal(checkAnswer(mkResult('', '0xr', '0xs'), T).verdict, 'REJECT'); // empty
  assert.equal(checkAnswer(mkResult('I found nothing.', '0xr', '0xs'), T).verdict, 'REJECT'); // non-answer
  assert.equal(checkAnswer(mkResult('The gas price is 0.006 gwei on Base', null, null), T).verdict, 'FLAG'); // unreceipted
  assert.equal(checkAnswer(mkResult('The gas price is 0.006 gwei on Base', '0xr', '0xs'), T).verdict, 'PASS'); // good
});

test('ERC-8004 receipt binding is signed and recovers to the agent identity', async () => {
  const { agentAddress, bindReceipt } = await import('../src/erc8004.ts');
  const { verifyMessage } = await import('viem');
  const addr = agentAddress();
  assert.match(addr, /^0x[0-9a-fA-F]{40}$/);
  const b = await bindReceipt({ task: 'test', signalHash: '0xabc', receiptHash: '0xdef' });
  const msg = JSON.stringify({ agent: b.agent, agentId: b.agentId, task: b.task, signalHash: b.signalHash, receiptHash: b.receiptHash, issuedAt: b.issuedAt });
  assert.equal(await verifyMessage({ address: addr, message: msg, signature: b.signature }), true);
});

test('OFAC address list is loaded with entries on every chain', () => {
  assert.ok(OFAC_ADDRESS_COUNTS.evm > 0);
  assert.ok(OFAC_ADDRESS_COUNTS.bitcoin > 0);
  assert.ok(OFAC_ADDRESS_COUNTS.solana > 0);
});
