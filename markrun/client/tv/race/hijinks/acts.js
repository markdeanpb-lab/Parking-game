// The gags. Each one is a scene with a setup, a hit and a payoff, played to its storyboard (boards.js: same u, same marks)
// and built from the slapstick toolkit (stage.js). ACTS[kind](S) -> update(u), called every frame AFTER the runners have
// been animated, so a gag bends, squashes, launches or dresses the running figure it finds.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LO, V, clamp01, smooth, ease, env, seg, arc, spring, backOut, POSE, pose, windmill, pedal, body } from './stage.js';
import { makeGoose, makeActor, makeCloud, makeRain, CAST, board, signTexture } from './kit.js';

const PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs;
export const ACTS = {};
const box = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
const sph = (r, a = 18, b = 14) => new THREE.SphereGeometry(r, a, b);
const cyl = (a, b, h, n = 16) => new THREE.CylinderGeometry(a, b, h, n);
const shirtOf = (S, who = S.h.who) => S.k.pub(who)?.colour?.primary || '#2a62e0';
const DUST = { colour: '#e8dcc0', size: 0.34 };
const landing = (S) => { const f = S.burst({ n: 12, colour: ['#efe4cb', '#ffffff'], v: 3.2, up: 1.6, g: 3.5, life: 0.75, size: 0.3, geo: new THREE.IcosahedronGeometry(1, 1), fwd: 2.5 }); return f; };

// ---- THE GOOSE: it stands its ground, he hurdles it, it gets hold of his shorts ----
ACTS.goose_chase = (S) => {
  const { a, A, side, B, D } = S, RIP = B + 0.95;
  const g = makeGoose(S.bag, { scale: 1.75 }); S.root.add(g.root);
  const shortsM = a.hips.children.find((c) => c.isMesh), was = shortsM.material;
  const hearts = S.bag.tex(256, 256, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#ff2d5a'; for (let i = 0; i < 9; i++) { const x = 44 + (i % 3) * 84, y = 40 + Math.floor(i / 3) * 84, s = 13; c.beginPath(); c.moveTo(x, y + s * 1.5); c.bezierCurveTo(x - s * 3, y - s * 0.4, x - s * 1.1, y - s * 2.2, x, y - s * 0.7); c.bezierCurveTo(x + s * 1.1, y - s * 2.2, x + s * 3, y - s * 0.4, x, y + s * 1.5); c.fill(); } });
  const boxers = S.bag.mat('#ffffff', { map: hearts }); S.undo.push(() => { shortsM.material = was; });
  const puff = S.bag.M(box(0.62, 0.42, 0.5, 0.16), boxers, 3); puff.visible = false; S.add(puff, a.hips); puff.position.y = -0.03;
  const cloth = S.bag.M(new THREE.PlaneGeometry(0.42, 0.4, 4, 4), S.bag.mat(was.color ? `#${was.color.getHexString()}` : '#223', { side: THREE.DoubleSide }), 2); S.root.add(cloth);
  const feathers = S.burst({ n: 16, colour: '#ffffff', v: 2.4, up: 3.2, g: 2.6, life: 1.7, size: 0.13, geo: new THREE.SphereGeometry(1, 6, 4).scale(0.45, 0.12, 1.3) }), chomp = S.bang('CHOMP!', { bg: '#ff9a1f', size: 1.5 }), rip = S.bang('RRRIP!', { bg: '#ffffff', size: 1.45 });
  const stand = S.spot(2.2, 0.9), f22 = S.fr(2.2), yawIn = Math.atan2(-f22.fwd.x, -f22.fwd.z), dust = S.trail({ ...DUST, n: 14, size: 0.24 });
  const beak = V(), hipsP = V(), BUM = V();
  const clamp = (p) => { g.root.position.set(0, 0, 0); g.root.updateMatrixWorld(true); S.world(g.beakBot, beak); g.root.position.copy(p).sub(beak); }; // (hung from its beak)
  return (u) => {
    S.world(a.hips, hipsP); const back = hipsP.clone().addScaledVector(S.f.fwd, -0.34);
    const shock = u > 0.9 && u < D - 0.2; S.face(shock ? 'shock' : u > -0.6 ? 'effort' : null); if (S.R) S.face(u > B - 0.5 && u < D ? 'happy' : null, S.R);
    if (u < 1.95) { // in the road, wings out, and it is not moving
      const st = u > 0.6 ? abs(sin(u * 11)) : 0; g.root.position.copy(stand).add(V(0, st * 0.16, 0)); g.root.rotation.set(0, yawIn, 0);
      const hk = [[-2.1, 0.45], [-0.6, 0.45], [1.5, 0.5]].some(([t, d]) => u > t && u < t + d) ? 1 : 0;
      g.pose({ t: u, honk: hk, wingL: 0.75 + 0.35 * sin(u * 15), wingR: 0.75 + 0.35 * sin(u * 15 + 0.5), nod: 0.45 * hk - 0.12, waddle: u > 0.6 ? 1.4 : 0 });
      const hop = seg(u, 1.6, 2.35); if (hop > 0) { A.root.position.y += arc(hop, 1.15); pose(a, { hipL: -1.7, hipR: 0.9, kneeL: 0.2, kneeR: 1.6, shL: [-1.8, -0.7], shR: [0.8, 0.9] }, env(hop, 0, 1, 0.25)); }
    } else if (u < 2.4) { // ...so he hurdles it, and it comes after him
      const t = seg(u, 1.95, 2.4), hop = seg(u, 1.6, 2.35); A.root.position.y += hop < 1 ? arc(hop, 1.15) : 0;
      g.root.position.copy(stand).lerp(back.clone().addScaledVector(S.f.fwd, -1.5).add(V(0, -0.9, 0)), ease(t)).add(V(0, arc(t, 0.8), 0)); g.root.rotation.set(0, yawIn + PI * ease(t), 0); g.pose({ t: u, wingL: 1, wingR: 1, honk: 1, nod: 0.6 });
    } else if (u < RIP) { // attached. flapping like a flag
      const tug = sin(u * 13); g.root.rotation.set(0.62 + 0.16 * sin(u * 9), S.yaw + 0.26 * sin(u * 6.5), 0.22 * sin(u * 8), 'YXZ'); g.pose({ t: u, wingL: 0.6 + 0.7 * abs(sin(u * 17)), wingR: 0.6 + 0.7 * abs(sin(u * 17)), nod: 0, waddle: 1.6 });
      clamp(BUM.copy(back).addScaledVector(S.f.fwd, -0.12 - 0.06 * tug).add(V(0, -0.02, 0)));
      const w = env(u, 2.35, RIP + 0.2, 0.2); pose(a, { shR: [1.0, 0.25], elR: -0.2, headY: -2.0 * side * (S.f ? 1 : 1), lean: 0.5 }, w); pose(a, { shL: [-1.5 + sin(u * 18), -0.9], elL: -0.5 }, w); a.torso.rotation.z = 0.1 * tug * w;
      A.root.position.y += abs(sin(u * 11)) * 0.22;
    } else { // the shorts lose
      const t = u - RIP, p0 = S.spot(RIP, 0.75, 0.9, -1.6), p = p0.clone().addScaledVector(S.f.fwd, 2.0 * Math.min(t, 0.8)); p.y = Math.max(p0.y - 0.75, p0.y + 1.6 * t - 6 * t * t);
      g.root.position.copy(p); g.root.rotation.set(t < 0.55 ? -t * 11.4 : 0, S.yaw, 0, 'YXZ'); g.pose({ t: u, honk: t > 0.7 ? abs(sin(u * 6)) : 0, wingL: 0.5, wingR: 0.5, waddle: t > 0.6 ? 1 : 0 });
      const w = env(u, RIP + 0.1, D, 0.25); pose(a, { shL: [0.75, 0.25], shR: [0.75, -0.25], elL: -0.75, elR: -0.75, lean: 0.12, spread: -0.12 }, w); A.root.position.y += abs(sin(u * 12)) * 0.12 * w;
    }
    const bare = u > RIP; shortsM.material = bare ? boxers : was; puff.visible = bare;
    S.world(g.beakBot, beak); cloth.visible = u > 2.4 && u < D + 0.4; cloth.position.copy(beak).add(V(0, bare ? -0.12 : 0, 0)); if (!bare) cloth.position.lerp(back, 0.55); cloth.rotation.set(sin(u * 20) * 0.4, S.yaw + PI / 2, sin(u * 13) * 0.3); cloth.scale.setScalar(bare ? 1 : 0.7);
    feathers(u - 2.4, S.at(back, 0.2)); chomp(u - 2.42, S.at(back, 0.9, -0.4)); rip(u - RIP, S.at(back, 1.1, -0.2)); dust(u, (tb) => (tb > 2.4 && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75));
  };
};

// ---- THE BANANA: a classic, done properly ----
ACTS.banana = (S) => {
  const { a, A, B, D } = S, HIT = 2.6, LAND = 3.35, UP = B + 1.25;
  const ban = new THREE.Group(), skin = S.bag.mat('#ffd92e'), pale = S.bag.mat('#fff3b8');
  for (let i = 0; i < 4; i++) { const p = new THREE.Group(); p.rotation.y = i * PI / 2 + 0.3; const f = S.bag.M(sph(0.2, 14, 8).scale(0.72, 0.2, 2.0).translate(0, 0, 0.38), skin, 2.5); f.rotation.x = 0.36; f.position.y = 0.13; p.add(f); const q = S.bag.M(sph(0.17, 12, 6).scale(0.42, 0.14, 1.75).translate(0, 0.022, 0.4), pale, 0); q.rotation.x = 0.36; q.position.y = 0.14; p.add(q); ban.add(p); }
  const stub = S.bag.M(cyl(0.045, 0.1, 0.3, 10), skin, 2.5); stub.position.y = 0.26; stub.rotation.z = -0.22; ban.add(stub); const tip = S.bag.M(cyl(0.05, 0.05, 0.05, 8), '#5a3418', 1); tip.position.set(0.04, 0.42, 0); ban.add(tip); ban.scale.setScalar(1.9); S.root.add(ban);
  const home = S.spot(HIT, 0.75, 0.05), glint = S.bang('', { bg: '#fff6b0', size: 0.5, dur: 0.35 }), crash = S.bang('SPLAT!', { bg: '#ffd92e', size: 1.6 }), puffs = landing(S), dizzy = S.dizzy(a), skid = S.skid(LAND, UP, { gap: 0.2, w: 0.2 }), dust = S.trail({ ...DUST, n: 22, life: 0.9 });
  const head = V();
  return (u) => {
    const fly = seg(u, HIT, LAND), t = u - LAND, slide = env(u, LAND, UP, 0.12), hop = seg(u, UP, UP + 0.5);
    S.face(u > 0.9 && u < LAND ? 'shock' : u >= LAND && u < D ? 'dizzy' : null); if (S.R) { S.face(u > LAND && u < D ? 'happy' : null, S.R); S.look(S.r, -0.9 * S.side, env(u, LAND, D, 0.4)); }
    if (fly > 0 && fly < 1) { body(a, { y: arc(fly, 1.35) - 0.25 * fly, rx: -1.75 * ease(fly * 1.3) + 1.55 * ease((fly - 0.55) * 2.2) * 0.35, piv: A.hipH + 0.2 }); windmill(a, u, 1, 21); pose(a, { hipL: -1.55, hipR: -1.25, kneeL: 0.15, kneeR: 0.5, spread: 0.45 }, ease(fly * 3)); }
    else if (t >= 0 && u < UP) { // down on his backside, going round and round, at five metres a second
      const down = -(A.hipH - 0.3), wob = spring(t, 20, 6), spin = 4 * PI * (1 - Math.pow(1 - clamp01(t / (UP - LAND)), 1.8)); body(a, { y: down + abs(wob) * 0.18, ry: spin, rx: -0.18, piv: A.hipH, sy: 1 - 0.3 * wob, sx: 1 + 0.18 * wob }); pose(a, POSE.sit); a.legs[0].hp.rotation.x += sin(u * 15) * 0.12; a.head.rotation.z = 0.25 * sin(u * 9);
    } else if (hop > 0 && hop < 1) body(a, { y: arc(hop, 0.75) - (A.hipH - 0.3) * (1 - ease(hop * 1.6)), sy: 1 + 0.18 * sin(PI * hop) });
    if (u < HIT) { ban.position.copy(home); ban.rotation.set(0, 0.4, 0); }
    else { S.world(a.head, head); head.y += 0.6 + (S.a.body.position.y < -0.1 ? 0 : 0.02); const f = seg(u, HIT, HIT + 1.7); // the skin comes down on his head, naturally
      if (f < 1) { ban.position.copy(home).lerp(head, ease(f)).add(V(0, arc(f, 2.6), 0)); ban.rotation.set(u * 11, u * 7, 0); } else { ban.position.copy(head); ban.rotation.set(0.12 + 0.1 * sin(u * 8), u < UP ? a.body.rotation.y + S.yaw : S.yaw, 0.14 + 0.35 * spring(u - HIT - 1.7, 14, 4)); } }
    ban.scale.setScalar(1.9 - 0.45 * seg(u, HIT, HIT + 1.2)); ban.visible = u < D; glint(((u + S.T) % 1.1) - 0.1, home.clone().add(V(0.12, 0.35, 0))); if (u > 1.6) glint(-1, home);
    crash(t, S.at(S.P, 1.9, 0.8)); puffs(t, S.spot(LAND, 0.75, 0.1)); dizzy(env(u, LAND + 0.35, D - 0.3, 0.3), u); skid(u); dust(u, (tb) => (tb > LAND && tb < UP ? 1 : 0), (tb) => S.spot(tb, 0.75));
  };
};

// ---- THE CLOUD: it only rains on him; then it finds something worse ----
ACTS.raincloud = (S) => {
  const { a, A, B, D } = S, ZAP = 2.9;
  const cloud = makeCloud(S.bag, { grey: '#626b82', scale: 1.35 }); S.root.add(cloud); const rain = makeRain(S.bag, 110, { w: 1.9, h: 2.6 }); S.root.add(rain.mesh);
  const pts = [[0, 0], [0.28, -0.55], [0.02, -0.62], [0.34, -1.25], [-0.2, -0.72], [0.04, -0.66], [-0.22, -0.05]], sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), bolt = S.bag.M(new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false }), S.bag.basic('#fff27a'), 3, { cast: false }); S.root.add(bolt);
  const dark = S.paint(A, () => new THREE.MeshBasicMaterial({ color: '#10142e' })), char = S.paint(A, (m) => { const c = m.clone(); c.color.multiplyScalar(0.26); return c; });
  // his skeleton, for as long as it's visible
  const bones = S.bag.basic('#f4fbff', { depthTest: false }), bone = (g, len, r = 0.055) => { const m = new THREE.Mesh(S.bag.add(new THREE.CapsuleGeometry(r, len, 4, 8)), bones); m.position.y = -len / 2; m.renderOrder = 22; m.visible = false; S.add(m, g); sk.push(m); for (const y of [0, -len]) { const e = new THREE.Mesh(S.bag.add(sph(r * 1.6, 8, 6)), bones); e.position.y = y + len / 2; e.renderOrder = 22; m.add(e); } return m; }, sk = [];
  for (const l of a.legs) { bone(l.hp, 0.3); if (l.kn) bone(l.kn, 0.3); } for (const r of a.arms) { bone(r.sh, 0.26, 0.045); bone(r.el, 0.24, 0.045); }
  { const sp = bone(a.torso, 0.62, 0.05); sp.position.y = 0.34; for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(S.bag.add(new THREE.TorusGeometry(0.2 - i * 0.018, 0.028, 6, 20).rotateX(PI / 2)), bones); r.position.y = 0.2 - i * 0.12; r.renderOrder = 22; sp.add(r); } }
  { const st = S.bag.tex(256, 256, (c) => { c.clearRect(0, 0, 256, 256); c.fillStyle = '#f4fbff'; c.beginPath(); c.arc(128, 112, 88, 0, 7); c.fill(); c.fillRect(82, 160, 92, 62); c.fillStyle = '#10142e'; for (const x of [92, 164]) { c.beginPath(); c.arc(x, 116, 25, 0, 7); c.fill(); } c.beginPath(); c.moveTo(128, 138); c.lineTo(114, 164); c.lineTo(142, 164); c.fill(); for (let i = 0; i < 4; i++) c.fillRect(96 + i * 19, 184, 6, 38); }); const s = new THREE.Sprite(S.bag.add(new THREE.SpriteMaterial({ map: st, depthTest: false }))); s.scale.set(0.95, 0.95, 1); s.position.y = 0.42; s.renderOrder = 23; s.visible = false; S.add(s, a.head); sk.push(s); }
  const spikes = []; for (let i = 0; i < 9; i++) { const s = S.bag.M(new THREE.ConeGeometry(0.075, 0.42, 6).translate(0, 0.62, 0), '#2a2422', 2); s.rotation.set((i % 3 - 1) * 0.55, 0, (Math.floor(i / 3) - 1) * 0.6); const g = new THREE.Group(); g.position.y = 0.36; g.add(s); g.visible = false; S.add(g, a.head); spikes.push(g); }
  const bang = S.bang('ZAP!', { bg: '#fff27a', size: 1.7 }), sparks = S.burst({ n: 18, colour: ['#fff27a', '#ffffff', '#8fd8ff'], v: 4.5, up: 4, g: 7, life: 0.8, size: 0.11 }), smoke = S.trail({ n: 20, every: 0.09, life: 1.3, size: 0.26, colour: '#4a4650', rise: 1.5 }), splash = S.trail({ n: 16, every: 0.05, life: 0.35, size: 0.12, colour: '#9fdcff', rise: 0.9 });
  const cp = V(), hd = V();
  return (u) => {
    const come = ease(seg(u, -S.T, 0.5)), go = ease(seg(u, B + 1.7, D)), z = u - ZAP, lit = z > 0 && z < 0.62;
    cp.copy(S.P).add(V(0, A.height + 1.05 + (1 - come) * 1.4 + go * 5 + 0.09 * sin(u * 3), 0)).addScaledVector(S.f.fwd, (1 - come) * 6 - go * 5); cloud.position.copy(cp); const swell = 1 + 0.22 * env(u, 1.9, ZAP + 0.1, 0.4) + 0.2 * spring(z, 18, 6); cloud.scale.setScalar(1.35 * swell * (1 - 0.6 * go)); cloud.rotation.y = Math.atan2(S.k.camera.position.x - cp.x, S.k.camera.position.z - cp.z); cloud.visible = u < D;
    rain.mesh.visible = u > 0.3 && u < B + 1.6 && !lit; rain.mesh.position.copy(cp).add(V(0, -0.35, 0)); rain.update(u * 1.4 + 5, 0.08); splash(u, (tb) => (tb > 0.4 && tb < B + 1.6 ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.05));
    S.world(a.head, hd); bolt.visible = z > -0.02 && z < 0.3; bolt.position.copy(cp).add(V(0, -0.3, 0)); bolt.rotation.set(0, cloud.rotation.y, 0); bolt.scale.set(1.5, Math.max(0.6, (cp.y - hd.y - 0.6) / 1.05), 1);
    const x = lit && Math.floor(z * 17) % 3 !== 2; dark(x); char(!x && z > 0 && u < D - 0.05); for (const m of sk) m.visible = x; for (const s of spikes) s.visible = z > 0.15 && !x && u < D;
    if (z < 0 && u > 0.4) { pose(a, POSE.cower, env(u, 0.4, 3.2, 0.4)); S.face(u > 1.9 ? 'shock' : 'sad'); if (u > 1.9) a.head.rotation.x = -0.5; } else if (lit) { pose(a, { ...POSE.star, shL: [0, -2.2], shR: [0, 2.2] }); body(a, { y: 0.28 + 0.06 * sin(u * 90), rz: 0.05 * sin(u * 80) }); S.face('shock'); } else if (z > 0 && u < D) { const st = env(u, ZAP + 0.6, B + 1.8, 0.3); pose(a, { shL: [0.1, -0.35], shR: [0.1, 0.35], elL: -0.2, elR: -0.2, lean: -0.05, headX: 0.05, headZ: 0.18 * sin(u * 5) }, st); body(a, { rz: 0.07 * sin(u * 6) * st }); S.face('dizzy'); }
    else S.face(null);
    if (S.R) { S.face(z > 0 && u < D ? 'shock' : null, S.R); S.look(S.r, -1.0 * S.side, env(u, ZAP, B + 1.4, 0.3)); }
    bang(z - 0.05, S.at(S.P, A.height + 0.5, 0.6, 0.9)); sparks(z, S.at(S.P, 1.9)); smoke(u, (tb) => (tb > ZAP + 0.6 && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75, A.height - 0.2));
  };
};

// ---- ROCKET SHOES: fizz, ignition, superhero, firework ----
ACTS.rocket_shoes = (S) => {
  const { a, A, B, D } = S, IGN = 2.6, BANG = B + 2.5;
  const flames = a.legs.map((l) => { const g = new THREE.Group(); g.position.set(0, -0.12, -0.05); const f = new THREE.Mesh(S.bag.add(new THREE.ConeGeometry(0.2, 1.1, 12).rotateX(PI).translate(0, -0.6, 0)), S.bag.basic('#ff7a1f')), c = new THREE.Mesh(S.bag.add(new THREE.ConeGeometry(0.11, 0.7, 10).rotateX(PI).translate(0, -0.4, 0)), S.bag.basic('#fff6b0')); g.add(f, c); const can = S.bag.M(cyl(0.11, 0.14, 0.36, 12), '#e03131', 2.5); can.position.set(0, 0.06, -0.16); g.add(can); const band = S.bag.M(cyl(0.125, 0.135, 0.08, 12), '#ffd23f', 1.5); band.position.set(0, 0.02, -0.16); g.add(band); S.add(g, l.an || l.kn); return { g, f, c }; });
  const sparks = S.trail({ n: 16, every: 0.05, life: 0.4, size: 0.09, colour: '#ffe27a', rise: 0.8, basic: true }), smoke = S.trail({ n: 34, every: 0.05, life: 1.3, size: 0.42, colour: '#f1f1f4', rise: 0.5 }), zoom = S.zoom(16), blast = S.burst({ n: 16, colour: ['#ff7a1f', '#ffd23f', '#ffffff'], v: 4.5, up: 2.4, g: 5, life: 0.8, size: 0.24 }), whoosh = S.bang('WHOOSH!', { bg: '#ff8a2a', size: 1.6 });
  const fw = [0, 1].map((i) => S.burst({ n: 40, colour: i ? ['#7ad8ff', '#ffffff', '#b48bff'] : ['#ff5a8a', '#ffd23f', '#7dff9a'], v: 6.5 - i * 2, up: 4.6 - i, g: 3.2, life: 1.1, size: 0.13, floor: false }));
  const high = (u) => (u < IGN ? 0 : 1.0 * ease((u - IGN) / 0.6) + 4.3 * ease((u - B - 1.1) / 1.4)) * (1 - ease((u - BANG - 0.15) / Math.max(0.3, D - BANG - 0.2)));
  return (u) => {
    const on = u > IGN && u < BANG, fz = u < IGN ? seg(u, -S.T, IGN) : 0, y = high(u), flat = env(u, IGN, BANG + 0.3, 0.45);
    for (const [i, f] of flames.entries()) { const p = on ? 1.25 + 0.3 * sin(u * 60 + i * 2) : fz * (0.2 + 0.25 * abs(sin(u * 31 + i))); f.f.scale.set(on ? 1.2 : 0.7, p, on ? 1.2 : 0.7); f.c.scale.copy(f.f.scale); f.f.visible = f.c.visible = p > 0.03 && u < BANG; f.g.visible = u < D; }
    if (u < IGN) { S.face(u > 0.3 ? 'shock' : null); const w = env(u, 0.4, IGN + 0.1, 0.3); pose(a, { headX: 0.75, elL: -1.9, elR: -1.9 }, w); A.root.position.y += abs(sin(u * 14)) * 0.16 * w; }
    else { A.root.position.y += y; body(a, { rx: 1.38 * flat, rz: 0.13 * sin(u * 5) * flat, y: 0.06 * sin(u * 23) }); pose(a, POSE.superman, flat); S.face(u < B - 0.2 ? 'shock' : u < BANG ? 'happy' : u < D ? 'dizzy' : null); }
    if (S.R) { const s = u - B + 0.15, w = env(u, B - 0.2, B + 1.3, 0.25); if (s > 0 && s < 1.5) { body(S.r, { ry: 4 * PI * ease(s / 1.4), rx: 0.2 * w }); windmill(S.r, u, w); } S.face(w > 0 ? 'shock' : null, S.R); }
    sparks(u, (tb) => (tb > -S.T && tb < IGN ? 0.5 + tb * 0.2 : 0), (tb) => S.spot(tb, 0.75, 0.1, -0.2)); smoke(u, (tb) => (tb > IGN && tb < BANG ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.55 + high(tb), -1.1));
    zoom(u, S.at(S.P, y), env(u, IGN + 0.2, B + 1.2)); blast(u - IGN, S.spot(IGN, 0.75, 0.2)); whoosh(u - B + 0.05, S.at(S.P, 2.7, 1.6)); fw.forEach((f, i) => f(u - BANG - i * 0.16, S.spot(BANG, 0.75, 5.8 + i * 0.6)));
  };
};

// ---- THE WASPS: they hold a meeting, form an arrow, and make their point ----
ACTS.wasps = (S) => {
  const { a, A, B, D } = S, N = 18, STING = 2.4, LAND = 3.45;
  const inst = (geo, mat, n) => { const m = new THREE.InstancedMesh(S.bag.add(geo), mat, n); m.frustumCulled = false; S.root.add(m); return m; };
  const bod = inst(sph(0.13, 10, 8).scale(1, 1, 1.5), S.bag.mat('#ffcf1f'), N), str = inst(new THREE.TorusGeometry(0.115, 0.035, 6, 14), S.bag.mat('#1a1420'), N * 2), wng = inst(sph(0.12, 8, 5).scale(1.3, 0.12, 0.6), S.bag.basic('#ffffff', { transparent: true, opacity: 0.75 }), N * 2), eye = inst(sph(0.045, 6, 5), S.bag.mat('#1a1420'), N), stg = inst(new THREE.ConeGeometry(0.035, 0.16, 6).rotateX(-PI / 2), S.bag.mat('#1a1420'), N);
  const bum = S.bag.M(sph(0.3, 16, 12), S.bag.mat('#ff3b3b', { emissive: '#7a0000' }), 3); bum.position.set(0, 0.02, -0.24); S.add(bum, a.hips);
  const ouch = S.bang('YEOWCH!', { bg: '#ff5a5a', size: 1.6 }), puffs = landing(S), dust = S.trail({ ...DUST, n: 22, size: 0.4 }), O = new THREE.Object3D(), o2 = new THREE.Object3D(), nest = S.spot(1.4, -2.3, 2.75), P = V(), T1 = V(), T2 = V(), hp = V();
  const hive = new THREE.Group(), post = S.spot(1.4, -3.4), hy = S.fr(1.4); S.root.add(hive); for (let i = 0; i < 6; i++) { const q = [0.2, 0.4, 0.5, 0.48, 0.36, 0.2][i], m = S.bag.M(new THREE.TorusGeometry(q, 0.13, 8, 20).rotateX(PI / 2), i % 2 ? '#d9a14e' : '#c0853a', 2); m.position.y = -0.2 - i * 0.18; hive.add(m); } hive.add(Object.assign(S.bag.M(sph(0.46, 16, 12).scale(1, 1.2, 1), '#c0853a', 0), {}).translateY(-0.65)); const hole = S.bag.M(cyl(0.15, 0.15, 0.1, 14).rotateX(PI / 2), '#2a1a10', 0); hole.position.set(0, -0.78, 0.56); hive.add(hole); hive.position.copy(S.spot(1.4, -2.3, 3.35)); hive.scale.setScalar(1.25);
  const trunk = S.bag.M(cyl(0.12, 0.2, 4.0, 10).translate(0, 2.0, 0), '#7a5230', 3), bough = S.bag.M(cyl(0.07, 0.11, 1.5, 8).rotateZ(PI / 2), '#7a5230', 2.5); trunk.position.copy(post); bough.position.copy(S.spot(1.4, -2.8, 3.45)); bough.rotation.y = Math.atan2(-hy.right.z, hy.right.x); S.root.add(trunk, bough); for (const [l, y, r] of [[-3.4, 4.2, 0.75], [-3.8, 3.8, 0.55], [-2.9, 4.0, 0.5]]) { const f = S.bag.M(new THREE.IcosahedronGeometry(r, 1), '#5fae3c', 3); f.position.copy(S.spot(1.4, l, y)); S.root.add(f); }
  // the arrow: a shaft and a head, pointing along +z
  const slot = (i) => (i < 8 ? [((i % 2) - 0.5) * 0.34, 0, -0.55 - Math.floor(i / 2) * 0.4] : [((i - 8) % 2 ? 1 : -1) * Math.floor((i - 8) / 2) * 0.36, 0, 0.45 - Math.floor((i - 8) / 2) * 0.32]);
  return (u) => {
    S.world(a.hips, hp); const arrow = ease(seg(u, 1.0, 1.7)), join = ease(seg(u, 0.3, 1.1)), away = ease(seg(u, B + 1.4, D)), strike = u > 2.05 ? ease(seg(u, 2.05, STING)) : 0, back = 2.6 - 2.15 * strike + (u > STING ? 1.0 * ease(seg(u, STING, 3)) : 0) + away * 7;
    const c = nest.clone().lerp(S.at(S.P, 1.35 + 1.5 * (1 - ease(seg(u, 1.45, 1.95))) - 0.35 * strike + away * 3, -back), join), out = ease(seg(u, -1.5, -0.4)); hive.rotation.set(0.14 * sin(u * 23) * env(u, -S.T, 0.2, 0.5), Math.atan2(-hy.fwd.x, -hy.fwd.z), 0.22 * sin(u * 17) * env(u, -S.T, 0.4, 0.5)); hive.visible = trunk.visible = bough.visible = true;
    for (let i = 0; i < N; i++) { const ph = i * 1.37, [sx, , sz] = slot(i); T1.set(sin(u * 6 + ph) * 0.95, sin(u * 8 + ph * 2) * 0.6, cos(u * 5 + ph) * 0.95); T2.copy(S.f.right).multiplyScalar(sx).addScaledVector(S.f.fwd, sz).add(V(0, 0.05 * sin(u * 22 + ph), 0)); T1.multiplyScalar(0.25 + 0.75 * out); P.copy(c).add(T1.lerp(T2, arrow * (u > LAND ? 0.55 : 1)));
      O.position.copy(P); O.rotation.set(0, S.yaw + (1 - arrow) * sin(u * 4 + ph) * 1.6, 0); O.scale.setScalar(away > 0.98 ? 0 : 1.35 * clamp01(out * 3 - (i / N) * 2)); O.updateMatrix(); bod.setMatrixAt(i, O.matrix); const put = (im, j, x, y, z, rz = 0) => { o2.position.set(x, y, z); o2.rotation.set(0, 0, rz); o2.updateMatrix(); im.setMatrixAt(j, o2.matrix.premultiply(O.matrix)); };
      put(str, i * 2, 0, 0, -0.03); put(str, i * 2 + 1, 0, 0, 0.07); put(wng, i * 2, -0.14, 0.13, 0, 0.5 + sin(u * 70 + ph) * 0.6); put(wng, i * 2 + 1, 0.14, 0.13, 0, -0.5 - sin(u * 70 + ph) * 0.6); put(eye, i, 0, 0.04, 0.17); put(stg, i, 0, 0, -0.24); }
    for (const m of [bod, str, wng, eye, stg]) m.instanceMatrix.needsUpdate = true;
    const t = u - STING, f = seg(u, STING, LAND); bum.visible = t > 0 && u < D + 0.3; bum.scale.setScalar(t > 0 ? backOut(t / 0.35) * (1 + 0.13 * sin(u * 12)) : 0.001);
    if (u > 0.7 && t < 0) { S.look(a, 2.0 * (S.side > 0 ? 1 : -1), env(u, 0.7, STING, 0.3)); S.face('shock'); }
    else if (f > 0 && f < 1) { body(a, { y: arc(f, 2.35), rx: -0.2 + 0.55 * f, sy: 1 + 0.22 * sin(PI * f) }); pedal(a, u, 1, 32); pose(a, { ...POSE.grabRear, headX: -0.55 }); S.face('shock'); }
    else if (f >= 1 && u < D) { const q = env(u, LAND, D, 0.3), s = spring(u - LAND, 20, 7); pedal(a, u, q, 34); pose(a, { ...POSE.grabRear, lean: 0.42 }, q); body(a, { sy: 1 - 0.28 * s, sx: 1 + 0.16 * s }); S.face('shock'); } else S.face(null);
    if (S.R) { const w = env(u, B - 0.5, B + 1.6, 0.3); pose(S.r, POSE.cower, w); body(S.r, { sy: 1 - 0.16 * w }); S.face(w > 0.2 ? 'shock' : null, S.R); }
    ouch(t, S.at(hp, 1.5, -0.2)); puffs(u - LAND, S.spot(LAND, 0.75, 0.1)); dust(u, (tb) => (tb > LAND && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.05, -0.3));
  };
};

// ---- THE ICE CREAM VAN: he wants a 99. The rival gets it ----
ACTS.ice_cream = (S) => {
  const { a, A, B, D } = S, HIT = B - 0.7, FALL = 0.55, bag = S.bag; S.lane = [-0.8, 1.5];
  const van = new THREE.Group(); S.root.add(van); const put = (m, x, y, z, p = van) => { m.position.set(x, y, z); p.add(m); return m; };
  put(bag.M(box(2.1, 0.75, 4.4, 0.2), '#ff7fb5', 3), 0, 0.85, 0); put(bag.M(box(2.0, 1.35, 3.1, 0.22), '#fff7e8', 3), 0, 1.85, -0.6); put(bag.M(box(2.08, 0.2, 3.2, 0.08), '#ff7fb5', 2.5), 0, 2.6, -0.6); put(bag.M(box(1.9, 0.95, 1.1, 0.25), '#fff7e8', 3), 0, 1.55, 1.45); put(bag.M(box(1.65, 0.6, 0.1, 0.04), '#8fd3ff', 1.5), 0, 1.72, 1.99);
  for (const [x, z] of [[-1, 1.35], [1, 1.35], [-1, -1.35], [1, -1.35]]) { put(bag.M(cyl(0.42, 0.42, 0.26, 20).rotateZ(PI / 2), '#26232e', 2.5), x, 0.42, z); put(bag.M(cyl(0.2, 0.2, 0.3, 14).rotateZ(PI / 2), '#ffe27a', 1), x, 0.42, z); }
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const w = put(bag.M(box(0.24, 0.26, 0.5, 0.05), i % 2 ? '#ffffff' : '#ff7fb5', 1.5), s * 1.13, 2.36, -1.85 + i * 0.5); w.rotation.z = s * -0.75; }
  for (const s of [-1, 1]) { put(bag.M(box(0.06, 0.62, 1.7, 0.02), '#5c3a52', 1.5), s * 1.0, 1.95, -0.6); put(bag.M(box(0.3, 0.07, 1.8, 0.02), '#ffffff', 1.5), s * 1.13, 1.6, -0.6); }
  const back = board(bag, signTexture(bag, ['MIND THAT', 'CHILD'], { bg: '#ffe27a', w: 512, h: 256 }), 1.4, 0.68, '#26232e', 0.06); put(back, 0, 1.85, -2.2); for (const s of [-1, 1]) put(bag.M(sph(0.09, 10, 8), '#ff3b3b', 1.5), s * 0.85, 0.95, -2.2);
  const cone = new THREE.Group(); put(cone, 0, 2.7, -0.3); const waf = bag.M(new THREE.ConeGeometry(0.5, 1.2, 14).rotateX(PI), '#e8a95a', 3); waf.position.y = 0.6; cone.add(waf);
  const scoop = new THREE.Group(); S.root.add(scoop); const cr = bag.mat('#fff4dc'); const s0 = bag.M(sph(0.58, 20, 14), cr, 3); scoop.add(s0); for (let i = 0; i < 9; i++) { const d = bag.M(sph(0.17, 10, 8), cr, 2); const t = i / 9 * PI * 2; d.position.set(cos(t) * 0.48, -0.3 - (i % 3) * 0.05, sin(t) * 0.48); scoop.add(d); } const flake = bag.M(cyl(0.08, 0.08, 0.85, 8), '#6b3a1e', 2); flake.position.set(0.22, 0.6, 0); flake.rotation.z = -0.35; scoop.add(flake); const cherry = bag.M(sph(0.13, 12, 8), '#e8313f', 2); cherry.position.set(-0.15, 0.62, 0.1); scoop.add(cherry);
  const splat = S.bang('SPLOTCH!', { bg: '#fff4dc', size: 1.7 }), drops = S.burst({ n: 20, colour: ['#fff4dc', '#ffffff', '#ff9bc4'], v: 3.2, up: 3.6, life: 1.1, size: 0.15, geo: new THREE.IcosahedronGeometry(1, 1) }), fumes = S.trail({ n: 16, every: 0.1, life: 0.9, size: 0.26, colour: '#cfd3dc', rise: 0.7 }), hd = V(), top = V();
  const gap = (u) => 9.5 - 1.6 * smooth(0, B - 1.4, u) + 26 * Math.pow(clamp01((u - B - 0.1) / (D - B)), 1.7);
  return (u) => {
    const q = S.road(u, gap(u), -1.35), bump = spring(u - HIT + FALL, 16, 4) * (u > HIT - FALL ? 1 : 0); van.position.copy(q.p); van.position.y += 0.03 * sin(u * 24) + 0.3 * abs(bump); van.rotation.set(0.1 * bump - 0.05 * ease((u - B) * 2), q.yaw, 0.02 * sin(u * 5), 'YXZ'); van.visible = u < D + 0.2;
    van.updateMatrixWorld(true); top.set(0, 1.45, 0); cone.localToWorld(top); const f = seg(u, HIT - FALL, HIT), t = u - HIT; if (S.r) S.world(S.r.head, hd); else hd.copy(S.P).add(V(0, 2, 0)); hd.y += 0.72;
    if (f <= 0) { scoop.position.copy(top); scoop.rotation.set(0, q.yaw, 0.05 * sin(u * 6)); scoop.scale.setScalar(1); } else if (f < 1) { scoop.position.copy(top).lerp(hd, f).add(V(0, arc(f, 1.7), 0)); scoop.rotation.set(-f * 6.3, q.yaw, 0); } else { scoop.position.copy(hd).add(V(0, -0.24, 0)); const s = spring(t, 17, 5); scoop.scale.set(1 + 0.35 * s, 1 - 0.4 * s, 1 + 0.35 * s); scoop.rotation.set(0, S.yaw, 0.12 * sin(u * 7)); } scoop.visible = u < D + 0.2;
    const w = env(u, 0.1, D, 0.35); pose(a, { shL: [-1.75, -0.12], shR: [-1.75 + 0.35 * sin(u * 13), 0.12], elL: -0.15, elR: -0.15, lean: 0.42, headX: -0.3 }, w * (u < B + 0.6 ? 1 : 0.25)); S.face(u > -0.4 && u < HIT ? 'love' : u >= HIT && u < D ? (u < B + 0.6 ? 'shock' : 'happy') : null);
    if (S.r && t > 0) { const s = spring(t, 17, 5), wd = env(u, HIT, D, 0.12); body(S.r, { sy: 1 - 0.38 * s, sx: 1 + 0.2 * s, rz: 0.12 * sin(u * 5) * wd }); pose(S.r, { shL: [-1.35, -0.5], shR: [-1.35, 0.5], elL: -0.2 + 0.3 * sin(u * 9), elR: -0.2 - 0.3 * sin(u * 9), headX: 0.1 }, wd); }
    splat(t, S.at(hd, 0.9, 0.3)); drops(t, hd); fumes(u, (tb) => (tb > -S.T && tb < D ? 1 : 0), (tb) => S.road(tb, gap(tb) - 2.4, -1.0, 0.35).p);
  };
};

// ---- LEAPFROG: straight over the top ----
ACTS.leapfrog = (S) => {
  const { a, r, A, R, B, D } = S, TOUCH = B - 0.45, LAND = B + 0.55; S.lane = [0.05, 0.05]; if (!R) return () => {};
  const boing = S.bang('BOING!', { bg: '#8dff9a', size: 1.6 }), puffs = landing(S), jump = landing(S), dizzy = S.dizzy(r), zoom = S.zoom(12);
  return (u) => {
    const f = seg(u, TOUCH - 0.4, LAND), over = f > 0 && f < 1, t = u - TOUCH, g = S.f.s.m - S.o.s.m; // (his real lead, metres)
    const want = u < TOUCH ? -1.15 + 0.6 * ease(seg(u, TOUCH - 0.4, TOUCH)) : -0.5 + 1.75 * ease(seg(u, TOUCH, LAND + 0.2)), w = env(u, -0.2, D, 0.7); A.root.position.addScaledVector(S.f.fwd, (want - g) * w * 0.85);
    const crouch = env(u, TOUCH - 0.85, TOUCH - 0.35, 0.2);
    if (over) { body(a, { y: arc(f, 2.05), rx: 0.35 * sin(PI * f * 1.4), sy: 1 + 0.12 * sin(PI * f) }); const h = env(u, TOUCH - 0.12, B + 0.05, 0.12); pose(a, { hipL: -1.15, hipR: -1.15, spread: 1.15, kneeL: 0.1, kneeR: 0.1, shL: [-0.95, -0.12], shR: [-0.95, 0.12], elL: 0, elR: 0, lean: 0.45, headX: -0.4 }, env(f, 0, 1, 0.18)); pose(a, { shL: [-0.45, 0], shR: [-0.45, 0] }, h); }
    else { body(a, { y: -0.18 * crouch, sy: 1 - 0.16 * crouch - 0.3 * (u > LAND ? spring(u - LAND, 18, 7) : 0), sx: 1 + 0.08 * crouch }); if (u > LAND + 0.4) pose(a, POSE.tada, env(u, LAND + 0.4, D, 0.2)); }
    { const tap = env(u, 0.9, 3.1, 0.3); pose(a, S.side > 0 ? { shR: [-1.35 + 0.18 * abs(sin(u * 9)), 0], elR: -0.1 } : { shL: [-1.35 + 0.18 * abs(sin(u * 9)), 0], elL: -0.1 }, tap); S.look(r, 0.95 * S.side, env(u, 1.6, 3.3, 0.3)); } // (taps him on the wrong shoulder first)
    S.face(u < TOUCH - 0.4 ? (u > -1 ? 'smug' : null) : u < LAND ? 'happy' : u < D ? 'happy' : null);
    const s = t > 0 ? spring(t, 15, 3.4) : 0; const flat = t > 0 ? 0.36 * (1 - ease(seg(u, D - 0.5, D - 0.1))) : 0; body(r, { sy: 1 - flat - 0.3 * s, sx: 1 + 0.7 * flat + 0.18 * s, rz: u > B + 0.4 ? 0.12 * sin(u * 6) * env(u, B + 0.4, D, 0.4) : 0 }); if (t > 0 && u < D) pose(r, { shL: [0.1, -0.9], shR: [0.1, 0.9], elL: -0.3, elR: -0.3 }, env(u, TOUCH, B + 1.0, 0.1)); S.face(t > -0.05 && u < B + 0.6 ? 'shock' : u >= B + 0.6 && u < D ? 'dizzy' : null, R);
    boing(t, S.at(S.Q, R.height + 0.9, 0.2)); jump(u - TOUCH + 0.4, S.spot(TOUCH - 0.4, 0.05, 0.05, -1)); puffs(u - LAND, S.spot(LAND, 0.05, 0.05, 0.9)); dizzy(env(u, B + 0.7, D - 0.2, 0.3), u); zoom(u, S.at(S.P, 1.2), over ? 0.8 : 0);
  };
};

// ---- THE CARTWHEEL: marked by an expert panel ----
ACTS.cartwheel = (S) => {
  const { a, r, A, B, D } = S, GO = B - 1.4, END = B + 1.15, SET = B + 2.9;
  const judges = [['10', '#ffffff'], ['10', '#ffffff'], ['2', '#ffd23f']].map(([n, bg], i) => { const g = makeGoose(S.bag, { scale: 1.15 }); const card = board(S.bag, signTexture(S.bag, [n], { bg, w: 256, h: 256, sizes: [180] }), 0.66, 0.66, '#1a1420', 0.05), pole = S.bag.M(cyl(0.025, 0.025, 0.7, 6), '#8a5a30', 1); const c = new THREE.Group(); pole.position.y = -0.55; c.add(card, pole); S.root.add(g.root, c); return { g, c, p: S.spot(SET, -3.5 - i * 0.12, 0, 1.7 - i * 1.15), i }; });
  const f0 = S.fr(SET), jy = Math.atan2(f0.fwd.x, f0.fwd.z) + S.side * 0.55, dust = S.trail({ ...DUST, n: 18, size: 0.24 }), rib = S.trail({ n: 26, every: 0.03, life: 0.6, size: 0.13, colour: '#ffd23f', rise: 0.1, basic: true }), rib2 = S.trail({ n: 26, every: 0.03, life: 0.6, size: 0.13, colour: '#ff5a8a', rise: 0.1, basic: true }), stick = landing(S), conf = S.burst({ n: 34, colour: ['#ff5a8a', '#ffd23f', '#5ad1ff', '#7dff9a'], v: 3.4, up: 6, g: 4.4, life: 2.2, size: 0.1, geo: new THREE.BoxGeometry(1.4, 0.2, 1) });
  const ang = (u) => 6 * PI * (seg(u, GO, END) - 0.0) , piv = 1.05;
  const limb = (tb, s) => { const q = ang(tb) + s * PI; return S.spot(tb, 0.75, piv + cos(q) * 1.15, sin(q) * 1.15); };
  return (u) => {
    const on = u > GO && u < END, prep = env(u, -S.T + 0.5, GO, 0.4);
    if (on) { body(a, { rx: ang(u), ry: PI / 2, piv, y: 0.04 + 0.3 * (1 - cos(ang(u))) + 0.12 * abs(sin(ang(u) * 2)) }); pose(a, { ...POSE.star, shL: [0, -2.7], shR: [0, 2.7] }); S.face('happy'); }
    else if (u < GO) { pose(a, { shL: [-0.2, -2.5 + 0.5 * sin(u * 7)], shR: [-0.2, 2.5 - 0.5 * sin(u * 7)], elL: -0.2, elR: -0.2 }, prep); S.face(u > -1.8 ? 'smug' : null); }
    else { const w = env(u, END, D, 0.15), s = spring(u - END, 16, 6); body(a, { sy: 1 - 0.25 * s, sx: 1 + 0.14 * s }); pose(a, POSE.tada, w); S.face(u < D ? 'happy' : null); }
    if (S.R) { const w = env(u, GO, B + 1.5, 0.3); S.look(r, 0.95 * S.side, w * (u > B ? 0.2 : 1)); S.face(w > 0.3 ? 'shock' : null, S.R); if (abs(u - B) < 0.5) pose(r, POSE.cower, env(u, B - 0.5, B + 0.5, 0.2)); }
    for (const j of judges) { j.g.root.position.copy(j.p); j.g.root.rotation.set(0, jy + 0.2 * (j.i - 1), 0); const up = backOut(seg(u, B + 1.75 + j.i * 0.3, B + 2.0 + j.i * 0.3)); j.g.pose({ t: u + j.i, wingL: up * 0.8, wingR: up * 0.8, honk: j.i < 2 && up > 0.5 ? abs(sin(u * 7)) : 0, nod: j.i === 2 ? 0.3 : 0 }); j.c.position.copy(j.p).add(V(sin(jy) * 0.3, 0.6 + 1.45 * up, cos(jy) * 0.3)); j.c.rotation.set(0, jy, 0.06 * sin(u * 5 + j.i)); j.c.visible = up > 0.03; }
    dust(u, (tb) => (tb > GO && tb < END ? 1 : 0), (tb) => S.spot(tb, 0.75)); rib(u, (tb) => (tb > GO && tb < END ? 1 : 0), (tb) => limb(tb, 0)); rib2(u, (tb) => (tb > GO && tb < END ? 1 : 0), (tb) => limb(tb, 1)); stick(u - END, S.spot(END, 0.75)); conf(u - END - 0.1, S.spot(END + 0.6, 0.75, 1.2));
  };
};

// ---- THE TOW: Maureen has brought the tug-of-war team ----
ACTS.hill_rope = (S) => {
  const { a, r, A, B, D } = S, SNAP = B + 1.5, HOOK = 0.6;
  const team = [CAST.maureen, CAST.stall, CAST.sherpa].map((c, i) => { const m = makeActor(S.bag, c, { hideBib: true, vest: i === 0 ? '#d8ff1f' : null }); S.root.add(m.root); return m; });
  const rope = S.rope('#e0a94a', 0.055, 26), dust = S.trail({ ...DUST, n: 30, every: 0.045, size: 0.36 }), skid = S.skid(HOOK + 0.2, SNAP, { gap: 0.18 }), twang = S.bang('TWANG!', { bg: '#ffb03a', size: 1.5 }), heap = landing(S), hl = V(), hr = V(), th = V();
  const heave = (u) => Math.pow(Math.max(0, sin((u - HOOK) * PI / 1.5 * 2 - 0.5)), 2);
  return (u) => {
    const on = u > HOOK && u < SNAP, w = env(u, HOOK, SNAP + 0.15, 0.25), hv = heave(u), fall = ease(seg(u, SNAP, SNAP + 0.45)); let front = null;
    team.forEach((m, i) => { const q = S.road(Math.min(u, SNAP + 0.1), 6.4 + i * 1.35 + hv * 0.35, 0.75 + (i % 2 ? 0.4 : -0.4)); m.r.set('run'); m.r.update(1 / 60, { speed: 3.6, rate: 1.1, slope: 0.12, effort: 1 }); m.root.position.copy(q.p); m.root.rotation.set(0, q.yaw, 0);
      pose(m.rig, { shL: [-0.35 - 0.5 * hv, -0.15], shR: [0.75 - 0.4 * hv, 0.1], elL: -1.2, elR: -1.0, lean: 0.55 + 0.25 * hv }); if (fall > 0) { body(m.rig, { rx: 1.5 * backOut(fall), y: arc(clamp01(fall), 0.5) - 0.55 * fall, piv: 0.8 }); pose(m.rig, POSE.belly, fall); } m.r.hold(fall > 0.3 ? 'dizzy' : 'effort'); m.root.visible = u < D + 0.3; if (i === 0) { S.world(m.rig.arms[1].hand, th); front = th.clone(); } });
    if (on) { body(a, { rx: -0.5 - 0.16 * hv, piv: 0.05, y: 0.04 * abs(sin(u * 40)), rz: 0.08 * sin(u * 3.1) }); pose(a, POSE.ski, w); a.head.rotation.x = 0.42; S.face(u < 1.5 ? 'shock' : 'happy'); } else if (u >= SNAP && u < D) { const t = u - SNAP; body(a, { rx: 0.25 * spring(t, 12, 4) }); windmill(a, u, env(u, SNAP, SNAP + 0.8, 0.15)); S.face(t < 0.7 ? 'shock' : 'happy'); } else S.face(null);
    if (S.R) { S.look(r, 0.9 * S.side, env(u, B - 1, B + 1, 0.4)); S.face(u > B - 0.8 && u < D ? 'shock' : null, S.R); }
    S.world(a.arms[0].hand, hl); S.world(a.arms[1].hand, hr); hl.lerp(hr, 0.5); const back = S.road(u, 11, 0.75, 1.1).p;
    if (u < HOOK) { const f = seg(u, -0.4, HOOK); rope(front, f > 0 ? front.clone().lerp(hl, ease(f)).add(V(0, arc(f, 1.6), 0)) : front.clone().add(V(0, -0.7, 0)).addScaledVector(S.f.fwd, -1.2), 0.25, 0.1, u); } else if (u < SNAP) rope(back, hl, 0.02 + 0.2 * (1 - hv), 0.02, u); else rope(hl, hl.clone().addScaledVector(S.f.fwd, -1.4 - 0.4 * sin(u * 7)).add(V(0, -0.5 + 0.2 * sin(u * 11), 0)), 0.1, 0.12, u); if (u > D) rope(null);
    dust(u, (tb) => (tb > HOOK + 0.1 && tb < SNAP ? 0.7 + 0.8 * heave(tb) : 0), (tb) => S.spot(tb, 0.75)); skid(u); twang(u - SNAP, S.at(S.P, 1.7, 2.2)); heap(u - SNAP - 0.35, S.road(SNAP + 0.1, 7.6, 0.75).p);
  };
};

// ---- THE PENNY FARTHING: his legs remember the week's cycling ----
ACTS.pedal_legs = (S) => {
  const { a, r, A, B, D, bag } = S, POP = 0.6, TIP = B + 1.85, LAND = B + 2.75, RAD = 1.02;
  const bike = new THREE.Group(); S.root.add(bike); const wheel = (rad, n, col = '#2b2733') => { const g = new THREE.Group(); g.add(bag.M(new THREE.TorusGeometry(rad, 0.055, 8, 40).rotateY(PI / 2), col, 2.5)); const sp = bag.mat('#d7dde8'); for (let i = 0; i < n; i++) { const s = new THREE.Mesh(bag.add(cyl(0.014, 0.014, rad * 2, 5)), sp); s.rotation.x = (i / n) * PI; g.add(s); } g.add(bag.M(cyl(0.09, 0.09, 0.2, 10).rotateZ(PI / 2), '#ffd23f', 1.5)); return g; };
  const big = wheel(RAD, 10); big.position.y = RAD; const small = wheel(0.3, 5); small.position.set(0, 0.3, -1.32); bike.add(big, small);
  const curve = new THREE.CatmullRomCurve3([V(0, RAD * 2 + 0.2, 0.05), V(0, RAD * 2 + 0.12, -0.3), V(0, RAD * 1.6, -0.86), V(0, 0.8, -1.28), V(0, 0.32, -1.32)]); bike.add(bag.M(new THREE.TubeGeometry(curve, 24, 0.055, 8), '#e03131', 2.5)); const seat = bag.M(box(0.36, 0.12, 0.5, 0.06), '#7a4a2a', 2); seat.position.set(0, RAD * 2 + 0.26, -0.22); bike.add(seat); const bar = bag.M(cyl(0.035, 0.035, 0.95, 8).rotateZ(PI / 2), '#d7dde8', 2); bar.position.set(0, RAD * 2 + 0.62, 0.42); bike.add(bar); const stem = bag.M(cyl(0.04, 0.04, 0.6, 8), '#e03131', 2); stem.position.set(0, RAD * 2 + 0.34, 0.28); stem.rotation.x = 0.45; bike.add(stem); for (const s of [-1, 1]) bike.add(Object.assign(bag.M(box(0.03, 1.0, 0.05, 0.01), '#2b2733', 1), { name: 'fork' })).children.at(-1).position.set(s * 0.12, RAD * 1.5, 0.05);
  const hat = new THREE.Group(); hat.add(bag.M(cyl(0.26, 0.28, 0.42, 18).translate(0, 0.22, 0), '#1d1a26', 2.5), bag.M(cyl(0.45, 0.45, 0.045, 20), '#1d1a26', 2), bag.M(cyl(0.285, 0.285, 0.09, 18).translate(0, 0.08, 0), '#e03131', 0)); S.add(hat, a.head); hat.position.y = 0.76;
  const poof = S.burst({ n: 16, colour: '#ffffff', v: 3, up: 2.6, g: 2, life: 0.7, size: 0.4, geo: new THREE.IcosahedronGeometry(1, 1) }), crash = S.bang('CRUNCH!', { bg: '#ff8a5a', size: 1.6 }), puffs = landing(S), dizzy = S.dizzy(a), bits = S.burst({ n: 14, colour: ['#2b2733', '#e03131', '#d7dde8'], v: 3, up: 4.4, life: 1.6, size: 0.12, geo: new THREE.BoxGeometry(1, 0.3, 0.3) });
  const dist = (u) => (u - POP) * 4.6, SEAT = RAD * 2 + 0.36 - A.hipH;
  return (u) => {
    const on = u > POP && u < TIP, k2 = backOut(seg(u, POP, POP + 0.35)); hat.visible = u > POP + 0.1 && u < D; hat.scale.setScalar(Math.max(0.01, k2)); hat.rotation.z = 0.12;
    if (u < POP) { const w = seg(u, -S.T, POP); pedal(a, u, env(u, -S.T, POP + 0.1, 0.4), 18 + 14 * w); A.root.position.y += 0.28 * w * abs(sin(u * 7)); pose(a, { shL: [-1.4, -0.2], shR: [-1.4, 0.2], elL: -0.3, elR: -0.3 }, w); S.face(u > -1 ? 'shock' : null); }
    const wob = 0.06 * sin(u * 3.4) + (u > TIP - 0.8 ? 0.12 * sin(u * 13) * seg(u, TIP - 0.8, TIP) : 0);
    if (on) { bike.position.copy(S.P); bike.scale.setScalar(k2); bike.rotation.set(0, S.yaw, wob, 'YXZ'); A.root.position.y += SEAT * k2; body(a, { rz: -wob * 0.4, dz: -0.18 }); a.root = a.root; const c = dist(u) / RAD; pose(a, { hipL: -0.95 + 0.42 * sin(c), hipR: -0.95 - 0.42 * sin(c), kneeL: 0.95 + 0.4 * cos(c), kneeR: 0.95 - 0.4 * cos(c), shL: [-1.15, -0.3], shR: [-1.15, 0.3], elL: -0.35, elR: -0.35, lean: 0.05, twist: 0, headX: -0.05 }); if (u > B - 0.7 && u < B + 0.9) { pose(a, { shR: [-2.7, 0.45], elR: -0.8 + 0.3 * sin(u * 12) }, env(u, B - 0.7, B + 0.9, 0.2)); S.look(a, -0.7 * S.side); } S.face(u > TIP - 0.6 ? 'shock' : 'smug'); }
    big.rotation.x = dist(Math.min(u, TIP)) / RAD; small.rotation.x = dist(Math.min(u, TIP)) / 0.3; bike.visible = u > POP && u < D + 0.3;
    if (u >= TIP) { const t = u - TIP, f = seg(u, TIP, LAND), p = S.spot(TIP, 0.75, 0, 1.6 * (1 - Math.exp(-3 * t))); bike.position.copy(p); bike.scale.setScalar(1); bike.rotation.set(0.35 * spring(t, 6, 2), S.fr(TIP) && S.yaw, wob * 0 + 1.45 * ease(t / 0.9) * S.side, 'YXZ'); // over the handlebars
      if (f < 1) { A.root.position.y += SEAT * (1 - f) + arc(f, 1.0); body(a, { rx: 2 * PI * ease(f) }); pose(a, { ...POSE.star, hipL: -1, hipR: -1, kneeL: 1.4, kneeR: 1.4, spread: 0.2 }, 0.8); S.face('shock'); } else if (u < D) { const s = spring(u - LAND, 17, 6); body(a, { sy: 1 - 0.35 * s, sx: 1 + 0.2 * s }); S.face('dizzy'); } else S.face(null); }
    if (S.R) { const w = env(u, B - 1, B + 1.3, 0.4); pose(r, { headX: -0.65, headY: 0.75 * S.side }, w); S.face(w > 0.4 ? 'shock' : null, S.R); }
    poof(u - POP, S.spot(POP, 0.75, 1.0)); crash(u - TIP, S.spot(TIP, 0.75, 1.2, 1.2)); bits(u - TIP, S.spot(TIP, 0.75, 1.0, 0.8)); puffs(u - LAND, S.spot(LAND, 0.75)); dizzy(env(u, LAND + 0.1, D, 0.2), u);
  };
};

// ---- FRONT CRAWL: he brings his own lane; something else is using it ----
ACTS.front_crawl = (S) => {
  const { a, r, A, B, D, bag } = S, DIVE = 0.9, OUT = B + 1.55, LAND = B + 2.3;
  const water = new THREE.Group(); S.root.add(water); const pool = new THREE.Mesh(bag.add(cyl(1.55, 1.7, 0.4, 40).scale(0.82, 1, 1.75)), bag.mat('#2fb8f0', { transparent: true, opacity: 0.86 })); pool.position.y = 0.18; const rim = new THREE.Mesh(bag.add(new THREE.TorusGeometry(1.58, 0.17, 10, 48).rotateX(PI / 2).scale(0.82, 1, 1.75)), bag.mat('#ffffff')); rim.position.y = 0.36; water.add(pool, rim); const waves = [0.55, 0.95, 1.25].map((q) => { const m = new THREE.Mesh(bag.add(new THREE.TorusGeometry(q, 0.03, 6, 40).rotateX(PI / 2).scale(0.8, 1, 1.75)), bag.basic('#d9f6ff')); m.position.y = 0.4; water.add(m); return m; });
  const pud = new THREE.Group(); S.root.add(pud); { const f = S.fr(DIVE + 0.1); pud.position.copy(S.spot(DIVE + 0.1, 0.6, 0.03)); pud.rotation.y = Math.atan2(f.fwd.x, f.fwd.z); for (const [r, c, y] of [[1.75, '#ffffff', 0], [1.62, '#2fb8f0', 0.012], [1.05, '#7fdcff', 0.024]]) { const m = new THREE.Mesh(bag.add(new THREE.CircleGeometry(r, 36).rotateX(-PI / 2).scale(1, 1, 1.5)), bag.basic(c, { polygonOffset: true, polygonOffsetFactor: -4 })); m.position.set(y * 9, y, -y * 12); pud.add(m); } } const duck = new THREE.Group(); duck.add(bag.M(sph(0.2, 14, 10).scale(0.9, 0.75, 1.2).translate(0, 0.14, 0), '#ffd23f', 2.5), bag.M(sph(0.13, 12, 8).translate(0, 0.36, 0.14), '#ffd23f', 2.5), bag.M(new THREE.ConeGeometry(0.06, 0.15, 8).rotateX(PI / 2).translate(0, 0.35, 0.31), '#ff7a1a', 1.5)); duck.position.set(-0.5, 0.02, 0.9); duck.rotation.y = 2.6; pud.add(duck);
  const cap = bag.M(sph(0.5, 20, 12).scale(1, 1, 1), '#ff3b6b', 2.5); cap.geometry = bag.add(new THREE.SphereGeometry(0.47, 20, 12, 0, PI * 2, 0, PI * 0.42)); cap.position.y = 0.4; S.add(cap, a.head); const gog = new THREE.Group(); for (const s of [-1, 1]) { const l = bag.M(new THREE.TorusGeometry(0.11, 0.035, 8, 18), '#1a1420', 1); l.position.set(s * 0.15, 0.44, 0.42); gog.add(l); const m = new THREE.Mesh(bag.add(new THREE.CircleGeometry(0.1, 16)), bag.basic('#7ae0ff', { transparent: true, opacity: 0.55 })); m.position.copy(l.position); gog.add(m); } S.add(gog, a.head);
  const shark = new THREE.Group(); S.root.add(shark); const sb = bag.M(sph(0.55, 20, 14).scale(0.85, 0.85, 1.9), '#6d8299', 3), belly = bag.M(sph(0.5, 18, 12).scale(0.8, 0.7, 1.8), '#eef4f8', 0); belly.position.y = -0.16; const finS = new THREE.Shape([new THREE.Vector2(0.38, 0), new THREE.Vector2(-0.42, 0), new THREE.Vector2(-0.34, 0.72)]), fin = bag.M(new THREE.ExtrudeGeometry(finS, { depth: 0.09, bevelEnabled: false }).translate(0, 0, -0.045).rotateY(-PI / 2), '#6d8299', 2.5); fin.position.y = 0.4; const tail = bag.M(new THREE.ConeGeometry(0.42, 0.75, 4).scale(0.25, 1, 1).rotateX(PI / 2), '#6d8299', 2.5); tail.position.z = -1.15; const jaw = new THREE.Group(); jaw.position.set(0, -0.12, 0.6); const jm = bag.M(sph(0.36, 14, 10).scale(0.9, 0.35, 1.1).translate(0, -0.05, 0.2), '#eef4f8', 2.5); jaw.add(jm); const mouth = bag.M(sph(0.33, 12, 8).scale(0.85, 0.5, 0.9), '#8a1f34', 0); mouth.position.set(0, -0.08, 0.68); shark.add(sb, belly, fin, tail, jaw, mouth); for (let i = 0; i < 7; i++) { const t = bag.M(new THREE.ConeGeometry(0.06, 0.15, 4).rotateX(PI), '#ffffff', 1); const q = (i / 6 - 0.5) * 2; t.position.set(q * 0.3, -0.04, 0.92 - q * q * 0.18); shark.add(t); } for (const s of [-1, 1]) { const e = bag.M(sph(0.09, 10, 8), '#ffffff', 1.5); e.position.set(s * 0.4, 0.2, 0.55); shark.add(e); const p = bag.M(sph(0.05, 8, 6), '#1a1420', 0); p.position.set(s * 0.46, 0.2, 0.61); shark.add(p); const br = bag.M(box(0.2, 0.05, 0.05, 0.02), '#1a1420', 0); br.position.set(s * 0.4, 0.33, 0.62); br.rotation.set(0, s * 0.5, s * 0.45); shark.add(br); }
  const sp = { colour: ['#7fdcff', '#ffffff', '#c8f2ff'], geo: new THREE.IcosahedronGeometry(1, 1) }, splash = S.burst({ ...sp, n: 30, v: 4, up: 5.2, life: 1.0, size: 0.2, fwd: 2 }), splash2 = S.burst({ ...sp, n: 34, v: 4.4, up: 6, life: 1.1, size: 0.22, fwd: 3 }), spray = S.trail({ n: 30, every: 0.04, life: 0.6, size: 0.17, colour: '#e6faff', rise: 1.2 }), chomp = S.bang('CHOMP!', { bg: '#7fdcff', size: 1.6 }), puffs = landing(S);
  return (u) => {
    const dive = seg(u, DIVE - 0.45, DIVE), sw = env(u, DIVE, OUT + 0.05, 0.12), wk = backOut(seg(u, DIVE - 0.1, DIVE + 0.35)) * (1 - ease(seg(u, OUT + 0.4, LAND + 0.2))); water.visible = wk > 0.02; water.position.copy(S.P); water.rotation.y = S.yaw; water.scale.set(wk, Math.max(0.01, wk), wk); waves.forEach((m, i) => { m.scale.setScalar(1 + 0.08 * sin(u * 8 + i * 2)); }); rim.scale.setScalar(1 + 0.025 * sin(u * 11));
    duck.position.y = 0.04 + 0.04 * sin(u * 6); duck.rotation.y = 0.5 + 0.4 * sin(u * 2); pud.visible = u < DIVE + 1.5; const gear = u > -S.T && u < D; cap.visible = gog.visible = gear;
    if (dive > 0 && dive < 1) { body(a, { rx: 1.5 * ease(dive), y: arc(dive, 1.0) - 0.45 * dive }); pose(a, POSE.superman, ease(dive * 2)); S.face('effort'); }
    else if (u >= DIVE && u < OUT) { const s = u * 7.5; body(a, { rx: 1.5, rz: 0.3 * sin(s), y: -0.45 + 0.05 * sin(u * 9), piv: 0.95 }); pose(a, { shL: [-1.5 + -(s % (2 * PI)) + PI, -0.2], shR: [-1.5 - ((s + PI) % (2 * PI)) + PI, 0.2], elL: -0.25, elR: -0.25, hipL: 0.25 * sin(u * 26), hipR: -0.25 * sin(u * 26), kneeL: 0.12, kneeR: 0.12, spread: 0.1, lean: -0.12, headX: -0.62 }); S.look(a, u > 3.0 && u < B - 0.7 ? 1.9 * S.side : 0.45 * sin(s)); S.face(u > 3.2 ? 'shock' : 'effort'); }
    else if (u >= OUT) { const f = seg(u, OUT, LAND), t = u - LAND; if (f < 1) { body(a, { y: arc(f, 2.0), rx: 1.5 * (1 - ease(f * 1.4)), sy: 1.12 }); pedal(a, u, 1, 34); pose(a, { ...POSE.grabRear, headX: -0.4 }); S.face('shock'); } else if (u < D) { const s = spring(t, 18, 7); body(a, { sy: 1 - 0.28 * s }); pedal(a, u, env(u, LAND, D, 0.15), 32); S.face('shock'); } else S.face(null); }
    else S.face(u > -1.5 && u < DIVE ? 'smug' : null);
    const jump = seg(u, OUT - 0.3, OUT + 0.85), pr = env(u, 2.2, D, 0.4), away = 2.9 - 1.3 * ease(seg(u, 2.6, OUT)); shark.visible = u > 2.2 && u < D; shark.position.copy(S.P).addScaledVector(S.f.fwd, -away + 0.6 * sin(PI * jump)).addScaledVector(S.f.right, 0.35 * sin(u * 3.2) * (1 - jump)).add(V(0, -0.42 + (pr - 1) * 0.6 + arc(jump, 2.0), 0)); shark.rotation.set(jump > 0 && jump < 1 ? -0.75 + 1.6 * jump : 0, S.yaw + 0.25 * cos(u * 3.2) * (1 - jump), 0, 'YXZ'); jaw.rotation.x = jump > 0 && jump < 0.42 ? 0.75 : jump > 0 && jump < 1 ? 0.05 : 0.1; tail.rotation.y = 0.5 * sin(u * 11); if (jump <= 0 || jump >= 1) for (const c of shark.children) c.visible = c === fin; else for (const c of shark.children) c.visible = true;
    if (S.R) { const w = env(u, B - 0.9, B + 1.2, 0.3); S.look(r, 1.0 * S.side, w); pose(r, { headX: 0.35 }, w); S.face(w > 0.3 ? 'shock' : null, S.R); }
    splash(u - DIVE, S.spot(DIVE, 0.75, 0.3)); splash2(u - OUT + 0.12, S.spot(OUT, 0.75, 0.3)); spray(u, (tb) => (tb > DIVE && tb < OUT ? 1 : 0), (tb) => S.spot(tb, 0.75 + (Math.round(tb / 0.04) % 2 ? 0.55 : -0.55), 0.4, 0.3)); chomp(u - OUT - 0.05, S.at(S.P, 1.8, -0.9)); puffs(u - LAND, S.spot(LAND, 0.75)); void sw;
  };
};

// ---- THE STOPWATCH: his interval coach, and it does not do rest days ----
ACTS.lap_counter = (S) => {
  const { a, r, A, B, D, bag } = S, GO = 2.6, DIE = B + 1.4; const POSTED = S.spot(GO, -1.4, 0, 0.9);
  const w = new THREE.Group(); S.root.add(w); const bodyG = new THREE.Group(); bodyG.position.y = 1.25; w.add(bodyG); bodyG.add(bag.M(cyl(0.72, 0.72, 0.34, 36).rotateX(PI / 2), '#ffb81f', 3)); const btn = bag.M(cyl(0.13, 0.13, 0.26, 12), '#e03131', 2.5); btn.position.y = 0.86; bodyG.add(btn); for (const s of [-1, 1]) { const b = bag.M(cyl(0.08, 0.08, 0.2, 10), '#d7dde8', 2); b.position.set(s * 0.56, 0.62, 0); b.rotation.z = -s * 0.75; bodyG.add(b); }
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const ct = cv.getContext('2d'), tx = bag.add(new THREE.CanvasTexture(cv)); tx.colorSpace = THREE.SRGBColorSpace; let shown = null; const draw = (key) => { if (key === shown) return; shown = key; const c = ct; c.fillStyle = '#fffdf5'; c.beginPath(); c.arc(128, 128, 128, 0, 7); c.fill(); c.strokeStyle = '#1a1420'; c.lineWidth = 5; for (let i = 0; i < 12; i++) { const t = i * PI / 6; c.beginPath(); c.moveTo(128 + cos(t) * 108, 128 + sin(t) * 108); c.lineTo(128 + cos(t) * 120, 128 + sin(t) * 120); c.stroke(); } c.fillStyle = '#1a1420'; c.textAlign = 'center'; c.textBaseline = 'middle'; if (key === 'dead') { c.lineWidth = 12; c.lineCap = 'round'; for (const x of [84, 172]) { c.beginPath(); c.moveTo(x - 18, 86); c.lineTo(x + 18, 122); c.moveTo(x + 18, 86); c.lineTo(x - 18, 122); c.stroke(); } c.beginPath(); c.arc(128, 194, 26, PI, 0); c.stroke(); } else if (key === 'cross') { c.lineWidth = 14; c.lineCap = 'round'; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(128 + s * 66, 62); c.lineTo(128 + s * 22, 86); c.stroke(); c.beginPath(); c.arc(128 + s * 42, 110, 13, 0, 7); c.fill(); } c.beginPath(); c.ellipse(128, 180, 36, 26, 0, 0, 7); c.fill(); } else { c.font = `${key.length > 1 ? 112 : 176}px "Lilita One","Arial Black",sans-serif`; c.fillStyle = key === 'GO!' ? '#18a34a' : '#e03131'; c.fillText(key, 128, 138); } tx.needsUpdate = true; }; draw('cross');
  for (const z of [1, -1]) { const f = new THREE.Mesh(bag.add(new THREE.CircleGeometry(0.61, 36)), bag.basic('#ffffff', { map: tx })); f.position.z = z * 0.176; if (z < 0) f.rotation.y = PI; bodyG.add(f); }
  const limb = (x, y, len, col = '#2b2733', p = bodyG) => { const g = new THREE.Group(); g.position.set(x, y, 0); g.add(bag.M(new THREE.CapsuleGeometry(0.055, len, 4, 8).translate(0, -len / 2, 0), col, 2)); p.add(g); return g; }; const arms = [-1, 1].map((s) => { const g = limb(s * 0.7, 0.05, 0.6); const h = bag.M(sph(0.13, 12, 8), '#ffffff', 2); h.position.y = -0.68; g.add(h); return g; }), legs = [-1, 1].map((s) => { const g = limb(s * 0.28, -0.62, 0.55); const f = bag.M(box(0.22, 0.15, 0.42, 0.06), '#e03131', 2); f.position.set(0, -0.62, 0.08); g.add(f); return g; });
  const disc = a.legs.map(() => { const m = new THREE.Mesh(bag.add(new THREE.RingGeometry(0.12, 0.52, 24, 1).rotateY(PI / 2)), bag.mat(shirtOf(S), { transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })); S.root.add(m); return m; });
  const go = S.bang('GO!', { bg: '#5dff8a', size: 1.7 }), dust = S.trail({ ...DUST, n: 34, every: 0.035, size: 0.46, life: 1.0 }), zoom = S.zoom(16), flop = landing(S), hp = V();
  return (u) => {
    const run = u > GO && u < D, dead = ease(seg(u, DIE, DIE + 0.4)), past = ease(seg(u, GO, GO + 0.7)), q = S.spot(Math.min(u, DIE + 0.1), -0.2 + 2.2 * past, 0, 1.9 - 3.7 * past - 0.7 * ease(seg(u, B - 0.5, DIE))); const boot = env(u, GO - 0.35, GO + 0.3, 0.12), big = 1.45 - 0.45 * past; if (u < GO) q.copy(POSTED); else if (past < 1) q.lerpVectors(POSTED, q, past); w.position.copy(q); w.scale.setScalar(big); w.rotation.set(-1.5 * dead - 0.35 * boot, u < GO ? Math.atan2(-S.f.fwd.x + S.f.right.x * S.side * 1.1 * seg(u, 1.4, 2), -S.f.fwd.z + S.f.right.z * S.side * 1.1 * seg(u, 1.4, 2)) : S.yaw + PI * (1 - past), 0, 'YXZ'); w.position.y += abs(sin(u * 12)) * 0.12 * (1 - dead) + 0.12 * dead; w.visible = u < D + 0.3;
    const lap = u < -0.8 ? 'cross' : u < 0.4 ? '3' : u < 1.6 ? '2' : u < GO ? '1' : u < GO + 0.9 ? 'GO!' : u < DIE ? 'cross' : 'dead'; draw(lap); const tk = [-0.8, 0.4, 1.6, GO].reduce((m, t) => (u >= t ? spring(u - t, 16, 6) : m), 0); bodyG.scale.setScalar(1 + 0.2 * tk + 0.05 * dead * sin(u * 9)); legs.forEach((l, i) => { l.rotation.x = dead > 0.5 ? 0.3 : sin(u * 14 + i * PI) * 0.9; }); if (boot > 0) legs[S.side > 0 ? 1 : 0].rotation.x = -2.1 * boot; arms[0].rotation.set(0, 0, dead > 0.3 ? -1.4 : -0.6 - 0.3 * sin(u * 14)); arms[1].rotation.set(u < GO ? -2.6 : -1.2 + sin(u * 14) * 0.8, 0, dead > 0.3 ? 1.4 : 0.35);
    S.world(a.hips, hp); const k2 = env(u, GO, D, 0.25); disc.forEach((m, i) => { m.visible = k2 > 0.05; m.position.copy(hp).addScaledVector(S.f.right, (i ? 1 : -1) * 0.17).add(V(0, -A.hipH * 0.55, 0)); m.rotation.set(u * 30, S.yaw, 0, 'YXZ'); m.scale.setScalar(k2); });
    if (u > -0.9 && u < GO) { const c = env(u, 1.6, GO + 0.05, 0.2); S.look(a, -0.95 * S.side, env(u, -0.9, 1.9, 0.3)); body(a, { sy: 1 - 0.12 * c }); pose(a, { lean: 0.5 * c + a.torso.rotation.x * (1 - c) }, c); S.face(u > 0.5 ? 'effort' : 'shock'); }
    else if (run) { const fl = seg(u, GO, GO + 0.75); if (fl < 1) A.root.position.y += arc(fl, 1.0); pedal(a, u, k2, 44); pose(a, { lean: 0.55, headX: -0.35, shL: [0.5 + 0.9 * sin(u * 30), -0.2], shR: [0.5 - 0.9 * sin(u * 30), 0.2], elL: -1.5, elR: -1.5 }, k2); body(a, { sy: 1 - 0.1 * k2, rx: 0.7 * env(u, GO, GO + 0.8, 0.2) }); if (fl < 1) pose(a, POSE.grabRear, 1 - fl); S.face(fl < 1 ? 'shock' : u < B + 1 ? 'effort' : 'happy'); } else S.face(null);
    if (S.R) { const s = seg(u, B - 0.1, B + 1.1); if (s > 0 && s < 1) { body(r, { ry: 2 * PI * ease(s) }); windmill(r, u, 0.8 * sin(PI * s)); } S.face(u > B - 0.3 && u < B + 1.6 ? 'shock' : null, S.R); }
    go(u - GO, S.at(S.P, 1.9, -0.6)); dust(u, (tb) => (tb > GO && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.05, -0.4)); zoom(u, S.P, env(u, GO, B + 1.3)); flop(u - DIE - 0.35, S.spot(DIE, -0.6, 0.05, -1.6));
  };
};

// ---- THE GUNS: leg day was cancelled ----
ACTS.flex_hill = (S) => {
  const { a, r, A, R, B, D, bag } = S, PUMP = 1.4, LIFT = B - 0.65, DROP = B + 0.95, skin = a.arms[0].hand.material;
  const muscle = a.arms.map((m) => { const g = bag.M(sph(0.2, 16, 12).scale(1, 1.15, 1), skin, 3); g.position.y = -0.17; S.add(g, m.sh); const f = bag.M(sph(0.15, 14, 10).scale(1, 1.3, 1), skin, 3); f.position.y = -0.14; S.add(f, m.el); return [g, f]; }), chest = [-1, 1].map((s) => { const m = bag.M(sph(0.2, 16, 12).scale(1, 0.8, 0.7), S.k.shirt(S.h.who), 3); m.position.set(s * 0.17, 0.5, 0.2); S.add(m, a.torso); return m; });
  const pop = S.bang('POP!', { bg: '#ffb03a', size: 1.4 }), steam = S.trail({ n: 14, every: 0.1, life: 0.7, size: 0.18, colour: '#ffffff', rise: 1.6 }), thud = landing(S), dizzy = S.dizzy(r), glint = S.bang('', { bg: '#ffffff', size: 0.6, dur: 0.4 }), hd = V();
  return (u) => {
    const grow = u < PUMP ? 0.35 * seg(u, 0.2, PUMP) * (0.7 + 0.3 * sin(u * 14)) : backOut((u - PUMP) / 0.35), big = Math.max(0.001, grow * (1 - ease(seg(u, D - 0.3, D)))) * (1 + 0.05 * sin(u * 10)); for (const [m, f] of muscle) { m.scale.setScalar(big * 1.35); f.scale.setScalar(big * 1.1); } for (const c of chest) c.scale.setScalar(big); body(a, { sx: 1 + 0.13 * clamp01(big), sy: 1 + 0.04 * clamp01(big) });
    const fl = env(u, -S.T + 0.4, LIFT, 0.4), hold = env(u, LIFT - 0.1, DROP, 0.2), f2 = env(u, DROP + 0.1, D, 0.2); pose(a, { ...POSE.flex, elL: -2.0 - 0.35 * sin(u * 7), elR: -2.0 - 0.35 * sin(u * 7) }, fl); pose(a, POSE.lift, hold); pose(a, { ...POSE.flex, elL: -2.1 - 0.3 * sin(u * 8), elR: -2.1 - 0.3 * sin(u * 8 + 1) }, f2); S.face(u > -1.5 && u < 0.6 ? 'effort' : u >= 0.6 && u < LIFT ? 'smug' : u >= LIFT && u < DROP ? 'effort' : u >= DROP && u < D ? 'smug' : null);
    if (R) { const up = ease(seg(u, LIFT - 0.05, LIFT + 0.4)) * (1 - ease(seg(u, DROP - 0.35, DROP))), over = S.P.clone().add(V(0, A.height + 0.1, 0)); if (up > 0) { R.root.position.lerp(over, up); body(r, { rx: 1.5 * up, ry: 0, rz: 0.12 * sin(u * 10) * up, y: -0.95 * up, piv: 0.95 }); pose(r, { ...POSE.star, shL: [-1.2 + 0.8 * sin(u * 16), -1.3], shR: [-1.2 - 0.8 * sin(u * 16), 1.3] }, up); pedal(r, u, up * 0.7, 20); } else if (u > DROP) { const s = spring(u - DROP, 17, 5); body(r, { sy: 1 - 0.36 * s, sx: 1 + 0.2 * s, rz: 0.1 * sin(u * 6) * env(u, DROP, D, 0.3) }); } S.face(u > LIFT - 0.4 && u < DROP ? 'shock' : u >= DROP && u < D ? 'dizzy' : null, R); dizzy(env(u, DROP + 0.2, D, 0.2), u); thud(u - DROP, S.spot(DROP, LO, 0.05, 0, S.h.other)); }
    S.world(a.head, hd); pop(u - PUMP, S.at(hd, 1.3)); steam(u, (tb) => (tb > 0 && tb < PUMP ? 1 : 0), (tb) => S.spot(tb, 0.75, A.height - 0.4)); glint(u - DROP - 0.6, S.at(hd, 0.2, 0.3, 0.9));
  };
};

// ---- THE BUTTON: it said DO NOT PRESS ----
ACTS.incline_button = (S) => {
  const { a, r, A, B, D, bag } = S, PRESS = 0.95, ROLL = 2.2, SLIP = 3.7, LAND = B - 0.25, UP = B + 0.75;
  const ped = new THREE.Group(); S.root.add(ped); const pole = bag.M(cyl(0.16, 0.24, 1.15, 14), '#3b3f52', 2.5); pole.position.y = 0.57; const top = bag.M(cyl(0.36, 0.36, 0.14, 24), '#ffd23f', 2.5); top.position.y = 1.2; const red = bag.M(sph(0.27, 20, 10).scale(1, 0.7, 1), bag.mat('#ff2f2f', { emissive: '#5a0000' }), 2.5); red.position.y = 1.28; const sg = board(bag, signTexture(bag, ['DO NOT', 'PRESS'], { bg: '#ffffff', fg: '#e03131', w: 512, h: 320 }), 1.25, 0.78, '#1a1420', 0.06); sg.position.set(0, 2.05, -0.1); const sp = bag.M(cyl(0.03, 0.03, 1.0, 6), '#3b3f52', 1); sp.position.set(0, 1.6, -0.15); ped.add(pole, top, red, sg, sp); const f1 = S.fr(PRESS); ped.position.copy(S.spot(PRESS, -0.5, 0, 0.35)); ped.rotation.y = Math.atan2(-f1.fwd.x, -f1.fwd.z) + PI; sg.rotation.y = 0;
  const mill = new THREE.Group(), tilt = new THREE.Group(); mill.add(tilt); S.root.add(mill); const put = (m, x, y, z) => { m.position.set(x, y, z); tilt.add(m); return m; }; put(bag.M(box(1.35, 0.24, 2.9, 0.08), '#e8ecf4', 3), 0, 0.14, 0.95); put(bag.M(box(1.0, 0.06, 2.75, 0.02), '#26232e', 1), 0, 0.27, 0.95); const slats = Array.from({ length: 9 }, () => put(new THREE.Mesh(bag.add(box(0.98, 0.02, 0.08, 0.005)), bag.basic('#ffd23f')), 0, 0.31, 0)); for (const s of [-1, 1]) { const u1 = put(bag.M(box(0.1, 1.5, 0.12, 0.03), '#e8ecf4', 2.5), s * 0.62, 0.95, 2.2); u1.rotation.x = 0.1; put(bag.M(box(0.1, 0.1, 1.0, 0.04), '#e03131', 2), s * 0.62, 1.15, 1.75); } const con = put(bag.M(box(1.4, 0.62, 0.16, 0.06), '#26232e', 2.5), 0, 1.75, 2.3); con.rotation.x = -0.25;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 112; const ct = cv.getContext('2d'), tx = bag.add(new THREE.CanvasTexture(cv)); let shown = -1; const read = (n) => { if (n === shown) return; shown = n; ct.fillStyle = '#12060a'; ct.fillRect(0, 0, 256, 112); ct.fillStyle = '#ff4a3d'; ct.font = '84px "Lilita One","Arial Black",sans-serif'; ct.textAlign = 'center'; ct.textBaseline = 'middle'; ct.fillText(`${n}%`, 128, 62); tx.needsUpdate = true; }; read(0); for (const z of [1, -1]) { const s = new THREE.Mesh(bag.add(new THREE.PlaneGeometry(1.1, 0.48)), bag.basic('#ffffff', { map: tx })); s.position.set(0, 1.77, 2.3 + z * 0.1); s.rotation.x = z > 0 ? -0.25 : 0.25; s.rotation.y = z > 0 ? 0 : PI; tilt.add(s); }
  const clunk = S.bang('CLUNK!', { bg: '#ff6a5a', size: 1.35 }), splat = S.bang('SPLAT!', { bg: '#ffffff', size: 1.6 }), poof = S.burst({ n: 14, colour: '#ffffff', v: 2.6, up: 1.8, g: 2, life: 0.6, size: 0.36, geo: new THREE.IcosahedronGeometry(1, 1) }), puffs = landing(S), dizzy = S.dizzy(a), skid = S.skid(LAND, UP, { w: 0.24 }), dust = S.trail({ ...DUST, n: 18 });
  const off = (u) => -1.25 * env(u, SLIP + 0.1, UP + 0.6, 0.45);
  return (u) => {
    red.position.y = 1.28 - 0.12 * env(u, PRESS, PRESS + 0.5, 0.08); red.scale.setScalar(1 + 0.12 * abs(sin(u * 5)) * (u < PRESS ? 1 : 0)); pose(a, { shR: S.side < 0 ? undefined : null, lean: 0.25 }, 0); const slap = env(u, PRESS - 0.45, PRESS + 0.3, 0.2); { const k = S.side > 0 ? 1 : 0; pose(a, k ? { shR: [-1.5, 1.35], elR: 0 } : { shL: [-1.5, -1.35], elL: 0 }, slap); }
    const on = u > ROLL && u < D, k2 = backOut(seg(u, ROLL, ROLL + 0.3)), inc = 0.55 * ease(seg(u, ROLL + 0.35, SLIP - 0.1)), gone = ease(seg(u, SLIP + 0.2, B + 0.5)); read(Math.round(inc / 0.55 * 40)); mill.visible = on && gone < 0.98; mill.position.copy(S.P).addScaledVector(S.f.fwd, -0.75 + gone * 14); mill.rotation.y = S.yaw; mill.scale.setScalar(Math.max(0.01, k2)); tilt.rotation.x = -inc; slats.forEach((m, i) => { m.position.z = 2.25 - ((u * (4 + inc * 9) + i * 0.3) % 2.7); });
    const deck = 0.3 + sin(inc) * 0.75;
    if (u > ROLL && u < SLIP) { const w = seg(u, ROLL, ROLL + 0.25); A.root.position.y += deck * w; pedal(a, u, 0.3 + inc, 30); pose(a, { lean: 0.35 + inc * 0.6, headX: -0.2 }, w); S.face('shock'); }
    else if (u >= SLIP && u < LAND) { const f = seg(u, SLIP, LAND); A.root.position.y += deck * (1 - f) + arc(f, 0.85); body(a, { rx: 1.5 * ease(f * 1.6), y: -0.55 * f, dz: off(u) }); pose(a, POSE.belly); windmill(a, u, 0.6 * (1 - f)); S.face('shock'); }
    else if (u >= LAND && u < UP) { const s = spring(u - LAND, 18, 6); body(a, { rx: 1.5, y: -0.6 + 0.14 * abs(s), dz: off(u), sx: 1 + 0.15 * s }); pose(a, POSE.belly); a.legs[0].kn.rotation.x = 1.2 + 0.4 * sin(u * 9); a.legs[1].kn.rotation.x = 1.0 - 0.4 * sin(u * 9); S.face('dizzy'); }
    else if (u >= UP && u < D) { const f = seg(u, UP, UP + 0.55); body(a, { rx: 1.5 * (1 - ease(f)), y: arc(f, 0.7) - 0.6 * (1 - ease(f)), dz: off(u) }); S.face('dizzy'); } else if (u < ROLL && u > -1) S.face(u < PRESS ? 'love' : u < PRESS + 0.7 ? 'happy' : 'shock'); else S.face(null);
    if (S.R) { S.look(r, 0.9 * S.side, env(u, SLIP, B + 1.2, 0.3)); S.face(u > LAND && u < D ? 'happy' : null, S.R); }
    clunk(u - PRESS, ped.position.clone().add(V(0, 2.9, 0))); poof(u - ROLL, S.spot(ROLL, 0.75, 0.5)); splat(u - LAND, S.at(S.P, 1.5, -0.6)); puffs(u - LAND, S.spot(LAND, 0.75, 0.05, -1)); skid(u); dizzy(env(u, LAND + 0.25, D - 0.3, 0.25), u); dust(u, (tb) => (tb > LAND && tb < UP ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.05, -1.1));
  };
};

// ---- THE FOIL BLANKET: superb in a headwind ----
ACTS.foil_cape = (S) => {
  const { a, r, A, B, D, bag } = S, OPEN = 2.3, CUT = B + 1.7, LAND = B + 2.35;
  const mat = bag.mat('#e6edf7', { side: THREE.DoubleSide, emissive: '#5a6680', flatShading: true }), cape = bag.M(new THREE.PlaneGeometry(1.35, 1.7, 8, 10).translate(0, -0.85, 0), mat, 2.5), base0 = cape.geometry.attributes.position.array.slice(); S.root.add(cape);
  const dome = new THREE.Group(); S.root.add(dome); const cg = new THREE.SphereGeometry(1.75, 24, 10, 0, PI * 2, 0, PI * 0.4); dome.add(bag.M(cg, mat, 3)); for (let i = 0; i < 12; i++) { const s = new THREE.Mesh(bag.add(new THREE.TorusGeometry(1.765, 0.022, 5, 20, PI * 0.4).rotateZ(PI / 2 - PI * 0.4)), bag.basic(i % 2 ? '#ffffff' : '#8fa3c4')); s.rotation.y = (i / 12) * PI * 2; dome.add(s); } const lines = [0, 1, 2, 3].map(() => S.rope('#f2f2f2', 0.018, 1));
  const whump = S.bang('WHUMP!', { bg: '#dbe6ff', size: 1.6 }), thud = S.bang('THUD!', { bg: '#ffffff', size: 1.5 }), puffs = landing(S), dizzy = S.dizzy(a), leaves = S.trail({ n: 20, every: 0.1, life: 1.2, size: 0.13, colour: '#d98f2b', rise: 1.4, grow: 3.5, geo: new THREE.BoxGeometry(1.4, 0.15, 0.9) }), nk = V(), sh = V(), e = V();
  const lift = (u) => (u < OPEN ? 0 : u < CUT ? 2.45 * ease(seg(u, OPEN, OPEN + 1.0)) + 0.14 * sin(u * 3) : (2.45 + 0.14 * sin(CUT * 3)) * Math.max(0, 1 - Math.pow(seg(u, CUT + 0.12, LAND), 2)));
  return (u) => {
    const y = lift(u), sw = 0.24 * sin(u * 2.6) * env(u, OPEN + 0.3, CUT, 0.4), up = u > OPEN && u < CUT; S.world(a.neck, nk);
    cape.visible = u < OPEN + 0.05 || (u > LAND - 0.1 && u < D); if (cape.visible && u < OPEN + 0.1) { cape.position.copy(nk).addScaledVector(S.f.fwd, -0.3); const g = 0.75 + 0.75 * seg(u, -S.T, OPEN); cape.rotation.set(g + 0.1 * sin(u * 9), S.yaw, 0, 'YXZ'); const p = cape.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const q = -base0[i * 3 + 1]; p.setZ(i, sin(q * 4.2 - u * 15) * 0.17 * q + sin(base0[i * 3] * 5 + u * 9) * 0.05); } p.needsUpdate = true; } else if (cape.visible) { cape.position.copy(nk).add(V(0, 0.75, 0)).addScaledVector(S.f.fwd, 0.5); cape.rotation.set(0.28, S.yaw, 0.06 * sin(u * 8), 'YXZ'); } // it lands on top of him
    A.root.position.y += y;
    const op = u < CUT ? backOut(seg(u, OPEN, OPEN + 0.4)) : 1; dome.visible = u > OPEN && u < D; const dp = S.P.clone().add(V(0, y + A.height + 1.05, 0)).addScaledVector(S.f.fwd, -0.35); if (u >= CUT) dp.copy(S.spot(CUT, 0.75, 2.6 + A.height + 1.05 + (u - CUT) * 2.6, -0.3 - (u - CUT) * 3)); dome.position.copy(dp); dome.position.y -= 1.0; dome.scale.set(op, op * (1 + 0.05 * sin(u * 11)), op); dome.rotation.set(-0.16, S.yaw, sw * 0.8, 'YXZ');
    dome.updateMatrixWorld(); lines.forEach((l, i) => { if (!up) return l(null); const q = i * PI / 2 + PI / 4; e.set(cos(q) * 1.66, 0.55, sin(q) * 1.66); dome.localToWorld(e); S.world(a.arms[cos(q) > 0 ? 1 : 0].sh, sh); l(sh, e, 0); });
    if (up) { body(a, { rz: sw, piv: A.height + 1 }); pedal(a, u, 1, 24); pose(a, { shL: [-0.5 + 0.6 * sin(u * 14), -1.2], shR: [-0.5 - 0.6 * sin(u * 14), 1.2], elL: -0.4, elR: -0.4, headX: 0.5 }); S.face('shock'); } else if (u >= CUT && u < LAND) { windmill(a, u, 1, 26); pedal(a, u, 1, 30); S.face('shock'); } else if (u >= LAND && u < D) { const s = spring(u - LAND, 16, 5); body(a, { sy: 1 - 0.5 * s, sx: 1 + 0.32 * s }); S.face('dizzy'); } else S.face(u > 0 ? 'effort' : u > -1.4 ? 'smug' : null);
    if (S.R) { const w = env(u, B - 1.2, B + 1.5, 0.4); pose(r, { headX: -0.6 }, w); S.look(r, 0.6 * S.side, w); S.face(w > 0.3 ? 'happy' : null, S.R); }
    whump(u - OPEN, S.at(S.P, A.height + 2.4)); thud(u - LAND, S.at(S.P, 2.6, 0.6)); puffs(u - LAND, S.spot(LAND, 0.75)); dizzy(u > LAND ? env(u, LAND, D, 0.15) : 0, u); leaves(u, (tb) => (tb > -S.T && tb < OPEN + 0.6 ? 1 : 0), (tb) => S.spot(tb, 0.75 + 1.4 * sin(tb * 40), 0.8 + abs(sin(tb * 17)), 2.5));
  };
};

// ---- MARATHON LEGS: they were promised a rest ----
ACTS.marathon_legs = (S) => {
  const { a, r, A, B, D, bag } = S, GIVE = 2.4;
  const tor = new THREE.Group(); S.root.add(tor); const shell = bag.M(sph(0.5, 20, 12).scale(1, 0.72, 1.2), '#4f9a3e', 3); shell.position.y = 0.42; tor.add(shell); for (let i = 0; i < 7; i++) { const p = bag.M(cyl(0.13, 0.16, 0.05, 6), '#7cc65f', 1.5); const q = i ? (i / 6) * PI * 2 : 0, e = i ? 0.75 : 0; p.position.set(sin(q) * 0.5 * sin(e), 0.42 + 0.36 * cos(e), cos(q) * 0.6 * sin(e)); p.rotation.set(cos(q) * e, 0, -sin(q) * e); tor.add(p); } const hd = new THREE.Group(); hd.position.set(0, 0.5, 0.66); tor.add(hd); hd.add(bag.M(sph(0.22, 16, 12).scale(0.9, 1, 1.05).translate(0, 0.1, 0.06), '#a9d86e', 2.5)); const bnd = bag.M(new THREE.TorusGeometry(0.2, 0.045, 8, 20).rotateX(PI / 2), '#ff3b6b', 1.5); bnd.position.set(0, 0.2, 0.05); hd.add(bnd); for (const s of [-1, 1]) { const e = bag.M(sph(0.065, 10, 8), '#ffffff', 1.5); e.position.set(s * 0.1, 0.13, 0.25); hd.add(e); const p = bag.M(sph(0.032, 6, 5), '#1a1420', 0); p.position.set(s * 0.1, 0.13, 0.31); hd.add(p); } const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => { const g = new THREE.Group(); g.position.set(x * 0.36, 0.26, z * 0.4); g.add(bag.M(new THREE.CapsuleGeometry(0.1, 0.16, 4, 8).translate(0, -0.12, 0), '#a9d86e', 2)); tor.add(g); return g; }); for (const s of [-1, 1]) { const b = board(bag, signTexture(bag, ['1'], { bg: '#ffffff', w: 256, h: 200, sizes: [150] }), 0.46, 0.36, '#1a1420', 0.03); b.position.set(s * 0.5, 0.42, 0); b.rotation.set(0, s * PI / 2, 0); tor.add(b); } tor.scale.setScalar(1.25);
  const sag = S.bang('PFFFT', { bg: '#cfe8ff', size: 1.4 }), sweat = S.trail({ n: 16, every: 0.12, life: 0.7, size: 0.09, colour: '#8fdcff', rise: 0.6 }), dust = S.trail({ ...DUST, n: 10, size: 0.18 }), hp = V();
  const noodle = a.legs.map((l) => [l.hp.scale.clone(), l.kn?.scale.clone()]); S.undo.push(() => a.legs.forEach((l, i) => { l.hp.scale.copy(noodle[i][0]); l.kn?.scale.copy(noodle[i][1]); }));
  return (u) => {
    const wob = env(u, -1.4, GIVE + 0.2, 0.9), flat = ease(seg(u, GIVE, GIVE + 0.55)) * (1 - backOut(seg(u, D - 0.55, D - 0.1))), w = env(u, -1.4, D, 0.5), sc = 1 - 0.56 * flat + 0.05 * sin(u * 9) * w; for (const [i, l] of a.legs.entries()) { l.hp.scale.set(1 + 0.2 * flat, sc, 1 + 0.2 * flat); l.hp.rotation.z += (0.4 * sin(u * 7.5 + i * 1.7) * wob + (i ? 0.75 : -0.75) * flat); if (l.kn) l.kn.rotation.z = -1.3 * (0.4 * sin(u * 7.5 + i * 1.7 + 0.8) * wob) + (i ? -0.9 : 0.9) * flat; }
    body(a, { y: -(A.hipH * 0.56) * flat - 0.08 * wob * abs(sin(u * 7.5)), rz: 0.1 * sin(u * 5) * w }); pose(a, { shL: [0.15 + 0.35 * sin(u * 6), -0.25], shR: [0.15 - 0.35 * sin(u * 6), 0.25], elL: -0.15, elR: -0.15, lean: 0.55, headX: 0.1 - 0.35 * flat, headZ: 0.2 * sin(u * 4) }, w * (0.35 + 0.65 * flat)); S.face(u > -1.2 && u < 0.6 ? 'effort' : u < GIVE ? (u > 0 ? 'shock' : null) : u < B + 0.5 ? 'sad' : u < D ? 'shock' : null);
    if (u > B + 0.3 && u < D) S.look(a, 1.1 * S.side, env(u, B + 0.3, D, 0.3));
    const q = S.spot(u, 2.0, 0, -5 + 6.6 * ease(seg(u, B - 0.9, D + 0.3))); tor.visible = u > B - 1.3 && u < D + 0.3; tor.position.copy(q); tor.position.y += abs(sin(u * 13)) * 0.05; tor.rotation.set(0, S.yaw, 0.06 * sin(u * 13)); legs.forEach((l, i) => { l.rotation.x = 0.8 * sin(u * 13 + (i % 3 ? PI : 0)); }); hd.rotation.set(-0.12, u > B + 1.2 ? -0.75 * S.side * env(u, B + 1.2, D + 0.3, 0.3) : 0, 0);
    if (S.R) { S.face(u > B - 0.3 && u < D ? 'happy' : null, S.R); S.look(r, 0.7 * S.side, env(u, B - 0.6, B + 0.9, 0.3)); }
    S.world(a.head, hp); sag(u - GIVE - 0.1, S.at(hp, 1.2, 0.4)); sweat(u, (tb) => (tb > -1.2 && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75 + 0.4 * sin(tb * 30), A.height - 0.5 - (tb > GIVE + 0.3 ? 0.5 : 0))); dust(u, (tb) => (tb > GIVE && tb < D ? 1 : 0), (tb) => S.spot(tb, 0.75));
  };
};

// ---- BUBBLE WRAP: he has another race tomorrow ----
ACTS.bubble_wrap = (S) => {
  const { a, r, A, B, D, bag } = S, KNOCK = B - 0.6, POP = B + 1.6, N = 120, RAD = 1.45;
  const plast = bag.mat('#8fdcff', { transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }), ball = new THREE.Group(); S.root.add(ball); const shell = new THREE.Mesh(bag.add(new THREE.IcosahedronGeometry(1, 4)), plast); shell.renderOrder = 5; ball.add(shell); const bub = new THREE.InstancedMesh(bag.add(new THREE.SphereGeometry(0.085, 10, 8)), bag.mat('#ffffff', { transparent: true, opacity: 0.62, emissive: '#2c6f94', depthWrite: false }), N); bub.frustumCulled = false; bub.renderOrder = 6; ball.add(bub); { const O = new THREE.Object3D(); for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + 0.5) / N, q = Math.sqrt(1 - y * y), t = i * 2.39996; O.position.set(cos(t) * q, y, sin(t) * q); O.updateMatrix(); bub.setMatrixAt(i, O.matrix); } } const tape = bag.M(new THREE.TorusGeometry(1.01, 0.05, 6, 48).scale(1, 1, 2.2), '#e03131', 0); ball.add(tape); const tag = board(bag, signTexture(bag, ['FRAGILE'], { bg: '#ffffff', fg: '#e03131', w: 512, h: 200 }), 0.95, 0.38, '#e03131', 0.02); tag.position.set(0, 0.1, 1.05); ball.add(tag);
  const boing = S.bang('BOING!', { bg: '#a8ecff', size: 1.6 }), pop = S.bang('BANG!', { bg: '#ffffff', size: 1.9 }), bits = S.burst({ n: 46, colour: ['#f3fcff', '#dff5ff', '#ffffff'], v: 5, up: 5.5, g: 6, life: 1.5, size: 0.12, geo: new THREE.IcosahedronGeometry(1, 1) }), puffs = landing(S), dizzy = S.dizzy(a), dust = S.trail({ ...DUST, n: 16, size: 0.26 });
  const hop = (u) => { const t = u - KNOCK; if (t < 0) return u > 1 ? 0.12 * abs(sin(u * 6)) : 0; const f = t / 0.95; return f < 1 ? arc(f, 1.9) : f < 1.7 ? arc((f - 1) / 0.7, 0.7) : arc(clamp01((f - 1.7) / 0.6), 0.3); };
  return (u) => {
    const grow = 0.55 + 0.45 * backOut(seg(u, 0.1, 0.9)), k2 = backOut(seg(u, -S.T + 0.3, -S.T + 0.9)) * grow, on = u > -S.T + 0.3 && u < POP, y = hop(u), roll = u > 0.9 ? 2.7 * (u - 0.9) + (u > KNOCK ? 1.8 * (u - KNOCK) : 0) : 0, s = u > KNOCK ? spring(u - KNOCK, 16, 4) : 0, tw = seg(u, 0.8, 1.2); // rolling, properly
    ball.visible = on; ball.position.copy(S.P).add(V(0, RAD * grow * 0.92 + y, 0)); const sr = RAD * k2; ball.scale.set(sr * (1 + 0.18 * s), sr * (1 - 0.25 * s), sr * (1 + 0.18 * s)); ball.quaternion.setFromAxisAngle(V(0, 1, 0), S.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), roll));
    if (on && u > 0) { body(a, { rx: roll, y: (RAD * grow * 0.92 - 0.95) * tw + y, piv: 0.95 + 0.15, sx: 1, sy: 1 }); pose(a, { ...POSE.star, shL: [0, -2.0], shR: [0, 2.0], spread: 0.6 }, tw); S.face(u < 1 ? 'happy' : u < KNOCK ? 'shock' : 'dizzy'); } else if (u >= POP && u < D) { const f = seg(u, POP, POP + 0.6); body(a, { y: arc(f, 0.8), sy: 1 - 0.3 * (f >= 1 ? spring(u - POP - 0.6, 17, 6) : 0), rz: 0.1 * sin(u * 7) }); windmill(a, u, 1 - f); S.face('dizzy'); } else S.face(u > -1.6 ? 'smug' : null);
    if (S.r) { const t = u - KNOCK, w = env(u, KNOCK, B + 1.1, 0.12); if (t > 0 && t < 1.7) { body(r, { rz: 0.45 * S.side * spring(t, 9, 2.4), sx: 1 - 0.2 * spring(t, 16, 5) }); windmill(r, u, w); } S.face(w > 0.1 ? 'shock' : u > B + 1.1 && u < D ? 'happy' : null, S.R); }
    boing(u - KNOCK, S.at(S.P, 2.9, 0.4, -0.5)); pop(u - POP, S.at(S.P, 1.6)); bits(u - POP, S.at(S.P, 1.3)); puffs(u - KNOCK - 0.95, S.spot(KNOCK + 0.95, 0.75)); dizzy(env(u, POP + 0.3, D, 0.2), u); dust(u, (tb) => (tb > 0.9 && tb < KNOCK ? 1 : 0), (tb) => S.spot(tb, 0.75));
  };
};

// ---- THE MOMENT: the deciding pass. He's got a rope, and he's been practising ----
ACTS.lasso_reel = (S) => {
  const { a, r, A, R, B, D, bag } = S, THROW = B - 4.4, CATCH = B - 3.7, SLING = B - 0.85, LAND = B + 0.85; if (!R) return () => {};
  const hat = new THREE.Group(); const felt = '#b5753f'; hat.add(bag.M(cyl(0.27, 0.36, 0.4, 18).scale(1, 1, 1.15).translate(0, 0.2, 0), felt, 2.5), bag.M(cyl(0.375, 0.375, 0.09, 18).scale(1, 1, 1.1).translate(0, 0.05, 0), '#e03131', 0)); const br = new THREE.CylinderGeometry(0.72, 0.72, 0.05, 28, 1), bp = br.attributes.position; for (let i = 0; i < bp.count; i++) { const x = bp.getX(i); bp.setY(i, bp.getY(i) + x * x * 0.42); } br.computeVertexNormals(); hat.add(bag.M(br, felt, 2.5)); S.add(hat, a.head); hat.position.y = 0.76;
  const loop = bag.M(new THREE.TorusGeometry(0.62, 0.06, 8, 36).rotateX(PI / 2), '#f0b64a', 2.5); S.root.add(loop); const rope = S.rope('#f0b64a', 0.05, 22), yee = S.bang('YEE-HAW!', { bg: '#ffd23f', size: 1.7, dur: 0.9 }), got = S.bang('GOTCHA!', { bg: '#ff8a3a', size: 1.6 }), twang = S.bang('TWANNNG!', { bg: '#ffffff', size: 1.7 }), dust = S.trail({ ...DUST, n: 30, every: 0.045, size: 0.36 }), dustR = S.trail({ ...DUST, n: 26, every: 0.05, size: 0.32 }), zoom = S.zoom(18), puffs = landing(S), dizzy = S.dizzy(r), hl = V(), hr = V(), wst = V(), lp = V();
  return (u) => {
    const ski = env(u, CATCH + 0.1, SLING + 0.1, 0.2), f = seg(u, SLING, LAND), pull = 0.5 + 0.5 * sin((u - CATCH) * 6); hat.visible = u < D + 0.3; hat.scale.setScalar(backOut(seg(u, -S.T, -S.T + 0.3)) || 0.01);
    const g = S.f.s.m - S.o.s.m, back = env(u, CATCH - 0.5, B - 0.05, 0.9); A.root.position.addScaledVector(S.f.fwd, -1.35 * back * clamp01(1 - Math.max(0, g))); const ahead = env(u, B + 0.1, D, 0.6); A.root.position.addScaledVector(S.f.fwd, 0.8 * ahead); // (room for the rope: he is behind him until the pass, and in front after it)
    if (u < THROW) pose(a, { shR: [-2.95, 0.3 + 0.35 * sin(u * 11)], elR: -0.25, shL: [-0.6, -0.5], elL: -1.2, headX: -0.1 }, env(u, -S.T, THROW + 0.1, 0.3)); else if (u < CATCH) pose(a, { shR: [-1.45, 0.1], elR: 0, lean: 0.4 }, 1);
    else if (u < SLING) { body(a, { rx: -0.42 - 0.12 * pull, piv: 0.05, rz: 0.1 * sin(u * 3.4) }); pose(a, { ...POSE.ski, elL: -0.9 * pull, elR: -0.9 * (1 - pull) }, ski); a.head.rotation.x = 0.35; } else if (f < 1) { body(a, { y: arc(f, 2.25), rx: 1.35 * env(f, 0, 1, 0.25), rz: 2 * PI * ease(seg(f, 0.45, 0.95)) }); pose(a, POSE.superman, env(f, 0, 1, 0.12)); } else if (u < D + 0.1) { const s = spring(u - LAND, 17, 6); body(a, { sy: 1 - 0.32 * s, sx: 1 + 0.18 * s }); pose(a, { shR: [-2.3, 0.75], elR: -1.5, shL: [0.2, -1.0], elL: -1.6, headX: 0.12, lean: -0.05 }, env(u, LAND + 0.35, D, 0.2)); }
    S.face(u < THROW ? (u > -S.T + 0.2 ? 'smug' : null) : u < SLING ? 'effort' : u < D ? 'happy' : null);
    S.world(a.arms[0].hand, hl); S.world(a.arms[1].hand, hr); S.world(r.hips, wst); wst.y += 0.25; const top = S.P.clone().add(V(0, A.height + 1.15, 0)); let sag = 0.1, wave = 0.05; loop.visible = u > -S.T && u < SLING + 0.5; loop.rotation.set(0.12, S.yaw, 0);
    if (u < THROW) { const t = u * 12; lp.copy(top).add(V(cos(t) * 0.35, 0.05 * sin(t * 0.5), sin(t) * 0.35)); loop.scale.setScalar(1.15); loop.rotation.set(0.22 * cos(t), 0, 0.22 * sin(t)); } else if (u < CATCH) { const q = ease(seg(u, THROW, CATCH)); lp.copy(top).lerp(wst, q).add(V(0, arc(q, 1.1), 0)); loop.scale.setScalar(1.15 - 0.45 * q); } else { lp.copy(wst); loop.scale.setScalar(0.72); if (u > SLING) lp.y -= 1.2 * ease(seg(u, SLING + 0.15, SLING + 0.5)); sag = 0.03; wave = 0.025; } loop.position.copy(lp);
    if (u < SLING + 0.1 && u > -S.T) rope(hr, lp, sag, wave, u); else if (u < D && u > SLING) rope(hr, hr.clone().addScaledVector(S.f.fwd, -1.2).add(V(0, -0.35 + 0.25 * sin(u * 13), 0)), 0.15, 0.1, u); else rope(null);
    const jerk = u - CATCH; if (jerk > 0 && u < SLING) { const s = spring(jerk, 10, 3); body(r, { rx: -0.38 - 0.3 * s, piv: 0.05 }); pose(r, { ...POSE.sit, hipL: -0.55, hipR: -0.35, kneeL: 0.3, kneeR: 0.4, shL: [-1.2 + 0.7 * sin(u * 15), -1.0], shR: [-1.2 - 0.7 * sin(u * 15), 1.0], headX: 0.2 }, env(u, CATCH, SLING + 0.1, 0.12)); S.face('shock', R); } else if (u >= SLING && u < D) { const t = seg(u, SLING, B + 1.4); body(r, { ry: 8 * PI * (1 - Math.pow(1 - t, 2)), rz: 0.12 * sin(u * 9) * (1 - t) }); pose(r, { ...POSE.star, spread: 0.15 }, (1 - t) * 0.9); S.face(t < 0.5 ? 'shock' : 'dizzy', R); } else S.face(null, R);
    yee(u + S.T - 0.35, S.at(S.P, A.height + 2.2, 0.2)); got(u - CATCH, S.at(S.Q, R.height + 0.9, 0.6)); twang(u - SLING, S.at(S.P, 2.7, 1.5)); dust(u, (tb) => (tb > CATCH && tb < SLING ? 1 : 0), (tb) => S.spot(tb, 0.75, 0.03, -1.2)); dustR(u, (tb) => (tb > CATCH && tb < SLING ? 1 : 0), (tb) => S.spot(tb, LO, 0.03, 0.2, S.h.other)); zoom(u, S.at(S.P, 1.2), env(u, SLING, LAND, 0.15)); puffs(u - LAND, S.spot(LAND, 0.75, 0.03, 0.8)); dizzy(env(u, B + 1.4, D, 0.25), u);
  };
};
