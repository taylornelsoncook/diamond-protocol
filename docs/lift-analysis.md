# Lift analysis: research brief

What the lift analysis does, where each number comes from, how sure we are, and what it can't do. Owner request (December 2026): add the features from the evolving.ai post (Claude reading 15 s of gym video with MediaPipe Pose: skeleton, lift recognition, phases, bar height and speed, a score per rep, per-rep checks, a report with "next session: 3 things") to the Sprint tab, and build a library of the main Olympic lifts and gym movements that works like a real coach.

## How it works

1. The video is read **on the phone or computer** by Google's MediaPipe Pose Landmarker (already in `public/vendor/mediapipe/`, the "full" model, up to 30 frames a second, 1,200 frames at most; `sprint-auto.js` `readPoses`). The video never leaves the device. Only the numbers are saved (`lift_analyses.measured`, at most 120 KB).
2. `public/js/lift-analyze.js` (pure, shared by the browser and the server) turns 33 body points a frame into:
   - the view (side or front) and the camera's side,
   - a bar track (the midpoint of the wrists), scaled to metres from the athlete's height (nose to ankle ≈ 0.89 × height; 1.70 m assumed when no height is typed, ±12%; ±5% with a height),
   - reps (hysteresis on the bar height), the phases of each rep, bar speed (mean and peak, m/s), rep timing and velocity loss across the set,
   - the joint angles at the moments that matter (start, knee pass, extension, catch, bottom, lockout...).
3. Each lift in `src/services/lifts.js` lists its checks: which measure, at which moment, the target band, the borderline band and a weight (safety checks count double). A saved analysis is **graded when read** against the owner's bands (setting `lift_references`), so changing a band re-grades every analysis.
4. **Ratings:** on target, borderline, fix, variant (a different version of the lift, e.g. a push press read as a strict press), note. A value within the measuring error of a line is called "borderline, within the measuring error", never a fix.
5. **Score per rep:** 100 − 4 × weight per borderline − 10 × weight per fix. The report gives a verdict, what each rep showed, what works, how it was measured and the three things to work on next session.

## The 25 lifts

Olympic: snatch, power snatch, hang snatch, hang power snatch, clean, power clean, hang clean, hang power clean, push press, push jerk, split jerk.
Upper body: strict press, bench press, bent-over row, pull-up.
Lower body: back squat, front squat, overhead squat, goblet squat, split squat/lunge, deadlift, sumo deadlift, trap bar deadlift, Romanian deadlift, hip thrust.

Each has how to film it (best view), the set-up, what to look for, common faults, cues and its checks. "Add these lifts to the exercise library" (owner) adds any that aren't there yet with their movement, muscles and equipment tags.

## Sources

Every check names its source; "published" means a study measured it, "coaching" means it is the coaching standard or our starting estimate.

- NSCA, *Essentials of Strength Training and Conditioning*, 4th ed. (2016), exercise technique chapter.
- USA Weightlifting, Sports Performance Coach course.
- Harbili & Alptekin 2014, snatch kinematics in adolescent lifters (J Sports Sci Med).
- Garhammer 1985, biomechanical profiles of Olympic weightlifters.
- Soriano et al. 2024, push press, push jerk and split jerk (JSCR).
- Lake, Mundy & Comfort 2014, push press power and impulse (JSCR).
- Schoenfeld 2010, squatting kinematics (JSCR).
- Straub & Powers 2024, biomechanical review of the squat (IJSPT).
- Glassbrook et al. 2017, high-bar versus low-bar squat (JSCR).
- Escamilla et al. 2000, sumo versus conventional deadlift (MSSE).
- Hewett et al. 2005, knee valgus and ACL risk (AJSM).
- Green & Comfort 2007, bench press grip width (SCJ).
- Sánchez-Medina & González-Badillo 2011; Pareja-Blanco et al. 2017: velocity loss as fatigue.
- Bini et al. 2024; Menychtas et al. 2023: how accurate MediaPipe is.

## How sure we are

- **Joint angles seen side-on (hips, knees): medium-high.** About 3 to 6° against marker systems (Bini 2024, with the heavy model; we run the full model, so expect a little more).
- **Arms, front views, fast movement (the turnover of a snatch or clean): medium-low.** Hands blur and the model can swap left and right (Menychtas 2023).
- **Bar speed and distances: medium.** Only as good as the height scale and the wrists standing in for the bar; good for comparing reps and days for the same athlete, not for comparing with a linear transducer.
- **The bands: mostly coaching estimates.** Few studies give a pass/fail line for youth athletes. The owner should check and change them (Mobile Coach → Lift library).
- **Not measured:** the spine's curve (rounding of the lower back) and the bar itself (we follow the wrists). A coach still watches for those.

## Things for the owner and the lawyer

- Analysing videos of minors: processing stays on the device and only numbers are stored, but the consent and the media release should say that athletes' form is analysed by software. Ask the lawyer.
- It's a coaching aid, not a medical or injury assessment. The app says so.
