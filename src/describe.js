// Describe-a-shot mode: Claude turns a plain-English shot description into
// simulator parameters, then the normal engine plays it out.
import { DEFAULTS, CONDITIONS } from './physics.js?v=b26b7d1f10';

const POCKETS = ['head right corner', 'foot right corner', 'foot left corner', 'head left corner', 'right side', 'left side'];

const INSTRUCTIONS = `You convert a pool player's description of a shot into parameters for a physics simulator. Reply with JSON only.

TABLE COORDINATES (diamonds). The table is 8 diamonds long and 4 wide, measured on the cushion noses.
- x runs along the long rail from 0 at the HEAD rail (where you break from) to 8 at the FOOT rail.
- y runs across from 0 on the RIGHT long rail to 4 on the LEFT long rail, as seen standing at the head end looking toward the foot.
- Landmarks: head string x=2; centre spot (4,2); foot spot (6,2); side pockets at x=4.
- Pockets: "head right corner" (0,0), "foot right corner" (8,0), "foot left corner" (8,4), "head left corner" (0,4), "right side" (4,0), "left side" (4,4).
- A ball touching a rail ("frozen") has its centre 0.09 diamonds from it (9 ft table) or 0.11 (7 ft table). One ball width is about 0.18 diamonds on a 9 ft table.
- If the shooter describes positions relative to themselves ("the pocket on my left", "straight away"), place the shot so that reads correctly; it is fine to choose any orientation on the table.

PARAMETERS
- cue_ball {x,y}, object_ball {x,y}: diamonds. Keep at least 0.25 diamonds between the two ball centres.
- object_ball_number: 1-15 if named, else null.
- pocket: one of ${POCKETS.map((p) => `"${p}"`).join(', ')}.
- tip: side = -0.5..0.5 of the ball radius (+ right english, - left), height = -0.5..0.5 (+ follow/top, - draw/low). "A tip" of english is about 0.4; "a touch/half tip" about 0.2; "max" 0.5. Centre ball is 0,0. Stun is about -0.1 to -0.2 height at medium speed.
- speed: cue ball speed in m/s just after the hit. Soft touch 0.4, slow 0.7, medium 1.3, medium-firm 1.9, fast 2.6, power 3.5. Lag speed about 0.8.
- elevation_deg: cue elevation, usually 3-6; more if jacked up over a ball or rail; 10-30 for "masse-ish".
- aim: {"mode": "make" | "ghost" | "offset", "offset_mm": number}. "make" (default) means the shooter aims correctly for the conditions, as a pro would, compensating for squirt and throw. "ghost" means they aim straight at the ghost ball with no allowance. "offset" means they cut it thinner (+mm) or thicker (-mm) than the correct aim, e.g. "overcut it a bit" ~ +4, "hit it a hair thick" ~ -2.
- conditions: one of "fast", "standard", "slow", "bar" (bar = 7 ft bar box). Default "standard". (Ball cleanliness is set separately.)
- assumptions: one short sentence listing anything you had to guess.

Return exactly: {"cue_ball":{"x":..,"y":..},"object_ball":{"x":..,"y":..},"object_ball_number":..,"pocket":"..","tip":{"side":..,"height":..},"speed":..,"elevation_deg":..,"aim":{"mode":"..","offset_mm":..},"conditions":"..","assumptions":".."}`;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

function toSetup(j) {
  const cond = CONDITIONS[j.conditions] ? j.conditions : 'standard';
  const IN = 0.0254;
  const L = (CONDITIONS[cond].size === 7 ? 78 : 100) * IN, W = L / 2;
  const R = DEFAULTS.R;
  const pos = (p) => [clamp(num(p?.x, 4) * L / 8, R + 0.004, L - R - 0.004), clamp(num(p?.y, 2) * W / 4, R + 0.004, W - R - 0.004)];
  const cb = pos(j.cue_ball), ob = pos(j.object_ball);
  // keep the balls apart
  const dx = cb[0] - ob[0], dy = cb[1] - ob[1], d = Math.hypot(dx, dy);
  if (d < 2.2 * R) { const k = (2.2 * R) / (d || 1); cb[0] = ob[0] + (d ? dx : 1) * k; cb[1] = ob[1] + (d ? dy : 0) * k; }
  let pocket = POCKETS.indexOf(String(j.pocket || '').toLowerCase());
  if (pocket < 0) pocket = 2;
  let a = clamp(num(j.tip?.side, 0), -0.55, 0.55), b = clamp(num(j.tip?.height, 0), -0.55, 0.55);
  const r = Math.hypot(a, b); if (r > 0.55) { a *= 0.55 / r; b *= 0.55 / r; }
  const speed = clamp(num(j.speed, 1.3), 0.2, 5);
  const el = clamp(num(j.elevation_deg, 4), 0, 35) * Math.PI / 180;
  const mode = ['make', 'ghost', 'offset'].includes(j.aim?.mode) ? j.aim.mode : 'make';
  const offsetMm = clamp(num(j.aim?.offset_mm, 0), -40, 40);
  const n = Number.isInteger(j.object_ball_number) && j.object_ball_number >= 1 && j.object_ball_number <= 15 ? j.object_ball_number : null;
  return { cond, setup: { cb, ob, pocket, a, b, speed, el }, aim: { mode, offsetMm }, num: n };
}

export async function init(app) {
  const { $ } = app;
  const box = $('dText'), go = $('dGo'), mic = $('dMic'), msg = $('dMsg'), out = $('dOut');
  $('dPanel').style.display = 'block';
  $('shootBtn').onclick = () => { if (app.phase === 'aim') { $('shoot').style.display = 'none'; $('dPanel').style.display = 'none'; app.startPlayback(); } };
  $('bNext').style.display = 'none';

  let sample = null;
  const ready = window.claude?.use ? window.claude.use('sample').then((s) => { sample = s; }) : Promise.resolve();
  window.claude?.use && window.claude.use('dictation').then((d) => {
    if (!d) return;
    mic.hidden = false;
    let on = false;
    d.onFinal(({ text }) => { box.value = (box.value ? box.value.trimEnd() + ' ' : '') + text; });
    d.onState(({ state }) => { on = state === 'listening'; mic.setAttribute('aria-pressed', on); mic.textContent = on ? 'Stop' : 'Speak'; });
    mic.onclick = () => { if (on) d.stop(); else d.start().catch(() => { mic.hidden = true; }); };
  });

  const say = (t, bad) => { msg.textContent = t; msg.style.color = bad ? 'var(--out)' : 'var(--mute)'; };

  async function run() {
    const text = box.value.trim();
    if (!text) { say('Describe a shot first.', true); box.focus(); return; }
    await ready;
    if (!sample) {
      say('Asking Claude only works on the claude.ai copy of this page: ', true);
      const a = document.createElement('a'); a.href = 'https://claude.ai/artifact/Lf46Ldeoop5D62Cm4fyikJ'; a.textContent = 'open it there'; msg.append(a);
      return;
    }
    go.disabled = true; say('Asking Claude to read the shot…'); out.replaceChildren();
    let j;
    try {
      j = await sample.json(`${INSTRUCTIONS}\n\nSHOT DESCRIPTION:\n${text}`, { modelTier: 'default' });
    } catch (e) {
      go.disabled = false;
      say(e?.code === 'rate_limited' ? 'Claude is busy; try again in a minute.' : e?.code === 'not_granted' ? 'Claude access was declined for this page.' : `Claude could not read that (${e?.message || 'error'}).`, true);
      return;
    }
    const { cond, setup, aim, num: n } = toSetup(j || {});
    // list what Claude understood
    const d = (m, L) => (m / (L / 8)).toFixed(2);
    const Lm = (CONDITIONS[cond].size === 7 ? 78 : 100) * 0.0254;
    const lines = [
      `Cue ball at (${d(setup.cb[0], Lm)}, ${d(setup.cb[1], Lm)}) diamonds; object ball${n ? ` (${n})` : ''} at (${d(setup.ob[0], Lm)}, ${d(setup.ob[1], Lm)}).`,
      `Pocket: ${POCKETS[setup.pocket]}. Table: ${CONDITIONS[cond].name.toLowerCase()}.`,
      `Tip ${setup.a === 0 ? 'centre' : `${Math.abs(setup.a).toFixed(2)}R ${setup.a > 0 ? 'right' : 'left'}`}, ${setup.b === 0 ? 'centre height' : `${Math.abs(setup.b).toFixed(2)}R ${setup.b > 0 ? 'high' : 'low'}`}; ${setup.speed.toFixed(1)} m/s; cue up ${(setup.el * 180 / Math.PI).toFixed(0)}°.`,
      `Aim: ${aim.mode === 'make' ? 'adjusted like a pro (centre of the make window)' : aim.mode === 'ghost' ? 'straight at the ghost ball, no allowance for squirt or throw' : `${Math.abs(aim.offsetMm)} mm ${aim.offsetMm > 0 ? 'thinner' : 'thicker'} than the correct aim`}.`,
    ];
    if (j && typeof j.assumptions === 'string' && j.assumptions) lines.push(`Assumed: ${j.assumptions.slice(0, 300)}`);
    for (const t of lines) { const li = document.createElement('li'); li.textContent = t; out.append(li); }
    say('Simulating…');
    // speed -> stick speed is resolved in the worker-free path below
    const { strike, makeBall } = await import('./physics.js?v=b26b7d1f10');
    const probe = makeBall(0, 0, 0);
    setup.V0 = setup.speed / strike(probe, { theta: 0, a: setup.a, b: setup.b, V0: 1, el: setup.el }, DEFAULTS).speed;
    const shot = await app.workerCall({ custom: { setup, aim }, settings: { model: app.settings.model, cond, shaft: app.pickShaft(), ballK: app.pickBallK() } });
    go.disabled = false;
    if (!shot) { say('The simulation failed for that setup.', true); return; }
    shot.num = n;
    shot.aimNote = lines[3];
    say('Look it over, then press Shoot.');
    app.showShot(shot);
  }
  go.onclick = run;
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(); });
}
