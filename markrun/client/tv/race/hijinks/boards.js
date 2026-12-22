// Storyboards for the live hijinks: every gag is shot like a scene, not covered by whatever camera happens to be nearby.
// Pure data (no three.js), shared by the director (which cuts to these shots) and the gags (which hit these marks).
//
// Times are broadcast seconds from the gag's start (u = 0); the telegraph runs from -T, the real pass lands on B, it all
// ends at D. Each board: { hit, slow: [u0, u1, rate], shots: [...], sfx: [[u, name, gain?]], crowd: [u0, u1] }
// Shot: { a, b, on: 'who' | 'other' | 'pair', from, to } a camera carried along with the runner(s):
//     az  degrees round him from dead ahead (0 = in front, 90 = side on, 180 = behind), on the scene's one side
//     d   metres away, h metres up, frac = his height as a share of the frame; la / lu aim ahead of / above him
//   or { a, b, set: u, al, ac, h, fov, mix } a camera standing at the spot where he will be at time u (al metres past it,
//     ac metres to the side), looking at that spot and panning towards him by `mix`.
const mid = (T, B, D) => ({ T, B, D });
// the hazard in the foreground, him running at it
const threat = (T, set, o = {}) => ({ a: -T, b: o.b ?? 0.7, set, al: o.al ?? 7.5, ac: o.ac ?? 1.7, h: o.h ?? 0.75, fov: o.fov ?? 24, fov1: o.fov1 ?? (o.fov ?? 24) * 0.8, mix: o.mix ?? 0.35, lu: o.lu ?? 0.9 });
const rig = (a, b, from, to = {}, on = 'who') => ({ a, b, on, from, to: { ...from, ...to } });

export const BOARDS = {
  goose_chase: ({ T, B, D }) => ({ hit: 2.4, slow: [2.25, 2.85, 0.4], crowd: [2.3, B + 2],
    shots: [threat(T, 2.2, { h: 0.75, ac: 2.6, al: 8.5, fov: 34, fov1: 26, lu: 1.3, b: 0.9 }), rig(0.9, 3.0, { az: 52, d: 8.5, h: 1.0, frac: 0.42, la: -0.4 }, { az: 64, d: 7, frac: 0.48 }), rig(3.0, B + 0.75, { az: 82, d: 8.5, h: 1.15, frac: 0.38, la: -0.5 }, { az: 70, h: 1.5 }), rig(B + 0.75, D, { az: 128, d: 7.5, h: 1.2, frac: 0.44, la: -0.6 }, { az: 150, d: 9, frac: 0.36 })],
    sfx: [[-T + 0.5, 'honk'], [-0.6, 'honk'], [1.5, 'honk'], [2.4, 'chomp'], [2.7, 'yelp'], [B + 0.95, 'twang'], [B + 1.6, 'honk', 0.7]] }),
  banana: ({ T, B, D }) => ({ hit: 2.6, slow: [2.6, 3.2, 0.32], crowd: [3.2, B + 2],
    shots: [threat(T, 2.6, { h: 0.5, al: 3.9, ac: 1.5, fov: 34, fov1: 26, mix: 0.3, lu: 0.6, b: 1.2 }), rig(1.2, 3.35, { az: 78, d: 8.5, h: 0.8, frac: 0.4, la: 0.2 }, { az: 72, d: 7.5, lu: 1.3 }), rig(3.35, B + 0.9, { az: 34, d: 7.5, h: 0.7, frac: 0.46, la: 0 }, { az: 48, d: 8.5, h: 1.4, frac: 0.38 }), rig(B + 0.9, D, { az: 24, d: 8, h: 1.2, frac: 0.44 }, { d: 7 })],
    sfx: [[2.6, 'slip'], [3.35, 'splat'], [3.45, 'squeak'], [B + 0.8, 'boing']] }),
  raincloud: ({ T, B, D }) => ({ hit: 2.9, slow: [3.0, 3.5, 0.5], flash: [2.9, 0.16], crowd: [2.9, B + 1.5],
    shots: [rig(-T, 0.7, { az: 24, d: 12, h: 0.7, frac: 0.26, lu: 2.5 }, { d: 10, frac: 0.3, lu: 2.3 }), rig(0.7, 2.75, { az: 60, d: 9.5, h: 1.0, frac: 0.36, lu: 1.9 }, { d: 9 }), rig(2.75, B - 0.3, { az: 18, d: 9.5, h: 0.9, frac: 0.36, lu: 1.8 }, { d: 7.5, frac: 0.46, lu: 1.5 }), rig(B - 0.3, D, { az: 40, d: 8.5, h: 1.3, frac: 0.42, lu: 1.4 }, { az: 30 })],
    sfx: [[-T + 0.3, 'rumble'], [0.5, 'rain'], [2.9, 'zap'], [B + 2.0, 'cork']] }),
  rocket_shoes: ({ T, B, D }) => ({ hit: 2.6, slow: [B - 0.35, B + 0.2, 0.45], shake: [2.6, B + 1.2, 0.09], crowd: [2.6, B + 3],
    shots: [rig(-T, 0.5, { az: 152, d: 6, h: 1.5, frac: 0.52, lu: 1.4 }, { d: 4.8, frac: 0.6 }), rig(0.5, 2.5, { az: 36, d: 8, h: 1.1, frac: 0.44 }, { az: 46, d: 7 }), rig(2.5, B - 0.6, { az: 98, d: 9.5, h: 1.3, frac: 0.34, la: 0.4 }, { az: 80 }), rig(B - 0.6, B + 1.3, { az: 30, d: 11, h: 1.0, frac: 0.34, lu: 1.6 }, { az: 40, d: 9 }), rig(B + 1.3, D, { az: 160, d: 13, h: 1.0, frac: 0.2, lu: 3.2 }, { lu: 4.4 })],
    sfx: [[-T + 0.2, 'fizz'], [2.6, 'rocket'], [B, 'whoosh'], [B + 2.5, 'firework']] }),
  wasps: ({ T, B, D }) => ({ hit: 2.4, slow: [2.5, 3.05, 0.35], crowd: [2.4, B + 1],
    shots: [threat(T, 1.9, { h: 1.3, al: 8, ac: 2.0, fov: 28, lu: 1.9, b: 0.8 }), rig(0.8, 2.35, { az: 140, d: 8, h: 1.7, frac: 0.42, lu: 1.6 }, { az: 122, d: 6.5 }), rig(2.35, 3.4, { az: 76, d: 9.5, h: 0.7, frac: 0.33, lu: 2.2 }), rig(3.4, B + 1.2, { az: 28, d: 10, h: 1.0, frac: 0.36 }, { az: 40, d: 9 }), rig(B + 1.2, D, { az: 60, d: 10, h: 1.6, frac: 0.34 }, { az: 72 })],
    sfx: [[-T + 0.2, 'buzz'], [1.0, 'buzz'], [2.4, 'ping'], [2.55, 'yelp'], [3.5, 'whoosh']] }),
  ice_cream: ({ T, B, D }) => ({ hit: B - 0.7, slow: [B - 0.9, B - 0.4, 0.45], crowd: [B - 0.7, B + 2],
    shots: [threat(T, 2.0, { h: 1.5, al: 13, ac: -0.4, fov: 34, lu: 2.3, mix: 0.45, b: 0.6 }), rig(0.6, B - 1.5, { az: 38, d: 12, h: 1.3, frac: 0.32, lu: 1.9, la: 1.0 }, { d: 11 }), rig(B - 1.5, B + 0.7, { az: 66, d: 11, h: 1.2, frac: 0.32, lu: 1.9, la: 0.4 }, { d: 9.5, frac: 0.36 }, 'pair'), rig(B + 0.7, D, { az: 26, d: 9.5, h: 1.3, frac: 0.4 }, { d: 8.5 }, 'pair')],
    sfx: [[-T + 0.1, 'jingle'], [B - 1.4, 'engine'], [B - 0.7, 'splat']] }),
  leapfrog: ({ T, B, D }) => ({ hit: B - 0.45, slow: [B - 0.4, B + 0.25, 0.3], crowd: [B - 0.4, B + 2.5],
    shots: [rig(-T, 1.0, { az: 26, d: 11, h: 0.9, frac: 0.36 }, { d: 9, frac: 0.42 }, 'pair'), rig(1.0, B - 1.0, { az: 146, d: 7, h: 1.4, frac: 0.46, la: 0.5 }, { az: 128 }, 'pair'), rig(B - 1.0, B + 0.95, { az: 80, d: 7.5, h: 0.8, frac: 0.38, lu: 1.9 }, { az: 68, d: 7, lu: 2.1 }, 'pair'), rig(B + 0.95, D, { az: 22, d: 9, h: 1.0, frac: 0.42 }, { d: 7.5, frac: 0.48 }, 'pair')],
    sfx: [[B - 0.5, 'boing'], [B + 0.5, 'thud'], [B + 1.1, 'tada']] }),
  cartwheel: ({ T, B, D }) => ({ hit: B - 1.4, slow: [B - 0.2, B + 0.25, 0.4], crowd: [B - 1, D],
    shots: [rig(-T, 0.9, { az: 20, d: 8, h: 1.1, frac: 0.46 }, { d: 6.8, frac: 0.54 }), rig(0.9, B - 1.6, { az: 40, d: 9, h: 1.0, frac: 0.38 }, {}, 'pair'), rig(B - 1.6, B + 1.2, { az: 86, d: 10, h: 0.9, frac: 0.32, lu: 1.4 }, { az: 72 }, 'pair'), { a: B + 1.2, b: D, set: B + 2.9, al: 7.5, ac: -1.4, h: 1.15, fov: 42, fov1: 38, mix: 0.4, lu: 1.35 }],
    sfx: [[0.2, 'drum'], [B - 1.4, 'whoosh'], [B - 0.4, 'whoosh'], [B + 1.2, 'tada']] }),
  hill_rope: ({ T, B, D }) => ({ hit: 0.6, crowd: [0.5, D],
    shots: [threat(T, 2.6, { h: 1.0, al: 9, ac: 1.4, fov: 30, mix: 0.5, b: 0.8 }), rig(0.8, 3.4, { az: 84, d: 11, h: 0.8, frac: 0.28, la: 2.2 }, { az: 74 }), rig(3.4, B + 1.3, { az: 24, d: 13, h: 1.4, frac: 0.28, la: 2.0 }, { az: 36, d: 12 }), rig(B + 1.3, D, { az: 58, d: 9, h: 1.0, frac: 0.4 }, { d: 8 })],
    sfx: [[-T + 0.3, 'whistle'], [0.6, 'heave'], [2.1, 'heave'], [3.6, 'heave'], [5.1, 'heave'], [B + 1.5, 'twang']] }),
  pedal_legs: ({ T, B, D }) => ({ hit: 0.6, slow: [B + 1.9, B + 2.4, 0.4], crowd: [B - 0.5, B + 3],
    shots: [rig(-T, 1.0, { az: 60, d: 11, h: 1.0, frac: 0.3, lu: 1.8 }, { d: 9.5, frac: 0.34 }), rig(1.0, B - 1.1, { az: 20, d: 11, h: 0.7, frac: 0.32, lu: 2.0 }, { d: 9.5 }), rig(B - 1.1, B + 1.5, { az: 72, d: 11, h: 1.1, frac: 0.28, lu: 2.0 }, { az: 58, d: 10 }, 'pair'), rig(B + 1.5, D, { az: 84, d: 10, h: 0.9, frac: 0.32, lu: 1.9, la: 0.6 }, { az: 70, lu: 1.5 })],
    sfx: [[-T + 0.3, 'bikebell'], [0.6, 'boing'], [B - 0.6, 'bikebell'], [B + 1.8, 'crash'], [B + 2.7, 'thud']] }),
  front_crawl: ({ T, B, D }) => ({ hit: 0.9, slow: [1.0, 1.5, 0.45], crowd: [0.9, B + 2],
    shots: [threat(T, 1.5, { h: 0.7, al: 8, ac: 1.9, fov: 28, b: 0.7 }), rig(0.7, 2.6, { az: 76, d: 9, h: 0.7, frac: 0.34, lu: 1.1 }, { az: 66 }), rig(2.6, B - 0.7, { az: 160, d: 8.5, h: 1.9, frac: 0.34, la: -0.8, lu: 0.7 }, { az: 146, h: 1.4 }), rig(B - 0.7, B + 1.3, { az: 40, d: 9.5, h: 1.0, frac: 0.36, lu: 1.0 }, { az: 52 }, 'pair'), rig(B + 1.3, D, { az: 82, d: 10, h: 0.8, frac: 0.32, lu: 1.6 }, { az: 70, lu: 1.2 })],
    sfx: [[0.9, 'splash'], [2.6, 'shark'], [B - 0.2, 'splash', 0.6], [B + 1.5, 'splash'], [B + 2.0, 'chomp']] }),
  lap_counter: ({ T, B, D }) => ({ hit: 2.6, slow: [B - 0.2, B + 0.2, 0.5], crowd: [2.6, B + 1], shake: [2.6, 3.4, 0.05],
    shots: [rig(-T, 0.6, { az: 36, d: 9.5, h: 1.2, frac: 0.36, la: -0.4 }, { d: 8 }), rig(0.6, 2.5, { az: 14, d: 8, h: 0.8, frac: 0.42 }, { d: 6.6, frac: 0.52 }), rig(2.5, B - 0.7, { az: 82, d: 9.5, h: 0.8, frac: 0.34, la: -0.4 }, { az: 72 }), rig(B - 0.7, B + 1.4, { az: 28, d: 10.5, h: 1.0, frac: 0.36 }, { az: 38, d: 9.5 }, 'pair'), rig(B + 1.4, D, { az: 140, d: 9, h: 1.3, frac: 0.36, la: -2.2 }, { la: -3.2, d: 10 })],
    sfx: [[-T + 0.2, 'stopwatch'], [-0.8, 'beep'], [0.4, 'beep'], [1.6, 'beep'], [2.6, 'go'], [2.7, 'skid'], [B, 'whoosh'], [B + 2.2, 'deflate']] }),
  flex_hill: ({ T, B, D }) => ({ hit: 1.4, slow: [B - 0.35, B + 0.25, 0.4], crowd: [1.4, D],
    shots: [rig(-T, 1.1, { az: 20, d: 9, h: 0.7, frac: 0.42 }, { d: 7.4, frac: 0.5 }), rig(1.1, B - 1.3, { az: 48, d: 7.5, h: 0.9, frac: 0.46, lu: 1.4 }, { d: 7 }), rig(B - 1.3, B + 1.3, { az: 62, d: 11, h: 0.8, frac: 0.28, lu: 2.1 }, { az: 50, d: 10 }, 'pair'), rig(B + 1.3, D, { az: 22, d: 9, h: 1.0, frac: 0.4 }, { d: 7.6 }, 'pair')],
    sfx: [[0.3, 'stretch'], [1.4, 'cork'], [B - 0.6, 'heave'], [B - 0.1, 'yelp'], [B + 0.9, 'thud']] }),
  incline_button: ({ T, B, D }) => ({ hit: 3.7, slow: [3.75, 4.35, 0.36], crowd: [3.7, B + 2],
    shots: [threat(T, 0.9, { h: 1.0, al: 8.5, ac: 2.2, fov: 28, b: 0.3 }), rig(0.3, 2.2, { az: 58, d: 9, h: 1.1, frac: 0.38, lu: 1.5 }, { d: 8, frac: 0.42 }), rig(2.2, 3.65, { az: 84, d: 9.5, h: 0.9, frac: 0.34, lu: 1.6 }, { az: 90 }), rig(3.65, B + 0.7, { az: 74, d: 10.5, h: 0.9, frac: 0.3, lu: 1.6, la: -0.9 }, { az: 64 }), rig(B + 0.7, D, { az: 26, d: 8.5, h: 1.0, frac: 0.42 }, { d: 7.5 })],
    sfx: [[0.6, 'beep'], [2.2, 'beep'], [2.5, 'motor'], [3.1, 'motor'], [3.7, 'slip'], [B - 0.25, 'splat']] }),
  foil_cape: ({ T, B, D }) => ({ hit: 2.3, slow: [B - 0.3, B + 0.3, 0.45], crowd: [2.3, B + 2],
    shots: [rig(-T, 0.7, { az: 142, d: 8, h: 1.2, frac: 0.42, la: -0.4 }, { az: 128, d: 7.4 }), rig(0.7, 2.2, { az: 40, d: 8.5, h: 1.0, frac: 0.4 }, { az: 50 }), rig(2.2, B - 0.6, { az: 74, d: 11.5, h: 0.7, frac: 0.25, lu: 2.8 }, { az: 64, lu: 3.3 }), rig(B - 0.6, B + 1.4, { az: 30, d: 11, h: 0.7, frac: 0.26, lu: 2.6 }, { az: 42 }, 'pair'), rig(B + 1.4, D, { az: 66, d: 10, h: 0.9, frac: 0.32, lu: 1.7 }, { d: 8.5, lu: 1.3 })],
    sfx: [[-T + 0.3, 'wind'], [2.3, 'whump'], [2.6, 'yelp'], [B + 1.7, 'fall'], [B + 2.35, 'splat']] }),
  marathon_legs: ({ T, B, D }) => ({ hit: 2.4, crowd: [2.4, B + 2],
    shots: [rig(-T, 0.9, { az: 46, d: 8.5, h: 0.7, frac: 0.42, lu: 0.9 }, { d: 7, lu: 0.7 }), rig(0.9, 2.9, { az: 14, d: 8.5, h: 0.9, frac: 0.42 }, { d: 7.6 }), rig(2.9, B + 0.4, { az: 78, d: 9, h: 0.7, frac: 0.36, lu: 0.9 }, { az: 66 }), rig(B + 0.4, D, { az: 30, d: 7.5, h: 0.55, frac: 0.44, lu: 0.7, la: 0.4 }, { az: 40 })],
    sfx: [[-1.4, 'creak'], [0.4, 'wobble'], [1.6, 'wobble'], [2.6, 'deflate'], [B + 1.0, 'squeak']] }),
  bubble_wrap: ({ T, B, D }) => ({ hit: B - 0.6, slow: [B + 1.55, B + 2.0, 0.35], crowd: [B - 0.6, B + 2.5],
    shots: [rig(-T, 1.0, { az: 26, d: 11, h: 1.0, frac: 0.34, lu: 1.4 }, { d: 9.5, frac: 0.38 }), rig(1.0, B - 1.2, { az: 78, d: 10.5, h: 0.9, frac: 0.32, lu: 1.5 }, { az: 68 }), rig(B - 1.2, B + 1.2, { az: 40, d: 12, h: 1.2, frac: 0.28, lu: 1.6 }, { az: 52, d: 11 }, 'pair'), rig(B + 1.2, D, { az: 20, d: 9.5, h: 1.0, frac: 0.36, lu: 1.4 }, { d: 7.8, frac: 0.44 })],
    sfx: [[-T + 0.4, 'squeak'], [0.8, 'squeak'], [2.4, 'squeak'], [B - 0.6, 'boing'], [B + 1.6, 'bigpop']] }),
  lasso_reel: ({ T, B, D }) => ({ hit: B - 3.7, slow: [B - 0.35, B + 0.35, 0.3], crowd: [B - 3.7, D], shake: [B - 0.9, B + 0.4, 0.05],
    shots: [rig(-T, 0.9, { az: 22, d: 9, h: 0.8, frac: 0.42, lu: 1.6 }, { d: 7.8 }), rig(0.9, B - 3.5, { az: 140, d: 8.5, h: 1.5, frac: 0.38, la: 1.6, lu: 1.6 }, { az: 126 }), rig(B - 3.5, B - 2.1, { az: 24, d: 7.5, h: 1.1, frac: 0.46 }, { d: 6.6 }, 'other'), rig(B - 2.1, B - 0.75, { az: 80, d: 12, h: 0.9, frac: 0.28 }, { az: 72, d: 10.5 }, 'pair'), rig(B - 0.75, B + 1.3, { az: 38, d: 11, h: 0.8, frac: 0.32, lu: 1.7 }, { az: 30, d: 9.5 }, 'pair'), rig(B + 1.3, D, { az: 20, d: 10, h: 1.1, frac: 0.4 }, { d: 8.5, frac: 0.46 }, 'pair')],
    sfx: [[-T + 0.2, 'whoosh'], [0.3, 'whoosh', 0.6], [B - 4.4, 'whoosh'], [B - 3.7, 'twang'], [B - 2.6, 'skid'], [B - 0.8, 'twang'], [B - 0.3, 'whoosh'], [B + 0.8, 'thud'], [B + 1.3, 'tada']] }),
};
export function timing(h) { const at = h.atBroadcastS, tel = h.telegraphAtBroadcastS ?? at - 1.5; return mid(at - tel, (h.beatBroadcastS ?? h.params?.passB ?? (at + h.untilBroadcastS) / 2) - at, h.untilBroadcastS - at); }
const cache = new WeakMap();
export function boardOf(h) { if (!cache.has(h)) { const f = BOARDS[h.kind]; cache.set(h, f ? f(timing(h)) : null); } return cache.get(h); }
