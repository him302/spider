/**
 * Procedural chrome spider (Three.js geometry, no image textures).
 *
 * Local frame: x = right, y = up (dorsal), z = forward (head).
 * createSpider(material) -> { object, setGait(phase, amount) }
 *
 * Anatomy: lathe-built cephalothorax (with keel and eye cluster) and pointed
 * abdomen, pedicel, chelicerae with curved fangs, pedipalps and eight legs.
 * Each leg is a hierarchy of joint groups (coxa -> femur -> tibia -> tarsus)
 * so it can be posed / animated per joint.
 */
import * as THREE from 'three';

const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Tapered tube along a curve (radius varies along the length).
// ---------------------------------------------------------------------------
function taperedTube(curve, tubular, radial, radiusAt) {
  const frames = curve.computeFrenetFrames(tubular, false);
  const pos = [], nor = [], idx = [];
  const P = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    curve.getPointAt(t, P);
    const r = radiusAt(t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const v = (j / radial) * Math.PI * 2;
      const c = Math.cos(v), s = Math.sin(v);
      n.set(c * N.x + s * B.x, c * N.y + s * B.y, c * N.z + s * B.z).normalize();
      pos.push(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r);
      nor.push(n.x, n.y, n.z);
    }
  }
  for (let i = 0; i < tubular; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Straight-ish limb segment from (0,0,0) to (0,0,L), bowed in its y/x plane. */
function segmentGeometry(L, r0, r1, { bowY = 0, bowX = 0, knob = 0.22, sharp = false } = {}) {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(bowX * L, bowY * L, L * 0.5),
    new THREE.Vector3(0, 0, L)
  );
  return taperedTube(curve, sharp ? 28 : 20, 14, (t) => {
    let r = r0 + (r1 - r0) * (sharp ? Math.pow(t, 0.85) : t);
    // joint flares at both ends
    r *= 1 + knob * Math.exp(-((t / 0.07) ** 2)) + (sharp ? 0 : knob * 0.8 * Math.exp(-(((1 - t) / 0.07) ** 2)));
    return Math.max(r, 0.0015);
  });
}

function latheAlongZ(profile, segments) {
  // profile: [r, axial] from rear (axial 0) to front; lathe axis -> +z
  const g = new THREE.LatheGeometry(profile.map(([r, a]) => new THREE.Vector2(Math.max(r, 1e-4), a)), segments);
  g.rotateX(Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------------------
// Body parts
// ---------------------------------------------------------------------------
const CEPH_LEN = 1.55, CEPH_REAR = -0.7;
function cephRadius(a) { // a: 0 rear .. 1 front
  // heart/shield: round at the rear, tapering to a blunt point at the head
  const rear = Math.sqrt(Math.max(0, 1 - ((0.32 - Math.min(a, 0.32)) / 0.32) ** 2));
  const front = a < 0.32 ? 1 : 1 - Math.pow((a - 0.32) / 0.68, 1.6) * 0.78;
  return 0.72 * rear * front * (a > 0.97 ? (1 - a) / 0.03 : 1);
}

function createCephalothorax() {
  const prof = [];
  for (let i = 0; i <= 48; i++) { const a = i / 48; prof.push([cephRadius(a), a * CEPH_LEN]); }
  const g = latheAlongZ(prof, 72);
  g.translate(0, 0, CEPH_REAR);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i);
    x *= 1.08;
    y *= y > 0 ? 0.62 : 0.42;                            // domed top, flatter belly
    if (y > 0) y += 0.09 * Math.exp(-((x / 0.11) ** 2)) * Math.min(1, y * 6); // central keel
    p.setXYZ(i, x, y, p.getZ(i));
  }
  g.computeVertexNormals();
  return g;
}

const ABD_LEN = 1.85;
function createAbdomen() {
  const prof = [];
  for (let i = 0; i <= 56; i++) {
    const a = i / 56; // 0 = rear point, 1 = front (towards pedicel)
    // teardrop like the reference: full near the waist, bullet point at the rear
    const swell = Math.sin(Math.PI * Math.pow(a, 1.6));
    prof.push([0.86 * Math.pow(swell, 0.62) * (a > 0.95 ? (1 - a) / 0.05 * 0.6 + 0.4 : 1), a * ABD_LEN]);
  }
  const g = latheAlongZ(prof, 72);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i);
    const z = p.getZ(i);
    x *= 0.92;
    y *= y > 0 ? 0.78 : 0.62;
    if (y > 0) y += 0.1 * Math.exp(-((x / 0.09) ** 2)) * Math.min(1, y * 5);   // dorsal ridge
    // subtle segment grooves
    y *= 1 - 0.035 * Math.max(0, Math.cos(z * 11)) * (y > 0 ? 1 : 0);
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  g.translate(0, 0, -ABD_LEN);       // front of the abdomen at z = 0
  return g;
}

// ---------------------------------------------------------------------------
// Legs
// ---------------------------------------------------------------------------
// Joint points measured from the reference (dorsal view, 1 unit ~ 60 px of the
// 736 px poster, origin at the carapace centre): [x, y(height), z(head +)].
// Right side; the left side is mirrored. root -> joint -> knee -> mid -> tip.
// bow: sideways bend of each segment (fraction of its length, + = outward).
const LEGS = [
  { // front pair: hooks forward and in, longest sweep
    pts: [[0.42, 0.02, 0.6], [1.87, 0.45, 1.42], [3.03, 0.75, 2.0], [2.6, -0.25, 4.6], [0.9, -1.15, 7.1]],
    bow: [0, 0.1, 0.12, 0.16]
  },
  { pts: [[0.5, 0.02, 0.1], [2.7, 0.6, 0.08], [4.37, 0.95, 0.75], [3.98, -0.3, 3.7], [2.9, -1.2, 6.55]],
    bow: [0, 0.1, 0.12, 0.16] },
  { pts: [[0.46, 0.02, -0.38], [2.78, 0.65, -1.75], [4.95, 1.0, -1.33], [5.35, 0.0, 2.25], [4.12, -1.2, 4.8]],
    bow: [0, 0.1, 0.14, 0.18] },
  { // back pair: rises into a horn that curls over the abdomen
    pts: [[0.36, 0.02, -0.5], [1.6, 0.55, -2.0], [2.62, 0.9, -3.33], [1.78, 0.75, -4.55], [0.48, 0.15, -4.92]],
    bow: [0, 0.1, -0.14, -0.18],
    claw: [4.05, -0.4, -1.75]       // second scythe off the knee, sweeping out and down
  }
];
// [start, end] radius per segment: thick femurs, needle tips
const RADII = [[0.26, 0.24], [0.25, 0.2], [0.2, 0.14], [0.14, 0.005]];
// legs are drawn slightly in so the body keeps the reference's proportion
const LEG_SCALE = 0.9;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);
/** world transform of a joint at p, with local +z pointing to next */
function jointMatrix(p, next) {
  _q.setFromUnitVectors(_z, next.clone().sub(p).normalize());
  return new THREE.Matrix4().compose(p, _q, new THREE.Vector3(1, 1, 1));
}

function createLeg(def, side, material, shared, key) {
  const P = def.pts.map(([x, y, z], i) => new THREE.Vector3(side * x, y, z).multiplyScalar(i ? LEG_SCALE : 1));
  const root = new THREE.Group();
  const joints = [];
  let parent = root, parentWorld = new THREE.Matrix4();
  for (let s = 0; s < 4; s++) {
    const world = jointMatrix(P[s], P[s + 1]);
    const local = parentWorld.clone().invert().multiply(world);
    const j = new THREE.Group();
    j.rotation.order = 'YXZ';
    local.decompose(j.position, j.quaternion, j.scale);
    j.rotation.setFromQuaternion(j.quaternion, 'YXZ');
    parent.add(j);

    const L = P[s].distanceTo(P[s + 1]);
    const gk = `${key}-${s}-${side}`;
    if (!shared[gk]) {
      // bow sideways in the leg's own frame: local x after the joint rotation
      const outward = new THREE.Vector3(side, 0, 0).transformDirection(world.clone().invert());
      shared[gk] = segmentGeometry(L, RADII[s][0], RADII[s][1], {
        bowX: outward.x * def.bow[s], bowY: outward.y * def.bow[s] + (s === 1 ? 0.06 : s === 3 ? -0.05 : 0),
        sharp: s === 3,
        knob: s === 0 ? 0.1 : 0.45
      });
    }
    j.add(new THREE.Mesh(shared[gk], material));

    if (s > 0) { // joint: slim collar + a sharp spur
      const r = RADII[s][0];
      const nut = new THREE.Mesh(shared.nut, shared.jointMaterial);
      nut.scale.set(r, r, r * 0.95);
      j.add(nut);
      const spur = new THREE.Mesh(shared.spur, material);
      spur.scale.setScalar(r * (s === 2 ? 0.8 : 0.5));
      spur.position.set(0, r * 0.7, -r * 0.4);
      spur.rotation.x = -2.2;
      j.add(spur);
    }
    joints.push(j);
    parent = j;
    parentWorld = world;
  }
  // socket where the leg enters the body, so it reads as one attached piece
  const socket = new THREE.Mesh(shared.socket, shared.jointMaterial);
  socket.position.copy(P[0]);
  socket.scale.set(RADII[0][0] * 0.95, RADII[0][0] * 0.8, RADII[0][0] * 0.95);
  root.add(socket);
  const tip = new THREE.Object3D();       // marker at the needle tip (for web anchors)
  tip.position.z = P[3].distanceTo(P[4]);
  joints[3].add(tip);

  if (def.claw) { // extra scythe from the knee (child of the tibia joint so it moves with it)
    const tibia = joints[2];
    const kneeW = P[2];
    const tipW = new THREE.Vector3(side * def.claw[0], def.claw[1], def.claw[2]).multiplyScalar(LEG_SCALE);
    const inv = jointMatrix(P[2], P[3]).invert();
    const a = new THREE.Vector3(0, 0, 0);
    const d = tipW.clone().applyMatrix4(inv);
    const mid = d.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 0.35, 0));
    // bulge the claw outward (away from the body) in local space
    const out = new THREE.Vector3(side, 0, 0).transformDirection(inv);
    mid.addScaledVector(out, d.length() * 0.22);
    const curve = new THREE.QuadraticBezierCurve3(a, mid, d);
    tibia.add(new THREE.Mesh(taperedTube(curve, 30, 14, (t) => Math.max(0.003, 0.19 * Math.pow(1 - t, 0.8) * (1 + 0.25 * Math.exp(-((t / 0.08) ** 2))))), material));
  }
  return {
    root, joints, side, tip,
    base: joints.map((j) => ({ x: j.rotation.x, y: j.rotation.y }))
  };
}

// ---------------------------------------------------------------------------
// Spider
// ---------------------------------------------------------------------------
export function createSpider(material, darkMaterial = material, bodyMaterial = material, abdomenMaterial = bodyMaterial, jointMaterial = material) {
  const spider = new THREE.Group();
  const shared = {
    knuckle: new THREE.SphereGeometry(1, 24, 16),
    spur: new THREE.ConeGeometry(0.55, 2.4, 14).translate(0, 1.2, 0),
    // joint collar: a slim bevelled band, only slightly wider than the leg
    // (unit size; scaled by the leg radius at each joint)
    nut: latheAlongZ([[0.9, -0.85], [1.1, -0.45], [1.14, 0], [1.1, 0.45], [0.9, 0.85]], 28),
    socket: new THREE.SphereGeometry(1, 28, 18),
    jointMaterial
  };

  // Cephalothorax
  const ceph = new THREE.Mesh(createCephalothorax(), bodyMaterial);
  spider.add(ceph);

  // Eye cluster on the front of the carapace
  const eyeGeo = new THREE.SphereGeometry(1, 16, 12);
  const eyes = [[0.07, 0.9, 0.06], [0.16, 0.86, 0.05], [0.11, 0.82, 0.04], [0.21, 0.8, 0.036]];
  for (const [ex, a, r] of eyes) for (const s of [-1, 1]) {
    const z = CEPH_REAR + a * CEPH_LEN;
    const top = cephRadius(a) * 0.62 * Math.sqrt(Math.max(0, 1 - (ex / (cephRadius(a) * 1.08)) ** 2));
    const e = new THREE.Mesh(eyeGeo, darkMaterial);
    e.scale.setScalar(r);
    e.position.set(s * ex, top + 0.06 * Math.exp(-((ex / 0.11) ** 2)) + r * 0.2, z);
    spider.add(e);
  }

  // Pedicel + abdomen
  const pedicel = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.26, 20), material);
  pedicel.rotation.x = Math.PI / 2;
  pedicel.position.set(0, 0.04, CEPH_REAR - 0.05);
  spider.add(pedicel);

  const abdomen = new THREE.Mesh(createAbdomen(), abdomenMaterial);
  abdomen.position.set(0, 0.1, CEPH_REAR - 0.08);
  abdomen.rotation.x = -8 * DEG;             // slightly raised rear
  abdomen.scale.setScalar(1.12);
  spider.add(abdomen);

  // Chelicerae with curved fangs
  for (const s of [-1, 1]) {
    const base = new THREE.Vector3(s * 0.13, -0.03, CEPH_REAR + CEPH_LEN * 0.9);
    const chel = new THREE.QuadraticBezierCurve3(
      base, base.clone().add(new THREE.Vector3(s * 0.08, -0.02, 0.34)), base.clone().add(new THREE.Vector3(s * 0.06, -0.2, 0.62))
    );
    spider.add(new THREE.Mesh(taperedTube(chel, 18, 16, (t) => 0.15 - 0.05 * t), bodyMaterial));
    const tip = chel.getPoint(1);
    const fang = new THREE.CubicBezierCurve3(
      tip,
      tip.clone().add(new THREE.Vector3(s * 0.06, -0.08, 0.3)),
      tip.clone().add(new THREE.Vector3(-s * 0.02, -0.2, 0.55)),
      tip.clone().add(new THREE.Vector3(-s * 0.12, -0.3, 0.62))
    );
    spider.add(new THREE.Mesh(taperedTube(fang, 24, 12, (t) => Math.max(0.002, 0.085 * Math.pow(1 - t, 0.9))), material));
  }

  // Pedipalps: short three-segment limbs beside the chelicerae
  for (const s of [-1, 1]) {
    const root = new THREE.Group();
    root.position.set(s * 0.27, -0.05, CEPH_REAR + CEPH_LEN * 0.84);
    root.rotation.order = 'YXZ';
    root.rotation.set(-10 * DEG, s * 16 * DEG, 0);
    let parent = root;
    const lens = [0.42, 0.45, 0.6], pitches = [-14, 18, 30];
    for (let i = 0; i < 3; i++) {
      const j = new THREE.Group();
      j.rotation.order = 'YXZ';
      if (i > 0) j.position.z = lens[i - 1];
      j.rotation.x = pitches[i] * DEG;
      j.rotation.y = -s * 10 * DEG;
      j.add(new THREE.Mesh(segmentGeometry(lens[i], 0.06 - i * 0.01, 0.05 - i * 0.012, { knob: 0.2, sharp: i === 2 }), material));
      if (i > 0) {
        const k = new THREE.Mesh(shared.knuckle, material);
        k.scale.setScalar(0.064 - i * 0.008);
        j.add(k);
      }
      parent.add(j);
      parent = j;
    }
    spider.add(root);
  }

  // Legs
  const legs = [];
  LEGS.forEach((def, index) => {
    for (const side of [1, -1]) {
      const leg = createLeg(def, side, material, shared, index);
      leg.index = index;
      spider.add(leg.root);
      legs.push(leg);
    }
  });

  /**
   * Scroll-driven gait (alternating tetrapod pattern). amount 0 = rest pose.
   * pose (for jumps):
   *  - crouch: knees rise as the body sinks (anticipation / landing impact);
   *  - tuck:   legs fold in toward the body in the air (negative = reach out).
   */
  function setGait(phase, amount, { crouch = 0, tuck = 0 } = {}) {
    for (const leg of legs) {
      const ph = phase + (((leg.index + (leg.side > 0 ? 0 : 1)) % 2) * Math.PI);
      const lift = Math.max(0, Math.sin(ph));
      const [coxa, femur, tibia] = leg.joints;
      // front legs fold forward, back legs fold back, toward the body axis
      const fold = (leg.index < 2 ? 1 : -1) * leg.side;
      coxa.rotation.y = leg.base[0].y + leg.side * amount * 0.16 * Math.cos(ph) + fold * tuck * 0.22;
      femur.rotation.x = leg.base[1].x - amount * 0.32 * lift - crouch * 0.3 - tuck * 0.55;
      tibia.rotation.x = leg.base[2].x + amount * 0.12 * lift + crouch * 0.22 + tuck * 0.75;
    }
  }

  return { object: spider, setGait, tips: legs.map((l) => l.tip) };
}
