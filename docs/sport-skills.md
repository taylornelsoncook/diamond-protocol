# Sport skills on Mobile Coach: research brief

Owner's asks, December 14, 2026: add the ideas from a "7 prompts" post (body and equipment tracking, per-sport
numbers, a comparison with amateurs and pros, a coach video, session scoring, a one-page player report) to Mobile
Coach, add a baseball swing, a baseball pitch, a soccer shot and a lacrosse shot (golf, basketball and tennis came from
the post), "research all the most common angles from all of these sports", and "make sure it can dictate the equipment
each athlete is using from the body as well".

Code: `src/services/lifts.js` (`SKILLS`, `SKILL_EXTRAS`, the new `SOURCES`), `public/js/skill-analyze.js`
(`measureSkill`, `sessionOf`, `compareRows`, `strengthsAndFix`), `public/js/skill-ui.js` (the session panel, the
player report, the coach video), `public/js/mobile-coach.js` (the Sport skills group, the equipment marker).
Tests: `test/skill-analyze.test.js`.

## How it works

- The same 13 joint markers as the lifts, tracked through the clip on the device. A skill's "rep" is found at the
  fastest moment of the hand (or the kicking foot): that is contact or release. The front foot landing is the first
  frame after its fastest forward move where it nearly stops. Golf finds the top of the backswing (the highest hands)
  and the takeaway; the jump shot and the serve find the deepest knee bend.
- **The equipment** (bat, club, racket, stick or ball) is one extra point the person taps on the first frame (the
  orange chip). Optical flow follows it on its own and it is **never filled in by the body model**, so it can't be taken
  for a wrist. Its speed and, for a ball, the launch angle are shown as estimates only, never graded: at 30 fps a bat or
  a ball blurs and is often lost. Slow motion (120 or 240 fps) makes them usable.
- Every check is graded on read with the owner's bands (`PATCH /v1/lifts/references`), like the lifts.

## The numbers and where they come from

Knee angles: 180° = straight (the studies give flexion; angle = 180 − flexion).

| Skill | Check | Band (on target) | Youth / amateur | Skilled / pro | Basis |
|---|---|---|---|---|---|
| Baseball swing | Stride length | 40–56% of height | 47% (12–17 y) | 48% (adults) | Escamilla 2009, published |
| | Front knee at landing | 132–155° | 34° bend | 39° bend | Escamilla 2009 |
| | Front knee at contact | 158–180° | 15° bend | 11° bend | Escamilla 2009 |
| | Foot down to contact | 0.15–0.30 s | 0.22 s | 0.21 s | Escamilla 2009 |
| | Head movement | under 8 cm | | | coaching estimate |
| Baseball pitch | Stride length | 75–90% of height | 69–80% | 85% ± 8 | Fleisig 1999 via van Trigt 2018 |
| | Front knee at landing / release | 128–145° / 135–165° | | 43° / 36° bend | Fleisig 1999 |
| | Trunk tilt at release | 25–45° | | 26–36° | Fortenbaugh 2009 |
| | Throwing arm up at landing | 80–100° | | about 90° | Fortenbaugh 2009 |
| Golf swing | Tempo (back : down) | 2.5–3.5 : 1 | | 3 : 1 | Novosel 2004 (Tour Tempo), coaching |
| | Spine tilt at address | 28–48° | | | coaching estimate |
| | Spine kept to impact | change under 10° | | | coaching estimate |
| | Front knee at address | 145–172° | | about 18° bend | Bourgain 2022, small study |
| Basketball jump shot | Knee dip | 95–125° | | 104–110° | Cabarkapa 2021 |
| | Elbow at the set point | 50–75° | | 58–60° (accurate shooters) | Cabarkapa 2021 |
| | Elbow at release | 158–180° | | | coaching estimate |
| | Release height, launch angle | measured only | | 1.37–1.47 × height, 44–50° | Cabarkapa 2021 |
| Tennis serve | Knee at the trophy position | 105–130° | | 64.5° bend | Jacquier-Bret 2024 (meta-analysis) |
| | Trunk tilt at the trophy | 15–35° | | about 25° | Jacquier-Bret 2024 |
| | Elbow at impact | 140–175° | | about 30° bend | Jacquier-Bret 2024 |
| | Arm up at impact | 95–125° | | about 110° | Jacquier-Bret 2024 |
| Soccer shot | Plant knee at contact | 135–160° | | | coaching estimate |
| | Kicking knee at contact | 140–180° | | | coaching estimate |
| | Trunk lean at contact | 0–20° | | | coaching estimate |
| | Foot / ball speed | measured only | foot 13.6, ball 15–22 m/s | ball 28–32 m/s | Kellis 2007, Kapidžić 2014 |
| Lacrosse shot | Front knee at release | 140–168° | 154° | 154° | Vincent 2015 |
| | Trunk tilt at release | 8–30° | | 8–23° | Vincent 2015 |
| | Ball speed | measured only | 112 km/h | 138 km/h | Vincent 2015 |

"Coaching estimate" means no study we could find gives the number for that age and level: it is a reasonable starting
band for the owner to replace. The comparison table on the screen says which rows are estimates.

## Accuracy (confidence)

- Hip and knee angles side-on: about 3–6° (Bini et al. 2024), worse for arms, front views and fast motion. **High
  confidence** the knee and trunk numbers are usable; **medium** for the throwing arm; **low** for anything at normal
  frame rate in the fraction of a second around contact.
- Distances come from the athlete's height (1.70 m assumed when none is typed, ±12%).
- Equipment speed: **low confidence** without slow motion. Never graded.

## Decisions and what wasn't built

- **No "which famous player are you like"** (prompt 3): real people's names beside minors' numbers from one phone video
  would be guesswork and invites name and likeness problems.
- **Made or missed** is tapped by the person on each rep (the app can't see the hoop or the strike zone).
- **The coach video** (prompt 4) is recorded in the browser from a canvas (1080 × 1350, MP4 where the browser makes it,
  else WebM), in real time, never on the server (Render would choke on video encoding). Not every phone supports it;
  the button only shows where it does.
- **The player report** (prompt 6) prints from the browser (Print or save as PDF). Inside the iPhone app printing isn't
  available yet; the report says to open it in Safari.
- **The drills** are coaching staples in plain words (`SKILL_EXTRAS`), not from the studies.
- **$200 a month** (prompt 7) is a business idea, not built: it fits as a premium membership tier or as part of
  licensing the platform to other gyms.

## Sources

- Escamilla RF et al. 2009, Comparison of kinematic and kinetic parameters between youth and adult baseball hitters.
- Fleisig GS et al. 1999, Kinematic and kinetic comparison of baseball pitching among various levels of development;
  summarized in van Trigt B et al. 2018, PMC6026789.
- Fortenbaugh D et al. 2009, Baseball pitching biomechanics in relation to injury risk and performance.
- Bourgain M et al. 2022, golf swing kinematics, PMC9227529.
- Novosel J, Garrity J. 2004, Tour Tempo (coaching book).
- Cabarkapa D et al. 2021, basketball shooting kinematics, PMC8822900.
- Jacquier-Bret J, Gorce P. 2024, tennis serve kinematics meta-analysis, PMC11260724.
- Kellis E, Katis A. 2007, Biomechanical characteristics and determinants of instep soccer kick, PMC3786235.
- Kapidžić A et al. 2014, soccer kick ball speed, PMC4234773.
- Lees A et al. 2010, The biomechanics of kicking in soccer: a review.
- Vincent HK et al. 2015, lacrosse shot biomechanics by skill level, PMC5565205.
