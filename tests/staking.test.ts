// Offline unit tests for P2P.org Staking & Validator Assurance (#45-48). No network. Run: node --test
//
// classifyValidator is pure over a normalized validator snapshot + network context, so the delegation verdicts
// are tested deterministically here. Live getVoteAccounts reads are exercised by the CLI against mainnet.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyValidator, DEFAULT_SLO, type Validator, type NetworkCtx } from '../src/staking.ts';

const CTX: NetworkCtx = { tipSlot: 1_000_000, totalStakeSol: 1000, validators: 600, delinquents: 20 };

const mk = (over: Partial<Validator> = {}): Validator => ({
  votePubkey: 'Vote1111', nodePubkey: 'Node1111', commission: 0,
  stakeSol: 10, earningCredits: true, lastVote: 1_000_000, slotsBehind: 0, delinquent: false, ...over,
});

test('healthy validator is RELIABLE / ON_TRACK with a top score', () => {
  const a = classifyValidator(mk(), CTX, DEFAULT_SLO);
  assert.equal(a.reliability, 'RELIABLE');
  assert.equal(a.rewardStatus, 'ON_TRACK');
  assert.equal(a.score, 1); // commission 0, 0 behind, 1% of stake
});

test('delinquent → AVOID / AT_RISK / score 0', () => {
  const a = classifyValidator(mk({ delinquent: true }), CTX, DEFAULT_SLO);
  assert.equal(a.reliability, 'AVOID');
  assert.equal(a.rewardStatus, 'AT_RISK');
  assert.equal(a.score, 0);
});

test('100% commission → AVOID', () => {
  assert.equal(classifyValidator(mk({ commission: 100 }), CTX, DEFAULT_SLO).reliability, 'AVOID');
});

test('far behind the tip → AVOID / AT_RISK', () => {
  const a = classifyValidator(mk({ slotsBehind: 200 }), CTX, DEFAULT_SLO); // > avoidSlotsBehind 150
  assert.equal(a.reliability, 'AVOID');
  assert.equal(a.rewardStatus, 'AT_RISK');
});

test('not earning credits → AVOID', () => {
  assert.equal(classifyValidator(mk({ earningCredits: false }), CTX, DEFAULT_SLO).reliability, 'AVOID');
});

test('commission above target → WATCH / ERODED', () => {
  const a = classifyValidator(mk({ commission: 12 }), CTX, DEFAULT_SLO);
  assert.equal(a.reliability, 'WATCH');
  assert.equal(a.rewardStatus, 'ERODED');
});

test('moderate vote lag → WATCH but still ON_TRACK rewards', () => {
  const a = classifyValidator(mk({ slotsBehind: 50 }), CTX, DEFAULT_SLO); // > watch 32, < avoid 150
  assert.equal(a.reliability, 'WATCH');
  assert.equal(a.rewardStatus, 'ON_TRACK');
});

test('stake concentration above threshold → WATCH', () => {
  const a = classifyValidator(mk({ stakeSol: 60 }), CTX, DEFAULT_SLO); // 6% > 5%
  assert.equal(a.reliability, 'WATCH');
  assert.ok(a.concentrationPct === 6);
});

test('score falls as commission rises', () => {
  const lo = classifyValidator(mk({ commission: 0 }), CTX, DEFAULT_SLO).score;
  const hi = classifyValidator(mk({ commission: 10 }), CTX, DEFAULT_SLO).score;
  assert.ok(lo > hi, `${lo} should exceed ${hi}`);
});

test('heavy concentration halves the score', () => {
  const a = classifyValidator(mk({ stakeSol: 120 }), CTX, DEFAULT_SLO); // 12% > 2x the 5% threshold
  assert.ok(a.score <= 0.5, `score ${a.score} should be penalized`);
});
