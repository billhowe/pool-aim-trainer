// Shot tree: every logged shot redrawn in the shooter's frame. The cue line
// points straight up from the cue ball at the bottom. White: cue ball paths up
// to contact (they spread with squirt and swerve). From where each object ball
// really sat, its path is drawn green (you called it right) or red (wrong).
// Tap a path to pick out that shot; tap it again to clear.
import { loadLog, GROUPS, ORDER } from './patterns.js?v=0ac6489824';

const MAXN = 300; // most recent shots drawn
const R = 0.028575;
const WORDS = { in: 'it goes', miss: 'it misses', thick: 'too thick', thin: 'too thin', left: 'miss left', right: 'miss right' };
const DEC = ['throw', 'squirt', 'swerve', 'spin', 'cue'];
const DECW = { throw: 'throw', squirt: 'squirt', swerve: 'swerve', spin: 'side spin', cue: 'shaft type' };
const MW = { squirt: 'squirt', swerve: 'swerve', throw: 'throw', deflection: 'shaft type', power: 'power' };

// Filters: the pattern report's groups, plus your call and what mattered.
const SHORT = { 'Cut angle': 'Cut', 'Distance, cue ball to object ball': 'Cue ball to object ball', 'Distance, object ball to pocket': 'Object ball to pocket', 'Top or bottom': 'Top or bottom', Table: 'Cloth', Shaft: 'Cue', 'CB path': 'CB path' };
const FILTERS = [
  ['Your call', (e) => (e.right ? 'Right' : 'Wrong'), ['Wrong', 'Right']],
  // Aids: always listed, even when every shot so far has the same value.
  ['Cheat', (e) => (e.cheat ? 'Cheat on' : 'Cheat off'), ['Cheat off', 'Cheat on'], false, true],
  ['CB path', (e) => (e.cbPath == null ? null : e.cbPath ? 'CB path shown' : 'CB path hidden'), ['CB path hidden', 'CB path shown'], false, true],
  ...GROUPS.slice(0, 1).map(([t, f]) => [SHORT[t] || t, f, ORDER[t] || []]),
  // Which way the object ball goes as seen from behind the cue (from the
  // target pocket's position in the shooter's frame; under 1 degree = straight).
  ['Cut direction', (e) => e._dir || null, ['Left', 'Straight', 'Right']],
  ...GROUPS.slice(1).filter(([t]) => t !== 'CB path').map(([t, f]) => [SHORT[t] || t, f, ORDER[t] || []]),
  ['What mattered', (e) => (e.eff && e.eff.m ? Object.keys(MW).filter((k) => e.eff.m[k]) : null), Object.keys(MW)],
  // The pattern report's "decided it" test (the effect removed entirely, or
  // the other shaft). Shown only when a Big finding sets it, so the tree
  // holds exactly the shots that finding counted.
  ['Decided by', (e) => (e.eff ? DEC.filter((k) => e.eff[k]) : null), ['throw', 'squirt', 'swerve', 'spin', 'cue'], true],
];
const pass = (e, sel) => FILTERS.every(([t, f]) => {
  const want = sel[t];
  if (!want) return true;
  const v = f(e);
  return Array.isArray(v) ? (want === 'nothing small' ? v.length === 0 : v.includes(want)) : v === want;
});

export function initTree({ $, workerCall, replay, clothColor, ballColor }) {
  const box = $('tree');
  if (!box) return () => {};
  const cv = $('treeCv'), info = $('treeInfo');
  let items = [], sel = -1, view = null, fsel = {}, opened = false;

  async function open(preset) {
    box.style.display = 'block';
    // A Big finding opens the tree with its filters set (keys are pattern
    // report group titles or tree filter names).
    // Cheat shots are unscored, so they start hidden; the Cheat filter shows them.
    if (!opened) { fsel = { Cheat: 'Cheat off' }; opened = true; }
    if (preset && typeof preset === 'object' && !(preset instanceof Event)) {
      fsel = { Cheat: 'Cheat off' };
      for (const [k, v] of Object.entries(preset)) fsel[SHORT[k] || k] = v;
      if ($('treeFilt')) $('treeFilt').style.display = 'flex';
    }
    sel = -1; info.innerHTML = '';
    const log = loadLog().filter((e) => e.sh).slice(-MAXN);
    if (!log.length) {
      items = []; draw();
      info.innerHTML = '<p class="mute">No shots in the tree yet. Shots are added from now on, each one as you call it.</p>';
      return;
    }
    info.innerHTML = `<p class="mute">Re-simulating ${log.length} shot${log.length > 1 ? 's' : ''}…</p>`;
    const paths = await workerCall({ tree: log.map((e) => e.sh) });
    items = log.map((e, i) => ({ e, p: paths[i] })).filter((x) => x.p && x.p.cb.length);
    // Shooter's frame: origin at the cue ball, cue direction up, x to the right.
    for (const it of items) {
      const { setup, theta } = it.e.sh;
      const c = Math.cos(theta), s = Math.sin(theta);
      const T = (p) => { const dx = p[0] - setup.cb[0], dy = p[1] - setup.cb[1]; return [dx * s - dy * c, dx * c + dy * s]; };
      it.cb = it.p.cb.map(T); it.ob = it.p.ob.map(T);
      it.obAt = T(setup.ob); it.pk = it.p.pocket && T(it.p.pocket);
      if (it.pk) { const ang = Math.atan2(it.pk[0] - it.obAt[0], it.pk[1] - it.obAt[1]) / (Math.PI / 180); it.e._dir = Math.abs(ang) < 1 ? 'Straight' : ang > 0 ? 'Right' : 'Left'; }
    }
    buildFilters();
    info.innerHTML = hint();
    draw();
  }
  const hint = () => { if ($('treeFBtn')) { const k0 = Object.keys(fsel).length; $('treeFBtn').textContent = k0 ? `Filters (${k0})` : 'Filters'; } const n = items.filter((it) => pass(it.e, fsel)).length, k = Object.keys(fsel).length; const sh = items.filter((it) => pass(it.e, fsel)), rt = sh.filter((it) => it.e.right).length, pc = sh.length ? Math.round((100 * rt) / sh.length) : 0; return `<p class="mute"><b class="tpct">${rt} of ${sh.length} right (${pc}%)</b> ${k ? `· ${n} of ${items.length} shots match ${Object.entries(fsel).map(([t, v]) => `${t}: ${(t === 'What mattered' && MW[v]) || (t === 'Decided by' && DECW[v]) || v}`).join(', ')}.` : ''} Cue line straight up from the cue ball. White: cue ball to contact. Green: you called it right; red: wrong. Tap a path to see that shot.</p>`; };

  function fit() {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    let xmax = 0.3, ymax = 0.5;
    for (const it of items) for (const q of [...it.cb, ...it.ob]) { xmax = Math.max(xmax, Math.abs(q[0])); ymax = Math.max(ymax, q[1]); }
    xmax = Math.min(xmax, 2.6); ymax = Math.min(ymax, 3.0);
    const pad = 14, base = h - 22;
    const k = Math.min((w / 2 - pad) / xmax, (base - pad) / ymax);
    view = { dpr, w, h, k, cx: w / 2, base };
  }
  const S = (q) => [view.cx + q[0] * view.k, view.base - q[1] * view.k];

  function line(g, pts, color, width) {
    if (pts.length < 2) return;
    g.strokeStyle = color; g.lineWidth = width; g.beginPath();
    pts.forEach((q, i) => { const [x, y] = S(q); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }
  function ball(g, q, color, ring) {
    const [x, y] = S(q), r = Math.max(3, R * view.k);
    g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (ring) { g.strokeStyle = ring; g.lineWidth = 1; g.stroke(); }
  }

  function draw() {
    fit();
    const g = cv.getContext('2d');
    g.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    const it0 = items[sel];
    g.fillStyle = it0 ? shadeHex(clothColor(it0.e.sh.cloth), 0.55) : '#0d1512';
    g.fillRect(0, 0, view.w, view.h);
    // the cue line
    g.setLineDash([4, 6]); line(g, [[0, 0], [0, 3.2]], 'rgba(255,255,255,.18)', 1); g.setLineDash([]);
    const shown = items.filter((it) => pass(it.e, fsel));
    const dim = sel >= 0 ? 0.25 : 1;
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const it of shown) line(g, it.cb, `rgba(255,255,255,${0.22 * dim})`, 1);
    // greens first, reds on top so misses are never hidden
    for (const it of shown) if (it.e.right) line(g, it.ob, `rgba(70,200,110,${0.4 * dim})`, 1.5);
    for (const it of shown) if (!it.e.right) line(g, it.ob, `rgba(235,80,70,${0.5 * dim})`, 1.5);
    ball(g, [0, 0], '#f4f1e8');
    if (it0) {
      const col = it0.e.right ? '#46c86e' : '#eb5046';
      if (it0.pk) { const [x, y] = S(it0.pk); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, Math.max(6, 0.06 * view.k), 0, 7); g.stroke(); }
      // the cue, behind the cue ball (wood or carbon)
      const carbon = it0.e.shaft === 'carbon';
      const tipX = it0.e.a * R * 1.3;
      line(g, [[tipX, -R * 1.1], [tipX, -R * 1.1 - 2]], carbon ? '#111' : '#d8c08a', Math.max(3, 0.013 * view.k));
      line(g, it0.cb, '#fff', 2.5);
      line(g, it0.ob, col, 3);
      ball(g, it0.cb[it0.cb.length - 1], 'rgba(244,241,232,.5)');
      ball(g, it0.obAt, ballColor(it0.e.sh.num), '#fff');
      ball(g, [0, 0], '#f4f1e8', '#000');
    }
  }

  function shadeHex(hex, k) {
    return '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  }

  function details(it) {
    const e = it.e, m = e.eff && e.eff.m;
    const mat = m ? Object.keys(MW).filter((k) => m[k]) : null;
    const tip = `<svg width="54" height="54" viewBox="-1.1 -1.1 2.2 2.2" class="tipsv"><circle r="1" fill="#eee"/><line x1="-1" x2="1" y1="0" y2="0" stroke="#0003" stroke-width=".03"/><line y1="-1" y2="1" x1="0" x2="0" stroke="#0003" stroke-width=".03"/><circle cx="${(e.a || 0).toFixed(3)}" cy="${(-(e.b || 0)).toFixed(3)}" r=".23" fill="#2a6fd6"/></svg>`;
    const cm = (v) => (v == null ? '–' : `${(v * 100).toFixed(0)} cm`);
    info.innerHTML = `<div class="tsel">${tip}<div>
      <b style="color:${e.right ? 'var(--in)' : 'var(--out)'}">You called ${WORDS[e.call] || e.call}; it was ${e.truth === 'in' ? 'in' : WORDS[e.truth] || e.truth}.</b><br>
      Cut ${e.cut.toFixed(0)}° · cue ball to object ball ${cm(e.dist)} · object ball to pocket ${cm(e.pdist)}<br>
      ${e.speed != null ? (e.speed < 0.9 ? 'Soft' : e.speed < 1.9 ? 'Medium' : 'Hard') : e.speedWord} (${(e.speed || 0).toFixed(1)} m/s) · cue up ${(e.el || 0).toFixed(0)}°<br>
      Cloth: ${e.condName.toLowerCase()}${e.sh.cloth ? ` (${e.sh.cloth})` : ''} · Balls: ${e.ballK < 0.87 ? 'clean' : e.ballK < 1.3 ? 'used' : 'dirty'} · Cue: ${e.shaft === 'carbon' ? 'carbon fiber' : 'wood'}<br>
      ${mat ? `What mattered: ${mat.length ? mat.map((k) => MW[k]).join(', ') : 'nothing small'}.` : ''}
      </div></div><button id="treeReplay">Replay on the table</button>`;
    $('treeReplay').onclick = () => { box.style.display = 'none'; replay(e); };
  }

  function pick(ev) {
    if (!view || !items.length) return;
    const r = cv.getBoundingClientRect();
    const x = ev.clientX - r.left, y = ev.clientY - r.top;
    let best = -1, bd = 16;
    items.forEach((it, i) => {
      if (!pass(it.e, fsel)) return;
      for (const pts of [it.ob, it.cb]) for (let j = 1; j < pts.length; j++) {
        const d = segDist(x, y, S(pts[j - 1]), S(pts[j]));
        if (d < bd || (d === bd && pts === it.ob)) { bd = d; best = i; }
      }
    });
    if (best < 0 || best === sel) { sel = -1; info.innerHTML = hint(); }
    else { sel = best; details(items[sel]); }
    draw();
  }
  cv.addEventListener('click', pick);
  // Build one select per filter, listing only values present in the log.
  function buildFilters() {
    const box2 = $('treeFilt'); if (!box2) return;
    const all = items.map((it) => it.e);
    box2.innerHTML = '';
    for (const [t, f, order, hidden, always] of FILTERS) {
      if (hidden && !fsel[t]) continue;
      const seen = new Set();
      for (const e of all) { const v = f(e); if (Array.isArray(v)) { v.forEach((x) => seen.add(x)); if (!v.length) seen.add('nothing small'); } else if (v != null) seen.add(v); }
      if (always) order.forEach((v) => seen.add(v));
      if (seen.size < 2 && !fsel[t]) continue;
      const vals = [...seen].sort((x, y) => (order.indexOf(x) + 1 || 99) - (order.indexOf(y) + 1 || 99));
      const lab = document.createElement('label');
      const opts = ['<option value="">all</option>', ...vals.map((v) => `<option value="${v}"${fsel[t] === v ? ' selected' : ''}>${(t === 'What mattered' && MW[v]) || (t === 'Decided by' && DECW[v]) || v}</option>`)].join('');
      lab.innerHTML = `<span>${t}</span><select>${opts}</select>`;
      lab.querySelector('select').onchange = (ev) => { if (ev.target.value) fsel[t] = ev.target.value; else delete fsel[t]; sel = -1; info.innerHTML = hint(); draw(); };
      box2.appendChild(lab);
    }
    const reset = document.createElement('button'); reset.textContent = 'Clear filters';
    reset.onclick = () => { fsel = {}; sel = -1; buildFilters(); info.innerHTML = hint(); draw(); };
    box2.appendChild(reset);
  }
  if ($('treeFBtn')) $('treeFBtn').onclick = () => { const b2 = $('treeFilt'); b2.style.display = b2.style.display === 'flex' ? 'none' : 'flex'; requestAnimationFrame(draw); };
  $('treeClose').onclick = () => { box.style.display = 'none'; };
  window.addEventListener('resize', () => { if (box.style.display === 'block') draw(); });
  return open;
}

function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}
