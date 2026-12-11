// Shot generation and make-window search. Every answer comes from running
// the full simulation; nothing here decides make/miss geometrically.
import { makeBall, strike, simulate } from './physics.js?v=42a13f7568';

const DEG = Math.PI / 180;

export function rng(seed) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
  // Warm up: xorshift's first outputs from nearby seeds are nearly equal.
  for (let i = 0; i < 8; i++) next();
  return next;
}

// Point the object ball should be sent toward to enter a pocket.
export function pocketTarget(pk, P) {
  if (pk.kind === 'corner') return [pk.C[0] + pk.u[0] * 0.02, pk.C[1] + pk.u[1] * 0.02];
  return [pk.C[0] - pk.u[0] * 0.02, pk.C[1] - pk.u[1] * 0.02];
}

// Run one shot. Returns { made, obPocket, cbPocket, sim }.
export function runShot(table, setup, theta, { record = 0, early = true, dt } = {}) {
  const P = table.P;
  const cb = makeBall(0, setup.cb[0], setup.cb[1]);
  const ob = makeBall(1, setup.ob[0], setup.ob[1]);
  const info = strike(cb, { theta, a: setup.a, b: setup.b, V0: setup.V0, el: setup.el }, P);
  const sim = simulate(table, [cb, ob], {
    record,
    tMax: 20,
    dt,
    stopWhen: early ? (b) => b.id === 1 : null,
    // Fast mode for the window search: the cue ball is dropped once it has
    // hit the object ball, and the run ends when the object ball touches a
    // rail (anything but the pocket facings). The shot that is actually
    // shown is always re-run in full, and that run decides the bet.
    dropCueAfterHit: early,
    stopOnRail: early ? (b, s) => b.id === 1 && s.kind === 'rail' : null,
  });
  return {
    made: ob.pocket === setup.pocket,
    obPocket: ob.pocket,
    cbPocket: cb.pocket,
    hit: sim.events.some((e) => e.type === 'ball'),
    sim, strikeInfo: info,
  };
}

// Find the interval of cue directions around theta0 for which the shot is
// made: outward sweep from theta0 until a make is found, extend to the
// bounding misses, then bisect both edges to ~0.001 deg.
export function makeWindow(table, setup, theta0, span = 5 * DEG, step = 0.12 * DEG) {
  const made = (th) => runShot(table, setup, th).made;
  let hit = null;
  for (let k = 0; k * step <= span && hit === null; k++) {
    for (const sgn of k ? [1, -1] : [1]) {
      const th = theta0 + sgn * k * step;
      if (made(th)) { hit = th; break; }
    }
  }
  if (hit === null) return null;
  let lo = hit, hi = hit, loOut = null, hiOut = null;
  for (let k = 1; k * step <= 2 * span; k++) { const th = hit - k * step; if (made(th)) lo = th; else { loOut = th; break; } }
  for (let k = 1; k * step <= 2 * span; k++) { const th = hit + k * step; if (made(th)) hi = th; else { hiOut = th; break; } }
  if (loOut === null || hiOut === null) return null;
  const bisect = (inTh, outTh) => {
    for (let k = 0; k < 7; k++) {
      const m = (inTh + outTh) / 2;
      if (made(m)) inTh = m; else outTh = m;
    }
    return inTh;
  };
  lo = bisect(lo, loOut);
  hi = bisect(hi, hiOut);
  return { lo, hi, center: (lo + hi) / 2, width: hi - lo };
}

const DIFF = {
  // Aim offsets are set in millimetres of ghost-ball position (cue angle x
  // distance to the ghost ball), which is what a shooter can actually judge.
  // minWin: narrowest make window (mm) a shot may have at this level.
  // Makes sit [min,max] mm inside the nearer edge (capped at the centre),
  // misses sit [min,max] mm outside an edge.
  // dist: cue ball to ghost ball (m); dP: object ball to pocket max (m)
  easy: { min: 5, max: 16, minWin: 7, dist: [0.25, 1.3], dP: 1.3 },
  medium: { min: 2.5, max: 9, minWin: 4, dist: [0.3, 2.1], dP: 1.8 },
  hard: { min: 0.5, max: 4, minWin: 2, dist: [0.3, 2.4], dP: 2.2 },
};

// Generate a random shot whose outcome is close to a coin flip.
export function generateShot(table, rand, opts = {}) {
  const P = table.P;
  const { R, L, W } = P;
  const diff = DIFF[opts.difficulty || 'medium'];
  // Shot type is decided once per shot, not per layout attempt: soft and
  // draw shots need short layouts, which are rejected more or less often
  // than others, so deciding per attempt skewed the mix (draw shots came out
  // about 40% instead of 20%, soft shots about 0%).
  const wantSoft = rand() < 0.2, wantDraw = !wantSoft && rand() < 0.2;
  for (let attempt = 0; attempt < 400; attempt++) {
    const pocket = Math.floor(rand() * 6);
    const pk = table.pockets[pocket];
    const tgt = pocketTarget(pk, P);
    let ob = [0.12 + rand() * (L - 0.24), 0.12 + rand() * (W - 0.24)];
    // About 1 shot in 10 (after the geometry checks): object ball frozen on a rail (0.5 mm off the cushion
    // nose) or a few cm off it, as in real games.
    let onRail = false;
    if (rand() < 0.35) {
      const gap = rand() < 0.6 ? 0.0005 : 0.01 + rand() * 0.04;
      const side = Math.floor(rand() * 4);
      if (side === 0) ob[1] = R + gap; else if (side === 1) ob[1] = W - R - gap;
      else if (side === 2) ob[0] = R + gap; else ob[0] = L - R - gap;
      onRail = true;
    }
    // 1 shot in 5 is a soft shot. Physics allows that only on short
    // layouts: at 0.9 m/s a centre-ball cue ball rolls 0.6 m/s after
    // sliding, and a 30 degree cut then sends the object ball about half a
    // metre. So a soft shot gets a short layout (object ball within 0.4 m
    // of the pocket, cue ball within 0.45 m of it).
    const softShot = wantSoft && attempt < 300;
    const toP = [tgt[0] - ob[0], tgt[1] - ob[1]];
    const dP = Math.hypot(...toP);
    if (dP < 0.2 || dP > (softShot ? Math.min(0.4, diff.dP) : diff.dP)) continue;
    const u = [toP[0] / dP, toP[1] / dP];
    // Reject side-pocket shots from too shallow an angle (they cannot drop).
    if (pk.kind === 'side' && Math.abs(u[0] * pk.u[0] + u[1] * pk.u[1]) < 0.55) continue;
    const ghost = [ob[0] - 2 * R * u[0], ob[1] - 2 * R * u[1]];
    const cut = (rand() * 62) * DEG * (rand() < 0.5 ? -1 : 1);
    // About 16% of shots (20% of the non-soft ones) are deliberate draw shots: low tip, firm, short.
    // Draw wears off quickly under sliding friction (it is gone after
    // roughly 12/7 of the slip distance), so it only survives to the object
    // ball on short, firm shots, as on a real table.
    const drawShot = wantDraw && attempt < 300;
    const dHi = softShot ? Math.min(0.45, diff.dist[1]) : drawShot ? Math.min(0.75, diff.dist[1]) : diff.dist[1];
    const dist = diff.dist[0] + Math.sqrt(rand()) * (dHi - diff.dist[0]); // sqrt: more long shots (many long ones do not fit the table)
    const ang = Math.atan2(u[1], u[0]) + cut;
    const cb = [ghost[0] - dist * Math.cos(ang), ghost[1] - dist * Math.sin(ang)];
    const m = R + 0.03;
    if (cb[0] < m || cb[0] > L - m || cb[1] < m || cb[1] > W - m) continue;
    if (Math.hypot(cb[0] - ob[0], cb[1] - ob[1]) < 4 * R) continue;
    // Cue ball speed first, then the tip position, which a player picks to
    // suit the speed. Speed words are Dr. Dave's: soft under 0.9, medium
    // 0.9-1.9, hard 1.9 m/s and up. vNeed is the least cue ball speed that
    // gets the object ball to the pocket (rolling losses only, 5/7 kept
    // through each slide-to-roll, 15% margin). A soft shot is played at
    // 1.0-1.2 times vNeed ("just enough"); other shots are medium (75%) or
    // hard (25%), raised to 1.15-1.5 times vNeed when that is not enough.
    // Draw shots are medium to medium-firm.
    const muG = P.muR * P.g, cc = Math.max(0.2, Math.cos(cut));
    const vNeed = Math.sqrt((2 * muG * dP * 1.15) / (cc * 5 / 7) ** 2 + 2 * muG * dist) * 7 / 5;
    let vCB = drawShot ? 1.3 + rand() * 0.9
      : softShot ? Math.max(0.45, vNeed * (1 + 0.2 * rand()))
      : rand() < 0.75 ? 0.9 + rand() * 0.7 : 1.9 + rand() * 0.7;
    if (vCB < vNeed) vCB = vNeed * (1.15 + 0.35 * rand());
    if (vCB > 3.6) continue;
    // Tip position (fractions of R; a = side, b = top/bottom), picked
    // separately and scaled with speed, the way a player saves spin for
    // shots where it changes the cue ball's path. t runs 0 to 1 from
    // 0.6 to 2.2 m/s.
    //   top/bottom: 30% centre; else follow (60%) or draw, magnitude
    //     (0.1 + 0.1t) to (0.25 + 0.25t);
    //   side: used on (20 + 40t)% of shots, magnitude 0.05 to (0.2 + 0.3t).
    // Soft shots keep some side spin, since squirt and throw still move the
    // aim. The shares are judgement, not measured play. Kept inside the
    // miscue limit (offset <= 0.5 R).
    const t = Math.max(0, Math.min(1, (vCB - 0.6) / 1.6));
    let a = 0, b = 0;
    if (drawShot) {
      b = -(0.3 + rand() * 0.2);
      a = opts.english !== false ? (rand() - 0.5) * 0.3 : 0;
    } else {
      if (rand() >= 0.3) {
        const lo = 0.1 + 0.1 * t, hi = 0.25 + 0.25 * t;
        b = (lo + rand() * (hi - lo)) * (rand() < 0.6 ? 1 : -1);
      }
      if (opts.english !== false && rand() < 0.2 + 0.4 * t) {
        const hi = 0.2 + 0.3 * t;
        a = (0.05 + rand() * (hi - 0.05)) * (rand() < 0.5 ? 1 : -1);
      }
    }
    { const r = Math.hypot(a, b); if (r > 0.5) { a *= 0.5 / r; b *= 0.5 / r; } }
    let el = (2 + rand() * 4) * DEG; // cue elevation, typical 2-6 degrees
    // If the cue ball is near a rail behind the shot, the butt must clear
    // the rail, so raise the elevation as a player would (this adds swerve).
    {
      const bx = -Math.cos(ang), by = -Math.sin(ang);
      const ds = [];
      if (bx < 0) ds.push(-cb[0] / bx); if (bx > 0) ds.push((L - cb[0]) / bx);
      if (by < 0) ds.push(-cb[1] / by); if (by > 0) ds.push((W - cb[1]) / by);
      const sRail = Math.min(...ds);
      const need = Math.atan((0.06 - R * (1 + b)) / (sRail + 0.05));
      if (need > el) el = need + 1 * DEG;
      if (el > 20 * DEG) continue;
    }
    // Cheap pre-filter before the (expensive) simulated window search: rough
    // geometric estimate of the ghost-ball window from a ~50 mm effective
    // pocket opening. Only used to skip hopeless candidates.
    const estMm = (0.05 * 2 * R / dP / Math.max(0.3, Math.cos(cut))) * 1000;
    if (estMm < 0.5 * diff.minWin) continue;
    // Cheap reach check: will the object ball plausibly get to the pocket?
    // (rolling losses only, with 5/7 lost to slide-to-roll after the hit)
    {
      const muG = P.muR * P.g;
      const vArr2 = (5 / 7 * vCB) ** 2 - 2 * muG * dist;
      if (vArr2 <= 0) continue;
      const vOb = 5 / 7 * Math.sqrt(vArr2) * Math.cos(cut);
      if (vOb * vOb < 2 * muG * dP * 1.15) continue;
    }
    const probe = makeBall(0, 0, 0);
    const V0 = vCB / strike(probe, { theta: 0, a, b, V0: 1, el }, P).speed;
    const setup = { cb, ob, pocket, a, b, V0, el, cut: cut / DEG, drawShot, softShot, onRail, vCB };
    // Cue direction aimed at the ghost ball centre, ignoring squirt/throw/swerve
    const theta0 = Math.atan2(ghost[1] - cb[1], ghost[0] - cb[0]);
    const win = makeWindow(table, setup, theta0);
    if (!win || win.width < 0.05 * DEG) continue;
    const dG = dist; // cue ball to ghost ball
    const winMm = win.width * dG * 1000;
    if (winMm < diff.minWin) continue;
    const half = win.width / 2;
    const makeIt = rand() < 0.5;
    const offMm = diff.min + rand() * (diff.max - diff.min);
    const off = offMm / 1000 / dG;
    let theta;
    if (makeIt) {
      theta = off >= half ? win.center : (rand() < 0.5 ? win.lo + off : win.hi - off);
    } else {
      theta = rand() < 0.5 ? win.lo - off : win.hi + off;
    }
    const outcome = runShot(table, setup, theta, { early: false, record: 1 / 120 });
    if (!outcome.hit) continue; // must at least contact the object ball
    // Which side of the window: towards the OB centre is "thick".
    const thC = Math.atan2(ob[1] - cb[1], ob[0] - cb[0]);
    const errDeg = (theta < win.lo ? theta - win.lo : theta > win.hi ? theta - win.hi : 0) / DEG;
    const edgeNear = Math.abs(theta - win.lo) < Math.abs(theta - win.hi) ? win.lo : win.hi;
    const thickSide = Math.abs(edgeNear - thC) < Math.abs(win.center - thC);
    return {
      setup, theta, theta0, win, outcome,
      aimFromCenterDeg: (theta - win.center) / DEG,
      errDeg, side: thickSide ? 'thick' : 'thin',
      ghostOffsetDeg: (win.center - theta0) / DEG,
    };
  }
  return null;
}
