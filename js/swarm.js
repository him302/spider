/**
 * The swarm: as the paper splits, a thousand small chrome spiders pour out of
 * the tear, run across the whole screen, mill about for a moment, then scatter
 * off the edges and leave the hero spider alone.
 *
 * One InstancedMesh (a single draw call). Each spider is a tiny merged body +
 * 8 two-part legs; the legs swing in an alternating gait in the vertex shader.
 * Lives in the paper's pixel space (1 unit = 1 CSS px, origin at screen centre).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeIn = (t) => { t = clamp01(t); return t * t; };

function tag(geo, leg, hip) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aLeg', new THREE.Float32BufferAttribute(new Float32Array(n).fill(leg), 1));
  const h = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { h[i * 2] = hip.x; h[i * 2 + 1] = hip.y; }
  geo.setAttribute('aHip', new THREE.Float32BufferAttribute(h, 2));
  geo.deleteAttribute('uv');
  return geo;
}

function blob(sx, sy, sz, y) {
  const g = new THREE.SphereGeometry(1, 9, 6);
  g.scale(sx, sy, sz); g.translate(0, y, sz * 0.4);
  return tag(g, -1, new THREE.Vector2());
}

const UP = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, leg, hip) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r * 0.75, r, d.length(), 5, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return tag(g, leg, hip);
}

/** one spider, body length ~1, facing +y */
function spiderGeometry() {
  const parts = [
    blob(0.30, 0.40, 0.22, -0.36),           // abdomen
    blob(0.22, 0.24, 0.15, 0.1),             // cephalothorax
    blob(0.11, 0.09, 0.08, 0.32)             // head
  ];
  const deg = [58, 22, -16, -52];            // leg directions, from sideways
  for (let s = 0; s < 2; s++) {
    const side = s === 0 ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const leg = s * 4 + i;
      const hip = new THREE.Vector3(side * 0.13, 0.2 - i * 0.07, 0.12);
      const a = deg[i] * Math.PI / 180;
      const dir = new THREE.Vector2(Math.cos(a) * side, Math.sin(a));
      const knee = new THREE.Vector3(hip.x + dir.x * 0.42, hip.y + dir.y * 0.42, 0.32);
      const bend = a + (i < 2 ? 0.35 : -0.35);     // front legs reach forward, back legs back
      const foot = new THREE.Vector3(knee.x + Math.cos(bend) * side * 0.55, knee.y + Math.sin(bend) * 0.55, 0);
      const h2 = new THREE.Vector2(hip.x, hip.y);
      parts.push(rod(hip, knee, 0.045, leg, h2), rod(knee, foot, 0.032, leg, h2));
    }
  }
  return mergeGeometries(parts);
}

const vert = /* glsl */`
  attribute float aLeg;
  attribute vec2 aHip;
  attribute vec4 iPose;     // x, y, heading, size (px)
  attribute vec2 iGait;     // phase, amount
  varying vec3 vN;
  varying float vLeg;
  vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
  void main() {
    vec3 p = position;
    vec3 n = normal;
    if (aLeg >= 0.0) {
      // alternating tetrapod: L1 R2 L3 R4 swing together against the other four
      float grp = mod(aLeg + floor(aLeg / 4.0), 2.0);
      float ph = iGait.x + grp * 3.14159;
      float sw = sin(ph) * 0.32 * iGait.y;
      vec2 d = p.xy - aHip;
      p.xy = aHip + rot(d, sw);
      p.z += max(0.0, cos(ph)) * 0.12 * iGait.y * length(d);
      n.xy = rot(n.xy, sw);
    }
    float a = iPose.z;
    p.xy = rot(p.xy, a);
    n.xy = rot(n.xy, a);
    vec3 w = vec3(iPose.xy + p.xy * iPose.w, 1.5 + p.z * iPose.w);
    vN = normalize(n);
    vLeg = aLeg;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }
`;

const frag = /* glsl */`
  varying vec3 vN;
  varying float vLeg;
  void main() {
    vec3 n = normalize(vN);
    vec3 l = normalize(vec3(-0.45, 0.55, 0.7));
    vec3 v = vec3(0.0, 0.0, 1.0);
    // chrome: dark body, a bright horizon band and a hard specular
    float horizon = smoothstep(-0.15, 0.35, n.y) * (1.0 - smoothstep(0.55, 0.95, n.z));
    float spec = pow(max(dot(reflect(-l, n), v), 0.0), 28.0);
    float rim = pow(1.0 - max(n.z, 0.0), 3.0);
    float diff = max(dot(n, l), 0.0);
    vec3 col = vec3(0.10, 0.11, 0.12) + vec3(0.30, 0.32, 0.35) * diff
             + vec3(0.75, 0.78, 0.82) * horizon * 0.8
             + vec3(1.0) * spec * 1.4 + vec3(0.55, 0.58, 0.62) * rim * 0.7;
    if (vLeg >= 0.0) col = col * 0.9 + 0.12;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSwarm(count = 1000, seed = 7) {
  const geo = spiderGeometry();
  const inst = new THREE.InstancedBufferGeometry();
  inst.index = geo.index;
  for (const k of Object.keys(geo.attributes)) inst.setAttribute(k, geo.attributes[k]);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const gait = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  inst.setAttribute('iPose', pose);
  inst.setAttribute('iGait', gait);
  inst.instanceCount = count;

  const mesh = new THREE.Mesh(inst, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;

  let s = seed;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const bugs = Array.from({ length: count }, () => ({
    r: [rand(), rand(), rand(), rand(), rand(), rand(), rand(), rand()]
  }));
  let plan = null;

  /** lay out paths for a W x H screen, all pouring out of the tear at C */
  function layout(W, H, C, mobile) {
    const reach = Math.hypot(W, H) * 0.75;
    plan = bugs.map((b, i) => {
      const r = b.r;
      // targets spread over the whole screen (stratified so it really fills)
      const gx = (i % 40 + r[0]) / 40, gy = (Math.floor(i / 40) % 25 + r[1]) / 25;
      const tx = (gx - 0.5) * W * 1.04, ty = (gy - 0.5) * H * 1.04;
      const a0 = r[2] * Math.PI * 2;
      const sx = C.x + Math.cos(a0) * 30 * r[3], sy = C.y + Math.sin(a0) * 30 * r[3];
      // leave away from the tear, a little fanned
      let lx = tx - C.x, ly = ty - C.y;
      const ll = Math.hypot(lx, ly) || 1;
      const fan = (r[5] - 0.5) * 0.7;
      const lc = Math.cos(fan), ls = Math.sin(fan);
      const ux = (lx / ll) * lc - (ly / ll) * ls, uy = (lx / ll) * ls + (ly / ll) * lc;
      return {
        sx, sy, tx, ty, ux, uy,
        spawn: r[4] * 0.55 + Math.min(1, Math.hypot(tx - C.x, ty - C.y) / reach) * 0.15,
        run: 0.45 + r[6] * 0.35,
        leave: 1.25 + r[7] * 0.4 + (1 - Math.min(1, ll / reach)) * 0.1,
        size: (mobile ? 11 : 24) + r[3] * (mobile ? 9 : 20),
        wob: r[5] * 6.28
      };
    });
  }

  /** t: seconds since the sheet split */
  function update(t) {
    const P = pose.array, Gt = gait.array;
    let any = false;
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      const k = (t - p.spawn) / p.run;
      let x, y, head, size = p.size, amt;
      if (k <= 0) { P[i * 4 + 3] = 0; continue; }          // not out yet
      if (t < p.leave) {
        const e = easeOut(k);
        // run out to the spot, then mill about it
        const mill = Math.max(0, t - p.spawn - p.run);
        x = p.sx + (p.tx - p.sx) * e + Math.sin(mill * 2.1 + p.wob) * 10 * clamp01(mill * 2);
        y = p.sy + (p.ty - p.sy) * e + Math.cos(mill * 1.7 + p.wob) * 10 * clamp01(mill * 2);
        head = Math.atan2(p.ty - p.sy, p.tx - p.sx) - Math.PI / 2 + Math.sin(mill * 3 + p.wob) * 0.4 * clamp01(mill * 2);
        amt = k < 1 ? 1 : 0.55;
        size *= Math.min(1, 0.35 + k * 1.6);                  // grow as they climb out of the tear
      } else {
        // scatter: accelerate off the screen
        const q = t - p.leave;
        const d = easeIn(q / 0.6) * 2600;
        const e = easeOut(k);
        x = p.sx + (p.tx - p.sx) * e + p.ux * d;
        y = p.sy + (p.ty - p.sy) * e + p.uy * d;
        head = Math.atan2(p.uy, p.ux) - Math.PI / 2;
        amt = 1;
        if (q > 0.7) { P[i * 4 + 3] = 0; continue; }
      }
      any = true;
      P[i * 4] = x; P[i * 4 + 1] = y; P[i * 4 + 2] = head; P[i * 4 + 3] = size;
      Gt[i * 2] = t * 26 + p.wob; Gt[i * 2 + 1] = amt;
    }
    pose.needsUpdate = true;
    gait.needsUpdate = true;
    mesh.visible = any;
  }

  return { mesh, layout, update, get ready() { return !!plan; }, dispose() { inst.dispose(); geo.dispose(); mesh.material.dispose(); } };
}
