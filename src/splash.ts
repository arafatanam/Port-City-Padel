// The opening screen lives in index.html so it shows before any JavaScript loads.
// It plays in full on every launch, then either leaves or stays as the welcome screen.
const el = document.getElementById('splash')!;
const played = Promise.allSettled(
  el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations === 1).map((a) => a.finished),
);

/** Where the welcome buttons are drawn. */
export const splashActions = document.getElementById('splash-actions')!;

let want: 'welcome' | 'hidden' | undefined;
export function setSplash(mode: 'welcome' | 'hidden') {
  want = mode;
  played.then(() => {
    el.classList.toggle('out', want === 'hidden');
    if (want === 'welcome') el.classList.add('ask');
  });
}
