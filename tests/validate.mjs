// Validates the engine against closed-form results from Shepard and
// published measurements. Run: node tests/validate.mjs
import { DEFAULTS, buildTable, makeBall, strike, simulate, resolveBallBall } from '../src/physics.js';

const P = { ...DEFAULTS };
const T = buildTable(P);
const { R, m, M, g } = P;
const DEG = Math.PI / 180;
let fails = 0;
const check = (name, got, want, tol) => {
  const ok = Math.abs(got - want) <= tol;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: got ${got.toFixed(4)}, expected ${want.toFixed(4)} ± ${tol}`);
};

// 1. Shepard 3.x: centre-ball speed V_b = 2 V0 / (1 + Mb/Ms)
{
  const b = makeBall(0, 0.5, 0.6);
  strike(b, { theta: 0, a: 0, b: 0, V0: 1 }, P);
  check('Centre hit V_b/V0 (Shepard eq. 3)', b.v[0], 2 / (1 + m / M), 1e-9);
}
// 2. Shepard: V_b with b/R = 0.5 includes (5/2)(b/R)^2 term
{
  const b = makeBall(0, 0.5, 0.6);
  strike(b, { theta: 0, a: 0, b: 0.5, V0: 1 }, P);
  check('Follow hit b/R=0.5 V_b/V0', b.v[0], 2 / (1 + m / M + 2.5 * 0.25), 1e-9);
  check('Follow hit spin R*w/V_b = (5/2)(b/R)', R * b.w[1] / b.v[0], 1.25, 1e-9);
}
// 3. Natural roll at b = 2R/5: ball leaves the cue already rolling (no slip)
{
  const b = makeBall(0, 0.3, 0.6);
  strike(b, { theta: 0, a: 0, b: 0.4, V0: 1 }, P);
  const slip = b.v[0] - R * b.w[1];
  check('Natural-roll height b=0.4R gives zero slip', slip, 0, 1e-9);
}
// 4. Stun -> natural roll speed (5/7) V0 (Shepard 2.x)
{
  const b = makeBall(0, 0.3, 0.6);
  strike(b, { theta: 0, a: 0, b: 0, V0: 1.5 }, P);
  const v0 = b.v[0];
  const sim = simulate(T, [b], { record: 0.001, tMax: 1 });
  // find speed right after slip ends
  let vNR = null;
  for (let i = 1; i < sim.frames.length; i++) if (sim.frames[i].b[0].s === 'rolling') {
    const f0 = sim.frames[i - 1], f1 = sim.frames[i];
    vNR = (f1.b[0].p[0] - f0.b[0].p[0]) / (f1.t - f0.t); break; }
  check('Stun shot natural-roll speed / V0 = 5/7', vNR / v0, 5 / 7, 0.01);
}
// 5. Shepard lag example: rolling ball at 27.9 in/s travels 97.75 in in 7.00 s
{
  const b = makeBall(0, 0.1, 0.6);
  const V = 2 * 97.75 / 7.0 * 0.0254;
  b.v = [V, 0]; b.w = [0, V / R, 0]; b.state = 'rolling';
  const sim = simulate(buildTable({ ...P, L: 4 }), [b], { tMax: 20, dt: 1e-3 }); // long virtual table so no rail
  check('Lag distance (in), Shepard example 97.75', (b.p[0] - 0.1) / 0.0254, 97.75, 1.5);
  check('Lag time (s)', sim.t, 7.0, 0.15);
}
// 6. Stun shot cut: cue ball leaves on the tangent line (90 deg rule)
// 7. Rolling half-ball hit: cue ball deflects ~ 30 deg (Alciatore TP A-4: 33.7 deg at half-ball)
function cutShot(cutDeg, bOffset, V0, model = 'measured') {
  const PP = { ...P, bbModel: model };
  const TT = buildTable(PP);
  const ob = makeBall(1, 1.5, 0.635);
  const d = 0.8;
  // ghost-ball aim for given cut: contact normal at angle cut from shot line
  const phi = cutDeg * DEG;
  const gx = ob.p[0] - 2 * R * Math.cos(phi), gy = ob.p[1] + 2 * R * Math.sin(phi);
  const cb = makeBall(0, gx - d, gy);
  strike(cb, { theta: 0, a: 0, b: bOffset, V0 }, PP);
  const sim = simulate(TT, [cb, ob], { tMax: 0.4 });
  const ev = sim.events.find((e) => e.type === 'ball');
  return { ev, cb, ob };
}
{
  // To isolate the stun case, make the cue ball arrive with zero spin: put it close.
  const PP = { ...P };
  const ob = makeBall(1, 1.5, 0.635);
  const cb = makeBall(0, 1.5 - 2 * R * Math.cos(30 * DEG), 0.635 + 2 * R * Math.sin(30 * DEG));
  cb.v = [1, 0]; cb.w = [0, 1 / R * 0, 0]; cb.state = 'sliding';
  // move back a hair so it collides moving
  cb.p[0] -= 0.001;
  const sim = simulate(buildTable(PP), [cb, ob], { tMax: 0.05, dt: 1e-5 });
  const ang = Math.atan2(cb.v[1], cb.v[0]) / DEG;
  const oba = Math.atan2(ob.v[1], ob.v[0]) / DEG;
  const ev = sim.events.find((e) => e.type === 'ball');
  // 90° rule, corrected for restitution e<1 (CB keeps (1-e)/2 of the normal
  // component) and for throw rotating the OB direction.
  const s30 = Math.sin(30 * DEG), c30 = Math.cos(30 * DEG);
  const Jn = 0.5 * (1 + P.eBB) * c30, Jt = Math.tan(ev.throwDeg * DEG) * Jn;
  const cbv = [1 - Jn * c30 - Jt * s30, -(-Jn * s30) - Jt * c30]; // not used directly
  void cbv;
  const want = 90 - Math.atan(((1 - P.eBB) / 2 * c30) / (s30 - Jt)) / DEG - ev.throwDeg;
  check('Stun 30° cut: CB/OB separation angle (90° rule, corrected for e and throw)', ang - oba, want, 0.3);
  // Measured-model throw for stun 30° cut at 1 m/s: tan(th) = min(mu*vcos/vrel,1/7)...
  const vrel = 1 * Math.sin(30 * DEG); // contact slip speed
  const mu = P.bbA + P.bbB * Math.exp(-P.bbC * vrel);
  const ratio = Math.min(mu * (1 + P.eBB) / 2 * Math.cos(30 * DEG) / vrel, (1 / 7) * 1); // per unit, with e factor
  check('Stun 30° cut throw (deg) vs TP A-14 closed form', ev.throwDeg, Math.atan(Math.min(mu, vrel / (7 * 0.5 * (1 + P.eBB) * Math.cos(30 * DEG)))) / DEG, 0.05);
  console.log(`      (throw ${ev.throwDeg.toFixed(2)}°, mu=${ev.mu.toFixed(4)}; Alciatore TP A-14 plots ~4-5° max for a slow stun cut)`);
  void ratio;
}
{
  // Rolling half-ball hit: cue ball direction after it re-rolls (~33.7°, TP A-4)
  const PP = { ...P };
  const ob = makeBall(1, 1.8, 0.635);
  const phi = 30 * DEG;
  const cb = makeBall(0, ob.p[0] - 2 * R * Math.cos(phi) - 0.3, ob.p[1] + 2 * R * Math.sin(phi));
  cb.v = [1.2, 0]; cb.w = [0, 1.2 / R, 0]; cb.state = 'rolling';
  const before = [...cb.p];
  const sim = simulate(buildTable(PP), [cb, ob], { tMax: 6 , record: 0.01});
  const hit = sim.events.find((e) => e.type === 'ball');
  // final rolling direction: from frames after it stops sliding
  let fr = sim.frames.filter((f) => f.t > hit.t + 0.3 && f.b[0].s === 'rolling');
  const a0 = fr[0].b[0].p, a1 = fr[3].b[0].p;
  const defl = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]) / DEG;
  check('Rolling half-ball hit: CB final deflection (deg) ~ 33.7 (TP A-4)', Math.abs(defl), 33.7, 1.5);
  void before;
}
// 8. Squirt: Alciatore TP A-31 gives ~1-3° at large english for typical shafts.
{
  const b = makeBall(0, 0.5, 0.6);
  const r = strike(b, { theta: 0, a: 0.5, b: 0, V0: 2 }, P);
  console.log(`INFO  Squirt at maximum right english (contact offset R/2): ${r.squirtDeg.toFixed(2)}° (published range 1-3°)`);
}
// 9. Ball-ball throw vs cut angle table (slow, medium, fast stun)
{
  console.log('INFO  Stun-shot throw (deg) by cut angle and speed, measured model vs Shepard constant mu:');
  for (const v of [0.5, 1.5, 3.0]) {
    const row = [];
    for (const cut of [5, 15, 30, 45, 60]) {
      for (const model of ['measured', 'shepard']) {
        const PP = { ...P, bbModel: model };
        const phi = cut * DEG;
        const b1 = makeBall(0, 0, 0), b2 = makeBall(1, 2 * R * Math.cos(phi), -2 * R * Math.sin(phi));
        b1.v = [v, 0];
        const info = resolveBallBall(b1, b2, PP);
        row.push(`${model[0]}:${info.throwDeg.toFixed(2)}`);
      }
    }
    console.log(`      v=${v} m/s  cuts 5/15/30/45/60:  ${row.join('  ')}`);
  }
}
// 10. Straight-in shot sanity: OB rolls into corner pocket
{
  const ob = makeBall(1, 0.6, 0.6);
  const cb = makeBall(0, 1.2, 1.2);
  const th = Math.atan2(ob.p[1] - cb.p[1], ob.p[0] - cb.p[0]);
  strike(cb, { theta: th, a: 0, b: 0, V0: 1.2 }, P);
  const sim = simulate(T, [cb, ob], { tMax: 20 });
  const pk = sim.events.find((e) => e.type === 'pocket' && e.id === 1);
  check('Straight-in shot to corner pocket is made (pocket index 0)', pk ? pk.pocket : -1, 0, 0);
}
// 11. Swerve: elevated cue with side english curves the cue ball.
{
  for (const elDeg of [0, 5, 10]) {
    const b = makeBall(0, 0.3, 0.635);
    strike(b, { theta: 0, a: 0.5, b: 0, V0: 1.5, el: elDeg * DEG }, P);
    const dir0 = Math.atan2(b.v[1], b.v[0]);
    const sim = simulate(buildTable({ ...P, L: 4 }), [b], { tMax: 2, record: 0.01 });
    const f = sim.frames.find((fr) => fr.b[0].p[0] > 1.3) || sim.frames.at(-1);
    const straight = 0.635 + Math.tan(dir0) * (f.b[0].p[0] - 0.3);
    console.log(`INFO  Maximum right english (R/2), ${elDeg}° elevation, 1 m travel: squirt ${(dir0 / DEG).toFixed(2)}°, swerve offset ${((f.b[0].p[1] - straight) * 1000).toFixed(1)} mm`);
  }
}
// Cushion: a rolling ball hit square into a rail comes back with about half
// its speed once the skid ends (Dr. Dave, drdavepoolinfo.com/?p=2480: "loses
// about half of its speed after rebound and skid"; Mathavan et al. 2010 model).
{
  const T = buildTable(DEFAULTS), Pd = DEFAULTS;
  const c = makeBall(0, Pd.L - 0.5, Pd.W / 2); c.v = [1, 0, 0]; c.w = [0, 1 / P.R, 0]; c.state = 'rolling';
  const s = simulate(T, [c], { record: 1 / 240 });
  const f = s.frames.find((x) => x.t > 0.75 && x.b[0].s === 'rolling');
  const g = s.frames[s.frames.indexOf(f) + 1];
  const v = Math.abs(g.b[0].p[0] - f.b[0].p[0]) * 240;
  check('Square rail hit, rolling 1 m/s: speed after skid (≈ half)', v, 0.5, 0.12);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed');
process.exit(fails ? 1 : 0);
