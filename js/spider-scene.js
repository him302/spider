/**
 * Chrome spider scene: renderer, mirror-chrome reflections, the steel-web world
 * depth of field, the spider's walk across its web and the scroll-driven
 * camera journey.
 *
 * createSpiderScene(canvas) -> { render(state), resize() }
 * state = { p: 0..1 page progress, intro: 0..1 }
 */
import * as THREE from 'three';
import { createSpider } from './spider.js';
import { createEnvironment } from './environment.js';
import { addCarving } from './carving.js';
import { createNetwork3D } from './editorial.js';
import { createPaperTear } from './paper.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Optional: drop a GLB here (e.g. from an image-to-3D workflow) to replace the
// procedural spider. It gets the same chrome material and the same journey.
const MODEL_URL = null; // e.g. 'models/spider.glb'

const DEG = Math.PI / 180;

/**
 * The spider travels the route the environment lays over the webs (its own web,
 * a bridge thread, a second web, another bridge, a third web) while the page
 * scrolls from WALK_FROM to WALK_TO.
 */
const WALK_FROM = 0.05, WALK_TO = 0.88;
const OPEN_TO = 0;       // white scroll opening (webs drawn one by one); 0 = off, the paper tear opens instead
const END_FROM = 0.84;   // finale: webs fade to white, spider centred head-up
const STRIDE = 2.4;            // gait radians per world unit walked (keeps feet in step)

/**
 * Cinematic shot list. Every key is relative to the travelling spider:
 *  f: 'web'    -> off = [right, up, out of the web]  (frame of the web it is on)
 *     'spider' -> off = [right, forward, up]          (the spider's own frame: chase
 *                                                      and side shots turn with it)
 *  rel: off in units of the hero fit distance D.  look: target pushed ahead of
 *  the spider (lead room).  roll: camera roll in degrees (dutch angle).
 *  fov: lens.  un: 0 = horizon from world up, 1 = horizon from the web surface.
 * Keys blend along a spline; focus always stays on the spider.
 */
const PATH = [
  { p: 0.0,  f: 'web',    off: [0, 0, 1], rel: true,      fov: 32, roll: 0,   look: 0,  un: 0 },   // hero: front, centred
  { p: 0.07, f: 'web',    off: [0.06, -0.1, 0.62], rel: true, fov: 34, roll: 7, look: 0, un: 0 }, // slow push-in, slight tilt
  { p: 0.15, f: 'spider', off: [4, 13, 3.5],             fov: 50, roll: -12, look: 0, un: 1 },  // low angle in front: its face coming at us
  { p: 0.25, f: 'spider', off: [1.5, -14, 7],            fov: 56, roll: 0,   look: 9, un: 1 },  // over-the-shoulder chase
  { p: 0.34, f: 'spider', off: [34, 0, 6],               fov: 30, roll: 5,   look: 0, un: 1 },  // telephoto side dolly
  { p: 0.44, f: 'web',    off: [0, 0, 38],               fov: 40, roll: 40,  look: 0, un: 0 },  // top-down crane, rotating (first bridge)
  { p: 0.53, f: 'web',    off: [6, -4, -15],             fov: 48, roll: -18, look: 0, un: 0 },  // worm's-eye: from under the web
  { p: 0.62, f: 'spider', off: [6, 4, 1.8],              fov: 62, roll: 14,  look: 0, un: 1 },  // macro on the legs
  { p: 0.71, f: 'spider', off: [-2, -12, 5],             fov: 58, roll: -6,  look: 10, un: 1 }, // chase again, second bridge
  { p: 0.8,  f: 'spider', off: [-13, 12, 13],            fov: 36, roll: -10, look: 0, un: 1 },  // high three-quarter front
  { p: 0.9,  f: 'web',    off: [0, 0, 26],               fov: 42, roll: 0, look: 0, un: 0 },    // overhead, level
  { p: 1.0,  f: 'web',    off: [7, 6, 46],               fov: 38, roll: 0, look: 0, un: 0 }     // level: the finale eases to the top view
];

function smooth(t) { return t * t * (3 - 2 * t); }

/**
 * Dark studio for mirror chrome: a pure black void with a few narrow, very
 * bright emitters. Chrome only shows what it reflects, so these shapes ARE
 * the highlights:
 *  - a ring light around the camera axis: every leg (a curved cylinder) crosses
 *    it twice, giving two long continuous streaks along each leg whatever its
 *    direction, with deep black reflection in between;
 *  - narrow vertical / overhead strips for sharp secondary streaks;
 *  - one very faint softbox for dark gunmetal gradients.
 * Emitters are slightly cool white; everything else is #000.
 */
function createChromeEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color(0x000000);
  const cool = (k) => new THREE.Color(0.94 * k, 0.97 * k, 1.0 * k);
  const emit = (geo, k, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: cool(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    env.add(m);
  };
  // ring light around the view axis (camera looks down -z from +z); its centre
  // stays black so surfaces facing the viewer read as deep black chrome
  emit(new THREE.TorusGeometry(6.2, 0.42, 12, 160), 7, -3.2, 3.6, 8, 0.25, -0.3);
  // narrow strip lights
  emit(new THREE.PlaneGeometry(0.32, 20), 9, -6.5, 0, 4.5, 0, Math.PI / 3);     // tall strip, front-left
  emit(new THREE.PlaneGeometry(0.22, 20), 5, 7, 0, 2.5, 0, -Math.PI / 2.4);     // tall strip, right
  emit(new THREE.PlaneGeometry(18, 0.3), 6, 0, 7.5, 3, Math.PI / 2.6);          // overhead bar
  emit(new THREE.PlaneGeometry(0.25, 16), 4, 0, 0, -9, 0, 0, Math.PI / 5);      // back diagonal (rim)
  // faint softbox: dark gunmetal gradient, never grey
  emit(new THREE.PlaneGeometry(14, 6), 0.7, 0, 5, 9, -0.5);
  emit(new THREE.PlaneGeometry(10, 4), 0.35, 0, -5, 8, 0.5);                 // low fill: silver lower edges
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.015).texture;
  pmrem.dispose();
  return tex;
}

export async function createSpiderScene(canvas, { mobile = false, editorial = null, paperIntro = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.environment = createChromeEnvironment(renderer);

  // Mirror chrome: all of its look comes from the environment above.
  const chrome = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 1, roughness: 0.12, envMapIntensity: 1.15
  });
  // Centre body: black chrome. Same mirror finish, but a dark base so the
  // carapace and abdomen read as black with only the brightest streaks white.
  const blackChrome = new THREE.MeshPhysicalMaterial({
    color: 0x55585e, metalness: 1, roughness: 0.1, envMapIntensity: 1.25,
    clearcoat: 1, clearcoatRoughness: 0.04
  });
  // Abdomen: bright polished steel, same mirror finish as the legs.
  // A touch of brushed roughness spreads the studio lights across the dome, so
  // it reads as bright shining steel instead of a black mirror; the clear coat
  // keeps sharp highlights on top.
  const steel = new THREE.MeshPhysicalMaterial({
    color: 0xf4f6f8, metalness: 1, roughness: 0.24, envMapIntensity: 2.1,
    clearcoat: 1, clearcoatRoughness: 0.04
  });
  // Simple engraving: ring grooves on the legs, centre line + bands on the body.
  addCarving(chrome, 'leg', { depth: 0.004, cavity: 0.4 });
  addCarving(blackChrome, 'body', { depth: 0.005, cavity: 0.5 });
  addCarving(steel, 'body', { depth: 0.005, cavity: 0.4 });
  // Eyes: darker polished gunmetal.
  const gunmetal = new THREE.MeshPhysicalMaterial({
    color: 0x2a2c30, metalness: 1, roughness: 0.05, envMapIntensity: 1
  });

  // ---- model ----
  let model, setGait = () => {}, tips = [];
  if (MODEL_URL) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(MODEL_URL);
    model = gltf.scene;
    model.traverse((o) => { if (o.isMesh) o.material = chrome; });
  } else {
    const spider = createSpider(chrome, gunmetal, blackChrome, steel, chrome);
    model = spider.object;
    setGait = spider.setGait;
    tips = spider.tips;
  }

  // mover (walk position + heading) -> centring offset -> model
  const mover = new THREE.Group();
  const centre = new THREE.Group();
  centre.add(model);
  mover.add(centre);
  scene.add(mover);

  // Dorsal view toward +z, centred at the origin; measure it for the hero fit.
  const BASE = new THREE.Quaternion().setFromEuler(new THREE.Euler(90 * DEG, 0, 0));
  mover.quaternion.copy(BASE);
  mover.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const mid = box.getCenter(new THREE.Vector3());
  centre.position.copy(mid.clone().negate().applyQuaternion(BASE.clone().invert()));
  mover.updateMatrixWorld(true);

  // The world: orb webs (the main one in the plane the leg tips stand on),
  // scattered lights and beams.
  const anchors = (tips || []).map((t) => t.getWorldPosition(new THREE.Vector3()));
  const world = createEnvironment(scene, { mobile, anchors });

  // Travel route from the environment. Positions sit one "body height" above the
  // web (the leg tips touch it); normals give the spider its up direction.
  const lift = anchors.length ? -anchors.reduce((t, a) => t + a.z, 0) / anchors.length : 1.1;
  const route = new THREE.CatmullRomCurve3(world.route.map((r) => r.p.clone().addScaledVector(r.n, lift)), false, 'centripetal');
  const normals = new THREE.CatmullRomCurve3(world.route.map((r) => r.n.clone()), false, 'centripetal');
  const routeLen = route.getLength();
  // where the route ends and which way the spider faces there (finale walk-in)
  const routeEnd = route.getPointAt(1);
  const endUp = normals.getPoint(1).normalize();
  const endFwd = route.getTangentAt(0.999);
  endFwd.addScaledVector(endUp, -endFwd.dot(endUp)).normalize();
  const endCentre = new THREE.Vector3();

  // Gaps between webs: where each leap takes off (wa) and lands (wb) on the route.
  const nearestW = (pt) => {
    let best = 0, bd = Infinity;
    for (let i = 0; i <= 2000; i++) {
      const d = route.getPointAt(i / 2000, _v).distanceToSquared(pt);
      if (d < bd) { bd = d; best = i / 2000; }
    }
    return best;
  };
  const _v = new THREE.Vector3();
  const gaps = world.bridges.map(([a, b]) => ({ a, b, wa: nearestW(a), wb: nearestW(b) }));
  // Scroll -> route position. Leaps take no scroll at all: reaching the edge of
  // a web triggers a timed slow-motion jump (see `leap` below).
  const LEAP_PACE = 0;
  const spans = [];
  let wPrev = 0;
  for (const s of gaps) { spans.push([wPrev, s.wa, 1], [s.wa, s.wb, LEAP_PACE]); wPrev = s.wb; }
  spans.push([wPrev, 1, 1]);
  const spanTotal = spans.reduce((t, [a, b, k]) => t + (b - a) * k, 0);
  function routeAt(s) {
    let d = s * spanTotal;
    for (const [a, b, k] of spans) {
      const len = (b - a) * k;
      if (d <= len) return a + (b - a) * (len > 0 ? d / len : 0);
      d -= len;
    }
    return 1;
  }
  // 1 while walking, easing to 0 in the air (no snap at take-off / landing)
  const walking = (w) => {
    for (const s of gaps) {
      if (w > s.wa && w < s.wb) {
        const t = (w - s.wa) / (s.wb - s.wa);
        return 1 - smooth(Math.min(1, Math.min(t, 1 - t) / 0.12));
      }
    }
    return 1;
  };

  // ---- Cinematic leap: plays on its own clock, not on scroll ----
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const LEAP_SECONDS = 4.4;
  // timeline (fractions of the shot): crouch -> take-off ... landing -> settle
  const TAKEOFF = 0.15, LANDING = 0.85;
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  /** body pose and flight progress at leap time t (0..1) */
  function leapPose(t) {
    if (t < TAKEOFF) {                                   // anticipation: sink low, knees up
      return { u: 0, crouch: smooth(t / TAKEOFF), tuck: 0 };
    }
    if (t < LANDING) {                                   // flight
      const f = (t - TAKEOFF) / (LANDING - TAKEOFF);
      const crouch = 1 - smooth(clamp01(f / 0.07));      // legs spring straight at launch
      const fold = smooth(clamp01((f - 0.03) / 0.18)) * (1 - smooth(clamp01((f - 0.62) / 0.2)));
      const reach = smooth(clamp01((f - 0.7) / 0.25));   // legs open out to catch the web
      return { u: leapCurve(f), crouch, tuck: fold - 0.35 * reach };
    }
    const g = (t - LANDING) / (1 - LANDING);             // touch-down: absorb, rebound, settle
    return {
      u: 1,
      crouch: 0.85 * Math.exp(-4.5 * g) * Math.cos(7 * g) * (1 - g),
      tuck: -0.35 * (1 - smooth(clamp01(g / 0.35)))
    };
  }
  let leap = null;            // { s, t0 } while a jump is playing
  let lastW = -1;             // route position shown last frame
  // time -> flight progress: quick take-off, slow-motion hang at the top, quick landing
  const leapCurve = (t) => {
    const x = 2 * t - 1, ax = Math.abs(x);
    return 0.5 + 0.5 * Math.sign(x) * (0.28 * ax + 0.72 * ax * ax * ax);
  };
  const flipQ = new THREE.Quaternion(), finPos = new THREE.Vector3();
  const orbitPos = new THREE.Vector3(), orbitTgt = new THREE.Vector3();

  // Editorial layer: faint dashed 3D network + overlay frames with live insets.
  const net = createNetwork3D(scene, world);
  const insetCam = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  // X-ray look for the first inset: additive fresnel shell, no lighting.
  const xray = new THREE.ShaderMaterial({
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vN; varying vec3 vV;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float a = pow(f, 2.4) * 0.8 + 0.04;
        gl_FragColor = vec4(vec3(0.07, 0.075, 0.085), a);   // dark ink on the white box
      }`,
    depthWrite: false, depthTest: false, transparent: true, side: THREE.DoubleSide
  });
  const insetTgt = new THREE.Vector3(), sizeV = new THREE.Vector2();

  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 400);

  // Post-processing: render (MSAA) -> depth of field -> tone map + sRGB.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bokeh = new BokehPass(scene, camera, { focus: 30, aperture: 0.00022, maxblur: mobile ? 0.006 : 0.009 });
  // Light sprites and beams have no real surface: keep them out of the depth map.
  const bokehRender = bokeh.render.bind(bokeh);
  bokeh.render = (...args) => {
    for (const o of world.noDepth) o.visible = false;
    bokehRender(...args);
    for (const o of world.noDepth) o.visible = true;
  };
  composer.addPass(bokeh);
  composer.addPass(new OutputPass());

  let D = 10, heightPx = 1;

  function resize() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    heightPx = h * renderer.getPixelRatio();
    camera.aspect = w / h;
    const t = Math.tan((PATH[0].fov / 2) * DEG);
    // Hero: fit the whole spider (all eight legs) with a small margin.
    const fill = mobile || camera.aspect < 0.8 ? 0.98 : 0.94;
    D = Math.max(size.y / (2 * t * fill), size.x / (2 * t * camera.aspect * fill)) + size.z * 0.5;
  }

  const spiderPos = new THREE.Vector3(), tan = new THREE.Vector3(), up = new THREE.Vector3();
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), basis = new THREE.Matrix4();
  const camUp = new THREE.Vector3(), camRight = new THREE.Vector3(), worldUp = new THREE.Vector3(0, 1, 0);
  const viewUp = new THREE.Vector3();
  const cam = new THREE.Vector3(), tgt = new THREE.Vector3();
  const camPts = PATH.map(() => new THREE.Vector3());
  const camCurve = new THREE.CatmullRomCurve3(camPts, false, 'centripetal');

  function render({ p: pRaw = 0, intro = 1 } = {}) {
    // --- opening (first part of the scroll): white page, the spider at rest, the
    // webs drawn one by one in ink; then the page darkens into the lit scene ---
    const o = OPEN_TO > 0 ? pRaw / OPEN_TO : 99;   // OPEN_TO = 0: no white opening
    const reveal = Math.min(1, Math.max(0, o / 0.7)) * world.revealEnd;
    const dark = smooth(Math.min(1, Math.max(0, (o - 0.5) / 0.55)));   // overlaps the last webs
    world.setOpening(reveal, 1 - dark, dark);
    // the journey runs on the rest of the scroll
    const p = Math.min(1, Math.max(0, (pRaw - OPEN_TO) / (1 - OPEN_TO)));
    const now = performance.now();
    const tearing = paper && paper.active;
    // --- spider: travel the route, standing on the current web, facing its way ---
    const ws = routeAt(smooth(Math.min(1, Math.max(0, (p - WALK_FROM) / (WALK_TO - WALK_FROM)))));
    // start a leap when scrolling carries the spider over a gap between webs
    if (!leap && lastW >= 0 && !reducedMotion.matches) {
      for (const s of gaps) {
        if (lastW <= s.wa + 1e-6 && ws >= s.wb - 1e-6) { leap = { s, t0: performance.now() }; break; }
      }
    }
    let lt = 0;                                  // leap time 0..1
    if (leap) {
      lt = Math.min(1, (performance.now() - leap.t0) / (LEAP_SECONDS * 1000));
      if (lt >= 1) { lastW = leap.s.wb; leap = null; }
    }
    const pose = leap ? leapPose(lt) : null;
    const w = leap ? leap.s.wa + (leap.s.wb - leap.s.wa) * pose.u : ws;
    if (!leap) lastW = ws;
    route.getPointAt(w, spiderPos);
    route.getTangentAt(Math.min(w, 0.999), tan);
    normals.getPoint(route.getUtoTmapping(w), up).normalize();
    fwd.copy(tan).addScaledVector(up, -tan.dot(up)).normalize();     // heading, in the web plane
    right.crossVectors(up, fwd).normalize();
    basis.makeBasis(right, up, fwd);                                  // model: x right, y back, z head
    mover.quaternion.setFromRotationMatrix(basis);
    if (leap) {
      // a full backward somersault through the air
      flipQ.setFromAxisAngle(right, -Math.PI * 2 * smooth(pose.u));
      mover.quaternion.premultiply(flipQ);
    }
    mover.position.copy(spiderPos);
    if (pose) mover.position.addScaledVector(up, -0.4 * pose.crouch);   // body sinks / rebounds
    // legs stride while walking; in a leap they crouch, fold, reach and absorb

    // --- finale: the camera settles over a point just ahead of the spider, and
    // the spider walks straight into the centre of the frame and stops ---
    const fin = smooth(Math.min(1, Math.max(0, (p - END_FROM) / (1 - END_FROM - 0.02))));
    const walkIn = Math.min(1, Math.max(0, (p - WALK_TO) / (0.98 - WALK_TO)));
    const inLen = D * 0.4;
    const off = inLen * smooth(walkIn);
    mover.position.addScaledVector(fwd, off);
    finPos.copy(spiderPos).addScaledVector(fwd, off);
    endCentre.copy(routeEnd).addScaledVector(endFwd, inLen);
    let gait = leap ? 0 : (w > 0 && w < 1 ? walking(w) : 0);
    if (walkIn > 0) gait = 1 - smooth(Math.min(1, Math.max(0, (walkIn - 0.7) / 0.3)));   // stride in, then stop
    setGait((w * routeLen + off) * STRIDE, gait, pose || undefined);

    // --- camera: each key placed around the spider in its frame, then splined ---
    camUp.copy(worldUp).addScaledVector(up, -worldUp.dot(up)).normalize();
    camRight.crossVectors(camUp, up).normalize();
    PATH.forEach((k, i) => {
      const s = k.rel ? D : 1, o = k.off;
      camPts[i].copy(spiderPos);
      if (k.f === 'spider') camPts[i].addScaledVector(right, o[0] * s).addScaledVector(fwd, o[1] * s).addScaledVector(up, o[2] * s);
      else camPts[i].addScaledVector(camRight, o[0] * s).addScaledVector(camUp, o[1] * s).addScaledVector(up, o[2] * s);
    });
    let i = 0;
    while (i < PATH.length - 2 && p > PATH[i + 1].p) i++;
    const A = PATH[i], B = PATH[i + 1];
    const lt0 = Math.min(1, Math.max(0, (p - A.p) / (B.p - A.p)));
    const e = smooth(lt0);
    const mix = (k) => A[k] + (B[k] - A[k]) * e;
    camCurve.getPoint((i + lt0) / (PATH.length - 1), cam);
    tgt.copy(spiderPos).addScaledVector(fwd, mix('look'));
    // horizon: world-up based for views onto the web, surface based for low shots
    viewUp.copy(camUp).lerp(up, mix('un')).normalize();
    const roll = mix('roll') * DEG;

    // Entrance: the camera settles in from slightly further back.
    // entrance: behind the paper the camera is held back; it comes in as the sheet tears
    const ie = tearing ? paper.intro(now) : 1 - Math.pow(1 - intro, 3);
    cam.addScaledVector(up, (1 - ie) * D * 0.25);
    let fov = A.fov + (B.fov - A.fov) * smooth(lt0), k = 0;
    if (leap) {
      // the camera swings round the spider while it flies, then hands back
      k = smooth(Math.min(1, lt / 0.14)) * smooth(Math.min(1, (1 - lt) / 0.22));
      const th = 0.4 + Math.PI * 1.35 * lt;
      const R = D * 0.85;
      orbitPos.copy(spiderPos)
        .addScaledVector(right, Math.cos(th) * R).addScaledVector(fwd, Math.sin(th) * R)
        .addScaledVector(up, R * (0.15 + 0.35 * Math.sin(Math.PI * lt)));
      orbitTgt.copy(spiderPos);
      cam.lerp(orbitPos, k);
      tgt.lerp(orbitTgt, k);
      viewUp.lerp(up, k).normalize();
      fov += (38 - fov) * k;
    }
    // finale camera: eases straight to a view from above, spider centred, head up
    if (fin > 0) {
      orbitPos.copy(endCentre).addScaledVector(up, D);
      cam.lerp(orbitPos, fin);
      tgt.lerp(endCentre, fin);
      viewUp.lerp(fwd, fin).normalize();
      fov += (PATH[0].fov - fov) * fin;
      k = Math.max(k, fin);
    }
    const white = smooth(Math.min(1, Math.max(0, (p - END_FROM - 0.02) / (1 - END_FROM - 0.03))));
    world.setFade(1 - white);
    net.group.visible = white < 0.99 && dark > 0.01;
    // white page at the start and the end (bright enough to stay white through the tone mapping)
    // (the opening page is a touch lower so the ink webs can darken it)
    // fade-out of the opening white is shaped so it looks even to the eye (the tone
    // mapping keeps bright values white for a long time, so they are dropped faster)
    scene.background.setScalar(Math.max(white * 4.5, Math.pow(1 - dark, 3) * 2.2));
    k = Math.max(k, 1 - dark);                   // overlay waits until the scene is lit

    camera.position.copy(cam);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.up.copy(viewUp);
    camera.lookAt(tgt);
    camera.rotateZ(roll * (1 - k));             // dutch angle / spinning overhead
    world.resize(heightPx, camera.fov);
    renderer.toneMappingExposure = tearing ? paper.exposure(now) : 0.05 + 0.95 * ie;

    // Focus on the spider: webs nearer or further than it fall out of focus.
    bokeh.uniforms.focus.value = cam.distanceTo(finPos);

    camera.updateMatrixWorld();
    net.update(p);
    // overlay: hidden during the paper tear, then eases in
    if (tearing) paperDone = now;
    const after = paperDone ? Math.min(1, (now - paperDone) / 700) : 1;
    k = Math.max(k, 1 - smooth(after));
    const ed = editorial ? editorial.update({ p, intro: ie, camera, spiderPos, world, hide: k }) : { insets: [], hot: [] };
    world.setHot(ed.hot);

    if (tearing && paper.wantsMask) renderMask();
    composer.render();
    if (ed.insets.length) renderInsets(ed.insets, p);
    if (tearing) drawPaper();
    // true: keep rendering (a leap, the paper tear or the overlay easing in is playing)
    return !!leap || tearing || after < 1;
  }

  // ---- paper tear (opening) ----
  // The spider seen from behind the sheet, as a soft white-on-black mask.
  const maskRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType });
  const maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  function renderMask() {
    const s = renderer.getSize(sizeV);
    const mw = Math.max(2, Math.round(s.x / 4)), mh = Math.max(2, Math.round(s.y / 4));
    if (maskRT.width !== mw || maskRT.height !== mh) maskRT.setSize(mw, mh);
    const hidden = world.group.children.filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    net.group.visible = false;
    const bg = scene.background;
    scene.background = null;
    scene.overrideMaterial = maskMat;
    renderer.setRenderTarget(maskRT);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    scene.overrideMaterial = null;
    scene.background = bg;
    for (const o of hidden) o.visible = true;
    net.group.visible = true;
  }
  const tipScreen = Array.from({ length: 8 }, () => new THREE.Vector2());
  const bodyScreen = new THREE.Vector2(), _p = new THREE.Vector3();
  function toScreen(v, out) {                  // world -> px from the screen centre, y up
    _p.copy(v).project(camera);
    return out.set(_p.x * sizeV.x / 2, _p.y * sizeV.y / 2);
  }
  function drawPaper() {
    renderer.getSize(sizeV);
    mover.getWorldPosition(_v);
    toScreen(_v, bodyScreen);
    tips.forEach((t, i) => { if (i < 8) toScreen(t.getWorldPosition(_v), tipScreen[i]); });
    renderer.setViewport(0, 0, sizeV.x, sizeV.y);
    paper.render(renderer, { mask: maskRT.texture, centre: bodyScreen, tips: tipScreen, width: sizeV.x, height: sizeV.y });
  }
  const paper = paperIntro ? createPaperTear({ mobile }) : null;
  let paperDone = 0;

  // Live "image" frames: the spider re-rendered into each frame's rectangle.
  function renderInsets(insets, p) {
    renderer.getSize(sizeV);
    // hide the webs and glows, keep the point lights so the chrome stays lit
    const hidden = world.group.children.filter((o) => !o.isLight && o.visible);
    for (const o of hidden) o.visible = false;
    net.group.visible = false;
    const bg = scene.background;
    scene.background = null;             // the box colour shows behind the render
    renderer.setScissorTest(true);
    for (const { kind, rect } of insets) {
      if (rect.w < 2 || rect.h < 2) continue;
      const y = sizeV.y - rect.y - rect.h;
      renderer.setViewport(rect.x, y, rect.w, rect.h);
      renderer.setScissor(rect.x, y, rect.w, rect.h);
      renderer.setClearColor(kind === 'xray' ? 0xf4f5f6 : 0xe9ebee, 1);
      renderer.clear();
      insetCam.aspect = rect.w / rect.h;
      if (kind === 'xray') {
        // slow orbit above the spider
        const th = p * 9;
        insetCam.fov = 30;
        insetCam.position.copy(spiderPos)
          .addScaledVector(right, Math.cos(th) * D * 0.45).addScaledVector(fwd, Math.sin(th) * D * 0.45)
          .addScaledVector(up, D * 1.3);
        insetCam.up.copy(fwd);
        insetCam.lookAt(spiderPos);
        scene.overrideMaterial = xray;
      } else {
        // macro: close on the body and the leg roots, drifting with scroll
        const th = 0.6 + p * 4;
        insetTgt.copy(spiderPos).addScaledVector(fwd, D * 0.04);
        insetCam.fov = 32;
        insetCam.position.copy(insetTgt)
          .addScaledVector(right, Math.cos(th) * D * 0.22).addScaledVector(fwd, Math.sin(th) * D * 0.22)
          .addScaledVector(up, D * 0.2);
        insetCam.up.copy(up);
        insetCam.lookAt(insetTgt);
      }
      insetCam.updateProjectionMatrix();
      renderer.render(scene, insetCam);
      scene.overrideMaterial = null;
    }
    renderer.setScissorTest(false);
    scene.background = bg;
    renderer.setViewport(0, 0, sizeV.x, sizeV.y);
    renderer.setClearColor(0x000000, 1);
    for (const o of hidden) o.visible = true;
    net.group.visible = true;
  }

  resize();
  // compile everything up front so the opening doesn't stutter
  renderer.compile(scene, camera);
  return {
    render, resize,
    /** start the paper-tear opening (once, on first load) */
    startIntro() { if (paper && !paper.started) paper.start(); },
    get hasPaper() { return !!paper; }
  };
}
