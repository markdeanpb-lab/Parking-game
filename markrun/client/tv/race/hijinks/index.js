// MARKRUN live hijinks: plays racePlan.hijinks (server/game/hijinks.mjs) ON the live race. Nothing pauses and nothing
// moves a runner along the course: the race view places every runner from the plan, then the gag (acts.js, built from the
// toolkit in stage.js) bends, launches and dresses him, on the marks of its storyboard (boards.js) which the camera
// director shoots. TELEGRAPH (uh-oh) -> the GAG -> the BEAT (the real pass, in real time) -> the CONSEQUENCE.
// Everything is a pure function of broadcast time b (seek / speed / restart safe).
//
// createHijinks(ctx) -> { frame(dt, b), seek(b), reset(), dispose(), list, activeAt(b),
//   slowAt(b) -> 0..1 clock rate (a beat of slow motion on the hit), shakeAt(b), flashAt(b), crowdAt(b) -> 0..1, focus(b) -> { ids, r } }
// ctx: { scene, camera, C, world, runners: {id: runner}, pubById, getPlan(), getSim(), getShots(), emit(evt), container }
// emits { kind: 'commentary', ... } and { kind: 'sfx', name, gain }
import * as THREE from 'three';
import { Bag, rigOf, clamp01, smooth, bubbleTexture, sprite, popScale, V } from './kit.js';
import { makeStage, env } from './stage.js';
import { ACTS as KINDS } from './acts.js';
import { boardOf } from './boards.js';

const POST = 2.2; // props linger a moment after a gag (never past a jump of the clock)
const u0 = 'min(1vw,1.78vh)';
const CSS = `.mrh-chip{position:absolute;left:50%;bottom:calc(${u0}*9.6);transform:translateX(-50%) skewX(-8deg) scale(.6);opacity:0;transition:opacity .18s,transform .22s cubic-bezier(.3,1.6,.5,1);
  background:#ffd23f;color:#14183c;border:calc(${u0}*.32) solid #14183c;border-radius:calc(${u0}*.8);padding:calc(${u0}*.15) calc(${u0}*1.3);
  font-family:var(--font-display,"Lilita One","Arial Black",sans-serif);font-size:calc(${u0}*2.3);box-shadow:0 calc(${u0}*.45) 0 #14183c;pointer-events:none;z-index:4;white-space:nowrap}
.mrh-chip.on{opacity:1;transform:translateX(-50%) skewX(-8deg) scale(1)}
.mrh-chip.lose{background:#ff3d5a;color:#fff}.mrh-chip.gain{background:#2fd16b;color:#fff}
.mrh-chip.held{background:#fff}
body.callui .mrh-warn{display:none}
.mrh-chip b{display:inline-flex;align-items:center;justify-content:center;width:1.25em;height:1.25em;border-radius:50%;margin-right:.35em;border:calc(${u0}*.2) solid #14183c;vertical-align:-.2em;font-size:.85em;animation:mrhflash .4s steps(2) 5}
.mrh-chip small{font-size:.62em;opacity:.95;margin-left:.45em}
@keyframes mrhflash{50%{transform:scale(1.35)}}
.mrh-warn{position:absolute;left:50%;bottom:calc(${u0}*9.4);opacity:0;transform:translateX(-50%) scale(.6);transition:opacity .15s,transform .3s cubic-bezier(.3,1.6,.5,1);display:flex;align-items:center;gap:calc(${u0}*.7);
  background:#14183c;color:#ffd23f;border:calc(${u0}*.25) solid #ffd23f;border-radius:calc(${u0}*1);padding:calc(${u0}*.3) calc(${u0}*1.2) calc(${u0}*.35) calc(${u0}*.6);
  font-family:var(--font-display,"Lilita One","Arial Black",sans-serif);font-size:calc(${u0}*2.1);pointer-events:none;z-index:5;white-space:nowrap;box-shadow:0 calc(${u0}*.4) 0 rgba(0,0,0,.35)}
.mrh-chip:not(.on),.mrh-warn:not(.on){transition-duration:.06s}
.mrh-warn.on{opacity:1;transform:translateX(-50%)}
.mrh-warn i{font-style:normal;display:inline-flex;align-items:center;justify-content:center;width:calc(${u0}*2.2);height:calc(${u0}*2.2);border-radius:50%;background:#ffd23f;color:#14183c;animation:mrhblink .5s steps(2) infinite}
.mrh-warn.backed{border-color:#ff3d5a;color:#fff}.mrh-warn.backed i{background:#ff3d5a;color:#fff}
@keyframes mrhblink{50%{opacity:.25}}`;

export function createHijinks(ctx) {
  let planRef = null, list = [];
  const live = new Map();
  const said = new Set();
  const rigs = new WeakMap();
  const rigFor = (r) => { if (!r) return null; if (!rigs.has(r)) { try { rigs.set(r, rigOf(r)); } catch { rigs.set(r, null); } } return rigs.get(r); };
  if (!document.getElementById('mrh-style')) { const s = document.createElement('style'); s.id = 'mrh-style'; s.textContent = CSS; document.head.appendChild(s); }
  const chip = document.createElement('div'); chip.className = 'mrh-chip'; ctx.container.appendChild(chip);
  const warn = document.createElement('div'); warn.className = 'mrh-warn'; ctx.container.appendChild(warn);
  let chipKey = '', warnKey = '';

  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const avatarOf = (name) => { const p = (ctx.getPlayers?.() || []).find((x) => x.name === name); return p?.avatar ? { emoji: p.avatar.emoji || '★', colour: p.avatar.colour || '#ffd23f' } : null; };
  let micro = [];
  const mlive = new Map(), mskip = new Set();
  function sync() { const p = ctx.getPlan(); if (p === planRef) return; clearAll(); planRef = p; list = (p?.hijinks || []).filter((h) => KINDS[h.kind]); micro = (p?.microGags || []).filter((m) => MICRO[m.kind]); }
  function clearAll() { for (const inst of live.values()) inst.dispose(); live.clear(); for (const inst of mlive.values()) inst.dispose(); mlive.clear(); mskip.clear(); }
  const proj = new THREE.Vector3();
  const onScreen = (id) => { const r = ctx.runners[id]; if (!r) return false; ctx.camera.updateMatrixWorld(); proj.copy(r.root.position).add(V(0, 1.2, 0)); if (proj.distanceTo(ctx.camera.position) > 45) return false; proj.project(ctx.camera); return proj.z < 1 && Math.abs(proj.x) < 0.8 && Math.abs(proj.y) < 0.85; };
  // 1.5 s micro-gags: only on a runner who is already in the shot (no cut is ever made for one)
  function microFrame(dt, b) {
    for (const m of micro) {
      const on = b >= m.atBroadcastS && b < m.untilBroadcastS + 0.4;
      let inst = mlive.get(m.id);
      if (on && !inst && !mskip.has(m.id)) {
        if (b > m.atBroadcastS + 0.25 || !onScreen(m.who)) { mskip.add(m.id); continue; }
        try { inst = MICRO[m.kind](K(), m); mlive.set(m.id, inst); } catch (e) { console.error('[hijinks micro]', m.kind, e); mskip.add(m.id); continue; }
      }
      if (!on && inst) { inst.dispose(); mlive.delete(m.id); continue; }
      if (inst) { try { inst.update(b - m.atBroadcastS, dt, b); } catch (e) { console.error('[hijinks micro]', e); } }
    }
  }
  const tel = (h) => h.telegraphAtBroadcastS ?? h.atBroadcastS - 1.5;
  const beat = (h) => h.beatBroadcastS ?? h.params?.passB ?? (h.atBroadcastS + h.untilBroadcastS) / 2;

  function frame(dt, b) {
    sync();
    if (micro.length) microFrame(dt, b);
    if (!list.length) return;
    const near = ctx.getSim().near;
    let cap = null, wn = null;
    for (const h of list) {
      const on = b >= near(tel(h), tel(h) - 0.3) && b < near(h.untilBroadcastS - 0.05, h.untilBroadcastS + POST);
      let inst = live.get(h.id);
      if (on && !inst) { try { const S = makeStage(K(), h, { T: h.atBroadcastS - tel(h), B: beat(h) - h.atBroadcastS, D: h.untilBroadcastS - h.atBroadcastS }); const act = KINDS[h.kind](S); inst = { S, update(u) { S.begin(u); act(u); }, dispose: () => S.dispose() }; live.set(h.id, inst); } catch (e) { console.error('[hijinks]', h.kind, e); list = list.filter((x) => x !== h); continue; } }
      if (!on && inst) { inst.dispose(); live.delete(h.id); continue; }
      if (!inst) continue;
      const u = b - h.atBroadcastS, bt = beat(h) - h.atBroadcastS;
      try { inst.update(u, dt, b); } catch (e) { console.error('[hijinks]', h.kind, e); }
      // the soundtrack: each cue once, as the clock goes past it (never a backlog after a seek)
      const bd = boardOf(h); (bd?.sfx || []).forEach(([t, name, gain], i) => { const key = `${h.id}s${i}`; if (u >= t && !said.has(key)) { said.add(key); if (u < t + 0.4) ctx.emit?.({ kind: 'sfx', name, gain: gain ?? 1, hijink: h.id }); } });
      if (bd?.crowd && u >= bd.crowd[0] && !said.has(`${h.id}o`)) { said.add(`${h.id}o`); if (u < bd.crowd[0] + 0.4) ctx.emit?.({ kind: 'sfx', name: 'gasp', gain: 1, hijink: h.id }); }
      // DOM: uh-oh (telegraph), caption (gag), consequence (after the pass)
      const hitU = Math.max(0.6, Math.min(bd?.hit ?? 1, bt - 0.4)); // one message at a time, always in the same place: uh-oh, what happened, what it cost
      if (b >= tel(h) && u < hitU - 0.1) wn = h;
      if (b >= tel(h) + 0.1 && u < 0.2 && !said.has(`${h.id}w`) && h.warnLine?.text) { said.add(`${h.id}w`); ctx.emit?.({ kind: 'commentary', text: h.warnLine.text, speaker: h.warnLine.speaker, priority: 3, hijink: h.id, broadcastS: b }); }
      const nm = String(h.name || ctx.pubById[h.who]?.shortName || ctx.pubById[h.who]?.nickname || '').toUpperCase();
      if (u >= hitU && u < Math.min(hitU + 2.6, bt + 0.5)) cap = { key: `${h.id}c`, html: `${esc(h.caption)} · ${esc(nm)}`, cls: '' };
      if (h.consequence && u >= bt + 0.6 && u < h.untilBroadcastS - h.atBroadcastS) {
        const q = h.consequence, lose = q.type === 'lose';
        const av = (h.backers || []).map((n) => avatarOf(n)).filter(Boolean)[0];
        const places = q.fromText && q.toText && q.fromText !== q.toText ? `${lose ? '▼' : '▲'} ${q.fromText}→${q.toText}` : `${lose ? '−1' : '+1'} PLACE`;
        const dt = q.deltaS != null && Math.abs(q.deltaS) >= 0.5 && (lose ? q.deltaS > 0 : q.deltaS < 0) ? `<small>${lose ? 'LOST' : 'GAINED'} ${Math.abs(q.deltaS).toFixed(1)} s</small>` : '';
        cap = { key: `${h.id}q`, html: `${av ? `<b style="background:${av.colour}">${esc(av.emoji)}</b>` : ''}${esc(nm)} ${places}${dt}`, cls: q.type };
      }
      if (!h.consequence && h.lean && u >= bt + 0.9 && u < h.untilBroadcastS - h.atBroadcastS) {
        const pl = h.call?.from; cap = { key: `${h.id}q`, html: `${esc(nm)} ${h.lean === 'lose' ? 'HANGS ON' : 'STAYS PUT'}${pl ? ` · STILL ${pl}${['th', 'st', 'nd', 'rd'][pl] || 'th'}` : ''}`, cls: 'held' };
      }
      if (u >= 0.3 && !said.has(h.id) && h.line?.text) { said.add(h.id); ctx.emit?.({ kind: 'commentary', text: h.line.text, speaker: h.line.speaker, priority: 3, hijink: h.id, broadcastS: b }); }
      if (u >= bt + 0.9 && !said.has(`${h.id}a`) && h.after?.text) { said.add(`${h.id}a`); ctx.emit?.({ kind: 'commentary', text: h.after.text, speaker: h.after.speaker, priority: 3, hijink: h.id, broadcastS: b }); }
      const rt = h.after?.text ? bt + 3.0 : bt + 0.9;
      if (u >= rt && !said.has(`${h.id}r`) && h.retort?.text) { said.add(`${h.id}r`); ctx.emit?.({ kind: 'commentary', text: h.retort.text, speaker: h.retort.speaker, priority: 3, hijink: h.id, broadcastS: b }); }
    }
    const ck = cap ? cap.key : '';
    if (ck !== chipKey) { chipKey = ck; if (cap) { chip.innerHTML = cap.html; chip.className = `mrh-chip on ${cap.cls}`; } else chip.className = 'mrh-chip'; }
    const wk = wn ? wn.id + (b < tel(wn) + 1.3 ? '?' : '') : ''; // (his name first; what it is only once you can see it)
    if (wk !== warnKey) { warnKey = wk; if (wn) { warn.innerHTML = `<i>!</i><span></span>`; warn.lastChild.textContent = b < tel(wn) + 1.3 ? `UH OH, ${String(wn.name || '').toUpperCase()}…` : wn.warn || wn.caption; warn.className = `mrh-warn on${/'s pick/.test(wn.warn || '') ? ' backed' : ''}`; } else warn.className = 'mrh-warn'; }
  }
  function seek(b) {
    sync(); clearAll(); said.clear();
    for (const h of list) { if (tel(h) + 0.1 < b) said.add(`${h.id}w`); if (h.atBroadcastS + 0.3 < b) said.add(h.id); if (beat(h) + 0.9 < b) said.add(`${h.id}a`); if (beat(h) + 3.0 < b) said.add(`${h.id}r`); }
    for (const id in ctx.runners) ctx.runners[id].hold?.(null);
    chip.className = 'mrh-chip'; chipKey = ''; warn.className = 'mrh-warn'; warnKey = '';
  }
  function reset() { seek(-1e9); said.clear(); }
  function K() {
    const sim = ctx.getSim();
    return {
      THREE, sim, ids: Object.keys(ctx.runners), pub: (id) => ctx.pubById[id], C: ctx.C, scene: ctx.scene, over: ctx.over, camera: ctx.camera, world: ctx.world,
      runner: (id) => ctx.runners[id], rig: (id) => rigFor(ctx.runners[id]),
      // the side of the action the gag's cameras are on (+1 = to the runners' right), and a runner's own shirt
      sideOf: (h) => (ctx.getShots?.() || []).find((x) => x.key === `hj:${h.id}`)?.side || 1,
      shirt: (id) => rigFor(ctx.runners[id]).torso.children.find((c) => c.isMesh).material,
      st: (id, b) => sim.stateAt(Math.max(0, b)).byId[id],
      frameOf(id, b) { const s = sim.stateAt(Math.max(0, b)).byId[id]; const fwd = V(s.tx, 0, s.tz).normalize(); return { s, pos: V(s.x, s.y, s.z), fwd, right: V(-fwd.z, 0, fwd.x) }; },
      // which side of runner `id` the camera is on right now (+1 = his right)
      camSide(pos, right) { return Math.sign((ctx.camera.position.x - pos.x) * right.x + (ctx.camera.position.z - pos.z) * right.z) || 1; },
      ground(p) { p.y = ctx.C.heightAt(p.x, p.z); return p; },
    };
  }
  return {
    frame, seek, reset,
    get list() { sync(); return list.slice(); },
    // what the gag wants from the camera, the clock and the crowd
    slowAt(b) { sync(); let k = 1; for (const h of list) { const q = boardOf(h)?.slow, u = b - h.atBroadcastS; if (q && u > q[0] - 0.15 && u < q[1] + 0.25) k = Math.min(k, 1 - (1 - q[2]) * smooth(q[0] - 0.15, q[0], u) * (1 - smooth(q[1], q[1] + 0.25, u))); } return k; },
    shakeAt(b) { sync(); let k = 0; for (const h of list) { const bd = boardOf(h), u = b - h.atBroadcastS; if (!bd) continue; if (bd.shake && u > bd.shake[0] && u < bd.shake[1]) k = Math.max(k, bd.shake[2] * 0.35 * env(u, bd.shake[0], bd.shake[1], 0.3)); const t = u - bd.hit; if (t > 0 && t < 0.5) k = Math.max(k, 0.03 * Math.exp(-7 * t)); } return k; },
    flashAt(b) { sync(); let k = 0; for (const h of list) { const f = boardOf(h)?.flash, t = f ? b - h.atBroadcastS - f[0] : -1; if (t >= 0 && t < f[1]) k = Math.max(k, 0.75 * (1 - t / f[1])); } return k; },
    // the moments of impact between two clock times: the picture holds for a few frames on each
    hitIn(b0, b1) { sync(); for (const h of list) { const bd = boardOf(h); for (const u of bd?.hits || (bd ? [bd.hit] : [])) { const t = h.atBroadcastS + u + 0.03; if (t > b0 && t <= b1) return t; } } return null; },
    // how far above his head a runner's name should ride (clear of a cloud, a loop of rope, a parachute...)
    tagUp(b, id) { sync(); for (const h of list) { const q = boardOf(h)?.tag, u = b - h.atBroadcastS; if (q && h.who === id && u > -3 && u >= q[0] && u < q[1]) return q[2]; } return 0; },
    crowdAt(b) { sync(); let k = 0; for (const h of list) { const q = boardOf(h)?.crowd, u = b - h.atBroadcastS; if (q && u > q[0] && u < q[1]) k = Math.max(k, env(u, q[0], q[1], 0.3)); } return k; },
    focus(b) { sync(); const h = list.find((x) => b >= tel(x) && b < x.untilBroadcastS); return h ? { ids: [h.who, h.other].filter(Boolean), r: 3.4 } : null; },
    activeAt(b) { sync(); return list.find((h) => b >= tel(h) && b < h.untilBroadcastS) || null; },
    dispose() { clearAll(); chip.remove(); warn.remove(); },
  };
}

const label = (I, text, opts = {}, scale = 0.9) => { const w = opts.w || 560, h = opts.h || 300; const s = sprite(I.bag, bubbleTexture(I.bag, text, { burst: true, size: 120, ...opts, w, h }), scale, w / h); I.root.add(s); s.visible = false; return s; };
const showAt = (s, p, t, t0, t1, up = 3.0) => { s.visible = t >= t0 && t < t1; if (s.visible) { s.position.copy(p).add(V(0, up + 0.3, 0)); popScale(s, t, t0, 0.2); } };
const base = (k) => { const bag = new Bag(k.scene); return { bag, root: bag.group(), dispose() { bag.dispose(); } }; };
const ease = (x) => x * x * (3 - 2 * x);

// ======================================================================================================
// MICRO-GAGS (1.5 s, on whoever is already in the shot): MICRO[kind](k, m) -> { update(u), dispose() }
const MICRO = {};
MICRO.stitch = (k, m) => {
  const I = base(k); const oof = label(I, 'OOF!', { bg: '#ffffff', w: 360, h: 240 }, 0.6);
  I.update = (u, dt, b) => { const { pos } = k.frameOf(m.who, b); const r = k.runner(m.who), rig = k.rig(m.who); const k2 = env(u, 0, 1.8, 0.25);
    showAt(oof, pos, u, 0.1, 1.5, 2.6);
    if (rig && k2 > 0) { rig.arms[0].sh.rotation.set(-0.2 * k2, 0, -0.55 * k2); rig.arms[0].el.rotation.x = -2.1 * k2; rig.torso.rotation.z = -0.25 * k2; rig.head.rotation.z = -0.2 * k2; r.root.position.y -= 0.05 * k2; } };
  return I;
};
MICRO.shoelace = (k, m) => {
  const I = base(k);
  const lace = I.bag.M(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 5).translate(0, -0.35, 0), '#ffffff', 1); I.root.add(lace);
  I.update = (u, dt, b) => { const r = k.runner(m.who), rig = k.rig(m.who); const k2 = env(u, 0, 1.8, 0.2);
    lace.visible = k2 > 0.05 && !!rig; if (lace.visible) { rig.legs[0].an.getWorldPosition(lace.position); lace.rotation.set(Math.PI / 2 + Math.sin(u * 25) * 0.6, 0, Math.sin(u * 17) * 0.5); lace.rotation.y = r.root.rotation.y; }
    if (rig && k2 > 0) { rig.head.rotation.x = 0.7 * k2; } };
  return I;
};
function makeDog(bag) {
  const g = new THREE.Group(), c = '#b8763a';
  const body = bag.M(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10).rotateX(Math.PI / 2), c, 2); body.position.y = 0.42; g.add(body);
  const head = bag.M(new THREE.SphereGeometry(0.17, 12, 10), c, 2); head.position.set(0, 0.62, 0.36); g.add(head);
  const snout = bag.M(new THREE.SphereGeometry(0.08, 8, 6), '#1a1420', 0); snout.position.set(0, 0.6, 0.53); g.add(snout);
  for (const s of [-1, 1]) { const e = bag.M(new THREE.ConeGeometry(0.06, 0.16, 6), '#5a3418', 1.5); e.position.set(s * 0.1, 0.8, 0.33); g.add(e); }
  const legs = [-1, 1].flatMap((s) => [-0.2, 0.2].map((z) => { const l = bag.M(new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6).translate(0, -0.15, 0), c, 1.5); l.position.set(s * 0.1, 0.32, z); g.add(l); return l; }));
  const tail = bag.M(new THREE.CylinderGeometry(0.03, 0.02, 0.25, 6).translate(0, 0.12, 0), c, 1.5); tail.position.set(0, 0.5, -0.32); tail.rotation.x = -0.6; g.add(tail);
  g.scale.setScalar(1.4); g.userData = { legs, tail }; return g;
}
MICRO.dog_yap = (k, m) => {
  const I = base(k); const dog = makeDog(I.bag); I.root.add(dog); const yap = label(I, 'YAP!', { bg: '#ffffff', w: 340, h: 240 }, 0.55);
  let side = 0;
  I.update = (u, dt, b) => { const { pos, fwd, right } = k.frameOf(m.who, b); const rig = k.rig(m.who);
    if (!side) side = k.camSide(pos, right);
    const inK = ease(clamp01(u / 0.4)), outK = ease(clamp01((u - 1.4) / 0.5));
    dog.position.copy(pos).addScaledVector(right, side * 1.3).addScaledVector(fwd, 0.6 - outK * 4 - (1 - inK) * 3); k.ground(dog.position); dog.position.y += Math.abs(Math.sin(u * 18)) * 0.12;
    dog.rotation.y = Math.atan2(fwd.x, fwd.z); dog.userData.legs.forEach((l, i) => { l.rotation.x = Math.sin(u * 22 + i * 1.6) * 0.8; }); dog.userData.tail.rotation.z = Math.sin(u * 30) * 0.6;
    showAt(yap, dog.position, Math.floor(u * 2.5) % 2 ? u : -1, 0, 1.9, 0.6);
    if (rig) rig.head.rotation.y = side * 0.9 * env(u, 0.1, 1.6, 0.25); };
  return I;
};
MICRO.hat_off = (k, m) => {
  const I = base(k);
  const cap = new THREE.Group(); const dome = I.bag.M(new THREE.SphereGeometry(0.22, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#ff3d5a', 2); cap.add(dome);
  const brim = I.bag.M(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 12).scale(1, 1, 1.4).translate(0, 0, 0.18), '#ff3d5a', 1.5); cap.add(brim); I.root.add(cap);
  I.update = (u, dt, b) => { const { pos, fwd } = k.frameOf(m.who, b); const r = k.runner(m.who), rig = k.rig(m.who);
    const f = clamp01(u / 1.6); cap.visible = u < 1.8;
    cap.position.copy(pos).add(V(0, (r?.height || 2.4) + 0.1 + Math.sin(Math.PI * f) * 1.6, 0)).addScaledVector(fwd, -f * 5); cap.rotation.set(u * 8, u * 5, 0);
    if (rig) { const k2 = env(u, 0.1, 1.5, 0.2); rig.arms[1].sh.rotation.set(-2.7 * k2, 0, 0.3); rig.head.rotation.x = -0.4 * k2; } };
  return I;
};
