// The lift library and lift analysis (owner's ask, December 9: "build out an exercise library of the main Olympic lifts
// and gym movements ... research proper joint mechanics and make it as close to being a real personal trainer as
// possible"). Each lift says how to film it, its phases, what to look for, its faults and cues, and the checks the
// video analysis grades: a measure (a joint angle, where the bar sits, a time or a speed), at a moment of the rep or over
// a phase, a target band, a wider borderline band, the fault and cue in words, and the source behind the number with its
// basis (published = a study measured it; coaching = the coaching standard or our estimate, said plainly). The owner
// changes any band (PATCH /v1/lifts/references); the research brief is docs/lift-analysis.md.
//
// The video is read on the phone or computer (public/js/lift-ui.js runs Google's MediaPipe pose model in the browser,
// as the Sprint tab already does) and only the numbers come here: no video, no picture, no body points. A saved
// analysis is graded on read (public/js/lift-analyze.js report), so a changed band re-grades every saved rep.
import { newId, v, notFound, conflict, badRequest, HttpError } from '../util.js';
import * as store from './formchecks.js';
import { rateLimit } from './security.js';
import { getSetting } from './families.js';
import { emit } from './events.js';
import { sendMessage } from './engage.js';
import { report, MEASURES, REP_MEASURES } from '../../public/js/lift-analyze.js';
import * as programs from './programs.js';
import { KINDS as SPRINT_KINDS, POSITIONS as SPRINT_POSITIONS } from './sprint.js';

// ---------- Sources ----------
export const SOURCES = {
  nsca: { cite: 'Haff GG, Triplett NT (eds). Essentials of Strength Training and Conditioning, 4th ed. NSCA, Human Kinetics, 2016: ch. 15, exercise technique.', kind: 'textbook' },
  usaw: { cite: 'USA Weightlifting. Sports Performance Coach course: the snatch, clean and jerk progressions and positions.', kind: 'coaching standard' },
  harbili2014: { cite: 'Harbili E, Alptekin A. Comparative kinematic analysis of the snatch lifts in elite male adolescent weightlifters. J Sports Sci Med 2014;13(2):417-422.', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3990899/', kind: 'study' },
  garhammer1985: { cite: 'Garhammer J. Biomechanical profiles of Olympic weightlifters. Int J Sport Biomech 1985;1:122-130.', kind: 'study' },
  soriano2024: { cite: 'Soriano MA, Jiménez-Ormeño E, Lake JP, et al. Kinetics and kinematics of the push press, push jerk, and split jerk. J Strength Cond Res 2024;38(8):1359-1365.', url: 'https://doi.org/10.1519/JSC.0000000000004810', kind: 'study' },
  lake2014: { cite: 'Lake JP, Mundy PD, Comfort P. Power and impulse applied during push press exercise. J Strength Cond Res 2014;28(9):2552-2559.', kind: 'study' },
  schoenfeld2010: { cite: 'Schoenfeld BJ. Squatting kinematics and kinetics and their application to exercise performance. J Strength Cond Res 2010;24(12):3497-3506.', kind: 'review' },
  straub2024: { cite: 'Straub RK, Powers CM. A biomechanical review of the squat exercise: implications for clinical practice. Int J Sports Phys Ther 2024;19(4):490-501.', url: 'https://pubmed.ncbi.nlm.nih.gov/38576836/', kind: 'review' },
  glassbrook2017: { cite: 'Glassbrook DJ, Helms ER, Brown SR, Storey AG. A review of the biomechanical differences between the high-bar and low-bar back-squat. J Strength Cond Res 2017;31(9):2618-2634.', url: 'https://pubmed.ncbi.nlm.nih.gov/28570490/', kind: 'review' },
  escamilla2000: { cite: 'Escamilla RF, Francisco AC, Fleisig GS, et al. A three-dimensional biomechanical analysis of sumo and conventional style deadlifts. Med Sci Sports Exerc 2000;32(7):1265-1275.', url: 'https://pubmed.ncbi.nlm.nih.gov/10912892/', kind: 'study' },
  hewett2005: { cite: 'Hewett TE, Myer GD, Ford KR, et al. Biomechanical measures of neuromuscular control and valgus loading of the knee predict ACL injury risk in female athletes. Am J Sports Med 2005;33(4):492-501.', kind: 'study' },
  green2007: { cite: 'Green CM, Comfort P. The affect of grip width on bench press performance and risk of injury. Strength Cond J 2007;29(5):10-14.', kind: 'review' },
  sanchez2011: { cite: 'Sánchez-Medina L, González-Badillo JJ. Velocity loss as an indicator of neuromuscular fatigue during resistance training. Med Sci Sports Exerc 2011;43(9):1725-1734.', kind: 'study' },
  pareja2017: { cite: 'Pareja-Blanco F, Rodríguez-Rosell D, Sánchez-Medina L, et al. Effects of velocity loss during resistance training on athletic performance, strength gains and muscle adaptations. Scand J Med Sci Sports 2017;27(7):724-735.', kind: 'study' },
  bini2024: { cite: 'Bini RR, Nascimento VB, Nibali A. Validity of neural networks in determining lower limb kinematics in stationary cycling. Sport Sci Health 2024;20:127-136 (MediaPipe BlazePose GHUM Heavy: hip and knee 3-6° from marker tracking).', url: 'https://doi.org/10.1007/s11332-023-01075-7', kind: 'study' },
  menychtas2023: { cite: 'Menychtas D, Petrou N, Kansizoglou I, et al. Gait analysis comparison between manual marking, 2D pose estimation algorithms, and 3D marker-based system. Front Rehabil Sci 2023;4:1238134 (MediaPipe: wide limits, left/right mix-ups).', url: 'https://doi.org/10.3389/fresc.2023.1238134', kind: 'study' }
};

// ---------- Check builders ----------
// c(key, label, measure, where, target, borderline, words): where = { at } or { over, agg }; words = { fault, cue: [title,
// text], works, norm, source, basis, weight, kind, view }.
const c = (key, label, measure, where, target, borderline, w = {}) => ({
  key, label, measure, ...where, target, borderline, view: w.view ?? MEASURES[measure]?.view ?? 'any', kind: w.kind ?? 'check', weight: w.weight ?? 1,
  fault: w.fault ?? '', cue: w.cue ? { title: w.cue[0], text: w.cue[1] } : null, works: w.works ?? null, norm: w.norm ?? null, variant_text: w.variant_text ?? null,
  source: w.source ?? 'nsca', basis: w.basis ?? 'coaching'
});
const velocityDrop = () => c('velocity_drop', 'Peak speed through the set', 'velocity_drop', {}, [null, 20], null, { kind: 'note', fault: 'Peak speed fell 20% or more from the best rep: fatigue is building. End the set or rest longer.', works: 'Speed held within 20% of the best rep.', norm: 'under 20% lost from the best rep', source: 'sanchez2011', basis: 'published' });
const peakSpeed = (label = 'Peak speed up') => c('peak_v', label, 'peak_v', {}, [null, null], null, { kind: 'info', works: 'The hands\' fastest speed on the way up.' });
const meanSpeed = () => c('mean_v', 'Average speed up', 'mean_v', {}, [null, null], null, { kind: 'info', works: 'Bar travel over the time up.' });
const lowering = (lo, hi, blo, bhi, why = 'a controlled lowering') => c('lower_s', 'Lowering time', 'lower_s', {}, [lo, hi], [blo, bhi], { fault: lo ? 'The lowering is too fast.' : 'The lowering is too slow.', cue: ['Lower with control', `Take ${lo} to ${hi} seconds on the way down: ${why}.`], norm: `${lo} to ${hi} s, ${why}` });
const elbowLock = (at = 'top', weight = 1, label = 'Elbow at lockout') => c('elbow_lock', label, 'elbow', { at }, [168, 180], [160, 180], { weight, fault: 'The elbows stop short of a full lockout.', cue: ['Finish the lockout', 'Press until the biceps reach the ears and the elbows are straight.'], norm: '168° or more, arms straight', source: 'usaw' });
const armStack = (at = 'top') => c('arm_top', 'Arm at the top', 'arm', { at }, [-5, 8], [-10, 14], { fault: 'The bar finishes in front of the shoulder, not stacked over it.', cue: ['Bar over the back of the neck', 'Push the head through at the top so the wrist stacks over the shoulder and the hip.'], works: 'Wrist stacked over the shoulder.', norm: 'wrist over the shoulder, within about 5°', source: 'usaw' });
const barMidfoot = (at, lo = -6, hi = 6, blo = -10, bhi = 10, label = 'Bar over the midfoot') => c(`bar_midfoot_${at}`, label, 'bar_midfoot', { at }, [lo, hi], [blo, bhi], { fault: 'The bar is off the middle of the foot.', cue: ['Bar over the middle of the foot', 'Keep the bar in line with the laces: that is where you balance under load.'], works: 'The bar finishes over the middle of the foot.', norm: 'over the middle of the foot', source: 'nsca' });
const torsoTop = (weight = 2) => c('torso_top', 'Torso lean at the top', 'torso', { at: 'top' }, [-7, 7], [-12, 12], { weight, fault: 'The torso leans back at the top: the low back takes the load.', cue: ['Ribs down at the top', 'Squeeze the glutes and keep the ribs down: stand tall, don\'t lean back to finish.'], works: 'No lean-back at the top.', norm: 'under 7° from vertical' });
const forearmRack = (at = 'start') => c('forearm_rack', 'Forearm in the rack', 'forearm', { at }, [0, 10], [0, 18], { fault: 'The elbows are behind or in front of the bar in the rack, so the press leaks.', cue: ['Elbows under the bar', 'In the rack, stack the elbow straight under the wrist before you press.'], works: 'Forearm vertical under the bar.', norm: 'vertical, within 10°' });
const legsStraightTop = () => c('knee_top', 'Legs at the top', 'knee', { at: 'top' }, [170, 180], [163, 180], { fault: 'The knees are still bent when the arms finish.', cue: ['Legs straight before the arms finish', 'Finish the leg drive fully, then press.'], works: 'Legs straight before the arms finish.', norm: 'knee 170° or more at lockout' });
const torsoDip = () => c('torso_dip', 'Torso in the dip', 'torso', { over: 'dip', agg: 'range' }, [0, 4], [0, 7], { weight: 2, fault: 'The torso tips forward in the dip, so the drive pushes the bar forward.', cue: ['Dip straight down', 'Torso upright, knees forward, heels down, as if your back slides down a wall.'], works: 'The torso stays upright through the dip.', norm: 'under 4° of change', source: 'usaw' });
const heelDip = () => c('heel_dip', 'Heels in the dip', 'heel', { at: 'dip_bottom' }, [0, 1.5], [0, 3], { fault: 'The heels come up in the dip: the weight shifts to the toes.', cue: ['Heels down in the dip', 'Feel the whole foot in the dip; drive through the heels.'], works: 'Heels down.', norm: 'heels flat' });
const dipDepth = (variant = true) => c('dip_knee', 'Dip depth (knee)', 'knee', { at: 'dip_bottom' }, variant ? [120, 150] : [165, 180], variant ? [110, 158] : [158, 180], variant
  ? { kind: 'variant', variant_text: 'The same dip every rep', norm: '120-150° for a push press or jerk', source: 'usaw', fault: 'The dip is too shallow or too deep.' }
  : { fault: 'The knees bend before the press: that makes it a push press.', cue: ['Legs locked', 'Squeeze the quads and glutes: only the arms move the bar.'], works: 'Legs stay straight: a strict press.', norm: 'knee 165° or more, no leg drive' });
const frontTilt = (at = 'top', label = 'Bar tilt at the top') => c(`bar_tilt_${at}`, label, 'bar_tilt', { at }, [0, 3], [0, 6], { fault: 'The bar tilts: one arm finishes before the other.', cue: ['Level bar', 'Drive both hands evenly; film from the front to keep checking.'], works: 'The bar stays level.', norm: 'under 3° from level' });
const frontTiltOver = (over) => c('bar_tilt_max', 'Bar tilt', 'bar_tilt', { over, agg: 'max' }, [0, 3], [0, 6], { fault: 'The bar tilts during the lift.', cue: ['Level bar', 'Even grip and even push through both feet.'], works: 'The bar stays level.', norm: 'under 3° from level' });
const shoulderTilt = (over = 'rep') => c('shoulder_tilt', 'Shoulder tilt', 'shoulder_tilt', { over, agg: 'max' }, [0, 4], [0, 7], { fault: 'One shoulder drops: the load shifts to one side.', cue: ['Shoulders level', 'Brace both sides evenly; check grip width is even.'], works: 'Shoulders stay level.', norm: 'under 4° from level' });
const hipShift = (over = 'rep') => c('hip_shift', 'Hips off the centre line', 'hip_shift', { over, agg: 'max' }, [0, 3], [0, 6], { fault: 'The hips shift to one side.', cue: ['Hips centred', 'Push evenly through both feet; a shift usually means one side is stronger or tighter.'], works: 'The hips stay centred over the feet.', norm: 'within 3 cm of the centre line' });
const kneesOut = (over = 'rep', weight = 2) => c('knees_vs_feet', 'Knees vs feet width', 'knees_vs_feet', { over, agg: 'min' }, [-2, null], [-5, null], { weight, fault: 'The knees cave inside the feet (valgus).', cue: ['Knees over the toes', 'Push the knees out in line with the toes all the way down and up.'], works: 'Knees track over the feet.', norm: 'knees over or outside the feet', source: 'hewett2005', basis: 'coaching' });
const elbowEven = (at = 'top') => c('elbow_diff', 'Elbow left vs right', 'elbow_diff', { at }, [0, 8], [0, 14], { fault: 'One elbow finishes before the other.', cue: ['Lock both arms together', 'Drive both hands evenly to the same height.'], works: 'Both arms finish together.', norm: 'within 8° of each other' });

// ---------- Phases ----------
const P = (key, label, from, to, about) => ({ key, label, from, to, about });
const PRESS_PHASES = [P('dip', 'dip', 'dip_start', 'dip_bottom', 'The knees bend and the bar sinks with the body.'), P('press', 'press', 'dip_bottom', 'top_reached', 'The legs drive and the arms finish the bar overhead.'), P('lockout', 'lockout', 'top_reached', 'top_hold_end', 'Arms straight, bar over the midfoot, held.'), P('lower', 'lower', 'top_hold_end', 'end', 'Back to the rack.')];
const STRICT_PHASES = [P('press', 'press', 'start', 'top_reached', 'The arms press the bar from the rack.'), P('lockout', 'lockout', 'top_reached', 'top_hold_end', 'Arms straight, bar over the midfoot.'), P('lower', 'lower', 'top_hold_end', 'end', 'Back to the rack, with control.')];
const PULL_PHASES = [P('floor', 'floor', 'pre', 'start', 'Set up and still on the floor.'), P('pull', 'pull', 'start', 'top_reached', 'The bar leaves the floor and rises to the hips.'), P('lockout', 'lockout', 'top_reached', 'top_hold_end', 'Standing tall, hips and knees straight.'), P('lower', 'lower', 'top_hold_end', 'end', 'Back to the floor.')];
const OLY_PHASES = [P('first_pull', 'first pull', 'start', 'knee_pass', 'Off the floor to just past the knee; the back angle holds.'), P('second_pull', 'second pull', 'knee_pass', 'extension', 'From the knee to full extension of the hips, knees and ankles.'), P('turnover', 'turnover', 'extension', 'catch', 'Pulling under and turning the bar over into the catch.'), P('recovery', 'recover', 'catch', 'stand', 'Standing up with the bar.')];
const SQUAT_PHASES = [P('descent', 'down', 'start', 'bottom', 'Sitting down between the feet.'), P('ascent', 'up', 'bottom', 'end', 'Driving up out of the bottom.')];
const HINGE_PHASES = [P('descent', 'down', 'start', 'bottom', 'Hips back, the bar sliding down the legs.'), P('ascent', 'up', 'bottom', 'end', 'Hips through to standing.')];
const ROW_PHASES = [P('pull', 'pull', 'start', 'top_reached', 'The bar to the body.'), P('squeeze', 'squeeze', 'top_reached', 'top_hold_end', 'Shoulder blades back.'), P('lower', 'lower', 'top_hold_end', 'end', 'Arms long again.')];

// ---------- The lifts ----------
const FILM = {
  side: 'Film side-on at hip height, 3 to 4 m away, the camera still (a tripod or a bench), the whole body and the bar in frame from setup to the last rep. Good light, fitted clothes.',
  front: 'Film face-on at hip height, 3 to 4 m away, the camera still, both feet and the whole bar in frame.'
};
const pressChecks = (variant) => [
  dipDepth(variant), ...(variant ? [torsoDip(), heelDip(), legsStraightTop()] : []), elbowLock(), armStack(), barMidfoot('top', -6, 6, -10, 10), torsoTop(), forearmRack(variant ? 'dip_start' : 'start'),
  lowering(1.5, 2, 1, 3, 'meet the dip with control'), peakSpeed(), meanSpeed(), velocityDrop(),
  frontTilt(), shoulderTilt(), elbowEven()
];
const oly = (fam, { hang = false, power = false }) => {
  const overhead = fam === 'snatch';
  const checks = [
    ...(hang ? [] : [barMidfoot('start', -3, 6, -6, 10, 'Bar over the midfoot at the start')]),
    ...(hang ? [] : [c('torso_first_pull', 'Back angle off the floor', 'torso', { over: 'first_pull', agg: 'range' }, [0, 8], [0, 15], { weight: 2, fault: 'The hips shoot up before the bar: the back angle changes off the floor.', cue: ['Push the floor away', 'Hips and shoulders rise together until the bar passes the knee.'], works: 'The back angle holds off the floor.', norm: 'under 8° of change to the knee', source: 'usaw' })]),
    c('hip_extension', 'Hips at full extension', 'hip', { at: 'extension' }, [170, 180], [160, 180], { fault: 'The hips don\'t finish the pull: cutting the second pull short.', cue: ['Finish the pull', 'Drive the hips through to tall before pulling under.'], works: 'Full hip extension before the pull under.', norm: '170° or more', source: 'harbili2014', basis: 'published' }),
    c('knee_extension', 'Knees at full extension', 'knee', { at: 'extension' }, [158, 180], [148, 180], { fault: 'The knees stay bent at the top of the pull.', cue: ['Jump the bar up', 'Push through the whole foot to straight legs, then pull under.'], works: 'The knees extend through the second pull.', norm: 'about 165° (elite youth snatch: 165°)', source: 'harbili2014', basis: 'published' }),
    c('bar_loop', 'Bar away from the body in the second pull', 'bar_midfoot', { over: 'second_pull', agg: 'maxabs' }, [0, 8], [0, 13], { fault: 'The bar swings away from the body (a loop).', cue: ['Bar close', 'Keep the bar brushing the thighs; sweep it in, don\'t bang it out.'], works: 'The bar stays close.', norm: 'within about 8 cm of the midfoot line (elite: 4-6 cm of travel)', source: 'harbili2014', basis: 'published' }),
    c('catch_thigh', 'Catch depth (thigh)', 'catch_thigh', {}, power ? [0, null] : [null, 0], power ? [-5, null] : [null, 8], { kind: 'variant', variant_text: power ? 'Caught above parallel, a power catch' : 'Caught below parallel, a full catch', norm: power ? 'hips above the knees' : 'hips below the knees', source: 'usaw' }),
    ...(overhead ? [elbowLock('catch', 2, 'Elbows in the catch'), armStack('catch')] : [c('torso_catch', 'Torso in the catch', 'torso', { at: 'catch' }, [0, 30], [0, 40], { fault: 'The chest drops in the catch.', cue: ['Elbows up', 'Fast elbows into the rack, chest tall.'], works: 'Chest tall in the catch.', norm: 'under 30° from vertical', source: 'usaw' })]),
    peakSpeed('Peak bar speed'), velocityDrop(),
    frontTiltOver('second_pull'), hipShift(), kneesOut('turnover')
  ];
  return checks;
};
const squatChecks = ({ torso = [0, 45], torsoB = [0, 55], overhead = false } = {}) => [
  c('depth', 'Depth (thigh)', 'thigh', { at: 'bottom' }, [null, 0], [null, 10], { fault: 'The squat stops above parallel.', cue: ['Sit to depth', 'Hips down to at least the height of the knees, if the athlete is cleared for it.'], works: 'Thigh to parallel or below.', norm: 'thigh parallel or below (a programming choice: depth can be limited on purpose)', source: 'straub2024', basis: 'published' }),
  c('torso_bottom', 'Torso lean at the bottom', 'torso', { at: 'bottom' }, torso, torsoB, { fault: 'The chest falls forward at the bottom.', cue: ['Chest up', 'Brace and keep the chest proud; let the knees travel forward.'], works: 'Torso angle held at the bottom.', norm: `${torso[1]}° or less from vertical`, source: 'glassbrook2017', basis: 'coaching' }),
  c('torso_rise', 'Hips rising first out of the hole', 'torso', { over: 'ascent', agg: 'gain' }, [0, 8], [0, 14], { weight: 2, fault: 'The hips rise before the chest: the back takes over (a good-morning squat).', cue: ['Chest and hips up together', 'Drive the upper back into the bar out of the bottom.'], works: 'Hips and chest rise together.', norm: 'under 8° more lean on the way up', source: 'schoenfeld2010' }),
  c('bar_path', 'Bar over the midfoot', 'bar_midfoot', { over: 'rep', agg: 'maxabs' }, [0, 7], [0, 11], { fault: 'The bar drifts off the midfoot.', cue: ['Balance over the midfoot', 'Keep the weight in the middle of the foot all the way.'], works: 'The bar stays over the midfoot.', norm: 'within about 7 cm', source: 'nsca' }),
  c('heel_bottom', 'Heels at the bottom', 'heel', { at: 'bottom' }, [0, 1], [0, 2.5], { fault: 'The heels lift at the bottom.', cue: ['Heels down', 'Whole foot on the floor; work ankle mobility or use lifting shoes.'], works: 'Heels flat.', norm: 'heels flat' }),
  c('knee_top', 'Standing tall at the top', 'knee', { at: 'end' }, [168, 180], [160, 180], { fault: 'The rep ends short of standing.', cue: ['Finish tall', 'Stand all the way up between reps.'], works: 'Full lockout between reps.', norm: 'knee 168° or more' }),
  ...(overhead ? [c('elbow_overhead', 'Elbows overhead', 'elbow', { over: 'rep', agg: 'min' }, [165, 180], [158, 180], { weight: 2, fault: 'The elbows bend under the bar.', cue: ['Lock the arms', 'Push up into the bar the whole squat.'], works: 'Arms locked throughout.', norm: '165° or more', source: 'usaw' }), armStack('bottom')] : []),
  lowering(1.5, 3, 1, 4, 'control on the way down'), meanSpeed(), velocityDrop(),
  kneesOut('rep'), hipShift(), shoulderTilt()
];
const deadliftChecks = ({ trap = false, sumo = false } = {}) => [
  ...(trap ? [] : [barMidfoot('start', -3, 5, -6, 9, 'Bar over the midfoot at the start')]),
  c('torso_first_pull', 'Back angle off the floor', 'torso', { over: 'first_pull', agg: 'range' }, [0, 10], [0, 18], { weight: 2, fault: 'The hips rise before the bar moves: the back angle changes off the floor.', cue: ['Chest and hips together', 'Push the floor away; the shoulders and hips rise at the same rate until the bar passes the knee.'], works: 'The back angle holds off the floor.', norm: 'under 10° of change to the knee', source: 'nsca' }),
  ...(trap ? [] : [c('bar_path', 'Bar path', 'bar_midfoot', { over: 'pull', agg: 'maxabs' }, [0, 6], [0, 10], { fault: 'The bar drifts away from the legs.', cue: ['Bar close', 'Drag the bar up the shins and thighs; lats tight.'], works: 'The bar stays close to the body.', norm: 'within about 6 cm of the midfoot line', source: sumo ? 'escamilla2000' : 'nsca' })]),
  c('hip_lockout', 'Hips at lockout', 'hip', { at: 'top' }, [170, 180], [162, 180], { fault: 'The hips don\'t finish at the top.', cue: ['Hips through', 'Squeeze the glutes to stand tall.'], works: 'Full hip lockout.', norm: '170° or more' }),
  c('knee_lockout', 'Knees at lockout', 'knee', { at: 'top' }, [170, 180], [163, 180], { fault: 'The knees stay bent at the top.', cue: ['Stand all the way up', 'Lock the knees and hips together.'], works: 'Knees straight at the top.', norm: '170° or more' }),
  torsoTop(1), meanSpeed(), velocityDrop(),
  frontTiltOver('pull'), hipShift('pull'), shoulderTilt('pull'), kneesOut('pull', 1)
];
const L = (key, name, base) => ({ key, name, ...base });
const LIFTS = [
  // Olympic lifts
  ...['snatch', 'clean'].flatMap((fam) => [[false, false], [false, true], [true, false], [true, true]].map(([hang, power]) => L(`${hang ? 'hang_' : ''}${power ? 'power_' : ''}${fam}`,
    `${hang ? 'Hang ' : ''}${power ? (hang ? 'power ' : 'Power ') : ''}${fam}`.replace(/^./, (x) => x.toUpperCase()),
    { group: 'Olympic lifts', family: fam, movement: 'pull', muscles: ['full body', 'glutes', 'hamstrings', 'quads', 'back', 'shoulders'], equipment: ['barbell'],
      track: 'hands', pattern: 'up_first', pull: true, catch: true, min_travel: hang ? 0.35 : 0.5, phases: OLY_PHASES, views: ['side', 'front'], best_view: 'side',
      film: FILM.side,
      about: fam === 'snatch' ? `The bar from ${hang ? 'mid-thigh' : 'the floor'} to overhead in one movement, caught ${power ? 'above parallel' : 'in a full overhead squat'}.` : `The bar from ${hang ? 'mid-thigh' : 'the floor'} to the shoulders, caught in the front rack ${power ? 'above parallel' : 'in a full front squat'}.`,
      setup: hang ? 'Stand tall with the bar, then slide it down to mid-thigh: hips back, shoulders over the bar, arms long.' : `Feet hip-width, the bar over the middle of the foot, ${fam === 'snatch' ? 'a wide grip (the bar in the hip crease when standing)' : 'a grip just outside the legs'}, shoulders slightly in front of the bar, back flat, arms long.`,
      look: ['The back angle holds off the floor to the knee', 'The bar stays close and brushes the thighs', 'Full extension of hips and knees before pulling under', fam === 'snatch' ? 'Locked arms in the catch, the bar over the back of the neck' : 'Fast elbows into the rack, chest tall'],
      faults: ['Hips shooting up first', 'The bar swinging out (a loop)', 'Pulling with the arms early', 'Cutting the extension short', fam === 'snatch' ? 'Pressing out in the catch' : 'Elbows low in the rack'],
      cues: ['Push the floor away', 'Bar close', 'Tall, then under', fam === 'snatch' ? 'Punch up into the bar' : 'Fast elbows'],
      live: ['bar_midfoot', 'torso', 'hip', 'knee', 'elbow', 'bar_tilt', 'hip_shift', 'knees_vs_feet'],
      checks: oly(fam, { hang, power }), sources: ['usaw', 'harbili2014', 'garhammer1985'] }))),
  L('push_press', 'Push press', { group: 'Olympic lifts', family: 'press_overhead', movement: 'push', muscles: ['shoulders', 'arms', 'quads', 'core'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', dip: true, min_travel: 0.3, phases: PRESS_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'A short dip and drive with the legs puts the bar overhead, the arms finishing the lockout.', setup: 'Bar in the front rack on the shoulders, hands just outside the shoulders, elbows slightly in front of the bar, feet hip-width.',
    look: ['Dip straight down, the torso upright', 'Heels down in the dip', 'Legs straight before the arms finish', 'Bar finishes over the back of the neck, over the midfoot'], faults: ['Torso tipping forward in the dip', 'Pressing before the legs finish', 'Leaning back at the top', 'Soft elbows at lockout'],
    cues: ['Dip straight down', 'Drive, then press', 'Head through', 'Ribs down'], live: ['elbow', 'torso', 'knee', 'forearm', 'bar_midfoot', 'bar_shoulder', 'bar_tilt', 'shoulder_tilt', 'elbow_diff'], checks: pressChecks(true), sources: ['usaw', 'soriano2024', 'lake2014'] }),
  L('push_jerk', 'Push jerk', { group: 'Olympic lifts', family: 'jerk', movement: 'push', muscles: ['shoulders', 'arms', 'quads', 'core'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', dip: true, min_travel: 0.3, phases: PRESS_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'Dip, drive, and push under the bar into a partial squat with the arms locked, then stand.', setup: 'As the push press.', look: ['Dip straight down', 'An aggressive drive', 'Locked arms as the feet land', 'Stand up with the bar stacked'], faults: ['Pressing out', 'Torso tipping in the dip', 'Catching with the bar forward'],
    cues: ['Dip and drive', 'Punch under', 'Stand it up'], live: ['elbow', 'torso', 'knee', 'bar_midfoot', 'bar_tilt', 'elbow_diff'], checks: pressChecks(true).filter((x) => x.key !== 'knee_top'), sources: ['usaw', 'soriano2024'] }),
  L('split_jerk', 'Split jerk', { group: 'Olympic lifts', family: 'jerk', movement: 'push', muscles: ['shoulders', 'arms', 'quads', 'core', 'hips'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', dip: true, min_travel: 0.3, phases: PRESS_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'Dip, drive, and split the feet under the bar with the arms locked, then bring the feet together.', setup: 'As the push press; know which foot goes forward.', look: ['Dip straight down', 'Front shin near vertical in the split', 'Locked arms, bar over the back of the neck', 'Front foot back first, then the back foot'], faults: ['A short split', 'Pressing out', 'Recovering the back foot first'],
    cues: ['Dip and drive', 'Split and punch', 'Front foot first'], live: ['elbow', 'torso', 'knee', 'bar_midfoot', 'bar_tilt', 'elbow_diff'], checks: pressChecks(true).filter((x) => x.key !== 'knee_top'), sources: ['usaw', 'soriano2024'] }),
  // Presses
  L('strict_press', 'Strict press', { group: 'Presses', family: 'press_overhead', movement: 'push', muscles: ['shoulders', 'arms', 'core'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', dip: true, min_travel: 0.3, phases: STRICT_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'The bar from the shoulders to overhead with the arms only: the legs stay straight.', setup: 'Bar in the front rack, hands just outside the shoulders, forearms vertical, glutes and abs tight.',
    look: ['Legs and hips still', 'The head moves back, then through', 'Arms locked, the bar over the midfoot', 'No lean-back'], faults: ['Leg drive (that makes it a push press)', 'Leaning back to press', 'Bar finishing in front'], cues: ['Squeeze everything', 'Head through', 'Ribs down'],
    live: ['elbow', 'torso', 'knee', 'forearm', 'bar_midfoot', 'bar_tilt', 'shoulder_tilt', 'elbow_diff'], checks: pressChecks(false), sources: ['nsca', 'usaw'] }),
  L('bench_press', 'Bench press', { group: 'Presses', family: 'bench', movement: 'push', muscles: ['chest', 'shoulders', 'arms'], equipment: ['barbell', 'bench'], track: 'hands', pattern: 'down_first', min_travel: 0.15, phases: [P('lower', 'lower', 'start', 'bottom', 'The bar to the lower chest.'), P('press', 'press', 'bottom', 'end', 'Back to straight arms.')], views: ['side', 'front'], best_view: 'side',
    film: 'Film side-on at bench height, the camera still, the whole body and bar in frame. From the foot of the bench to check the bar is level.',
    about: 'The bar from straight arms to the lower chest and back, shoulder blades pinned.', setup: 'Eyes under the bar, five points of contact (head, upper back, hips, both feet), shoulder blades back and down, grip about 1.5 times shoulder width.',
    look: ['The bar touches the lower chest', 'Elbows about 45 to 70° from the body', 'Wrists stacked over the elbows', 'Full lockout'], faults: ['Bouncing off the chest', 'Elbows flared to 90°', 'Hips leaving the bench'], cues: ['Bend the bar', 'Touch, then drive back over the shoulders', 'Feet pressing the floor'],
    live: ['elbow', 'forearm', 'bar_tilt', 'elbow_diff'],
    checks: [elbowLock('top'), c('forearm_bottom', 'Forearm at the bottom', 'forearm', { at: 'bottom' }, [0, 12], [0, 20], { fault: 'The wrists aren\'t over the elbows at the bottom.', cue: ['Wrists over elbows', 'Stack the bar over the forearms at the touch.'], works: 'Forearms vertical at the bottom.', norm: 'vertical, within 12°', source: 'green2007' }),
      lowering(1, 2, 0.6, 3, 'a controlled touch, no bounce'), meanSpeed(), velocityDrop(), frontTilt('end', 'Bar tilt at lockout'), elbowEven('end')], sources: ['nsca', 'green2007'] }),
  // Squats
  L('back_squat', 'Back squat', { group: 'Squats', family: 'squat', movement: 'squat', muscles: ['quads', 'glutes', 'hamstrings', 'core'], equipment: ['barbell'], track: 'shoulders', pattern: 'down_first', min_travel: 0.15, phases: SQUAT_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'The bar on the upper back, sitting down between the feet and standing back up.', setup: 'Bar on the upper traps (high bar) or across the rear delts (low bar), feet about shoulder width, toes out 15 to 30°, brace before each rep.',
    look: ['Knees track over the toes', 'The bar stays over the midfoot', 'Chest and hips rise together', 'Heels down'], faults: ['Knees caving in', 'Hips rising first', 'Heels lifting', 'Losing the brace at the bottom'], cues: ['Knees out', 'Chest up', 'Drive the back into the bar'],
    live: ['knee', 'hip', 'torso', 'thigh', 'bar_midfoot', 'knees_vs_feet', 'hip_shift', 'shoulder_tilt'], checks: squatChecks(), sources: ['schoenfeld2010', 'straub2024', 'glassbrook2017', 'hewett2005'] }),
  L('front_squat', 'Front squat', { group: 'Squats', family: 'squat', movement: 'squat', muscles: ['quads', 'glutes', 'core'], equipment: ['barbell'], track: 'shoulders', pattern: 'down_first', min_travel: 0.15, phases: SQUAT_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'The bar in the front rack, a more upright squat than the back squat.', setup: 'Bar on the front delts against the throat, elbows high, feet about shoulder width.', look: ['Elbows high the whole way', 'Torso upright', 'Knees forward over the toes'], faults: ['Elbows dropping', 'Rounding forward out of the bottom'], cues: ['Elbows up', 'Sit between the heels'],
    live: ['knee', 'torso', 'thigh', 'bar_midfoot', 'knees_vs_feet', 'hip_shift'], checks: squatChecks({ torso: [0, 32], torsoB: [0, 42] }), sources: ['schoenfeld2010', 'straub2024', 'nsca'] }),
  L('overhead_squat', 'Overhead squat', { group: 'Squats', family: 'squat', movement: 'squat', muscles: ['quads', 'glutes', 'shoulders', 'core'], equipment: ['barbell'], track: 'shoulders', pattern: 'down_first', min_travel: 0.15, phases: SQUAT_PHASES, views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'A full squat with the bar locked overhead in a snatch grip.', setup: 'Snatch grip, arms locked, bar over the back of the neck, feet shoulder width.', look: ['Arms locked', 'Bar over the midfoot all the way', 'Upright torso'], faults: ['Bar drifting forward', 'Elbows bending'], cues: ['Push up into the bar', 'Sit straight down'],
    live: ['elbow', 'arm', 'torso', 'knee', 'bar_midfoot', 'knees_vs_feet', 'bar_tilt'], checks: squatChecks({ torso: [0, 30], torsoB: [0, 40], overhead: true }), sources: ['usaw', 'nsca'] }),
  L('goblet_squat', 'Goblet squat', { group: 'Squats', family: 'squat', movement: 'squat', muscles: ['quads', 'glutes', 'core'], equipment: ['dumbbell', 'kettlebell'], track: 'shoulders', pattern: 'down_first', min_travel: 0.15, phases: SQUAT_PHASES, views: ['side', 'front'], best_view: 'front', film: FILM.front,
    about: 'A dumbbell or kettlebell held at the chest; the teaching squat.', setup: 'The weight against the chest, elbows down, feet a little wider than the shoulders.', look: ['Elbows inside the knees at the bottom', 'Chest tall', 'Heels down'], faults: ['Knees caving', 'Heels lifting'], cues: ['Elbows to the knees', 'Proud chest'],
    live: ['knee', 'torso', 'thigh', 'knees_vs_feet', 'hip_shift'], checks: squatChecks({ torso: [0, 35], torsoB: [0, 45] }).filter((x) => !x.key.startsWith('bar_')), sources: ['nsca', 'straub2024'] }),
  L('split_squat', 'Split squat or lunge', { group: 'Squats', family: 'lunge', movement: 'lunge', muscles: ['quads', 'glutes', 'hips'], equipment: ['bodyweight', 'dumbbell', 'barbell'], track: 'shoulders', pattern: 'down_first', min_travel: 0.12, phases: SQUAT_PHASES, views: ['side', 'front'], best_view: 'side',
    film: 'Film side-on with the front leg nearer the camera, at hip height, the camera still.', about: 'One foot forward, one back, lowering the back knee toward the floor.', setup: 'A long stance, the front foot flat, the back heel up, torso tall.',
    look: ['The front knee tracks over the toes', 'Torso tall', 'The back knee just off the floor'], faults: ['The front knee caving', 'Leaning forward', 'A short stance'], cues: ['Straight down, like an elevator', 'Front knee over the middle toes'],
    live: ['knee', 'torso', 'shin', 'knees_vs_feet', 'hip_shift'],
    checks: [c('torso_bottom', 'Torso at the bottom', 'torso', { at: 'bottom' }, [-5, 15], [-10, 22], { fault: 'The torso pitches forward at the bottom.', cue: ['Tall torso', 'Go straight down; the back knee drops under the hip.'], works: 'Torso tall.', norm: 'within 15° of vertical' }),
      c('knee_bottom', 'Near knee at the bottom', 'knee', { at: 'bottom' }, [80, 105], [70, 115], { fault: 'The lunge stops short or goes past the knee\'s comfortable range.', cue: ['Down to about 90°', 'Lower until the back knee nearly touches.'], works: 'About 90° at the bottom.', norm: 'about 90°' }),
      lowering(1, 2.5, 0.6, 3.5), kneesOut('rep'), hipShift()], sources: ['nsca'] }),
  // Hinges
  L('deadlift', 'Deadlift', { group: 'Hinges', family: 'deadlift', movement: 'hinge', muscles: ['hamstrings', 'glutes', 'back', 'quads'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', pull: true, min_travel: 0.3, phases: [...PULL_PHASES.slice(0, 1), { ...P('first_pull', 'pull', 'start', 'knee_pass', 'Off the floor to the knee.'), hidden: true }, P('pull', 'pull', 'start', 'top_reached', 'The bar from the floor to the hips.'), ...PULL_PHASES.slice(2)], views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'The bar from the floor to standing, the hips and knees extending together.', setup: 'Feet hip-width, the bar over the middle of the foot, shins to the bar, grip just outside the legs, shoulders slightly in front of the bar, back flat, lats tight.',
    look: ['The bar over the midfoot at the start', 'Hips and shoulders rise together', 'The bar drags up the legs', 'Stand tall, no lean-back'], faults: ['Hips shooting up first', 'The bar drifting forward', 'Rounding the back', 'Leaning back at the top'], cues: ['Push the floor away', 'Bar close', 'Proud chest, tight lats'],
    live: ['bar_midfoot', 'torso', 'hip', 'knee', 'bar_tilt', 'hip_shift', 'shoulder_tilt', 'knees_vs_feet'], checks: deadliftChecks(), sources: ['nsca', 'escamilla2000'] }),
  L('sumo_deadlift', 'Sumo deadlift', { group: 'Hinges', family: 'deadlift', movement: 'hinge', muscles: ['glutes', 'quads', 'hamstrings', 'back', 'hips'], equipment: ['barbell'], track: 'hands', pattern: 'up_first', pull: true, min_travel: 0.25, phases: [{ ...P('first_pull', 'pull', 'start', 'knee_pass', 'Off the floor to the knee.'), hidden: true }, ...PULL_PHASES], views: ['side', 'front'], best_view: 'front', film: FILM.front,
    about: 'A wide stance with the hands inside the legs: a more upright back than the conventional deadlift.', setup: 'Feet wide, toes out, shins vertical, hands inside the knees, hips close to the bar.', look: ['Knees pushed out over the toes', 'A more upright torso', 'Hips and shoulders rise together'], faults: ['Knees caving', 'Hips shooting up'], cues: ['Spread the floor', 'Knees out'],
    live: ['bar_midfoot', 'torso', 'hip', 'knee', 'knees_vs_feet', 'hip_shift', 'bar_tilt'], checks: deadliftChecks({ sumo: true }), sources: ['escamilla2000', 'nsca'] }),
  L('trap_bar_deadlift', 'Trap bar deadlift', { group: 'Hinges', family: 'deadlift', movement: 'hinge', muscles: ['quads', 'glutes', 'hamstrings', 'back'], equipment: ['trap bar'], track: 'hands', pattern: 'up_first', pull: true, min_travel: 0.25, phases: [{ ...P('first_pull', 'pull', 'start', 'knee_pass', 'Off the floor to the knee.'), hidden: true }, ...PULL_PHASES], views: ['side', 'front'], best_view: 'side', film: FILM.side,
    about: 'Standing inside a hex bar: the load sits at the sides, so the back is more upright.', setup: 'Stand in the middle of the bar, grip the handles, hips lower than a straight-bar deadlift, chest up.', look: ['Hips and shoulders rise together', 'Stand tall'], faults: ['Hips shooting up', 'Leaning back at the top'], cues: ['Push the floor away', 'Stand tall'],
    live: ['torso', 'hip', 'knee', 'hip_shift', 'bar_tilt'], checks: deadliftChecks({ trap: true }), sources: ['nsca'] }),
  L('rdl', 'Romanian deadlift', { group: 'Hinges', family: 'hinge', movement: 'hinge', muscles: ['hamstrings', 'glutes', 'back'], equipment: ['barbell', 'dumbbell'], track: 'hands', pattern: 'down_first', min_travel: 0.2, phases: HINGE_PHASES, views: ['side'], best_view: 'side', film: FILM.side,
    about: 'From standing, the hips push back with soft knees and the bar slides down the legs, then the hips drive through.', setup: 'Stand tall with the bar, soft knees, shoulders back.', look: ['Hips go back, the shins stay near vertical', 'The bar stays on the legs', 'A flat back'], faults: ['Turning it into a squat (knees forward)', 'The bar drifting off the legs', 'Rounding to reach lower'], cues: ['Hips back to the wall', 'Bar on the legs'],
    live: ['knee', 'hip', 'torso', 'shin', 'bar_midfoot'],
    checks: [c('knee_min', 'Knee bend', 'knee', { over: 'descent', agg: 'min' }, [140, 175], [125, 180], { fault: 'The knees bend too much: it becomes a squat.', cue: ['Soft knees, hips back', 'Bend the knees a little, then only push the hips back.'], works: 'Soft knees, a hinge.', norm: 'knee 140 to 175°' }),
      c('shin_bottom', 'Shins at the bottom', 'shin', { at: 'bottom' }, [-5, 8], [-10, 14], { fault: 'The knees travel forward.', cue: ['Shins vertical', 'Keep the knees where they are and push the hips back.'], works: 'Shins near vertical.', norm: 'within 8° of vertical' }),
      c('bar_path', 'Bar on the legs', 'bar_midfoot', { over: 'rep', agg: 'maxabs' }, [0, 7], [0, 11], { fault: 'The bar drifts away from the legs.', cue: ['Bar on the legs', 'Lats tight: drag the bar down the thighs.'], works: 'Bar close.', norm: 'within about 7 cm of the midfoot line' }),
      c('hip_top', 'Hips at the top', 'hip', { at: 'end' }, [170, 180], [162, 180], { fault: 'The hips don\'t finish at the top.', cue: ['Hips through', 'Squeeze the glutes to finish.'], works: 'Full hip extension at the top.', norm: '170° or more' }),
      lowering(2, 3, 1.2, 4.5, 'a slow, loaded stretch'), meanSpeed(), velocityDrop()], sources: ['nsca'] }),
  L('hip_thrust', 'Hip thrust', { group: 'Hinges', family: 'hinge', movement: 'hinge', muscles: ['glutes', 'hamstrings'], equipment: ['barbell', 'bench'], track: 'hips', pattern: 'up_first', min_travel: 0.1, phases: ROW_PHASES.map((p, i) => ({ ...p, label: ['up', 'squeeze', 'lower'][i], about: ['Hips up to level.', 'Hold at the top.', 'Hips back down.'][i] })), views: ['side'], best_view: 'side', film: FILM.side,
    about: 'Upper back on a bench, the bar across the hips, driving the hips up to level.', setup: 'Shoulder blades on the bench edge, feet flat about hip-width, the bar padded over the hip crease.', look: ['Hips to level with the knees and shoulders', 'Shins vertical at the top', 'Chin tucked, ribs down'], faults: ['Arching the low back to finish', 'Feet too far out or in'], cues: ['Ribs down, chin tucked', 'Shins vertical at the top'],
    live: ['hip', 'knee', 'shin', 'torso'],
    checks: [c('hip_top', 'Hips at the top', 'hip', { at: 'top' }, [165, 185], [155, 190], { fault: 'The hips don\'t reach level.', cue: ['Hips to level', 'Drive until the hips line up with the knees and shoulders.'], works: 'Hips to level.', norm: 'about 170 to 180°' }),
      c('shin_top', 'Shins at the top', 'shin', { at: 'top' }, [-8, 8], [-14, 14], { fault: 'The feet are too far out or in: the shins aren\'t vertical at the top.', cue: ['Shins vertical', 'Move the feet until the shins stand straight up at the top.'], works: 'Shins vertical at the top.', norm: 'within 8° of vertical' }),
      c('hold_top', 'Hold at the top', 'hold_s', {}, [0.4, null], [0.2, null], { fault: 'No pause at the top.', cue: ['Squeeze and hold', 'A one-second squeeze at the top.'], works: 'A pause at the top.', norm: 'about half a second or more' }),
      lowering(1, 2.5, 0.6, 3.5), velocityDrop()], sources: ['nsca'] }),
  // Pulls
  L('bent_over_row', 'Bent-over row', { group: 'Pulls', family: 'row', movement: 'pull', muscles: ['back', 'arms', 'shoulders'], equipment: ['barbell', 'dumbbell'], track: 'hands', pattern: 'up_first', min_travel: 0.15, phases: ROW_PHASES, views: ['side'], best_view: 'side', film: FILM.side,
    about: 'Hinged over, pulling the bar to the lower ribs.', setup: 'Hinge to about 45° or flatter, soft knees, flat back, hands just outside the legs.', look: ['The torso still', 'Elbows drive back', 'Shoulder blades squeeze at the top'], faults: ['Heaving with the torso', 'Shrugging', 'Rounding'], cues: ['Elbows to the back pockets', 'Torso still'],
    live: ['torso', 'knee', 'elbow'],
    checks: [c('torso_hinge', 'Hinge angle', 'torso', { at: 'start' }, [40, 80], [30, 88], { fault: 'The torso is too upright: it turns into a shrug.', cue: ['Hinge over', 'Hips back until the chest is near 45° or flatter.'], works: 'Hinged over.', norm: '40 to 80° from vertical' }),
      c('torso_still', 'Torso still', 'torso', { over: 'pull', agg: 'range' }, [0, 8], [0, 14], { weight: 2, fault: 'The torso swings up to move the bar.', cue: ['Torso still', 'Lower the weight if the chest has to rise to finish.'], works: 'The torso stays still.', norm: 'under 8° of movement' }),
      lowering(1, 2, 0.6, 3), velocityDrop()], sources: ['nsca'] }),
  L('pull_up', 'Pull-up', { group: 'Pulls', family: 'pullup', movement: 'pull', muscles: ['back', 'arms'], equipment: ['bodyweight'], track: 'shoulders', pattern: 'up_first', min_travel: 0.2, phases: ROW_PHASES.map((p, i) => ({ ...p, label: ['pull', 'top', 'lower'][i], about: ['Chin to the bar.', 'At the top.', 'Back to a full hang.'][i] })), views: ['side', 'front'], best_view: 'side', film: 'Film side-on at shoulder height, the whole body and the bar in frame.',
    about: 'From a full hang, pulling the chin over the bar.', setup: 'Hands just outside the shoulders, a full hang, legs together.', look: ['A full hang at the bottom', 'Chin over the bar', 'No swing'], faults: ['Half reps', 'Kipping when strict was asked'], cues: ['Chest to the bar', 'Full hang every rep'],
    live: ['elbow', 'hip'],
    checks: [c('elbow_bottom', 'Full hang', 'elbow', { at: 'start' }, [160, 180], [150, 180], { fault: 'The rep starts with bent arms: not a full hang.', cue: ['Full hang', 'Straighten the arms at the bottom of every rep.'], works: 'A full hang at the bottom.', norm: '160° or more' }),
      c('elbow_top', 'Pull height', 'elbow', { at: 'top' }, [null, 75], [null, 95], { fault: 'The pull stops short of the bar.', cue: ['Chest to the bar', 'Pull until the chin clears the bar.'], works: 'Pulled high.', norm: 'elbow 75° or less at the top' }),
      c('hip_swing', 'Swing', 'hip', { over: 'rep', agg: 'range' }, [0, 15], [0, 25], { fault: 'The hips swing to help the pull.', cue: ['Legs still', 'Squeeze the glutes and keep the legs together.'], works: 'No swing.', norm: 'under 15° of hip movement' }),
      lowering(1, 2.5, 0.6, 3.5), velocityDrop()], sources: ['nsca'] })
];
// ---------- Key moments (owner's ask, December 13: "screenshot key moments of each exercise ... in a back squat, the
// bottom of the squat, with how low they got as well as hip shift and any other biomechanical markers") ----------
// Each lift names the moments of a rep worth a picture: when (a moment lift-analyze.js finds: start, bottom, top,
// mid_up, dip_bottom, knee_pass, extension, catch, far), what to measure there from the side and from the front (a
// side-on clip can't see a hip shift and a face-on clip can't see depth well, so each list says which view it needs),
// and what it shows. The page grabs the video frame at each moment of each rep with the joints and numbers drawn on it.
const KM = (key, label, at, side, front, about) => ({ key, label, at, side, front, about });
const FRONT_LOW = ['hip_shift', 'knees_vs_feet', 'shoulder_tilt'];
function keyMoments(l) {
  const f = l.family;
  if (f === 'squat') return [
    KM('setup', 'Standing at the start', 'start', ['knee', 'hip', 'torso', 'bar_midfoot'], ['knees_vs_feet', 'hip_shift', 'shoulder_tilt'], 'The stance and brace before the rep.'),
    KM('bottom', 'The bottom', 'bottom', ['hip_below_knee', 'thigh', 'knee', 'hip', 'torso', 'shin', 'heel', 'bar_midfoot', ...(l.key === 'overhead_squat' ? ['elbow', 'arm'] : [])], [...FRONT_LOW, 'elbow_diff'], 'How deep: the hip against the knee, and what the back, shins and heels do there.'),
    KM('drive', 'Halfway up', 'mid_up', ['torso', 'hip', 'knee', 'bar_midfoot'], ['knees_vs_feet', 'hip_shift'], 'Out of the hole: the chest and hips should rise together.')];
  if (f === 'lunge') return [
    KM('bottom', 'The bottom', 'bottom', ['knee', 'shin', 'torso', 'hip_below_knee'], ['knees_vs_feet', 'hip_shift', 'shoulder_tilt'], 'The front knee, the shin and a tall torso at the lowest point.'),
    KM('drive', 'Halfway up', 'mid_up', ['knee', 'torso'], ['knees_vs_feet', 'hip_shift'], 'Driving up through the front foot.')];
  if (f === 'deadlift') return [
    KM('setup', 'Set-up off the floor', 'start', ['torso', 'hip', 'knee', 'shin', 'bar_midfoot'], ['knees_vs_feet', 'hip_shift', 'bar_tilt'], 'The back angle, the bar over the midfoot and the shins.'),
    KM('knee', 'Bar past the knee', 'knee_pass', ['torso', 'bar_midfoot', 'knee', 'hip'], ['hip_shift', 'knees_vs_feet', 'bar_tilt'], 'Did the hips and shoulders rise together off the floor?'),
    KM('lockout', 'Lockout', 'top', ['hip', 'knee', 'torso'], ['hip_shift', 'shoulder_tilt', 'bar_tilt'], 'Standing tall without leaning back.')];
  if (l.key === 'rdl') return [
    KM('bottom', 'The bottom of the hinge', 'bottom', ['hip', 'knee', 'shin', 'torso', 'bar_midfoot'], ['hip_shift', 'shoulder_tilt'], 'Hips back, shins near vertical, the bar on the legs.'),
    KM('lockout', 'Back to standing', 'end', ['hip', 'knee', 'torso'], ['hip_shift'], 'Hips through to finish.')];
  if (l.key === 'hip_thrust') return [
    KM('bottom', 'The bottom', 'start', ['hip', 'knee', 'shin'], ['hip_shift'], 'Where the rep starts.'),
    KM('top', 'The top', 'top', ['hip', 'shin', 'knee', 'torso'], ['hip_shift', 'knees_vs_feet'], 'Hips to level and shins vertical.')];
  if (f === 'snatch' || f === 'clean') return [
    ...(l.key.startsWith('hang') ? [] : [KM('setup', 'Set-up off the floor', 'start', ['torso', 'hip', 'knee', 'shin', 'bar_midfoot'], ['knees_vs_feet', 'bar_tilt'], 'The back angle and the bar over the midfoot.')]),
    KM('knee', 'Bar past the knee', 'knee_pass', ['torso', 'bar_midfoot', 'knee'], ['bar_tilt', 'hip_shift'], 'The end of the first pull.'),
    KM('extension', 'Full extension', 'extension', ['hip', 'knee', 'torso', 'bar_midfoot'], ['bar_tilt', 'hip_shift'], 'Hips and knees finished before pulling under.'),
    KM('catch', 'The catch', 'catch', ['thigh', 'hip_below_knee', 'torso', 'knee', ...(f === 'snatch' ? ['elbow', 'arm'] : ['forearm'])], ['hip_shift', 'knees_vs_feet', 'bar_tilt', 'elbow_diff'], 'How deep, how upright and, overhead, how locked.')];
  if (f === 'press_overhead' || f === 'jerk') return [
    ...(l.key === 'strict_press' ? [KM('rack', 'In the rack', 'start', ['forearm', 'elbow', 'torso', 'knee'], ['shoulder_tilt', 'elbow_diff'], 'Elbows under the bar before the press.')]
      : [KM('dip', 'Bottom of the dip', 'dip_bottom', ['knee', 'torso', 'heel', 'shin'], ['hip_shift', 'knees_vs_feet', 'shoulder_tilt'], 'Straight down, heels flat, torso upright.')]),
    KM('lockout', 'Lockout overhead', 'top', ['elbow', 'arm', 'bar_midfoot', 'torso', 'knee'], ['bar_tilt', 'elbow_diff', 'shoulder_tilt'], 'Arms locked and the bar stacked over the midfoot.')];
  if (f === 'bench') return [
    KM('touch', 'The touch', 'bottom', ['forearm', 'elbow'], ['bar_tilt', 'elbow_diff'], 'Wrists over elbows at the chest.'),
    KM('lockout', 'Lockout', 'end', ['elbow'], ['bar_tilt', 'elbow_diff'], 'Both arms straight together.')];
  if (f === 'row') return [
    KM('start', 'Hinged over, arms long', 'start', ['torso', 'knee', 'hip'], ['shoulder_tilt'], 'The hinge angle the row is done from.'),
    KM('top', 'Bar to the body', 'top', ['torso', 'elbow'], ['shoulder_tilt', 'elbow_diff'], 'The torso still at the top.')];
  if (f === 'pullup') return [
    KM('hang', 'Full hang', 'start', ['elbow', 'hip'], ['shoulder_tilt', 'elbow_diff'], 'Straight arms at the bottom.'),
    KM('top', 'The top', 'top', ['elbow', 'hip', 'torso'], ['shoulder_tilt', 'elbow_diff'], 'How high the pull went.')];
  // any other exercise (the general analysis): the start, the far point and the finish
  return [
    KM('start', 'The start', 'start', ['knee', 'hip', 'torso', 'elbow'], ['hip_shift', 'knees_vs_feet', 'shoulder_tilt'], 'The position the rep starts from.'),
    KM('far', 'The far point', 'far', ['hip_below_knee', 'knee', 'hip', 'torso', 'shin', 'elbow', 'thigh'], ['hip_shift', 'knees_vs_feet', 'shoulder_tilt', 'elbow_diff'], 'The deepest or highest point of the movement.'),
    KM('finish', 'The finish', 'end', ['knee', 'hip', 'torso'], ['hip_shift', 'shoulder_tilt'], 'Where the rep ends.')];
}
for (const l of LIFTS) l.moments = keyMoments(l);

// ---------- Any other exercise in the library (the general analysis) ----------
// An exercise with no lift of its own here is still analysed: the joints are tracked and measured at its start, far
// point and finish, and nothing is graded (no researched norm), said plainly on the report. Which point counts the reps
// (hands, shoulders or hips) and which way the rep goes are worked out from the video (track: 'auto').
const info = (key, label, measure, at) => c(key, label, measure, { at }, [null, null], null, { kind: 'info', works: `${label}, measured.` });
const GENERIC_ABOUT = { squat: 'a squat pattern', lunge: 'a lunge or single-leg pattern', hinge: 'a hinge', push: 'a push', pull: 'a pull', jump: 'a jump or throw', other: 'the movement' };
export const GENERIC = Object.entries(GENERIC_ABOUT).map(([mv, words]) => ({
  key: `move_${mv}`, name: `Any ${mv === 'other' ? 'other movement' : `${mv} movement`}`, group: 'General', family: 'general', generic: true, movement: mv, muscles: [], equipment: [],
  track: 'auto', pattern: 'auto', min_travel: 0.08, phases: [P('down', 'into it', 'start', 'far', 'From the start to the far point.'), P('up', 'out of it', 'far', 'end', 'Back from the far point.')],
  views: ['side', 'front'], best_view: 'side', film: FILM.side,
  about: `Tracked and measured as ${words}: the joint angles and positions at the start, the far point and the finish. Not graded: there's no researched norm for this exercise in the lift library yet, so the numbers are for you and your coach to compare over time.`,
  setup: 'Whatever the exercise asks.', look: ['The same position rep to rep', 'Knees over the toes from the front', 'Hips level from the front'], faults: [], cues: [],
  live: ['knee', 'hip', 'torso', 'elbow', 'knees_vs_feet', 'hip_shift'],
  checks: [info('far_knee', 'Knee at the far point', 'knee', 'far'), info('far_hip', 'Hip at the far point', 'hip', 'far'), info('far_torso', 'Torso at the far point', 'torso', 'far'), info('far_depth', 'Hip below the knee at the far point', 'hip_below_knee', 'far'),
    info('far_shift', 'Hips off the centre line at the far point', 'hip_shift', 'far'), info('far_knees', 'Knees vs feet at the far point', 'knees_vs_feet', 'far')],
  sources: [], moments: keyMoments({ family: 'general', key: `move_${mv}` })
}));
const GENERIC_FOR = { squat: 'move_squat', lunge: 'move_lunge', hinge: 'move_hinge', push: 'move_push', pull: 'move_pull', jump: 'move_jump', throw: 'move_jump' };
// An exercise library name to the lift that grades it: the same name, then the words that name a lift here (most
// specific first), else the general analysis for its movement tag.
const NAME_RULES = [
  [/hang power snatch/, 'hang_power_snatch'], [/hang snatch/, 'hang_snatch'], [/power snatch/, 'power_snatch'], [/snatch/, 'snatch'],
  [/hang power clean/, 'hang_power_clean'], [/hang clean/, 'hang_clean'], [/power clean/, 'power_clean'], [/\bclean\b/, 'clean'],
  [/push press/, 'push_press'], [/push jerk/, 'push_jerk'], [/split jerk|\bjerk\b/, 'split_jerk'], [/overhead squat/, 'overhead_squat'], [/front squat/, 'front_squat'], [/goblet/, 'goblet_squat'],
  [/split squat|lunge|bulgarian|step up/, 'split_squat'], [/back squat|^squat$|barbell squat|box squat/, 'back_squat'],
  [/romanian|\brdl\b|stiff leg/, 'rdl'], [/sumo/, 'sumo_deadlift'], [/trap bar|hex bar/, 'trap_bar_deadlift'], [/deadlift/, 'deadlift'], [/hip thrust|glute bridge/, 'hip_thrust'],
  [/strict press|overhead press|military press|shoulder press/, 'strict_press'], [/bench press/, 'bench_press'], [/\brow\b/, 'bent_over_row'], [/pull ?up|chin ?up/, 'pull_up']
];
export function analysisFor(name, movement) {
  const n = norm(name);
  const same = LIFTS.find((l) => norm(l.name) === n);
  if (same) return { lift: same.key, match: 'same' };
  const rule = NAME_RULES.find(([re]) => re.test(n));
  if (rule) return { lift: rule[1], match: 'name' };
  return { lift: GENERIC_FOR[movement] ?? 'move_other', match: 'general' };
}

export const LIFT_KEYS = [...LIFTS, ...GENERIC].map((l) => l.key);
const byKey = new Map([...LIFTS, ...GENERIC].map((l) => [l.key, l]));

// ---------- The owner's numbers ----------
const saved = (ctx) => { try { return JSON.parse(ctx.db.get(`SELECT value FROM settings WHERE key = 'lift_references'`)?.value ?? '{}') ?? {}; } catch { return {}; } };
// A lift with the owner's bands over the starting ones.
export function specFor(ctx, key, refs = saved(ctx)) {
  const base = byKey.get(key);
  if (!base) return null;
  const mine = refs[key] ?? {};
  return { ...base, checks: base.checks.map((ch) => (mine[ch.key] ? { ...ch, target: mine[ch.key].target ?? ch.target, borderline: mine[ch.key].borderline ?? ch.borderline, customized: true } : ch)) };
}
const unitOf = (ch) => ch.unit ?? MEASURES[ch.measure]?.unit ?? REP_MEASURES[ch.measure]?.unit ?? '';
// The library as the screens read it: every lift with how to film it, phases, what to look for, checks with their
// sources, and whether the owner changed a band; the exercise library entry with the same name, if there is one.
export function library(ctx) {
  const refs = saved(ctx);
  const names = new Map(ctx.db.all('SELECT id, name FROM exercises').map((e) => [norm(e.name), e.id]));
  return {
    // The private clips bucket is set up, so Mobile Coach keeps the video with the athlete's form checks.
    video_ready: store.config().ready,
    lifts: LIFTS.map((l) => {
      const s = specFor(ctx, l.key, refs);
      return { ...s, exercise_id: names.get(norm(l.name)) ?? null, checks: s.checks.map((ch) => ({ ...ch, unit: unitOf(ch), measure_label: MEASURES[ch.measure]?.label ?? REP_MEASURES[ch.measure]?.label ?? ch.measure })) };
    }),
    general: GENERIC.map((l) => ({ ...l, checks: l.checks.map((ch) => ({ ...ch, unit: unitOf(ch), measure_label: MEASURES[ch.measure]?.label ?? ch.measure })) })),
    // Mobile Coach's drop-down (owner's ask, December 13: "choose their exercise from all the ones we have in the
    // library including the sprint analysis"): every exercise with the lift that grades it, and the sprint tests.
    exercises: ctx.db.all(`SELECT e.id, e.name, e.category, e.movement, e.instructions, e.video_url, e.poster_url, q.transcript AS cue_words, q.audio IS NOT NULL AS cue_audio
      FROM exercises e LEFT JOIN exercise_cues q ON q.exercise_id = e.id ORDER BY e.name COLLATE NOCASE`).map((e) => ({ id: e.id, name: e.name, category: e.category ?? null, movement: e.movement ?? null,
      instructions: e.instructions ? String(e.instructions).slice(0, 800) : null, video_url: e.video_url ?? null, poster_url: e.poster_url ?? null, cue_words: e.cue_words ?? null, cue_audio: !!e.cue_audio, analysis: analysisFor(e.name, e.movement) })),
    sprints: Object.entries(SPRINT_KINDS).map(([key, k]) => ({ key, label: k.label, tip: k.tip, positions: [...k.positions, ...(k.finish ? [] : [])].map((p) => ({ key: p, label: SPRINT_POSITIONS[p].label, hint: SPRINT_POSITIONS[p].hint, look: SPRINT_POSITIONS[p].look, fault: SPRINT_POSITIONS[p].fault, cue: SPRINT_POSITIONS[p].cue })) })),
    groups: [...new Set(LIFTS.map((l) => l.group))],
    measures: MEASURES, rep_measures: REP_MEASURES, sources: SOURCES,
    customized: Object.keys(refs).length > 0,
    accuracy: 'Single-camera pose estimation: about 3 to 6° for hips and knees seen side-on (Bini et al. 2024), more for arms, front views and fast movement; left and right can be mixed up (Menychtas et al. 2023). Distances and speeds are only as good as the scale from the athlete\'s height.'
  };
}
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// body: { references: { lift: { check: { target: [lo, hi], borderline: [lo, hi] } } } } or { reset: true }.
export function saveReferences(ctx, body = {}) {
  if (body.reset) { ctx.db.run(`DELETE FROM settings WHERE key = 'lift_references'`); return library(ctx); }
  const given = body.references;
  if (!given || typeof given !== 'object') throw badRequest('Send references: { lift: { check: { target: [low, high], borderline: [low, high] } } }, or reset: true.');
  const next = saved(ctx);
  const band = (x, where) => {
    if (!Array.isArray(x) || x.length !== 2) throw badRequest(`${where}: give [low, high] (null for an open end).`);
    const [lo, hi] = x.map((n) => (n === null || n === '' ? null : Number(n)));
    if ((lo !== null && !Number.isFinite(lo)) || (hi !== null && !Number.isFinite(hi)) || (lo === null && hi === null) || (lo !== null && hi !== null && lo > hi) || Math.abs(lo ?? 0) > 1000 || Math.abs(hi ?? 0) > 1000) throw badRequest(`${where}: give [low, high] with low under high (one end may be null).`);
    return [lo === null ? null : Math.round(lo * 100) / 100, hi === null ? null : Math.round(hi * 100) / 100];
  };
  for (const [lift, checks] of Object.entries(given)) {
    const l = byKey.get(lift);
    if (!l) throw badRequest(`${lift} isn't a lift in the library.`);
    for (const [key, b] of Object.entries(checks ?? {})) {
      const ch = l.checks.find((x) => x.key === key);
      if (!ch) throw badRequest(`${l.name}: ${key} isn't one of its checks (${l.checks.map((x) => x.key).join(', ')}).`);
      if (ch.kind === 'info') throw badRequest(`${l.name}, ${ch.label}: measured only, it has no band.`);
      const target = band(b?.target ?? ch.target, `${l.name}, ${ch.label}, target`);
      const borderline = b?.borderline === undefined ? (next[lift]?.[key]?.borderline ?? ch.borderline) : b.borderline === null ? null : band(b.borderline, `${l.name}, ${ch.label}, borderline`);
      if (borderline && ((borderline[0] !== null && target[0] !== null && borderline[0] > target[0]) || (borderline[1] !== null && target[1] !== null && borderline[1] < target[1]))) throw badRequest(`${l.name}, ${ch.label}: the borderline band must contain the target band.`);
      next[lift] ??= {};
      next[lift][key] = { target, borderline };
    }
  }
  ctx.db.run(`INSERT INTO settings (key, value) VALUES ('lift_references', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify(next));
  return library(ctx);
}
// Owner: add every lift the exercise library lacks (by name), tagged with its movement, muscles and equipment.
export function addToLibrary(ctx) {
  const have = new Set(ctx.db.all('SELECT name FROM exercises').map((e) => norm(e.name)));
  const added = [];
  for (const l of LIFTS) {
    if (have.has(norm(l.name))) continue;
    const e = programs.createExercise(ctx, { name: l.name, category: l.group === 'Olympic lifts' ? 'Power' : l.group === 'Presses' || l.group === 'Pulls' ? 'Upper body' : 'Lower body', movement: l.movement, muscles: l.muscles, equipment: l.equipment,
      instructions: [l.about, `Setup: ${l.setup}`, `Look for: ${l.look.join('; ')}.`, `Cues: ${l.cues.join('; ')}.`].join('\n') });
    added.push({ id: e.id, name: e.name });
  }
  return { added, count: added.length };
}

// ---------- Saved analyses ----------
const MAX_REPS = 30, MAX_JSON = 120_000;
const num = (x) => (x === null || x === undefined ? null : Number.isFinite(Number(x)) && Math.abs(Number(x)) < 1e6 ? Number(x) : null);
// Only numbers come in, checked against the lift: the reps' values for its checks and measures, moments, a light graph.
function cleanMeasured(spec, body) {
  const m = body.measured;
  if (!m || typeof m !== 'object') throw badRequest('Send measured: what the analysis found (view, reps with their values).');
  if (JSON.stringify(m).length > MAX_JSON) throw badRequest('That analysis is too large to save.');
  const view = v.oneOf(m.view, 'measured.view', ['side', 'front']);
  if (!Array.isArray(m.reps) || m.reps.length < 1 || m.reps.length > MAX_REPS) throw badRequest(`measured.reps: 1 to ${MAX_REPS} reps.`);
  const keys = new Set([...spec.checks.map((ch) => ch.key), ...Object.keys(REP_MEASURES)]);
  const reps = m.reps.map((r, i) => ({ n: i + 1,
    values: Object.fromEntries(Object.entries(r?.values ?? {}).filter(([k]) => keys.has(k)).map(([k, x]) => [k, num(x)])),
    moments: Object.fromEntries(Object.entries(r?.moments ?? {}).filter(([k]) => /^[a-z_]{1,20}$/.test(k)).map(([k, x]) => [k, num(x)]).filter(([, x]) => x !== null)) }));
  const graph = Array.isArray(m.graph) ? m.graph.slice(0, 400).map((p) => (Array.isArray(p) ? [num(p[0]), num(p[1])] : null)).filter((p) => p && p[0] !== null) : [];
  const height = num(m.height_m);
  // Key moments (December 13): each moment's numbers and the joints at that one frame as fractions of the picture.
  const JOINTS = /^(nose|(shoulder|elbow|wrist|hip|knee|ankle|heel|toe)[LR])$/;
  const unit = (x) => { const n = num(x); return n !== null && n >= -0.5 && n <= 1.5 ? n : null; };
  const keyMoments = Array.isArray(m.key_moments) ? m.key_moments.slice(0, 40).map((k) => ({
    rep: Math.max(1, Math.min(MAX_REPS, Math.round(num(k?.rep) ?? 1))), key: /^[a-z_]{1,20}$/.test(k?.key ?? '') ? k.key : 'moment', label: String(k?.label ?? '').slice(0, 60), t: num(k?.t),
    values: Object.fromEntries(Object.entries(k?.values ?? {}).filter(([x]) => x in MEASURES).map(([x, y]) => [x, num(y)]).filter(([, y]) => y !== null)),
    points: k?.points && typeof k.points === 'object' ? Object.fromEntries(Object.entries(k.points).filter(([x, p]) => JOINTS.test(x) && Array.isArray(p)).map(([x, p]) => [x, [unit(p[0]), unit(p[1])]]).filter(([, p]) => p[0] !== null && p[1] !== null)) : null })) : null;
  const aspect = num(m.aspect);
  return { ...(keyMoments ? { key_moments: keyMoments, aspect: aspect && aspect > 0.2 && aspect < 5 ? aspect : null } : {}), ...(m.tracked ? { tracked: true } : {}), view, reps, graph, fps: num(m.fps), frames: num(m.frames), seen: num(m.seen), duration_s: num(m.duration_s), height_m: height && height > 0.8 && height < 2.4 ? height : 1.7, height_assumed: !!m.height_assumed || !(height > 0.8 && height < 2.4),
    camera: m.camera && typeof m.camera === 'object' ? { view: m.camera.view === 'front' ? 'front' : 'side', ratio: num(m.camera.ratio), angled: !!m.camera.angled } : null, side: m.side === 'right' ? 'right' : 'left' };
}
const SELECT = `SELECT a.*, c.name AS client_name, c.athlete_id, c.family_id FROM lift_analyses a JOIN clients c ON c.id = a.client_id`;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
function shape(ctx, row, { full = true, refs = saved(ctx) } = {}) {
  const spec = specFor(ctx, row.lift, refs);
  const measured = parse(row.measured) ?? { reps: [] };
  const rep = spec ? report(spec, measured, { sources: SOURCES }) : null;
  const ex = measured.exercise ?? null;
  const base = { id: row.id, client_id: row.client_id, client_name: row.client_name, athlete_id: row.athlete_id, lift: row.lift, lift_name: ex?.name ?? spec?.name ?? row.lift, exercise: ex, analysed_as: spec?.name ?? row.lift, general: !!spec?.generic, guessed: row.guessed, view: row.view,
    reps: rep?.reps.length ?? 0, average: rep?.average ?? null, scores: rep?.tiles.scores ?? [], fix: rep?.tiles.fix ?? 0, borderline: rep?.tiles.borderline ?? 0, mean_v: rep?.tiles.mean_v ?? null,
    title: row.title, note: row.note, by_kind: row.by_kind, by_name: row.by_name, review_note: row.review_note, reviewed_by_name: row.reviewed_by_name, reviewed_at: row.reviewed_at, seen_at: row.seen_at, created_at: row.created_at,
    video: videoOf(ctx, measured) };
  return full ? { ...base, report: rep, measured: { view: measured.view, camera: measured.camera, fps: measured.fps, frames: measured.frames, seen: measured.seen, duration_s: measured.duration_s, height_m: measured.height_m, height_assumed: measured.height_assumed, graph: measured.graph ?? [], reps: measured.reps, key_moments: measured.key_moments ?? [], aspect: measured.aspect ?? null }, moments: spec?.moments ?? [] } : base;
}
// ---------- The video (owner's ask, December 13: "every time someone analyses a video, store it to the same account as
// the lifts from inside the workout programs") ----------
// The clip goes where a form check from a workout goes: a form_checks row on the athlete (exercise, "Mobile Coach" as
// where it came from, the label as its note) with the clip in the private clips bucket under form-checks/<client>/, sent
// from the phone with the same one-time signed address. So it sits in the athlete's Form checks beside the clips from
// their workouts, on the client page and in the family's account, plays from the same short-lived links, is kept
// form_check_keep_days and then removed by the daily job, and goes with the family. The analysis points at it
// (measured.video.form_check_id; no schema change). An athlete's or parent's clip is 'sent' (the coach sees it on Today
// like any form check and a coach's note on either answers both); a coach's own clip is filed as answered by them.
export const VIDEO_SOURCE = 'Mobile Coach', VIDEO_MAX_SECONDS = 120;
const keepDays = (ctx) => Math.min(365, Math.max(30, Number(getSetting(ctx, 'form_check_keep_days')) || 90));
function videoOf(ctx, measured) {
  const id = measured?.video?.form_check_id;
  if (!id) return null;
  const fc = ctx.db.get('SELECT id, status, bytes, duration_s, sent_at, expires_at FROM form_checks WHERE id = ?', id);
  if (!fc || fc.status === 'uploading') return null;
  return { form_check_id: fc.id, bytes: fc.bytes, duration_s: fc.duration_s, sent_at: fc.sent_at, expires_at: fc.expires_at, days_left: Math.max(0, Math.ceil((Date.parse(fc.expires_at) - Date.parse(ctx.now())) / 86400000)) };
}
const setVideo = (ctx, id, formCheckId) => ctx.db.run(`UPDATE lift_analyses SET measured = json_set(measured, '$.video', json(?)) WHERE id = ?`, JSON.stringify(formCheckId ? { form_check_id: formCheckId } : null), id);
// Step 1 (after the analysis is saved): what's about to be sent; answers a one-time address to PUT the clip to.
export function startVideo(ctx, id, body = {}, by, scope = {}) {
  store.needReady();
  const row = rowFor(ctx, id, scope);
  const client = ctx.db.get('SELECT * FROM clients WHERE id = ?', row.client_id);
  if (client.archived_at) throw conflict('This profile is archived, so videos can\'t be added to it.');
  const measured = parse(row.measured) ?? {};
  const had = measured.video?.form_check_id ? ctx.db.get('SELECT status FROM form_checks WHERE id = ?', measured.video.form_check_id) : null;
  if (had && had.status !== 'uploading') throw conflict('This analysis already has its video.');
  const contentType = store.typeOf(body.content_type);
  const bytes = v.int(body.bytes, 'bytes', { min: 1, max: store.MAX_BYTES * 4 });
  if (bytes > store.MAX_BYTES) throw badRequest(`That video is ${(bytes / 1024 / 1024).toFixed(0)} MB. Videos are kept up to ${store.MAX_BYTES / 1024 / 1024} MB: trim it to the set, or film at a lower quality.`);
  const duration = body.duration_s === undefined || body.duration_s === null || body.duration_s === '' ? null : Number(body.duration_s);
  if (duration !== null && !(duration >= 0 && duration <= 3600)) throw badRequest('duration_s must be seconds.');
  if (duration !== null && duration > VIDEO_MAX_SECONDS + 1) throw badRequest(`Videos are kept up to ${VIDEO_MAX_SECONDS / 60} minutes: trim it to the set.`);
  if (by.kind !== 'staff') rateLimit(`formcheck:${client.id}`, store.PER_DAY, 24 * 60 * 60000);   // the same ten a day as form checks from a workout
  const spec = specFor(ctx, row.lift);
  const exId = measured.exercise?.id && ctx.db.get('SELECT id FROM exercises WHERE id = ?', measured.exercise.id) ? measured.exercise.id : null;
  const name = measured.exercise?.name ?? spec?.name ?? row.lift;
  const note = by.kind === 'staff' ? null : [row.title, row.note].filter(Boolean).join(' · ').slice(0, 300) || null;   // the list says "<athlete> wrote" before a note
  const fcId = newId('fc'), key = `form-checks/${client.id}/${fcId}.${store.TYPES[contentType]}`;
  const now = ctx.now(), expires = new Date(Date.parse(now) + keepDays(ctx) * 86400000).toISOString();
  ctx.db.run(`INSERT INTO form_checks (id, client_id, exercise_id, exercise_name, workout_title, note, object_key, content_type, bytes, duration_s, status, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?)`, fcId, client.id, exId, String(name).slice(0, 120), VIDEO_SOURCE, note, key, contentType, bytes, duration, now, expires);
  if (had) { const old = measured.video.form_check_id; ctx.db.run(`DELETE FROM form_checks WHERE id = ? AND status = 'uploading'`, old); }
  setVideo(ctx, id, fcId);
  return { id, form_check_id: fcId, upload: store.uploadFor(ctx, key, contentType), max_bytes: store.MAX_BYTES, max_seconds: VIDEO_MAX_SECONDS };
}
// Step 2: the clip is up. Checked (size and type) before anyone sees it, then filed with the athlete's form checks.
export async function finishVideo(ctx, id, by, scope = {}) {
  const row = rowFor(ctx, id, scope);
  const fcId = parse(row.measured)?.video?.form_check_id;
  const fc = fcId ? ctx.db.get('SELECT * FROM form_checks WHERE id = ?', fcId) : null;
  if (!fc) throw notFound('Video');
  if (fc.status !== 'uploading') return get(ctx, id, scope);
  const head = await store.checkObject(ctx, fc.object_key, fc.content_type);
  if (!head.ok) {
    if (head.kind === 'store') throw new HttpError(503, 'storage_unavailable', head.why);
    if (head.kind === 'missing' || head.removed) { ctx.db.run('DELETE FROM form_checks WHERE id = ?', fc.id); setVideo(ctx, id, null); }
    throw badRequest(head.why);
  }
  const now = ctx.now();
  const done = by.kind === 'staff'
    ? ctx.db.run(`UPDATE form_checks SET status = 'answered', sent_at = ?, answered_at = ?, coach_id = ?, coach_name = ?, seen_by_athlete_at = ?, bytes = ?, etag = ? WHERE id = ? AND status = 'uploading'`, now, now, by.userId ?? null, by.name ?? null, now, head.bytes, head.etag, fc.id)
    : ctx.db.run(`UPDATE form_checks SET status = 'sent', sent_at = ?, bytes = ?, etag = ? WHERE id = ? AND status = 'uploading'`, now, head.bytes, head.etag, fc.id);
  if (done.changes === 1 && by.kind !== 'staff') emit(ctx, 'form_check.sent', { form_check_id: fc.id, client_id: row.client_id, client_name: row.client_name, exercise_name: fc.exercise_name, bytes: head.bytes, lift_analysis_id: id });
  return get(ctx, id, scope);
}
export async function playVideo(ctx, id, scope = {}) {
  const row = rowFor(ctx, id, scope);
  const fcId = parse(row.measured)?.video?.form_check_id;
  if (!fcId || !ctx.db.get(`SELECT id FROM form_checks WHERE id = ? AND status != 'uploading'`, fcId)) throw notFound('Video');
  return store.playUrl(ctx, fcId, 'clip');
}

export function save(ctx, client, body = {}, by) {
  if (client.archived_at) throw conflict('This profile is archived, so analyses can\'t be added to it.');
  const lift = v.oneOf(body.lift, 'lift', LIFT_KEYS);
  const spec = specFor(ctx, lift);
  const measured = cleanMeasured(spec, body);
  // The exercise from the library it was filmed as (Mobile Coach's drop-down), kept with the numbers: no schema change.
  if (body.exercise_id) {
    const e = ctx.db.get('SELECT id, name FROM exercises WHERE id = ?', String(body.exercise_id));
    if (!e) throw badRequest('exercise_id isn\'t in the exercise library.');
    measured.exercise = { id: e.id, name: e.name };
  }
  const id = newId('lfa');
  ctx.db.run(`INSERT INTO lift_analyses (id, client_id, lift, guessed, view, measured, title, note, by_kind, by_user, by_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, client.id, lift, v.str(body.guessed, 'guessed', { max: 40, optional: true }), measured.view, JSON.stringify(measured),
    v.str(body.title, 'title', { max: 80, optional: true }), v.str(body.note, 'note', { max: 500, optional: true }), by.kind, by.userId ?? null, by.name ?? null, ctx.now());
  const row = ctx.db.get(`${SELECT} WHERE a.id = ?`, id);
  const out = shape(ctx, row);
  emit(ctx, 'lift_analysis.saved', { lift_analysis_id: id, client_id: client.id, client_name: client.name, lift, reps: out.reps, average: out.average, by: by.kind });
  return out;
}
function rowFor(ctx, id, { clientId = null } = {}) {
  const row = ctx.db.get(`${SELECT} WHERE a.id = ?`, id);
  if (!row || (clientId && row.client_id !== clientId)) throw notFound('Lift analysis');
  return row;
}
export const get = (ctx, id, scope = {}) => shape(ctx, rowFor(ctx, id, scope));
export function list(ctx, { clientId = null, lift = null, limit = 100 } = {}) {
  const where = ['c.archived_at IS NULL'], args = [];
  if (clientId) { where.push('a.client_id = ?'); args.push(clientId); }
  if (lift) { where.push('a.lift = ?'); args.push(v.oneOf(lift, 'lift', LIFT_KEYS)); }
  const refs = saved(ctx);
  return ctx.db.all(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC LIMIT ?`, ...args, Math.min(500, Math.max(1, Number(limit) || 100))).map((r) => shape(ctx, r, { full: false, refs }));
}
// A coach's note on an analysis: saved on it and sent as a coach message (so the usual email goes).
export function review(ctx, id, body = {}, user) {
  const row = rowFor(ctx, id);
  const note = v.str(body.note, 'note', { max: 1500 });
  ctx.db.run('UPDATE lift_analyses SET review_note = ?, reviewed_at = ?, reviewed_by = ?, reviewed_by_name = ?, seen_at = NULL WHERE id = ?', note, ctx.now(), user?.id ?? null, user?.name ?? null, id);
  const a = shape(ctx, rowFor(ctx, id));
  // A coach's note answers the video's form check too (one message, not two).
  const fcId = parse(row.measured)?.video?.form_check_id;
  if (fcId) ctx.db.run(`UPDATE form_checks SET status = 'answered', answered_at = ?, coach_id = ?, coach_name = ?, reply = ?, seen_by_athlete_at = NULL WHERE id = ? AND status != 'uploading'`, ctx.now(), user?.id ?? null, user?.name ?? null, note.slice(0, 1000), fcId);
  sendMessage(ctx, { clientId: row.client_id }, { body: `Lift check, ${a.lift_name.toLowerCase()}${a.average != null ? ` (${a.reps} ${a.reps === 1 ? 'rep' : 'reps'}, average ${a.average}/100)` : ''}: ${note}` }, user);
  emit(ctx, 'lift_analysis.reviewed', { lift_analysis_id: id, client_id: row.client_id, client_name: row.client_name, lift: row.lift, coach_name: user?.name ?? null });
  return a;
}
export function markSeen(ctx, client, id) {
  const row = rowFor(ctx, id, { clientId: client.id });
  if (row.reviewed_at && !row.seen_at) ctx.db.run('UPDATE lift_analyses SET seen_at = ? WHERE id = ?', ctx.now(), id);
  return get(ctx, id, { clientId: client.id });
}
// Removing an analysis removes its video too (the object first, like any form check).
export async function remove(ctx, id, scope = {}) {
  const row = rowFor(ctx, id, scope);
  const fcId = parse(row.measured)?.video?.form_check_id;
  if (fcId && ctx.db.get('SELECT id FROM form_checks WHERE id = ? AND client_id = ?', fcId, row.client_id)) await store.remove(ctx, fcId);
  ctx.db.run('DELETE FROM lift_analyses WHERE id = ?', id);
  return { removed: true };
}
// The family export: what was measured and graded. The video itself is a form check (in the export's form_checks, never a link).
export function forExport(ctx, clientId) {
  return ctx.db.all(`${SELECT} WHERE a.client_id = ? ORDER BY a.created_at`, clientId).map((r) => {
    const a = shape(ctx, r);
    return { lift: a.lift_name, view: a.view, created_at: a.created_at, by: a.by_name, reps: a.reps, scores: a.scores, verdict: a.report?.verdict ?? null, coach_note: a.review_note };
  });
}
