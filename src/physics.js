// Pool physics engine. SI units (m, kg, s, rad). Table frame: x along the
// long rail, y along the short rail, z up. Origin at the corner-pocket point
// where the bottom and left cushion nose lines meet.
//
// Every model and constant is documented, with its source, in PHYSICS.md.
// Short version: the cloth, cue-tip and ball-ball models follow Shepard,
// "Amateur Physics for the Amateur Pool Player" (3rd ed., 1997). Where
// Shepard leaves a quantity open (sliding friction, side-spin decay, squirt,
// cushion response, speed dependence of ball-ball friction) the values come
// from published measurements (Alciatore/Marlow, Han, Mathavan), cited in
// PHYSICS.md.

const IN = 0.0254;
const DEG = Math.PI / 180;

export const DEFAULTS = {
  g: 9.81,
  R: 2.25 * IN / 2,          // ball radius (WPA: 2.25 in diameter)
  m: 0.17,                   // ball mass, 6 oz (Shepard 1.x: 5.5-6.0 oz)
  M: 19 * 0.02835,           // cue mass, 19 oz (Shepard uses Ms/Mb = 3..4)
  eTip: 1.0,                 // Shepard 3.x: elastic tip impact
  endMass: 0.010,            // effective shaft end mass for squirt (Alciatore TP A-31); 10 g = standard shaft, ~10 in pivot
  muS: 0.2,                  // ball-cloth sliding friction (Marlow; Alciatore)
  muR: 0.0103,               // rolling resistance, Shepard's "table speed" 97 => 1/97
  spinDecel: 10.9,           // side-spin decay on cloth, rad/s^2 (Marlow ~10)
  bbModel: 'measured',       // 'shepard' (constant mu, e=1) or 'measured'
  muBBShepard: 0.0556,       // Shepard P1.6 frozen-ball test
  bbA: 9.951e-3, bbB: 0.108, bbC: 1.088, // Alciatore TP A-14 fit to Marlow data
  eBB: 0.95,                 // ball-ball restitution (measured: 0.92-0.98)
  eK: 1.0,                   // cushion restitution scale on the measured e(v) curve (see railE)
  muC: 0.2,                  // cushion friction (Han 2005)
  hC: 0.635 * 2.25 * IN,     // cushion nose height (WPA: 63.5% of ball diameter)
  L: 100 * IN,               // 9 ft table playing area 100 x 50 in
  W: 50 * IN,
  cornerMouth: 4.875 * IN,   // WPA corner mouth 4 7/8 - 5 1/8 in
  sideMouth: 5.375 * IN,     // WPA side mouth 5 3/8 - 5 5/8 in
  cornerAngle: 142,          // WPA facing (mouth) angle, corners
  sideAngle: 104,            // WPA facing angle, sides
  cornerShelf: 1.5 * IN,     // WPA corner shelf 1 - 2.25 in
  sideShelf: 0.375 * IN,     // WPA side shelf 0 - 0.375 in
  cornerJaw: 0.06,           // length of the modelled pocket facing
  sideJaw: 0.05,
  dt: 2e-4,
  throwK: 1,                 // ball-condition multiplier on ball-ball friction
};

// Table conditions. Each preset is a set of physical parameters; see
// PHYSICS.md section 9 for where the numbers come from and how firm they are.
// tableSpeed is Shepard's 1/mu_eff (P1.5): higher is faster.
export const CONDITIONS = {
  fast: { name: 'Fast', desc: 'New tournament worsted cloth', size: 9, tableSpeed: 88, muS: 0.20, eK: 1.0 },
  standard: { name: 'Standard', desc: 'Broken-in worsted cloth', size: 9, tableSpeed: 70, muS: 0.20, eK: 0.97 },
  slow: { name: 'Slow', desc: 'Older cloth on a humid night, tired rails', size: 9, tableSpeed: 56, muS: 0.22, eK: 0.9 },
  bar: { name: 'Bar box', desc: '7 ft coin-op table, napped wool cloth', size: 7, tableSpeed: 46, muS: 0.25, eK: 0.92 },
};

export function applyConditions(base, key) {
  const c = CONDITIONS[key] || CONDITIONS.standard;
  const IN = 0.0254;
  const P = { ...base, muR: 1 / c.tableSpeed, muS: c.muS, eK: c.eK };
  if (c.size === 7) { P.L = 78 * IN; P.W = 39 * IN; } else { P.L = 100 * IN; P.W = 50 * IN; }
  P.cond = key;
  return P;
}

// Cushion restitution vs incident normal speed, from the high-speed-video
// measurements of Mathavan, Jackson & Parkin with Alciatore (Am. J. Phys.
// 77, 2009): rebound = -0.0877 v^2 + 1.131 v - 0.0953 (m/s), over 0.28-3.5
// m/s; below 0.5 m/s they report a slope of about 0.91 (stiff cushion).
// eK scales it for livelier or deader rails.
export function railE(vn, P) {
  const v = Math.abs(vn);
  const e = v < 0.5 ? 0.91 : (-0.0877 * v * v + 1.131 * v - 0.0953) / v;
  return Math.min(0.95, Math.max(0.5, e * (P.eK ?? 1)));
}

// Time for a rolling ball to travel exactly one table length (cushion to
// cushion) and stop: Shepard's lag measure, t = sqrt(2 d / (mu g)).
// Work-based restitution for the Mathavan cushion model. Mathavan et al.
// (2010) fit e = 0.98 for snooker cushions; eK lets a table's rails be livelier or deader.
export function cushionE(v, P) { return Math.min(0.99, 0.98 * (P.eK ?? 1)); }

export function lagTime(P) {
  const d = P.L - 2 * P.R;
  return Math.sqrt(2 * d / (P.muR * P.g));
}

// --- small vector helpers (arrays [x,y,z]) ---
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

// ---------------------------------------------------------------- table
export function buildTable(P = DEFAULTS) {
  const { L, W } = P;
  const pc = P.cornerMouth / Math.SQRT2; // nose distance from corner point along each rail
  const ps = P.sideMouth / 2;
  const segs = [];
  const pockets = [];
  const seg = (a, b, kind) => segs.push({ a, b, kind });

  // Rails (cushion noses)
  seg([pc, 0], [L / 2 - ps, 0], 'rail'); seg([L / 2 + ps, 0], [L - pc, 0], 'rail');
  seg([pc, W], [L / 2 - ps, W], 'rail'); seg([L / 2 + ps, W], [L - pc, W], 'rail');
  seg([0, pc], [0, W - pc], 'rail'); seg([L, pc], [L, W - pc], 'rail');

  // Jaw (facing) from a nose point: rail direction e1 points away from the
  // pocket, n points into the table. Facing angle A is the angle between the
  // cushion nose line and the facing, measured on the playing side.
  const jaw = (N, e1, n, A, len) => {
    const t = (180 - A) * DEG;
    const d = [-e1[0] * Math.cos(t) - n[0] * Math.sin(t), -e1[1] * Math.cos(t) - n[1] * Math.sin(t)];
    const E = [N[0] + d[0] * len, N[1] + d[1] * len];
    seg(N, E, 'jaw');
    return E;
  };

  const corners = [
    { C: [0, 0], ex: [1, 0], ey: [0, 1] },
    { C: [L, 0], ex: [-1, 0], ey: [0, 1] },
    { C: [L, W], ex: [-1, 0], ey: [0, -1] },
    { C: [0, W], ex: [1, 0], ey: [0, -1] },
  ];
  for (const { C, ex, ey } of corners) {
    const N1 = [C[0] + ex[0] * pc, C[1] + ex[1] * pc];
    const N2 = [C[0] + ey[0] * pc, C[1] + ey[1] * pc];
    const E1 = jaw(N1, ex, ey, P.cornerAngle, P.cornerJaw);
    const E2 = jaw(N2, ey, ex, P.cornerAngle, P.cornerJaw);
    const u = [(ex[0] + ey[0]) / Math.SQRT2, (ex[1] + ey[1]) / Math.SQRT2]; // into table
    const mouthDepth = pc / Math.SQRT2;
    const capDepth = mouthDepth - P.cornerShelf; // slate edge, measured from C along u
    pockets.push({
      kind: 'corner', C, u, noses: [N1, N2], jawEnds: [E1, E2],
      mouth: [(N1[0] + N2[0]) / 2, (N1[1] + N2[1]) / 2],
      capDepth,
      // drawn hole: its front edge sits on the slate edge (the back of the
      // shelf), so it never cuts into the shelf or the playing surface
      hole: { c: [C[0] + u[0] * (capDepth - 0.068), C[1] + u[1] * (capDepth - 0.068)], r: 0.068 },
      captured: (p) => (p[0] - C[0]) * u[0] + (p[1] - C[1]) * u[1] < capDepth,
    });
  }
  const sides = [
    { S: [L / 2, 0], n: [0, 1] },
    { S: [L / 2, W], n: [0, -1] },
  ];
  for (const { S, n } of sides) {
    const e = [1, 0];
    const Np = [S[0] + ps, S[1]], Nm = [S[0] - ps, S[1]];
    const Ep = jaw(Np, e, n, P.sideAngle, P.sideJaw);
    const Em = jaw(Nm, [-1, 0], n, P.sideAngle, P.sideJaw);
    const capDepth = -P.sideShelf - 0.4 * P.R;
    pockets.push({
      kind: 'side', C: S, u: n, noses: [Nm, Np], jawEnds: [Em, Ep], mouth: S,
      capDepth,
      // drawn hole: front edge on the slate edge, sideShelf behind the mouth
      // line (it used to reach 2.6 cm into the cloth)
      hole: { c: [S[0] - n[0] * (P.sideShelf + 0.066), S[1] - n[1] * (P.sideShelf + 0.066)], r: 0.066 },
      captured: (p) => (p[0] - S[0]) * n[0] + (p[1] - S[1]) * n[1] < capDepth,
    });
  }
  // Order pockets for display: 0 BL, 1 BR, 2 TR, 3 TL, 4 bottom side, 5 top side
  return { L, W, segs, pockets, P };
}

// ---------------------------------------------------------------- balls
export function makeBall(id, x, y) {
  return { id, p: [x, y], v: [0, 0], w: [0, 0, 0], q: [1, 0, 0, 0], state: 'stationary', pocket: -1 };
}

// Cue strike. theta: cue direction (rad, in table plane). a, b: tip offset
// from the cue axis through the ball centre, as fractions of R (a > 0 is
// right english, b > 0 is above centre). V0: cue stick speed (m/s).
// el: cue elevation (rad). Returns diagnostics.
export function strike(ball, { theta, a, b, V0, el = 0 }, P = DEFAULTS) {
  const { R, m, M } = P;
  const I = 0.4 * m * R * R;
  const d = [Math.cos(theta) * Math.cos(el), Math.sin(theta) * Math.cos(el), -Math.sin(el)];
  const right = [Math.sin(theta), -Math.cos(theta), 0];
  const upp = [Math.cos(theta) * Math.sin(el), Math.sin(theta) * Math.sin(el), Math.cos(el)];
  const c = Math.sqrt(Math.max(0, 1 - a * a - b * b));
  const r = [0, 1, 2].map((k) => R * (a * right[k] + b * upp[k] - c * d[k]));
  const rxd = cross(r, d);
  // Shepard 3.x generalised to an arbitrary contact point: effective inverse
  // mass of the ball along the cue axis is 1/m + |r x d|^2 / I.
  const K = 1 / m + dot(rxd, rxd) / I;
  const J = (1 + P.eTip) * V0 / (1 / M + K);
  const Jv = d.map((x) => x * J);
  let w = cross(r, Jv).map((x) => x / I);
  // Counterfactual switch (shot report only): no swerve. Swerve comes from the
  // spin component about the horizontal line of travel, which an elevated cue
  // adds; removing it leaves speed, follow/draw and side spin unchanged.
  if (P.noSwerve) {
    const h = [Math.cos(theta), Math.sin(theta), 0];
    const k = dot(w, h);
    w = w.map((x, i) => x - k * h[i]);
  }
  let vx = Jv[0] / m, vy = Jv[1] / m; // vertical component is taken by the slate
  // Squirt (cue-ball deflection), Alciatore TP A-31 end-mass model.
  const x = a;
  const sq = P.noSquirt ? 0 : Math.atan((2.5 * x * Math.sqrt(Math.max(0, 1 - x * x))) /
    (1 + m / P.endMass + 2.5 * (1 - x * x)));
  const cs = Math.cos(sq), sn = Math.sin(sq);
  [vx, vy] = [vx * cs - vy * sn, vx * sn + vy * cs];
  ball.v = [vx, vy];
  ball.w = w;
  ball.state = 'sliding';
  return { speed: Math.hypot(vx, vy), squirtDeg: sq / DEG, w };
}

// ---------------------------------------------------------------- motion on cloth
function slip(b, R) {
  return [b.v[0] - R * b.w[1], b.v[1] + R * b.w[0]];
}

function clothStep(b, dt, P) {
  const { R, g, muS, muR, spinDecel } = P;
  const v0x = b.v[0], v0y = b.v[1];
  let tLeft = dt;
  const u = slip(b, R);
  const us = Math.hypot(u[0], u[1]);
  if (us > 1e-7) {
    // Sliding (Shepard 2.x): dV/dt = -mu g u_hat, dw = (5 mu g / 2R) (z x u_hat)
    const rate = 3.5 * muS * g; // |u| decays at (7/2) mu g
    const ts = Math.min(tLeft, us / rate);
    const ux = u[0] / us, uy = u[1] / us;
    b.v[0] -= muS * g * ux * ts; b.v[1] -= muS * g * uy * ts;
    const k = 2.5 * muS * g / R * ts;
    b.w[0] -= k * uy; b.w[1] += k * ux;
    tLeft -= ts;
    if (tLeft > 0) { // reached natural roll this step: lock exactly
      b.w[0] = -b.v[1] / R; b.w[1] = b.v[0] / R;
    }
  }
  if (tLeft > 0) {
    const s = Math.hypot(b.v[0], b.v[1]);
    if (s > 0) {
      // Rolling (Shepard 2.x): dV/dt = -mu_eff g
      const ns = Math.max(0, s - muR * g * tLeft);
      b.v[0] *= ns / s; b.v[1] *= ns / s;
    }
    b.w[0] = -b.v[1] / R; b.w[1] = b.v[0] / R;
  }
  // Side spin decays by spinning friction (Shepard treats it as constant;
  // measured decay ~10 rad/s^2).
  const wz = b.w[2];
  b.w[2] = Math.sign(wz) * Math.max(0, Math.abs(wz) - spinDecel * dt);

  b.p[0] += 0.5 * (v0x + b.v[0]) * dt;
  b.p[1] += 0.5 * (v0y + b.v[1]) * dt;

  const sp = Math.hypot(b.v[0], b.v[1]);
  const usNow = Math.hypot(...slip(b, R));
  if (sp < 1e-4 && usNow < 1e-4) {
    b.v = [0, 0]; b.w[0] = 0; b.w[1] = 0;
    b.state = Math.abs(b.w[2]) > 1e-3 ? 'spinning' : 'stationary';
  } else {
    b.state = usNow > 1e-7 ? 'sliding' : 'rolling';
  }
}

// Integrate orientation quaternion q (w,x,y,z) by angular velocity w over dt.
function rotate(b, dt) {
  const [wx, wy, wz] = b.w;
  const ang = Math.hypot(wx, wy, wz) * dt;
  if (ang < 1e-12) return;
  const s = Math.sin(ang / 2) / (ang / dt), c = Math.cos(ang / 2);
  const dq = [c, wx * s, wy * s, wz * s];
  const q = b.q;
  b.q = [
    dq[0] * q[0] - dq[1] * q[1] - dq[2] * q[2] - dq[3] * q[3],
    dq[0] * q[1] + dq[1] * q[0] + dq[2] * q[3] - dq[3] * q[2],
    dq[0] * q[2] - dq[1] * q[3] + dq[2] * q[0] + dq[3] * q[1],
    dq[0] * q[3] + dq[1] * q[2] - dq[2] * q[1] + dq[3] * q[0],
  ];
  const n = Math.hypot(...b.q);
  b.q = b.q.map((x) => x / n);
}

// ---------------------------------------------------------------- collisions
export function bbFriction(vrel, P) {
  const mu = P.bbModel === 'shepard' ? P.muBBShepard : P.bbA + P.bbB * Math.exp(-P.bbC * vrel);
  return mu * (P.throwK ?? 1);
}

// Ball-ball impulse with friction (Shepard 4.x; stick limit as Alciatore TP A-14).
export function resolveBallBall(b1, b2, P) {
  const { R, m } = P;
  const I = 0.4 * m * R * R;
  const dx = b2.p[0] - b1.p[0], dy = b2.p[1] - b1.p[1];
  const dist = Math.hypot(dx, dy);
  const n = [dx / dist, dy / dist, 0];
  const vn = (b1.v[0] - b2.v[0]) * n[0] + (b1.v[1] - b2.v[1]) * n[1];
  if (vn <= 0) return null;
  const e = P.bbModel === 'shepard' ? 1 : P.eBB;
  const Jn = 0.5 * (1 + e) * m * vn;
  // Contact-point velocities (3D)
  const r1 = n.map((x) => x * R), r2 = n.map((x) => -x * R);
  const c1 = [b1.v[0], b1.v[1], 0].map((x, k) => x + cross(b1.w, r1)[k]);
  const c2 = [b2.v[0], b2.v[1], 0].map((x, k) => x + cross(b2.w, r2)[k]);
  const rel = c1.map((x, k) => x - c2[k]);
  const reln = dot(rel, n);
  const relt = rel.map((x, k) => x - reln * n[k]);
  const s = len(relt);
  // Alciatore's fit uses the relative sliding speed at the contact point.
  const mu = bbFriction(s, P);
  let Jt = 0, t = [0, 0, 0];
  if (s > 1e-9) {
    t = relt.map((x) => x / s);
    // Slip at the contact changes by 7/m per unit tangential impulse
    // (1/m + R^2/I for each ball); friction cannot reverse the slip.
    Jt = Math.min(mu * Jn, s * m / 7);
  }
  const P1 = [-Jn * n[0] - Jt * t[0], -Jn * n[1] - Jt * t[1], -Jt * t[2]];
  const P2 = P1.map((x) => -x);
  b1.v[0] += P1[0] / m; b1.v[1] += P1[1] / m;
  b2.v[0] += P2[0] / m; b2.v[1] += P2[1] / m;
  const dw1 = cross(r1, P1), dw2 = cross(r2, P2);
  for (let k = 0; k < 3; k++) { b1.w[k] += dw1[k] / I; b2.w[k] += dw2[k] / I; }
  b1.state = b2.state = 'sliding';
  const throwDeg = Math.atan2(Jt * Math.hypot(t[0], t[1]), Jn) / DEG;
  return { Jn, Jt, mu, throwDeg, stuck: Jt < mu * Jn - 1e-12 };
}

// Cushion / jaw impact: Mathavan, Jackson & Parkin (Physica D 239, 2010),
// "A theoretical analysis of billiard ball dynamics under cushion impacts",
// validated against high-speed video. The ball touches the cushion nose at
// height hC (contact angle sin(th) = (hC - R)/R) AND the cloth at the same
// time; both contacts slide with friction (muW at the cushion, muS at the
// cloth) while the normal impulse is integrated in small steps through
// compression and then restitution (work-based, coefficient eW). The cloth
// contact is what makes a rolling ball lose about half its speed coming off a
// square rail hit. Integration follows the pooltool port of the paper.
export function resolveCushion(b, nx, ny, P) {
  const { R, m, hC } = P;
  const vn = b.v[0] * nx + b.v[1] * ny;
  if (vn >= 0) return null;
  // Local frame: y into the cushion, z up, x = y cross z.
  const yx = -nx, yy = -ny, xx = -ny, xy = nx;
  let vx = b.v[0] * xx + b.v[1] * xy, vy = b.v[0] * yx + b.v[1] * yy;
  let wx = b.w[0] * xx + b.w[1] * xy, wy = b.w[0] * yx + b.w[1] * yy, wz = b.w[2];
  const sT = (hC - R) / R, cT = Math.sqrt(1 - sT * sT);
  const muW = P.muW ?? 0.14, muS = P.muSc ?? P.muS ?? 0.2;
  const eW = cushionE(-vn, P);
  const f = 5 / (2 * m * R);
  const step = (dp) => {
    const sxI = vx + wy * R * sT - wz * R * cT, syI = -vy * sT + wx * R;
    const sxC = vx - wy * R, syC = vy + wx * R;
    const aI = Math.atan2(syI, sxI), aC = Math.atan2(syC, sxC);
    const cI = Math.cos(aI), sI = Math.sin(aI), cC = Math.cos(aC), sC = Math.sin(aC);
    // the cloth contact only slides if it is slipping; a rolling contact with
    // ~zero slip gets no friction (avoids chatter from an undefined angle)
    const kC = Math.hypot(sxC, syC) > 1e-6 ? 1 : 0, kI = Math.hypot(sxI, syI) > 1e-6 ? 1 : 0;
    const Nz = sT + muW * kI * sI * cT; // table normal impulse per unit dp
    vx -= (muW * kI * cI + muS * kC * cC * Nz) * dp / m;
    vy -= (cT - muW * kI * sT * sI + muS * kC * sC * Nz) * dp / m;
    wx += -f * (muW * kI * sI + muS * kC * sC * Nz) * dp;
    wy += -f * (muW * kI * cI * sT - muS * kC * cC * Nz) * dp;
    wz += f * (muW * kI * cI * cT) * dp;
  };
  const N = 600;
  let dp = Math.max(m * vy / N, 1e-7), W = 0, guard = 0;
  while (vy > 0 && guard++ < 20 * N) { const w = dp * Math.abs(vy) * cT; step(dp); W += w; }
  const target = eW * eW * W;
  let Wr = 0; guard = 0;
  while (Wr < target && guard++ < 20 * N) {
    const w = dp * Math.abs(vy) * cT;
    if (Wr + w > target) { const d2 = (target - Wr) / Math.max(1e-12, Math.abs(vy) * cT); step(d2); break; }
    step(dp); Wr += w;
  }
  b.v[0] = vx * xx + vy * yx; b.v[1] = vx * xy + vy * yy;
  b.w[0] = wx * xx + wy * yx; b.w[1] = wx * xy + wy * yy; b.w[2] = wz;
  b.state = 'sliding';
  return { vn };
}

function closestOnSeg(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  let t = ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / (abx * abx + aby * aby);
  t = Math.max(0, Math.min(1, t));
  return [a[0] + abx * t, a[1] + aby * t];
}

// ---------------------------------------------------------------- simulation
// Runs until everything stops. opts.record: frame interval (s) or 0.
// opts.stopWhen(ball, pocketIndex): early exit predicate on pocketing.
export function simulate(table, balls, opts = {}) {
  const P = table.P;
  const { R } = P;
  const dt = opts.dt || P.dt;
  const tMax = opts.tMax || 25;
  const rec = opts.record || 0;
  const frames = [];
  const events = [];
  let t = 0, nextRec = 0;
  const snap = () => frames.push({ t, b: balls.map((b) => ({ p: [...b.p], q: [...b.q], s: b.state, pk: b.pocket })) });
  if (rec) snap();
  const live = () => balls.filter((b) => b.state !== 'pocketed');
  while (t < tMax) {
    const L = live();
    const moving = L.some((b) => b.state === 'sliding' || b.state === 'rolling');
    const spinning = L.some((b) => b.state === 'spinning');
    if (!moving && !spinning) break;
    for (const b of L) {
      if (b.state === 'stationary') continue;
      if (b.state === 'spinning') {
        const wz = b.w[2];
        b.w[2] = Math.sign(wz) * Math.max(0, Math.abs(wz) - P.spinDecel * dt);
        if (b.w[2] === 0) b.state = 'stationary';
      } else clothStep(b, dt, P);
      rotate(b, dt);
    }
    // Ball-ball contacts: rewind to exact touch, resolve, replay remainder.
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const b1 = L[i], b2 = L[j];
      const dx = b2.p[0] - b1.p[0], dy = b2.p[1] - b1.p[1];
      const d2 = dx * dx + dy * dy;
      if (d2 >= 4 * R * R) continue;
      const rvx = b2.v[0] - b1.v[0], rvy = b2.v[1] - b1.v[1];
      if (dx * rvx + dy * rvy >= 0) continue;
      // solve |d - rv*tb| = 2R for back-time tb >= 0
      const A = rvx * rvx + rvy * rvy, B = -2 * (dx * rvx + dy * rvy), Cc = d2 - 4 * R * R;
      let tb = A > 0 ? (-B + Math.sqrt(Math.max(0, B * B - 4 * A * Cc))) / (2 * A) : 0;
      tb = Math.max(0, Math.min(dt, tb));
      // move back
      for (const b of [b1, b2]) { b.p[0] -= b.v[0] * tb; b.p[1] -= b.v[1] * tb; }
      // Cue ball spin state at contact, along its direction of travel:
      // R*w_fwd / |v| = 1 natural roll, 0 stun, < 0 draw.
      const sp1 = Math.hypot(b1.v[0], b1.v[1]);
      const roll1 = sp1 > 1e-6 ? R * (b1.w[1] * b1.v[0] - b1.w[0] * b1.v[1]) / (sp1 * sp1) : 0;
      const speed1 = sp1;
      const info = resolveBallBall(b1, b2, P);
      if (info) { info.roll1 = roll1; info.speed1 = speed1; }
      for (const b of [b1, b2]) { b.p[0] += b.v[0] * tb; b.p[1] += b.v[1] * tb; }
      if (info) {
        events.push({ t, type: 'ball', a: b1.id, b: b2.id, p: [...b1.p], q: [...b2.p], ...info });
        if (opts.dropCueAfterHit) for (const b of [b1, b2]) if (b.id === 0) { b.state = 'pocketed'; b.pocket = -3; }
      }
    }
    // Cushions and jaws. All cushion geometry lies on or outside the nose
    // rectangle, so a ball more than R inside it cannot touch anything.
    for (const b of L) {
      if (b.state === 'stationary' || b.state === 'spinning') continue;
      if (b.p[0] > R && b.p[0] < table.L - R && b.p[1] > R && b.p[1] < table.W - R) continue;
      for (const s of table.segs) {
        const c = closestOnSeg(b.p, s.a, s.b);
        const dx = b.p[0] - c[0], dy = b.p[1] - c[1];
        const d = Math.hypot(dx, dy);
        if (d >= R || d === 0) continue;
        const nx = dx / d, ny = dy / d;
        const vn = b.v[0] * nx + b.v[1] * ny;
        if (vn >= 0) continue;
        const tb = Math.min(dt, (R - d) / -vn);
        b.p[0] -= b.v[0] * tb; b.p[1] -= b.v[1] * tb;
        const info = resolveCushion(b, nx, ny, P);
        b.p[0] += b.v[0] * tb; b.p[1] += b.v[1] * tb;
        if (info) {
          events.push({ t, type: s.kind, id: b.id, p: [...b.p], vn: info.vn });
          if (opts.stopOnRail && opts.stopOnRail(b, s)) return { frames, events, t, stopped: 'rail' };
        }
      }
    }
    t += dt;
    // Pockets
    for (const b of L) {
      for (let k = 0; k < table.pockets.length; k++) {
        if (table.pockets[k].captured(b.p)) {
          b.state = 'pocketed'; b.pocket = k; b.tPocket = t;
          b.vPocket = [...b.v];
          events.push({ t, type: 'pocket', id: b.id, pocket: k });
          if (opts.stopWhen && opts.stopWhen(b, k)) {
            if (rec) snap();
            return { frames, events, t, stopped: true };
          }
          break;
        }
      }
      // escaped the table entirely (should not happen with closed geometry)
      if (b.state !== 'pocketed' && (b.p[0] < -0.2 || b.p[0] > table.L + 0.2 || b.p[1] < -0.2 || b.p[1] > table.W + 0.2)) {
        b.state = 'pocketed'; b.pocket = -2; events.push({ t, type: 'offtable', id: b.id });
      }
    }
    if (rec && t >= nextRec) { snap(); nextRec += rec; }
  }
  if (rec) snap();
  return { frames, events, t };
}

// Shaft squirt: effective end mass, set from natural pivot lengths (squirt
// alone, level cue). Ordinary wood shafts: 9-10 in (Dr. Dave's BHE/FHE page;
// Platinum Billiards' table averages about 10 in). Carbon fiber: Dr. Dave
// measured 19 in for his Predator Revo, and a forum test gave 13 in for a
// Cuetec Cynergy; 6 g puts the model at about 16 in, between them.
export const SHAFTS = {
  wood: { name: 'Wood shaft', endMass: 0.010 },
  carbon: { name: 'Carbon-fiber shaft', endMass: 0.006 },
};
export const shaftKey = (k) => (k === 'ld' ? 'carbon' : SHAFTS[k] ? k : 'wood');
export const TIP_R = 0.00895; // dime-radius tip (17.9 mm dome); drawing only

// Ball surface condition: a multiplier on the measured ball-ball friction
// (throwK), set from Alciatore's clean-vs-dirty throw test (Billiards Digest,
// Aug 2014, Table 1: 45° cut, same shot each time). Used, uncleaned balls threw
// 4.9° and balls cleaned with a pool-ball cleaner 3.6°. Our measured-friction
// model gives 4.8° for a slow 45° stun cut at x1.0, so x1.0 = used balls and
// x0.73 = freshly cleaned (3.6°). Above that the data jump to chalk smudges
// (11.6°, cling), beyond this model's no-slip limit (8.3° for that shot), so
// "dirty" is capped at x1.8 (about 8°). Random balls draw uniformly in between.
export const BALL_K = { clean: 0.73, used: 1.0, dirty: 1.8 };
export const ballWord = (k) => (k < 0.87 ? 'clean' : k < 1.3 ? 'used' : 'dirty');
export const ballDirt = (k) => Math.max(0, Math.min(1, (k - BALL_K.clean) / (BALL_K.dirty - BALL_K.clean)));
