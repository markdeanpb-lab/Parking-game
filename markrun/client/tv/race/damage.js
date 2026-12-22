// What a gag leaves behind. Whoever something daft happened to wears the evidence for the rest of the day: through the
// race, over the line, in the winner's close-up and up on the podium.
//   createDamage(runner) -> { set(['banana', ...]), update(t), dispose }
//   damageAt(hijinks, b) -> { [runnerId]: [kinds] }: everything that has finished happening to each runner by time b
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Bag, rigOf, makeGoose } from './hijinks/kit.js';

// kind: [what the subject wears afterwards, what the rival wears]
const LEFT = {
  goose_chase: ['boxers'], banana: ['peel'], raincloud: ['scorch'], rocket_shoes: ['soot'], wasps: ['sting'], ice_cream: [null, 'scoop'], leapfrog: [null, 'footprint'],
  cartwheel: ['leaves'], hill_rope: ['rope'], pedal_legs: ['wheel'], front_crawl: ['goggles'], lap_counter: ['stopwatch'], flex_hill: ['plasters'], incline_button: ['sign'],
  foil_cape: ['foil'], marathon_legs: ['tortoise'], bubble_wrap: ['bubbles'], lasso_reel: ['stetson', 'rope'],
};
export function damageAt(hijinks, b) {
  const o = {}; const add = (id, k) => { if (id && k) { const l = (o[id] ||= []); if (!l.includes(k)) l.push(k); } };
  for (const h of hijinks || []) { if (b < (h.untilBroadcastS ?? 1e9) + 0.02) continue; const [w, r] = LEFT[h.kind] || []; add(h.who, w); add(h.other, r); }
  return o;
}

const PI = Math.PI, sph = (r, a = 14, b = 10) => new THREE.SphereGeometry(r, a, b), cyl = (a, b, h, n = 12) => new THREE.CylinderGeometry(a, b, h, n);
export function createDamage(runner) {
  let key = '', bag = null, parts = [], live = [];
  const clear = () => { for (const o of parts) o.parent?.remove(o); bag?.dispose(); bag = null; parts = []; live = []; };
  function set(kinds = []) {
    if (kinds.join() === key) return; clear(); key = kinds.join(); if (!kinds.length) return;
    bag = new Bag(); const R = rigOf(runner), { hr, T } = runner.dims, put = (p, o, x = 0, y = 0, z = 0) => { o.position.set(x, y, z); p.add(o); parts.push(o); return o; };
    let top = hr * 1.86; // things on heads pile up
    const M = (g, c, ol = 2.5) => bag.M(g, c, ol), smoke = (p, x, y, z, n = 3) => { for (let i = 0; i < n; i++) { const m = put(p, M(new THREE.IcosahedronGeometry(0.09, 1), '#6b7080', 0), x, y, z); live.push((t) => { const u = (t * 0.7 + i / n) % 1; m.position.set(x + Math.sin(t * 3 + i * 2) * 0.05 * u, y + u * 0.6, z - u * 0.25); m.scale.setScalar(0.4 + 1.3 * Math.sin(PI * u)); }); } };
    for (const k of kinds) {
      if (k === 'boxers') {
        const tex = bag.tex(256, 256, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#ff2d5a'; for (let i = 0; i < 9; i++) { const x = 44 + (i % 3) * 84, y = 40 + Math.floor(i / 3) * 84, s = 13; c.beginPath(); c.moveTo(x, y + s * 1.5); c.bezierCurveTo(x - s * 3, y - s * 0.4, x - s * 1.1, y - s * 2.2, x, y - s * 0.6); c.bezierCurveTo(x + s * 1.1, y - s * 2.2, x + s * 3, y - s * 0.4, x, y + s * 1.5); c.fill(); } });
        put(R.hips, M(new RoundedBoxGeometry(T[0] * 1.04, 0.42, T[2] * 1.1, 3, 0.14), bag.mat('#ffffff', { map: tex }), 3), 0, -0.03, 0);
      } else if (k === 'peel') {
        const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * PI / 2 + 0.4; const f = M(sph(0.2, 12, 8).scale(0.6, 0.16, 1.6).translate(0, 0, 0.3), '#ffd92e'); f.rotation.x = 0.55; p.add(f); g.add(p); } const s = M(cyl(0.05, 0.09, 0.26, 8), '#ffd92e', 2); s.position.y = 0.16; g.add(s); const t = M(cyl(0.052, 0.052, 0.06, 8), '#5a3418', 1); t.position.y = 0.31; g.add(t);
        g.scale.setScalar(hr / 0.4); put(R.head, g, 0, top, 0); live.push((t2) => { g.rotation.z = 0.16 + 0.05 * Math.sin(t2 * 9); }); top += hr * 0.5;
      } else if (k === 'scorch') {
        for (let i = 0; i < 9; i++) { const a = i * 2.4, q = i ? 0.55 : 0, c = put(R.head, M(new THREE.ConeGeometry(hr * 0.17, hr * 0.8, 6), '#1b1a22', 2), Math.sin(a) * hr * q, hr * (1.95 - q * 0.35), Math.cos(a) * hr * q - hr * 0.1); c.rotation.set(Math.cos(a) * q * 1.1, 0, -Math.sin(a) * q * 1.1); }
        for (const [x, y] of [[-0.42, 0.72], [0.5, 1.15], [0.1, 0.5]]) put(R.head, M(sph(hr * 0.2).scale(1, 0.8, 0.2), '#2b2830', 0), x * hr, y * hr, hr * 0.93); smoke(R.head, 0, hr * 2.2, 0, 4);
      } else if (k === 'soot') { for (const l of R.legs) { put(l.an, M(sph(0.2).scale(0.85, 0.7, 1.35), '#24222c', 2.5), 0, -0.02, 0.05); smoke(l.an, 0, 0.12, -0.15, 2); } }
      else if (k === 'sting') { const b = put(R.hips, M(sph(0.27, 18, 12), '#ff3344', 3), 0.08, 0.02, -T[2] * 0.52 - 0.1), pl = M(new RoundedBoxGeometry(0.34, 0.11, 0.05, 2, 0.02), '#ffd9b0', 2), p2 = M(new RoundedBoxGeometry(0.34, 0.11, 0.05, 2, 0.02), '#ffd9b0', 2); pl.rotation.z = 0.75; p2.rotation.z = -0.75; pl.position.z = p2.position.z = -0.27; b.add(pl, p2); live.push((t) => b.scale.setScalar(1 + 0.1 * Math.sin(t * 7))); }
      else if (k === 'scoop') { const g = new THREE.Group(); g.add(M(sph(0.36, 18, 12).scale(1, 0.72, 1), '#ffb3d1', 3)); for (let i = 0; i < 7; i++) { const a = i * 0.9, d = M(new THREE.CapsuleGeometry(0.09, 0.1 + (i % 3) * 0.09, 4, 8), '#ffb3d1', 0); d.position.set(Math.sin(a) * 0.31, -0.2, Math.cos(a) * 0.31); g.add(d); } const c = M(new THREE.ConeGeometry(0.2, 0.5, 14), '#e0a458', 2.5); c.position.y = 0.4; c.rotation.z = 0.22; g.add(c); g.scale.setScalar(hr / 0.42); put(R.head, g, 0, top + 0.02, 0); top += hr * 1.2; }
      else if (k === 'footprint') { const g = new THREE.Group(), a = M(sph(0.15).scale(0.8, 0.12, 1.3), '#2b2830', 0), b = M(sph(0.1).scale(0.9, 0.14, 0.9), '#2b2830', 0); b.position.z = -0.3; g.add(a, b); g.rotation.x = PI / 2 - 0.25; put(R.head, g, 0.02, hr * 1.35, hr * 0.94); for (const [q, r] of [[1, 0.75], [1, -0.75]]) { const p = M(new RoundedBoxGeometry(0.3, 0.1, 0.05, 2, 0.02), '#ffe3c2', 2); p.rotation.z = r; put(R.head, p, hr * 0.62 * q, hr * 1.5, hr * 0.72); p.rotation.y = 0.7; } }
      else if (k === 'leaves') { for (let i = 0; i < 9; i++) { const l = put(R.head, M(sph(0.13, 8, 6).scale(0.6, 0.12, 1.1), i % 3 ? '#4fae3c' : '#7ccb45', 2), Math.sin(i * 2.1) * hr * 0.75, hr * (1.5 + (i % 3) * 0.2), Math.cos(i * 2.1) * hr * 0.75); l.rotation.set(i, i * 1.7, i * 0.6); } const tw = put(R.head, M(cyl(0.025, 0.04, 0.6, 6), '#7a5230', 1.5), hr * 0.4, hr * 2.1, 0); tw.rotation.z = -0.5; }
      else if (k === 'rope') { for (let i = 0; i < 3; i++) { const t = put(R.torso, M(new THREE.TorusGeometry(Math.max(T[0], T[2]) * 0.6, 0.05, 8, 24).rotateX(PI / 2), '#e2b055', 2), 0, T[1] * 0.2 + i * 0.1, 0); t.rotation.z = 0.08 - i * 0.07; t.scale.z = 0.86; } const e = put(R.torso, M(new THREE.CapsuleGeometry(0.05, 0.6, 4, 8).translate(0, -0.3, 0), '#e2b055', 2), T[0] * 0.3, T[1] * 0.25, -T[2] * 0.6); live.push((t) => { e.rotation.x = 0.7 + 0.35 * Math.sin(t * 8); }); }
      else if (k === 'wheel') { const g = new THREE.Group(); g.add(M(new THREE.TorusGeometry(0.62, 0.05, 8, 32), '#22202c', 2.5), M(new THREE.TorusGeometry(0.55, 0.025, 6, 32), '#c9d0dc', 0)); for (let i = 0; i < 5; i++) { const s = M(cyl(0.012, 0.012, 0.42, 5), '#c9d0dc', 0), a = i * 1.257; s.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0); s.rotation.z = a - PI / 2 + 0.3; g.add(s); } g.scale.set(1, 0.92, 1); put(R.torso, g, 0, T[1] * 0.95, 0); g.rotation.x = PI / 2 - 0.35; live.push((t) => { g.rotation.y = 0.12 * Math.sin(t * 9); }); }
      else if (k === 'goggles') { for (const s of [-1, 1]) { const e = put(R.head, M(new THREE.TorusGeometry(hr * 0.24, hr * 0.07, 8, 20), '#ff3b6b', 2), s * hr * 0.33, hr * 1.42, hr * 0.86); e.rotation.x = -0.45; const gl = M(cyl(hr * 0.22, hr * 0.22, 0.03, 18).rotateX(PI / 2), '#7fdcff', 0); e.add(gl); } const f = new THREE.Group(); f.add(M(sph(0.17).scale(1.5, 0.8, 0.5), '#ff9a2e'), M(new THREE.ConeGeometry(0.13, 0.2, 4).rotateZ(-PI / 2).translate(-0.32, 0, 0), '#ff9a2e')); put(R.head, f, 0, top + 0.12, 0); live.push((t) => { f.rotation.z = 0.35 * Math.sin(t * 11); f.position.y = top + 0.05 + 0.1 * Math.abs(Math.sin(t * 11)); }); top += hr * 0.7; }
      else if (k === 'stopwatch') { const g = new THREE.Group(); g.add(M(cyl(0.2, 0.2, 0.09, 22).rotateX(PI / 2), '#f0a526'), M(cyl(0.16, 0.16, 0.1, 22).rotateX(PI / 2), '#ffffff', 0), M(cyl(0.05, 0.05, 0.09, 8).translate(0, 0.24, 0), '#e23b3b', 2), M(new RoundedBoxGeometry(0.03, 0.14, 0.02, 1, 0.005).translate(0.02, 0.05, 0.06), '#e23b3b', 0)); put(R.torso, g, 0, T[1] * 0.62, T[2] / 2 + 0.1); live.push((t) => { g.rotation.z = 0.25 * Math.sin(t * 8); }); }
      else if (k === 'plasters') for (const s of [0, 1]) for (const q of [0.7, -0.7]) { const p = M(new RoundedBoxGeometry(0.05, 0.3, 0.1, 2, 0.02), '#ffe3c2', 2); put(R.arms[s].sh, p, (s ? 1 : -1) * 0.15, -0.16, 0); p.rotation.x = q; }
      else if (k === 'sign') { const tex = bag.tex(256, 160, (c) => { c.fillStyle = '#fff3d6'; c.fillRect(0, 0, 256, 160); c.fillStyle = '#e23b3b'; c.font = 'bold 54px sans-serif'; c.textAlign = 'center'; c.fillText('DO NOT', 128, 68); c.fillText('PRESS', 128, 128); }); const g = M(new RoundedBoxGeometry(0.56, 0.35, 0.05, 2, 0.02), bag.mat('#ffffff', { map: tex }), 3); put(R.torso, g, 0, T[1] * 0.4, T[2] / 2 + 0.12); live.push((t) => { g.rotation.z = 0.08 + 0.12 * Math.sin(t * 8); }); }
      else if (k === 'foil') { const geo = new THREE.PlaneGeometry(T[0] * 1.25, T[1] * 1.3, 5, 6).translate(0, -T[1] * 0.62, 0), P = geo.attributes.position, z0 = Array.from({ length: P.count }, (_, i) => Math.sin(i * 12.9) * 0.05), m = M(geo, bag.mat('#e6edf7', { side: THREE.DoubleSide, emissive: '#5a6680', flatShading: true }), 2); put(R.torso, m, 0, T[1] * 0.98, -T[2] / 2 - 0.06); m.rotation.x = 0.35; live.push((t) => { for (let i = 0; i < P.count; i++) P.setZ(i, z0[i] + Math.sin(t * 9 + P.getY(i) * 5) * 0.09 * -P.getY(i)); P.needsUpdate = true; }); }
      else if (k === 'tortoise') { const g = new THREE.Group(); g.add(M(sph(0.3, 16, 10).scale(1, 0.62, 1.15), '#3f9b46', 3), M(sph(0.13).translate(0, 0.08, 0.42), '#8fd06a', 2.5)); for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) g.add(M(sph(0.09).translate(x * 0.24, -0.12, z * 0.2), '#8fd06a', 2)); for (const s of [-1, 1]) g.add(M(sph(0.045, 8, 6).translate(s * 0.06, 0.14, 0.52), '#ffffff', 1), M(sph(0.022, 6, 5).translate(s * 0.06, 0.14, 0.56), '#14121c', 0)); g.add(M(new THREE.TorusGeometry(0.125, 0.03, 6, 18).rotateX(PI / 2).translate(0, 0.14, 0.42), '#ff3344', 0)); g.scale.setScalar(hr / 0.42); put(R.head, g, 0, top + 0.08, 0); live.push((t) => { g.rotation.z = 0.06 * Math.sin(t * 8); }); top += hr; }
      else if (k === 'bubbles') { const m = bag.mat('#d8f4ff', { emissive: '#2c6f94' }), g2 = bag.add(sph(0.075, 10, 8)); for (let i = 0; i < 26; i++) { const a = i * 2.399, y = (i / 26) * T[1] * 0.8, o = new THREE.Mesh(g2, m); put(R.torso, o, Math.sin(a) * T[0] * 0.55, y, Math.cos(a) * T[2] * 0.56); } }
      else if (k === 'stetson') { const g = new THREE.Group(); g.add(M(cyl(0.5, 0.5, 0.05, 26).scale(1, 1, 0.8), '#b8682e', 3), M(cyl(0.21, 0.28, 0.3, 18).translate(0, 0.16, 0), '#b8682e', 3), M(cyl(0.285, 0.29, 0.07, 18).translate(0, 0.05, 0), '#e23b3b', 0)); g.scale.setScalar(hr / 0.4); put(R.head, g, 0, top - 0.02, 0); g.rotation.z = -0.12; top += hr * 0.8; }
    }
    for (const o of parts) o.traverse((m) => { if (m.isMesh && !m.userData.isOutline) m.castShadow = true; });
  }
  return { set, update(t) { for (const f of live) f(t); }, dispose: clear, get kinds() { return key ? key.split(',') : []; } };
}

// the goose turns up at the prize-giving in the stolen shorts
export function guestGoose(colour) {
  const bag = new Bag(), g = makeGoose(bag, { scale: 1.5 }), sh = new THREE.Group();
  sh.add(bag.M(new RoundedBoxGeometry(0.66, 0.36, 0.72, 3, 0.14), colour, 3)); for (const s of [-1, 1]) sh.add(bag.M(cyl(0.13, 0.15, 0.24).translate(s * 0.17, -0.22, 0), colour, 2.5));
  sh.position.y = 0.52; g.root.add(sh);
  return { root: g.root, update(t) { g.root.rotation.z = 0.09 * Math.sin(t * 6); g.root.scale.setScalar(1 + 0.03 * Math.abs(Math.sin(t * 6))); }, dispose() { bag.dispose(); } };
}
