/**
 * Page wiring: whole-page scroll progress -> spider journey.
 * Rendering only happens while the smoothed progress is still settling.
 */
import { createSmoother } from './motion.js';

const root = document.documentElement;
const canvas = document.querySelector('[data-canvas]');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobile = window.matchMedia('(max-width: 720px), (pointer: coarse)').matches;

function progress() {
  const max = root.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
}

function webglAvailable() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

async function boot() {
  if (!webglAvailable()) { root.classList.add('no-webgl'); return; }
  // the opening always starts at the top (the spider in its hero position)
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
  const paperIntro = !reduced.matches;
  let scene;
  try {
    const [{ createSpiderScene }, { createEditorial }] = await Promise.all([
      import('./spider-scene.js'), import('./editorial.js')
    ]);
    const edRoot = document.querySelector('[data-editorial]');
    const editorial = edRoot ? createEditorial(edRoot, { mobile }) : null;
    scene = await createSpiderScene(canvas, { mobile, editorial, paperIntro });
  } catch (err) {
    console.error(err);
    root.classList.add('no-webgl');
    return;
  }

  // While a cinematic leap plays, the page holds still: scroll input is ignored
  // until the spider lands.
  let holding = false;
  const KEYS = new Set([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End']);
  const block = (e) => { if (holding && (e.type !== 'keydown' || KEYS.has(e.key))) e.preventDefault(); };
  for (const t of ['wheel', 'touchmove', 'keydown']) window.addEventListener(t, block, { passive: false });
  let holdY = 0;
  let paperShown = false;
  function frame(state) {
    const busy = scene.render(state);
    if (scene.hasPaper && !paperShown) {
      // the WebGL sheet is now on screen: drop the first-paint cover underneath it
      paperShown = true;
      root.classList.add('paper-live');
    }
    if (paperShown && !busy) root.classList.remove('is-tearing');
    if (busy && !holding) { holding = true; holdY = window.scrollY; root.classList.add('is-leaping'); }
    if (!busy && holding) { holding = false; root.classList.remove('is-leaping'); }
    if (holding && Math.abs(window.scrollY - holdY) > 1) window.scrollTo(0, holdY);   // scrollbar drags
    return busy;
  }

  const smoother = createSmoother(frame, {
    ease: reduced.matches ? 1 : 0.085,
    initial: { p: progress(), intro: paperIntro || reduced.matches ? 1 : 0 }
  });
  root.classList.add('is-ready');
  if (paperIntro) {
    // the model is loaded and compiled: tear the paper open
    root.classList.add('is-tearing');
    scene.startIntro();
    smoother.invalidate();
  } else {
    root.classList.add('paper-skip');            // reduced motion: the sheet simply fades
  }

  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; smoother.setTarget({ p: progress() }); });
  }, { passive: true });

  new ResizeObserver(() => { scene.resize(); smoother.setTarget({ p: progress() }); smoother.invalidate(); }).observe(canvas);
  reduced.addEventListener('change', (e) => smoother.setEase(e.matches ? 1 : 0.085));

  if (reduced.matches || paperIntro) smoother.snap({ intro: 1 });
  else {
    smoother.setEase(0.04);
    smoother.setTarget({ intro: 1 });
    setTimeout(() => smoother.setEase(reduced.matches ? 1 : 0.085), 1500);
  }
}

boot();
