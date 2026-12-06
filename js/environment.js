/**
 * Steel-web world around the spider: procedural metallic webs, scattered point
 * lights (real THREE lights for the chrome + the same lights in the web shader),
 * visible light sources and a few soft volumetric beams.
 *
 * createEnvironment(scene, { mobile, anchors }) -> { group, noDepth, resize }
 * anchors: leg-tip positions; the main web lies in the plane they stand on.
 *
 * The webs are defined orb webs (hub, spokes, frame, capture spiral, anchor
 * threads), not random tangles. They are drawn as 1-pixel line segments (the thinnest thing WebGL can draw),
 * lit per fragment with a hair-style anisotropic highlight, so a strand only
 * shines where a light sits at the right angle to it and the camera; everything
 * else stays nearly black. A handful of heavier anchor threads are real tubes
 * with a metal material: the main web's frame.
 */
import * as THREE from 'three';

// World layout: the spider is centred at the origin, dorsal side facing +z.
// p: position, k: strength, r: falloff radius, beam: optional shaft direction.
export const LIGHTS = [
  { p: [-11, 13, 10],   k: 1.3, r: 15 },                                     // key, upper left: spider + near web
  { p: [13, -8, 5],     k: 0.7, r: 10 },                                     // low right rim
  { p: [3, 34, -16],    k: 1.6, r: 22, beam: [-0.08, -1, 0.22], len: 70, w: 13 }, // overhead shaft
  { p: [-26, -12, -14], k: 0.9, r: 13 },
  { p: [22, 16, -34],   k: 1.0, r: 17, beam: [-0.35, -1, 0.25], len: 55, w: 9 },
  { p: [-6, -22, 3],    k: 0.45, r: 9 },
  { p: [-34, 20, -52],  k: 1.3, r: 20, beam: [0.25, -1, -0.1], len: 60, w: 10 },
  { p: [-19, 3, -36],   k: 1.0, r: 11 },
  // distant sources: light the far webs and show as stars in the dark (no
  // real THREE light, so they cost nothing on the chrome)
  { p: [30, -10, -72],  k: 0.9, r: 16, far: true },
  { p: [-62, 24, -92],  k: 1.1, r: 22, far: true },
  { p: [12, 30, -98],   k: 0.8, r: 18, far: true },
  { p: [-46, -24, -76], k: 0.9, r: 16, far: true }
];

// one fade value shared by every web / glow / beam shader
const FADE = { value: 1 };
// opening: webs are drawn one by one (REVEAL counts webs, each grows out from its
// hub), first as dark ink on the white page (INK = 1), then as lit steel (INK = 0);
// GLOW scales the light sprites, beams and sparkles
const REVEAL = { value: 99 }, INK = { value: 0 }, GLOW = { value: 1 };

function rng(seed) { // mulberry32: deterministic layout on every load
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIGHT_GLSL = /* glsl */`
  uniform vec3 uLP[NL];   // light positions
  uniform vec3 uLC[NL];   // light colour * strength
  uniform float uLR[NL];  // falloff radius
  uniform vec4 uHot[4];   // highlight points: xyz + strength
  float atten(float d, float r) { float q = r * r; return q / (q + d * d); }
`;

function lineMaterial() {
  return new THREE.ShaderMaterial({
    defines: { NL: LIGHTS.length },
    uniforms: lightUniforms(),
    vertexShader: /* glsl */`
      attribute vec3 tangent;
      attribute float shine;
      attribute vec2 web;     // x: which web (reveal order), y: distance from its hub, 0..1
      varying vec3 vW; varying vec3 vT; varying float vShine; varying float vDepth; varying vec2 vWeb;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz; vT = tangent; vShine = shine; vWeb = web;
        vec4 mv = viewMatrix * w;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;   // 1 = visible, 0 = faded out (end of the journey)
      // values below are tuned as display brightness; the output pass re-encodes
      vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      ${LIGHT_GLSL}
      uniform float uReveal; uniform float uInk;
      varying vec3 vW; varying vec3 vT; varying float vShine; varying float vDepth; varying vec2 vWeb;
      void main() {
        // reveal: each web grows outward from its hub, one web after another
        // webs overlap: each starts 0.55 units after the previous and takes 1.6 to grow
        float g = clamp((uReveal - vWeb.x * 0.55) / 1.6, 0.0, 1.0);
        float grow = g * g * (3.0 - 2.0 * g) * 1.15;
        float vis = 1.0 - smoothstep(grow - 0.15, grow, vWeb.y);
        if (vis <= 0.0) discard;
        vec3 V = normalize(cameraPosition - vW);
        vec3 T = normalize(vT);
        vec3 c = vec3(0.006);                       // almost black where unlit
        for (int i = 0; i < NL; i++) {
          vec3 Lv = uLP[i] - vW; float d = length(Lv); vec3 L = Lv / d;
          float a = atten(d, uLR[i]);
          float tl = dot(T, L);
          float diff = sqrt(max(0.0, 1.0 - tl * tl));          // thread "wrap" light
          vec3 H = normalize(L + V); float th = dot(T, H);
          float spec = pow(sqrt(max(0.0, 1.0 - th * th)), 90.0); // anisotropic steel glint
          c += uLC[i] * (0.3 * a * a * diff + 2.0 * a * spec);   // pools near a light, long glints further out
        }
        // highlighted regions: strands near an active node brighten to silver
        for (int i = 0; i < 4; i++) {
          float h = max(0.0, 1.0 - distance(vW, uHot[i].xyz) / 8.0);
          c += vec3(0.85, 0.9, 0.95) * uHot[i].w * h * h * 0.55;
        }
        float fog = 1.0 - smoothstep(35.0, 150.0, vDepth);
        float nearFade = smoothstep(0.25, 1.6, vDepth);          // no flicker right at the lens
        // lit steel adds light; ink darkens the page (premultiplied: rgb + dst * (1 - a))
        vec3 lit = toLinear(c * vShine * fog * nearFade) * uFade * vis * (1.0 - uInk);
        float ink = clamp(vShine * (0.35 + 0.65 * fog) * nearFade * 1.3, 0.0, 0.9) * vis * uInk * uFade;
        gl_FragColor = vec4(lit + vec3(0.004) * ink, ink);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor
  });
}

function lightUniforms() {
  return {
    uLP: { value: LIGHTS.map((l) => new THREE.Vector3(...l.p)) },
    uLC: { value: LIGHTS.map((l) => new THREE.Vector3(0.93, 0.96, 1).multiplyScalar(l.k)) },
    uLR: { value: LIGHTS.map((l) => l.r) },
    uFade: FADE, uReveal: REVEAL, uInk: INK, uGlow: GLOW,
    uHot: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
    uScale: { value: 400 }
  };
}

// Glints: tiny sparkles on web intersections; they flash as the view changes.
function glintMaterial() {
  return new THREE.ShaderMaterial({
    defines: { NL: LIGHTS.length },
    uniforms: lightUniforms(),
    vertexShader: /* glsl */`
      ${LIGHT_GLSL}
      uniform float uScale;
      attribute float size;
      attribute vec3 seed;
      varying float vB;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec4 mv = viewMatrix * w;
        float lit = 0.0;
        for (int i = 0; i < NL; i++) lit += length(uLC[i]) * atten(distance(uLP[i], w.xyz), uLR[i] * 0.8);
        vec3 V = normalize(cameraPosition - w.xyz);
        float sparkle = pow(max(0.0, sin(dot(V, seed) * 24.0)), 6.0);
        vB = lit * (0.25 + 1.6 * sparkle) * (1.0 - smoothstep(30.0, 130.0, -mv.z));
        gl_PointSize = clamp(size * uScale / -mv.z, 1.0, 5.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;   // 1 = visible, 0 = faded out (end of the journey)
      // values below are tuned as display brightness; the output pass re-encodes
      vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      uniform float uGlow;
      varying float vB;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(toLinear(vec3(0.93, 0.96, 1.0) * vB * smoothstep(0.5, 0.0, d)) * uFade * uGlow, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
}

// ---------------------------------------------------------------------------
// Web construction
// ---------------------------------------------------------------------------
class WebBuilder {
  constructor(rand) {
    this.rand = rand;
    this.pos = []; this.tan = []; this.shine = []; this.web = [];
    this.webId = 0; this.hub = null; this.hubR = 1;
    this.gPos = []; this.gSize = []; this.gSeed = [];
    this.nodes = [];
  }

  polyline(pts, shine) {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const t = p1.clone().sub(p0).normalize();
      this.pos.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      this.tan.push(t.x, t.y, t.z, t.x, t.y, t.z);
      this.shine.push(shine, shine);
      const r0 = this.hub ? p0.distanceTo(this.hub) / this.hubR : 0;
      const r1 = this.hub ? p1.distanceTo(this.hub) / this.hubR : 0;
      this.web.push(this.webId, Math.min(1, r0), this.webId, Math.min(1, r1));
    }
  }

  glint(p, size) {
    const r = this.rand;
    this.gPos.push(p.x, p.y, p.z);
    this.gSize.push(size);
    this.gSeed.push(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
  }

  /** a deterministic curved thread a -> b (quadratic, bowed by `bow` toward `pull`) */
  line(a, b, shine, bow = 0, pull = null, n = 0) {
    const len = a.distanceTo(b);
    const mid = a.clone().lerp(b, 0.5);
    if (bow) mid.addScaledVector(pull ? pull.clone().sub(mid).normalize() : new THREE.Vector3(0, -1, 0), len * bow);
    this.polyline(new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(n || Math.max(2, Math.min(12, Math.round(len / 1.2)))), shine);
  }

  /**
   * A defined orb web: hub, straight radial spokes out to a polygon frame,
   * a free zone, then an evenly spaced capture spiral, plus anchor threads
   * from the frame corners to fixed points in the world.
   */
  orb({ c, normal, radius, spokes = 30, spacing = 0.8, free = 2.6, sides = 7, anchors = [], bright = 1, twist = 0 }) {
    const C = new THREE.Vector3(...c);
    this.hub = C; this.hubR = radius;          // for the opening reveal (grows from the hub)
    const N = new THREE.Vector3(...normal).normalize();
    const U = new THREE.Vector3(0, 1, 0).cross(N);
    if (U.lengthSq() < 1e-4) U.set(1, 0, 0);
    U.normalize();
    const W = N.clone().cross(U).normalize();
    const at = (ang, r) => C.clone().addScaledVector(U, Math.cos(ang) * r).addScaledVector(W, Math.sin(ang) * r);

    // frame: a clean circle (each web stands on its own, no outside threads).
    // F keeps `sides` evenly spaced points on it as reference marks.
    const F = [];
    for (let k = 0; k < sides; k++) F.push(at(twist + (k / sides) * Math.PI * 2, radius));
    const ring = [];
    for (let k = 0; k <= 96; k++) ring.push(at((k / 96) * Math.PI * 2, radius));
    this.polyline(ring, bright * 1.1);

    // spokes: rays from the hub to where they meet the frame
    const dirs = [], lens = [];
    for (let i = 0; i < spokes; i++) {
      const ang = twist + (i / spokes) * Math.PI * 2;
      const d = at(ang, 1).sub(C);
      const L = radius;
      dirs.push(d); lens.push(L);
      this.line(C.clone().addScaledVector(d, 0.12), C.clone().addScaledVector(d, L), bright * 0.95, 0, null, 6);
    }

    // hub: a few tight rings
    for (let r = 0.35; r <= 1.2; r += 0.28) {
      for (let i = 0; i < spokes; i++) {
        const j = (i + 1) % spokes;
        this.line(C.clone().addScaledVector(dirs[i], r), C.clone().addScaledVector(dirs[j], r), bright * 0.6, 0, null, 1);
      }
    }

    // capture spiral: radius grows by `spacing` per turn; each piece spans two spokes
    let r = free;
    for (let step = 0; step < spokes * 200; step++) {
      const i = step % spokes, j = (i + 1) % spokes;
      const r1 = r + spacing / spokes;
      if (r1 > radius) break;
      if (r < lens[i] - 0.5 && r1 < lens[j] - 0.5) {
        const p0 = C.clone().addScaledVector(dirs[i], r), p1 = C.clone().addScaledVector(dirs[j], r1);
        this.line(p0, p1, bright * 0.7, 0.05, C, 3);       // slight inward sag between spokes
        if ((step * 7) % 5 === 0) this.glint(p0, 0.05 + ((step * 13) % 7) * 0.01);
      }
      r = r1;
    }

    // anchors: from the nearest frame corner out to fixed points
    for (const A of anchors) {
      const a = new THREE.Vector3(...A);
      let best = F[0];
      for (const f of F) if (f.distanceToSquared(a) < best.distanceToSquared(a)) best = f;
      this.line(best, a, bright * 1.2, 0.02);
    }
    for (const f of F) this.nodes.push(f);
    this.webId++;
    return { C, N, U, W, F, radius };
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('tangent', new THREE.Float32BufferAttribute(this.tan, 3));
    g.setAttribute('shine', new THREE.Float32BufferAttribute(this.shine, 1));
    g.setAttribute('web', new THREE.Float32BufferAttribute(this.web, 2));
    const lines = new THREE.LineSegments(g, lineMaterial());
    lines.frustumCulled = false;

    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(this.gPos, 3));
    gg.setAttribute('size', new THREE.Float32BufferAttribute(this.gSize, 1));
    gg.setAttribute('seed', new THREE.Float32BufferAttribute(this.gSeed, 3));
    const glints = new THREE.Points(gg, glintMaterial());
    glints.frustumCulled = false;
    return { lines, glints, segments: this.pos.length / 6 };
  }
}

// ---------------------------------------------------------------------------
// Lights: real point lights (for the chrome), visible sources, beams
// ---------------------------------------------------------------------------
function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uFade: FADE, uGlow: GLOW },
    vertexShader: /* glsl */`
      uniform float uScale;
      attribute float size; attribute float strength;
      varying float vS;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vS = strength;
        gl_PointSize = min(size * uScale / -mv.z, 900.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;   // 1 = visible, 0 = faded out (end of the journey)
      uniform float uGlow;
      // values below are tuned as display brightness; the output pass re-encodes
      vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      varying float vS;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-d * d * 260.0);
        float halo = exp(-d * d * 10.0) * 0.07 + exp(-d * d * 45.0) * 0.2;
        gl_FragColor = vec4(toLinear(vec3(0.94, 0.97, 1.0) * (core * 2.2 + halo) * vS) * uFade * uGlow, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
}

function beamMaterial(strength, length) {
  return new THREE.ShaderMaterial({
    uniforms: { uK: { value: strength }, uFade: FADE, uGlow: GLOW },
    vertexShader: /* glsl */`
      varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        vT = clamp(-position.y / LENGTH, 0.0, 1.0);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uFade;   // 1 = visible, 0 = faded out (end of the journey)
      // values below are tuned as display brightness; the output pass re-encodes
      vec3 toLinear(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      uniform float uK; uniform float uGlow;
      varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);   // soft cone edges
        float along = smoothstep(0.0, 0.06, vT) * pow(1.0 - vT, 1.6);
        gl_FragColor = vec4(toLinear(vec3(0.9, 0.94, 1.0) * uK * edge * along) * uFade * uGlow, 1.0);
      }`,
    defines: { LENGTH: length.toFixed(1) },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  });
}

function createLights(group) {
  const pos = [], size = [], strength = [], beams = [];
  for (const l of LIGHTS) {
    if (!l.far) {
      const light = new THREE.PointLight(0xf0f5ff, l.k * l.r * l.r * 0.9, 0, 2);
      light.position.set(...l.p);
      group.add(light);
    }
    pos.push(...l.p); size.push(1.4 + l.k * 2.2); strength.push(0.55 + l.k * 0.45);

    if (l.beam) {
      const len = l.len, geo = new THREE.CylinderGeometry(0.35, l.w, len, 40, 1, true);
      geo.translate(0, -len / 2, 0);
      const m = beamMaterial(0.055 * l.k, len);
      const beam = new THREE.Mesh(geo, m);
      beam.position.set(...l.p);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...l.beam).normalize());
      beam.renderOrder = 2;
      group.add(beam);
      beams.push(beam);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  g.setAttribute('strength', new THREE.Float32BufferAttribute(strength, 1));
  const glows = new THREE.Points(g, glowMaterial());
  glows.frustumCulled = false;
  glows.renderOrder = 3;
  group.add(glows);
  return { glows, beams };
}

// ---------------------------------------------------------------------------
export function createEnvironment(scene, { mobile = false, anchors = [] } = {}) {
  const group = new THREE.Group();
  const B = new WebBuilder(rng(7));

  // MIDGROUND: the spider's own orb web, in the plane its leg tips stand on.
  const tipZ = anchors.length ? anchors.reduce((s, a) => s + a.z, 0) / anchors.length : -1.2;
  const main = B.orb({
    c: [0, 0, tipZ], normal: [0, 0, 1], radius: 27, spokes: mobile ? 28 : 36, spacing: 0.8, free: 3, sides: 8,
    bright: 0.55, twist: 0.1,
    anchors: []
  });

  // Other orb webs at different depths and angles (fixed layout)
  const ORBS = [
    { c: [24, 6, -18],   normal: [-0.7, 0, 0.7],   radius: 13, spokes: 26, twist: 0.3 },
    { c: [-8, -22, -12], normal: [0, 0.9, 0.45],   radius: 10, spokes: 22, twist: 0.8 },
    { c: [-21, 5, -32],  normal: [0.65, 0.1, 0.75], radius: 15, spokes: 30, twist: 0.2, bright: 1.2 },
    { c: [16, 24, -50],  normal: [-0.2, -0.5, 1],  radius: 18, spokes: 32, twist: 0.5, bright: 1.1 },
    { c: [-36, 16, -58], normal: [0.3, -0.1, 1],   radius: 20, spokes: 34, twist: 0.1, bright: 1.2 },
    { c: [32, -16, -72], normal: [-0.4, 0.3, 1],   radius: 22, spokes: 34, twist: 0.7 },
    { c: [-54, -10, -40], normal: [1, 0, 0.3],     radius: 14, spokes: 26, twist: 0.4 },
    { c: [6, -4, -96],   normal: [0, 0, 1],        radius: 30, spokes: 40, twist: 0.0, bright: 0.9 },
    // FOREGROUND: small webs close to the lens
    { c: [-15, -5, 13],  normal: [0.3, 0, 1],      radius: 5,  spokes: 16, spacing: 0.5, free: 1, twist: 0.6, bright: 1.1 },
    { c: [15, 10, 9],    normal: [-0.35, -0.1, 1], radius: 6,  spokes: 18, spacing: 0.55, free: 1.2, twist: 0.2, bright: 1.1 }
  ];
  const webs = ORBS.map((o) => B.orb({ spacing: 1, ...o, spokes: Math.round(o.spokes * (mobile ? 0.75 : 1)) }));

  const all = [main, ...webs];
  // no threads between webs: each orb is a separate circle

  // ---- The spider's journey: across its own web, along a bridge thread to a
  // second web, across it, over another bridge to a third web. Each waypoint
  // carries the surface normal the spider stands on (its "up").
  const at = (w, a, b) => w.C.clone().addScaledVector(w.U, a).addScaledVector(w.W, b);
  const planar = (w, p) => { const d = p.clone().sub(w.C); return [d.dot(w.U), d.dot(w.W)]; };
  const edgeToward = (w, p, frac) => {           // point on web w, toward p, near its rim
    let [a, b] = planar(w, p);
    const k = (w.radius * frac) / Math.hypot(a, b);
    return [a * k, b * k];
  };
  const route = [];
  const walk = (w, pts) => { for (const [a, b] of pts) route.push({ p: at(w, a, b), n: w.N.clone() }); };
  const bridge = (from, toWeb, to) => {          // straight thread, normal turning across
    const a = route[route.length - 1].p, nA = from.N, nB = toWeb.N;
    // a leap: an arc through the air, off the web on the side the spider stands on
    const H = a.distanceTo(to.p) * 0.28;
    for (let i = 1; i < 10; i++) {
      const t = i / 10, n = nA.clone().lerp(nB, t).normalize();
      route.push({ p: a.clone().lerp(to.p, t).addScaledVector(n, H * 4 * t * (1 - t)), n });
    }
    bridges.push([a.clone(), to.p.clone()]);
  };
  const bridges = [];
  const webA = webs[0], webB = webs[3];

  // Circling: walk around web w along its round spiral threads, from angle a0
  // to a1 (radians, in the web plane) while the radius goes r0 -> r1.
  const circle = (w, a0, a1, r0, r1) => {
    const n = Math.max(6, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 12)));
    for (let i = 1; i <= n; i++) {
      const t = i / n, ang = a0 + (a1 - a0) * t, r = r0 + (r1 - r0) * t;
      walk(w, [[Math.cos(ang) * r, Math.sin(ang) * r]]);
    }
  };
  const angleOf = ([x, y]) => Math.atan2(y, x);
  const ahead = (from, to, turns) => {          // target angle at least `turns` revolutions on
    let t = to;
    while (t < from + turns * Math.PI * 2) t += Math.PI * 2;
    return t;
  };

  // 1) own web: from the hub down a spoke, then circle out round the web to the
  //    side facing web A, and out to the rim
  walk(main, [[0, 0], [0, -3.5], [0, -7]]);
  const exitMain = edgeToward(main, webA.C, 0.88);
  const m1 = ahead(-Math.PI / 2, angleOf(exitMain), 1.1);
  circle(main, -Math.PI / 2, m1, 7, 18);
  walk(main, [exitMain]);

  // 2) bridge to web A, in from the rim, one circle round it, out toward web B
  const [ea, eb] = edgeToward(webA, route[route.length - 1].p, 0.88);
  bridge(main, webA, { p: at(webA, ea, eb) });
  const rA = webA.radius * 0.55;
  const a0 = angleOf([ea, eb]);
  walk(webA, [[Math.cos(a0) * rA, Math.sin(a0) * rA]]);
  const exitA = edgeToward(webA, webB.C, 0.88);
  const a1 = ahead(a0, angleOf(exitA), 1);
  circle(webA, a0, a1, rA, rA);
  walk(webA, [exitA]);

  // 3) bridge to web B and spiral in, round and round, to its hub
  const [fa, fb] = edgeToward(webB, route[route.length - 1].p, 0.9);
  bridge(webA, webB, { p: at(webB, fa, fb) });
  const b0 = angleOf([fa, fb]);
  circle(webB, b0, b0 + Math.PI * 3, webB.radius * 0.85, 2.5);

  const built = B.build();
  group.add(built.lines, built.glints);

  // The main web's circular frame as a real steel cable.
  const cable = new THREE.MeshStandardMaterial({ color: 0xd6dade, metalness: 1, roughness: 0.22 });
  const ringPts = [];
  for (let k = 0; k < 96; k++) {
    const ang = (k / 96) * Math.PI * 2;
    ringPts.push(main.C.clone().addScaledVector(main.U, Math.cos(ang) * main.radius).addScaledVector(main.W, Math.sin(ang) * main.radius));
  }
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPts, true), 192, 0.035, 6, true), cable));


  const { glows, beams } = createLights(group);
  scene.add(group);

  return {
    group,
    segments: built.segments,
    route,                           // [{ p, n }] the spider's path over the webs
    bridges,                         // [[take-off, landing]] points of each leap between webs
    noDepth: [glows, ...beams],      // glow sprites and beams stay out of the depth-of-field depth map
    orbs: all,                       // every web: { C, N, U, W, F, radius }
    // named points for the editorial layer
    points: {
      mainHub: main.C.clone(), mainF2: main.F[2].clone(), mainF5: main.F[5].clone(),
      webAHub: webA.C.clone(), webBHub: webB.C.clone(),
      bridge1A: bridges[0][0], bridge1B: bridges[0][1], bridge1Mid: bridges[0][0].clone().lerp(bridges[0][1], 0.5),
      bridge2A: bridges[1][0], bridge2B: bridges[1][1]
    },
    revealEnd: (B.webId - 1) * 0.55 + 1.6,   // reveal value at which every web is fully drawn
    /** opening: reveal = 0..revealEnd (webs drawn in overlapping turns), ink = dark-on-white amount, glow = lights */
    setOpening(reveal, ink, glow) {
      REVEAL.value = reveal; INK.value = ink; GLOW.value = glow;
      this.setFade(FADE.value);
    },
    /** fade the whole web world: 1 = visible, 0 = gone */
    setFade(v) {
      FADE.value = v;
      const c = v * Math.min(1, Math.max(0, REVEAL.value / 1.6));   // the main web's steel rim appears with it
      cable.transparent = c < 1;
      cable.opacity = c;
      cable.depthWrite = c >= 1;
      for (const o of group.children) if (!o.isLight) o.visible = v > 0.002;
    },
    /** brighten web strands around up to 4 points: [{ p: Vector3, k: 0..1 }] */
    setHot(list) {
      const u = built.lines.material.uniforms.uHot.value;
      for (let i = 0; i < 4; i++) {
        const h = list[i];
        if (h && h.k > 0.001) u[i].set(h.p.x, h.p.y, h.p.z, h.k); else u[i].w = 0;
      }
    },
    /** keep point-sprite sizes consistent with the viewport height */
    resize(heightPx, fov) {
      const s = heightPx / (2 * Math.tan((fov / 2) * Math.PI / 180));
      glows.material.uniforms.uScale.value = s;
      built.glints.material.uniforms.uScale.value = s;
    }
  };
}
