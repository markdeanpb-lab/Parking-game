// MARKRUN sound: rendered music + stings (client/assets/audio/, composed by tools/compose_audio.mjs) with synthesised
// WebAudio fallbacks for every cue, a looping stem player for the music beds, and a voice bus for the premium
// commentary. Everything loads from the game's own files (no CDN). Browsers need a user gesture first: call
// audio.unlock() from a click/keydown handler; the TV calls audio.preload() once unlocked.
const DEFAULT_BASE = (() => { try { return new URL('../assets/audio/', import.meta.url).href; } catch { return '/assets/audio/'; } })();
// cue name -> rendered asset (the synthesised version plays until the file has loaded, or if it can't)
const ASSET_CUES = { theme: 'theme', fanfare: 'fanfare', coins: 'coins', sadtrombone: 'sadtrombone', heartbeat: 'heartbeat', drumroll: 'drumroll',
  sting_in: 'sting_in', sting_comedy: 'sting_comedy', sting_drama: 'sting_drama', cardflip: 'cardflip' };
const SYNTH_STANDIN = { theme: 'fanfare', sting_in: 'sting', sting_comedy: 'reveal', sting_drama: 'sting', cardflip: 'reveal' };
const MUSIC_VOL = 0.32, MUSIC_DUCKED = 0.13;
export function createAudio({ assetBase = DEFAULT_BASE } = {}) {
  let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null, comp = null, voiceBus = null;
  let volume = 0.8, muted = false, musicOn = true, voiceGain = 1;
  let music = null; // synth: { kind, timer, nextT, step, bus } | assets: { kind, assets: true, timer, nextT, bus, stems, sources }
  let ducked = false;
  // ---- rendered assets ----
  let manifest = null, manifestP = null;
  const buffers = new Map(); // file -> AudioBuffer | null (failed)
  const loading = new Map(); // file -> Promise

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume;
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9;
    musicBus = ctx.createGain(); musicBus.gain.value = 0.32;
    sfxBus.connect(comp); musicBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    // voices skip the music compressor (no pumping): a gentle low cut and a touch of presence
    voiceBus = ctx.createGain(); voiceBus.gain.value = voiceGain;
    const vhp = ctx.createBiquadFilter(); vhp.type = 'highpass'; vhp.frequency.value = 75;
    const vpk = ctx.createBiquadFilter(); vpk.type = 'peaking'; vpk.frequency.value = 3200; vpk.Q.value = 0.9; vpk.gain.value = 2.5;
    voiceBus.connect(vhp); vhp.connect(vpk); vpk.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
    return !!c;
  }
  const ready = () => ctx && ctx.state === 'running';

  function env(g, t, a, peak, hold, rel) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  function osc(type, freq, t, dur, { gain = 0.2, a = 0.01, rel = 0.2, dest = sfxBus, detune = 0, filter = null, pan = 0 } = {}) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.detune.value = detune;
    const g = ctx.createGain();
    let node = o;
    if (filter) { const f = ctx.createBiquadFilter(); f.type = filter.type || 'lowpass'; f.frequency.value = filter.freq; f.Q.value = filter.q || 0.7; node.connect(f); node = f; }
    node.connect(g);
    let out = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(dest);
    env(g, t, a, gain, Math.max(0, dur - a), rel);
    o.start(t); o.stop(t + dur + rel + 0.05);
    return o;
  }
  function noise(t, dur, { gain = 0.2, a = 0.01, rel = 0.2, type = 'bandpass', freq = 1000, q = 1, dest = sfxBus } = {}) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    const g = ctx.createGain();
    s.connect(f); f.connect(g); g.connect(dest);
    env(g, t, a, gain, Math.max(0, dur - a), rel);
    s.start(t, Math.random()); s.stop(t + dur + rel + 0.05);
    return { s, f, g };
  }
  const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

  const SFX = {
    horn(t) { // air-horn start
      for (const [f, det] of [[233, 0], [293.7, 6], [349, -5]]) {
        const o = osc('sawtooth', f * 0.92, t, 1.1, { gain: 0.13, a: 0.03, rel: 0.25, filter: { freq: 2200 }, detune: det });
        o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
      }
      osc('square', 116.5, t, 1.1, { gain: 0.05, a: 0.03, rel: 0.25, filter: { freq: 800 } });
    },
    crowd(t, { dur = 3.5, peak = 0.32 } = {}) { // crowd swell
      for (const [freq, q, gn] of [[700, 0.8, 1], [1800, 1.2, 0.7], [3200, 1.5, 0.35]]) {
        const n = noise(t, dur * 0.4, { gain: peak * gn, a: dur * 0.45, rel: dur * 0.55, freq, q });
        const lfo = ctx.createOscillator(); lfo.frequency.value = 5 + Math.random() * 4;
        const lg = ctx.createGain(); lg.gain.value = peak * gn * 0.35;
        lfo.connect(lg); lg.connect(n.g.gain); lfo.start(t); lfo.stop(t + dur + 0.2);
      }
      // a few "woo"s
      for (let i = 0; i < 4; i++) {
        const tt = t + 0.4 + Math.random() * dur * 0.5;
        const o = osc('triangle', 500 + Math.random() * 300, tt, 0.35, { gain: 0.025, a: 0.08, rel: 0.25, filter: { freq: 1600 }, pan: Math.random() * 1.6 - 0.8 });
        o.frequency.exponentialRampToValueAtTime(800 + Math.random() * 400, tt + 0.3);
      }
    },
    whoosh(t) {
      const n = noise(t, 0.45, { gain: 0.35, a: 0.12, rel: 0.25, freq: 400, q: 2.5 });
      n.f.frequency.exponentialRampToValueAtTime(3500, t + 0.3);
      n.f.frequency.exponentialRampToValueAtTime(700, t + 0.7);
    },
    bell(t) { // final-lap bell: two dings
      for (const tt of [t, t + 0.42]) {
        [[1, 0.22, 1.6], [2.76, 0.09, 0.9], [5.4, 0.05, 0.5], [8.93, 0.03, 0.3]].forEach(([m, g, d]) => osc('sine', 830 * m, tt, 0.01, { gain: g, a: 0.003, rel: d }));
      }
    },
    fanfare(t) {
      const notes = [[67, 0, 0.14], [72, 0.15, 0.14], [76, 0.3, 0.14], [79, 0.45, 0.32], [76, 0.8, 0.14], [79, 0.95, 0.9]];
      for (const [m, dt, d] of notes) {
        for (const det of [-7, 7]) osc('sawtooth', mtof(m), t + dt, d, { gain: 0.07, a: 0.02, rel: 0.18, filter: { freq: 2600 }, detune: det });
        osc('square', mtof(m - 12), t + dt, d, { gain: 0.03, a: 0.02, rel: 0.15, filter: { freq: 1200 } });
      }
      for (const m of [60, 64, 67, 72]) osc('triangle', mtof(m), t + 0.95, 0.9, { gain: 0.06, a: 0.03, rel: 0.6 });
      SFX.cymbal(t + 0.95, 0.12);
    },
    cymbal(t, g = 0.15) { noise(t, 0.05, { gain: g, a: 0.002, rel: 1.4, type: 'highpass', freq: 6000, q: 0.5 }); },
    kaching(t) { // cash register
      noise(t, 0.03, { gain: 0.3, a: 0.002, rel: 0.05, type: 'highpass', freq: 3000 });
      noise(t + 0.05, 0.02, { gain: 0.25, a: 0.002, rel: 0.06, type: 'bandpass', freq: 1800, q: 3 });
      for (const [f, g] of [[2093, 0.14], [2637, 0.1], [3136, 0.08], [4186, 0.05]]) osc('sine', f, t + 0.12, 0.02, { gain: g, a: 0.003, rel: 0.9 });
      for (let i = 0; i < 6; i++) osc('sine', 3000 + Math.random() * 2000, t + 0.2 + i * 0.05, 0.01, { gain: 0.03, a: 0.002, rel: 0.12 });
    },
    sadtrombone(t) {
      const seq = [[55, 0, 0.42], [54, 0.48, 0.42], [53, 0.96, 0.42], [52, 1.44, 1.3]];
      for (const [m, dt, d] of seq) {
        const o = osc('sawtooth', mtof(m), t + dt, d, { gain: 0.11, a: 0.04, rel: 0.2, filter: { freq: 1100, q: 2 } });
        if (dt > 1) { // wobble on the last note
          const lfo = ctx.createOscillator(); lfo.frequency.value = 6; const lg = ctx.createGain(); lg.gain.value = 6;
          lfo.connect(lg); lg.connect(o.frequency); lfo.start(t + dt); lfo.stop(t + dt + d + 0.3);
          o.frequency.setValueAtTime(mtof(m), t + dt); o.frequency.linearRampToValueAtTime(mtof(m - 1), t + dt + d);
        }
      }
    },
    drumroll(t, { dur = 2.2 } = {}) {
      const n = Math.floor(dur * 16);
      for (let i = 0; i < n; i++) noise(t + i / 16, 0.02, { gain: 0.04 + 0.16 * (i / n), a: 0.002, rel: 0.06, freq: 1800, q: 0.8 });
      SFX.cymbal(t + dur, 0.2);
      osc('sine', 70, t + dur, 0.05, { gain: 0.5, a: 0.003, rel: 0.4 });
    },
    sting(t) { // dramatic brass stab for a stamped verdict
      for (const m of [48, 55, 60, 63]) for (const det of [-8, 8]) osc('sawtooth', mtof(m), t, 0.16, { gain: 0.05, a: 0.01, rel: 0.5, filter: { freq: 1800 }, detune: det });
      SFX.cymbal(t, 0.1);
    },
    chip(t, { p = 0.3 } = {}) { // pitch rises with the stake (p = stake / max, 0..1)
      const f = 420 + Math.min(1, Math.max(0, p)) * 900;
      const o = osc('triangle', f, t, 0.03, { gain: 0.16, a: 0.003, rel: 0.12 }); o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.06);
      noise(t, 0.01, { gain: 0.06, a: 0.001, rel: 0.03, type: 'highpass', freq: 4000 });
    },
    heartbeat(t, { beats = 5, bpm = 92 } = {}) {
      for (let i = 0; i < beats; i++) { const tt = t + i * 60 / bpm; osc('sine', 62, tt, 0.04, { gain: 0.55, a: 0.004, rel: 0.16 }); osc('sine', 54, tt + 0.22, 0.04, { gain: 0.4, a: 0.004, rel: 0.2 }); }
    },
    coins(t, { n = 14 } = {}) {
      for (let i = 0; i < n; i++) { const tt = t + i * 0.07 + Math.random() * 0.03; const f = 2200 + Math.random() * 1800; osc('sine', f, tt, 0.01, { gain: 0.05, a: 0.002, rel: 0.18 }); osc('sine', f * 1.5, tt + 0.01, 0.01, { gain: 0.025, a: 0.002, rel: 0.12 }); }
    },
    thunk(t) { osc('sine', 95, t, 0.05, { gain: 0.6, a: 0.002, rel: 0.25 }); noise(t, 0.03, { gain: 0.25, a: 0.002, rel: 0.08, type: 'lowpass', freq: 900 }); },
    wipe(t) { const n = noise(t, 0.18, { gain: 0.16, a: 0.04, rel: 0.12, freq: 800, q: 1.5 }); n.f.frequency.exponentialRampToValueAtTime(4200, t + 0.25); osc('triangle', 880, t + 0.16, 0.03, { gain: 0.05, a: 0.004, rel: 0.15 }); },
    pop(t) { const o = osc('sine', 520, t, 0.02, { gain: 0.18, a: 0.003, rel: 0.12 }); o.frequency.exponentialRampToValueAtTime(1100, t + 0.08); },
    tick(t) { osc('square', 1600, t, 0.005, { gain: 0.04, a: 0.001, rel: 0.03, filter: { freq: 3000 } }); },
    lock(t) { osc('sine', 140, t, 0.04, { gain: 0.4, a: 0.002, rel: 0.2 }); noise(t, 0.02, { gain: 0.2, a: 0.002, rel: 0.05, freq: 2500, q: 1 }); osc('triangle', 660, t + 0.06, 0.05, { gain: 0.08, a: 0.005, rel: 0.2 }); osc('triangle', 990, t + 0.14, 0.08, { gain: 0.08, a: 0.005, rel: 0.3 }); },
    join(t) { [72, 76, 79, 84].forEach((m, i) => osc('triangle', mtof(m), t + i * 0.07, 0.06, { gain: 0.1, a: 0.005, rel: 0.2 })); },
    beep(t) { osc('square', 880, t, 0.08, { gain: 0.06, a: 0.005, rel: 0.05, filter: { freq: 2500 } }); },
    go(t) { osc('square', 1320, t, 0.3, { gain: 0.07, a: 0.005, rel: 0.1, filter: { freq: 3000 } }); },
    stamp(t) { osc('sine', 90, t, 0.05, { gain: 0.5, a: 0.002, rel: 0.25 }); noise(t, 0.04, { gain: 0.25, a: 0.002, rel: 0.1, type: 'lowpass', freq: 1200 }); },
    reveal(t) { [64, 67, 71, 74].forEach((m, i) => osc('triangle', mtof(m + 12), t + i * 0.05, 0.05, { gain: 0.06, a: 0.004, rel: 0.25 })); },
    scratch(t) { // vinyl scratch: a bandpassed noise swept down, back up and down again (cutscene start/end)
      const n = noise(t, 0.32, { gain: 0.22, a: 0.01, rel: 0.08, freq: 2400, q: 3 });
      n.f.frequency.setValueAtTime(2400, t); n.f.frequency.exponentialRampToValueAtTime(500, t + 0.12);
      n.f.frequency.exponentialRampToValueAtTime(1900, t + 0.2); n.f.frequency.exponentialRampToValueAtTime(350, t + 0.34);
    },
    clink(t) { // Pam's flask on a glass: two bright partials, a hair apart
      osc('sine', 2637, t, 0.01, { gain: 0.08, a: 0.001, rel: 0.6 }); osc('sine', 3951, t + 0.004, 0.01, { gain: 0.05, a: 0.001, rel: 0.45 });
      osc('sine', 2794, t + 0.11, 0.01, { gain: 0.05, a: 0.001, rel: 0.5 });
    },
    boo(t) { const o = osc('sawtooth', 160, t, 0.7, { gain: 0.06, a: 0.1, rel: 0.3, filter: { freq: 600 } }); o.frequency.linearRampToValueAtTime(110, t + 0.8); },
  };

  // ---- asset loading ----
  function loadManifest() {
    manifestP ||= (typeof fetch === 'function' ? fetch(`${assetBase}manifest.json`).then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null))
      .catch(() => null).then((m) => { manifest = m; return m; });
    return manifestP;
  }
  function loadFile(file) {
    if (buffers.has(file)) return Promise.resolve(buffers.get(file));
    if (loading.has(file)) return loading.get(file);
    const p = (async () => {
      try {
        if (!ensure()) return null;
        const r = await fetch(assetBase + file);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.arrayBuffer();
        const buf = await new Promise((res, rej) => { const q = ctx.decodeAudioData(data, res, rej); if (q?.then) q.then(res, rej); });
        buffers.set(file, buf);
        return buf;
      } catch (e) { console.warn('audio asset', file, e?.message || e); buffers.set(file, null); return null; } finally { loading.delete(file); }
    })();
    loading.set(file, p);
    return p;
  }
  const cueFile = (cue) => manifest?.cues?.[cue]?.file;
  async function preload() { // every cue and music stem (TV only; phones stay on the tiny synthesised UI sounds)
    const m = await loadManifest();
    if (!m) return false;
    // music first (it is needed first), then the stings
    const files = [...Object.values(m.music || {}).flatMap((x) => Object.values(x.stems || {}).map((st) => st.file)), ...Object.values(m.cues || {}).map((c) => c.file)];
    await Promise.all(files.map(loadFile));
    return true;
  }
  // (levels measured with OfflineAudioContext, so a honk and a splat land about as loud as each other)
  const LEVEL = { honk: 4.2, chomp: 1.7, yelp: 2.6, squeak: 2.2, rumble: 3, fizz: 1.4, firework: 1.6, buzz: 4, ping: 1.6, jingle: 2.6, engine: 1.4, drum: 5, whistle: 2.4, heave: 3, bikebell: 2, stopwatch: 6, skid: 3, deflate: 2, stretch: 7, motor: 1.5, wind: 2.6, creak: 9, gasp: 3.4, whump: 0.6, bigpop: 0.7, thud: 0.75, splat: 0.8, zap: 0.9, whoosh: 1.5 };
  // ---- the slapstick cupboard: one short, clear cue for everything that happens in a live gag (hijinks/boards.js) ----
  const slide = (type, f0, f1, t, dur, o = {}) => { const x = osc(type, f0, t, dur, o); x.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); return x; };
  const wobble = (o, t, dur, rate, depth) => { const l = ctx.createOscillator(), g = ctx.createGain(); l.frequency.value = rate; g.gain.value = depth; l.connect(g); g.connect(o.frequency); l.start(t); l.stop(t + dur + 0.4); return o; };
  const sweep = (n, f1, t, dur) => { n.f.frequency.exponentialRampToValueAtTime(f1, t + dur); return n; };
  Object.assign(SFX, {
    honk(t) { for (const [d, f] of [[0, 330], [0.2, 295]]) for (const m of [1, 1.51]) { const o = slide('sawtooth', f * m * 1.25, f * m, t + d, 0.13, { gain: 0.12, a: 0.012, rel: 0.05, filter: { type: 'bandpass', freq: 1150, q: 2.2 } }); wobble(o, t + d, 0.13, 42, 26); } },
    chomp(t) { noise(t, 0.03, { gain: 0.55, a: 0.002, rel: 0.05, freq: 1800, q: 0.8 }); slide('square', 210, 70, t, 0.07, { gain: 0.22, a: 0.002, rel: 0.05, filter: { freq: 900 } }); noise(t + 0.09, 0.02, { gain: 0.3, a: 0.002, rel: 0.05, freq: 900, q: 1 }); },
    yelp(t) { const o = osc('sawtooth', 420, t, 0.42, { gain: 0.15, a: 0.02, rel: 0.12, filter: { type: 'bandpass', freq: 1300, q: 1.4 } }); o.frequency.exponentialRampToValueAtTime(980, t + 0.11); o.frequency.exponentialRampToValueAtTime(520, t + 0.45); wobble(o, t, 0.45, 13, 40); },
    twang(t) { const o = osc('sawtooth', 190, t, 0.7, { gain: 0.2, a: 0.003, rel: 0.35, filter: { freq: 1900, q: 3 } }); const l = ctx.createOscillator(), g = ctx.createGain(); l.frequency.setValueAtTime(24, t); l.frequency.exponentialRampToValueAtTime(9, t + 0.9); g.gain.setValueAtTime(90, t); g.gain.exponentialRampToValueAtTime(2, t + 0.95); l.connect(g); g.connect(o.frequency); l.start(t); l.stop(t + 1.1); },
    slip(t) { slide('sine', 520, 1900, t, 0.42, { gain: 0.2, a: 0.02, rel: 0.08 }); sweep(noise(t, 0.12, { gain: 0.12, freq: 2400, q: 3 }), 5200, t, 0.12); },
    splat(t) { sweep(noise(t, 0.1, { gain: 0.6, a: 0.002, rel: 0.16, type: 'lowpass', freq: 2600, q: 1 }), 300, t, 0.2); slide('sine', 150, 48, t, 0.14, { gain: 0.5, a: 0.003, rel: 0.12 }); for (let i = 0; i < 4; i++) noise(t + 0.1 + i * 0.05, 0.015, { gain: 0.12, a: 0.002, rel: 0.03, freq: 900 + i * 500, q: 4 }); },
    squeak(t) { for (const d of [0, 0.16]) slide('triangle', 900, 1700, t + d, 0.09, { gain: 0.13, a: 0.01, rel: 0.04 }); },
    boing(t) { const o = osc('triangle', 150, t, 0.75, { gain: 0.34, a: 0.004, rel: 0.3 }); o.frequency.exponentialRampToValueAtTime(430, t + 0.55); wobble(o, t, 0.8, 17, 70); osc('square', 75, t, 0.05, { gain: 0.12, a: 0.003, rel: 0.05, filter: { freq: 500 } }); },
    rumble(t) { const n = noise(t, 1.2, { gain: 0.5, a: 0.25, rel: 1.0, type: 'lowpass', freq: 130, q: 0.8 }); const l = ctx.createOscillator(), g = ctx.createGain(); l.frequency.value = 6.5; g.gain.value = 0.2; l.connect(g); g.connect(n.g.gain); l.start(t); l.stop(t + 2.3); },
    rain(t) { noise(t, 4.2, { gain: 0.09, a: 0.4, rel: 0.8, type: 'highpass', freq: 3200, q: 0.5 }); for (let i = 0; i < 16; i++) slide('sine', 1400 + Math.random() * 900, 700, t + 0.2 + Math.random() * 3.8, 0.025, { gain: 0.03, a: 0.003, rel: 0.03 }); },
    zap(t) { noise(t, 0.05, { gain: 0.8, a: 0.001, rel: 0.12, type: 'highpass', freq: 1500, q: 0.5 }); for (let i = 0; i < 9; i++) osc('sawtooth', 90 + (i % 3) * 47, t + i * 0.062, 0.035, { gain: 0.2, a: 0.002, rel: 0.02, filter: { type: 'bandpass', freq: 2100, q: 1 } }); noise(t + 0.05, 1.0, { gain: 0.45, a: 0.02, rel: 1.1, type: 'lowpass', freq: 160, q: 0.7 }); },
    cork(t) { slide('sine', 380, 1150, t, 0.05, { gain: 0.35, a: 0.002, rel: 0.05 }); noise(t, 0.012, { gain: 0.25, a: 0.001, rel: 0.03, freq: 2500, q: 0.7 }); },
    bigpop(t) { noise(t, 0.04, { gain: 0.9, a: 0.001, rel: 0.16, type: 'lowpass', freq: 4200, q: 0.6 }); slide('sine', 260, 45, t, 0.12, { gain: 0.6, a: 0.002, rel: 0.12 }); for (let i = 0; i < 14; i++) SFX.cork(t + 0.1 + Math.random() * 0.6); },
    fizz(t) { const n = noise(t, 2.3, { gain: 0.13, a: 1.2, rel: 0.2, type: 'highpass', freq: 3600, q: 0.6 }); n.f.frequency.exponentialRampToValueAtTime(6500, t + 2.4); for (let i = 0; i < 22; i++) noise(t + 0.2 + Math.random() * 2.1, 0.008, { gain: 0.14, a: 0.001, rel: 0.02, freq: 4000 + Math.random() * 3000, q: 5 }); },
    rocket(t) { noise(t, 0.05, { gain: 0.8, a: 0.002, rel: 0.25, type: 'lowpass', freq: 700, q: 0.7 }); const n = noise(t, 3.0, { gain: 0.34, a: 0.08, rel: 0.9, type: 'lowpass', freq: 900, q: 0.8 }); n.f.frequency.exponentialRampToValueAtTime(2300, t + 0.7); n.f.frequency.exponentialRampToValueAtTime(700, t + 3.5); slide('sawtooth', 70, 160, t, 2.4, { gain: 0.09, a: 0.05, rel: 0.6, filter: { freq: 420 } }); },
    firework(t) { slide('sine', 700, 2100, t - 0 , 0.18, { gain: 0.08, a: 0.02, rel: 0.02 }); noise(t + 0.18, 0.05, { gain: 0.9, a: 0.002, rel: 0.5, type: 'lowpass', freq: 520, q: 0.7 }); for (let i = 0; i < 26; i++) noise(t + 0.35 + Math.random() * 1.0, 0.006, { gain: 0.17, a: 0.001, rel: 0.025, freq: 2600 + Math.random() * 3600, q: 4 }); },
    buzz(t) { for (const [f, d] of [[176, 0], [189, 7], [231, -9]]) { const o = osc('sawtooth', f, t, 1.5, { gain: 0.05, a: 0.3, rel: 0.4, detune: d, filter: { type: 'bandpass', freq: 900, q: 1.1 } }); wobble(o, t, 1.6, 5.5 + d * 0.1, 22); } },
    ping(t) { for (const [m, g] of [[1, 0.2], [2.76, 0.09], [5.4, 0.04]]) osc('sine', 1320 * m, t, 0.03, { gain: g, a: 0.002, rel: 0.5 }); },
    jingle(t) { [72, 76, 79, 84, 79, 76, 77, 81, 84, 81, 77, 74, 79, 83, 86, 84].forEach((n, i) => { for (const [m, g] of [[1, 0.09], [3, 0.03]]) osc('triangle', mtof(n) * m, t + i * 0.165, 0.04, { gain: g, a: 0.003, rel: 0.24, detune: i % 5 === 2 ? -28 : 6 }); }); },
    engine(t) { const o = osc('sawtooth', 48, t, 1.5, { gain: 0.16, a: 0.1, rel: 0.5, filter: { freq: 380, q: 2 } }); o.frequency.exponentialRampToValueAtTime(96, t + 1.3); wobble(o, t, 1.6, 21, 6); },
    thud(t) { slide('sine', 125, 42, t, 0.13, { gain: 0.6, a: 0.003, rel: 0.12 }); noise(t, 0.02, { gain: 0.35, a: 0.002, rel: 0.07, type: 'lowpass', freq: 500, q: 0.7 }); },
    tada(t) { for (const [d, len, notes] of [[0, 0.09, [60, 64, 67]], [0.16, 0.55, [60, 64, 67, 72]]]) for (const n of notes) { osc('sawtooth', mtof(n), t + d, len, { gain: 0.07, a: 0.015, rel: 0.25, filter: { freq: 2400 } }); osc('sawtooth', mtof(n), t + d, len, { gain: 0.04, a: 0.015, rel: 0.25, detune: 9, filter: { freq: 1800 } }); } noise(t + 0.16, 0.05, { gain: 0.14, a: 0.003, rel: 0.7, type: 'highpass', freq: 6000, q: 0.5 }); },
    drum(t) { for (let i = 0; i < 34; i++) noise(t + i * 0.055, 0.012, { gain: 0.05 + 0.17 * (i / 34), a: 0.002, rel: 0.04, freq: 420, q: 0.8 }); },
    whistle(t) { for (const [d, len] of [[0, 0.12], [0.2, 0.45]]) { const o = osc('square', 2250, t + d, len, { gain: 0.055, a: 0.01, rel: 0.05, filter: { type: 'bandpass', freq: 2400, q: 3 } }); wobble(o, t + d, len, 38, 130); } },
    heave(t) { for (const [f, d] of [[98, 0], [123, 8], [147, -7]]) { const o = osc('sawtooth', f, t, 0.36, { gain: 0.13, a: 0.05, rel: 0.16, detune: d, filter: { type: 'bandpass', freq: 520, q: 1.5 } }); o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 0.45); } noise(t, 0.2, { gain: 0.1, a: 0.05, rel: 0.2, freq: 700, q: 1.2 }); },
    bikebell(t) { for (let i = 0; i < 9; i++) for (const m of [1, 2.7]) osc('sine', 2093 * m * (i % 2 ? 1.004 : 1), t + (i < 5 ? i * 0.052 : 0.18 + i * 0.052), 0.01, { gain: m === 1 ? 0.1 : 0.04, a: 0.002, rel: 0.22 }); },
    crash(t) { noise(t, 0.08, { gain: 0.75, a: 0.002, rel: 0.3, freq: 1500, q: 0.4 }); for (let i = 0; i < 9; i++) osc('square', 280 + Math.random() * 1500, t + Math.random() * 0.55, 0.02, { gain: 0.07, a: 0.002, rel: 0.14, filter: { type: 'bandpass', freq: 2100, q: 1 } }); osc('sine', 1250, t + 0.55, 0.03, { gain: 0.1, a: 0.002, rel: 0.7 }); wobble(osc('sine', 1870, t + 0.6, 0.4, { gain: 0.05, a: 0.01, rel: 0.5 }), t + 0.6, 0.9, 11, 60); },
    splash(t) { sweep(noise(t, 0.16, { gain: 0.6, a: 0.008, rel: 0.55, freq: 700, q: 0.5 }), 2600, t, 0.4); for (let i = 0; i < 10; i++) slide('sine', 500 + Math.random() * 500, 1300 + Math.random() * 500, t + 0.15 + Math.random() * 0.6, 0.03, { gain: 0.07, a: 0.004, rel: 0.03 }); },
    shark(t) { [0, 0.62, 1.12, 1.5, 1.8, 2.04, 2.24, 2.4].forEach((d, i) => osc('sawtooth', i % 2 ? 87.3 : 82.4, t + d, 0.14, { gain: 0.24, a: 0.02, rel: 0.1, filter: { freq: 420, q: 1 } })); },
    stopwatch(t) { for (let i = 0; i < 6; i++) { noise(t + i * 0.25, 0.006, { gain: 0.35, a: 0.001, rel: 0.02, freq: i % 2 ? 2200 : 3000, q: 6 }); } },
    skid(t) { const o = osc('sawtooth', 1150, t, 0.6, { gain: 0.07, a: 0.02, rel: 0.2, filter: { type: 'bandpass', freq: 1600, q: 4 } }); o.frequency.linearRampToValueAtTime(820, t + 0.8); wobble(o, t, 0.8, 31, 70); noise(t, 0.5, { gain: 0.14, a: 0.02, rel: 0.25, freq: 2300, q: 1.5 }); },
    deflate(t) { const o = osc('sawtooth', 620, t, 1.0, { gain: 0.1, a: 0.02, rel: 0.2, filter: { type: 'bandpass', freq: 950, q: 2 } }); o.frequency.exponentialRampToValueAtTime(95, t + 1.15); wobble(o, t, 1.2, 26, 70); noise(t, 0.9, { gain: 0.09, a: 0.02, rel: 0.4, type: 'highpass', freq: 2400, q: 0.6 }); },
    stretch(t) { const o = osc('sawtooth', 130, t, 0.9, { gain: 0.09, a: 0.08, rel: 0.1, filter: { type: 'bandpass', freq: 700, q: 5 } }); o.frequency.exponentialRampToValueAtTime(310, t + 1.0); wobble(o, t, 1.0, 23, 26); },
    motor(t) { const o = osc('square', 170, t, 0.55, { gain: 0.07, a: 0.04, rel: 0.12, filter: { freq: 1200, q: 1.5 } }); o.frequency.exponentialRampToValueAtTime(260, t + 0.6); osc('sawtooth', 86, t, 0.55, { gain: 0.08, a: 0.04, rel: 0.12, filter: { freq: 500 } }); },
    wind(t) { const n = noise(t, 1.6, { gain: 0.3, a: 0.7, rel: 1.0, freq: 420, q: 1.6 }); n.f.frequency.exponentialRampToValueAtTime(1050, t + 1.2); n.f.frequency.exponentialRampToValueAtTime(380, t + 2.5); },
    whump(t) { slide('sine', 95, 40, t, 0.2, { gain: 0.65, a: 0.012, rel: 0.2 }); sweep(noise(t, 0.12, { gain: 0.45, a: 0.02, rel: 0.25, type: 'lowpass', freq: 380, q: 0.8 }), 1100, t, 0.15); },
    fall(t) { wobble(slide('sine', 1500, 260, t, 0.6, { gain: 0.16, a: 0.02, rel: 0.06 }), t, 0.6, 9, 24); },
    creak(t) { for (let i = 0; i < 13; i++) osc('sawtooth', 170 + i * 7, t + i * i * 0.0045 + i * 0.022, 0.012, { gain: 0.13, a: 0.002, rel: 0.02, filter: { type: 'bandpass', freq: 1100, q: 5 } }); },
    wobble(t) { wobble(osc('triangle', 230, t, 0.7, { gain: 0.2, a: 0.03, rel: 0.2 }), t, 0.8, 8, 90); },
    gasp(t) { for (const [f, g] of [[900, 0.13], [1700, 0.1], [2700, 0.05]]) sweep(noise(t, 0.3, { gain: g, a: 0.13, rel: 0.55, freq: f, q: 1.3 }), f * 1.35, t, 0.3); for (let i = 0; i < 6; i++) { const f = 260 + i * 55, o = osc('sawtooth', f, t + Math.random() * 0.09, 0.42, { gain: 0.022, a: 0.1, rel: 0.4, filter: { type: 'bandpass', freq: 850, q: 1.2 }, pan: i / 3 - 0.8 }); o.frequency.exponentialRampToValueAtTime(f * (i % 2 ? 1.3 : 0.82), t + 0.6); } },
  });
  function playBuffer(buf, t, { gain = 0.85, offset = 0, rate = 1, pan = 0, dest = sfxBus } = {}) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g);
    let out = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    out.connect(dest);
    src.start(t, Math.max(0, offset));
    return src;
  }
  // asset cue: name -> { file, gain, offset, rate }
  function assetFor(name, opts = {}) {
    if (name === 'crowd') {
      const dur = opts.dur ?? 3.5, peak = opts.peak ?? 0.32;
      const cue = dur > 3.6 ? 'crowd_roar' : 'crowd_swell';
      return { cue, gain: Math.max(0.35, Math.min(1.4, peak / 0.3)) * 0.75, rate: 0.94 + Math.random() * 0.12 };
    }
    if (name === 'drumroll') { const dur = opts.dur ?? 2.2; return { cue: 'drumroll', gain: 0.8, offset: Math.max(0, 2.4 - dur) }; }
    if (name === 'heartbeat') return { cue: 'heartbeat', gain: 1 };
    if (name === 'coins') return { cue: 'coins', gain: Math.min(1, 0.55 + (opts.n ?? 14) / 40) };
    const cue = ASSET_CUES[name];
    return cue ? { cue, gain: name === 'cardflip' ? 0.7 : 0.85 } : null;
  }
  function play(name, opts) {
    if (!ready() || muted) return;
    const a = assetFor(name, opts || {});
    const file = a && cueFile(a.cue);
    const buf = file && buffers.get(file);
    if (buf) { try { playBuffer(buf, ctx.currentTime + 0.01, { ...a, gain: a.gain * (opts?.gain ?? 1) }); return; } catch (e) { console.warn('sfx asset', name, e); } }
    if (file && !buffers.has(file)) loadFile(file); // next time
    const fn = SFX[name] || SFX[SYNTH_STANDIN[name]];
    if (!fn) return;
    const k = (LEVEL[name] ?? 1) * (opts?.gain ?? 1), bus = sfxBus;
    if (k !== 1) { sfxBus = ctx.createGain(); sfxBus.gain.value = k; sfxBus.connect(bus); } // (the cue's own fader)
    try { fn(ctx.currentTime + 0.02, opts); } catch (e) { console.warn('sfx', name, e); } finally { sfxBus = bus; }
  }

  // ---- music bed --------------------------------------------------------------------------------
  const PROGS = {
    lobby: { bpm: 92, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]], arp: [0, 2, 1, 3, 2, 1, 3, 2], swing: 0.08, shaker: true, block: false },
    betting: { bpm: 108, chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]], arp: [0, 1, 2, 1, 0, 2, 1, 2], swing: 0.05, shaker: true, block: true },
    final: { bpm: 138, chords: [[57, 60, 64], [57, 60, 64], [53, 57, 60], [55, 59, 62]], arp: [0, 2, 1, 2, 0, 2, 1, 2], swing: 0, shaker: true, block: true },
    results: { bpm: 100, chords: [[60, 64, 67], [65, 69, 72], [55, 59, 62], [60, 64, 67]], arp: [0, 1, 2, 3, 2, 1, 0, 1], swing: 0.06, shaker: false, block: false },
  };
  function scheduleMusic() {
    if (!music) return;
    const P = PROGS[music.kind];
    const eighth = 60 / P.bpm / 2;
    while (music.nextT < ctx.currentTime + 0.35) {
      const step = music.step;
      const bar = Math.floor(step / 8) % P.chords.length;
      const chord = P.chords[bar];
      const t = music.nextT + (step % 2 ? P.swing * eighth : 0);
      const inBar = step % 8;
      if (inBar === 0) {
        for (const m of chord.slice(0, 3)) {
          for (const det of [-6, 6]) osc('triangle', mtof(m), t, eighth * 7.5, { gain: 0.022, a: 0.35, rel: 0.6, dest: musicBus, detune: det, filter: { freq: 1300 } });
        }
        osc('sine', mtof(chord[0] - 24), t, eighth * 2.5, { gain: 0.14, a: 0.01, rel: 0.25, dest: musicBus });
      }
      if (inBar === 4) osc('sine', mtof(chord[0] - 24 + 7), t, eighth * 2, { gain: 0.1, a: 0.01, rel: 0.25, dest: musicBus });
      const n = chord[P.arp[inBar] % chord.length] + 12;
      if (step % 16 < 15) osc('sine', mtof(n), t, 0.02, { gain: 0.045, a: 0.004, rel: eighth * 1.6, dest: musicBus });
      osc('triangle', mtof(n + 12), t, 0.01, { gain: 0.01, a: 0.002, rel: 0.15, dest: musicBus });
      if (P.shaker && step % 2 === 1) noise(t, 0.01, { gain: 0.018, a: 0.003, rel: 0.05, type: 'highpass', freq: 7000, dest: musicBus });
      if (P.block && (inBar === 2 || inBar === 6)) osc('sine', 1250, t, 0.004, { gain: 0.04, a: 0.001, rel: 0.05, dest: musicBus });
      music.step++;
      music.nextT += eighth;
    }
  }
  // Rendered beds: kind -> manifest music entry + which stems start audible. 'final' is the race bed with its
  // final-km layer; 'betting' adds its hurry layer via setMusicLayer('bet_b', true).
  const BEDS = { lobby: { music: 'lobby', on: ['lobby'] }, betting: { music: 'betting', on: ['bet_a'] }, race: { music: 'race', on: ['race_a'] }, final: { music: 'race', on: ['race_a', 'race_b'] } };
  let pendingKind = null;
  let startTok = 0;
  function newBus(target = MUSIC_VOL) {
    const fresh = ctx.createGain(); fresh.gain.value = 0.0001; fresh.connect(comp);
    fresh.gain.exponentialRampToValueAtTime(ducked ? MUSIC_DUCKED : target, ctx.currentTime + 1.2);
    musicBus = fresh;
    return fresh;
  }
  function startMusic(kind = 'lobby') {
    if (!ensure()) return;
    if (music?.kind === kind) return;
    // the race bed is already playing: the final km just brings in its extra layer, in time
    if (kind === 'final' && music?.assets && music.kind === 'race') { setMusicLayer('race_b', true, 0.6); music.kind = 'final'; return; }
    stopMusic(0.6);
    pendingKind = kind;
    if (!musicOn) { music = null; return; }
    const tok = ++startTok;
    const bed = BEDS[kind];
    const begin = () => {
      if (tok !== startTok || !musicOn) return;
      const m = bed && manifest?.music?.[bed.music];
      const stems = m && Object.entries(m.stems || {}).map(([name, st]) => ({ name, buf: buffers.get(st.file), onsetS: st.onsetS || 0 }));
      if (stems?.length && stems.every((x) => x.buf)) startBed(kind, m, stems, bed.on);
      else startSynth(kind);
    };
    const m = bed && manifest?.music?.[bed.music];
    if (bed && (!manifest || (m && Object.values(m.stems).some((st) => !buffers.has(st.file))))) {
      // wait (briefly) for the rendered bed; fall back to the synthesised one if it isn't there in time
      let done = false;
      const go = () => { if (!done) { done = true; begin(); } };
      setTimeout(go, 2500);
      loadManifest().then((mm) => { const e = mm?.music?.[bed.music]; return e ? Promise.all(Object.values(e.stems).map((st) => loadFile(st.file))) : null; }).then(go, go);
    } else begin();
  }
  function startSynth(kind) {
    if (!PROGS[kind]) { music = null; return; }
    const bus = newBus();
    music = { kind, nextT: ctx.currentTime + 0.1, step: 0, bus };
    music.timer = setInterval(() => { if (ready()) scheduleMusic(); }, 90);
  }
  function startBed(kind, m, stems, on) {
    const bus = newBus();
    const st = {};
    for (const x of stems) {
      const g = ctx.createGain(); g.gain.value = on.includes(x.name) ? 1 : 0.0001; g.connect(bus);
      // decoder alignment: the composer recorded where the first transient is; most decoders trim the encoder delay
      let lead = 0;
      if (x.onsetS > 0) { const d = x.buf.getChannelData(0); const thr = 0.0316 * 0.7; for (let i = 0; i < Math.min(d.length, x.buf.sampleRate); i++) if (Math.abs(d[i]) > thr) { const sh = i / x.buf.sampleRate - x.onsetS; lead = sh > 0.002 && sh < 0.1 ? sh : 0; break; } }
      st[x.name] = { gain: g, buf: x.buf, lead };
    }
    music = { kind, assets: true, bus, stems: st, loopS: m.loopS, nextT: ctx.currentTime + 0.12, sources: [] };
    const sched = () => {
      if (!music?.assets || !ready()) return;
      if (music.nextT < ctx.currentTime) music.nextT = ctx.currentTime + 0.05; // the context was suspended: restart cleanly
      while (music.nextT < ctx.currentTime + 1.5) {
        for (const x of Object.values(music.stems)) {
          const src = ctx.createBufferSource(); src.buffer = x.buf; src.connect(x.gain);
          src.start(music.nextT, x.lead);
          music.sources.push({ src, end: music.nextT + x.buf.duration });
        }
        music.nextT += music.loopS;
      }
      music.sources = music.sources.filter((s) => s.end > ctx.currentTime);
    };
    sched();
    music.timer = setInterval(sched, 250);
  }
  function setMusicLayer(name, on, fade = 1.2) {
    const x = music?.stems?.[name];
    if (!x || !ctx) return false;
    x.gain.gain.cancelScheduledValues(ctx.currentTime);
    x.gain.gain.setTargetAtTime(on ? 1 : 0.0001, ctx.currentTime, fade / 3);
    return true;
  }
  function stopMusic(fade = 0.8) {
    if (!music) { startTok++; return; }
    startTok++;
    clearInterval(music.timer);
    const bus = music.bus;
    const srcs = music.sources || [];
    if (ctx && bus) {
      bus.gain.cancelScheduledValues(ctx.currentTime); bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), ctx.currentTime); bus.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + fade);
      setTimeout(() => { for (const s of srcs) { try { s.src.stop(); } catch { /* */ } } bus.disconnect(); }, fade * 1000 + 500);
    }
    music = null;
  }
  function duck(on) { // lower music under commentary
    ducked = !!on;
    if (!music || !ctx) return;
    music.bus.gain.cancelScheduledValues(ctx.currentTime);
    music.bus.gain.setTargetAtTime(on ? MUSIC_DUCKED : MUSIC_VOL, ctx.currentTime, on ? 0.12 : 0.4);
  }
  // premium commentary: play rendered PCM on the voice bus. Returns { stop(), durationMs } or null.
  function playVoice(pcm, sampleRate = 24000, { onended } = {}) {
    if (!ready() || !pcm?.length) return null;
    const buf = ctx.createBuffer(1, pcm.length, sampleRate);
    buf.copyToChannel(pcm instanceof Float32Array ? pcm : Float32Array.from(pcm), 0);
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(voiceBus);
    let ended = false;
    src.onended = () => { if (!ended) { ended = true; onended?.(); } };
    src.start(ctx.currentTime + 0.03);
    return { durationMs: Math.round(buf.duration * 1000), stop() { if (!ended) { ended = true; try { src.stop(); } catch { /* */ } } } };
  }

  return {
    unlock, play, ready, preload, playVoice, setMusicLayer,
    get context() { return ctx; },
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05); },
    setVoiceVolume(v) { voiceGain = Math.max(0, Math.min(1.5, v)); if (voiceBus) voiceBus.gain.setTargetAtTime(voiceGain, ctx.currentTime, 0.05); },
    setMuted(m) { muted = !!m; if (master) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.05); },
    get muted() { return muted; },
    setMusicEnabled(on) { musicOn = !!on; if (!musicOn) { const k = music?.kind || pendingKind; stopMusic(); pendingKind = k; } else if (pendingKind && !music) startMusic(pendingKind); },
    startMusic, stopMusic, duck,
    get musicKind() { return music?.kind || null; },
    get musicMode() { return music ? (music.assets ? 'assets' : 'synth') : null; },
    get assetsLoaded() { return [...buffers.values()].filter(Boolean).length; },
  };
}
