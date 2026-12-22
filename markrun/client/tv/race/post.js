// The broadcast picture: everything that makes the scene look like it was shot through a real lens.
//   scene (HDR, MSAA, + depth) -> half-res MOTION blur (camera reprojection; runners stay pin sharp) -> half-res BOKEH
//   (telephoto depth of field round the subject) -> BLOOM -> composite: grade, sun glare, vignette, a breath of grain.
// Every stage is optional (see `level`), so a slow laptop can shed them one by one; with post off the scene is drawn
// straight to the canvas exactly as before.
import * as THREE from 'three';

// one undefined pixel (a degenerate normal somewhere) would be smeared by the blurs into a black blob: read round it
const SAFE = `
  bool bad(vec3 c) { float s = c.r + c.g + c.b; return isnan(s) || isinf(s); }
  vec3 sceneAt(vec2 u) { vec3 c = texture2D(tScene, u).rgb; if (bad(c)) { vec2 px = 2.0 / vec2(textureSize(tScene, 0)); c = texture2D(tScene, u + px).rgb; if (bad(c)) c = texture2D(tScene, u - px * 2.0).rgb; if (bad(c)) c = vec3(0.35); } return max(c, vec3(0.0)); }`;
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const DEPTH = /* glsl */`
  uniform sampler2D tDepth; uniform mat4 uInvVP; uniform mat4 uPrevVP; uniform float uNear, uFar;
  float viewZ(float d) { return uNear * uFar / max(1e-6, uFar - d * (uFar - uNear)); }
  vec3 worldAt(vec2 uv, float d) { vec4 p = uInvVP * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;

export function createPost(renderer) {
  const ok = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; quadScene.add(quad);
  const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
  let sceneRT = null, half1 = null, half2 = null, q1 = null, q2 = null, e1 = null, e2 = null, samples = 4;
  let W = 0, H = 0, level = ok ? 3 : 0; // 0 off, 1 grade + bloom, 2 + depth of field, 3 + motion blur
  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  const shared = { tDepth: { value: null }, uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uNear: { value: 0.3 }, uFar: { value: 9000 } };
  const subj = Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 1));

  // motion blur (camera only) + circle of confusion in alpha
  const mMotion = mk(/* glsl */`
    varying vec2 vUv; uniform sampler2D tScene;${SAFE} uniform vec2 uRes; uniform float uShutter; uniform float uMaxPx; uniform vec4 uSubj[6];
    uniform float uFocus, uRange, uDof, uNearDof; ${DEPTH}
    float moving(vec3 w) { float m = 1.0; for (int i = 0; i < 6; i++) { vec2 d = w.xz - uSubj[i].xz; float dy = w.y - uSubj[i].y; if (dy > -1.0 && dy < 5.5) m = min(m, smoothstep(uSubj[i].w * 0.75, uSubj[i].w * 1.3, length(d))); } return m; }
    float coc(float z) { float f = smoothstep(uFocus + uRange, uFocus * 1.9 + uRange * 2.0 + 12.0, z); float n = 1.0 - smoothstep(uFocus * 0.28, max(uFocus * 0.29, uFocus * 0.7 - uRange), z); return max(f * uDof, n * uNearDof); }
    void main() {
      float d = texture2D(tDepth, vUv).x; vec3 w = worldAt(vUv, d);
      vec4 p = uPrevVP * vec4(w, 1.0); vec2 v = (vUv - (p.xy / p.w * 0.5 + 0.5)) * uShutter;
      vec2 px = v * uRes; float l = length(px); if (l > uMaxPx) { v *= uMaxPx / l; l = uMaxPx; }
      float m = d >= 1.0 ? 1.0 : moving(w); l *= m;
      vec3 c = sceneAt(vUv); float wt = 1.0;
      if (l > 1.5) for (int i = 0; i < 9; i++) {
        float t = (float(i) + 0.5 + 0.35 * fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5)) / 9.0 - 0.5; vec2 u = vUv + v * t;
        float dk = texture2D(tDepth, u).x; float k = dk >= 1.0 ? 1.0 : moving(worldAt(u, dk)); k = k * k + 0.0001;
        c += sceneAt(u) * k; wt += k;
      }
      gl_FragColor = vec4(min(c / wt, vec3(12.0)), max(coc(viewZ(d)), smoothstep(1.5, 5.0, l)));
    }`, { tScene: { value: null }, uRes: { value: new THREE.Vector2() }, uShutter: { value: 0 }, uMaxPx: { value: 60 }, uSubj: { value: subj }, uFocus: { value: 20 }, uRange: { value: 5 }, uDof: { value: 0 }, uNearDof: { value: 0 }, ...shared });
  // bokeh: golden-angle disc, samples weighted by their own blur so sharp runners never smear into the background
  const mBokeh = mk(/* glsl */`
    varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uPx; uniform float uRadius, uFocus, uRange, uDof, uNearDof; ${DEPTH}
    float coc(float z) { float f = smoothstep(uFocus + uRange, uFocus * 1.9 + uRange * 2.0 + 12.0, z); float n = 1.0 - smoothstep(uFocus * 0.28, max(uFocus * 0.29, uFocus * 0.7 - uRange), z); return max(f * uDof, n * uNearDof); }
    void main() {
      vec4 c0 = texture2D(tIn, vUv); float z0 = viewZ(texture2D(tDepth, vUv).x), r0 = coc(z0);
      vec3 c = c0.rgb; float wt = 1.0, a = 0.0; float R = uRadius * max(r0, uNearDof * 0.6);
      if (R > 0.4) for (int i = 1; i <= 22; i++) {
        float fi = float(i), th = fi * 2.39996, rr = sqrt(fi / 22.0); vec2 u = vUv + vec2(cos(th), sin(th)) * rr * R * uPx;
        float z = viewZ(texture2D(tDepth, u).x), r = coc(z);
        float k = z < z0 - 0.5 ? smoothstep(rr - 0.35, rr + 0.1, r) : r0; // nearer samples only spill over us when they are themselves blurred
        vec3 s = texture2D(tIn, u).rgb; float lum = dot(s, vec3(0.3, 0.6, 0.1)); k *= 1.0 + 1.6 * smoothstep(0.75, 1.6, lum); // highlights bloom into discs
        c += s * k; wt += k; if (z < z0 - 0.5) a = max(a, r * smoothstep(rr - 0.35, rr + 0.1, r));
      }
      gl_FragColor = vec4(c / wt, max(max(c0.a, r0), a * 0.8));
    }`, { tIn: { value: null }, uPx: { value: new THREE.Vector2() }, uRadius: { value: 10 }, uFocus: { value: 20 }, uRange: { value: 5 }, uDof: { value: 0 }, uNearDof: { value: 0 }, ...shared });
  const mBright = mk(/* glsl */`varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uPx; uniform float uT; vec3 lit(vec3 c) { float s = c.r + c.g + c.b; return isnan(s) || isinf(s) ? vec3(0.0) : min(c, vec3(6.0)); }
    void main(){ vec3 c = vec3(0.0); for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) c += lit(texture2D(tIn, vUv + (vec2(float(x), float(y)) - 0.5) * 2.0 * uPx).rgb); c *= 0.25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(uT, uT + 0.7, l), 1.0); }`, { tIn: { value: null }, uPx: { value: new THREE.Vector2() }, uT: { value: 0.85 } });
  const mBlur = mk(/* glsl */`varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uDir;
    void main(){ vec3 c = texture2D(tIn, vUv).rgb * 0.227; c += (texture2D(tIn, vUv + uDir * 1.385).rgb + texture2D(tIn, vUv - uDir * 1.385).rgb) * 0.316; c += (texture2D(tIn, vUv + uDir * 3.231).rgb + texture2D(tIn, vUv - uDir * 3.231).rgb) * 0.070; gl_FragColor = vec4(c, 1.0); }`, { tIn: { value: null }, uDir: { value: new THREE.Vector2() } });
  const mFinal = mk(/* glsl */`
    varying vec2 vUv; uniform sampler2D tScene, tBlur, tB1, tB2;${SAFE} uniform float uUseBlur, uBloom, uAspect, uTime, uGlare, uSat, uFlash; uniform vec2 uSun; uniform vec3 uSunCol, uShadow, uHigh;
    void main() {
      vec3 c = sceneAt(vUv);
      if (uUseBlur > 0.5) { vec4 b = texture2D(tBlur, vUv); c = mix(c, b.rgb, smoothstep(0.02, 0.35, b.a)); }
      vec3 bl = texture2D(tB1, vUv).rgb * 0.55 + texture2D(tB2, vUv).rgb * 0.8; c += bl * uBloom;
      // looking towards the sun: warm air in the lens
      vec2 sd = (vUv - uSun) * vec2(uAspect, 1.0); float g = exp(-dot(sd, sd) * 1.6) * uGlare; c += uSunCol * g * (0.35 + 0.65 * exp(-dot(sd, sd) * 9.0));
      // grade: gentle S-curve with a soft shoulder, cool shadows, warm highlights
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, uSat); c = max(c, 0.0);
      c *= mix(uShadow, uHigh, smoothstep(0.03, 0.75, l));
      vec3 s = c * 1.02; c = mix(s, 1.0 - exp(-(s - 0.62) * 1.75) * 0.38 , step(0.62, s)); // linear to 0.62, then roll off to 1
      vec2 q = (vUv - vec2(0.5, 0.53)) * vec2(1.0, 0.92); c *= 1.0 - 0.42 * smoothstep(0.32, 0.86, length(q) * 1.12);
      vec3 o = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      o = mix(o, smoothstep(0.0, 1.0, o), 0.16);
      o += (fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.014;
      gl_FragColor = vec4(mix(o, vec3(1.0), uFlash), 1.0);
    }`, { tScene: { value: null }, tBlur: { value: null }, tB1: { value: null }, tB2: { value: null }, uUseBlur: { value: 0 }, uBloom: { value: 0.32 }, uAspect: { value: 1.78 }, uTime: { value: 0 }, uGlare: { value: 0 }, uSat: { value: 1.12 }, uFlash: { value: 0 }, uSun: { value: new THREE.Vector2(9, 9) }, uSunCol: { value: new THREE.Color(1, 0.82, 0.5) }, uShadow: { value: new THREE.Vector3(0.93, 0.97, 1.1) }, uHigh: { value: new THREE.Vector3(1.035, 1.0, 0.95) } });

  function alloc(w, h) {
    if (w === W && h === H && sceneRT) return;
    W = w; H = h;
    if (!sceneRT) {
      const depth = new THREE.DepthTexture(w, h); depth.type = THREE.UnsignedIntType;
      sceneRT = rt({ depthBuffer: true, samples, depthTexture: depth });
      half1 = rt(); half2 = rt(); q1 = rt(); q2 = rt(); e1 = rt(); e2 = rt();
    }
    sceneRT.setSize(w, h);
    const s = (t, k) => t.setSize(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)));
    s(half1, 2); s(half2, 2); s(q1, 4); s(q2, 4); s(e1, 10); s(e2, 10);
  }
  function drop() { for (const t of [sceneRT, half1, half2, q1, q2, e1, e2]) { t?.depthTexture?.dispose(); t?.dispose(); } sceneRT = half1 = half2 = q1 = q2 = e1 = e2 = null; W = H = 0; }
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, cam); };

  const prevVP = new THREE.Matrix4(), curVP = new THREE.Matrix4(), size = new THREE.Vector2(), sunP = new THREE.Vector3(), camDir = new THREE.Vector3();
  let have = false, lastDt = 1 / 60;
  // call once per simulated step (even undrawn ones): remembers where the camera was, for the motion blur
  function track(camera, dt, cut) { camera.updateMatrixWorld(); prevVP.copy(curVP); curVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (cut || !have || dt <= 0) prevVP.copy(curVP); have = true; lastDt = Math.max(1 / 240, dt || 1 / 60); }
  // lens: { focus (m), range (m, sharp either side), dof 0..1, near 0..1, radius (px at 1080p), subjects: [{x,y,z,r}], sunDir, glare }
  function render(scene, camera, lens = {}, t = 0) {
    if (!level) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
    renderer.getDrawingBufferSize(size); alloc(size.x, size.y);
    const autoReset = renderer.info.autoReset; renderer.info.autoReset = false; renderer.info.reset();
    renderer.setRenderTarget(sceneRT); renderer.clear(); renderer.render(scene, camera);
    const shadowAuto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    const k = size.y / 1080, dof = level >= 2 ? lens.dof || 0 : 0, near = level >= 2 ? lens.near || 0 : 0, blurOn = level >= 2 && (dof > 0.01 || near > 0.01 || level >= 3);
    shared.tDepth.value = sceneRT.depthTexture; shared.uInvVP.value.copy(curVP).invert(); shared.uPrevVP.value.copy(prevVP); shared.uNear.value = camera.near; shared.uFar.value = camera.far;
    if (blurOn) {
      for (const m of [mMotion, mBokeh]) { m.uniforms.uFocus.value = lens.focus ?? 20; m.uniforms.uRange.value = lens.range ?? 5; m.uniforms.uDof.value = dof; m.uniforms.uNearDof.value = near; }
      const S = lens.subjects || []; subj.forEach((v, i) => { const q = S[i]; if (q) v.set(q.x, q.y, q.z, q.r || 1.8); else v.set(0, -999, 0, 1); });
      mMotion.uniforms.tScene.value = sceneRT.texture; mMotion.uniforms.uRes.value.set(size.x, size.y); mMotion.uniforms.uShutter.value = level >= 3 ? Math.min(1.5, (1 / 60) * (lens.shutter ?? 0.62) / lastDt) : 0; mMotion.uniforms.uMaxPx.value = 64 * k;
      pass(mMotion, half1);
      mBokeh.uniforms.tIn.value = half1.texture; mBokeh.uniforms.uPx.value.set(1 / size.x, 1 / size.y); mBokeh.uniforms.uRadius.value = (lens.radius ?? 13) * k;
      pass(mBokeh, half2);
    }
    mBright.uniforms.tIn.value = blurOn ? half2.texture : sceneRT.texture; mBright.uniforms.uPx.value.set(1 / size.x, 1 / size.y); pass(mBright, q1);
    const blur = (a, bb) => { mBlur.uniforms.tIn.value = a.texture; mBlur.uniforms.uDir.value.set(1 / a.width, 0); pass(mBlur, bb); mBlur.uniforms.tIn.value = bb.texture; mBlur.uniforms.uDir.value.set(0, 1 / a.height); pass(mBlur, a); };
    blur(q1, q2); mBlur.uniforms.tIn.value = q1.texture; mBlur.uniforms.uDir.value.set(0, 0); pass(mBlur, e1); blur(e1, e2); blur(e1, e2);
    const U = mFinal.uniforms;
    U.tScene.value = sceneRT.texture; U.tBlur.value = half2.texture; U.tB1.value = q1.texture; U.tB2.value = e1.texture; U.uUseBlur.value = blurOn ? 1 : 0; U.uAspect.value = size.x / size.y; U.uTime.value = t % 10; U.uFlash.value = lens.flash || 0;
    if (lens.sunDir) { camera.getWorldDirection(camDir); const f = camDir.dot(lens.sunDir); sunP.copy(camera.position).addScaledVector(lens.sunDir, 1000).project(camera); if (f > 0) { U.uSun.value.set(THREE.MathUtils.clamp(sunP.x * 0.5 + 0.5, -0.4, 1.4), THREE.MathUtils.clamp(sunP.y * 0.5 + 0.5, -0.2, 1.35)); U.uGlare.value = (lens.glare ?? 0.3) * THREE.MathUtils.smoothstep(f, 0.05, 0.85); } else U.uGlare.value = 0; }
    pass(mFinal, null);
    renderer.shadowMap.autoUpdate = shadowAuto; renderer.info.autoReset = autoReset;
  }
  return {
    render, track, supported: ok,
    get level() { return level; },
    setLevel(l, msaa = samples) { l = ok ? l : 0; if (msaa !== samples) { samples = msaa; drop(); } level = l; if (!l) drop(); },
    grade(o = {}) { const U = mFinal.uniforms; if (o.sat != null) U.uSat.value = o.sat; if (o.bloom != null) U.uBloom.value = o.bloom; if (o.shadow) U.uShadow.value.set(...o.shadow); if (o.high) U.uHigh.value.set(...o.high); if (o.sun) U.uSunCol.value.set(o.sun); },
    dispose() { drop(); quad.geometry.dispose(); for (const m of [mMotion, mBokeh, mBright, mBlur, mFinal]) m.dispose(); },
  };
}
