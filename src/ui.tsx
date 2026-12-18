import { useEffect, useState } from 'react';
import { LEVELS } from './shared/rules.ts';

export function useHash(): string {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const on = () => { setHash(location.hash || '#/'); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return hash;
}

export const go = (h: string) => { location.hash = h; };

export function initials(name: string) {
  return name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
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
export const BackIcon = icon('M15 18l-6-6 6-6');
