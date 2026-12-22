// MARKRUN 3D race broadcast (three.js).
//
// createRaceView(container, { course, park, round: Round.public, plan?: RacePlan, backedBy: {runnerId: [playerName|emoji]},
//                             onIntroRunner?(runnerId, index) -> void | Promise, speed?=1, introPerRunnerS?=4.2,
//                             photoFreezeS?=2.8, maxPixelRatio?=1.5, introCards?=true, podiumCard?=true,
//                             marketOnPause?=true, marketText?='Place your halfway bets!' })
//  -> { playIntro(onDone, {perRunnerS, flyoverS}?) -> {flyoverS, perRunnerS, runners},
//       loadPlan(plan, {backedBy}?), setBackedBy(backedBy), playRace(onEvent, onDone), seek(t), showPodium(results|null, {card?}),
//       setPaused(bool, {market?, marketText?}?), setSpeed(x), dispose(),
//       hudRoot, broadcastTime, durationS, preRollS }
// One view can live across INTRO -> BETTING -> RACE -> RESULTS: create it without `plan` for the intro (the plan is
//   only sent at RACE start), then loadPlan(plan) before playRace. loadPlan swaps in the race (sim, director, events,
//   funfair if any runner has diversions) without rebuilding the world. Not allowed while a race is playing.
//   setBackedBy(backedBy) (or loadPlan(plan, { backedBy })) updates the players' picks after betting: tower + name-tag
//   badges and the director's backed-runner shots. During a race only the badges change (the shot list is kept).
// Intro: ~7 s helicopter flyover with the round title card (round.public.title / .number / optional .theme), then each
//   runner in lane order gets a close-up + pose + name card; onIntroRunner(id, index) fires at the start of each turn.
//   STABLE API: return a Promise to hold the camera on that runner until it resolves (minimum 2.5 s), otherwise each
//   turn lasts perRunnerS. Then a 3 s group shot -> onDone(). Plans without events/commentary are supported.
// Race: playRace starts PRE_ROLL (8.5 s) before the gun (flyover + title, start line, countdown). onEvent receives
//   {kind:'countdown', n, text}, every plan event as {kind:'event', ...event}, every commentary line as
//   {kind:'commentary', ...line}, and {kind:'photo_finish', ids} when the top two finish within 1.5 s (the broadcast
//   freezes for photoFreezeS (default 1.4 s) with a caption). onDone fires 3.5 s after the last finisher.
// Finish set-piece: the finish-line camera (low, side-on, telephoto) locks on ~150 m out; the broadcast clock eases to
//   0.35x for ~1 s either side of the first finish (all runners equally, so order/timing are untouched); the photo
//   freeze (margins <= 1.5 s) follows; then a ~3.2 s instant REPLAY of the winner's last 60 m from a head-on angle
//   (broadcast time holds still during it, nothing fires). Then onEvent({kind:'winner_replay_done', winnerId,
//   photoFinish}) and opts.onWinnerStamp?.({winnerId, photoFinish}) fire: the shell shows its stamp there (without
//   the hook the view shows its own WINNER stinger). opts.finishSlowMo=false / opts.finishReplay=false disable them.
// seek(t): resume mid-broadcast (e.g. after a TV reload). Call it right after playRace(onEvent, onDone) with the
//   broadcast time t (-preRollS .. end): runners, camera and director jump there and nothing at or before t fires
//   again. After playIntro(onDone), seek(t) jumps t seconds into the intro (flyoverS + index * perRunnerS lands on
//   runner `index`; onIntroRunner fires only for that runner). `broadcastTime` reports the current position of either.
// showPodium(results, { card: false }) skips the built-in RESULTS card (the race HUD is hidden on the podium anyway).
// setPaused(true) during the race = HALFWAY MARKET: broadcast time stops exactly (no drift), the camera slowly orbits
//   the leaders under a "MARKET OPEN" overlay; setPaused(false) resumes from the same broadcast time.
// Timing uses real elapsed wall time (sub-stepped <= 0.1 s, at most 2 s catch-up per frame), so low fps never means
//   slow motion. speed (opts.speed or setSpeed) scales the clock, e.g. 10 for fast e2e runs.
// HUD: DOM overlay inside `container`; the bottom 15% is left clear for the shell's subtitles.
// Iteration 4 (3D broadcast pass):
// - opts.players / setPlayers(players): [{ name, avatar: { emoji, colour } }] (the shell's player list). backedBy may hold
//   names or { name, avatar } objects; backers then show as their avatars on the position tower, the floating name
//   tags, the PiP map and the ground rings. Without avatars the view falls back to coloured initials.
// - Framing: runners at ~40-45% of the frame height in the tracking shots (director.js); no mid-race drone, a
//   picture-in-picture course map instead; floating name + position tags (never stacked, hidden in close-ups).
// - Finish: head-on camera that parks beyond the line, full-colour photo finish with a verdict, a place camera for
//   the battle behind the winner (on runaways > 8 s, the finale follows the backed battle for the places).
// - Themes: round.public.theme.visual = { season, weather, time } (fallback: theme.key) drives sky, light, fog, grade,
//   particles, puddles, breath and crowd outfits (weather.js). Runner looks come from shared/portrait.js resolveLook().
import * as THREE from 'three';
import { buildCourse, PATH_W } from './course.js';
import { buildWorld, mulberry } from './world.js';
import { buildCrowd, crowdMembersFromZones, setCrowdStyle } from './crowd.js';
import { buildWeather, themeVisual, crowdStyleFor } from './weather.js';
import { createRunner, disposeRunnerGeometry } from './runner.js';
import { createSim, fmtTime } from './sim.js';
import { buildShotList, createDirector, easeInOut, WIDE_SHOTS, TRACK_SHOTS } from './director.js';
import { createHijinks } from './hijinks/index.js';
import { timeAtDistance, raceToBroadcast } from '../../../server/game/raceplan.mjs';
import { createHud, ordText, shortOf, backerInfo } from './hud.js';
import { buildFunfair } from './funfair.js';
import { rigOf } from './hijinks/kit.js';
import { outlineUniforms, disposeMaterialCache, toon, mesh, canvasTexture } from './toon.js';
import { buildPodium } from './podium.js';
import { buildDressing } from './dressing.js';
import { createPost } from './post.js';
import { createDamage, damageAt, guestGoose } from './damage.js';
import { createTape } from './tape.js';
import { createGapLine } from './gapline.js';

const PRE_ROLL = 8.5; // broadcast seconds of helicopter + start line before the gun (b runs from -PRE_ROLL)

let qualityLevel = 0, qualityLocked = false; // shared by every race in this sitting (see setQuality)
export function createRaceView(container, opts = {}) {
  const { course, park, round } = opts;
  let plan = opts.plan || null;
  let backedBy = opts.backedBy || {};
  let backedIds = Object.keys(backedBy).filter((k) => (backedBy[k] || []).length);
  let players = opts.players || [];
  const runnersPub = [...(round?.runners || [])].sort((a, b) => (a.lane ?? 0) - (b.lane ?? 0));
  let hasDiversion = false;

  // ---------- renderer / scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, opts.maxPixelRatio ?? 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const post = createPost(renderer);
  const canvas = renderer.domElement;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.appendChild(canvas);
  // soft lens vignette: pulls the eye to the middle and grounds the bright palette
  const vig = document.createElement('div');
  vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 78% 82% at 50% 46%,rgba(16,14,60,0) 58%,rgba(16,14,60,.34) 100%)';
  container.appendChild(vig);
  vig.style.display = post.level ? 'none' : ''; // (the lens draws its own)
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcdeeff, 700, 3200);
  const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.4, 8000);
  const hemi = new THREE.HemisphereLight(0xdff0ff, 0x8fc070, 1.45); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3dd, 2.3);
  const sunDir = new THREE.Vector3(-0.45, 0.82, 0.38).normalize();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun); scene.add(sun.target);

  // ---------- world ----------
  const C = buildCourse(course, park, plan);
  const world = buildWorld(scene, C, { course, park });
  // the round's theme drives season / weather / light (round.public.theme.visual, else theme.key)
  const visual = themeVisual(round?.theme);
  setCrowdStyle(crowdStyleFor(visual), visual.weather === 'wind' ? 1 : 0);
  let funfair = null, fairCrowd = null;
  const crowdMembers = crowdMembersFromZones(C, world.anchors.crowdZones, 5, world.onPath, world.blocked);
  const dressing = buildDressing(scene, C, world, park);
  crowdMembers.push(...dressing.crowd);
  // one instanced crowd per zone so off-screen clusters are frustum-culled
  const byZone = new Map(); for (const m of crowdMembers) { const k = m.zone ?? 'x'; if (!byZone.has(k)) byZone.set(k, []); byZone.get(k).push(m); }
  const crowds = [...byZone.values()].map((list) => buildCrowd(scene, list));
  const weather = buildWeather({ scene, world, hemi, sun, sunDir, C, visual });
  post.grade(weather.grade);
  const crowd = { update: (...a) => { crowds.forEach((c) => c.update(...a)); fairCrowd?.update(...a); }, setMask: (fn) => { crowds.forEach((c) => c.setMask(fn)); fairCrowd?.setMask(fn); }, dispose: () => { crowds.forEach((c) => c.dispose()); fairCrowd?.dispose(); } };

  // ---------- runners ----------
  const runners = {};
  for (const r of runnersPub) { const rr = createRunner(r); runners[r.id] = rr; scene.add(rr.root); }
  const ids = runnersPub.map((r) => r.id);
  const pubById = Object.fromEntries(runnersPub.map((r) => [r.id, r]));

  // ---------- HUD ----------
  const hud = createHud(container, { runners: runnersPub, backedBy, players, course, park, C });
  let podium = null;
  // live hijinks (hijinks/index.js): plan.hijinks played ON the running race (props + animation only; nothing pauses)
  const burstP = new THREE.Vector3(), burstD = new THREE.Vector3(), over = new THREE.Scene(); // (drawn over the finished picture)
  const hij = createHijinks({ scene, over, camera, C, world, runners, pubById, container, getPlan: () => plan, getSim: () => sim, getPlayers: () => players, getShot: () => director?.shot, getShots: () => shots,
    emit: (e) => { try { raceCb?.onEvent?.(e); } catch (err) { console.error(err); } } });

  // ---------- plan-dependent parts (rebuilt by loadPlan) ----------
  let sim = null, shots = [], director = null, timeline = [], hadDiversion = false;
  function setupPlan(pl) {
    plan = pl || null;
    C.setPlan(plan);
    hasDiversion = !!plan?.runners?.some((r) => r.diversions && r.diversions.length);
    if (funfair) { funfair.dispose(); funfair = null; }
    if (fairCrowd) { fairCrowd.dispose(); fairCrowd = null; }
    if (hasDiversion) {
      const who = plan.runners.find((r) => r.diversions?.length).id;
      funfair = buildFunfair(scene, C, world, C.diversions[who][0]);
      // clear trees, picnics and spectators out of the fairground strip, add the fair's own visitors
      world.clearArea(funfair.contains);
      crowds.forEach((c) => c.hideWhere(funfair.contains));
      fairCrowd = buildCrowd(scene, funfair.crowd);
    }
    if (hasDiversion || hadDiversion) { world.redrawGround(); hud.redrawMap(); } // worn GPS trail of the diversion
    hadDiversion = hasDiversion;
    timeline = [];
    if (plan) {
      sim = createSim(plan, C, runnersPub);
      shots = buildShotList({ plan, sim, backedIds, hasDiversion, C, world, funfair, hijinks: plan.hijinks || [] });
      director = createDirector({ camera, C, sim, world, funfair }); director.setBacked(backedIds);
      for (const e of plan.events || []) timeline.push({ at: e.broadcastS, evt: { ...e, kind: 'event' } });
      for (const c of plan.commentary || []) timeline.push({ at: c.broadcastS, evt: { ...c, kind: 'commentary' } });
      timeline.sort((a, b) => a.at - b.at);
    } else { sim = null; shots = []; director = null; }
  }

  // ---------- state ----------
  let mode = 'idle'; // idle | intro | race | podium
  let paused = false, disposed = false;
  let b = -PRE_ROLL; // broadcast clock
  let wall = 0; // wall clock seconds since creation
  let raceCb = null, introState = null, freeze = 0, photoDone = false, raceDone = false;
  // finish set-piece: slow motion on the line (all runners equally), then an instant replay, then the winner stamp
  let replay = null, replayDone = false, curSlow = 1, freeze0 = 1, photoVerdict = false, maskKind = '';
  const SLOW = 0.35, REPLAY_S = 4.4, STAMP_S = 3.0;
  let evIdx = 0, countdownIdx = 0; const stung = new Set(), STING_IN = 0.36;
  let titleShown = false, hudDt = 0;
  let speed = Math.max(0.05, Number(opts.speed) || 1);
  let marketT = null, marketBase = 0;
  const firedBanners = new Set();

  // ---------- resize ----------
  function resize() {
    const w = container.clientWidth || window.innerWidth, h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    outlineUniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(container); window.addEventListener('resize', resize); resize();

  // ---------- runner placement ----------
  const startSlots = {};
  {
    const n = ids.length;
    ids.forEach((id, i) => {
      const lat = (i - (n - 1) / 2) * Math.min(1.25, (PATH_W - 1.6) / Math.max(1, n - 1));
      const s = C.sample(0); startSlots[id] = { x: s.x + s.rx * lat - s.tx * 1.2, z: s.z + s.rz * lat - s.tz * 1.2, yaw: Math.atan2(s.tx, s.tz) };
      startSlots[id].y = C.heightAt(startSlots[id].x, startSlots[id].z) + 0.16;
    });
  }
  function placeAtStart(pose = 'idle') {
    for (const id of ids) { const s = startSlots[id]; const r = runners[id]; r.root.position.set(s.x, s.y, s.z); r.root.rotation.set(0, s.yaw, 0); if (pose) r.set(pose); r.setPop(null); }
  }
  placeAtStart();
  setupPlan(plan);

  const closeWin = () => sim.finishOrder.length > 1 && sim.byId[sim.finishOrder[1]].officialS - sim.byId[sim.finishOrder[0]].officialS < 1.5;
  const celebrateFor = (place, n) => (place === 1 ? 'jump' : place === 2 ? 'fist' : place === 3 ? 'fist' : place === n ? 'collapse' : 'kneel');
  const damage = Object.fromEntries(ids.map((id) => [id, createDamage(runners[id])])); let dmgKey = '';
  function wearDamage(bb) { const q = damageAt(plan?.hijinks, bb), k = JSON.stringify(q); if (k !== dmgKey) { dmgKey = k; for (const id of ids) damage[id].set(q[id] || []); } for (const id of ids) damage[id].update(wall); }
  const tape = createTape(scene, world.anchors.finish, C);
  function applyRace(bb, dt) {
    wearDamage(bb);
    if (Math.abs(bb - (applyRace.b ?? bb)) > 0.06 && sim.jumps.some((j) => (applyRace.b < j.b + 0.01) !== (bb < j.b + 0.01))) for (const id of ids) { const s = sim.stateAt(bb).byId[id]; runners[id].root.rotation.y = Math.atan2(s.tx, s.tz); } // (a jump: already facing the right way)
    applyRace.b = bb;
    const st = sim.stateAt(Math.max(0, bb));
    const n = ids.length;
    for (const id of ids) {
      const s = st.byId[id], r = runners[id];
      if (bb < 0) continue;
      r.root.position.set(s.x, s.y, s.z);
      // face along motion (smoothed with heading)
      // celebrating finishers turn round to face the finish line / crowd
      const yaw = Math.atan2(s.tx, s.tz);
      let cur = r.root.rotation.y; let d = yaw - cur; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      r.root.rotation.y = cur + d * Math.min(1, dt * 10);
      const p = { speed: s.vRace, rate: st.rate * curSlow, slope: s.slope };
      // Pam's favourite gag: anyone who detoured through the funfair comes back holding candyfloss (eaten as they go)
      const d0 = C.diversions[id]?.[0];
      if (d0) r.setProp('floss', s.m > d0.toM - 20 ? Math.max(0.25, 1 - (s.m - d0.toM) / 3500) : 0);
      if (s.finished) {
        const pl = s.place;
        if (s.post < (pl === 1 ? 0.22 : 0.7)) { r.set('run'); p.speed = 3; p.rate = 1.2; if (pl === 1) p[sim.photoFinish || closeWin() ? 'dip' : 'arms'] = 1; }
        else if (pl > 3 && s.post < 4) { r.set('trudge'); }
        else r.set('celebrate', celebrateFor(pl, n));
        r.setPop(null);
      } else if (s.div > 0.3) {
        r.set('distracted');
        const ride = funfair?.anchors.rides.reduce((best, x) => (!best || x.pos.distanceToSquared(r.root.position) < best.pos.distanceToSquared(r.root.position) ? x : best), null);
        if (ride) { const to = Math.atan2(ride.pos.x - s.x, ride.pos.z - s.z) - r.root.rotation.y; let a = to; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; p.lookYaw = Math.max(-1.3, Math.min(1.3, a)); }
        r.setPop(['!', 'heart', 'floss'][Math.floor((s.m - s.divInfo.fromM) / 120) % 3]);
      } else {
        r.set('run'); r.setPop(null);
        const geo = C.geoOf(s.m);
        if (s.place === 1 && s.m > 4980) { const q = Math.max(0, Math.min(1, (s.m - 4988) / 6)); if (sim.photoFinish || closeWin()) p.dip = Math.max(0, Math.min(1, (s.m - 4997) / 2.4)); else p.arms = q; } else if (s.m > 4996 && sim.photoFinish) p.dip = 1;
        p.effort = s.m > 4300 ? 0.4 + (s.m - 4300) / 700 * 0.5 : (geo > 1700 && geo < 2060) ? 0.7 : 0.1;
      }
      r.update(dt * curSlow, p);
    }
    tape.update(bb - sim.firstFinishB, runners[sim.finishOrder[0]].root);
  }

  // ---------- name tags / HUD state ----------
  const proj = new THREE.Vector3();
  let _rects = null, _rectsAt = -1;
  const hudRects = () => { if (_rectsAt !== wall || !_rects) { const cr = canvas.getBoundingClientRect(); _rects = [...hud.root.querySelectorAll('.mr-tower, .mr-map, .mr-top'), ...document.querySelectorAll('.callp:not(.out) .cq, .roar-h')].filter((e) => !hud.root.classList.contains('mr-dim') && !(hud.root.classList.contains('mr-dimtop') && !e.classList.contains('mr-map')) && !(e.classList.contains('mr-map') && hud.root.classList.contains('mr-nomap'))).map((e) => {
        const r = e.getBoundingClientRect(); let right = r.right, bottom = r.bottom;
        return { left: r.left - cr.left, right: right - cr.left, top: r.top - cr.top, bottom: bottom - cr.top };
      }); _rectsAt = wall; } return _rects; };
  const tagState = {}; let lastTagShot = null;
  const headP = new THREE.Vector3(), heads = {};
  const headY = (r) => { const h = heads[r.id ?? r.info?.id] ||= rigOf(r).head; return h.getWorldPosition(headP).y; };
  function hudState(st, showTags = true) {
    camera.updateMatrixWorld(); // project with this frame's camera (not last frame's)
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const focal = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    const tags = [];
    const track = mode === 'race' && TRACK_SHOTS.has(director?.shot?.type);
    // runners a live hijink is happening to: their tag always shows (it must be clear who it's happening to)
    const hjIds = new Set(); for (const hj of plan?.hijinks || []) if (b >= Math.min(hj.telegraphAtBroadcastS ?? 1e9, hj.atBroadcastS - 0.6) && b < (hj.untilBroadcastS ?? hj.endBroadcastS ?? hj.atBroadcastS + 4) + 1.5) { hjIds.add(hj.who); if (hj.other) hjIds.add(hj.other); }
    const cutNow = director?.shot !== lastTagShot; lastTagShot = director?.shot;
    const wideShot = director?.shot?.type === 'wide';
    for (const id of ids) {
      const r = runners[id];
      proj.set(r.root.position.x, r.root.position.y + r.height + (r.popping ? 1.4 : 0.5), r.root.position.z); // above any emote bubble
      if (hjIds.has(id)) proj.y = Math.max(proj.y, headY(r) + 1.45 + (hij.tagUp?.(b, id) || 0)); // (a flying runner takes his name up with him)
      const dist = proj.distanceTo(camera.position);
      proj.project(camera);
      const pxTall = (r.height / Math.max(0.1, dist)) * focal;
      const S0 = tagState[id];
      const hj = hjIds.has(id);
      // the body's vertical extent on screen (the tag may sit at the top edge when the head is above the frame)
      const fy = new THREE.Vector3(r.root.position.x, r.root.position.y + 0.3, r.root.position.z).project(camera).y;
      const onScreen = proj.z < 1 && proj.z > -1 && Math.abs(proj.x) < 0.95 && fy < 0.95 && proj.y > -0.75;
      // size hysteresis: appears above ~9% of the frame height, stays down to ~7%
      const bigEnough = pxTall > h * (S0?.on ? 0.07 : 0.09) || hj || wideShot; // (the establishing wide: position badges)
      const sx = (proj.x * 0.5 + 0.5) * w, sy = (-proj.y * 0.5 + 0.5) * h;
      const close = pxTall > h * 0.55; // close-up: a small tag above the head instead of none
      tags.push({ id, x: sx, y: sy - 4, want: showTags && track && onScreen && bigEnough, hard: !showTags || !track || !onScreen, hj, pos: st && !(secret() && sim.finishOrder.indexOf(id) < 2) ? st.order.indexOf(id) + 1 : 0, px: pxTall,
        scale: close ? 0.72 : THREE.MathUtils.clamp(0.75 + pxTall / h * 0.6, 0.8, 1.05), dist, mini: false,
        body: { l: sx - pxTall * 0.24, r: sx + pxTall * 0.24, t: sy, b: sy + pxTall * 1.05 } });
    }
    // a runner hidden behind a nearer one gets no tag (unless a hijink is happening to them)
    for (const t of tags) if (t.want && !t.hj && tags.some((o) => o !== t && o.dist < t.dist - 1 && t.x > o.body.l && t.x < o.body.r && t.y + 10 > o.body.t && t.y < o.body.b)) t.want = false;
    // hijink runners first, then backed runners, then by position. A clash lifts a name clear (one or two storeys up, and it
    // keeps the place it had) or a little to one side; only when all that fails does it hide. A name never shrinks to a number
    const orderNow = st ? st.order : ids;
    tags.sort((a, b) => (b.hj - a.hj) || (backedIds.includes(b.id) - backedIds.includes(a.id)) || (orderNow.indexOf(a.id) - orderNow.indexOf(b.id)));
    const placed = [];
    const rects = hudRects();
    const hit = (box, p, m = 4) => box.l < p.r + m && box.r > p.l - m && box.t < p.b + m && box.b > p.t - m;
    // what other tags must never cover: the whole body of a runner a gag is happening to, and the head of any nearer,
    // bigger runner (a tag on a face reads as clutter)
    const keepClear = (t) => tags.filter((o) => o !== t && o.want && (o.hj || (o.dist < t.dist - 1 && o.px > h * 0.18))).map((o) => (o.hj ? o.body : { l: o.body.l, r: o.body.r, t: o.body.t, b: o.body.t + (o.body.b - o.body.t) * 0.38 }));
    for (const t of tags) {
      if (!t.want) continue;
      const [, th0] = hud.tagSize(t.id);
      t.y = Math.max(t.y, th0 * t.scale + 12); // keep a close-up's tag inside the frame
      let ok = false;
      const prevLift = tagState[t.id]?.lift ?? 0;
      t.lift = 0;
      const clear = t.hj ? [] : keepClear(t);
      const prevSide = tagState[t.id]?.side ?? 0, seen = new Set(), stale = wall - (tagState[t.id]?.liftT ?? -9) > 1.1; // (a lifted name comes back down once there is room)
      const tries = t.hj ? [[0, 0]] : [stale ? [0, 0] : [prevLift, prevSide], [prevLift, prevSide], [0, 0], [1, 0], [2, 0], [0, 1], [0, -1], [1, 1], [1, -1], [3, 0]].filter((x) => !seen.has(String(x)) && seen.add(String(x)));
      
      for (const [storey, side] of tries) {
        const [tw0] = hud.tagSize(t.id); const tw = tw0 * t.scale, th = th0 * t.scale, pad = 8;
        const up = storey * (th + 8), sx = side * tw * 0.36, box = { l: t.x - tw / 2 + sx, r: t.x + tw / 2 + sx, t: t.y - th - 6 - up, b: t.y + 4 - up };
        if (box.t < 0 && storey) continue;
        if (t.hj) {
          // a gag's tag always shows: slide it clear of the tower / map / bars (sideways first, else below)
          for (const rc of rects) {
            if (!hit(box, { l: rc.left, r: rc.right, t: rc.top, b: rc.bottom }, pad)) continue;
            const dxR = rc.right + pad - box.l, dxL = box.r - (rc.left - pad);
            const dx = (dxR <= dxL || rc.left - pad - tw < 0) && rc.right + pad + tw < w ? dxR : -dxL;
            if (Math.abs(dx) < tw * 1.3 && box.l + dx >= 0 && box.r + dx <= w) { box.l += dx; box.r += dx; t.x += dx; }
            else { const dy = rc.bottom + pad - box.t; box.t += dy; box.b += dy; t.y += dy; }
          }
          // the rival's name keeps off the face of whoever it's happening to
          { const o = tags.find((x) => x !== t && x.hj && x.want && x.dist < t.dist && placed.length); if (o) { const f = { l: o.x - o.px * 0.17, r: o.x + o.px * 0.17, t: o.y, b: o.y + o.px * 0.62 }; if (hit(box, f, 0)) { const dx = t.x >= o.x ? f.r + 6 - box.l : f.l - 6 - box.r; if (box.l + dx > 4 && box.r + dx < w - 4) { box.l += dx; box.r += dx; t.x += dx; } } }
          // two of them side by side, never one on top of the other
          for (const p of placed) if (hit(box, p)) { const right = (box.l + box.r) >= (p.l + p.r), dx = right ? p.r + 8 - box.l : p.l - 8 - box.r; if (box.l + dx > 4 && box.r + dx < w - 4) { box.l += dx; box.r += dx; t.x += dx; } else { const lift = p.t - 8 - box.b, dy = box.t + lift > 4 ? lift : p.b + 8 - box.t; box.t += dy; box.b += dy; t.y += dy; } }
          for (const rc of rects) if (hit(box, { l: rc.left, r: rc.right, t: rc.top, b: rc.bottom }, pad)) { const dy = rc.bottom + pad - box.t; if (dy < h * 0.3) { box.t += dy; box.b += dy; t.y += dy; } } }
          placed.push(box); t.mini = false; ok = true; break;
        }
        if (placed.some((p) => hit(box, p))) continue;
        if (clear.some((p) => hit(box, p, 2))) continue;
        if (rects.some((rc) => hit(box, { l: rc.left, r: rc.right, t: rc.top, b: rc.bottom }, pad))) continue;
        placed.push(box); t.lift = storey; t.liftPx = up; t.side = side; t.sidePx = sx; ok = true; break;
      }
      if (!ok) { t.want = false; { const [tw0] = hud.tagSize(t.id), tw = tw0 * t.scale / 2, S0 = tagState[t.id], y = t.y - (S0?.liftPx || 0), x = t.x + (S0?.sidePx || 0); t.clash = placed.some((p) => hit({ l: x - tw, r: x + tw, t: y - th0 * t.scale - 6, b: y + 4 }, p, 0)); } t.hjBlock = tags.some((o) => o.hj && o.want && o !== t && hit({ l: t.x - th0, r: t.x + th0, t: t.y - th0 - 6, b: t.y + 4 }, o.body, 2)); }
    }
    // stability: show after 0.2 s of wanting (at once for a hijink / right after a cut), stay up >= 1.2 s, hide after
    // 0.45 s of not wanting (at once when off screen); badge <-> full name only after 0.5 s; CSS fades both ways
    for (const t of tags) {
      const S1 = tagState[t.id] ||= { on: false, chg: -1e9, wantT: null, unwantT: null, mini: false, miniT: null, lift: 0, liftPx: 0, side: 0, sidePx: 0, at: wall };
      if (t.want) { S1.unwantT = null; S1.wantT ??= wall; } else { S1.wantT = null; S1.unwantT ??= wall; }
      if (!S1.on && t.want && (t.hj || cutNow || wall - S1.wantT >= 0.2)) { S1.on = true; S1.chg = wall; S1.mini = t.mini; }
      else if (S1.on && !t.want && !t.hj && (t.hard || t.hjBlock || (t.clash && wall - S1.unwantT >= 0.08) || (wall - S1.unwantT >= 0.45 && wall - S1.chg >= 1.2))) { S1.on = false; S1.chg = wall; }
      if (S1.on && t.mini !== S1.mini) { S1.miniT ??= wall; if (wall - S1.miniT >= 0.5 || t.hj) { S1.mini = t.mini; S1.miniT = null; } } else S1.miniT = null;
      if (t.want && ((t.lift ?? 0) !== S1.lift || (t.side ?? 0) !== S1.side)) S1.liftT = wall; S1.lift = t.lift ?? 0; S1.side = t.side ?? 0;
      const k = cutNow || S1.chg === wall ? 1 : Math.min(1, (wall - S1.at) * 9); S1.at = wall;
      S1.liftPx += ((t.liftPx || 0) - S1.liftPx) * k; t.y -= S1.liftPx; S1.sidePx += ((t.sidePx || 0) - S1.sidePx) * k; t.x += S1.sidePx; // (glides, never jumps)
      t.visible = S1.on && !(t.hard && !t.hj && !t.want); t.mini = S1.mini && !t.hj;
      if (t.hard && t.hj && !t.want) t.visible = false; // a hijink runner off the screen: nothing to point at
    }
    if (!st) {
      if (mode !== 'race') return { tags };
      // before the gun: no positions yet, so no tower rows
      return { tags, raceS: 0, leaderM: 0, map: false, order: ids.map((id) => ({ id, hidden: true, gapText: '' })) };
    }
    // (a photo finish stays a secret until the verdict: the bar holds the order they came in, both marked "?")
    const tbc = secret() ? sim.finishOrder.slice(0, 2) : [], shown = tbc.length ? sim.stateAt(sim.firstFinishB - 0.05).order : st.order;
    const order = shown.map((id, i) => {
      const r = st.byId[id];
      if (tbc.includes(id)) return { id, gapText: 'PHOTO', posHtml: '?', finished: false, hidden: false };
      let gapText = r.gapText === 'LEADER' ? '' : r.gapText; // seconds behind the leader
      if (r.finished && sim.photoFinish && id === sim.finishOrder[1] && /^\+0(\.0)?s$/.test(gapText || '')) gapText = 'PHOTO';
      return { id, gapText, finished: r.finished, hidden: false };
    });
    return {
      raceS: st.raceS, leaderM: st.leader.m, tags, order, map: mapOn(),
      dots: st.order.map((id, i) => ({ x: st.byId[id].x, z: st.byId[id].z, colour: pubById[id].colour.primary, lead: i === 0, focus: director?.shot?.ids?.includes(id), ring: backedBy[id]?.length ? backerInfo(backedBy[id][0], players).colour : null })),
    };
  }

  // picture-in-picture course map: through the race, not in the finish set-piece / replays / freeze-frames
  function mapOn() { const t = director?.shot?.type; return mode === 'race' && b > 0.5 && !replay && freeze <= 0 && marketT == null && !['finishcam', 'finishrun', 'winface', 'linecam', 'placecam', 'celebrate'].includes(t) && !(sim && b > sim.firstFinishB); }


  // ---------- spatial backer rings (ground halo in each backing player's colour) ----------
  const ringGeo = new THREE.RingGeometry(0.78, 1.0, 48); ringGeo.rotateX(-Math.PI / 2);
  const rings = {};
  function updateRings() {
    for (const id of ids) {
      const g = rings[id] || (rings[id] = new THREE.Group());
      if (!g.parent) runners[id].root.add(g);
      for (const c of [...g.children]) { g.remove(c); c.material.dispose(); }
      (backedBy[id] || []).forEach((name, k) => {
        const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: backerInfo(name, players).colour, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
        m.scale.setScalar(1 + k * 0.32); m.position.y = 0.06 + k * 0.01; m.renderOrder = 2; g.add(m);
      });
    }
  }
  // a soft contact shadow under every runner: it stays on the road and thins out when he leaves it
  const blobTex = canvasTexture(64, 64, (g) => { const q = g.createRadialGradient(32, 32, 2, 32, 32, 31); q.addColorStop(0, 'rgba(20,24,60,0.75)'); q.addColorStop(0.5, 'rgba(20,24,60,0.4)'); q.addColorStop(1, 'rgba(20,24,60,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); });
  const blobGeo = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2);
  const blobs = ids.map((id) => { const m = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })); m.renderOrder = 1; scene.add(m); return { id, m }; });
  const bodyP = new THREE.Vector3();
  function placeBlobs() {
    for (const { id, m } of blobs) { const r = runners[id]; m.visible = r.root.visible && mode === 'race'; if (!m.visible) continue;
      const p = r.root.position, g = C.heightAt(p.x, p.z) + 0.165; bodyP.set(0, 0, 0); (r.body || r.root.children[0]).getWorldPosition(bodyP); const lift = Math.max(0, bodyP.y - g + 0.1); m.position.set(p.x, g, p.z); m.scale.setScalar(1 + lift * 0.18); m.material.opacity = 0.9 / (1 + lift * 0.9); }
  }
  const gapLine = createGapLine({ scene, C, camera }); let gapShot = null;
  const gagNear = (bb) => (plan?.hijinks || []).some((hj) => bb > (hj.telegraphAtBroadcastS ?? hj.atBroadcastS - 2) - 0.8 && bb < (hj.untilBroadcastS ?? hj.endBroadcastS ?? hj.atBroadcastS + 4) + 0.8);
  function scaleRings() {
    placeBlobs();
    for (const id of ids) { const g = rings[id]; if (!g || !g.children.length) continue; const d = camera.position.distanceTo(runners[id].root.position); g.scale.setScalar(THREE.MathUtils.clamp(d * 0.016, 0.9, 3.2)); const p = runners[id].root.position; g.position.y = mode === 'race' ? Math.min(0, C.heightAt(p.x, p.z) + 0.16 - p.y) : 0; } // (a flying runner leaves his ring on the road)
  }
  updateRings();

  // the camera->subject sightline (2D) for the crowd mask of tracking shots
  const sight = { ax: 0, az: 0, bx: 0, bz: 0 };
  function corridorMask(x, z) {
    const vx = sight.bx - sight.ax, vz = sight.bz - sight.az, L2 = vx * vx + vz * vz || 1;
    if (sight.near && (x - sight.ax) ** 2 + (z - sight.az) ** 2 < 144) return true; // close hijink cameras: nobody right in the lens
    const u = ((x - sight.ax) * vx + (z - sight.az) * vz) / L2; if (u < 0.03 || u > 0.92) return false;
    const px = sight.ax + vx * u - x, pz = sight.az + vz * u - z; return px * px + pz * pz < (sight.near ? 16 : 2.2 * 2.2);
  }
  // bunting (and the picket fences: they'd fill the low side-on line cameras' foreground)
  function setBunting(on) { const T = world.theme; for (const o of [T.flags, T.poles, T.rope, T.fences]) if (o) o.visible = on; }
  // the photo-finish camera stands on the park side of the line
  const secret = () => freeze > 0 && !photoVerdict;
  let _ps = 0; function photoSide() { if (!_ps) { const f = world.anchors.finish; _ps = world.inPark(f.x + f.rx * 16, f.z + f.rz * 16) ? 1 : -1; } return _ps; }

  // ---------- shadows follow the action ----------
  function updateSun(target, size) {
    const s = Math.max(30, Math.min(220, size));
    const cam = sun.shadow.camera;
    if (cam.right !== s) { cam.left = -s; cam.right = s; cam.top = s; cam.bottom = -s; cam.near = 1; cam.far = 900; cam.updateProjectionMatrix(); }
    const texel = (2 * s) / sun.shadow.mapSize.x;
    const tx = Math.round(target.x / texel) * texel, tz = Math.round(target.z / texel) * texel;
    sun.target.position.set(tx, target.y, tz);
    sun.position.set(tx + sunDir.x * 400, target.y + sunDir.y * 400, tz + sunDir.z * 400);
  }

  // ---------- intro ----------
  const INTRO_POSES = ['wave', 'flex', 'point', 'stretch', 'spin', 'bow'];
  function introPose(r, i) { const h = [...(r.personality || r.id)].reduce((a, c) => a + c.charCodeAt(0), i); return INTRO_POSES[h % INTRO_POSES.length]; }
  function playIntro(onDone, o = {}) {
    mode = 'intro'; hud.setDim(true); hud.clearBanner(); hud.photo(false); hud.results(null); clearPodium(); hud.market(false); marketT = null; paused = false; canvas.style.filter = '';
    placeAtStart('idle');
    const per = o.perRunnerS ?? opts.introPerRunnerS ?? 4.2;
    const fly = o.flyoverS ?? 7;
    introState = { t: 0, idx: -1, per, fly, onDone, waiting: false, segStart: 0, minSeg: 2.5, done: false, group: false };
    return { flyoverS: fly, perRunnerS: per, runners: ids.slice() };
  }
  function advanceIntro(dt) {
    const I = introState; if (!I) return;
    I.t += dt;
    const st = startSlots;
    if (I.idx === -1) {
      if (!I.title && I.t > 0.8) { I.title = true; showTitle(true); }
      // helicopter flyover onto the start line
      const u = Math.min(1, I.t / I.fly), k = easeInOut(u);
      const s = C.sample(0);
      const ctr = new THREE.Vector3(170, 0, -40);
      const ang = 2.2 - k * 2.0, R = 520 - k * 470;
      const pos = new THREE.Vector3(ctr.x + Math.cos(ang) * R, 190 - k * 170, ctr.z + Math.sin(ang) * R);
      const end = new THREE.Vector3(s.x + s.tx * 22 + s.rx * 10, s.y + 9, s.z + s.tz * 22 + s.rz * 10);
      pos.lerp(end, k * k);
      const look = ctr.clone().setY(15).lerp(new THREE.Vector3(s.x, s.y + 1, s.z), Math.min(1, k * 1.2));
      camera.position.copy(pos); camera.lookAt(look); setFov(50);
      if (u >= 1) nextIntro();
      return;
    }
    if (I.group) {
      const s = C.sample(0); const u = (I.t - I.segStart) / 3;
      camera.position.set(s.x + s.tx * (9 + u * 2) + s.rx * 2, s.y + 2.2 + u * 0.6, s.z + s.tz * (9 + u * 2) + s.rz * 2);
      camera.lookAt(s.x, s.y + 1.3, s.z); setFov(46);
      if (u >= 1 && !I.done) { I.done = true; hud.introCard(null); const cb = I.onDone; introState = null; mode = 'idle'; cb?.(); }
      return;
    }
    const id = ids[I.idx]; const sl = st[id];
    const u = I.t - I.segStart;
    const fwd = new THREE.Vector3(Math.sin(sl.yaw), 0, Math.cos(sl.yaw)), rt = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const ht = runners[id].height;
    const dist = 3.2 + ht * 0.6 - Math.min(0.6, u * 0.12);
    camera.position.set(sl.x + fwd.x * dist + rt.x * 0.9, sl.y + ht * 0.62, sl.z + fwd.z * dist + rt.z * 0.9);
    camera.lookAt(sl.x - rt.x * 1.25, sl.y + ht * 0.55, sl.z - rt.z * 1.25); setFov(40);
    if (!I.waiting && u >= I.per) nextIntro();
    if (I.waiting === 'released' && u >= I.minSeg) nextIntro();
  }
  function showTitle(on) {
    const pr = round || {};
    hud.titleCard(on, { title: pr.title || 'MARKRUN', kicker: pr.number ? `ROUND ${pr.number}` : 'LIVE FROM FINSBURY PARK', theme: pr.theme ? (typeof pr.theme === 'string' ? pr.theme : pr.theme.label || pr.theme.name || '') : '' });
  }
  function nextIntro() {
    const I = introState; if (I.idx === -1) showTitle(false); I.idx++; I.segStart = I.t;
    for (const id of ids) runners[id].set('idle');
    if (I.idx >= ids.length) { I.group = true; for (const id of ids) runners[id].set('pose', 'point'); hud.introCard(null); setTimeout(() => {}, 0); for (const id of ids) runners[id].set('wave'); return; }
    const id = ids[I.idx]; const r = runners[id];
    r.set(introPose(pubById[id], I.idx) === 'wave' ? 'wave' : 'pose', introPose(pubById[id], I.idx));
    if (opts.introCards !== false) hud.introCard(pubById[id]);
    I.waiting = false;
    const ret = opts.onIntroRunner?.(id, I.idx);
    if (ret && typeof ret.then === 'function') { I.waiting = true; ret.then(() => { if (introState === I) I.waiting = 'released'; }, () => { if (introState === I) I.waiting = 'released'; }); }
  }

  // ---------- race ----------
  function playRace(onEvent, onDone) {
    if (!sim) throw new Error('createRaceView: playRace needs a plan (pass opts.plan or call loadPlan(plan) first)');
    mode = 'race'; hud.setDim(false); hud.results(null); clearPodium(); introState = null; hud.introCard(null); hud.titleCard(false); hud.market(false); marketT = null; paused = false; canvas.style.filter = '';
    b = -PRE_ROLL; stung.clear(); evIdx = 0; countdownIdx = 0; freeze = 0; photoDone = false; raceDone = false; replay = null; replayDone = false; curSlow = 1; hud.replay(false); firedBanners.clear(); for (const k in pairBanner) delete pairBanner[k]; titleShown = !!opts.skipRaceTitle; hud.setDimTop(false);
    raceCb = { onEvent, onDone };
    placeAtStart('idle');
    director.reset();
    hij.reset(); dmgKey = ''; wearDamage(-1);
  }
  const countdowns = [[-3, '3'], [-2, '2'], [-1, '1'], [0, 'GO!']];
  // short stingers (UI_SPEC: <= 1.5 s, upper third, one at a time)
  const pairBanner = {};
  function bannerFor(e) {
    if (e.type !== 'finish' && (e.offAir || hij.activeAt(e.broadcastS ?? b) || hij.activeAt((e.broadcastS ?? b) + 1.2))) return null; // one message at a time: a gag has the screen
    switch (e.type) {
      case 'lead_change': return ['LEAD CHANGE', '', '#ff3d8b'];
      case 'overtake': {
        // one stinger per duel: a back-and-forth between the same two inside 12 s, or a pass that is also the lead
        // changing hands (that one gets LEAD CHANGE), doesn't repeat it
        const pair = [e.by, e.on].sort().join('|'), at = e.broadcastS ?? b;
        if ((plan.events || []).some((x) => x.type === 'lead_change' && Math.abs((x.broadcastS ?? -9) - at) < 0.3 && x.to === e.by)) return null;
        // a hijink that causes this pass has its own caption for it
        if ((plan.hijinks || []).some((x) => x.consequence && (x.who === e.by || x.who === e.on) && at > (x.telegraphAtBroadcastS ?? 1e9) && at < (x.untilBroadcastS ?? -1) + 1)) return null;
        if (at - (pairBanner[pair] ?? -99) < 12) { pairBanner[pair] = at; return null; }
        pairBanner[pair] = at;
      }
        return backedIds.includes(e.by) || backedIds.includes(e.on) ? ['OVERTAKE', pubById[e.by] && pubById[e.on] ? `${shortOf(pubById[e.by])} passes ${shortOf(pubById[e.on])}` : '', '#2e6fe0'] : null;
      case 'hill': return ['THE HILL', '', '#3aa845'];
      case 'lap': return ['LAP 2', '', '#2e6fe0'];
      case 'final_stretch': return ['FINAL STRETCH', '', '#ff8a1f'];
      case 'diversion': return firedBanners.has('div') ? null : (firedBanners.add('div'), ['DISTRACTED!', '', '#b04bff']);
      case 'finish': return e.place === 1 && !sim.photoFinish ? ['WINNER!', shortOf(pubById[sim.finishOrder[0]]), '#ffb000', 2.2] : null;
      default: return null;
    }
  }
  let hitHold = 0;
  function stepRace(dt) {
    if (freeze > 0) {
      freeze -= dt;
      // the verdict lands after the scan (~60% of the freeze)
      if (!photoVerdict && freeze < freeze0 * 0.4) {
        photoVerdict = true; const [a1, a2] = sim.finishOrder;
        const mg = sim.byId[a2].officialS - sim.byId[a1].officialS;
        hud.photoResult(shortOf(pubById[a1]), photoMargin(mg));
      }
      if (freeze <= 0) { freeze = 0; hud.photo(false); world.anchors.finishArch.visible = true; setBunting(true); startReplay(); }
      return;
    }
    if (replay) { stepReplay(dt); return; }
    if (hitHold > 0) { hitHold -= dt; return; }
    const prev = b;
    curSlow = slowFactor(b);
    b = b + dt * curSlow;
    { const t = hij.hitIn(prev, b); if (t != null) { b = t; hitHold = 0.085; } } // (a few frames of stillness on the impact)
    // a stinger wipe covers the picture as the edit jumps (hud.stinger is fully closed STING_IN after it starts)
    for (const j of sim.jumps) if (j.end > j.b && !stung.has(j.b) && b >= j.b - STING_IN * curSlow && b < j.b) {
      stung.add(j.b); hud.stinger(`${(Math.min(5000, sim.stateAt(j.end + 0.01).leader.m) / 1000).toFixed(1)} KM`); raceCb?.onEvent?.({ kind: 'sfx', name: 'wipe', gain: 0.55 });
    }
    // the highlights edit: over a quiet stretch in one go, straight into the next shot
    for (const j of sim.jumps) if (b >= j.b && b < j.end) b = j.end + 1e-3;
    if (b < -4.2 && !titleShown) { titleShown = true; showTitle(true); hud.setDimTop(true); }
    if (b >= -3.6 && titleShown === true) { titleShown = 'done'; showTitle(false); hud.setDimTop(false); }
    // countdown
    while (countdownIdx < countdowns.length && b >= countdowns[countdownIdx][0]) {
      const [t, txt] = countdowns[countdownIdx++];
      hud.countdown(txt);
      raceCb?.onEvent?.({ kind: 'countdown', n: txt === 'GO!' ? 0 : Number(txt), text: txt, broadcastS: t });
      if (t === -3) for (const id of ids) runners[id].set('ready');
    }
    // plan events + commentary
    while (evIdx < timeline.length && b >= timeline[evIdx].at) {
      const e = timeline[evIdx++].evt;
      try { raceCb?.onEvent?.(e); } catch (err) { console.error(err); }
      if (e.kind === 'event') { const bn = bannerFor(e); if (bn) hud.showBanner(...bn); }
    }
    // photo finish freeze-frame
    if (sim.photoFinish && !photoDone && b >= sim.firstFinishB) {
      photoDone = true; b = sim.firstFinishB; freeze = freeze0 = opts.photoFreezeS ?? 2.8; photoVerdict = false;
      { const [a1, a2] = sim.finishOrder; hud.photo(true, { a: shortOf(pubById[a1]), b: shortOf(pubById[a2]) }); }
      raceCb?.onEvent?.({ kind: 'photo_finish', broadcastS: b, ids: sim.finishOrder.slice(0, 2) });
    }
    // instant replay once the slow-mo has eased out (photo finishes go via the freeze-frame first)
    if (!replayDone && !replay && b >= sim.firstFinishB + 1.1) startReplay();
    if (!raceDone && b >= sim.lastFinishB + 3.5) { raceDone = true; raceCb?.onDone?.(); }
  }
  // the verdict's margin: the clock's gap, or (a dead heat on the clock) how far back the runner-up was on the line
  function photoMargin(mg) {
    if (mg >= 0.95) return `${mg.toFixed(mg < 1.5 ? 1 : 0)} s`;
    const st0 = sim.stateAt(sim.firstFinishB), r2 = st0.byId[sim.finishOrder[1]];
    const m = Math.max(0, 5000 - (r2.finished ? 5000 : r2.m));
    const md = m < 0.08 ? 'a nose' : m < 1 ? `${Math.round(m * 100)} cm` : `${m.toFixed(1)} m`;
    return mg < 0.5 ? `${md} (same time!)` : md;
  }
  // 0.35x for ~1 s either side of the first finish, eased in/out over 0.6 s (same clock for every runner)
  function slowFactor(bb) {
    if (!sim || opts.finishSlowMo === false) return 1;
    const gag = hij.slowAt(bb); if (gag < 1) return gag; // (a beat of slow motion on a gag's hit)
    const d = Math.abs(bb - sim.firstFinishB);
    const w = d < 1 ? 1 : d < 1.6 ? 1 - smooth01((d - 1) / 0.6) : 0;
    return 1 - (1 - SLOW) * w;
  }
  function smooth01(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
  function startReplay() {
    if (replayDone || opts.finishReplay === false) { replayDone = true; afterReplay(); return; }
    const win = sim.byId[sim.finishOrder[0]];
    const b0 = Math.max(0, raceToBroadcast(plan.timeMap, timeAtDistance(win.progress, 5000 - 11)));
    replay = { t: 0, b0, b1: sim.firstFinishB + 0.75, resume: b };
    hud.replay(true);
  }
  function stepReplay(dt) {
    replay.t += dt;
    if (!replay.stamped && replay.t >= STAMP_S) { replay.stamped = true; afterReplay(); } // (the stamp lands while he is still on the screen)
    if (replay.t >= REPLAY_S) { replay = null; replayDone = true; hud.replay(false); director.reset(true); }
  }
  function replayB() { const u = Math.min(1, replay.t / REPLAY_S); return replay.b0 + (replay.b1 - replay.b0) * (1 - Math.pow(1 - u, 1.25)); }
  function afterReplay() {
    const winnerId = sim.finishOrder[0];
    const info = { kind: 'winner_replay_done', winnerId, photoFinish: !!sim.photoFinish, broadcastS: b };
    try { raceCb?.onEvent?.(info); } catch (err) { console.error(err); }
    if (opts.onWinnerStamp) { try { opts.onWinnerStamp({ winnerId, photoFinish: !!sim.photoFinish }); } catch (err) { console.error(err); } }
    else hud.showBanner('WINNER!', shortOf(pubById[winnerId]), '#ffb000', 2.4);
  }

  function applyBackedBy(bb) {
    backedBy = bb || {};
    backedIds = Object.keys(backedBy).filter((k) => (backedBy[k] || []).length);
    hud.setBackedBy(backedBy); director?.setBacked(backedIds);
    updateRings();
  }

  // pranks: { [runnerId]: [{ kind }] } -> what the runner wears from now on
  function setCostumes(map) { for (const id of ids) runners[id].setCostume((map?.[id] || []).map((x) => x.kind)); }
  if (opts.costumes) setCostumes(opts.costumes);

  // ---------- seeking (TV reload / resume mid-broadcast) ----------
  function seekRace(bb, warm = 1.2) {
    if (!sim) throw new Error('createRaceView: seek in a race needs a plan');
    bb = Math.max(-PRE_ROLL, Math.min(sim.lastFinishB + 3.5, Number(bb) || 0));
    mode = 'race'; introState = null; clearPodium(); raceCb = raceCb || {};
    hud.setDim(false); hud.introCard(null); hud.results(null); hud.photo(false); hud.market(false); hud.clearBanner(); hud.titleCard(false); hud.setDimTop(false);
    canvas.style.filter = ''; world.anchors.finishArch.visible = true; setBunting(true); marketT = null; freeze0 = 1; photoVerdict = false;
    titleShown = bb >= -3.6 ? 'done' : bb < -4.2 ? false : 'done';
    director.reset();
    // warm up animation/camera state over the last `warm` seconds without firing anything
    const steps = Math.round(warm * 30);
    for (let i = steps; i >= 0; i--) {
      b = bb - i / 30;
      if (b < -3) for (const id of ids) runners[id].set('idle'); else if (b < 0) for (const id of ids) runners[id].set('ready');
      if (i > 0) { director.update(b, 1 / 30, shots); if (b >= 0) applyRace(b, 1 / 30); else for (const id of ids) runners[id].update(1 / 30, {}); }
    }
    b = bb;
    stung.clear(); for (const j of sim.jumps) if (j.b <= b + STING_IN) stung.add(j.b);
    // everything at or before bb counts as already broadcast
    evIdx = timeline.findIndex((x) => x.at > b); if (evIdx < 0) evIdx = timeline.length;
    countdownIdx = countdowns.findIndex((c) => c[0] > b); if (countdownIdx < 0) countdownIdx = countdowns.length;
    photoDone = b >= sim.firstFinishB; raceDone = b >= sim.lastFinishB + 3.5; freeze = 0;
    replay = null; replayDone = b >= sim.firstFinishB + 1.1; curSlow = 1; hud.replay(false);
    hij.seek(b);
  }
  function seekIntro(t) {
    const I = introState; if (!I) return;
    t = Math.max(0, Number(t) || 0);
    const n = ids.length;
    if (t < I.fly) { I.t = t; return; }
    showTitle(false); I.title = true;
    const idx = Math.min(n, Math.floor((t - I.fly) / I.per));
    I.idx = idx - 1; I.t = t;
    nextIntro(); // fires onIntroRunner for the runner we land on (not for the skipped ones)
    I.segStart = I.fly + idx * I.per;
  }
  function seek(t) {
    if (mode === 'intro') return seekIntro(t);
    return seekRace(t);
  }

  // ---------- podium ----------
  function clearPodium() { if (podium) { podium.dispose(); podium = null; } }
  function showPodium(results, { card } = {}) {
    mode = 'podium'; hij.reset?.(); hud.setDim(true); hud.clearBanner(); introState = null; hud.titleCard(false); hud.market(false); marketT = null; paused = false; canvas.style.filter = ''; hud.photo(false);
    clearPodium();
    const order = results?.finishOrder?.length ? [...results.finishOrder].sort((a, b) => a.place - b.place) : (sim?.finishOrder || ids).map((id, i) => ({ runnerId: id, place: i + 1, officialS: sim?.byId[id].officialS ?? 0, timeText: sim ? fmtTime(sim.byId[id].officialS) : '' }));
    dmgKey = ''; wearDamage(1e9);
    const stolen = (plan?.hijinks || []).find((h) => h.kind === 'goose_chase');
    podium = buildPodium(scene, C, world, runners, order, { camera, offsetX: opts.podiumOffset ?? 3.9, guest: stolen ? guestGoose(pubById[stolen.who]?.colour.secondary || '#13315c') : null });
    if ((card ?? opts.podiumCard) !== false) hud.results(order.map((o) => ({ place: o.place, nickname: pubById[o.runnerId]?.nickname || o.runnerId, colour: pubById[o.runnerId]?.colour.primary || '#888', timeText: o.timeText || fmtTime(o.officialS) })));
  }

  // ---------- main loop ----------
  let last = performance.now(), raf = 0;
  let cheer = 0;
  const frameStats = { frames: 0, acc: 0, fps: 0 };
  // Adaptive quality: if the machine can't hold a smooth picture, trade sharpness (then shadow detail) for frames.
  // Only ever steps down, and the level is remembered for later rounds so the picture never visibly hunts.
  const basePR = renderer.getPixelRatio();
  // (post: 3 = the full lens, 2 = no motion blur, 1 = colour and bloom only, 0 = straight to the canvas)
  const QUALITY = [{ pr: 1, sh: 2048, post: 3, aa: 4 }, { pr: 0.8, sh: 2048, post: 3, aa: 4 }, { pr: 0.72, sh: 1024, post: 2, aa: 2 }, { pr: 0.62, sh: 1024, post: 1, aa: 2 }, { pr: 0.5, sh: 0, post: 0, aa: 0 }];
  let slowSecs = 0, warmSecs = 0, slowSum = 0, trial = null;
  function setQuality(q) {
    qualityLevel = Math.max(0, Math.min(QUALITY.length - 1, q));
    const Q = QUALITY[qualityLevel];
    post.setLevel(Q.post, Q.aa); vig.style.display = post.level ? 'none' : '';
    renderer.setPixelRatio(Math.max(0.5, basePR * Q.pr)); resize();
    if (Q.sh) { if (sun.shadow.mapSize.x !== Q.sh) { sun.shadow.mapSize.set(Q.sh, Q.sh); sun.shadow.map?.dispose(); sun.shadow.map = null; } sun.castShadow = true; } else sun.castShadow = false;
  }
  function judgeFps(fps) {
    if (opts.adaptive === false || (typeof document !== 'undefined' && document.hidden)) return;
    if (++warmSecs <= 3) return; // shader compilation and texture uploads
    if (trial) { // did the last step help? If not (a 30 Hz telly, or a busy processor), put the picture back and leave it alone
      trial.n++; trial.sum += fps;
      if (trial.n < 3) return;
      if (trial.sum / trial.n < trial.before * 1.1) { setQuality(qualityLevel - 1); qualityLocked = true; }
      trial = null; slowSecs = 0; slowSum = 0; return;
    }
    if (fps < 44) { slowSecs++; slowSum += fps; } else { slowSecs = 0; slowSum = 0; }
    if (slowSecs >= 3 && !qualityLocked && qualityLevel < QUALITY.length - 1) { trial = { before: slowSum / slowSecs, n: 0, sum: 0 }; slowSecs = 0; slowSum = 0; warmSecs = 2; setQuality(qualityLevel + 1); }
  }
  if (qualityLevel && opts.adaptive !== false) setQuality(qualityLevel);
  function setFov(f) { if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } }
  // the lens: focus on whoever the shot is about; long lenses throw the background out, aerials keep everything
  const lens = { subjects: ids.map(() => ({ x: 0, y: -999, z: 0, r: 1.8 })), sunDir, focus: 20, range: 5, dof: 0, near: 0, glare: weather.grade?.glare ?? 0.3, flash: 0 };
  const lastCam = { p: new THREE.Vector3(), q: new THREE.Quaternion(), shot: null, mode: '', fov: 0 };
  function trackLens(dt) {
    const hardCut = mode !== lastCam.mode || (mode === 'race' && director?.shot !== lastCam.shot && director?.shot?.hard !== false) || camera.position.distanceTo(lastCam.p) > 9 || camera.quaternion.angleTo(lastCam.q) > 0.6;
    post.track(camera, dt, hardCut);
    lastCam.p.copy(camera.position); lastCam.q.copy(camera.quaternion); lastCam.mode = mode; lastCam.shot = director?.shot;
  }
  function setLens() {
    const gag = mode === 'race' && b > 0 ? hij.focus?.(b) : null;
    ids.forEach((id, i) => { const p = runners[id].root.position, S = lens.subjects[i]; S.x = p.x; S.y = p.y; S.z = p.z; S.r = gag?.ids.includes(id) ? gag.r : 1.9; });
    const fov = camera.fov;
    let f = 20, range = 4, dof = 0.35, near = 0.5;
    if (mode === 'race' && director) {
      const sh = director.shot, tgt = replay ? [runners[sim.finishOrder[0]].root.position] : freeze > 0 ? null : (sh?.ids || []).map((id) => runners[id]?.root.position).filter(Boolean);
      const ds = (tgt?.length ? tgt : [director.cam.look]).map((p) => camera.position.distanceTo(p)).sort((x, y) => x - y);
      const lk = replay ? ds[0] : camera.position.distanceTo(director.cam.look);
      let inShot = ds.filter((d) => Math.abs(d - lk) < 18); if (!inShot.length && tgt?.length) inShot = [ds.reduce((m, d) => (Math.abs(d - lk) < Math.abs(m - lk) ? d : m))];
      const lo = inShot[0] ?? lk, hi = inShot.at(-1) ?? lk;
      f = (lo + hi) / 2; range = (hi - lo) / 2 + 3 + f * 0.05;
      dof = WIDE_SHOTS.has(sh?.type) ? 0.12 : THREE.MathUtils.clamp(1.2 - fov / 42, 0.3, 1); near = WIDE_SHOTS.has(sh?.type) ? 0 : 0.9;
      // a gag's own camera: the threat first, sharp and close, then the pull to whoever is about to meet it
      if (sh?.type === 'gagset' && !replay) { const u = b - sh.u0; near = 0.25; if (u < 1.25) { f = sh.q.al; range = 1.6; dof *= 0.8; } }
      if (sh?.focus === 'deep') { dof *= 0.35; near *= 0.3; }
    } else if (mode === 'podium' && podium) { f = camera.position.distanceTo(podium.center); range = 5; dof = 0.6; near = 0.4; }
    else if (mode === 'intro') { const fl = introState?.idx === -1; f = fl ? 60 : 5.5; range = fl ? 80 : 1.6; dof = fl ? 0 : 0.85; near = 0; }
    lens.focus += (f - lens.focus) * (director?.shot !== lens.shot || mode !== 'race' ? 1 : 0.12); lens.shot = director?.shot; // (a quick focus pull inside a shot)
    lens.range = range; lens.dof = dof; lens.near = near;
    lens.flash = mode === 'race' && b > 0 && !replay ? hij.flashAt(b) : 0;
    lens.shutter = freeze > 0 || paused ? 0 : 0.62;
    return lens;
  }
  const crowdUp = () => Math.max(cheer, mode === 'race' && b > 0 ? hij.crowdAt(b) : 0);
  function frame(dt, noRender = false) {
    wall += dt;
    let st = null;
    if (!paused) {
      if (mode === 'intro') advanceIntro(dt);
      if (mode === 'race') stepRace(dt);
    }
    const ddt = paused || hitHold > 0 ? 0 : dt;
    if (mode === 'race') {
      if (freeze > 0) {
        // photo-finish freeze-frame: side-on at the line
        const f = world.anchors.finish;
        world.anchors.finishArch.visible = false; // virtual side-on camera looks straight down the line
        setBunting(false); // nothing hanging between the photo camera and the line
        // frame the line and the runner-up: both big, side-on, low
        const st2 = sim.stateAt(b), s2 = st2.byId[sim.finishOrder[1]];
        const back = Math.min(7, Math.max(0.8, 5000 - s2.m)); // metres the runner-up still has to go
        const midA = -back / 2 + 0.3, Ls = photoSide();
        const fitH = Math.max(3.6, (back + 4.5) / 1.78);
        const side = 7.6, ah = midA + 7.2, camD = Math.hypot(side, 7.2); // (three-quarter front and up a step: both straining faces, one beside the other)
        camera.position.set(f.x + f.rx * side * Ls + f.tx * ah, f.y + 2.7, f.z + f.rz * side * Ls + f.tz * ah);
        camera.lookAt(f.x + f.tx * midA, f.y + 0.95, f.z + f.tz * midA); setFov(THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(4.1, fitH) / (2 * camD))));
        camera.updateMatrixWorld();
        const a = new THREE.Vector3(f.x + f.rx * 3, f.y + 0.05, f.z + f.rz * 3).project(camera), c = new THREE.Vector3(f.x - f.rx * 3, f.y + 0.05, f.z - f.rz * 3).project(camera);
        hud.photoLine([(a.x * 0.5 + 0.5) * canvas.clientWidth, (-a.y * 0.5 + 0.5) * canvas.clientHeight], [(c.x * 0.5 + 0.5) * canvas.clientWidth, (-c.y * 0.5 + 0.5) * canvas.clientHeight]);
      } else if (replay) {
        // REPLAY: down on the tarmac behind the tape, looking up at him as he hits it, re-evaluated from the sim
        const f = world.anchors.finish, rb = replayB(), w = sim.stateAt(rb).byId[sim.finishOrder[0]];
        camera.position.set(f.x + f.tx * 10 + f.rx * 2.6 * photoSide(), f.y + 0.6, f.z + f.tz * 10 + f.rz * 2.6 * photoSide());
        camera.lookAt(w.x, w.y + 1.6, w.z); setFov(THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(2.25 / Math.hypot(camera.position.x - w.x, camera.position.z - w.z))), 12, 42));
      } else if (paused && marketT != null) {
        // HALFWAY MARKET: freeze-frame of the race, slow orbit around the leaders
        marketT += dt;
        const stm = sim.stateAt(Math.max(0, b));
        const l0 = stm.byId[stm.order[0]];
        const lead = stm.order.slice(0, 3).map((id) => stm.byId[id]).filter((r) => Math.abs(r.m - l0.m) < 25);
        const c = new THREE.Vector3(); for (const r of lead) c.add(new THREE.Vector3(r.x, r.y, r.z)); c.divideScalar(Math.max(1, lead.length));
        if (!marketBase) marketBase = Math.atan2(camera.position.x - c.x, camera.position.z - c.z);
        const a = marketBase + marketT * 0.12, R = 10 + Math.min(25, l0.m - lead.at(-1).m) * 0.4;
        const k = Math.min(1, marketT / 1.2); const ease = k * k * (3 - 2 * k);
        const px = c.x + Math.sin(a) * R, pz = c.z + Math.cos(a) * R;
        camera.position.set(px, Math.max(c.y + 3 + ease * 2, C.heightAt(px, pz) + 2.5), pz);
        camera.lookAt(c.x, c.y + 2.3, c.z); setFov(44);
      } else director.update(b, ddt, shots, { shake: replay || b < 0 ? 0 : hij.shakeAt(b) });
      st = b >= 0 ? sim.stateAt(b) : null;
      if (replay) st = sim.stateAt(replayB());
      // cut away trees between a tracking camera and its subject
      const occ = freeze <= 0 && marketT == null && TRACK_SHOTS.has(director.shot?.type);
      // the side-on place and close-finish line cameras look across the line, the gantry back through it: the arch's
      // legs would fill their frames; the bunting and fences hang across the side-on lines of sight
      const onLine = ['linecam', 'placecam', 'finishrun'].includes(director.shot?.type) && !replay;
      if (freeze <= 0) { // (freeze ends slightly negative: "!freeze" would be false for good after a photo finish)
        world.anchors.finishArch.visible = !((onLine || director.shot?.cam?.name === 'gantry') && !replay); setBunting(!onLine); }
      world.setOcclusionCorridor(occ ? camera.position : null, occ ? director.cam.look : null);
      // keep spectators out of the sightline: the camera->subject corridor of tracking shots, and the near side of
      // the line for the side-on place / photo cameras
      const stype = director.shot?.type;
      const kind = freeze > 0 || stype === 'linecam' || stype === 'finishrun' ? `photo${photoSide()}` : replay ? '' : stype === 'placecam' ? `place${director.shot.fside || 0}` : TRACK_SHOTS.has(stype) ? 'corridor' : '';
      if (kind !== maskKind) {
        maskKind = kind;
        const f = world.anchors.finish;
        if (kind.startsWith('photo') || kind.startsWith('place')) {
          const sd = kind.startsWith('photo') ? photoSide() : director.shot.fside || 1;
          crowd.setMask((x, z) => { const lat = ((x - f.x) * f.rx + (z - f.z) * f.rz) * sd, al = (x - f.x) * f.tx + (z - f.z) * f.tz; return lat > 0 && lat < 17 && al > (stype === 'finishrun' ? -110 : -30) && al < 14; });
        } else if (kind === 'corridor') crowd.setMask(corridorMask);
        else crowd.setMask(null);
      }
      if (kind === 'corridor') { sight.near = stype?.startsWith('gag') || stype === 'hillside' || !!director.shot?.angled || !!director.shot?.cam?.hill; /* (cameras standing among the spectators) */ sight.ax = camera.position.x; sight.az = camera.position.z; sight.bx = director.cam.look.x; sight.bz = director.cam.look.z; }
      if (b < 0) { for (const id of ids) runners[id].update(ddt, {}); }
      else if (replay) { const u = Math.min(1, replay.t / REPLAY_S); curSlow = Math.max(0.12, (replay.b1 - replay.b0) / REPLAY_S * 1.25 * Math.pow(1 - u, 0.25)); applyRace(replayB(), ddt); }
      else applyRace(b, freeze > 0 ? 0 : ddt);
      const shotType = director.shot?.type;
      updateSun(director.cam.look, WIDE_SHOTS.has(shotType) ? 160 : 70);
      if (!replay && b >= 0) hij.frame(ddt, b);
    } else if (mode === 'podium' && podium) {
      world.setOcclusionCorridor(null);
      podium.update(ddt, wall);
      for (const id of ids) runners[id].update(ddt, {});
      updateSun(podium.center, 40);
    } else {
      for (const id of ids) runners[id].update(ddt, {});
      if (mode === 'idle') {
        const s = C.sample(0); const a = wall * 0.12;
        camera.position.set(s.x + Math.sin(a) * 14, s.y + 4.5, s.z + Math.cos(a) * 14); camera.lookAt(s.x, s.y + 1.2, s.z); setFov(45);
      }
      updateSun(new THREE.Vector3(startSlots[ids[0]]?.x ?? 0, 0, startSlots[ids[0]]?.z ?? 0), mode === 'intro' && introState?.idx === -1 ? 160 : 40);
    }
    hudDt += dt; trackLens(paused ? 0 : dt);
    if (noRender) { weather.update(wall, Math.min(0.1, dt), camera, null, ids.map((id) => runners[id]), true); return; }
    scaleRings(); // intermediate sub-step: simulation only
    world.update(wall);
    funfair?.update(wall);
    const rpos = ids.map((id) => runners[id].root.position);
    crowd.update(wall, camera.position, rpos, mode === 'podium' ? 0.9 : crowdUp() > 0.02 ? 0.35 + 0.65 * crowdUp() : null);
    weather.update(wall, Math.min(0.1, dt), camera, mode === 'race' && director ? director.cam.look : null, ids.map((id) => runners[id]));
    const hs = mode === 'race' ? hudState(st, b > -1 && marketT == null && !replay) : hudState(null, false);
    { const shotNow = mode === 'race' && b > 3 ? director?.shot : null, cut = shotNow !== gapShot; gapShot = shotNow;
      hs.gap = gapLine.update(hudDt, { st: mode === 'race' ? st : null, shot: shotNow, cut, quiet: !!replay || freeze > 0 || marketT != null || !sim || b > sim.firstFinishB || gagNear(b),
        at: (id) => ({ x: runners[id].root.position.x, z: runners[id].root.position.z, m: st.byId[id].m }), gapS: (f, r) => st.raceS - timeAtDistance(sim.R.find((x) => x.id === f).progress, st.byId[r].m) }); }
    hud.root.classList.toggle('mr-gag', mode === 'race' && b > 0 && !!hij.activeAt(b)); hud.root.classList.toggle('mr-mkt', marketT != null); // (the market has its own table)
    hud.update(hudDt, hs);
    hudDt = 0;
    post.render(scene, camera, setLens(), wall);
    if (mode === 'race' && over.children.some((o) => o.visible)) {
      for (const o of over.children) if (o.visible && o.userData.txt) {
        const kk = o.scale.y / o.userData.base, d = Math.max(1, burstP.copy(o.position).sub(camera.position).dot(camera.getWorldDirection(burstD))), H = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), hh = H * 0.27, ww = hh * o.userData.aspect;
        burstP.copy(o.position).project(camera); const mx = 0.97 - ww / (H * camera.aspect), my = 0.97 - hh / H;
        burstP.set(THREE.MathUtils.clamp(burstP.x, -mx, mx), THREE.MathUtils.clamp(burstP.y, -0.3, Math.min(my, 0.62)), burstP.z).unproject(camera); o.position.copy(burstP); o.scale.set(ww * kk, hh * kk, 1);
      } renderer.setRenderTarget(null); renderer.autoClear = false; renderer.render(over, camera); renderer.autoClear = true; } // comic bursts, over the lens
  }
  // Real elapsed wall time drives the clock (no slow motion on slow GPUs). It is sub-stepped in <=0.1 s chunks so no
  // event is skipped; a long gap (background tab) catches up at most MAX_CATCHUP s per frame.
  const MAX_CATCHUP = 2;
  function loop(now) {
    if (disposed) return;
    raf = requestAnimationFrame(loop);
    const real = Math.max(0, (now - last) / 1000); last = now;
    // paused behind another screen (the whole of betting): draw nothing, so the computer is free for the voices, and
    // don't judge the frame rate of a picture nobody can see
    if (paused && canvas.clientWidth === 0) { frameStats.frames = 0; frameStats.acc = 0; return; }
    frameStats.frames++; frameStats.drawn = (frameStats.drawn || 0) + 1; frameStats.acc += real; if (frameStats.acc > 1) { frameStats.fps = frameStats.frames / frameStats.acc; judgeFps(frameStats.fps); frameStats.frames = 0; frameStats.acc = 0; }
    advance(Math.min(MAX_CATCHUP, real) * speed);
  }
  function advance(total) {
    let left = total;
    if (left <= 1e-6) { frame(0); return; }
    while (left > 1e-6) { const step = Math.min(left, 0.1); left -= step; frame(step, left > 1e-6); }
  }
  if (!opts.manualLoop) raf = requestAnimationFrame(loop);

  function dispose() {
    disposed = true; cancelAnimationFrame(raf);
    ro?.disconnect(); window.removeEventListener('resize', resize);
    for (const id in rings) for (const c of rings[id].children) c.material.dispose(); ringGeo.dispose(); for (const { m } of blobs) { scene.remove(m); m.material.dispose(); } blobGeo.dispose(); blobTex.dispose();
    clearPodium();
    for (const id of ids) { scene.remove(runners[id].root); runners[id].dispose(); }
    gapLine.dispose(); hij.dispose(); crowd.dispose(); weather.dispose(); funfair?.dispose(); dressing.dispose(); world.dispose(); hud.dispose();
    scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    disposeRunnerGeometry(); disposeMaterialCache();
    post.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); canvas.remove(); vig.remove();
  }

  // debug / test helpers (used by preview + screenshot harness)
  const debug = {
    seek(bb, warm = 1.2) { seekRace(bb, warm); paused = true; frame(0); },
    introAt(idx, t = 1.5) {
      playIntro(() => {}, {}); paused = false;
      if (idx < 0) { introState.t = t; advanceIntro(0); frame(0); paused = true; return; }
      introState.t = introState.fly; advanceIntro(0);
      while (introState && introState.idx < idx) { introState.t = introState.segStart + introState.per + 0.01; advanceIntro(0); }
      for (let i = 0; i < t * 30; i++) { advanceIntro(1 / 30); for (const id of ids) runners[id].update(1 / 30, {}); }
      paused = true; frame(0);
    },
    podiumAt(t = 3) { hud.introCard(null); showPodium(null); for (let i = 0; i < t * 30; i++) { podium.update(1 / 30, i / 30); for (const id of ids) runners[id].update(1 / 30, {}); } paused = true; frame(0); },
    photoAt() { this.seek(sim.firstFinishB - 0.05); paused = false; photoDone = false; for (let i = 0; i < 3; i++) frame(1 / 30); paused = true; frame(0); },
    render() { frame(0); },
    unpause() { paused = false; },
    // tallest on-screen runner's height as a fraction of the frame height (framing checks)
    runnerFrac() {
      camera.updateMatrixWorld(); let best = 0; const a = new THREE.Vector3(), c = new THREE.Vector3();
      for (const id of ids) { const r = runners[id]; a.copy(r.root.position).project(camera); c.copy(r.root.position).setY(r.root.position.y + r.height).project(camera); if (a.z > 1 || Math.abs(a.x) > 1 || a.y > 1.2 || c.y < -1.2) continue; best = Math.max(best, Math.abs(c.y - a.y) / 2); }
      return best;
    },
    lookFrom(px, py, pz, lx, ly, lz, fov = 45) { mode = 'debugcam'; camera.position.set(px, py, pz); camera.lookAt(lx, ly, lz); setFov(fov); hud.setDim(true); post.track(camera, 0, true); post.render(scene, camera, { sunDir }, 0); },
    step(dt, render = true) { frame(dt, !render); },
    hij,
    get mode() { return mode; },
    runners, headOf: (id) => runners[id].root.getObjectByName("head"), visual, get b() { return b; }, get shots() { return shots; }, get sim() { return sim; }, C, get director() { return director; }, renderer, post, scene, camera, info: () => renderer.info, fps: () => frameStats.fps, quality: () => qualityLevel,
  };

  return {
    playIntro, playRace, showPodium,
    // During the race, pausing shows the HALFWAY MARKET freeze-frame (slow orbit; broadcast time does not advance).
    setPaused(p, { market = true, marketText } = {}) {
      p = !!p; if (p === paused) return; paused = p;
      if (mode === 'race' && freeze <= 0 && opts.marketOnPause !== false && market) {
        if (p) { marketT = 0; marketBase = 0; hud.market(true, marketText ?? opts.marketText ?? 'Place your halfway bets!'); canvas.style.filter = 'saturate(1.2) contrast(1.06)'; }
        else { marketT = null; hud.market(false); canvas.style.filter = ''; director.reset(false); }
      }
    },
    setSpeed(x) { speed = Math.max(0.05, Number(x) || 1); },
    // the shell's players ([{ name, avatar: { emoji, colour } }]): backers show as avatars on the tower, tags and map
    setPlayers(list) { players = list || []; hud.setPlayers(players); updateRings(); },
    seek, setCostumes,
    setQuiet: (v) => hud.setQuiet(v), // a call panel has the floor
    setCheer(v) { cheer = Math.max(0, Math.min(1, Number(v) || 0)); }, // 0..1: the sofa's roar gets the crowd going
    loadPlan(pl, { backedBy: bb } = {}) {
      if (mode === 'race') throw new Error('createRaceView: loadPlan during a race');
      if (bb) applyBackedBy(bb);
      setupPlan(pl);
    },
    setBackedBy(bb) {
      applyBackedBy(bb);
      // re-plan the camera (backed-runner preference) unless a race is mid-broadcast
      if (sim && mode !== 'race') { shots = buildShotList({ plan, sim, backedIds, hasDiversion, C, world, funfair, hijinks: plan.hijinks || [] }); }
    },
    dispose,
    /** extras */
    hudRoot: hud.root,
    get broadcastTime() { return mode === 'intro' ? (introState?.t ?? 0) : b; },
    get durationS() { return sim ? PRE_ROLL + sim.lastFinishB + 3.5 : 0; },
    preRollS: PRE_ROLL,
    _debug: debug,
  };
}
