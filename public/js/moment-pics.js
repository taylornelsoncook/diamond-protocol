// Mobile Coach's key-moment pictures (owner's ask, December 13: "can the software screenshot key moments of each
// exercise and have those key moments pop up on the screen after they load the video and it gets analysed? For example
// in a back squat, screenshot the bottom of the squat and measure how low they got, hip shift and any other markers").
// A picture is drawn here in the browser: the video's frame at that moment (right after the analysis, while the video
// is still on the device) or, for an analysis saved earlier, a dark card (the video is never kept: the owner's rule for
// clips of minors), with the joints, the bones, each angle beside its joint, the depth line through the knee, the
// centre line for a front view and a caption of what was measured. Nothing here leaves the device.
import { BONES } from './marker-track.js';
import { RATINGS, momentText } from './lift-analyze.js';

export const TONE = { good: '#3FA34D', ok: '#D9A43A', bad: '#C0392B', variant: '#7B5BD6', note: '#8A9590', none: '#8A9590' };
export const toneOf = (rating) => TONE[RATINGS[rating]?.tone ?? 'none'];
// Where each angle is written: the joint it is measured at.
const AT = { knee: 'knee', hip: 'hip', elbow: 'elbow', torso: 'shoulder', shin: 'ankle', thigh: 'hip', arm: 'shoulder', forearm: 'wrist' };
const mid = (a, b) => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a ?? b ?? null);

// The near side of a side-on picture: the one whose hip, knee and ankle are all there, else the side the analysis says.
function nearSide(p, side) {
  if (side === 'L' || side === 'R') return side;
  const has = (s) => ['hip', 'knee', 'ankle'].every((k) => p[`${k}${s}`]);
  return has('L') || !has('R') ? 'L' : 'R';
}

// Draw one moment. km: { rep, label, values: [{ key, value, text, rating }], points: { key: [x, y] } in the picture's own
// pixels, needs_other_view }, view 'side' | 'front', side 'L' | 'R' | null. source: a <video> at the moment's frame, or
// null for a dark card. Answers the canvas (at most maxW wide).
export function momentCanvas({ source = null, w, h, km, view = 'side', side = null, maxW = 900 }) {
  const k = Math.min(1, maxW / w);
  const W = Math.round(w * k), H = Math.round(h * k);
  const cap = Math.round(Math.max(64, Math.min(140, H * 0.2)));
  const c = document.createElement('canvas');
  c.width = W; c.height = H + cap;
  const g = c.getContext('2d');
  g.fillStyle = '#111513'; g.fillRect(0, 0, c.width, c.height);
  if (source) { try { g.drawImage(source, 0, 0, W, H); } catch { /* a frame that can't be drawn leaves the dark card */ } }
  else { g.strokeStyle = 'rgba(228,231,229,.08)'; for (let x = 0; x < W; x += 40) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } }
  const p = Object.fromEntries(Object.entries(km.points ?? {}).filter(([, q]) => q).map(([key, q]) => [key, [q[0] * k, q[1] * k]]));
  const u = Math.max(1, W / 480);   // line widths and type grow with the picture
  const line = (a, b, col, wd = 3, dash = null) => { if (!a || !b) return; g.strokeStyle = col; g.lineWidth = wd * u; g.setLineDash(dash ? dash.map((x) => x * u) : []); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]); };
  const label = (x, y, text, col = '#fff', bg = 'rgba(0,0,0,.72)') => {
    g.font = `600 ${13 * u}px "IBM Plex Sans", sans-serif`;
    const tw = g.measureText(text).width, pad = 4 * u, hh = 18 * u;
    const bx = Math.min(Math.max(2, x), W - tw - pad * 2 - 2), by = Math.min(Math.max(2, y - hh / 2), H - hh - 2);
    g.fillStyle = bg; g.fillRect(bx, by, tw + pad * 2, hh);
    g.fillStyle = col; g.fillText(text, bx + pad, by + hh - 5 * u);
  };
  const values = Object.fromEntries((km.values ?? []).map((x) => [x.key, x]));
  const near = nearSide(p, side);
  g.lineCap = 'round';
  // the depth line: a level line through the knee, the hip's height against it
  const knee = view === 'side' ? p[`knee${near}`] : mid(p.kneeL, p.kneeR), hip = view === 'side' ? p[`hip${near}`] : mid(p.hipL, p.hipR);
  if (values.hip_below_knee && knee) {
    const below = values.hip_below_knee.value >= 0;
    line([0, knee[1]], [W, knee[1]], below ? 'rgba(125,186,112,.9)' : 'rgba(240,180,88,.9)', 1.5, [6, 5]);
    if (hip) line([hip[0], hip[1]], [hip[0], knee[1]], below ? '#7DBA70' : '#F0B458', 2.5);
  }
  // the centre line from the front: between the ankles, and the hips' centre against it
  if (view === 'front' && p.ankleL && p.ankleR) {
    const cx = (p.ankleL[0] + p.ankleR[0]) / 2;
    line([cx, 0], [cx, H], 'rgba(255,255,255,.75)', 1.5, [5, 6]);
    if (hip) { line([cx, hip[1]], [hip[0], hip[1]], '#F0B458', 3); g.fillStyle = '#F0B458'; g.beginPath(); g.arc(hip[0], hip[1], 5 * u, 0, Math.PI * 2); g.fill(); }
  }
  // the bones: both sides from the front, the near side bright and the far side faint from the side
  for (const [a, b] of BONES) {
    const far = view === 'side' && (a.endsWith(near === 'L' ? 'R' : 'L') || b.endsWith(near === 'L' ? 'R' : 'L')) && !(a.startsWith('shoulder') && b.startsWith('shoulder')) && !(a.startsWith('hip') && b.startsWith('hip'));
    line(p[a], p[b], far ? 'rgba(232,240,74,.35)' : '#E8F04A', far ? 2 : 3.5);
  }
  if (p.nose) { g.strokeStyle = '#E8F04A'; g.lineWidth = 2.5 * u; g.beginPath(); g.arc(p.nose[0], p.nose[1], 9 * u, 0, Math.PI * 2); g.stroke(); line(p.nose, mid(p.shoulderL, p.shoulderR), '#E8F04A', 2); }
  // the equipment (bat, club, racket, stick or ball), when it was tapped and followed: an orange ring, apart from the body
  if (p.implement) { g.strokeStyle = '#F26B3A'; g.lineWidth = 3 * u; g.beginPath(); g.arc(p.implement[0], p.implement[1], 9 * u, 0, Math.PI * 2); g.stroke(); }
  for (const [key, q] of Object.entries(p)) { if (/^(heel|toe|implement)/.test(key)) continue; g.fillStyle = '#fff'; g.beginPath(); g.arc(q[0], q[1], 4 * u, 0, Math.PI * 2); g.fill(); }
  // each angle beside its joint
  for (const x of km.values ?? []) {
    const j = AT[x.key];
    if (!j || x.value == null) continue;
    const q = view === 'side' ? p[`${j}${near}`] : mid(p[`${j}L`], p[`${j}R`]);
    if (!q) continue;
    label(q[0] + 10 * u, q[1] - 12 * u, `${x.key === 'torso' ? 'torso ' : x.key === 'shin' ? 'shin ' : x.key === 'thigh' ? 'thigh ' : ''}${Math.round(x.value)}°`, toneOf(x.rating) === TONE.none ? '#fff' : toneOf(x.rating));
  }
  // the caption
  g.fillStyle = '#0B0E0C'; g.fillRect(0, H, W, cap);
  g.fillStyle = '#7DBA70'; g.font = `700 ${15 * u}px "Chakra Petch", sans-serif`;
  g.fillText(`${km.rep ? `Rep ${km.rep} · ` : ''}${km.label}`.toUpperCase(), 10 * u, H + 20 * u);
  const lines = (km.values ?? []).filter((x) => x.text).slice(0, Math.max(1, Math.floor((cap - 26 * u) / (17 * u))));
  g.font = `${13 * u}px "IBM Plex Sans", sans-serif`;
  lines.forEach((x, i) => {
    const y = H + 40 * u + i * 17 * u;
    g.fillStyle = toneOf(x.rating); g.beginPath(); g.arc(14 * u, y - 4 * u, 4 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#E4E7E5'; g.fillText(x.text, 24 * u, y);
  });
  return c;
}

// A saved analysis's moments (points kept as fractions of the picture) as cards to draw again.
export function savedMoments(measured, liftMoments = []) {
  const aspect = measured?.aspect || 9 / 16;
  const w = 720, h = Math.round(720 / aspect);
  return (measured?.key_moments ?? []).map((m) => {
    const about = liftMoments.find((x) => x.key === m.key);
    return { w, h, km: { rep: m.rep, label: m.label, about: about?.about ?? null,
      values: Object.entries(m.values ?? {}).map(([key, value]) => ({ key, value, text: momentText(key, value), rating: 'info' })),
      points: Object.fromEntries(Object.entries(m.points ?? {}).map(([key, q]) => [key, [q[0] * w, q[1] * h]])) } };
  });
}
