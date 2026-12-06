/**
 * Opening: the chrome spider tears through a sheet of white paper.
 *
 * The sheet is drawn by WebGL on top of the 3D scene, in its own small scene
 * (1 unit = 1 CSS pixel, origin at the screen centre). It is cut in advance into
 * irregular pieces along jagged tear lines that radiate from the spider; while
 * the sheet is intact the pieces tile it seamlessly.
 *
 * Timeline (seconds):
 *   0.0  blank sheet; the spider's shadow starts to show through
 *   0.5  the legs press: bulges and tension lines at the leg tips, shadow sharpens
 *   1.5  cracks run out from the body along the tear lines
 *   2.25 the sheet splits: pieces fold back and curl at the screen edges, inner
 *        shards break away and fly out; the scene behind is revealed
 *   2.3  a swarm of 1000 small spiders pours out of the tear and fills the screen
 *   ~4.0 the last piece is gone; the swarm scatters off the edges (~4.7)
 */
import * as THREE from 'three';
import { createSwarm } from './swarm.js';

const T_PRESS = 0.5, T_CRACK = 1.5, T_SPLIT = 2.25, T_END = 4.75;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeIn = (t) => { t = clamp01(t); return t * t * t; };

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const BULGE_GLSL = /* glsl */`
  uniform vec3 uPress[9];   // xy: pressure point (px), z: strength. 0-7 legs, 8 body
  uniform float uBulge;
  float bulge(vec2 p) {
    float z = 0.0;
    for (int i = 0; i < 9; i++) {
      vec3 q = uPress[i];
      float s = i == 8 ? 170.0 : 30.0, a = i == 8 ? 26.0 : 13.0;
      vec2 d = p - q.xy;
      z += q.z * a * exp(-dot(d, d) / (s * s));
    }
    return z * uBulge;
  }
`;

const PAPER_VERT = /* glsl */`
  ${BULGE_GLSL}
  uniform vec2 uC;          // tear centre
  uniform vec2 uDir;        // this piece: outward direction
  uniform float uHinge;     // distance from the centre to its fold line
  uniform float uAngle;     // fold angle
  uniform float uCurl;      // extra bend toward the free edge
  uniform vec3 uOffset;     // fly-away
  uniform float uThick;
  attribute float wall;     // 0: paper face, 1: back of the cut edge (thickness)
  varying vec2 vP; varying vec3 vW; varying float vWall; varying float vFold;
  void main() {
    vec2 p = position.xy;
    vP = p; vWall = wall;
    float zb = bulge(p) - uThick * wall;
    vec2 rel = p - uC, perp = vec2(-uDir.y, uDir.x);
    float s = dot(rel, uDir), a = dot(rel, perp);
    float u = uHinge - s;                               // distance in from the fold line
    float phi = u > 0.0 ? uAngle * (1.0 + uCurl * u / 420.0) : 0.0;
    float xp = -u, zp = zb;
    float xr = xp * cos(phi) + zp * sin(phi);
    float zr = -xp * sin(phi) + zp * cos(phi);
    vec3 w = vec3(uC + uDir * (uHinge + xr) + perp * a, zr) + uOffset;
    vW = w; vFold = clamp(uAngle / 1.2, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;

const PAPER_FRAG = /* glsl */`
  uniform sampler2D uMask;  // the spider, seen from behind the sheet (white on black)
  uniform vec2 uView;
  uniform float uShadow, uBlur, uTension;
  uniform vec3 uPress[9];
  varying vec2 vP; varying vec3 vW; varying float vWall; varying float vFold;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
    n *= sign(dot(n, cameraPosition - vW) + 1e-6);      // light the side we see
    // paper: warm white with soft fibres and grain
    float fib = noise(vP * 0.06) * 0.45 + noise(vP * vec2(0.5, 0.12)) * 0.3 + noise(vP * 1.4) * 0.25;
    vec3 base = vec3(0.953, 0.945, 0.925) * (0.97 + 0.045 * fib);
    if (!gl_FrontFacing) base *= 0.94;                  // the underside is a touch duller
    if (vWall > 0.5) base = vec3(0.80, 0.79, 0.76) * (0.9 + 0.2 * noise(vP * 0.9));  // torn edge
    // a soft studio light from the upper left; a flat sheet keeps its base colour
    vec3 L = normalize(vec3(-0.45, 0.55, 0.7));
    float dif = max(dot(n, L), 0.0) / L.z;
    vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, H), 0.0), 40.0) * 0.06;
    vec3 col = base * mix(0.62, 1.0, clamp(dif, 0.0, 1.25)) + spec;
    // the spider's shadow through the sheet (front face, fades as a piece folds)
    vec2 uv = vP / uView + 0.5;
    vec2 o = uBlur / uView;
    float m = texture2D(uMask, uv).r * 0.28;
    m += (texture2D(uMask, uv + vec2(o.x, 0)).r + texture2D(uMask, uv - vec2(o.x, 0)).r
        + texture2D(uMask, uv + vec2(0, o.y)).r + texture2D(uMask, uv - vec2(0, o.y)).r) * 0.12;
    m += (texture2D(uMask, uv + o).r + texture2D(uMask, uv - o).r
        + texture2D(uMask, uv + vec2(o.x, -o.y)).r + texture2D(uMask, uv + vec2(-o.x, o.y)).r) * 0.06;
    float front = gl_FrontFacing ? 1.0 : 0.0;
    col *= 1.0 - uShadow * m * (1.0 - vFold) * front * (1.0 - vWall);
    // tension lines radiating from the pressing leg tips
    float t = 0.0;
    for (int i = 0; i < 8; i++) {
      vec2 d = vP - uPress[i].xy;
      float r = length(d), ang = atan(d.y, d.x);
      t += uPress[i].z * exp(-r / 85.0) * smoothstep(6.0, 26.0, r)
         * pow(abs(sin(ang * 11.0 + noise(d * 0.05) * 2.0)), 30.0);
    }
    col *= 1.0 - uTension * min(t, 1.0) * 0.16;
    gl_FragColor = vec4(col, 1.0);
  }`;

const CRACK_VERT = /* glsl */`
  ${BULGE_GLSL}
  attribute float rad;
  varying float vRad;
  void main() {
    vRad = rad;
    vec3 p = vec3(position.xy, bulge(position.xy) + 0.6);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const CRACK_FRAG = /* glsl */`
  uniform float uCrackR, uCrackA;
  varying float vRad;
  void main() {
    if (vRad > uCrackR) discard;
    float tip = smoothstep(uCrackR, uCrackR - 60.0, vRad);   // cracks thin out at their running tip
    gl_FragColor = vec4(vec3(0.22, 0.21, 0.2), uCrackA * (0.35 + 0.65 * tip));
  }`;

// ---------------------------------------------------------------------------
// Tear pattern
// ---------------------------------------------------------------------------
/** jagged line from the centre outward; points carry their distance from the centre */
function crackLine(C, angle, maxR, rand) {
  const pts = [C.clone()];
  let r = 0, j = 0, a = angle;
  while (r < maxR) {
    const step = 9 + rand() * 9;
    r += step;
    a += (rand() - 0.5) * 0.05;                       // slow organic drift
    j += (rand() - 0.5) * step * 0.95;                // jagged side-to-side
    if (rand() < 0.06) j += (rand() - 0.5) * step * 3; // the odd sharp kink
    const lim = 0.12 * r + 2;
    j = Math.max(-lim, Math.min(lim, j * 0.9));
    const d = new THREE.Vector2(Math.cos(a), Math.sin(a)), perp = new THREE.Vector2(-d.y, d.x);
    pts.push(C.clone().addScaledVector(d, r).addScaledVector(perp, j));
  }
  return pts;
}
const nearestIndex = (pts, C, r) => {
  let best = 1, bd = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.abs(pts[i].distanceTo(C) - r);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
};
/** jagged arc around C from point A to point B (exclusive) */
function crossArc(C, A, B, rand) {
  const a0 = Math.atan2(A.y - C.y, A.x - C.x);
  let a1 = Math.atan2(B.y - C.y, B.x - C.x);
  while (a1 < a0) a1 += Math.PI * 2;
  const r0 = A.distanceTo(C), r1 = B.distanceTo(C);
  const len = (a1 - a0) * (r0 + r1) / 2;
  const n = Math.max(3, Math.round(len / 12));
  const out = [];
  let j = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    j = (j + (rand() - 0.5) * 9) * 0.8;
    const r = r0 + (r1 - r0) * t + j + Math.sin(t * Math.PI) * (r0 + r1) * 0.04;
    const a = a0 + (a1 - a0) * t;
    out.push(new THREE.Vector2(C.x + Math.cos(a) * r, C.y + Math.sin(a) * r));
  }
  return out;
}
function boundaryArc(C, A, B, R) {
  const a0 = Math.atan2(A.y - C.y, A.x - C.x);
  let a1 = Math.atan2(B.y - C.y, B.x - C.x);
  while (a1 < a0) a1 += Math.PI * 2;
  const n = Math.max(2, Math.ceil((a1 - a0) / 0.12));
  const out = [];
  for (let i = 1; i < n; i++) {
    const a = a0 + (a1 - a0) * (i / n);
    out.push(new THREE.Vector2(C.x + Math.cos(a) * R, C.y + Math.sin(a) * R));
  }
  return out;
}

/** triangulate a polygon, subdivide evenly (so pieces can bend), add the cut-edge wall */
function pieceGeometry(contour, n) {
  const clean = contour.filter((p, i) => i === 0 || p.distanceToSquared(contour[i - 1]) > 0.01);
  const faces = THREE.ShapeUtils.triangulateShape(clean, []);
  const pos = [], wall = [];
  const v = (x, y, w) => { pos.push(x, y, 0); wall.push(w); };
  for (const [ia, ib, ic] of faces) {
    const A = clean[ia], B = clean[ib], Cc = clean[ic];
    const P = (i, j) => [A.x + (B.x - A.x) * i / n + (Cc.x - A.x) * j / n, A.y + (B.y - A.y) * i / n + (Cc.y - A.y) * j / n];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - i; j++) {
        const p0 = P(i, j), p1 = P(i + 1, j), p2 = P(i, j + 1);
        v(...p0, 0); v(...p1, 0); v(...p2, 0);
        if (i + j < n - 1) { const p3 = P(i + 1, j + 1); v(...p1, 0); v(...p3, 0); v(...p2, 0); }
      }
    }
  }
  for (let k = 0; k < clean.length; k++) {        // paper thickness along the torn edge
    const a = clean[k], b = clean[(k + 1) % clean.length];
    v(a.x, a.y, 0); v(b.x, b.y, 0); v(b.x, b.y, 1);
    v(a.x, a.y, 0); v(b.x, b.y, 1); v(a.x, a.y, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('wall', new THREE.Float32BufferAttribute(wall, 1));
  return g;
}

/** a crack drawn as a thin ribbon; `rad` = distance from the tear centre (for growth) */
function crackGeometry(lines, C, width) {
  const pos = [], rad = [];
  for (const pts of lines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = b.clone().sub(a).normalize(), nx = -d.y * width, ny = d.x * width;
      const ra = a.distanceTo(C), rb = b.distanceTo(C);
      const q = [[a.x + nx, a.y + ny, ra], [a.x - nx, a.y - ny, ra], [b.x + nx, b.y + ny, rb], [b.x - nx, b.y - ny, rb]];
      for (const k of [0, 1, 2, 1, 3, 2]) { pos.push(q[k][0], q[k][1], 0); rad.push(q[k][2]); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('rad', new THREE.Float32BufferAttribute(rad, 1));
  return g;
}

// ---------------------------------------------------------------------------
export function createPaperTear({ mobile = false } = {}) {
  const swarm = createSwarm(1000);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
  const G = {                                       // uniforms shared by every piece
    uPress: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) },
    uBulge: { value: 0 },
    uC: { value: new THREE.Vector2() },
    uThick: { value: 1.4 },
    uMask: { value: null },
    uView: { value: new THREE.Vector2(1, 1) },
    uShadow: { value: 0 },
    uBlur: { value: 16 },
    uTension: { value: 0 }
  };
  const crackU = { uCrackR: { value: 0 }, uCrackA: { value: 0 } };
  let pieces = [], backing = null, cracks = null, W = 1, H = 1, maxScreenR = 1, built = false;
  let t0 = -1;

  function clear() {
    for (const o of [...scene.children]) { if (o === swarm.mesh) continue; scene.remove(o); o.geometry?.dispose(); o.material?.dispose(); }
    pieces = [];
  }

  function build(w, h, centre) {
    clear();
    W = w; H = h;
    camera.aspect = W / H;
    camera.position.set(0, 0, (H / 2) / Math.tan(15 * Math.PI / 180));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    G.uView.value.set(W, H);
    const C = centre.clone();
    G.uC.value.copy(C);
    maxScreenR = Math.hypot(W / 2 + Math.abs(C.x), H / 2 + Math.abs(C.y));
    const maxR = maxScreenR * 1.12;
    const rand = rng(20261206);

    // radial tear lines
    const N = W < 700 ? 6 : 7;
    const rot = rand() * Math.PI * 2;
    const angles = Array.from({ length: N }, (_, i) => rot + (i / N) * Math.PI * 2 + (rand() - 0.5) * 0.4 * (Math.PI * 2 / N));
    const lines = angles.map((a) => crackLine(C, a, maxR, rand));
    const crackDraw = [...lines];

    for (let i = 0; i < N; i++) {
      const L1 = lines[i], L2 = lines[(i + 1) % N];
      const midA = angles[i] + (((angles[(i + 1) % N] - angles[i]) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / 2;
      const dir = new THREE.Vector2(Math.cos(midA), Math.sin(midA));
      const bound = boundaryArc(C, L1[L1.length - 1], L2[L2.length - 1], maxR * 1.02);
      const split = rand() < 0.8;
      const polys = [];
      if (split) {
        // a cross tear splits the wedge into an inner shard and an outer flap
        const rc = maxScreenR * (0.24 + rand() * 0.26);
        const k1 = nearestIndex(L1, C, rc), k2 = nearestIndex(L2, C, rc * (0.85 + rand() * 0.3));
        const arc = crossArc(C, L1[k1], L2[k2], rand);
        crackDraw.push([L1[k1], ...arc, L2[k2]]);
        polys.push({ kind: 'inner', pts: [...L1.slice(0, k1 + 1), ...arc, ...L2.slice(1, k2 + 1).reverse()] });
        polys.push({ kind: 'outer', pts: [...L1.slice(k1), ...bound, ...L2.slice(k2).reverse(), ...[...arc].reverse()] });
      } else {
        polys.push({ kind: 'outer', pts: [...L1, ...bound, ...L2.slice(1).reverse()] });
      }
      for (const { kind, pts } of polys) {
        // fold line: outer flaps hinge at the screen edge, inner shards at their own outer edge
        let maxS = 0;
        for (const p of pts) maxS = Math.max(maxS, p.clone().sub(C).dot(dir));
        let hinge = maxS;
        if (kind === 'outer') {
          const tx = dir.x ? ((dir.x > 0 ? W / 2 : -W / 2) - C.x) / dir.x : Infinity;
          const ty = dir.y ? ((dir.y > 0 ? H / 2 : -H / 2) - C.y) / dir.y : Infinity;
          hinge = Math.min(maxS, Math.min(tx, ty) * (0.9 + rand() * 0.08));
        }
        const mat = new THREE.ShaderMaterial({
          uniforms: {
            ...G,
            uDir: { value: dir.clone() }, uHinge: { value: hinge }, uAngle: { value: 0 },
            uCurl: { value: kind === 'outer' ? 0.5 + rand() * 0.5 : 0.25 }, uOffset: { value: new THREE.Vector3() }
          },
          vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG, side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(pieceGeometry(pts, kind === 'outer' ? 7 : 5), mat);
        mesh.frustumCulled = false;
        scene.add(mesh);
        const inner = kind === 'inner';
        pieces.push({
          mesh, dir, inner,
          start: T_SPLIT + (inner ? rand() * 0.12 : 0.12 + rand() * 0.22),
          dur: inner ? 0.85 + rand() * 0.25 : 1.15 + rand() * 0.3,
          angle: inner ? 2.2 + rand() * 1.4 : 2.6 + rand() * 0.4,
          fly: inner ? 0.75 + rand() * 0.4 : 0.25 + rand() * 0.2,
          lift: inner ? 0.25 + rand() * 0.2 : 0.05,
          twist: (rand() - 0.5) * 0.6
        });
      }
    }

    // a seamless backing sheet under the pieces until the split (hides hairline seams)
    const bmat = new THREE.ShaderMaterial({
      uniforms: { ...G, uDir: { value: new THREE.Vector2(1, 0) }, uHinge: { value: 1e6 }, uAngle: { value: 0 }, uCurl: { value: 0 }, uOffset: { value: new THREE.Vector3(0, 0, -0.5) } },
      vertexShader: PAPER_VERT, fragmentShader: PAPER_FRAG
    });
    const bg = new THREE.PlaneGeometry(W * 1.2, H * 1.2, 96, 60);
    bg.setAttribute('wall', new THREE.Float32BufferAttribute(new Float32Array(bg.attributes.position.count), 1));
    backing = new THREE.Mesh(bg, bmat);
    backing.frustumCulled = false;
    backing.renderOrder = -1;
    scene.add(backing);

    cracks = new THREE.Mesh(crackGeometry(crackDraw, C, 0.9), new THREE.ShaderMaterial({
      uniforms: { ...G, ...crackU }, vertexShader: CRACK_VERT, fragmentShader: CRACK_FRAG,
      transparent: true, depthWrite: false
    }));
    cracks.frustumCulled = false;
    cracks.renderOrder = 2;
    scene.add(cracks);
    swarm.layout(W, H, C, mobile);
    if (!swarm.mesh.parent) scene.add(swarm.mesh);
    built = true;
  }

  const shards = new THREE.Vector3();
  return {
    get active() { return t0 >= 0 && (performance.now() - t0) / 1000 < T_END; },
    get started() { return t0 >= 0; },
    /** seconds since the start */
    time(now = performance.now()) { return t0 < 0 ? 0 : (now - t0) / 1000; },
    start() { t0 = performance.now(); },
    /** the mask is only needed while the sheet is (mostly) whole */
    get wantsMask() { return this.time() < T_SPLIT + 0.6; },
    /** how far the camera has come in (0 = held back behind the paper, 1 = hero) */
    intro(now) {
      const t = this.time(now);
      return 0.22 * smooth((t - T_PRESS) / 1.4) + 0.78 * smooth((t - T_SPLIT) / 1.7);
    },
    /** exposure of the scene behind: dim until the sheet opens */
    exposure(now) { return 0.25 + 0.75 * smooth((this.time(now) - T_SPLIT) / 1.2); },

    /**
     * Advance and draw over the current frame.
     * centre: spider body on screen (px from the centre, y up); tips: 8 leg tips (same)
     */
    render(renderer, { mask, centre, tips, width, height }) {
      if (!built || Math.abs(width - W) > 1 || Math.abs(height - H) > 1) {
        if (!built || this.time() < T_SPLIT) build(width, height, centre);
      }
      const t = this.time();
      G.uMask.value = mask;

      // shadow and pressure
      const press = smooth((t - T_PRESS) / 1.0);
      G.uShadow.value = 0.26 * smooth(t / 0.9) + 0.34 * press;
      G.uBlur.value = 22 - 14 * press;
      const release = smooth((t - T_SPLIT) / 0.25);      // the tension lets go as it splits
      G.uBulge.value = press * (1 - release);
      G.uTension.value = press * (1 - release);
      for (let i = 0; i < 8; i++) {
        const tip = tips[i];
        const beat = 0.65 + 0.35 * Math.sin(t * 7.5 + i * 1.7);         // legs push in turn
        const on = smooth((t - T_PRESS - (i % 4) * 0.12) / 0.5);
        if (tip) G.uPress.value[i].set(tip.x, tip.y, on * beat);
        else G.uPress.value[i].z = 0;
      }
      G.uPress.value[8].set(centre.x, centre.y, press * (0.8 + 0.2 * Math.sin(t * 5)));

      // cracks run out from the body
      crackU.uCrackR.value = maxScreenR * 1.15 * easeIn((t - T_CRACK) / (T_SPLIT - T_CRACK) * 0.9 + 0.1 * smooth((t - T_CRACK) / 0.2));
      crackU.uCrackA.value = smooth((t - T_CRACK) / 0.15) * (1 - smooth((t - T_SPLIT) / 0.15));
      cracks.visible = t > T_CRACK && t < T_SPLIT + 0.2;
      backing.visible = t < T_SPLIT;

      // the pieces fold back, curl, and leave
      for (const p of pieces) {
        const k = clamp01((t - p.start) / p.dur);
        const u = p.mesh.material.uniforms;
        const fold = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;   // ease in-out
        u.uAngle.value = p.angle * fold;
        const go = easeIn(k);
        shards.set(p.dir.x, p.dir.y, 0).multiplyScalar(go * p.fly * maxScreenR * 1.4);
        shards.z = Math.sin(Math.min(1, k * 1.4) * Math.PI) * p.lift * H * 0.6;
        // a little sideways skid so pieces don't move in lockstep
        shards.x += -p.dir.y * p.twist * go * 120;
        shards.y += p.dir.x * p.twist * go * 120;
        u.uOffset.value.copy(shards);
        p.mesh.visible = k < 1;
      }

      // the swarm pours out once the sheet splits
      swarm.update(t - T_SPLIT);

      const auto = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = auto;
    },
    dispose() { clear(); swarm.dispose(); }
  };
}
