import { DEFAULTS, buildTable } from '../src/physics.js';
import { generateShot, rng } from '../src/shots.js';
const T = buildTable(DEFAULTS);
const r = rng(12345);
let made = 0, n = +(process.argv[3]||10), times = [];
for (let i = 0; i < n; i++) {
  const t0 = performance.now();
  const s = generateShot(T, r, { difficulty: process.argv[2] || 'medium' });
  times.push(performance.now() - t0);
  made += s.outcome.made;
  console.log(`pk${s.setup.pocket} cut ${s.setup.cut.toFixed(1)} a=${s.setup.a.toFixed(2)} b=${s.setup.b.toFixed(2)} V0=${s.setup.V0.toFixed(2)} win=${(s.win.width*180/Math.PI).toFixed(2)}° ghostOff=${s.ghostOffsetDeg.toFixed(2)}° err=${s.errDeg.toFixed(2)} ${s.side} made=${s.outcome.made} obPk=${s.outcome.obPocket} cbPk=${s.outcome.cbPocket} ${times.at(-1).toFixed(0)}ms`);
}
console.log('made', made, '/', n, 'avg ms', (times.reduce((a,b)=>a+b)/n).toFixed(0), 'max', Math.max(...times).toFixed(0));
