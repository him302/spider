/**
 * Experimental editorial layer over the spider journey.
 *
 * - Fixed HTML/CSS overlay: thin glass frames, type, corner labels.
 * - One full-screen SVG: connector lines (solid / dashed / dotted), nodes,
 *   plus signs and coordinate labels, linking frames to points in the 3D world.
 * - Frames holding "images" are live renders of the spider (drawn by the scene
 *   into the frame's rectangle), since the project has no image assets.
 * - A faint dashed 3D network between the webs (createNetwork3D) for depth.
 *
 * Everything is driven by scroll progress p: each moment builds up in stages
 * (line -> node -> frame -> content -> labels) and fades out when it ends.
 */
import * as THREE from 'three';

const SVGNS = 'http://www.w3.org/2000/svg';
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (a, from, to) => clamp01((a - from) / (to - from));
const ease = (t) => t * t * (3 - 2 * t);
const fmt = (n) => (n < 0 ? '−' : '+') + Math.abs(n).toFixed(2).padStart(5, '0');

// Frame boxes are [x, y, w, aspect] in viewport fractions (w is clamped in px).
const MOMENTS = [
  {
    p: [0.08, 0.25], kind: 'inset', inset: 'xray',
    tag: 'Sens. story', title: 'OBJECT.001', file: 'OBJ_001 / XRAY',
    box: { d: [0.035, 0.22, 0.155, 1.2], m: [0.05, 0.09, 0.36, 1.15] },
    target: 'spider', line: 'solid'
  },
  {
    p: [0.23, 0.41], kind: 'diagram',
    tag: 'Web structure', title: 'ORB / 36 RADII', file: 'FIG.02',
    box: { d: [0.81, 0.16, 0.15, 1], m: [0.59, 0.09, 0.36, 1] },
    target: 'mainHub', line: 'dash', hot: ['mainHub'],
    links: [['mainHub', 'mainF2', 'F.02'], ['mainHub', 'mainF5', 'F.05']]
  },
  {
    p: [0.39, 0.55], kind: 'coords',
    tag: 'Coordinates', title: 'NODE_028', file: 'BRIDGE.01',
    box: { d: [0.04, 0.58, 0.15, 0.62], m: [0.05, 0.09, 0.4, 0.62] },
    target: 'bridge1Mid', line: 'dot', hot: ['bridge1A', 'bridge1B'],
    links: [['bridge1A', 'bridge1B', 'SPAN']]
  },
  {
    p: [0.53, 0.71], kind: 'inset', inset: 'detail',
    tag: 'Fragment', title: 'FRAGMENT.04', file: 'JOINT / MACRO',
    box: { d: [0.795, 0.5, 0.165, 0.78], m: [0.55, 0.09, 0.4, 0.8] },
    target: 'spider', line: 'solid',
    heading: { text: 'Spun<br>in steel.', at: 'bl' }
  },
  {
    p: [0.68, 0.8], kind: 'pattern',
    tag: 'Image reference', title: 'IMAGE_REFERENCE', file: 'PTN.07',
    box: { d: [0.05, 0.17, 0.14, 1.25], m: [0.05, 0.09, 0.34, 1.2] },
    target: 'webAHub', line: 'dash', hot: ['webAHub'],
    links: [['webAHub', 'webBHub', 'A → B']]
  },
  {
    p: [0.77, 0.92], kind: 'text',
    tag: 'Archive', title: 'ARCHIVE_2026', file: 'END',
    box: { d: [0.8, 0.2, 0.15, 0.7], m: [0.55, 0.09, 0.4, 0.7] },
    target: 'webBHub', line: 'dot', hot: ['webBHub', 'webAHub', 'mainHub'],
    links: [['mainHub', 'webAHub', 'W.01'], ['webAHub', 'webBHub', 'W.02'], ['webBHub', 'mainHub', 'W.03']],
    heading: { text: 'Coil.', at: 'br' }
  }
];

const BUILD = 0.075;   // scroll span over which a moment builds up
const FADE = 0.035;    // scroll span over which it fades out

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function svg(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const DASH = { solid: 'none', dash: '7 5', dot: '0.5 4.5' };

/** small orb drawing: polygon rings + radii */
function orbDiagram() {
  let s = '<svg viewBox="-50 -50 100 100" class="ed-fig">';
  const sides = 8;
  for (let r = 6; r <= 44; r += 4.2) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + 0.2;
      pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
    }
    s += `<polygon points="${pts.join(' ')}" />`;
  }
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    s += `<line x1="0" y1="0" x2="${(Math.cos(a) * 46).toFixed(1)}" y2="${(Math.sin(a) * 46).toFixed(1)}" />`;
  }
  s += '<circle r="2.2" class="ed-fig__hub" /></svg>';
  return s;
}
/** generative dot field */
function dotPattern() {
  let s = '<svg viewBox="0 0 80 100" class="ed-fig ed-fig--dots">';
  for (let y = 4; y < 100; y += 4) {
    for (let x = 4; x < 80; x += 4) {
      const v = Math.sin(x * 0.11 + Math.cos(y * 0.07) * 2.4) * Math.cos(y * 0.09 - x * 0.03);
      const r = 0.25 + Math.max(0, v) * 1.35;
      s += `<circle cx="${x}" cy="${y}" r="${r.toFixed(2)}" />`;
    }
  }
  return s + '</svg>';
}

export function createEditorial(root, { mobile = false } = {}) {
  root.innerHTML = '';
  const lines = svg('svg', { class: 'ed-svg' });
  const back = svg('g', { class: 'ed-back' }, lines);
  const fore = svg('g', { class: 'ed-fore' }, lines);
  root.appendChild(lines);

  // background: distant annotations around far webs
  const farLabels = [];

  // foreground: fine registration lines
  const regH = svg('line', { class: 'ed-reg' }, fore);
  const regV = svg('line', { class: 'ed-reg' }, fore);

  // corner labels
  const corners = {};
  for (const c of ['tl', 'tr', 'bl', 'br']) {
    corners[c] = el('div', `ed-corner ed-corner--${c}`);
    root.appendChild(corners[c]);
  }
  corners.tl.innerHTML = '<span>STEEL.WEB</span><span>SERIES 001</span>';

  // moments
  const ms = MOMENTS.map((m, i) => {
    const frame = el('figure', `ed-frame ed-frame--${m.kind}`);
    const tag = el('figcaption', 'ed-tag', m.tag);
    const slot = el('div', 'ed-slot');
    const veil = el('div', 'ed-veil');
    const title = el('div', 'ed-title', m.title);
    const file = el('div', 'ed-file', m.file);
    if (m.kind === 'diagram') slot.innerHTML = orbDiagram();
    if (m.kind === 'pattern') slot.innerHTML = dotPattern();
    if (m.kind === 'coords') slot.innerHTML = '<dl class="ed-coords"></dl>';
    if (m.kind === 'text') {
      slot.innerHTML = '<p class="ed-note">03 WEBS<br>01 PATH<br>08 LEGS<br><span>Steel, scroll, light.</span></p>';
    }
    slot.appendChild(veil);
    frame.append(tag, slot, title, file);
    root.appendChild(frame);

    let heading = null;
    if (m.heading) {
      heading = el('h2', `ed-heading ed-heading--${m.heading.at}`, m.heading.text);
      root.appendChild(heading);
    }

    const g = svg('g', { class: 'ed-m' }, lines);
    const path = svg('polyline', { class: 'ed-line', 'stroke-dasharray': DASH[m.line] }, g);
    const start = svg('circle', { class: 'ed-dot', r: 2 }, g);
    const plus = svg('path', { class: 'ed-plus', d: 'M-4 0H4M0 -4V4' }, g);
    const node = svg('circle', { class: 'ed-node', r: 4 }, g);
    const nodeIn = svg('circle', { class: 'ed-dot', r: 1.3 }, g);
    const label = svg('text', { class: 'ed-label' }, g);
    const links = (m.links || []).map(([a, b, name]) => {
      const lg = svg('g', {}, g);
      return {
        a, b, name,
        line: svg('line', { class: 'ed-line ed-line--link', 'stroke-dasharray': '0.5 4' }, lg),
        pa: svg('path', { class: 'ed-plus', d: 'M-3 0H3M0 -3V3' }, lg),
        pb: svg('path', { class: 'ed-plus', d: 'M-3 0H3M0 -3V3' }, lg),
        text: svg('text', { class: 'ed-label ed-label--small' }, lg)
      };
    });
    return { m, i, frame, slot, veil, tag, title, heading, g, path, start, plus, node, nodeIn, label, links,
      coords: frame.querySelector('.ed-coords') };
  });

  let W = 1, H = 1;
  function layout() {
    W = window.innerWidth; H = window.innerHeight;
    lines.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const small = mobile || W < 720;
    for (const o of ms) {
      const [fx, fy, fw, ar] = small ? o.m.box.m : o.m.box.d;
      const w = Math.round(Math.min(small ? 170 : 250, Math.max(small ? 120 : 150, fw * W)));
      const h = Math.round(w * ar);
      let x = Math.round(fx * W), y = Math.round(fy * H);
      if (fx > 0.5) x = Math.min(x, W - w - Math.round(W * 0.035));
      y = Math.min(y, H - h - 70);
      o.box = { x, y, w, h };
      Object.assign(o.frame.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    }
    regH.setAttribute('x1', 0); regH.setAttribute('x2', W);
    regV.setAttribute('y1', 0); regV.setAttribute('y2', H);
  }
  layout();
  new ResizeObserver(layout).observe(root);

  const v = new THREE.Vector3();
  let farReady = false;

  /**
   * ctx: { p, intro, camera, spiderPos, world }
   * returns { insets: [{ kind, rect, reveal }], hot: [{ p, k }] }
   */
  function update({ p, intro, camera, spiderPos, world, hide = 0 }) {
    // during transitions (a leap, the finale) every box and coordinate clears away
    root.style.opacity = (1 - hide).toFixed(3);
    if (hide > 0.999) return { insets: [], hot: [] };
    const P = world.points;
    const proj = (pt) => {
      v.copy(pt).project(camera);
      const behind = v.z > 1;
      let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      if (behind) { x = W - x; y = H - y; }
      const on = !behind && x > 0 && x < W && y > 0 && y < H;
      const m = 18;
      return { x: Math.min(W - m, Math.max(m, x)), y: Math.min(H - m, Math.max(m, y)), on };
    };
    const point = (name) => (name === 'spider' ? spiderPos : P[name]);

    // background annotations at the far webs (built once)
    if (!farReady) {
      farReady = true;
      world.orbs.slice(-5, -2).forEach((o, k) => {
        const t = svg('text', { class: 'ed-label ed-label--far' }, back);
        const c = svg('circle', { class: 'ed-node ed-node--far', r: 2.5 }, back);
        farLabels.push({ o, t, c, name: `W.${String(k + 4).padStart(2, '0')}` });
      });
    }
    const showAll = clamp01((intro - 0.6) / 0.4);
    for (const f of farLabels) {
      const s = proj(f.o.C);
      const a = s.on ? 0.55 * showAll : 0;
      f.c.setAttribute('cx', s.x); f.c.setAttribute('cy', s.y);
      f.t.setAttribute('x', s.x + 8); f.t.setAttribute('y', s.y - 6);
      f.t.textContent = `${f.name} ${fmt(f.o.C.x)} ${fmt(f.o.C.z)}`;
      f.c.style.opacity = a; f.t.style.opacity = a;
    }

    // foreground registration lines through the spider
    const sp = proj(spiderPos);
    regH.setAttribute('y1', sp.y); regH.setAttribute('y2', sp.y);
    regV.setAttribute('x1', sp.x); regV.setAttribute('x2', sp.x);
    regH.style.opacity = regV.style.opacity = 0.09 * showAll;

    // corners
    let current = 0;
    corners.tr.innerHTML = `<span>P ${p.toFixed(3)}</span><span>FOV ${camera.fov.toFixed(0)}°</span>`;
    corners.br.innerHTML = `<span>X ${fmt(spiderPos.x)}</span><span>Y ${fmt(spiderPos.y)}</span><span>Z ${fmt(spiderPos.z)}</span>`;
    for (const c of Object.values(corners)) c.style.opacity = showAll;

    const insets = [], hot = [];
    for (const o of ms) {
      const { m, box } = o;
      const a = clamp01((p - m.p[0]) / BUILD);
      const out = clamp01((m.p[1] - p) / FADE);
      const live = a > 0 && out > 0;
      o.g.style.display = live ? '' : 'none';
      o.frame.style.visibility = live ? 'visible' : 'hidden';
      if (o.heading) o.heading.style.visibility = live ? 'visible' : 'hidden';
      if (!live) continue;
      current = o.i + 1;

      const sLine = ease(seg(a, 0, 0.4)), sNode = seg(a, 0.3, 0.5), sFrame = ease(seg(a, 0.35, 0.7));
      const sContent = seg(a, 0.6, 0.9), sLabel = seg(a, 0.75, 1);

      // connector: frame corner -> elbow -> target
      const T = proj(point(m.target));
      const cx = T.x < box.x + box.w / 2 ? box.x : box.x + box.w;
      const cy = T.y < box.y + box.h / 2 ? box.y : box.y + box.h;
      const E = { x: cx + (T.x - cx) * 0.4, y: cy };
      const L1 = Math.hypot(E.x - cx, E.y - cy), L2 = Math.hypot(T.x - E.x, T.y - E.y);
      let d = sLine * (L1 + L2);
      const pts = [[cx, cy]];
      if (d <= L1) pts.push([cx + (E.x - cx) * (d / (L1 || 1)), cy]);
      else {
        d -= L1;
        pts.push([E.x, E.y], [E.x + (T.x - E.x) * (d / (L2 || 1)), E.y + (T.y - E.y) * (d / (L2 || 1))]);
      }
      o.path.setAttribute('points', pts.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' '));
      o.g.style.opacity = out;
      o.start.setAttribute('cx', cx); o.start.setAttribute('cy', cy);
      o.plus.setAttribute('transform', `translate(${E.x.toFixed(1)} ${E.y.toFixed(1)})`);
      o.plus.style.opacity = seg(a, 0.15, 0.3);
      for (const n of [o.node, o.nodeIn]) {
        n.setAttribute('cx', T.x); n.setAttribute('cy', T.y);
        n.style.opacity = sNode * (T.on ? 1 : 0.35);
      }
      o.node.setAttribute('r', 4 + (1 - sNode) * 10);
      const tp = point(m.target);
      o.label.setAttribute('x', T.x + 10); o.label.setAttribute('y', T.y + 16);
      o.label.textContent = `${fmt(tp.x)} / ${fmt(tp.y)} / ${fmt(tp.z)}`;
      o.label.style.opacity = sLabel;

      for (const l of o.links) {
        const A = proj(P[l.a]), B = proj(P[l.b]);
        const t = ease(seg(a, 0.55, 0.95));
        l.line.setAttribute('x1', A.x); l.line.setAttribute('y1', A.y);
        l.line.setAttribute('x2', A.x + (B.x - A.x) * t); l.line.setAttribute('y2', A.y + (B.y - A.y) * t);
        l.pa.setAttribute('transform', `translate(${A.x.toFixed(1)} ${A.y.toFixed(1)})`);
        l.pb.setAttribute('transform', `translate(${B.x.toFixed(1)} ${B.y.toFixed(1)})`);
        l.pa.style.opacity = t; l.pb.style.opacity = t > 0.98 ? 1 : 0;
        l.text.setAttribute('x', (A.x + B.x) / 2 + 6); l.text.setAttribute('y', (A.y + B.y) / 2 - 6);
        l.text.textContent = l.name;
        l.text.style.opacity = sLabel;
      }

      // frame: wipes open top-down, content fades in from black
      o.frame.style.opacity = out;
      o.frame.style.clipPath = `inset(-24px -2px calc(${((1 - sFrame) * 100).toFixed(1)}% - ${(sFrame * 24).toFixed(1)}px) -2px)`;
      o.veil.style.opacity = 1 - sContent * out;
      o.tag.style.opacity = o.title.style.opacity = sLabel;
      o.frame.querySelector('.ed-file').style.opacity = sLabel * 0.7;
      if (o.coords) {
        const q = point(m.target);
        o.coords.innerHTML = `<dt>X</dt><dd>${fmt(q.x)}</dd><dt>Y</dt><dd>${fmt(q.y)}</dd><dt>Z</dt><dd>${fmt(q.z)}</dd>`
          + `<dt>D</dt><dd>${camera.position.distanceTo(q).toFixed(2)}</dd>`;
      }
      if (o.heading) {
        const h = ease(sContent) * out;
        o.heading.style.opacity = h;
        o.heading.style.transform = `translateY(${((1 - h) * 18).toFixed(1)}px)`;
      }

      if (m.kind === 'inset' && sFrame > 0) {
        insets.push({ kind: m.inset, rect: { x: box.x + 1, y: box.y + 1, w: box.w - 2, h: Math.max(0, (box.h - 2) * sFrame) }, t: a });
      }
      // web strands near the nodes brighten, briefly flaring as the node lands
      for (const name of m.hot || []) {
        const flare = seg(a, 0.25, 0.45) * (1 - seg(a, 0.5, 1));
        hot.push({ p: P[name], k: (0.3 + flare * 0.9) * out });
      }
    }
    corners.bl.innerHTML = `<span>FRAGMENT.${String(current).padStart(2, '0')}</span><span>/ 06</span>`;
    // live renders only while the overlay is fully shown (they sit under its boxes)
    return { insets: hide > 0.01 ? [] : insets, hot: hot.slice(0, 4) };
  }

  return { update, layout };
}

/**
 * Faint dashed network between the webs, in 3D: hub to hub, hub to frame
 * corners. Revealed progressively (draw range) as the journey goes on.
 */
export function createNetwork3D(scene, world) {
  const orbs = world.orbs.filter((o) => o.C.z < 5);       // skip the foreground webs
  const segs = [];
  const nodes = [];
  orbs.forEach((o, i) => {
    nodes.push(o.C);
    for (const k of [1, 4, 6]) {
      const f = o.F[k % o.F.length];
      segs.push([o.C, f]); nodes.push(f);
    }
    if (i + 1 < orbs.length) segs.push([o.C, orbs[i + 1].C]);
    if (i + 3 < orbs.length) segs.push([o.C, orbs[i + 3].C]);
  });
  // reveal outward from the main web
  const o0 = orbs[0].C;
  segs.sort((a, b) => a[0].distanceTo(o0) + a[1].distanceTo(o0) - b[0].distanceTo(o0) - b[1].distanceTo(o0));

  const pos = new Float32Array(segs.length * 6);
  segs.forEach(([a, b], i) => { a.toArray(pos, i * 6); b.toArray(pos, i * 6 + 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(g, new THREE.LineDashedMaterial({
    color: 0xb9c1ca, dashSize: 0.35, gapSize: 0.9, transparent: true, opacity: 0.26, depthWrite: false
  }));
  lines.computeLineDistances();
  lines.frustumCulled = false;

  const ng = new THREE.BufferGeometry().setFromPoints(nodes);
  const points = new THREE.Points(ng, new THREE.PointsMaterial({
    color: 0xdfe5ea, size: 0.32, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false
  }));
  points.frustumCulled = false;

  const group = new THREE.Group();
  group.add(lines, points);
  scene.add(group);

  return {
    group,
    update(p) {
      const r = clamp01(0.12 + p * 1.15);
      g.setDrawRange(0, Math.round(segs.length * r) * 2);
      ng.setDrawRange(0, Math.round(nodes.length * r));
    }
  };
}
