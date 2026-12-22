// The slapstick toolkit: what every gag in acts.js is built from. A stage knows who it's happening to, where they are on
// the course at any moment of the gag, which side the camera is on, and how to bend, squash, launch and dress a runner.
// Everything is a closed-form function of u (broadcast seconds from the gag's start): seek / slow-mo / restart safe.
//
// Rules: a runner's place on the course comes from the race. A gag may lift, spin and squash the body, move it across
// the path, and lean it up to ~1.4 m along it when that doesn't change who is in front.
import * as THREE from 'three';
import { Bag, V, clamp01, smooth, backOut, bubbleTexture, sprite, popScale } from './kit.js';

export const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const env = (u, a, b, r = 0.3) => smooth(a, a + r, u) * (1 - smooth(b - r, b, u)); // 0..1 envelope over [a, b]
export const seg = (u, a, b) => clamp01((u - a) / Math.max(1e-6, b - a));
export const arc = (t, h) => 4 * h * t * (1 - t); // a jump: 0 -> h -> 0 over t 0..1
export const spring = (t, f = 14, d = 5) => (t < 0 ? 0 : Math.exp(-d * t) * Math.cos(f * t)); // a decaying wobble, 1 at t = 0
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), O = new THREE.Object3D(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

// joint poses (radians; arms: x forward/up is negative, z spreads outwards; hips: forward is negative)
export const POSE = {
  star: { shL: [0, -1.75], shR: [0, 1.75], elL: -0.1, elR: -0.1, hipL: 0, hipR: 0, spread: 0.75, kneeL: 0.05, kneeR: 0.05, lean: 0, twist: 0, headX: -0.1 },
  superman: { shL: [-3.0, -0.12], shR: [-3.0, 0.12], elL: 0, elR: 0, hipL: 0.12, hipR: 0.02, kneeL: 0.15, kneeR: 0.1, lean: 0, twist: 0, headX: -0.75 },
  sit: { hipL: -1.5, hipR: -1.35, kneeL: 0.25, kneeR: 0.15, spread: 0.28, shL: [0.6, -0.7], shR: [0.6, 0.7], elL: -0.2, elR: -0.2, lean: -0.15, twist: 0, headX: 0 },
  ski: { hipL: -0.55, hipR: -0.4, kneeL: 0.25, kneeR: 0.2, spread: 0.12, shL: [-1.5, 0.08], shR: [-1.5, -0.08], elL: -0.05, elR: -0.05, lean: -0.12, twist: 0, headX: 0.1 },
  tada: { shL: [-0.3, -2.45], shR: [-0.3, 2.45], elL: -0.1, elR: -0.1, lean: -0.12, headX: -0.25, twist: 0 },
  belly: { shL: [-2.8, -0.35], shR: [-2.8, 0.35], elL: -0.2, elR: -0.2, hipL: 0.1, hipR: 0.1, kneeL: 0.5, kneeR: 0.3, spread: 0.2, lean: 0, twist: 0, headX: -0.7 },
  flex: { shL: [0, -1.5], shR: [0, 1.5], elL: -2.0, elR: -2.0, lean: -0.05, twist: 0, headX: 0 },
  lift: { shL: [-2.95, -0.2], shR: [-2.95, 0.2], elL: 0, elR: 0, lean: 0.02, twist: 0, headX: -0.2 },
  grabRear: { shL: [0.95, -0.15], shR: [0.95, 0.15], elL: -0.5, elR: -0.5 },
  cower: { shL: [-2.5, 0.35], shR: [-2.5, -0.35], elL: -1.7, elR: -1.7, lean: 0.45, headX: 0.35 },
};
export function pose(rig, p, w = 1) {
  if (!rig || w <= 0) return;
  const mix = (o, ax, v) => { if (v != null && o) o.rotation[ax] += (v - o.rotation[ax]) * w; };
  const [a0, a1] = rig.arms, [l0, l1] = rig.legs;
  if (p.shL) { mix(a0.sh, 'x', p.shL[0]); mix(a0.sh, 'z', p.shL[1]); } if (p.shR) { mix(a1.sh, 'x', p.shR[0]); mix(a1.sh, 'z', p.shR[1]); }
  mix(a0.el, 'x', p.elL); mix(a1.el, 'x', p.elR);
  mix(l0.hp, 'x', p.hipL); mix(l1.hp, 'x', p.hipR); if (p.spread != null) { mix(l0.hp, 'z', -p.spread); mix(l1.hp, 'z', p.spread); }
  mix(l0.kn, 'x', p.kneeL); mix(l1.kn, 'x', p.kneeR);
  mix(rig.torso, 'x', p.lean); mix(rig.torso, 'y', p.twist); mix(rig.torso, 'z', p.tilt); mix(rig.head, 'x', p.headX); mix(rig.head, 'y', p.headY); mix(rig.head, 'z', p.headZ);
}
// arms going like a windmill / legs going like the clappers
export const windmill = (rig, t, w = 1, sp = 17) => pose(rig, { shL: [-1.6 + Math.sin(t * sp) * 1.5, -0.7], shR: [-1.6 + Math.sin(t * sp + 2.4) * 1.5, 0.7], elL: -0.3, elR: -0.3 }, w);
export const pedal = (rig, t, w = 1, sp = 26) => pose(rig, { hipL: -0.5 + Math.sin(t * sp) * 0.95, hipR: -0.5 - Math.sin(t * sp) * 0.95, kneeL: 0.9 + Math.cos(t * sp) * 0.7, kneeR: 0.9 - Math.cos(t * sp) * 0.7 }, w);
// spin / flip / squash the whole body about a point `piv` metres up it, `y` off the ground, `dz` along / `dx` across
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = V();
export function body(rig, { y = 0, rx = 0, ry = 0, rz = 0, piv = 0.95, sx = 1, sy = 1, dz = 0, dx = 0 } = {}) {
  if (!rig) return;
  _q.setFromAxisAngle(X, rx).multiply(_q2.setFromAxisAngle(Y, ry)).multiply(_q2.setFromAxisAngle(Z, rz));
  rig.body.quaternion.copy(_q); rig.body.scale.set(sx, sy, sx);
  const free = rx || rz ? piv : 0; // (standing up straight: squash from the feet)
  rig.body.position.set(dx, free + y, dz).sub(_v.set(0, free * sy, 0).applyQuaternion(_q));
}

// the lanes a gag plays in (metres from the crown, camera side +): well apart, so neither hides the other at the pass
export const LA = 0.75, LO = -1.65;
export function makeStage(k, h, { T, B, D }) {
  const bag = new Bag(k.scene), root = bag.group(), at = h.atBroadcastS, undo = [];
  const A = k.runner(h.who), R = h.other ? k.runner(h.other) : null;
  const S = {
    k, h, T, B, D, bag, root, A, R, a: k.rig(h.who), r: h.other ? k.rig(h.other) : null, side: k.sideOf(h), undo, u: 0,
    lane: null, // gags put him nearest the camera and the rival just beyond: [his, theirs] metres from the crown of the path
    fr(u, id = h.who) { return k.frameOf(id, k.sim.near(at, at + u)); },
    // a point on the ground (`up` above it): where he is at time u, moved to `lat` across the path (camera side +) and `along` it
    spot(u, lat = null, up = 0, along = 0, id = h.who) { const f = S.fr(u, id); const p = f.pos.clone().addScaledVector(f.fwd, along); if (lat != null) p.addScaledVector(f.right, lat * S.side - f.s.lat); p.y = k.C.heightAt(p.x, p.z) + 0.16 + up; return p; },
    // same, but measured in real metres up the road ahead of him (follows the bends)
    road(u, metres, lat = 0, up = 0) { const f = S.fr(u), q = k.C.sample(Math.min(5110, f.s.m + metres)); const p = V(q.x + q.rx * lat * S.side, 0, q.z + q.rz * lat * S.side); p.y = k.C.heightAt(p.x, p.z) + 0.16 + up; return { p, yaw: Math.atan2(q.tx, q.tz), fwd: V(q.tx, 0, q.tz) }; },
    begin(u) {
      for (const g of [S.a, S.r]) if (g) { g.body.scale.set(1, 1, 1); g.body.position.set(0, 0, 0); }
      S.u = u; S.f = S.fr(u); S.o = R ? S.fr(u, h.other) : null; S.yaw = Math.atan2(S.f.fwd.x, S.f.fwd.z);
      const w = env(u, -T, D, 0.8), [la, lo] = S.lane || (R ? [LA, LO] : [LA, 0]);
      const shift = (id, f, lat) => { const p = k.runner(id).root.position; p.addScaledVector(f.right, (lat * S.side - f.s.lat) * w); p.y = k.C.heightAt(p.x, p.z) + 0.16; };
      shift(h.who, S.f, la); if (R) shift(h.other, S.o, lo);
      for (const id of k.ids) if (id !== h.who && id !== h.other) { const f = S.fr(u, id); if (Math.abs(f.s.m - S.f.s.m) < 6) shift(id, f, -3.3); } // everyone else gives them room
      S.P = A.root.position.clone(); S.Q = R ? R.root.position.clone() : S.P;
    },
    face(e, who = A) { who?.hold?.(e); },
    look(rig, yaw, w = 1) { if (rig) rig.head.rotation.y += (yaw - rig.head.rotation.y) * w; },
    at(p, up = 0, along = 0, across = 0) { return p.clone().addScaledVector(S.f.fwd, along).addScaledVector(S.f.right, across * S.side).add(V(0, up, 0)); },
    world(obj, v = V()) { obj.updateWorldMatrix(true, false); return obj.getWorldPosition(v); },
    M: (...x) => { const m = bag.M(...x); return m; },
    add(o, parent = root) { parent.add(o); if (parent !== root) undo.push(() => parent.remove(o)); return o; },
    // ---- effects ----
    // a comic impact: spiky flash with (at most) one word in it
    bang(text = '', { bg = '#ffd23f', size = 1.5, dur = 0.7 } = {}) {
      // (as wide as its word; drawn over the finished picture, so the lens never softens it)
      const w = text ? Math.max(460, text.length * 92 + 190) : 512; if (text) size *= 1.3;
      const s = sprite(bag, bubbleTexture(bag, text, { burst: true, w, h: 400, size: 122, bg }), size, w / 400), home = k.over || root; home.add(s); undo.push(() => home.remove(s)); s.visible = false; s.userData.txt = !!text;
      const cr = V(), q = V();
      // (it goes off beside the action, on the side he's come from: never over a face, a name tag or the gag itself)
      return (t, p) => { s.visible = t >= 0 && t < dur; if (!s.visible) return; s.position.copy(p); if (text) { cr.setFromMatrixColumn(k.camera.matrixWorld, 0); q.copy(S.f.fwd); const sd = cr.dot(q) > 0 ? -1 : 1; s.position.addScaledVector(cr, sd * (1.3 + size * 0.42 * (w / 512))).add(V(0, -0.55, 0)); s.position.addScaledVector(q.copy(k.camera.position).sub(p).normalize(), 0.6); } popScale(s, t, 0, 0.16); s.material.rotation = 0.12 * spring(t, 26, 6); s.material.opacity = 1 - smooth(dur - 0.15, dur, t); };
    },
    // n bits thrown from a point under gravity; they bounce once and shrink away
    burst({ n = 14, colour = '#ffffff', geo = null, v = 3, up = 4, g = 9, life = 1.2, size = 0.14, fwd = 0, floor = true, spin = 9 } = {}) {
      const cols = [].concat(colour), im = new THREE.InstancedMesh(bag.add(geo || new THREE.IcosahedronGeometry(1, 0)), bag.mat('#ffffff'), n); im.frustumCulled = false; root.add(im);
      const c = new THREE.Color(), sd = Array.from({ length: n }, (_, i) => { im.setColorAt(i, c.set(cols[i % cols.length])); const a = i * 2.399, q = 0.35 + ((i * 0.618) % 1) * 0.65; return { x: Math.cos(a) * q * v, z: Math.sin(a) * q * v, y: up * (0.55 + ((i * 0.37) % 1) * 0.6), s: size * (0.6 + ((i * 0.71) % 1) * 0.9), a }; });
      return (t, p) => {
        im.visible = t > 0 && t < life; if (!im.visible) return; const drift = S.f ? S.f.fwd : Z;
        sd.forEach((d, i) => { let y = d.y * t - 0.5 * g * t * t; const gy = k.C.heightAt(p.x, p.z) + 0.2 - p.y; if (floor && y < gy) y = gy + Math.abs(Math.sin((t - d.y / g * 2) * 7)) * 0.25 * Math.exp(-3 * t);
          O.position.set(p.x + d.x * t + drift.x * fwd * t, p.y + y, p.z + d.z * t + drift.z * fwd * t); O.rotation.set(t * spin + d.a, t * spin * 0.7, d.a); O.scale.setScalar(d.s * (1 - smooth(life * 0.6, life, t))); O.updateMatrix(); im.setMatrixAt(i, O.matrix); });
        im.instanceMatrix.needsUpdate = true;
      };
    },
    // puffs / drops / sparks left behind along the road: on(tb) = how strong at the moment they were born, from(tb) = where
    trail({ n = 18, every = 0.06, life = 0.8, size = 0.3, colour = '#e9dfc9', rise = 0.5, grow = 1.6, geo = null, basic = false } = {}) {
      const im = new THREE.InstancedMesh(bag.add(geo || new THREE.IcosahedronGeometry(1, 1)), basic ? bag.basic(colour) : bag.mat(colour), n); im.frustumCulled = false; root.add(im);
      return (u, on, from) => {
        for (let i = 0; i < n; i++) { const tb = (Math.floor(u / every) - i) * every, t = (u - tb) / life, q = t < 1 && t >= 0 ? on(tb) : 0; if (q <= 0) { im.setMatrixAt(i, ZERO); continue; }
          const j = Math.round(tb / every), p = from(tb), a = j * 2.399; O.position.set(p.x + Math.cos(a) * 0.35 * t * grow, p.y + rise * t + 0.05, p.z + Math.sin(a) * 0.35 * t * grow); O.rotation.set(a, a * 2, 0); O.scale.setScalar(size * q * (0.5 + t * grow * 0.6) * (1 - t * t)); O.updateMatrix(); im.setMatrixAt(i, O.matrix); }
        im.instanceMatrix.needsUpdate = true;
      };
    },
    // skid marks painted on the road between two moments
    skid(u0, u1, { gap = 0.22, w = 0.13, lat = 0.75, id = h.who } = {}) {
      const n = 26, im = new THREE.InstancedMesh(bag.add(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), bag.basic('#2b2622', { transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), n * 2); im.frustumCulled = false; im.renderOrder = 1; root.add(im);
      const du = (u1 - u0) / n, ps = Array.from({ length: n + 1 }, (_, i) => { const f = S.fr(u0 + i * du, id); return { p: S.spot(u0 + i * du, lat, 0.02, 0, id), r: f.right, yaw: Math.atan2(f.fwd.x, f.fwd.z) }; });
      return (u) => { for (let i = 0; i < n; i++) for (const s of [0, 1]) { if (u < u0 + i * du) { im.setMatrixAt(i * 2 + s, ZERO); continue; } const a = ps[i], b = ps[i + 1]; O.position.copy(a.p).lerp(b.p, 0.5).addScaledVector(a.r, (s ? 1 : -1) * gap); O.rotation.set(0, a.yaw, 0); O.scale.set(w, 1, a.p.distanceTo(b.p) * 1.15); O.updateMatrix(); im.setMatrixAt(i * 2 + s, O.matrix); } im.instanceMatrix.needsUpdate = true; };
    },
    // stars going round a dazed head
    dizzy(rig) {
      const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 2, q = i % 2 ? 0.065 : 0.15; sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
      const geo = bag.add(new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false })), g = new THREE.Group(); root.add(g); const st = [0, 1, 2, 3].map(() => { const m = bag.M(geo, '#ffd23f', 2, { cast: false }); g.add(m); return m; });
      return (on, u) => { g.visible = on > 0.02 && !!rig; if (!g.visible) return; S.world(rig.head, g.position); g.position.y += 0.85; g.scale.setScalar(on); st.forEach((m, i) => { const a = u * 5 + i * Math.PI / 2; m.position.set(Math.cos(a) * 0.55, Math.sin(a * 2) * 0.07, Math.sin(a) * 0.55); m.rotation.y = -a + Math.PI / 2; }); };
    },
    // a rope with some hang in it
    rope(colour = '#d9a441', rad = 0.05, n = 12) {
      const im = new THREE.InstancedMesh(bag.add(new THREE.CylinderGeometry(rad, rad, 1, 7).rotateX(Math.PI / 2)), bag.mat(colour), n); im.frustumCulled = false; im.castShadow = true; root.add(im); const p = V(), q = V();
      return (p0, p1, sag = 0, wave = 0, u = 0) => { im.visible = !!p0; if (!p0) return; const pt = (t, v) => { v.copy(p0).lerp(p1, t); v.y -= sag * 4 * t * (1 - t); v.y += Math.sin(t * 14 - u * 18) * wave * t; return v; };
        for (let i = 0; i < n; i++) { pt(i / n, p); pt((i + 1) / n, q); O.position.copy(p).lerp(q, 0.5); O.up.set(0, 1, 0); O.lookAt(q); O.scale.set(1, 1, p.distanceTo(q) * 1.08 + 1e-4); O.updateMatrix(); im.setMatrixAt(i, O.matrix); } O.rotation.set(0, 0, 0); im.instanceMatrix.needsUpdate = true; };
    },
    // speed lines hanging in the air round someone
    zoom(n = 14, colour = '#ffffff') {
      const im = new THREE.InstancedMesh(bag.add(new THREE.BoxGeometry(0.035, 0.035, 2.4)), bag.basic(colour, { transparent: true, opacity: 0.8 }), n); im.frustumCulled = false; root.add(im);
      return (u, p, on, up = 1.2) => { im.visible = on > 0.03; if (!im.visible) return; for (let i = 0; i < n; i++) { const f = (u * 2.6 + i * 0.371) % 1, a = i * 2.399; O.position.copy(p).addScaledVector(S.f.right, Math.cos(a) * (0.9 + (i % 3) * 0.25)).addScaledVector(S.f.fwd, 1.5 - f * 6).add(V(0, up + Math.sin(a) * 0.9, 0)); O.rotation.set(0, S.yaw, 0); O.scale.set(on, on, on * Math.sin(Math.PI * f)); O.updateMatrix(); im.setMatrixAt(i, O.matrix); } im.instanceMatrix.needsUpdate = true; };
    },
    // recolour a whole runner (charred, x-rayed): returns on(bool)
    paint(who, make) {
      const list = []; who.root.traverse((o) => { if (o.isMesh && o.material?.isMeshToonMaterial) list.push([o, o.material, bag.add(make(o.material))]); }); let cur = false;
      const on = (v) => { if (v === cur) return; cur = v; for (const [o, a, b] of list) o.material = v ? b : a; }; undo.push(() => on(false)); return on;
    },
    backOut, clamp01,
    dispose() { for (const f of undo) f(); A?.hold?.(null); R?.hold?.(null); for (const g of [S.a, S.r]) if (g) { g.body.scale.set(1, 1, 1); g.body.position.set(0, 0, 0); } bag.dispose(); },
  };
  return S;
}
export { V, clamp01, smooth, backOut };
