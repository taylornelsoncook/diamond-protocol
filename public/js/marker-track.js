// Mobile Coach's joint markers (owner's ask, December 13: "they select the key markers at each joint, ankles, knees,
// hips, shoulders, elbows, wrists, head, and it tracks those through the whole movement, the same process we did with
// the sprint evaluator"). Pure functions, no browser: sprint-auto.js trackMarkers runs them on every frame and the test
// suite runs them on made-up frames (test/marker-track.test.js).
//
// The flow: on one clear frame the app places the 13 markers from Google's pose model (or the person taps them), the
// person drags any that are off, and from that frame each marker is followed frame by frame both ways with the same
// optical flow the sprint evaluator's Track my taps uses (lk-track.js). Where the flow loses a marker (a blur, an arm
// crossing the body) the pose model's reading of that joint in that frame stands in and the flow picks up again from
// there, so a marker is never guessed and never stays lost for the rest of the clip. Every frame then has the joints in
// the shape lift-analyze.js reads (fromLandmarks: { shoulderL: [x, y, visibility], ... }).

// The 13 markers, in the order the person taps them, with their names in plain words (the athlete's own left and right).
export const MARKERS = [
  ['nose', 'Head'],
  ['shoulderL', 'Left shoulder'], ['shoulderR', 'Right shoulder'],
  ['elbowL', 'Left elbow'], ['elbowR', 'Right elbow'],
  ['wristL', 'Left wrist'], ['wristR', 'Right wrist'],
  ['hipL', 'Left hip'], ['hipR', 'Right hip'],
  ['kneeL', 'Left knee'], ['kneeR', 'Right knee'],
  ['ankleL', 'Left ankle'], ['ankleR', 'Right ankle']
];
export const MARKER_KEYS = MARKERS.map(([k]) => k);
// Extra points a person taps that aren't joints: the equipment in a sport skill. Followed by the same flow, kept apart
// from the body (the model never fills them in), lost for good in a frame where the flow can't follow them.
export const EXTRA_KEYS = ['implement'];
export const MARKER_LABEL = Object.fromEntries(MARKERS);
// The bones drawn between markers.
export const BONES = [['shoulderL', 'shoulderR'], ['hipL', 'hipR'], ['shoulderL', 'elbowL'], ['elbowL', 'wristL'], ['shoulderR', 'elbowR'], ['elbowR', 'wristR'],
  ['shoulderL', 'hipL'], ['shoulderR', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleL', 'heelL'], ['heelL', 'toeL'], ['ankleR', 'heelR'], ['heelR', 'toeR']];

// The markers from one frame of the pose model (fromLandmarks' shape), in the video's pixels: { key: [x, y] }.
export function seedFrom(points) {
  if (!points) return {};
  return Object.fromEntries(MARKER_KEYS.filter((k) => points[k]).map((k) => [k, [points[k][0], points[k][1]]]));
}
// Which markers are still to place.
export const missing = (markers) => MARKER_KEYS.filter((k) => !markers?.[k]);

// After the flow lost markers in a frame: the model's reading of each lost joint (when it is confident) to carry on
// from. tracked: { key: [x, y] | null }; model: fromLandmarks' shape or null. Answers { points, refilled: [keys] }.
export function refill(tracked, model, { minVisibility = 0.5 } = {}) {
  const points = { ...tracked };
  const refilled = [];
  for (const k of MARKER_KEYS) {
    if (points[k]) continue;
    const m = model?.[k];
    if (m && (m[2] ?? 1) >= minVisibility) { points[k] = [m[0], m[1]]; refilled.push(k); }
    else points[k] = null;
  }
  return { points, refilled };
}

// One frame as lift-analyze.js reads it: the tracked markers (visibility from the model's reading of that joint, else
// 0.9: a tracked point is a good one), the feet's heel and toe from the model (the flow has no markers there) or, with
// none, set from the ankle and the knee.
export function toFrame(points, model) {
  const ok = MARKER_KEYS.some((k) => points?.[k]);
  if (!ok) return model ?? null;
  const out = {};
  for (const k of MARKER_KEYS) out[k] = points[k] ? [points[k][0], points[k][1], model?.[k]?.[2] ?? 0.9] : (model?.[k] ?? null);
  // The equipment (a sport skill's bat, club, racket, stick or ball): only where the flow followed it, never from the
  // body tracker and never guessed (December 14: "dictate the equipment each athlete is using from the body as well").
  for (const k of EXTRA_KEYS) if (points[k]) out[k] = [points[k][0], points[k][1], 0.9];
  for (const s of ['L', 'R']) {
    const a = out[`ankle${s}`], k = out[`knee${s}`];
    const shin = a && k ? Math.hypot(a[0] - k[0], a[1] - k[1]) : null;
    // the model's heel and toe, moved with the ankle so they stay on the tracked foot
    const mh = model?.[`heel${s}`], mt = model?.[`toe${s}`], ma = model?.[`ankle${s}`];
    if (a && ma && mh && mt) {
      const dx = a[0] - ma[0], dy = a[1] - ma[1];
      out[`heel${s}`] = [mh[0] + dx, mh[1] + dy, mh[2] ?? 0.9];
      out[`toe${s}`] = [mt[0] + dx, mt[1] + dy, mt[2] ?? 0.9];
    } else if (a && shin) {
      out[`heel${s}`] = [a[0], a[1] + shin * 0.12, 0.5];
      out[`toe${s}`] = [a[0], a[1] + shin * 0.14, 0.5];
    } else { out[`heel${s}`] = null; out[`toe${s}`] = null; }
  }
  return out;
}

// How the tracking went, for the note under the result: frames where each marker came from the flow, from the model,
// or from neither.
export function trackingNote(rows) {
  let flow = 0, model = 0, none = 0;
  for (const r of rows) for (const k of MARKER_KEYS) { const s = r.source?.[k]; if (s === 'flow') flow++; else if (s === 'model') model++; else none++; }
  const total = flow + model + none || 1;
  const pc = (x) => Math.round((x / total) * 100);
  return { flow: pc(flow), model: pc(model), none: pc(none),
    text: `Your markers were followed through ${rows.length} frames: ${pc(flow)}% of the points by tracking your markers${model ? `, ${pc(model)}% picked up again from the body tracker where a marker was lost` : ''}${none ? `, ${pc(none)}% not seen (out of frame or hidden)` : ''}.` };
}

// The line at the top of Mobile Coach for everyone (owner's line, December 13: "let's say iPhone 13 and under").
export const NOTICE = 'Video analysis is built for iPhone 14 or newer (or a recent Android phone or computer). On iPhone 13 and older it may be slow or may not run; those phones can still pick an exercise, read the cues and send a sprint clip to the coach.';

// The device check (owner's ask: "a notification at the top of Mobile Coach that whatever iPhone version before a
// certain level won't work"). The body tracker we serve is MediaPipe's WebAssembly build with SIMD, which Safari runs
// from iOS 16.4 on (iPhone 8 and newer can install it; iPhone 7 and older stop at iOS 15). Older phones can still send a
// sprint clip for the coach. Speed is the other limit: the probe times one frame of the model, and over half a second a
// frame means a 10-second clip takes minutes. ua: navigator.userAgent; simd: whether the browser validates a SIMD module.
export function deviceVerdict({ ua = '', simd = true, wasm = true, frameMs = null } = {}) {
  const ios = /\b(iPhone|iPad|iPod)\b/.test(ua) ? (ua.match(/OS (\d+)[_.](\d+)/) ?? null) : null;
  const iosVersion = ios ? Number(ios[1]) + Number(ios[2]) / 100 : null;
  if (!wasm || !simd || (iosVersion != null && iosVersion < 16.04)) {
    return { level: 'unsupported', ios: iosVersion,
      text: iosVersion != null && iosVersion < 16.04
        ? `This iPhone is on iOS ${ios[1]}.${ios[2]}. The video analysis needs iOS 16.4 or newer (iPhone 8 or newer, updated in Settings → General → Software Update). You can still pick an exercise, read the cues and send a sprint clip to your coach.`
        : 'This browser can\'t run the body tracker (it needs WebAssembly with SIMD: Safari on iOS 16.4 or newer, or a recent Chrome, Edge or Firefox). You can still pick an exercise, read the cues and send a sprint clip to your coach.' };
  }
  if (frameMs != null && frameMs > 500) return { level: 'slow', ios: iosVersion, text: `This device reads about ${Math.max(1, Math.round(1000 / frameMs))} frames a second, so a 10-second video takes a few minutes. Trim the video to the set first, keep the screen on, or use a newer phone or a computer.` };
  return { level: 'ok', ios: iosVersion, text: NOTICE };
}
