// Generates shots off the main thread.
import { DEFAULTS, buildTable, applyConditions, SHAFTS } from './physics.js';
import { generateShot, makeWindow, runShot, pocketTarget, rng } from './shots.js';

const DEG = Math.PI / 180;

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

self.onmessage = (e) => {
  const { id, settings, seed, custom } = e.data;
  const shaft = SHAFTS[settings.shaft] ? settings.shaft : 'standard';
  const P = applyConditions({ ...DEFAULTS, bbModel: settings.model, endMass: SHAFTS[shaft].endMass }, settings.cond);
  const table = buildTable(P);
  const t0 = performance.now();
  let shot;
  if (custom) {
    shot = customShot(table, custom.setup, custom.aim);
  } else {
    shot = generateShot(table, rng(seed), { difficulty: settings.difficulty, english: settings.english });
  }
  if (shot) {
    shot.seed = seed;
    shot.genMs = performance.now() - t0;
    shot.model = settings.model;
    shot.cond = settings.cond;
    shot.shaft = shaft;
  }
  self.postMessage({ id, shot });
};
