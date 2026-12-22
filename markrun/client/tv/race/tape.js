// The finishing tape: strung across the line for the first man home. It snaps on his chest and streams off behind him.
// Everything is a function of the time since he crossed, so the slow motion, the photo and the replay all agree.
import * as THREE from 'three';
import { PATH_W } from './course.js';

export function createTape(scene, f, C) {
  const N = 22, HALF = PATH_W / 2 + 0.5, W = 0.2, LEN = 3.6;
  const mat = new THREE.MeshBasicMaterial({ color: '#ff2d6f', side: THREE.DoubleSide }), sides = [-1, 1].map(() => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3));
    const ix = []; for (let i = 0; i < N; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(ix);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.visible = false; scene.add(m); return m;
  });
  const y0 = C.heightAt(f.x, f.z) + 0.16, P = new THREE.Vector3(), Q = new THREE.Vector3(), fwd = new THREE.Vector3(), rt = new THREE.Vector3();
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function update(t, root) { // t: broadcast seconds since the winner crossed
    const on = t > -14 && t < 3.4; for (const m of sides) m.visible = on; if (!on) return;
    fwd.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y)); rt.set(-fwd.z, 0, fwd.x);
    const lat = (root.position.x - f.x) * f.rx + (root.position.z - f.z) * f.rz, chest = 1.42, hit = t > -0.06, k = sm(-0.06, 0.4, t), drop = Math.max(0, t - 1.5);
    P.copy(root.position).addScaledVector(fwd, 0.36); P.y += chest - drop * drop * 0.7;
    sides.forEach((m, si) => {
      const sg = si ? 1 : -1, a = m.geometry.attributes.position;
      for (let i = 0; i <= N; i++) {
        const u = i / N, end = sg * HALF, l0 = Math.max(-HALF, Math.min(HALF, lat)), l = l0 + (end - l0) * u;
        Q.set(f.x + f.rx * l, y0 + chest + 0.05 * Math.sin(l * 2 + t * 5) - 0.1 * (1 - (l / HALF) ** 2), f.z + f.rz * l);
        if (hit) { // round his chest, then out behind in the wind
          const d = u * LEN, back = Math.max(0, d - 0.3), wv = Math.sin(d * 3.2 - t * 17 + si * 2), x = P.x + rt.x * sg * (Math.min(d, 0.3) + 0.12 * back + wv * 0.07 * back) - fwd.x * back * 0.9, z = P.z + rt.z * sg * (Math.min(d, 0.3) + 0.12 * back + wv * 0.07 * back) - fwd.z * back * 0.9;
          const e = u < 0.08 ? 1 : k; Q.x += (x - Q.x) * e; Q.z += (z - Q.z) * e; Q.y += (Math.max(y0 + 0.05, P.y + wv * 0.13 * Math.min(1.4, back) + 0.12 * back - drop * back * 0.5) - Q.y) * e;
        }
        a.setXYZ(i * 2, Q.x, Q.y + W / 2, Q.z); a.setXYZ(i * 2 + 1, Q.x, Q.y - W / 2, Q.z);
      }
      a.needsUpdate = true;
    });
  }
  return { update, dispose() { for (const m of sides) { scene.remove(m); m.geometry.dispose(); } mat.dispose(); } };
}
