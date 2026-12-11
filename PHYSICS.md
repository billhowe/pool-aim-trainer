# Physics model

The trainer never decides make/miss with geometry. Every shot, and every probe
used to find the make window, is a full time-stepped simulation of the cue
strike, cloth friction, ball-ball collision, cushions and pocket facings. The
engine is `src/physics.js`; `tests/validate.mjs` checks it against the closed
forms below.

The backbone is R. Shepard, *Amateur Physics for the Amateur Pool Player*,
3rd ed. (1997) ([PDF](http://www.sfbilliards.com/Misc/Shepard_apapp.pdf)).
The paper has five sections: 1 equipment, 2 slide and natural roll, 3 cue tip
impact, 4 ball-ball collisions (P4.1–P4.27), and 5 statistics of match play.
It has no treatment of squirt, cushions or pockets, and it mentions masse
only in passing (P3.8). Shepard derives the cloth, cue-tip and ball-ball
relations, but he leaves several quantities open: the sliding friction value,
side-spin decay, squirt, cushions, pockets, and the speed dependence of
ball-ball friction. He notes that last one himself under P4.2: "the throw
angle decreases slightly for very hard shots … due to a slight
speed-dependence of μbb". Those come from published
measurements, each cited below. Every refinement reduces to Shepard's result in
the limit he analyses.

Units are SI. Table frame: x along the long rail, y along the short rail, z up.

## 1. Equipment (Shepard §1, WPA specs)

| Quantity | Value | Source |
|---|---|---|
| Ball radius R | 28.575 mm (2.25 in diameter) | Shepard §1; WPA |
| Ball mass m | 0.170 kg (6 oz) | Shepard §1: 5.5–6.0 oz |
| Moment of inertia I | (2/5) m R² | Shepard §1 |
| Cue mass M | 0.539 kg (19 oz) | Shepard §3 uses M/m = 3–4 |
| Playing area | 100 × 50 in (9 ft table) | WPA |
| Corner mouth / facing angle / shelf | 4.875 in / 142° / 1.5 in | WPA tournament spec (4⅞–5⅛ in, 142°, 1–2¼ in) |
| Side mouth / facing angle / shelf | 5.375 in / 104° / 0.375 in | WPA (5⅜–5⅝ in, 104°, 0–⅜ in) |
| Cushion nose height | 0.635 × 2R | WPA (63.5 % of ball diameter) |

## 2. Ball on cloth (Shepard §2)

Contact-point slip velocity: **u = v + ω × (−R ẑ)** = (vx − Rωy, vy + Rωx).

**Sliding** (|u| > 0): friction −μs m g û.

- dv/dt = −μs g û
- dω/dt = (5 μs g / 2R) (ẑ × û)
- so |u| falls at (7/2) μs g, and the path is Shepard's parabola.

The step is split exactly at the moment u reaches zero, after which the ball
is locked into natural roll. For a stun shot this gives Shepard's
V_NR = (5/7)V₀ + (2/7)Rω₀ (checked: 0.7146 vs 0.7143).

**Rolling**: dv/dt = −μ_eff g v̂ with ω = ẑ × v / R.

**Side spin** ωz is untouched by sliding friction (Shepard), and it decays at
a constant spinDecel.

| Parameter | Value | Source |
|---|---|---|
| μs (sliding, ball–cloth) | 0.20 | Marlow, *The Physics of Pocket Billiards* (1995); the standard value in Alciatore's and pooltool's models |
| μ_eff (rolling) | 0.0103 | Shepard §2 lag example: 97.75 in in 7.00 s → table speed ≈ 97. Checked: 98.0 in in 7.02 s |
| Side-spin decay | 10.9 rad/s² | Marlow; pooltool default u_sp = (10/9)(2/5)R |

## 3. Cue-tip impact (Shepard §3, generalised)

The tip contacts the ball at **r** = R(a·right + b·up′ − c·d), with c = √(1 − a² − b²),
where d is the cue axis (elevated by θe) and a, b are the side and vertical
offsets as fractions of R. Shepard's elastic impact gives the impulse along the
cue axis:

  J = (1 + e_tip) V₀ / (1/M + K),  K = 1/m + |r × d|² / I

and v = J d_horizontal / m, ω = r × J d / I. The slate absorbs the vertical
part of the impulse. For a level cue this is exactly Shepard's
V_b = 2V₀ / (1 + m/M + (5/2)(b/R)²) and Rω/V_b = (5/2)(b/R) (both checked to
1e-9), with natural roll at b = 2R/5 (checked).

**Elevation** tilts ω so that it has a component along the direction of
travel. The cloth-friction law above then produces **swerve** (a curved
path) with no extra model. Checked: maximum english (contact offset R/2) at 1.5 m/s
and 5° gives 36 mm of swerve over 1 m, against about 55 mm of squirt. This
is the known squirt/swerve interplay: Dr. Dave notes that effective squirt
shrinks at slower speeds and longer distances, and that with an elevated cue
swerve "can make effective squirt negative"
([BHE/FHE page](https://www.engr.colostate.edu/~dga/pool/sidespin/bhe-fhe/)).
So on soft shots with a typical 4-6° elevation, the trainer's cue often
needs little net compensation; that is the physics, not a missing squirt.

**Squirt** (cue-ball deflection from side english) is outside the Amateur
Physics paper. It uses the shaft end-mass model that Shepard developed in his
later squirt paper (*Everything You Always Wanted to Know About Cue Ball
Squirt*, 2001), as written up by Alciatore in
[TP A-31](https://billiards.colostate.edu/technical_proofs/new/TP_A-31.pdf).
The model also has an [FAQ page](https://drdavepoolinfo.com/faq/squirt/endmass/):

  tan ψ = (5/2)x√(1−x²) / (1 + m/m_e + (5/2)(1−x²)),  x = a

x is the contact-point offset as a fraction of R. The shaft is a setting,
with end masses set from measured natural pivot lengths (squirt alone):

| Shaft | m_e | Squirt at 13 mm contact offset | Natural pivot length | Butt shift for one tip (13 mm axis offset), back hand 1.07 m behind the tip |
|---|---|---|---|---|
| Wood (default) | 10 g | 2.9° | 10.1 in | 1.7 in |
| Carbon fiber | 6 g | 1.85° | 15.8 in | 1.1 in |

Sources: ordinary shafts 9–9.5 in
([BHE/FHE page](https://www.engr.colostate.edu/~dga/pool/sidespin/bhe-fhe/)),
and Platinum Billiards' robot table spans 7.6–14.1 in, with its "average" shaft
near 10 in ([Dr. Dave's published-data FAQ](https://drdavepoolinfo.com/faq/squirt/published-data/)).
Carbon fiber: Dr. Dave reports 19 in for his Predator Revo, and a forum test
gives 13 in for a Cuetec Cynergy
([AZB thread](https://forums.azbilliards.com/goto/post?id=6441276)); 6 g
sits between them. Wood low-deflection shafts (Predator Z, 314) fall around
12–14 in and are not offered separately. Before 2026-12-08 the trainer used
7.5 g (13 in) for every shot.

**Tip shape.** For a given contact point every tip shape gives the same spin
([Dr. Dave](https://drdavepoolinfo.com/?p=2085)), and the squirt formula is
in terms of the contact point too. Tip shape only changes where the cue axis
must be to reach that contact point: the dome's centre is R + r from the
ball's centre, so the axis offset is (R + r)/R times the contact offset. A
dime radius (8.95 mm) gives ×1.31, a nickel (10.6 mm) ×1.37: at maximum
english the axis sits 18.8 mm versus 19.6 mm off centre, under 1/32 in apart,
matching Patrick Johnson's drawing on that page. The trainer draws a dime
tip, so the cue you see sits where a real cue would. (Before 2026-12-08 the
cue was drawn through the contact point, about 30% too close to centre.)

e_tip = 1 is Shepard's elastic assumption. It only scales the power read-out,
not the aim.

Elevation is 2–6° by default. When the cue ball is near a rail behind the
shot, it is raised until the butt clears the rail, as a player would raise it.

## 4. Ball–ball collision (Shepard §4, P4.2–P4.4, + Alciatore TP A-14)

The normal impulse is Jn = ½(1 + e) m vn along the line of centres.

The tangential friction impulse acts against the contact-point slip velocity
s (a 3-D vector that includes side spin and follow/draw), so its direction is
Shepard's cos Θ. Its magnitude is

  Jt = min(μ Jn, |s| m / 7)

The first term is Shepard's sliding friction. In the slow, small-slip limit
it gives Shepard's throw, tan ε = μ cos Θ. The second term is the gearing
limit: the slip at the contact changes at 7/m per unit impulse
(1/m + R²/I for each ball), so friction stops once the surfaces stop slipping
and cannot reverse the slip. Shepard notes this "locking" qualitatively.
[Alciatore TP A-14](https://billiards.colostate.edu/technical_proofs/new/TP_A-14.pdf)
writes it as the min(…, 1/7) term. The impulse updates both linear and
angular velocity, which gives the object ball its collision-induced spin.

Two settings are available (Settings → Ball-ball physics):

| | μ | e |
|---|---|---|
| **Shepard + measured** (default) | μ(s) = 0.00995 + 0.108 e^(−1.088 s), where s is the contact slip speed in m/s. This is Alciatore's fit to Marlow's data, also in [pooltool](https://pooltool.readthedocs.io/en/latest/_modules/pooltool/physics/resolve/ball_ball/friction.html) | 0.95 |
| **Shepard as published** | 0.0556, from Shepard's own frozen-ball test (§1, P1.6) | 1.0 |

The resulting stun-shot throw in degrees (from `tests/validate.mjs`):

| cut → | 5° | 15° | 30° | 45° | 60° |
|---|---|---|---|---|---|
| measured, 0.5 m/s | 0.73 | 2.25 | 4.84 | 4.77 | 4.42 |
| measured, 1.5 m/s | 0.73 | 2.25 | 3.30 | 2.52 | 2.07 |
| measured, 3.0 m/s | 0.73 | 2.25 | 1.78 | 1.19 | 0.94 |
| Shepard constant μ | 0.72 | 2.19 | 3.18 | 3.18 | 3.18 |

The measured rows match the shape of Alciatore's published throw curves: a
peak near a half-ball hit, and less throw on fast shots and thin cuts.
Shepard's constant μ predicts throw independent of speed, which the
measurements contradict. That is why the measured model is the default.

The engine also reproduces two textbook results. A rolling half-ball hit
deflects the cue ball 33.6° (TP A-4 gives 33.7°). A stun cut separates at 90°
once corrected for e and throw (82.9° vs 83.0° predicted).

## 5. Cushions and pocket facings

These are outside Shepard's scope. They use an impulse model in the style of
Han (2005), "Dynamics in carom and three cushion billiards", *J. Mech. Sci.
Tech.* 19(4). The nose touches the ball at height h = 0.635·2R, above the
centre. Friction (μ_c = 0.2) acts against the slip at that contact point,
with a stick limit computed from the full 3-D effective mass
1/m + |r × t|²/I. Because the contact is above the centre, a rail changes the
ball's spin, not only its speed.

Restitution depends on speed and comes from high-speed video measurements:
Mathavan, Jackson, Parkin & Alciatore,
"[Application of high-speed imaging to determine the dynamics of billiards](https://drdavepoolinfo.com//physics_articles/ajp_09_hsv_article.pdf)",
*Am. J. Phys.* 77 (2009). They fit the rebound speed as
−0.0877 v² + 1.131 v − 0.0953 (m/s, valid for 0.28–3.5 m/s). Below 0.5 m/s
they report e ≈ 0.91. So e is about 0.91 when slow, 0.95 at 1 m/s, 0.91 at
2 m/s and 0.84 at 3 m/s. Each table preset scales this curve by eK.

The same paper measured rolling deceleration of 0.124–0.126 m/s²
(μ_roll ≈ 0.0128, table speed ≈ 78) and sliding μ of 0.18–0.25.

The pocket facings are straight segments at the WPA facing angle. The jaw
points are point contacts, so balls rattle and get rejected by the same
cushion law.

## 6. Pocketing

A ball drops when its centre crosses the slate edge:

- Corner pocket: the WPA shelf depth behind the mouth line, measured along
  the pocket bisector.
- Side pocket: the shelf plus 0.4 R. This approximates the time the ball
  needs to fall below the facing while it overhangs the hole.

The ball counts as made when it drops in the marked pocket, including by a
bank or a kiss. Dropping in any other pocket is a miss.

## 7. Integration

The simulation uses fixed 0.2 ms steps:

- The cloth phase changes (slide to roll, stop) are split exactly within a
  step.
- Ball–ball contacts are rewound to the exact touching time before the
  impulse is applied, so the contact normal has no penetration error. This
  matters because the make windows are only a few millimetres wide.
- Cushion contacts are rewound along the normal.
- Orientation is integrated as a quaternion for display.

## 8. How shots and the make window are built

Each shot is built in six steps:

1. Decide the shot type once per shot: 20 % soft, 16 % draw, the rest
   ordinary. (Deciding per layout attempt skewed the mix, because short
   layouts are rejected at different rates.) Pick a random pocket,
   object-ball spot, cut angle and distance. Soft shots get a short layout
   (object ball within 0.4 m of the pocket, cue ball within 0.45 m of the
   ghost ball), because a soft hit cannot send the object ball far: at
   0.9 m/s a centre-ball cue ball rolls at 0.64 m/s after sliding, and a 30°
   cut then sends the object ball only about half a metre. Draw shots are
   short too (within 0.75 m).
2. Pick the cue-ball speed. vNeed is the least speed that gets the object
   ball to the pocket (rolling losses, 5/7 kept through each slide-to-roll,
   15 % distance margin). Soft shots are played at 1.0–1.2 × vNeed ("just
   enough"); draw shots at 1.3–2.2 m/s; the rest are medium (0.9–1.6 m/s,
   75 %) or hard (1.9–2.6 m/s, 25 %), raised to 1.15–1.5 × vNeed when that is
   not enough. Speed words follow Dr. Dave's
   [categories](https://drdavepoolinfo.com/faq/speed/typical/): soft under
   0.9, medium 0.9–1.9, hard 1.9 m/s and up. Long layouts need medium or
   hard speed, so the realised mix (medium difficulty, standard cloth, 120
   shots) is about 8 % soft, 63 % medium, 28 % hard.
3. Pick the tip position to suit the speed, with side spin and top/bottom
   chosen separately. With t running 0 to 1 from 0.6 to 2.2 m/s:
   top/bottom is centre 30 % of the time, else follow (60 %) or draw of
   (0.1 + 0.1t) to (0.25 + 0.25t) R; side spin is used on (20 + 40t) % of
   shots, 0.05 to (0.2 + 0.3t) R. Draw shots use 0.3–0.5 R below centre and
   up to 0.15 R side. Everything stays within the 0.5 R miscue limit. Soft
   shots keep some side spin because squirt and throw still move the aim.
   These shares are judgement about typical play, not measured data; the
   reason for scaling with speed is that side spin moves the cue ball's
   final position little on slower shots (removing ≥ 0.2 R of side moved it
   a median 4 in at medium speed against 27 in at hard speed, in 200
   simulated shots).
4. Sweep the cue direction outward from the ghost-ball line, running the full
   simulation at each step, until a make is found. Then bisect both edges to
   about 0.001°. Window probes stop early when the object ball hits a rail,
   and they ignore the cue ball after first contact.
5. Place the shot inside the window (a make) or outside it (a miss) by a set
   number of millimetres of ghost-ball position. Difficulty sets that number:
   easy 5–16 mm, medium 2.5–9 mm, hard 0.5–4 mm.
6. Re-run the chosen shot in full, cue ball included. That run decides the
   bet, and it is the run you watch.

### Stroke animation and bridge hand (display only)

The bridge hand shows the stroke length. The stroke accelerates from rest at
a constant 6.5 m/s² (a display choice, not a measurement), so a cue speed V0
needs a stroke of V0²/(2·6.5): about 1 cm at 0.33 m/s (the softest shots),
12 cm at 1.2 m/s and 31 cm at 2.0 m/s (hard draw). Strokes shorter than 2 cm
are drawn as 2 cm. The loop sits 3 cm behind the tip at the end of the
backswing. After impact the cue keeps (M − e·m)/(M + m) of its speed, about
half for a centre hit (Shepard §3 momentum balance), and decelerates evenly
over a 17 cm follow-through, shortened where the tip would hit the cloth.
None of this affects the simulated shot, which starts from the impact.

## 9. Table conditions

Each shot is played on one of four presets (random by default, fixed in
Settings). The overlay names the preset and shows its real parameters.

| Preset | Table speed 1/μ_eff | Lag time, one length | Rail e (scale on measured curve) | Sliding μs | Table |
|---|---|---|---|---|---|
| Fast: new tournament worsted | 88 | 6.7 s | ×1.00 | 0.20 | 9 ft |
| Standard: broken-in worsted | 70 | 6.0 s | ×0.97 | 0.20 | 9 ft |
| Slow: old cloth, humid | 56 | 5.3 s | ×0.90 | 0.22 | 9 ft |
| Bar box: napped wool, 7 ft | 46 | 4.2 s | ×0.92 | 0.25 | 7 ft (78 × 39 in) |

"Table speed" is Shepard's measure (P1.5): 1/μ_eff, where μ_eff g is the
rolling deceleration. "Lag time" is how long a ball takes to roll exactly one
table length and stop: t = √(2d / μ_eff g).

**How firm these numbers are:**
- *Rolling resistance:* the commonly quoted range is μ ≈ 0.005–0.015
  (pooltool's default is 0.01, and Shepard's example table is 1/97). The
  presets span 1/88 to 1/46. They were slowed after play-testing found that
  1/97 felt far too fast, so the slower presets sit beyond the quoted range.
  Treat them as tuned estimates, not measurements of particular cloths.
- *Rail restitution:* the measured curve in section 5 is the base. Dr. Dave
  lists the overall range as 0.6–0.9, and the scales for tired rails are
  estimates.
All four can be changed in `CONDITIONS` in `src/physics.js`. A real table can
be calibrated by timing a one-length lag: μ_eff = 2d / (g t²).

Some faint visual cues go with the presets:

- Napped bar cloth has a fuzzier felt with chalk specks.
- Slow tables have a little chalk dust.
- The cloth colour is random and has no physical effect.

### Ball condition (separate from the table, since 2026-12-10)

Ball cleanliness scales the measured ball-ball friction, and so throw. It is
calibrated to Alciatore's clean-versus-dirty test
([Billiards Digest, Aug 2014](https://billiards.colostate.edu/bd_articles/2014/aug14.pdf),
Table 1, the same 45° cut each time): used, uncleaned balls threw 4.9°, balls
cleaned with a pool-ball cleaner 3.6°, and balls with chalk at the contact
points 11.6° ("cling"). The model gives 4.8° for a slow 45° stun cut at ×1.0,
so:

| Balls | Friction × | Throw, slow 45° stun cut |
|---|---|---|
| Clean (just cleaned) | 0.73 | 3.6° |
| Used (typical) | 1.0 | 4.8° |
| Dirty | 1.8 | 8.3° |

Random (the default) draws uniformly from ×0.73 to ×1.8 for each shot. Chalk
cling at 11.6° is beyond this model: the no-slip limit for that shot is 8.3°,
so cling would need a friction model that can exceed gearing, which nobody has
published. Dirt shows faintly: grime and chalk specks in proportion, and a
duller finish.

Effect on how often throw decides a shot (medium difficulty, 40 shots each):
clean 1, used 3, dirty 8. Median throw 1.2°, 1.5° and 2.5°.

## Pattern report

Every called shot is logged in the browser (localStorage, last 3,000 shots)
with its cut, distance, speed, spin, table and shaft. Each call gets a lean:
thin/left = −1, in = 0, thick/right = +1, lean = truth − call. A positive
lean means you accepted aims that were too thick or rejected good ones as too
thin. A group is listed as a finding when it has at least 8 shots and its
mean lean differs from all other shots by more than 2.5 standard errors (a
stricter bar than 2 because about 20 groups are compared at once).

## What decided the shot (counterfactuals)

After a shot is generated it is re-run four times with the same aim, each with
one change, and the effect "decided" the shot if make/miss flips:

- Throw: ball-ball friction set to zero (no throw, no spin transfer).
- Squirt: cue-ball deflection angle set to zero.
- Swerve: the spin component about the horizontal line of travel removed
  right after the tip impact. That is the component cue elevation adds, and
  the source of swerve (Shepard §2 cloth friction); speed, follow/draw and
  side spin are unchanged.
- Other shaft: the other shaft's end mass (wood 10 g ↔ carbon 6 g).

Effects interact, so two can each decide a shot, or neither alone may. In a
40-shot sample at medium difficulty: squirt decided 12, swerve 5, the other
shaft 5, throw 1 (throw is usually 1–2°, about 1–2 mm of ghost-ball position).
The pattern report compares your call accuracy on shots each effect decided
against the rest (two-proportion test, flagged at 2.5σ).

## Known limitations

- Ball–cloth friction during the cue impact is ignored, and so is the ball's
  hop on an elevated stroke. Alciatore shows both are small below about 20°.
- Throw uses a single impulse for the whole contact. Alciatore's TP A-14 uses
  the same simplification.

### "What mattered" heading (per shot)

After each shot the same aim is re-run with one reasonable change at a time; a name is listed if that change alone flips make/miss:
squirt = side spin ±0.12 R (half a tip), swerve = cue elevation ±4°, throw = balls at the clean (×0.73) or dirty (×1.8) end,
shaft type (shown as "shaft type"; key `deflection`) = the other shaft, whose different end mass changes squirt, power = stroke speed ×0.8 or ×1.2. These are sensitivity tests, unlike the "Decided by" line, which removes an effect entirely.

### Cushions (revised 2026-12-10)

The first cushion model (a single Han-style impulse at the nose, with the speed-dependent e(v) fit from Mathavan et al. 2009) left out the cloth contact during the impact. Its friction at the nose reversed a rolling ball's topspin completely, so a rolling ball came off a square rail hit with *no* speed loss after the skid (2.06 m/s out for 2 m/s in). Balls bounced around far too long.

The cushion is now the Mathavan, Jackson & Parkin (2010) model, *Physica D* 239: the ball touches the nose (height hC, WPA 63.5% of the diameter) and the cloth at once, both contacts slide with friction (cushion μw = 0.14, cloth μ = the table's sliding μ), and the normal impulse is integrated in small steps through compression and a work-based restitution phase (e = 0.98 × the table's rail scale eK). Integration follows the pooltool port of the paper.

Check (tests/validate.mjs): a ball rolling at 1 m/s into a rail square on comes back rolling at 0.55 m/s, against Dr. Dave's "loses about half of its speed after rebound and skid" (drdavepoolinfo.com/?p=2480). A rolling ball into a rail at 45° leaves at about 49° and then bends forward to about 37° as its topspin takes hold.

The cloth itself was checked at the same time: simulated lag times match Shepard's t = sqrt(2d/(μg)) to 0.01 s. The standard preset (table speed 70, 6.0 s lag) is slower than Shepard's worked example (speed 98, 7 s lag).
