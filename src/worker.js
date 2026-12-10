// Generates shots off the main thread.
import { DEFAULTS, buildTable, applyConditions, SHAFTS, shaftKey, BALL_K } from './physics.js?v=68207cac52';
import { generateShot, makeWindow, runShot, pocketTarget, rng } from './shots.js?v=68207cac52';

const DEG = Math.PI / 180;

// Which effects decided the shot: re-run it with the same aim and one effect
// switched off (throw: no ball-ball friction; squirt: no cue-ball deflection;
// swerve: no spin about the line of travel), and with the other shaft. An
// effect "mattered" if the make/miss result changes.
function effects(P, shot, shaft) {
  const other = shaft === 'carbon' ? 'wood' : 'carbon';
  const variants = {
    throw: { throwK: 0 },
    squirt: { noSquirt: true },
    swerve: { noSwerve: true },
    cue: { endMass: SHAFTS[other].endMass },
  };
  const made = shot.outcome.made;
  const out = { otherCue: other };
  for (const [k, v] of Object.entries(variants)) {
    const r = runShot(buildTable({ ...P, ...v }), shot.setup, shot.theta, { early: false });
    out[k] = r.made !== made;
  }
  // Same shot hit centre ball (no side spin), same aim: removes squirt,
  // swerve and spin-induced throw together. centreMade lets the report check
  // whether your calls follow the centre-ball result instead of the real one.
  if (Math.abs(shot.setup.a) > 0.05) {
    const r = runShot(buildTable(P), { ...shot.setup, a: 0 }, shot.theta, { early: false });
    out.spin = r.made !== made;
    out.centreMade = r.made;
  } else out.spin = false;
  // "What mattered": would a reasonable change to one thing you control or
  // can't see have flipped the result? Same aim each time.
  //   squirt  <- side spin moved half a tip (0.12 R) either way
  //   swerve  <- cue elevation 4 degrees higher or lower
  //   throw   <- the balls as clean (x0.73) or as dirty (x1.8) as they come
  //   deflection <- the other shaft (out.cue above)
  //   power   <- stroke 20% softer or harder
  const flips = (Pv, sv) => runShot(buildTable(Pv), sv, shot.theta, { early: false }).made !== made;
  const st = shot.setup, DEGR = DEG;
  out.m = {
    squirt: Math.abs(st.a) > 0.05 && (flips(P, { ...st, a: st.a - 0.12 * Math.sign(st.a) }) || flips(P, { ...st, a: st.a + 0.12 * Math.sign(st.a) })),
    swerve: flips(P, { ...st, el: st.el + 4 * DEGR }) || flips(P, { ...st, el: Math.max(DEGR, st.el - 4 * DEGR) }),
    throw: flips({ ...P, throwK: BALL_K.clean }, st) || flips({ ...P, throwK: BALL_K.dirty }, st),
    deflection: out.cue,
    power: flips(P, { ...st, V0: st.V0 * 0.8 }) || flips(P, { ...st, V0: st.V0 * 1.2 }),
  };
  return out;
}

// A shot described by the user: fixed setup, aim chosen by mode.
//   make:   centre of the simulated make window (a pro's adjusted aim)
//   ghost:  straight at the geometric ghost ball (no squirt/throw allowance)
//   offset: window centre moved offsetMm thinner (+) or thicker (-)
function customShot(table, setup, aim) {
  const P = table.P, R = P.R;
  const pk = table.pockets[setup.pocket];
  const tgt = pocketTarget(pk, P);
  const toP = [tgt[0] - setup.ob[0], tgt[1] - setup.ob[1]];
  const dP = Math.hypot(...toP);
  const u = [toP[0] / dP, toP[1] / dP];
  const ghost = [setup.ob[0] - 2 * R * u[0], setup.ob[1] - 2 * R * u[1]];
  const theta0 = Math.atan2(ghost[1] - setup.cb[1], ghost[0] - setup.cb[0]);
  const dG = Math.hypot(ghost[0] - setup.cb[0], ghost[1] - setup.cb[1]);
  const thC = Math.atan2(setup.ob[1] - setup.cb[1], setup.ob[0] - setup.cb[0]);
  // signed cut angle between cue-to-ghost line and object-ball-to-pocket line
  let cut = Math.atan2(u[1], u[0]) - theta0;
  cut = Math.atan2(Math.sin(cut), Math.cos(cut));
  setup.cut = cut / DEG;
  const win = makeWindow(table, setup, theta0, 6 * DEG);
  let theta = theta0;
  if (win && aim.mode !== 'ghost') {
    theta = win.center;
    if (aim.mode === 'offset' && aim.offsetMm) {
      const thinSign = Math.sign(win.center - thC) || 1;
      theta += thinSign * (aim.offsetMm / 1000) / dG;
    }
  }
  const outcome = runShot(table, setup, theta, { early: false, record: 1 / 120 });
  return { setup, theta, theta0, win, outcome, ghostOffsetDeg: win ? (win.center - theta0) / DEG : 0, errDeg: 0 };
}

// Logged shots, re-simulated for the shot tree and for replays. The physics
// is deterministic, so the logged setup and aim give back the same shot.
const tables = new Map();
function tableFor(sh) {
  const shaft = shaftKey(sh.shaft);
  const key = [sh.cond, shaft, sh.ballK, sh.model].join('|');
  if (!tables.has(key)) {
    if (tables.size > 40) tables.clear();
    tables.set(key, buildTable({ ...applyConditions({ ...DEFAULTS, bbModel: sh.model, endMass: SHAFTS[shaft].endMass }, sh.cond), throwK: sh.ballK ?? 1 }));
  }
  return tables.get(key);
}
function treePaths(sh) {
  const table = tableFor(sh);
  const r = runShot(table, sh.setup, sh.theta, { early: false, record: 1 / 60 });
  const ev = r.sim.events.find((x) => x.type === 'ball');
  const tc = ev ? ev.t : Infinity;
  const xy = (p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4];
  // The object ball's branch ends where it drops, or for a miss at its first
  // rail or jaw contact: the direction it went, without the rebounds.
  const end = r.sim.events.find((x) => x.t >= tc && x.id === 1 && (x.type === 'pocket' || (!r.made && (x.type === 'rail' || x.type === 'jaw'))));
  const tEnd = end ? end.t : Infinity;
  const cb = [], ob = [];
  for (const f of r.sim.frames) {
    if (f.t < tc) cb.push(xy(f.b[0].p));
    else if (f.t < tEnd && f.b[1].s !== 'pocketed') ob.push(xy(f.b[1].p));
  }
  if (ev) { const pc = ev.a === 0 ? ev.p : ev.q, po = ev.a === 0 ? ev.q : ev.p; cb.push(xy(pc)); ob.unshift(xy(po)); }
  if (end && end.type === 'pocket' && table.pockets[end.pocket]) ob.push(xy(table.pockets[end.pocket].C));
  else if (end && end.p) ob.push(xy(end.p));
  const pk = table.pockets[sh.setup.pocket];
  return { cb, ob, made: r.made, pocket: pk ? xy(pk.C) : null, size: [table.P.L, table.P.W] };
}

self.onmessage = (e) => {
  const { id, settings, seed, custom } = e.data;
  if (e.data.tree) { self.postMessage({ id, shot: e.data.tree.map((sh) => { try { return treePaths(sh); } catch { return null; } }) }); return; }
  if (e.data.replay) {
    const sh = e.data.replay;
    const outcome = runShot(tableFor(sh), sh.setup, sh.theta, { early: false, record: 1 / 120 });
    self.postMessage({ id, shot: { ...sh, outcome } });
    return;
  }
  const shaft = shaftKey(settings.shaft);
  const ballK = Number.isFinite(settings.ballK) ? settings.ballK : 1;
  const P = { ...applyConditions({ ...DEFAULTS, bbModel: settings.model, endMass: SHAFTS[shaft].endMass }, settings.cond), throwK: ballK };
  const table = buildTable(P);
  const t0 = performance.now();
  let shot;
  if (custom) {
    shot = customShot(table, custom.setup, custom.aim);
  } else {
    shot = generateShot(table, rng(seed), { difficulty: settings.difficulty, english: settings.english });
  }
  if (shot) shot.effects = effects(P, shot, shaft);
  if (shot) {
    shot.seed = seed;
    shot.genMs = performance.now() - t0;
    shot.model = settings.model;
    shot.cond = settings.cond;
    shot.shaft = shaft;
    shot.ballK = ballK;
  }
  self.postMessage({ id, shot });
};
