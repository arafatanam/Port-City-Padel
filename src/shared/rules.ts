// Booking rules shared by the app and the API. Times are Bangladesh time (UTC+6, no DST).
// A "play date" runs 12:00 PM to 1:00 AM next day; a slot is minutes after 12:00 PM on that date.

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Pro'] as const;
export const OPEN_MINUTES = 13 * 60; // 12 PM → 1 AM
export const STEP = 30;
export const MIN_DURATION = 60;
export const HOLD_MINUTES = 20;
export const CANCEL_FOR_CREDIT_MINUTES = 60;
/** Off for now: bookings confirm at once and everyone pays at the centre. Turn on to bring back the bKash deposit. */
export const DEPOSITS_ON = false;
export const DEPOSIT_RATE = 0.25;
export const MAX_PLAYERS = 4;
export const FREE_DROP_MINUTES = 45; // a joined player can drop out for free until 45 min before
export const SPOT_CLOSE_MINUTES = 30; // open spots stop taking players 30 min before
export const REMINDER_MINUTES = 120;
export const CALL_MINUTES = 30; // the Court Manager calls the host this long before the game
export const BOOK_AHEAD_DAYS = 30;
export const MAX_UPCOMING = 2; // bookings a player can have waiting; for more they call the Court Manager

const MIN = 60_000;
export const canDropFree = (start: number, now = Date.now()) => start - now >= FREE_DROP_MINUTES * MIN;
export const spotsOpen = (start: number, now = Date.now()) => start - now > SPOT_CLOSE_MINUTES * MIN;
/** Host can move the game once open spots have closed with players still missing, until it starts. */
export const canReschedule = (start: number, playersIn: number, now = Date.now()) =>
  !spotsOpen(start, now) && now < start && playersIn < MAX_PLAYERS;

const BD_OFFSET_MS = 6 * 3600_000;

export function startAt(playDate: string, startMin: number): number {
  const [y, m, d] = playDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12) - BD_OFFSET_MS + startMin * 60_000;
}

export function clock(startMin: number): string {
  const total = 12 * 60 + startMin;
  const h24 = Math.floor(total / 60) % 24;
  const mm = String(total % 60).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${h24 < 12 ? 'AM' : 'PM'}`;
}

export function hours(durationMin: number): string {
  return `${durationMin / 60}h`;
}

/** Today's play date in Bangladesh. Before 1 AM it is still yesterday's play date. */
export function todayPlayDate(now = Date.now()): string {
  return new Date(now + BD_OFFSET_MS - 3600_000).toISOString().slice(0, 10);
}

export function addDays(playDate: string, n: number): string {
  const [y, m, d] = playDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function validSlot(startMin: number, durationMin: number): boolean {
  return (
    Number.isInteger(startMin) && Number.isInteger(durationMin) &&
    startMin >= 0 && startMin % STEP === 0 &&
    durationMin >= MIN_DURATION && durationMin % STEP === 0 &&
    startMin + durationMin <= OPEN_MINUTES
  );
}

export function durations(): number[] {
  const out: number[] = [];
  for (let d = MIN_DURATION; d <= OPEN_MINUTES; d += STEP) out.push(d);
  return out;
}

export type Busy = { start_min: number; duration_min: number };

/** Start times free for the given duration on a play date. */
export function freeStarts(playDate: string, durationMin: number, busy: Busy[], now = Date.now()): number[] {
  const out: number[] = [];
  for (let s = 0; s + durationMin <= OPEN_MINUTES; s += STEP) {
    if (startAt(playDate, s) <= now) continue;
    const clash = busy.some((b) => s < b.start_min + b.duration_min && b.start_min < s + durationMin);
    if (!clash) out.push(s);
  }
  return out;
}

export function courtPrice(durationMin: number, hourlyRate: number): number {
  return Math.round((hourlyRate * durationMin) / 60);
}

export function deposit(netCourtPrice: number, on: boolean = DEPOSITS_ON): number {
  return on ? Math.round(netCourtPrice * DEPOSIT_RATE) : 0;
}

export function discountFor(price: number, promo: { kind: 'percent' | 'fixed'; value: number } | null): number {
  if (!promo) return 0;
  const off = promo.kind === 'percent' ? Math.round((price * promo.value) / 100) : promo.value;
  return Math.max(0, Math.min(price, off));
}

type Off = { kind: 'percent' | 'fixed'; value: number } | null;
/** Promo code first, then the Court Manager's own discount on what's left. Both are off the court price. */
export function courtDiscount(price: number, promo: Off, club: Off): { discount: number; club: number } {
  const byPromo = discountFor(price, promo), byClub = discountFor(price - byPromo, club);
  return { discount: byPromo + byClub, club: byClub };
}

/** Price after changing a booked game's length. Keeps the rate it was booked at, even if prices changed since. */
export function repriced(price: number, from: number, to: number, hourlyRate: number): number {
  return courtPrice(from, hourlyRate) === price ? courtPrice(to, hourlyRate) : Math.round((price * to) / from);
}

/** Split `amount` across `ids` in whole taka; leftover taka go to the first ids. */
export function splitEven(amount: number, ids: number[]): Map<number, number> {
  const out = new Map<number, number>();
  if (ids.length === 0) return out;
  const base = Math.floor(amount / ids.length);
  let rest = amount - base * ids.length;
  for (const id of ids) {
    out.set(id, base + (rest > 0 ? 1 : 0));
    if (rest > 0) rest--;
  }
  return out;
}

export type Extra = { amount: number; payer_ids: number[] };

/** Each player's total share. players[0] must be the host. */
export function shares(netCourt: number, playerIds: number[], extras: Extra[]): Map<number, number> {
  const total = new Map<number, number>(playerIds.map((id) => [id, 0]));
  const add = (m: Map<number, number>) => m.forEach((v, k) => total.has(k) && total.set(k, total.get(k)! + v));
  add(splitEven(netCourt, playerIds));
  for (const e of extras) {
    const payers = e.payer_ids.filter((id) => total.has(id));
    add(splitEven(e.amount, payers.length ? payers : playerIds));
  }
  return total;
}

/** Host may cancel for credit until 1 hour before start. */
export function cancelGivesCredit(start: number, now = Date.now()): boolean {
  return start - now >= CANCEL_FOR_CREDIT_MINUTES * 60_000;
}

export const taka = (n: number) => '৳' + n.toLocaleString('en-IN');
