import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  startAt, clock, todayPlayDate, validSlot, freeStarts, courtPrice, courtDiscount, repriced, deposit,
  discountFor, splitEven, shares, cancelGivesCredit, canDropFree, spotsOpen, canReschedule,
} from './rules.ts';

test('clock labels across midnight', () => {
  assert.equal(clock(0), '12:00 PM');
  assert.equal(clock(690), '11:30 PM');
  assert.equal(clock(720), '12:00 AM');
  assert.equal(clock(750), '12:30 AM');
});

test('startAt is Bangladesh time', () => {
  assert.equal(new Date(startAt('2026-12-18', 0)).toISOString(), '2026-12-18T06:00:00.000Z');
  assert.equal(new Date(startAt('2026-12-18', 720)).toISOString(), '2026-12-18T18:00:00.000Z'); // 12 AM Sat
});

test('play date rolls over at 1 AM, not midnight', () => {
  assert.equal(todayPlayDate(Date.parse('2026-12-18T18:30:00Z')), '2026-12-18'); // 12:30 AM BD
  assert.equal(todayPlayDate(Date.parse('2026-12-18T19:00:00Z')), '2026-12-19'); // 1:00 AM BD
});

test('slot validity: 1h minimum, 30 min steps, ends by 1 AM', () => {
  assert.ok(validSlot(720, 60)); // 12 AM–1 AM
  assert.ok(validSlot(690, 90)); // 11:30 PM–1 AM
  assert.ok(!validSlot(720, 90)); // past 1 AM
  assert.ok(!validSlot(0, 30)); // too short
  assert.ok(!validSlot(15, 60)); // off-step
  assert.ok(!validSlot(0, 75));
});

test('free starts skip clashes and the past', () => {
  const before = Date.parse('2026-12-17T00:00:00Z');
  const free = freeStarts('2026-12-18', 60, [{ start_min: 60, duration_min: 90 }], before);
  assert.ok(free.includes(0));
  assert.ok(!free.includes(30)); // 12:30–1:30 hits 1:00–2:30
  assert.ok(!free.includes(120));
  assert.ok(free.includes(150));
  assert.equal(free.at(-1), 720);
  const late = freeStarts('2026-12-18', 60, [], startAt('2026-12-18', 600));
  assert.equal(late[0], 630);
});

test('prices', () => {
  assert.equal(courtPrice(60, 3000), 3000);
  assert.equal(courtPrice(90, 3000), 4500);
  assert.equal(courtPrice(180, 3000), 9000);
  assert.equal(deposit(4500, true), 1125);
  assert.equal(discountFor(4500, { kind: 'percent', value: 10 }), 450);
  assert.equal(discountFor(4500, { kind: 'fixed', value: 9999 }), 4500);
});

test('split keeps every taka', () => {
  const s = splitEven(1000, [1, 2, 3]);
  assert.deepEqual([...s.values()], [334, 333, 333]);
});

test('shares: court split + racket modes', () => {
  const ids = [1, 2, 3, 4];
  // court 4500, one racket paid by player 2, two rackets split by 3 and 4, balls split by all
  const s = shares(4500, ids, [
    { amount: 250, payer_ids: [2] },
    { amount: 500, payer_ids: [3, 4] },
    { amount: 400, payer_ids: [] },
  ]);
  assert.deepEqual(Object.fromEntries(s), { 1: 1225, 2: 1475, 3: 1475, 4: 1475 });
  const sum = [...s.values()].reduce((a, b) => a + b, 0);
  assert.equal(sum, 4500 + 250 + 500 + 400);
  // host share always covers the deposit with up to 4 players
  assert.ok(s.get(1)! >= deposit(4500, true));
});

test('drop-out, open spot and reschedule windows', () => {
  const start = Date.parse('2026-12-18T15:00:00Z');
  const m = 60_000;
  assert.ok(canDropFree(start, start - 45 * m));
  assert.ok(!canDropFree(start, start - 44 * m));
  assert.ok(spotsOpen(start, start - 31 * m));
  assert.ok(!spotsOpen(start, start - 30 * m));
  assert.ok(!canReschedule(start, 3, start - 31 * m)); // spots still open
  assert.ok(canReschedule(start, 3, start - 30 * m));
  assert.ok(!canReschedule(start, 4, start - 10 * m)); // full game
  assert.ok(!canReschedule(start, 3, start)); // already started
});

test('cancel for credit only 1 hour or more before', () => {
  const start = Date.parse('2026-12-18T15:00:00Z');
  assert.ok(cancelGivesCredit(start, start - 60 * 60_000));
  assert.ok(!cancelGivesCredit(start, start - 59 * 60_000));
});

test('changing the length reprices at the booked rate', () => {
  assert.equal(repriced(6000, 120, 90, 3000), 4500);
  assert.equal(repriced(4000, 90, 60, 4000 / 1.5), 2667);
  assert.equal(repriced(6000, 120, 90, 9999), 4500); // price list changed since: old rate stays
});

test('club discount comes after the promo and never goes below zero', () => {
  const ten = { kind: 'percent', value: 10 } as const;
  assert.deepEqual(courtDiscount(6000, null, ten), { discount: 600, club: 600 });
  assert.deepEqual(courtDiscount(6000, ten, ten), { discount: 1140, club: 540 });
  assert.deepEqual(courtDiscount(3000, ten, { kind: 'fixed', value: 5000 }), { discount: 3000, club: 2700 });
});
