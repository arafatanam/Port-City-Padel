import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

let leaving: Promise<unknown> = Promise.resolve();

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  await leaving; // a new login must not overtake a logout still on its way
  const res = await fetch('/api' + path, {
    method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
    headers: opts.body === undefined ? undefined : { 'content-type': 'application/json' },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    credentials: 'same-origin',
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'Something went wrong.', res.status);
  return data as T;
}

/** Last answer per address, so a screen you've seen before shows at once and then refreshes. */
const seen = new Map<string, unknown>();

/** GET for a screen: cached answer first, fresh one after, and again when the app comes back into view. */
export function useGet<T>(path: string): [T | null, () => void, string] {
  const [err, setErr] = useState('');
  const [got, setGot] = useState<{ path: string; data: T }>();
  const load = useCallback(() => {
    api<T>(path).then((data) => { seen.set(path, data); setGot({ path, data }); setErr(''); }).catch((e) => setErr(e.message));
  }, [path]);
  useEffect(() => {
    load();
    const back = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', back);
    addEventListener('online', back);
    return () => { document.removeEventListener('visibilitychange', back); removeEventListener('online', back); };
  }, [load]);
  return [got?.path === path ? got.data : ((seen.get(path) as T | undefined) ?? null), load, err];
}

/** Resolves when the server has logged this phone out; the screen doesn't wait for it. */
export function logout(): Promise<unknown> {
  seen.clear();
  const done = fetch('/api/auth/logout', {
    method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: localStorage.getItem('pushEndpoint') ?? undefined }),
  }).then((res) => { if (!res.ok && res.status !== 401) throw new ApiError('Could not log out.', res.status); });
  leaving = done.catch(() => {});
  return done;
}

export async function savePhoto(photo: Blob) {
  const res = await fetch('/api/me/photo', { method: 'PUT', body: photo });
  if (!res.ok) throw new ApiError("The photo didn't upload. Try again.", res.status);
}

export type Me = { id: number; email: string; name: string; phone: string; level: number; role: string; credit: number; photo_at: number };
export type Player = {
  id: number; user_id: number | null; name: string; level: number; is_host: number;
  paid: number; share: number; due: number; phone?: string; photo_at: number | null;
  status: 'in' | 'left' | 'late';
};
export type Booking = {
  id: number; host_id: number; play_date: string; start_min: number; duration_min: number; start_at: number;
  status: 'held' | 'confirmed' | 'cancelled' | 'expired'; court_price: number; discount: number; deposit: number;
  credit_used: number; deposit_trx: string | null; held_until: number | null;
  club_discount: number; off_kind: 'percent' | 'fixed' | null; off_value: number | null;
  coming: number; finished_at: number | null;
  kind: 'game' | 'block'; label: string | null; plays: number;
  spots: { id: number; min_level: number; replaces_player_id: number | null }[];
  players: Player[]; extras: { id: number; label: string; amount: number; payer_ids: number[] }[];
};
