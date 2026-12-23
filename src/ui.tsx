import { useEffect, useRef, useState } from 'react';
import { LEVELS } from './shared/rules.ts';
import { isStandalone, platform } from './pwa.ts';

export function useHash(): string {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => setHash(location.hash || '#/');
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export const go = (h: string) => { location.hash = h; };

const lastBack = () => [...document.querySelectorAll<HTMLButtonElement>('main .back')].at(-1);

// The phone's own back (Android) goes back inside a screen too: an inner screen adds one history entry with the same address.
let here = location.href;
addEventListener('hashchange', () => { here = location.href; });
addEventListener('popstate', () => {
  if (location.href !== here) { here = location.href; return; } // a real page change
  lastBack()?.click();
});
// iPhone apps on the home screen have no back gesture of their own: swiping in from the left edge goes back.
if (platform === 'ios' && isStandalone()) {
  let x = -1, y = 0;
  addEventListener('touchstart', (e) => { const t = e.touches[0]; x = t.clientX < 28 ? t.clientX : -1; y = t.clientY; }, { passive: true });
  addEventListener('touchend', (e) => { const t = e.changedTouches[0]; if (x >= 0 && t.clientX - x > 70 && Math.abs(t.clientY - y) < 60) lastBack()?.click(); x = -1; }, { passive: true });
}

/** Back button for a screen opened over a list. Starts that screen at the top and stays in view while scrolling.
 * `steps`: the screen has its own address (booking steps), so the phone's back already works. */
export function Back({ onClick, label = 'Back', steps }: { onClick: () => void; label?: string; steps?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.closest('main')?.scrollTo(0, 0);
    if (!steps && !history.state?.inner) { history.pushState({ inner: true }, ''); here = location.href; }
  }, [steps]);
  return <button type="button" className="btn ghost small back" ref={ref} onClick={onClick}>← {label}</button>;
}

/** "Mon 21 Dec · 7:00 PM": breaks only between the parts, never inside one. */
export const Bits = ({ parts }: { parts: string[] }) => <>{parts.map((p, i) => <span key={i} className="nowrap">{i > 0 && '· '}{p}{i < parts.length - 1 && ' '}</span>)}</>;

/** A bottom sheet in the app's look, used instead of the phone's own pickers. Tapping outside closes it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); ref.current!.focus(); }, []);
  return (
    <dialog ref={ref} tabIndex={-1} className="sheet pick" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current!.close(); }}>
      <div className="between"><h2>{title}</h2><button type="button" className="btn ghost small" style={{ width: 'auto' }} onClick={() => ref.current!.close()}>Close</button></div>
      {children}
    </dialog>
  );
}

/** Placeholder cards while a screen loads for the first time. */
export const Loading = ({ rows = 2 }: { rows?: number }) => (
  <div className="stack" style={{ gap: 14 }} role="status" aria-label="Loading">
    {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" />)}
  </div>
);

/** In-app "are you sure?" sheet. Resolves true only when they tap `yes`. */
export function ask(text: string, yes: string): Promise<boolean> {
  return new Promise((done) => {
    const d = document.createElement('dialog');
    d.className = 'sheet';
    const p = Object.assign(document.createElement('p'), { textContent: text });
    const ok = Object.assign(document.createElement('button'), { className: 'btn', textContent: yes, onclick: () => d.close('yes') });
    const no = Object.assign(document.createElement('button'), { className: 'btn ghost', textContent: 'Go back', onclick: () => d.close() });
    d.replaceChildren(p, ok, no);
    d.onclick = (e) => { if (e.target === d) d.close(); };
    d.onclose = () => { d.remove(); done(d.returnValue === 'yes'); };
    document.body.appendChild(d);
    d.showModal();
  });
}

export function initials(name: string) {
  return name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}

/** Profile picture, or initials when there is none. */
export function Avatar({ name, id, photo, size }: { name: string; id?: number | null; photo?: number | null; size?: number }) {
  const style = size ? { width: size, height: size, flexBasis: size } : undefined;
  return id && photo
    ? <img className="avatar" style={style} src={`/api/photo/${id}?v=${photo}`} alt="" />
    : <span className="avatar" style={style} aria-hidden="true">{initials(name)}</span>;
}

/** Six boxes for a login code or PIN. One real input sits on top, so paste and autofill still work. */
export function CodeBoxes({ value, onChange, label, secret, invalid }: {
  value: string; onChange: (v: string) => void; label: string; secret?: boolean; invalid?: boolean;
}) {
  return (
    <div className="boxes">
      <input inputMode="numeric" autoComplete={secret ? 'off' : 'one-time-code'} aria-label={label} aria-invalid={invalid} autoFocus
        value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} aria-hidden="true" className={i === Math.min(value.length, 5) ? 'on' : undefined}>{value[i] && (secret ? '•' : value[i])}</span>
      ))}
    </div>
  );
}

/** Crops to a square and shrinks, so any phone photo uploads in a moment. */
async function toAvatar(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no()), 'image/jpeg', 0.85));
}

export function PhotoPick({ name, src, onPick }: { name: string; src?: string; onPick: (photo: Blob) => unknown }) {
  const [preview, setPreview] = useState(src);
  const [err, setErr] = useState('');
  async function pick(file?: File) {
    if (!file) return;
    setErr('');
    try {
      const photo = await toAvatar(file).catch(() => { throw new Error("That picture can't be opened. Try another."); });
      await onPick(photo);
      setPreview(URL.createObjectURL(photo));
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="stack" style={{ alignItems: 'center' }}>
      <label className="photo">
        {preview ? <img src={preview} alt="Your profile picture" /> : <span aria-hidden="true">{name.trim() ? initials(name) : <UserIcon />}</span>}
        <b>{preview ? 'Change photo' : 'Add photo'}</b>
        <input type="file" accept="image/*" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

export function LevelPick({ value, onChange, label = 'Level' }: { value: number; onChange: (n: number) => void; label?: string }) {
  return (
    <div className="field" role="group" aria-label={label}>
      <span style={{ fontSize: 14, fontWeight: 700 }}>{label}</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {LEVELS.map((l, i) => (
          <button key={l} type="button" className="chip" aria-pressed={value === i + 1} onClick={() => onChange(i + 1)}>{l}</button>
        ))}
      </div>
    </div>
  );
}

/** A level already chosen, with a way to change it. Nobody is asked for their level twice. */
export function LevelRow({ value, onChange, label, suffix = '' }: { value: number; onChange: (n: number) => void; label: string; suffix?: string }) {
  const [open, setOpen] = useState(false);
  return open ? <LevelPick label={label} value={value} onChange={(n) => { onChange(n); setOpen(false); }} /> : (
    <div className="between">
      <span><span className="muted small">{label}</span><br /><b>{LEVELS[value - 1]}{suffix}</b></span>
      <button type="button" className="btn ghost small" onClick={() => setOpen(true)} aria-label={`Change ${label.toLowerCase()}`}>Change</button>
    </div>
  );
}

const icon = (d: string) => () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
export const HomeIcon = icon('M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z');
export const CalIcon = icon('M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM16 2v4M8 2v4M3 10h18');
export const UserIcon = icon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0');
export const DeskIcon = icon('M4 6h16M4 12h16M4 18h10');
export const CupIcon = icon('M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3');
export const RankIcon = icon('M4 20v-7h5v7M9 20V5h6v15M15 20v-10h5v10');
export const PeopleIcon = icon('M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20a7 7 0 0 1 14 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 13.8a7 7 0 0 1 4 6.2');
export const TagIcon = icon('M3 4v7l9.5 9.5a1.5 1.5 0 0 0 2.1 0l5.9-5.9a1.5 1.5 0 0 0 0-2.1L11 3H4a1 1 0 0 0-1 1zM7.5 7.5h.01');
export const CashIcon = icon('M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6.5 9.5h.01M17.5 14.5h.01');
export const CheckIcon = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 12l2.5 2.5 4.5-5');
