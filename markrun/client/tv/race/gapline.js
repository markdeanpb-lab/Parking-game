// The virtual gap line: the graphic every athletics broadcast draws on the road between two runners in an aerial or
// tracking shot. Arrows run along the tarmac from the chaser to the runner he is chasing, with the real gap in seconds.
import * as THREE from 'three';
import { canvasTexture } from './toon.js';

const SHOTS = new Set(['drone', 'heli', 'chase', 'hill', 'wide', 'fixed']);
const N = 40, WIDTH = 0.8;
export function createGapLine({ scene, C, camera }) {
  const pos = new Float32Array(N * 2 * 3), uv = new Float32Array(N * 2 * 2), idx = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx);
  const tex = canvasTexture(64, 128, (g) => { // one arrow head per tile, ink edge, gold fill
    g.clearRect(0, 0, 64, 128); g.lineJoin = 'round'; g.beginPath();
    g.moveTo(6, 82); g.lineTo(32, 34); g.lineTo(58, 82); g.lineTo(58, 108); g.lineTo(32, 62); g.lineTo(6, 108); g.closePath();
    g.lineWidth = 10; g.strokeStyle = '#14183c'; g.stroke(); g.fillStyle = '#ffd23c'; g.fill();
  });
  tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5 });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false; scene.add(mesh);
  // only where the road between them can actually be seen: some height in the camera and daylight between them on screen
  const pa = new THREE.Vector3(), pb = new THREE.Vector3(), dir = new THREE.Vector3();
  function readable(A, B, on) {
    camera.updateMatrixWorld(); if (-camera.getWorldDirection(dir).y < (on ? 0.08 : 0.1)) return false;
    pa.set(A.x, C.heightAt(A.x, A.z), A.z).project(camera); pb.set(B.x, C.heightAt(B.x, B.z), B.z).project(camera);
    const dx = Math.abs(pa.x - pb.x) * camera.aspect, dy = Math.abs(pa.y - pb.y);
    return Math.hypot(dx, dy) > (on ? 0.3 : 0.36) && dx > (on ? 0.2 : 0.26) && Math.max(Math.abs(pa.x), Math.abs(pb.x)) < 0.95 && Math.min(pa.y, pb.y) > -0.78;
  }
  let pair = null, since = 0, k = 0, off = 0; const S = {}, v = new THREE.Vector3();
  // subjects = the shot's runners; at(id) = { x, z, m, finished }; gapS(front, back) = seconds
  function update(dt, { st, shot, cut, quiet, at, gapS }) {
    let want = null;
    if (st && shot && !quiet && SHOTS.has(shot.type)) {
      const seen = st.order.filter((id) => (shot.ids || []).includes(id));
      for (let i = 0; i < seen.length - 1 && !want; i++) {
        const A = st.byId[seen[i]], B = st.byId[seen[i + 1]], d = A.m - B.m;
        if (!A.finished && !B.finished && !A.div && !B.div && d > (pair ? 3.6 : 4.5) && d < (pair ? 48 : 42) && readable(at(seen[i]), at(seen[i + 1]), !!pair)) want = [seen[i], seen[i + 1]];
      }
    }
    if (cut || String(want) !== String(pair)) { since = 0; if (cut || k < 0.02) { pair = want; k = 0; } }
    since += dt; k += (((want && String(want) === String(pair) && since > 0.7) ? 1 : 0) - k) * (1 - Math.exp(-6 * dt));
    if (!pair || k < 0.02) { mesh.visible = false; return null; }
    const [f, r] = pair, A = at(f), B = at(r), a = C.sample(A.m, f, {}), b = C.sample(B.m, r, {});
    const la = (A.x - a.x) * a.rx + (A.z - a.z) * a.rz, lb = (B.x - b.x) * b.rx + (B.z - b.z) * b.rz;
    const m0 = B.m + 1.3, m1 = B.m + 1.3 + (A.m - 1.3 - B.m - 1.3) * Math.min(1, since < 0.7 ? 1 : (since - 0.7) * 1.8 + 0.05); // (drawn from the chaser to his target)
    off = (off + dt * 1.6) % 1;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1), m = m0 + (m1 - m0) * u, w = (m - B.m) / Math.max(1, A.m - B.m), l = lb + (la - lb) * (w * w * (3 - 2 * w));
      C.sample(m, f, S);
      for (let s = 0; s < 2; s++) { const o = l + (s ? 1 : -1) * WIDTH / 2, j = (i * 2 + s) * 3, x = S.x + S.rx * o, z = S.z + S.rz * o; pos[j] = x; pos[j + 1] = C.heightAt(x, z) + 0.2; pos[j + 2] = z; uv[(i * 2 + s) * 2] = s; uv[(i * 2 + s) * 2 + 1] = (m - m0) / 1.25 - off; }
    }
    geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = true; mesh.visible = true; mat.opacity = 0.95 * k;
    // the label rides the middle of the line
    C.sample((A.m + B.m) / 2, f, S); v.set(S.x + S.rx * (la + lb) / 2, C.heightAt(S.x, S.z) + 0.3, S.z + S.rz * (la + lb) / 2).project(camera);
    const g = gapS(f, r);
    return Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.72 && v.z < 1 && g > 0.25 ? { nx: v.x * 0.5 + 0.5, ny: 0.5 - v.y * 0.5, text: `${g.toFixed(1)}s`, k } : null;
  }
  return { update, dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); tex.dispose(); } };
}
