/**
 * Smoothing controller: eases current values toward targets and calls
 * onFrame(current) only while something is still changing (or while
 * onFrame returns true, e.g. during a timed cinematic shot).
 * No permanent animation loop.
 */
export function createSmoother(onFrame, { ease = 0.1, initial = {} } = {}) {
  const current = { ...initial };
  const target = { ...initial };
  let rafId = 0;

  function step() {
    rafId = 0;
    let moving = false;
    for (const k in target) {
      const d = target[k] - current[k];
      if (Math.abs(d) > 0.0002) { current[k] += d * ease; moving = true; }
      else current[k] = target[k];
    }
    const busy = onFrame(current) === true;   // the scene may ask for more frames (timed shots)
    if (moving || busy) rafId = requestAnimationFrame(step);
  }
  const kick = () => { if (!rafId) rafId = requestAnimationFrame(step); };

  return {
    setTarget(next) { Object.assign(target, next); kick(); },
    snap(next) { Object.assign(target, next); Object.assign(current, next); kick(); },
    setEase(v) { ease = v; },
    invalidate: kick
  };
}
