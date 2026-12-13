// Sprint analysis: the app suggests every position and point (owner decision). Google's free MediaPipe pose model runs
// here in the browser (served from our own /vendor/mediapipe, Apache 2.0) on every frame, sprint-detect.js turns the
// body points into marks, and the page saves them as suggestions people can override. The clip never leaves the
// device for this: it's read where it plays (the phone's own file right after upload, or the private play link).
import { findEvents, framePoints, framesFromTracks } from './sprint-detect.js';
import { toGray, pyramid, trackPoints } from './lk-track.js';
import { fromLandmarks } from './lift-analyze.js';
import { MARKER_KEYS, refill, toFrame, seedFrom } from './marker-track.js';

const BASE = '/vendor/mediapipe/';
let model = null, clock = 0;
export const canSuggest = () => typeof WebAssembly === 'object' && typeof document !== 'undefined';

function loadModel() {
  model ??= (async () => {
    const { PoseLandmarker } = await import(`${BASE}vision_bundle.mjs`);
    const fileset = { wasmLoaderPath: `${BASE}wasm/vision_wasm_internal.js`, wasmBinaryPath: `${BASE}wasm/vision_wasm_internal.wasm` };
    const options = (delegate) => ({ baseOptions: { modelAssetPath: `${BASE}pose_landmarker_full.task`, delegate }, runningMode: 'VIDEO', numPoses: 1,
      minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
    try { return await PoseLandmarker.createFromOptions(fileset, options('GPU')); }
    catch { return PoseLandmarker.createFromOptions(fileset, options('CPU')); }
  })().catch((e) => { model = null; throw e; });
  return model;
}
const once = (el, ev) => new Promise((res, rej) => {
  const ok = () => { el.removeEventListener('error', bad); res(); };
  const bad = () => { el.removeEventListener(ev, ok); rej(new Error('The video couldn\'t be read here. If it plays, the private bucket\'s CORS rule needs GET for this site.')); };
  el.addEventListener(ev, ok, { once: true }); el.addEventListener('error', bad, { once: true });
});

// src: a play link or an object URL for the file just picked. fileFps: the frame rate the file plays at.
// onProgress(text, fraction). Answers { marks, steps, direction, note, video_w, video_h }.
export async function suggest({ src, kind, steps = 2, fileFps = 30, crossOrigin = false, onProgress = () => {} }) {
  onProgress('Loading the body tracker…', 0);
  const lm = await loadModel();
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  if (crossOrigin) v.crossOrigin = 'anonymous';
  v.src = src;
  await once(v, 'loadeddata');
  const w = v.videoWidth, h = v.videoHeight, fps = fileFps || 30, total = Math.floor((v.duration || 0) * fps);
  if (!total) throw new Error('The video has no frames to read.');
  // Every frame up to 120 a second (every other frame of a 240 file), at most 1,500 frames.
  const every = Math.max(1, Math.round(fps / 120), Math.ceil(total / 1500));
  const frames = [];
  for (let i = 0; i < total; i += every) {
    v.currentTime = (i + 0.5) / fps;
    await once(v, 'seeked');
    clock += 1;   // the model wants each frame's time to be later than the last
    const res = lm.detectForVideo(v, clock);
    frames.push({ t: v.currentTime, pts: framePoints(res?.landmarks?.[0], w, h) });
    if (frames.length % 10 === 0) onProgress(`Finding the positions… ${Math.round((i / total) * 100)}%`, i / total);
  }
  v.removeAttribute('src'); v.load();
  onProgress('Working out the steps…', 1);
  return { ...findEvents(frames, { kind, steps }), video_w: w, video_h: h, frames };   // frames: the raw points, for checking (not saved)
}

// Tracked taps (owner's ask: "manually select the points and have them track the points through the full video and
// decipher the 5 positions on their own"): the coach taps the hip, the near knee and ankle, the far knee and ankle
// (and the shoulder) on one frame; each point is followed frame by frame both ways from there with lk-track.js on a
// scaled-down grey copy of the picture (at most 640 wide, so a phone keeps up), a lost point stays lost for that frame,
// and the tracks become the frames findEvents reads. seeds: { t, points: { hip, knee_near, ankle_near, knee_far,
// ankle_far, shoulder? } } in the video's own pixels. Returns the same shape as suggest, plus tracks for the overlay.
export const TRACK_KEYS = ['hip', 'knee_near', 'ankle_near', 'knee_far', 'ankle_far'];
export async function trackSuggest({ src, kind, steps = 2, fileFps = 30, crossOrigin = false, seeds, onProgress = () => {} }) {
  onProgress('Reading the clip…', 0);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  if (crossOrigin) v.crossOrigin = 'anonymous';
  v.src = src;
  await once(v, 'loadeddata');
  const w = v.videoWidth, h = v.videoHeight, fps = fileFps || 30, total = Math.floor((v.duration || 0) * fps);
  if (!total) throw new Error('The video has no frames to read.');
  const scale = Math.min(1, 640 / w), cw = Math.round(w * scale), ch = Math.round(h * scale);
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const every = Math.max(1, Math.round(fps / 120), Math.ceil(total / 1500));
  const grab = async (i) => { v.currentTime = (i + 0.5) / fps; await once(v, 'seeked'); ctx.drawImage(v, 0, 0, cw, ch); return pyramid(toGray(ctx.getImageData(0, 0, cw, ch).data, cw, ch), cw, ch); };
  const seedFrame = Math.min(total - 1, Math.max(0, Math.round(seeds.t * fps - 0.5)));
  const start = seedFrame - (seedFrame % every);
  const down = Object.fromEntries(Object.entries(seeds.points).map(([k, p]) => [k, p ? [p[0] * scale, p[1] * scale] : null]));
  const up = (pts) => Object.fromEntries(Object.entries(pts).map(([k, p]) => [k, p ? [p[0] / scale, p[1] / scale] : null]));
  const byFrame = new Map();
  byFrame.set(start, { t: (start + 0.5) / fps, pts: up(down) });
  let done = 0;
  const walk = async (step) => {
    let prev = await grab(start), pts = down;
    for (let i = start + step; i >= 0 && i < total; i += step) {
      const next = await grab(i);
      pts = trackPoints(prev, next, pts);
      byFrame.set(i, { t: (i + 0.5) / fps, pts: up(pts) });
      prev = next;
      if (++done % 10 === 0) onProgress(`Tracking the points… ${Math.round((done / (total / every)) * 100)}%`, done / (total / every));
      if (Object.values(pts).every((p) => !p)) break;   // every point lost: nothing more to follow this way
    }
  };
  await walk(every);
  await walk(-every);
  v.removeAttribute('src'); v.load();
  onProgress('Working out the steps…', 1);
  const tracks = [...byFrame.keys()].sort((a, b) => a - b).map((i) => byFrame.get(i));
  const frames = framesFromTracks(tracks);
  const found = findEvents(frames, { kind, steps });
  const lost = tracks.filter((f) => !f.pts.hip).length;
  return { ...found, note: `${found.note ? `${found.note} ` : ''}Tracked from your taps${lost ? ` (the points were lost in ${lost} of ${tracks.length} frames)` : ''}.`.trim(), video_w: w, video_h: h, frames, tracks };
}

// Lift analysis (lift-ui.js): every frame's 33 body points, for lift-analyze.js. Up to maxFps frames a second (30 is
// enough for a lift; a slow-motion file is read at that rate of its own time) and at most maxFrames. The clip is read
// where it plays (the file just picked), here on the device. Answers [{ t, lm }] with the model's normalized points,
// and the video's size.
export async function readPoses({ src, fileFps = 30, maxFps = 30, maxFrames = 1200, crossOrigin = false, onProgress = () => {} }) {
  onProgress('Loading the body tracker…', 0);
  const lm = await loadModel();
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  if (crossOrigin) v.crossOrigin = 'anonymous';
  v.src = src;
  await once(v, 'loadeddata');
  const w = v.videoWidth, h = v.videoHeight, duration = v.duration || 0;
  if (!duration) throw new Error('The video has no frames to read.');
  const rate = Math.min(maxFps, fileFps || 30, maxFrames / duration);
  const total = Math.floor(duration * rate);
  const frames = [];
  for (let i = 0; i < total; i++) {
    v.currentTime = (i + 0.5) / rate;
    await once(v, 'seeked');
    clock += 1;
    const res = lm.detectForVideo(v, clock);
    frames.push({ t: v.currentTime, lm: res?.landmarks?.[0] ?? null });
    if (i % 10 === 0) onProgress(`Reading the body in every frame… ${Math.round((i / total) * 100)}%`, i / total);
  }
  v.removeAttribute('src'); v.load();
  return { frames, w, h, duration };
}

// ---------- Mobile Coach (December 13): the person's own joint markers, followed through the clip ----------
// The model's reading of the frame a <video> is showing now (for placing the 13 markers on one clear frame).
export async function poseNow(video) {
  const lm = await loadModel();
  clock += 1;
  const res = lm.detectForVideo(video, clock);
  return fromLandmarks(res?.landmarks?.[0], video.videoWidth, video.videoHeight);
}
// The device check: does this browser run the body tracker at all (WebAssembly with SIMD, which the model we serve
// needs), and how long one frame takes (timed on a tiny blank picture, so it costs a second at most).
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
export function canRunTracker() {
  const wasm = typeof WebAssembly === 'object';
  let simd = false;
  try { simd = wasm && WebAssembly.validate(SIMD); } catch { simd = false; }
  return { wasm, simd, ua: typeof navigator === 'object' ? navigator.userAgent : '' };
}
export async function timeOneFrame() {
  const lm = await loadModel();
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  c.getContext('2d').fillRect(0, 0, 256, 256);
  clock += 1; lm.detectForVideo(c, clock);   // the first frame warms up
  const t0 = performance.now();
  for (let i = 0; i < 3; i++) { clock += 1; lm.detectForVideo(c, clock); }
  return (performance.now() - t0) / 3;
}
// seeds: { nose, shoulderL, ... } in the video's own pixels, on the frame at seedT seconds. Reads the clip once from
// start to end at up to `rate` frames a second (at most maxFrames): the model's points for every frame, and the markers
// followed forward from the seed frame; then backward over the frames before it (up to 8 seconds of them are kept as
// small grey pictures). A marker the flow loses is picked up again from the model's point in that frame. Answers
// { frames: [{ t, p }] for lift-analyze.js, rows (each frame's markers and where each came from), w, h }.
export async function trackMarkers({ src, seedT, seeds, rate = 30, maxFrames = 900, onProgress = () => {} }) {
  onProgress('Loading the body tracker…', 0);
  const lm = await loadModel();
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.src = src;
  await once(v, 'loadeddata');
  const w = v.videoWidth, h = v.videoHeight, duration = v.duration || 0;
  if (!duration) throw new Error('The video has no frames to read.');
  const fps = Math.min(rate, maxFrames / duration);
  const total = Math.max(1, Math.floor(duration * fps));
  const scale = Math.min(1, 480 / w), cw = Math.round(w * scale), ch = Math.round(h * scale);
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const down = (pts) => Object.fromEntries(Object.entries(pts).map(([k, p]) => [k, p ? [p[0] * scale, p[1] * scale] : null]));
  const up = (pts) => Object.fromEntries(Object.entries(pts).map(([k, p]) => [k, p ? [p[0] / scale, p[1] / scale] : null]));
  const seedIdx = Math.min(total - 1, Math.max(0, Math.round(seedT * fps - 0.5)));
  const keepBack = Math.round(fps * 8);
  const model = new Array(total).fill(null), times = new Array(total).fill(0), rows = new Array(total).fill(null);
  const buffer = new Map();
  let prev = null;
  for (let i = 0; i < total; i++) {
    v.currentTime = (i + 0.5) / fps;
    await once(v, 'seeked');
    times[i] = v.currentTime;
    clock += 1;
    model[i] = fromLandmarks(lm.detectForVideo(v, clock)?.landmarks?.[0], w, h);
    if (i < seedIdx - keepBack) { if (i % 10 === 0) onProgress(`Reading the video… ${Math.round((i / total) * 100)}%`, i / total); continue; }
    g.drawImage(v, 0, 0, cw, ch);
    const pyr = pyramid(toGray(g.getImageData(0, 0, cw, ch).data, cw, ch), cw, ch);
    if (i < seedIdx) buffer.set(i, pyr);
    else if (i === seedIdx) { rows[i] = { points: { ...seeds }, source: Object.fromEntries(MARKER_KEYS.map((k) => [k, seeds[k] ? 'flow' : 'none'])) }; buffer.set(i, pyr); prev = pyr; }
    else {
      const flowed = up(trackPoints(prev, pyr, down(rows[i - 1].points)));
      const { points, refilled } = refill(flowed, model[i]);
      rows[i] = { points, source: Object.fromEntries(MARKER_KEYS.map((k) => [k, refilled.includes(k) ? 'model' : points[k] ? 'flow' : 'none'])) };
      prev = pyr;
    }
    if (i % 10 === 0) onProgress(`Tracking your markers… ${Math.round((i / total) * 100)}%`, i / total);
  }
  for (let i = seedIdx - 1; i >= 0; i--) {
    const a = buffer.get(i + 1), b = buffer.get(i);
    if (!a || !b || !rows[i + 1]) { rows[i] = { points: seedFrom(model[i]), source: Object.fromEntries(MARKER_KEYS.map((k) => [k, model[i]?.[k] ? 'model' : 'none'])) }; continue; }
    const flowed = up(trackPoints(a, b, down(rows[i + 1].points)));
    const { points, refilled } = refill(flowed, model[i]);
    rows[i] = { points, source: Object.fromEntries(MARKER_KEYS.map((k) => [k, refilled.includes(k) ? 'model' : points[k] ? 'flow' : 'none'])) };
  }
  buffer.clear();
  v.removeAttribute('src'); v.load();
  onProgress('Measuring…', 1);
  return { frames: rows.map((r, i) => ({ t: times[i], p: toFrame(r?.points, model[i]) })), rows, w, h, fps };
}
