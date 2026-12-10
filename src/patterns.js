// Shot log and pattern report. Every called shot is stored in localStorage
// with its features and the outcome, and the report groups them to find
// systematic misjudgements ("you lean thick on thin cuts").
//
// Bias: thin/left = -1, in = 0, thick/right = +1, and bias = truth - call.
// Positive bias means you accepted aims that were too thick, or rejected good
// aims as too thin: your eye leans thick, so in play you would tend to miss
// thick. Calls that say nothing about side (a plain "miss", or a miss with no
// side) are left out of the bias but still count for accuracy.

const KEY = 'pat.log';
const MAX = 3000;

export function loadLog() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function logShot(e) {
  const log = loadLog();
  log.push(e);
  while (log.length > MAX) log.shift();
  // If storage is full, drop the oldest shots until the log fits.
  for (let tries = 0; tries < 20; tries++) {
    try { localStorage.setItem(KEY, JSON.stringify(log)); return; } catch { if (log.length < 50) return; log.splice(0, Math.ceil(log.length / 10)); }
  }
}
export function clearLog() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

const ORD = { thin: -1, left: -1, in: 0, thick: 1, right: 1 };
function biasOf(e) {
  const t = ORD[e.truth], c = ORD[e.call];
  if (e.call === 'miss' || e.truth === 'miss') {
    // two-button mode: "it goes" on a sided miss still tells the side
    if (e.call === 'in' && t != null && e.truth !== 'in') return t;
    return null;
  }
  if (t == null || c == null) return null;
  return t - c;
}

export const GROUPS = [
  ['Cut angle', (e) => (e.cut < 8 ? 'Nearly straight (under 8°)' : e.cut < 15 ? 'Small cut (8–15°)' : e.cut < 35 ? 'Medium cut (15–35°)' : 'Thin cut (35° and up)')],
  ['Distance, cue ball to object ball', (e) => (e.dist < 0.6 ? 'Short (under 0.6 m)' : e.dist < 1.2 ? 'Medium (0.6–1.2 m)' : 'Long (1.2 m and up)')],
  ['Distance, object ball to pocket', (e) => (e.pdist == null ? null : e.pdist < 0.5 ? 'Near the pocket (under 0.5 m)' : e.pdist < 1.2 ? 'Mid-table (0.5–1.2 m)' : 'Far (1.2 m and up)')],
  // Three speed bands (Dr. Dave's slow / medium / fast cut-offs, 0.9 and 1.9 m/s)
  ['Speed', (e) => (e.speed != null ? (e.speed < 0.9 ? 'Soft' : e.speed < 1.9 ? 'Medium' : 'Hard') : ({ 'Soft touch': 'Soft', Slow: 'Soft', Fast: 'Hard', Power: 'Hard' }[e.speedWord] || e.speedWord))],
  ['Side spin', (e) => (Math.abs(e.a) < 0.1 ? 'No side spin' : e.inside ? 'Inside english' : 'Outside english')],
  ['Top or bottom', (e) => (e.b < -0.15 ? 'Draw' : e.b > 0.15 ? 'Follow' : 'Centre (stun)')],
  ['Table', (e) => (e.condName == null ? null : e.condName === 'Bar box' ? 'Bar box' : `${e.condName} cloth`)],
  ['Balls', (e) => (e.ballK == null ? null : e.ballK < 0.87 ? 'Clean balls' : e.ballK < 1.3 ? 'Used balls' : 'Dirty balls')],
  ['Shaft', (e) => e.shaftName],
  ['CB path', (e) => (e.cbPath == null ? null : e.cbPath ? 'CB path shown' : 'CB path hidden')],
];

function stats(rows) {
  const n = rows.length;
  const right = rows.filter((e) => e.right).length;
  const bs = rows.map(biasOf).filter((x) => x != null);
  const m = bs.length ? bs.reduce((s, x) => s + x, 0) / bs.length : 0;
  const sd = bs.length > 1 ? Math.sqrt(bs.reduce((s, x) => s + (x - m) ** 2, 0) / (bs.length - 1)) : 0;
  const se = bs.length > 1 ? sd / Math.sqrt(bs.length) : Infinity;
  const sig = bs.length >= 6 && Math.abs(m) >= 0.15 && Math.abs(m) > 2 * se;
  return { n, right, nb: bs.length, m, se, sig };
}

const f2 = (x) => (x > 0 ? '+' : '') + x.toFixed(2);
export const ORDER = {
  'Cut angle': ['Nearly straight (under 8°)', 'Small cut (8–15°)', 'Medium cut (15–35°)', 'Thin cut (35° and up)'],
  'Distance, cue ball to object ball': ['Short (under 0.6 m)', 'Medium (0.6–1.2 m)', 'Long (1.2 m and up)'],
  'Distance, object ball to pocket': ['Near the pocket (under 0.5 m)', 'Mid-table (0.5–1.2 m)', 'Far (1.2 m and up)'],
  Speed: ['Soft', 'Medium', 'Hard'],
  'Side spin': ['No side spin', 'Inside english', 'Outside english'],
  'Top or bottom': ['Draw', 'Centre (stun)', 'Follow'],
  Balls: ['Clean balls', 'Used balls', 'Dirty balls'],
  Table: ['Fast cloth', 'Standard cloth', 'Slow cloth', 'Bar box'], // by rolling friction, lowest first
  Shaft: ['Wood shaft', 'Carbon-fiber shaft'],
  'CB path': ['CB path hidden', 'CB path shown'],
};
// Plain-language tendency and the fix. A thick lean means your eye accepts
// thick aims: you undercut, so the fix is to cut more. On near-straight shots
// a "miss right" lean means you would send the object ball right of the
// pocket, i.e. you contact it left of where you should: aim a hair right.
function leanWord(m, straight) {
  if (straight) return m > 0 ? 'miss right' : 'miss left';
  return m > 0 ? 'undercut' : 'overcut';
}
// Both words: the lean (what your eye accepts) and what it means for the cut.
function leanBoth(m, straight) {
  if (straight) return m > 0 ? 'miss right' : 'miss left';
  return m > 0 ? 'lean thick (undercut)' : 'lean thin (overcut)';
}
const WHEN = {
  'Nearly straight (under 8°)': 'On nearly straight shots', 'Small cut (8–15°)': 'On small cuts (8–15°)',
  'Medium cut (15–35°)': 'On medium cuts (15–35°)', 'Thin cut (35° and up)': 'On thin cuts (35° and up)',
  'Near the pocket (under 0.5 m)': 'With the object ball near the pocket (under 0.5 m)', 'Mid-table (0.5–1.2 m)': 'With the object ball 0.5–1.2 m from the pocket', 'Far (1.2 m and up)': 'With the object ball far from the pocket (1.2 m and up)',
  'Short (under 0.6 m)': 'On short shots (under 0.6 m)', 'Medium (0.6–1.2 m)': 'At medium distance (0.6–1.2 m)', 'Long (1.2 m and up)': 'On long shots (1.2 m and up)',
  Soft: 'On soft shots', Medium: 'At medium speed', Hard: 'On hard shots',
  'Fast cloth': 'On fast cloth', 'Standard cloth': 'On standard cloth', 'Slow cloth': 'On slow cloth', 'Bar box': 'On the bar box',
  'No side spin': 'With no side spin', 'Inside english': 'With inside english', 'Outside english': 'With outside english',
  Draw: 'With draw', 'Centre (stun)': 'With a centre (stun) hit', Follow: 'With follow',
  'CB path shown': 'With the cue ball path shown', 'CB path hidden': 'Without the cue ball path',
  'Clean balls': 'With clean balls', 'Used balls': 'With used balls', 'Dirty balls': 'With dirty balls',
};
const when = (k) => WHEN[k] || `With ${k.toLowerCase()}`;
// One rule of thumb per effect, for the "you may be missing it" findings.
const RULES = {
  throw: 'Throw drags the object ball along the cue ball\'s path, most on slow, stun cuts and dirty balls: cut those a little more.',
  squirt: 'Side spin pushes the cue ball away from the side you hit: aim a little toward the spin side. Squirt itself does not change with speed, but on hard shots swerve has less time to bring the cue ball back, so the net correction is larger.',
  swerve: 'With the butt raised, a soft shot curves back toward the spin side: on slow, long shots use less squirt correction.',
  spin: 'Side spin moves the cue ball and the object ball: squirt, swerve and throw together. Judge where the cue ball really goes.',
  power: 'Speed changes the shot: softer strokes throw more, swerve more, and drift on the cloth; squirt hardly changes with speed. Judge the shot at the speed shown.',
  cue: 'Know your shaft: carbon fiber squirts about a third less than wood, so it needs less correction.',
};

export function renderReport(el) {
  const log = loadLog().filter((e) => !e.cheat); // calls made with Cheat on are not counted
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  if (!log.length) {
    el.innerHTML = '<p>No shots logged yet. Every shot you call from now on is recorded in this browser.</p>';
    return;
  }
  const all = stats(log);
  const findings = [];
  let centreLine = '';
  const tables = [];
  for (const [title, key] of GROUPS) {
    const buckets = new Map();
    for (const e of log) { const k = key(e); if (k == null) continue; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(e); }
    const rows = [];
    const order = ORDER[title] || [];
    const keys = [...buckets.keys()].sort((x, y) => (order.indexOf(x) + 1 || 99) - (order.indexOf(y) + 1 || 99));
    for (const k of keys) {
      const rs = buckets.get(k);
      const s = stats(rs);
      const rest = stats(log.filter((e) => !rs.includes(e)));
      const straight = k.startsWith('Nearly straight');
      const lean = s.nb ? (Math.abs(s.m) < 0.05 ? 'none' : `${leanBoth(s.m, straight)} ${Math.abs(s.m).toFixed(2)}`) : '–';
      // A yellow row is always a Big finding. A group qualifies if its lean
      // differs from all your other shots (2.5 sigma, since many groups are
      // compared), or, when you have no overall lean, if its own lean is
      // clear (2 sigma, 6+ shots). With an overall lean, groups that merely
      // share it are covered by the overall line instead.
      const seD = Math.hypot(s.se, rest.se);
      const z = Number.isFinite(seD) && seD > 0 ? Math.abs(s.m - rest.m) / seD : 0;
      const differs = s.nb >= 8 && rest.nb >= 8 && z > 2.5 && Math.abs(s.m) >= 0.15;
      const hit = differs || (s.sig && !all.sig);
      rows.push(`<tr${hit ? ' class="sig"' : ''}><td>${esc(k)}</td><td>${s.n}</td><td>${Math.round((100 * s.right) / s.n)}%</td><td>${lean}${hit ? ' ●' : ''}</td></tr>`);
      if (hit) {
        findings.push({ f: { [title]: k }, z: differs ? z : Math.abs(s.m) / s.se, text: `<b>${when(k)}, you tend to ${leanWord(s.m, straight)}.</b> <span class="mute">${straight ? '' : (s.m > 0 ? 'Lean thick. ' : 'Lean thin. ')}${s.nb} shots, ${f2(s.m)} ± ${s.se.toFixed(2)}${differs ? `, against ${f2(rest.m)} on the rest` : ''}.</span>` });
      }
    }
    tables.push(`<h4>${esc(title)}</h4><table><tr><th></th><th>Shots</th><th>Right</th><th>Tendency</th></tr>${rows.join('')}</table>`);
  }
  // Effects that decided the shot (counterfactual re-runs; see PHYSICS.md):
  // compare how often you call right when an effect decided it with all other
  // shots. Flag at 2.5 sigma (two-proportion z).
  const withEff = log.filter((e) => e.eff);
  if (withEff.length) {
    const rows = [];
    const labels = { throw: 'Throw decided it', squirt: 'Squirt decided it', swerve: 'Swerve decided it', spin: 'Side spin decided it (vs centre ball)', cue: 'Shaft type would flip it', power: '20% more or less speed would flip it' };
    const what = { throw: 'throw', squirt: 'squirt', swerve: 'swerve', spin: 'side spin', cue: 'shaft type (wood vs carbon end mass)', power: 'speed' };
    for (const k of Object.keys(labels)) {
      const pool = k === 'power' ? withEff.filter((e) => e.eff.m) : withEff;
      const get = (e) => (k === 'power' ? e.eff.m.power : e.eff[k]);
      const yes = pool.filter(get), no = pool.filter((e) => !get(e));
      const sy = stats(yes), sn = stats(no);
      const py = sy.n ? sy.right / sy.n : 0, pn = sn.n ? sn.right / sn.n : 0;
      const p = (sy.right + sn.right) / Math.max(1, sy.n + sn.n);
      const se = Math.sqrt(p * (1 - p) * (1 / Math.max(1, sy.n) + 1 / Math.max(1, sn.n)));
      const z = se > 0 ? (pn - py) / se : 0;
      const flag = sy.n >= 6 && sn.n >= 6 && z > 2.5;
      const lean = sy.nb ? (Math.abs(sy.m) < 0.05 ? 'none' : `${leanBoth(sy.m, false)} ${Math.abs(sy.m).toFixed(2)}`) : '–';
      rows.push(`<tr${flag ? ' class="sig"' : ''}><td>${labels[k]}</td><td>${sy.n}</td><td>${sy.n ? Math.round(100 * py) + '%' : '–'}</td><td>${sn.n ? Math.round(100 * pn) + '%' : '–'}</td><td>${lean}${flag ? ' ●' : ''}</td></tr>`);
      if (flag) findings.push({ f: k === 'power' ? { 'What mattered': 'power' } : { 'Decided by': k }, z, text: `<b>When ${what[k]} decides the shot, you often misjudge it.</b> ${RULES[k]} <span class="mute">Right ${Math.round(100 * py)}% on those ${sy.n} shots, against ${Math.round(100 * pn)}% on the rest.</span>` });
    }
    tables.unshift(`<h4>Effects that decided the shot</h4><p class="mute">Each shot is re-run with one effect removed (or with the other shaft, or 20% softer and harder). If the result flips, that effect decided it. ● here means you call these shots right less often than the rest (2.5σ).</p><table><tr><th></th><th>Shots</th><th>Right</th><th>Right, other shots</th><th>Tendency</th></tr>${rows.join('')}</table>`);
  }
  // Centre-ball test: on shots where side spin decided the result (same aim,
  // centre ball, opposite result), does your goes/doesn't-go call follow the
  // centre-ball result? Over half means you read spin shots as if hit centre
  // ball, i.e. you leave out squirt and swerve together. One-sided binomial
  // test against 50%, flagged at z > 2 with 8 or more shots.
  const spinShots = log.filter((e) => e.eff && e.eff.spin && e.eff.centreMade != null);
  if (spinShots.length) {
    const agree = spinShots.filter((e) => (e.call === 'in') === e.eff.centreMade).length;
    const n = spinShots.length, p = agree / n, z = (p - 0.5) / Math.sqrt(0.25 / n);
    const flag = n >= 8 && z > 2 && p >= 0.55;
    centreLine = `<p><b>Centre-ball test:</b> on ${n} shot${n > 1 ? 's' : ''} where side spin decided the result, your call matched the centre-ball result ${Math.round(100 * p)}% of the time and the real result ${Math.round(100 * (1 - p))}%.${flag ? '' : n < 8 ? ' Too few shots to judge yet.' : ' No sign you ignore spin.'}</p>`;
    if (flag) findings.push({ f: { 'Decided by': 'spin' }, z: z + 10, text: `<b>You're ignoring the effect of where you hit the cue ball on your overall aim (squirt, with swerve).</b> With side spin you judge the shot as if it were hit centre ball. <span class="mute">${agree} of ${n} spin-decided calls followed the centre-ball result.</span>` });
  }
  findings.sort((a, b) => b.z - a.z);
  const overallLean = all.nb ? (all.sig ? `Overall you tend to <b>${leanWord(all.m, false)}</b> (lean ${all.m > 0 ? 'thick' : 'thin'} ${f2(all.m)} ± ${all.se.toFixed(2)} over ${all.nb} shots).` : `No overall tendency yet (${f2(all.m)} ± ${all.se.toFixed(2)}).`) : '';
  el.innerHTML = `
    <p><b>${all.n}</b> shots logged, <b>${Math.round((100 * all.right) / all.n)}%</b> called right. ${overallLean}</p>
    ${findings.length ? `<h4>Big findings</h4><ul class="find">${findings.map((f) => `<li class="go" data-f='${esc(JSON.stringify(f.f || {})).replace(/'/g, '&#39;')}' title="Show these shots in the shot tree">${f.text} <span class="tlink">Shot tree ›</span></li>`).join('')}</ul>` : '<p class="mute">No group stands out from the rest yet. A group is listed here once it has at least 8 shots and its lean differs from your other shots by more than 2.5 times the uncertainty; expect that to take 50 to 100 shots.</p>'}
    <p class="mute"><b>Lean thick = undercut</b>: your eye accepts aims that are too thick (or calls good ones thin), so you would miss on the thick side. <b>Lean thin = overcut</b>: the opposite. On nearly straight shots it is the side of the pocket you would miss. The number is the average per shot, from −2 to +2. Yellow rows (●) are the ones listed under Big findings.</p>
    ${centreLine}
    ${tables.join('')}`;
}
