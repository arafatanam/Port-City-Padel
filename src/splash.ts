const ANIMATION_MS = 1900;

const splash = document.getElementById('splash');
let hiding = false;

function close() {
  if (!splash || hiding) return;
  hiding = true;
  splash.classList.add('out');
  setTimeout(() => splash.remove(), 350);
}
splash?.addEventListener('click', close);

/** The app is ready: let the opening animation (index.html) finish, then reveal. Tapping skips it. */
export function hideSplash() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(close, still ? 0 : Math.max(0, ANIMATION_MS - performance.now()));
}
