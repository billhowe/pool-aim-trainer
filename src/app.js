import * as THREE from '../vendor/three.module.min.js';
import { logShot, renderReport, clearLog } from './patterns.js?v=2737f6895a';
import { initTree } from './tree.js?v=2737f6895a';
import { DEFAULTS, CONDITIONS, SHAFTS, TIP_R, shaftKey, BALL_K, ballWord, ballDirt, applyConditions, lagTime, cushionE, buildTable, makeBall, strike } from './physics.js?v=2737f6895a';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
const DEG = Math.PI / 180;
let P = applyConditions(DEFAULTS, 'standard');
let TABLE = buildTable(P);
const R = P.R;
let L = P.L, W = P.W;
const $ = (id) => document.getElementById(id);
const MODE = window.PAT_MODE || 'trainer';

// ------------------------------------------------------------------ settings & score
const store = {
  get(k, d) { try { const v = localStorage.getItem('pat.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pat.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
};
const settings = Object.assign({ difficulty: 'medium', english: true, model: 'measured', speed: 1, cond: 'random', pathCB: false, pathAfter: false, preview: false, call3: true, cue: 'random', balls: 'random' }, store.get('settings', {}));
// Cue type: 'random' (default) picks wood or carbon fiber 50/50 for each shot.
const pickBallK = () => (BALL_K[settings.balls] ?? BALL_K.clean + Math.random() * (BALL_K.dirty - BALL_K.clean));
const pickShaft = () => (settings.cue === 'random' || !settings.cue ? (Math.random() < 0.5 ? 'wood' : 'carbon') : shaftKey(settings.cue));
const pickCond = () => { const k = Object.keys(CONDITIONS); return settings.cond === 'random' || !CONDITIONS[settings.cond] ? k[Math.floor(Math.random() * k.length)] : settings.cond; };
let score = Object.assign({ right: 0, total: 0, streak: 0, best: 0 }, store.get('score', {}));

// ------------------------------------------------------------------ renderer & scene
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0f0d);
scene.fog = new THREE.Fog(0x0b0f0d, 6, 14);
const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 30);

scene.add(new THREE.HemisphereLight(0xfff4e0, 0x1a1410, 0.75));
// floor
{
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0x1c1612, roughness: 0.9 }));
  floor.position.set(L / 2, W / 2, -0.76); floor.receiveShadow = true; scene.add(floor);
}

// ------------------------------------------------------------------ table geometry
// Cloth texture. style: 'clean' (new worsted), 'dusty' (older cloth with a
// little chalk dust), 'napped' (thick wool bar cloth: fuzzier, chalk marks).
// The differences are deliberately faint.
function feltTexture(base, style = 'clean') {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  const amp = style === 'napped' ? 22 : style === 'dusty' ? 16 : 10;
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amp;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  if (style === 'napped') { // short fibres
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * S, y = Math.random() * S, a = Math.random() * 6.28;
      g.strokeStyle = `rgba(255,255,255,${0.025 + Math.random() * 0.03})`; g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 3, y + Math.sin(a) * 3); g.stroke();
    }
  }
  if (style !== 'clean') { // chalk dust specks
    const n = style === 'napped' ? 60 : 30;
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(150,200,255,${0.05 + Math.random() * 0.06})`;
      g.beginPath(); g.arc(Math.random() * S, Math.random() * S, 0.6 + Math.random() * 1.4, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(24, 12);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const CLOTHS = [
  { name: 'green', c: '#1d6b46' }, { name: 'tournament blue', c: '#1f5c9e' }, { name: 'burgundy', c: '#4a1420' },
  { name: 'steel grey', c: '#3a444c' }, { name: 'teal', c: '#146a6c' }, { name: 'olive', c: '#56602a' },
];
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
let clothColor = CLOTHS[0].c, clothKey = '';
function setCloth(color, style) {
  const key = color + style;
  if (key === clothKey) return;
  clothKey = key; clothColor = color;
  for (const [m, col] of [[clothMat, color], [cushMat, shade(color, 0.9)]]) {
    if (m.map) m.map.dispose();
    m.map = feltTexture(col, style); m.needsUpdate = true;
  }
  clothMat.roughness = style === 'napped' ? 1 : 0.95;
}

// Outline of a rectangle with circular notches (inward or outward) at the pockets.
function notchedOutline(x0, y0, x1, y1, holes, outward) {
  const per = [];
  const sides = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
  for (const [ax, ay, bx, by] of sides) {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 0.002);
    for (let i = 0; i < n; i++) per.push([ax + (bx - ax) * i / n, ay + (by - ay) * i / n]);
  }
  const inside = (p) => holes.findIndex((h) => Math.hypot(p[0] - h.c[0], p[1] - h.c[1]) < h.r);
  // rotate start to a point outside all holes
  let s0 = per.findIndex((p) => inside(p) < 0);
  const seq = per.slice(s0).concat(per.slice(0, s0));
  const out = [];
  const inRect = (p) => p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1;
  for (let i = 0; i < seq.length; i++) {
    const h = inside(seq[i]);
    if (h < 0) { out.push(seq[i]); continue; }
    let j = i; while (j < seq.length && inside(seq[j]) === h) j++;
    const H = holes[h];
    const a1 = Math.atan2(seq[i][1] - H.c[1], seq[i][0] - H.c[0]);
    const pEnd = seq[Math.min(j, seq.length - 1)];
    let a2 = Math.atan2(pEnd[1] - H.c[1], pEnd[0] - H.c[0]);
    // choose arc direction: midpoint inside rect for inward notches, outside for outward
    const tryDir = (dir) => {
      let d = a2 - a1; if (dir > 0 && d < 0) d += 2 * Math.PI; if (dir < 0 && d > 0) d -= 2 * Math.PI;
      return d;
    };
    let d = tryDir(1);
    const mid = [H.c[0] + H.r * Math.cos(a1 + d / 2), H.c[1] + H.r * Math.sin(a1 + d / 2)];
    if (inRect(mid) === !!outward) d = tryDir(-1);
    const n = 28;
    for (let k = 0; k <= n; k++) out.push([H.c[0] + H.r * Math.cos(a1 + d * k / n), H.c[1] + H.r * Math.sin(a1 + d * k / n)]);
    i = j - 1;
  }
  return out;
}
const toShape = (pts) => { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.closePath(); return s; };
const toPath = (pts) => { const s = new THREE.Path(); pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.closePath(); return s; };

const BACK = 0.052; // cushion depth behind the nose line
const RAIL = 0.13; // wood rail width
const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
const cushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
let tableGroup = null, holes = [], cushionPolys = [], builtFor = null;
function buildTableMeshes() {
  if (builtFor === `${L}x${W}`) return;
  builtFor = `${L}x${W}`;
  if (tableGroup) {
    scene.remove(tableGroup);
    tableGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  tableGroup = new THREE.Group();
  scene.add(tableGroup);
  // Three-lamp fixture (two on a bar box), wide and even so the far
  // pockets read clearly from the shooter's end.
  const lampXs = L > 2.2 ? [L / 6, L / 2, 5 * L / 6] : [L * 0.25, L * 0.75];
  for (const x of lampXs) {
    const s = new THREE.SpotLight(0xfff1d6, 4.2, 0, 1.15, 0.7, 1.0);
    s.position.set(x, W / 2, 1.05);
    s.target.position.set(x, W / 2, 0);
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.bias = -0.0004;
    s.shadow.camera.near = 0.5; s.shadow.camera.far = 1.3;
    tableGroup.add(s, s.target);
    // lamp shade
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.16, 32, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x0f3d2a, side: THREE.DoubleSide, roughness: 0.6 }));
    shade.rotation.x = Math.PI / 2; shade.position.set(x, W / 2, 1.12);
    tableGroup.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 8), new THREE.MeshBasicMaterial({ color: 0xfff6e0 }));
    bulb.position.set(x, W / 2, 1.1); tableGroup.add(bulb);
  }

  holes = TABLE.pockets.map((p) => p.hole);
  {
    const cloth = new THREE.Mesh(new THREE.ShapeGeometry(toShape(notchedOutline(-BACK, -BACK, L + BACK, W + BACK, holes, false))), clothMat);
    cloth.receiveShadow = true; tableGroup.add(cloth);
  }
  // Cushions: one prism per rail section, nose line to back line, with the jaws.
  cushionPolys = [];
  {
    const mat = cushMat;
    const rails = TABLE.segs.filter((s) => s.kind === 'rail');
    const jaws = TABLE.segs.filter((s) => s.kind === 'jaw');
    const eq = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
    for (const r of rails) {
      const ja = jaws.find((j) => eq(j.a, r.a)).b, jb = jaws.find((j) => eq(j.a, r.b)).b;
      // outward normal of this rail
      const mx = (r.a[0] + r.b[0]) / 2, my = (r.a[1] + r.b[1]) / 2;
      const horiz = Math.abs(r.a[1] - r.b[1]) < 1e-9;
      const on = horiz ? [0, my < W / 2 ? -1 : 1] : [mx < L / 2 ? -1 : 1, 0];
      const back = (p) => horiz ? [p[0], r.a[1] + on[1] * BACK] : [r.a[0] + on[0] * BACK, p[1]];
      const poly = [ja, r.a, r.b, jb, back(jb), back(ja)];
      cushionPolys.push(poly);
      const geo = new THREE.ExtrudeGeometry(toShape(poly), { depth: P.hC + 0.006, bevelEnabled: false });
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; tableGroup.add(m);
    }
  }
  // Wood rails: frame with pocket openings.
  {
    const outer = toShape([[-BACK - RAIL, -BACK - RAIL], [L + BACK + RAIL, -BACK - RAIL], [L + BACK + RAIL, W + BACK + RAIL], [-BACK - RAIL, W + BACK + RAIL]]);
    const woodHoles = holes.map((h) => ({ c: h.c, r: h.r + 0.006 }));
    outer.holes.push(toPath(notchedOutline(-BACK, -BACK, L + BACK, W + BACK, woodHoles, true).reverse()));
    const c = document.createElement('canvas'); c.width = 512; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#4a2a17'; g.fillRect(0, 0, 512, 64);
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(${20 + Math.random() * 40},${10 + Math.random() * 15},0,.35)`; g.beginPath(); const y = Math.random() * 64; g.moveTo(0, y); g.bezierCurveTo(170, y + Math.random() * 8 - 4, 340, y + Math.random() * 8 - 4, 512, y); g.stroke(); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(0.4, 4); tex.colorSpace = THREE.SRGBColorSpace;
    const wood = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: P.hC + 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 }),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: tex, roughness: 0.45, metalness: 0.05 }));
    wood.castShadow = true; wood.receiveShadow = true; tableGroup.add(wood);
    // apron / body
    const body = new THREE.Mesh(new THREE.BoxGeometry(L + 2 * (BACK + RAIL), W + 2 * (BACK + RAIL), 0.2),
      new THREE.MeshStandardMaterial({ color: 0x2e1a0e, roughness: 0.6 }));
    body.position.set(L / 2, W / 2, -0.106); tableGroup.add(body);
    const legGeo = new THREE.BoxGeometry(0.16, 0.16, 0.56);
    for (const [x, y] of [[0.1, 0.1], [L - 0.1, 0.1], [0.1, W - 0.1], [L - 0.1, W - 0.1], [L / 2, 0.1], [L / 2, W - 0.1]]) {
      const leg = new THREE.Mesh(legGeo, body.material); leg.position.set(x, y, -0.48); tableGroup.add(leg);
    }
    // diamonds
    const dm = new THREE.MeshStandardMaterial({ color: 0xf3ead2, roughness: 0.3, metalness: 0.2 });
    const dg = new THREE.CircleGeometry(0.007, 4);
    const zTop = P.hC + 0.016;
    const yIn = -BACK - RAIL * 0.5, yOut = W + BACK + RAIL * 0.5;
    for (let i = 1; i < 8; i++) if (i !== 4) for (const y of [yIn, yOut]) { const d = new THREE.Mesh(dg, dm); d.position.set(L * i / 8, y, zTop); tableGroup.add(d); }
    for (let i = 1; i < 4; i++) for (const x of [-BACK - RAIL * 0.5, L + BACK + RAIL * 0.5]) { const d = new THREE.Mesh(dg, dm); d.position.set(x, W * i / 4, zTop); tableGroup.add(d); }
  }
  // Pocket cups
  {
    const mat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, side: THREE.DoubleSide });
    for (const h of holes) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r * 0.9, 0.16, 32, 1, true), mat);
      cup.rotation.x = Math.PI / 2; cup.position.set(h.c[0], h.c[1], -0.08); tableGroup.add(cup);
      const bottom = new THREE.Mesh(new THREE.CircleGeometry(h.r, 32), mat);
      bottom.position.set(h.c[0], h.c[1], -0.15); tableGroup.add(bottom);
    }
  }

}
setCloth(CLOTHS[0].c, 'clean');
buildTableMeshes();

// ------------------------------------------------------------------ balls & cue
const BALLS = [
  ['#f2c230', 1], ['#1f4fbf', 2], ['#d42a2a', 3], ['#5a2a8a', 4], ['#f07a18', 5], ['#1f7a3a', 6], ['#7a1f1f', 7], ['#151515', 8],
];
function ballTexture(color, num, stripe, dirty) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = stripe ? '#f4f1e8' : color; g.fillRect(0, 0, 512, 256);
  if (stripe) { g.fillStyle = color; g.fillRect(0, 70, 512, 116); }
  if (num != null) {
    for (const cx of [128, 384]) {
      g.save(); g.translate(cx, 128); g.scale(0.5, 1);
      g.fillStyle = '#f4f1e8'; g.beginPath(); g.arc(0, 0, 44, 0, 7); g.fill(); g.restore();
      g.fillStyle = '#111'; g.font = 'bold 52px Barlow Condensed, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(cx, 130); g.scale(0.5, 1); g.fillText(String(num), 0, 0); g.restore();
    }
  } else {
    // cue ball: six small red dots so spin is visible
    g.fillStyle = '#c0262d';
    for (const [x, y] of [[0, 128], [128, 128], [256, 128], [384, 128], [64, 20], [320, 236]]) {
      g.save(); g.translate(x, y); g.scale(0.5, 1); g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill(); g.restore();
    }
  }
  if (dirty) { // grime film, blotches and chalk smudges, scaled by dirt 0..1
    const d = dirty === true ? 1 : dirty;
    g.fillStyle = `rgba(150,120,70,${0.16 * d})`; g.fillRect(0, 0, 512, 256); // overall yellowed film
    for (let i = 0; i < Math.round(70 * d); i++) {
      const x = Math.random() * 512, y = 20 + Math.random() * 216, r = 6 + Math.random() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(85,62,32,${(0.10 + Math.random() * 0.12) * (0.4 + 0.6 * d)})`); gr.addColorStop(1, 'rgba(85,62,32,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let i = 0; i < Math.round(14 * d); i++) { // blue chalk marks
      g.fillStyle = `rgba(50,110,210,${0.3 + 0.25 * Math.random()})`;
      g.save(); g.translate(Math.random() * 512, 30 + Math.random() * 196); g.scale(0.5, 1);
      g.beginPath(); g.arc(0, 0, 3 + Math.random() * 5, 0, 7); g.fill(); g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const sphere = new THREE.SphereGeometry(R, 48, 32);
sphere.rotateX(Math.PI / 2); // texture poles along z
const cueBall = new THREE.Mesh(sphere, new THREE.MeshPhysicalMaterial({ map: ballTexture('#fff', null), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 }));
const objBall = new THREE.Mesh(sphere, new THREE.MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 }));
for (const b of [cueBall, objBall]) { b.castShadow = true; b.receiveShadow = true; scene.add(b); }
const objTextures = [];
for (let n = 1; n <= 15; n++) { const [col] = BALLS[(n - 1) % 8]; objTextures.push(ballTexture(col, n, n > 8)); }
const cueTex = { clean: cueBall.material.map };
// Ball dirt d in 0..1 (from the ball friction): grime and chalk specks scale
// with d, and the gloss dulls. Kept subtle on purpose.
function setBalls(num, d) {
  setTipDirt(d);
  for (const m of [objBall.material, cueBall.material]) if (m.map && m.map.userData.dirty) m.map.dispose();
  const [col] = BALLS[(num - 1) % 8];
  const dirty = d > 0.04;
  const t = dirty ? ballTexture(col, num, num > 8, d) : objTextures[num - 1];
  if (dirty) t.userData.dirty = true;
  objBall.material.map = t;
  const ct = dirty ? ballTexture('#fff', null, false, d) : cueTex.clean;
  if (dirty) ct.userData.dirty = true;
  cueBall.material.map = ct;
  for (const m of [objBall.material, cueBall.material]) {
    m.clearcoat = 1 - 0.6 * d; m.clearcoatRoughness = 0.08 + 0.3 * d; m.roughness = 0.18 + 0.12 * d; m.needsUpdate = true;
  }
}

// Cue stick, built along +y then oriented. Tip at local origin.
const cue = new THREE.Group();
{
  const parts = [
    [0.0065, 0.0065, 0.011, 0x2a6fd6], // chalked tip
    [0.0065, 0.0066, 0.022, 0xf2efe6], // ferrule
    [0.0066, 0.0105, 0.68, 0xe9cf9e], // maple shaft
    [0.0105, 0.0110, 0.02, 0xd9d2c2], // joint
    [0.0110, 0.0140, 0.5, 0x3a1d10], // forearm
    [0.0140, 0.0150, 0.25, 0x111111], // wrap
  ];
  let y = 0;
  for (const [r0, r1, h, col] of parts) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, 24), new THREE.MeshStandardMaterial({ color: col, roughness: col === 0xe9cf9e ? 0.35 : 0.5 }));
    m.position.y = -(y + h / 2); // extends toward -y (back), tip at 0
    m.castShadow = true; cue.add(m); y += h;
  }
  scene.add(cue);
}
// Shaft colour follows the shaft setting: maple for wood, black for carbon.
function setShaftLook(key) {
  const mat = cue.children[2].material;
  if (key === 'carbon') { mat.color.setHex(0x161616); mat.roughness = 0.28; }
  else { mat.color.setHex(0xe9cf9e); mat.roughness = 0.35; }
}

// Bridge hand, drawn abstractly: a closed loop around the shaft (the index
// finger) over a rounded mound (the hand) resting on the cloth. Its distance
// from the cue ball shows the stroke length, and so the speed: the stroke
// accelerates at a constant STROKE_A from rest at the end of the backswing,
// so the tip reaches the ball at V0 after a stroke of V0^2 / (2 STROKE_A).
const STROKE_A = 6.5;       // m/s^2: a 2.0 m/s cue (hard draw) needs a 31 cm stroke
const STROKE_MIN = 0.02;    // m: shortest stroke drawn (softest shots)
const BRIDGE_GAP = 0.03;    // m: tip-to-loop gap at the end of the backswing
const FOLLOW = 0.17;        // m: follow-through past the contact point
const bridge = new THREE.Group();
{
  const skin = new THREE.MeshStandardMaterial({ color: 0x8a6a55, roughness: 0.85, transparent: true, opacity: 0.6, depthWrite: false });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.0098, 0.0028, 10, 32), skin);
  loop.name = 'loop'; loop.castShadow = true;
  const hand = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16), skin);
  hand.name = 'hand'; hand.castShadow = true;
  bridge.add(loop, hand);
  scene.add(bridge);
}
function strokeLength(V0) { return Math.max(STROKE_MIN, V0 * V0 / (2 * STROKE_A)); }
function placeBridge(setup, theta) {
  const el = setup.el;
  const d = new THREE.Vector3(Math.cos(theta) * Math.cos(el), Math.sin(theta) * Math.cos(el), -Math.sin(el));
  const { tip } = placeCue(setup, theta, strokeLength(setup.V0) + BRIDGE_GAP);
  const p = tip.clone().addScaledVector(d, -0.008);
  const loop = bridge.getObjectByName('loop'), hand = bridge.getObjectByName('hand');
  loop.position.copy(p);
  loop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
  // hand: behind and below the loop, resting on the cloth, top just under the loop
  const top = Math.max(0.012, p.z - 0.0098);
  hand.position.set(p.x - d.x * 0.01, p.y - d.y * 0.01, 0);
  hand.rotation.set(0, 0, theta);
  hand.scale.set(0.04, 0.03, top);
}

// ------------------------------------------------------------------ overlays (2D)
const mapC = $('map'), mapG = mapC.getContext('2d');
const tipC = $('tip'), tipG = tipC.getContext('2d');

// Grime on the inset cue ball, fixed per shot so redraws don't flicker.
let tipDirt = { d: 0, spots: [] };
function setTipDirt(d) {
  const spots = [];
  for (let i = 0; i < Math.round(26 * d); i++) {
    const t = Math.random() * 7, q = Math.sqrt(Math.random()) * 0.9;
    spots.push([q * Math.cos(t), q * Math.sin(t), 0.04 + Math.random() * 0.1, Math.random() < 0.18]);
  }
  tipDirt = { d, spots };
}
function drawTip(a, b) {
  const g = tipG, S = tipC.width, c = S / 2, r = S * 0.44;
  g.clearRect(0, 0, S, S);
  const grd = g.createRadialGradient(c - r * 0.3, c - r * 0.35, r * 0.1, c, c, r);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(1, '#c9c6bc');
  g.fillStyle = grd; g.beginPath(); g.arc(c, c, r, 0, 7); g.fill();
  if (tipDirt.d > 0.04) {
    g.save(); g.beginPath(); g.arc(c, c, r, 0, 7); g.clip();
    g.fillStyle = `rgba(150,120,70,${0.22 * tipDirt.d})`; g.fillRect(0, 0, S, S);
    for (const [x, y, rr, chalk] of tipDirt.spots) {
      const px = c + x * r, py = c + y * r, pr = rr * r;
      if (chalk) { g.fillStyle = 'rgba(50,110,210,.45)'; g.beginPath(); g.arc(px, py, pr * 0.35, 0, 7); g.fill(); continue; }
      const gr = g.createRadialGradient(px, py, 0, px, py, pr);
      gr.addColorStop(0, `rgba(85,62,32,${0.12 + 0.18 * tipDirt.d})`); gr.addColorStop(1, 'rgba(85,62,32,0)');
      g.fillStyle = gr; g.fillRect(px - pr, py - pr, 2 * pr, 2 * pr);
    }
    g.restore();
  }
  g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(c - r, c); g.lineTo(c + r, c); g.moveTo(c, c - r); g.lineTo(c, c + r); g.stroke();
  g.setLineDash([6, 6]); g.beginPath(); g.arc(c, c, r * 0.5, 0, 7); g.stroke(); g.setLineDash([]);
  const tipR = (0.0065 / R) * r;
  g.fillStyle = 'rgba(42,111,214,.92)'; g.beginPath(); g.arc(c + a * r, c - b * r, tipR, 0, 7); g.fill();
  g.strokeStyle = '#0b2f66'; g.lineWidth = 2; g.stroke();
}

const NARROW = window.matchMedia('(max-width:760px)');
let mapRot = 0; // multiples of 90 deg, chosen so the shot points up the map
function drawMap(shot, trails) {
  const portrait = mapRot % 2 === 1;
  const pad = 0.17;
  const TW = L + 2 * pad, TH = W + 2 * pad;
  const cw = mapC.width;
  const ch = Math.round(cw * (portrait ? TW / TH : TH / TW));
  if (mapC.height !== ch) mapC.height = ch;
  mapC.style.width = portrait && !NARROW.matches ? '56%' : '100%';
  mapC.style.margin = '0 auto';
  const g = mapG;
  const s = cw / (portrait ? TH : TW);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cw, ch);
  // table -> canvas: rotate by mapRot*90 around centre, y up
  g.translate(cw / 2, ch / 2); g.rotate(mapRot * Math.PI / 2); g.scale(s, -s); g.translate(-L / 2, -W / 2);
  g.fillStyle = '#4a2a17'; g.fillRect(-pad, -pad, L + 2 * pad, W + 2 * pad);
  g.fillStyle = clothColor; g.fillRect(-BACK, -BACK, L + 2 * BACK, W + 2 * BACK);
  g.fillStyle = shade(clothColor, 0.82);
  for (const poly of cushionPolys) { g.beginPath(); poly.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.fill(); }
  TABLE.pockets.forEach((pk, i) => {
    g.fillStyle = '#050505'; g.beginPath(); g.arc(pk.hole.c[0], pk.hole.c[1], pk.hole.r * 0.8, 0, 7); g.fill();
    if (shot && i === shot.setup.pocket) {
      g.strokeStyle = '#4fb3ff'; g.lineWidth = 0.022; g.beginPath(); g.arc(pk.hole.c[0], pk.hole.c[1], pk.hole.r * 1.25, 0, 7); g.stroke();
      g.fillStyle = 'rgba(79,179,255,.35)'; g.beginPath(); g.arc(pk.hole.c[0], pk.hole.c[1], pk.hole.r * 1.25, 0, 7); g.fill();
    }
  });
  if (!shot) return;
  if (trails) {
    g.lineWidth = 0.008; g.lineJoin = 'round';
    const draw = (k, col) => {
      g.strokeStyle = col; g.beginPath();
      trails.forEach((f, i) => { const p = f.b[k].p; i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
      g.stroke();
    };
    draw(0, 'rgba(255,255,255,.75)');
    draw(1, BALLS[(shot.num - 1) % 8][0]);
  }
  const ballAt = (p, col) => { g.fillStyle = col; g.beginPath(); g.arc(p[0], p[1], R * 1.25, 0, 7); g.fill(); g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 0.004; g.stroke(); };
  if (!shot) return; // startup: empty table only
  ballAt(shot.setup.ob, BALLS[(shot.num - 1) % 8][0]);
  ballAt(shot.setup.cb, '#f6f4ee');
}

// Dr. Dave's speed categories (drdavepoolinfo.com/faq/speed/typical)
function powerWord(v) { return v < 0.9 ? 'Soft' : v < 1.9 ? 'Medium' : 'Hard'; } // Dr. Dave's slow/medium/fast cut-offs

// ------------------------------------------------------------------ camera rig
let rig = null; // { eye, fwd, baseYaw, basePitch }
let look = { yaw: 0, pitch: 0, rise: 0, side: 0 };
function setCamera() {
  if (!rig) return;
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const hf = 50 * DEG; // about a normal-lens view; wider lenses shrink the balls
  camera.fov = Math.min(80, Math.max(34, 2 * Math.atan(Math.tan(hf / 2) / aspect) / DEG));
  camera.aspect = aspect; camera.updateProjectionMatrix();
  const yaw = rig.yaw, pitch = rig.pitch;
  const d = [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];
  if ((look.rise <= 0 && look.side === 0) || !rig.mid) {
    camera.position.set(...rig.eye);
    camera.lookAt(rig.eye[0] + d[0], rig.eye[1] + d[1], rig.eye[2] + d[2]);
    return;
  }
  // Temporary views, orbiting about the middle of the cue ball - object ball
  // line: rise lifts the eye to 65 degrees above the table (standing over the
  // shot); side swings it up to 90 degrees around for a side view. Both start
  // exactly at the cue view, and the aim never changes.
  const er = smooth(look.rise), es = Math.sign(look.side) * smooth(Math.abs(look.side));
  const pv = [rig.mid[0], rig.mid[1], R];
  const v0 = rig.eye.map((x, i) => x - pv[i]);
  const h0 = Math.hypot(v0[0], v0[1]);
  const az = Math.atan2(v0[1], v0[0]) + es * Math.PI / 2;
  const el0 = Math.atan2(v0[2], h0);
  const el = el0 + (65 * DEG - el0) * er;
  const dist = Math.hypot(h0, v0[2]) * (1 + 0.3 * er + 0.25 * Math.abs(es));
  const eye = [pv[0] + dist * Math.cos(el) * Math.cos(az), pv[1] + dist * Math.cos(el) * Math.sin(az), pv[2] + dist * Math.sin(el)];
  const ahead = h0;
  const t0 = [rig.eye[0] + d[0] * ahead, rig.eye[1] + d[1] * ahead, rig.eye[2] + d[2] * ahead];
  const w = Math.max(er, Math.abs(es));
  const tgt = t0.map((v, i) => v + (pv[i] - v) * w);
  camera.position.set(...eye);
  camera.lookAt(...tgt);
}
const smooth = (x) => x * x * (3 - 2 * x);
// The raised and side views are temporary: while a finger, mouse button,
// scroll or down-arrow holds them the view stays; let go and it sinks back to
// the cue view in about half a second.
const riseHold = { drag: false, key: false, wheelUntil: 0 };
let riseLast = 0;
function sinkRise(now) {
  const dt = Math.min(0.05, (now - (riseLast || now)) / 1000); riseLast = now;
  if ((look.rise <= 0 && look.side === 0) || riseHold.drag || riseHold.key || now < riseHold.wheelUntil) return;
  look.rise = Math.max(0, look.rise - dt * 2.2);
  look.side = look.side > 0 ? Math.max(0, look.side - dt * 2.2) : Math.min(0, look.side + dt * 2.2);
  setCamera();
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  setCamera();
}
window.addEventListener('resize', resize);

// drag to look
{
  let drag = null;
  // While held, a vertical drag stands you up over the shot (down = rise) and a
  // horizontal drag swings round for a side view; half the screen is the full
  // range of each. Let go and the view sinks back to the cue.
  canvas.addEventListener('pointerdown', (e) => { riseHold.drag = true; drag = { x: e.clientX, y: e.clientY, side: look.side, rise: look.rise }; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = (camera.fov * DEG) / canvas.clientHeight;
    look.side = Math.max(-1, Math.min(1, drag.side - (e.clientX - drag.x) / (0.5 * canvas.clientWidth)));
    look.rise = Math.max(0, Math.min(1, drag.rise + (e.clientY - drag.y) / (0.5 * canvas.clientHeight)));
    setCamera();
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); look.rise = Math.max(0, Math.min(1, look.rise + e.deltaY / 600)); look.side = Math.max(-1, Math.min(1, look.side - e.deltaX / 600)); riseHold.wheelUntil = performance.now() + 700; setCamera(); }, { passive: false });
  const end = () => { drag = null; riseHold.drag = false; canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('dblclick', () => { look = { yaw: 0, pitch: 0, rise: 0, side: 0 }; setCamera(); });
}

// ------------------------------------------------------------------ path overlays
// Cue ball to first contact: a ball-wide translucent column ending in a
// round tip (the cue ball where it meets the object ball). After contact:
// thin lines on the cloth for both balls.
const pathGroup = new THREE.Group(); scene.add(pathGroup);
const colMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, roughness: 0.6, depthWrite: false });
function clearPaths() {
  for (const o of [...pathGroup.children]) { pathGroup.remove(o); o.geometry.dispose(); if (o.material !== colMat) o.material.dispose(); }
}
function buildPaths() {
  clearPaths();
  if (!shot) return;
  const fr = shot.outcome.sim.frames;
  const hit = shot.outcome.sim.events.find((e) => e.type === 'ball');
  const iHit = hit ? Math.min(fr.length - 1, Math.ceil(hit.t * 120)) : fr.length - 1;
  const pts = (k, i0, i1, z) => {
    const out = [];
    for (let i = i0; i <= i1; i++) {
      const b = fr[i].b[k];
      if (b.s === 'pocketed') break;
      const p = new THREE.Vector3(b.p[0], b.p[1], z);
      if (!out.length || out[out.length - 1].distanceTo(p) > 0.004) out.push(p);
    }
    return out;
  };
  if (settings.pathCB) {
    const p = pts(0, 0, iHit, R);
    if (hit) p.push(new THREE.Vector3(hit.p[0], hit.p[1], R)); // exact contact position
    if (p.length >= 2) {
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), Math.min(400, p.length * 2), R, 24, false), colMat);
      tube.renderOrder = 2; pathGroup.add(tube);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 16), colMat);
      tip.position.copy(p[p.length - 1]); tip.renderOrder = 2; pathGroup.add(tip);
    }
  }
  if (settings.pathAfter && hit) {
    const line = (k, color) => {
      const p = pts(k, iHit, fr.length - 1, 0.004);
      if (p.length < 2) return;
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), Math.min(600, p.length * 2), 0.0035, 6, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
      pathGroup.add(m);
    };
    line(0, 0xffffff);
    line(1, new THREE.Color(BALLS[(shot.num - 1) % 8][0]));
  }
}
function updatePaths() {
  const on = (settings.pathCB || settings.pathAfter) && shot && phase !== 'loading';
  if (on) buildPaths(); else clearPaths();
  $('tgCB').setAttribute('aria-pressed', settings.pathCB);
  $('tgAfter').setAttribute('aria-pressed', settings.pathAfter);
}

// ------------------------------------------------------------------ shot lifecycle
let worker = null;
let pending = new Map();
let reqId = 0;
function workerCall(msg) {
  if (!worker) {
    worker = new Worker(new URL('./worker.js?v=2737f6895a', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const r = pending.get(e.data.id); pending.delete(e.data.id); r && r(e.data.shot); };
  }
  const id = ++reqId;
  return new Promise((res) => { pending.set(id, res); worker.postMessage({ id, ...msg }); });
}
function requestShot() {
  const seed = (Math.random() * 2 ** 32) >>> 0;
  return workerCall({ seed, settings: { difficulty: settings.difficulty, english: settings.english, model: settings.model, cond: pickCond(), shaft: pickShaft(), ballK: pickBallK() } });
}
let nextShot = null; // promise of the following shot
let shot = null;
let phase = 'idle'; // aim | play | done
let play = null;

function placeCue(setup, theta, pull) {
  const el = setup.el;
  const d = new THREE.Vector3(Math.cos(theta) * Math.cos(el), Math.sin(theta) * Math.cos(el), -Math.sin(el));
  const right = new THREE.Vector3(Math.sin(theta), -Math.cos(theta), 0);
  const up = new THREE.Vector3(Math.cos(theta) * Math.sin(el), Math.sin(theta) * Math.sin(el), Math.cos(el));
  const C = new THREE.Vector3(setup.cb[0], setup.cb[1], R);
  const Q = C.clone().addScaledVector(right, setup.a * R).addScaledVector(up, setup.b * R);
  // The tip is a dome of radius TIP_R touching the ball at Q, so the cue axis
  // runs through the dome's centre, offset (R + TIP_R)/R times the contact
  // offset: a real cue sits about 30% further off-centre than the contact point.
  const c = R * Math.sqrt(Math.max(0, 1 - setup.a ** 2 - setup.b ** 2));
  const n = Q.clone().addScaledVector(d, -c).sub(C).normalize(); // contact point on the ball surface
  const T = C.clone().addScaledVector(n, R + TIP_R);
  const tip = T.addScaledVector(d, TIP_R - pull);
  cue.position.copy(tip);
  cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
  return { d, Q, tip };
}

function showShot(s) {
  shot = s;
  P = { ...applyConditions({ ...DEFAULTS, endMass: SHAFTS[shaftKey(s.shaft)].endMass }, s.cond), throwK: s.ballK ?? 1 };
  TABLE = buildTable(P);
  L = P.L; W = P.W;
  buildTableMeshes();
  const C = CONDITIONS[s.cond];
  $('cName').textContent = C.name;
  $('cDesc').textContent = C.desc.charAt(0).toLowerCase() + C.desc.slice(1) + (C.size === 7 ? '' : ', 9 ft table');
  { const k = s.ballK ?? 1, w = ballWord(k);
    $('cBalls').textContent = w[0].toUpperCase() + w.slice(1); $('cBalls').className = `bw-${w}`;
    $('cDirt').style.width = `${Math.round(8 + 92 * ballDirt(k))}%`; }
  $('cCue').textContent = shaftKey(s.shaft) === 'carbon' ? 'Carbon fiber' : 'Wood';
  $('cClothN').innerHTML = `<span class="nw">speed ${C.tableSpeed}</span> · <span class="nw">lag ${lagTime(P).toFixed(1)} s</span><br><span class="nw">slide μ ${C.muS.toFixed(2)}</span><br><span class="nw">rail e ${cushionE(1, P).toFixed(2)}</span>`;
  $('cBallsN').textContent = `ball friction ×${(s.ballK ?? 1).toFixed(2)}`;
  shot.num = s.num || 1 + Math.floor(Math.random() * 15);
  const cloth = CLOTHS.find((c) => c.name === s.cloth) || CLOTHS[Math.floor(Math.random() * CLOTHS.length)];
  shot.clothName = cloth.name;
  setCloth(cloth.c, { slow: 'dusty', bar: 'napped' }[s.cond] || 'clean');
  setBalls(shot.num, ballDirt(s.ballK ?? 1));
  setShaftLook(shaftKey(s.shaft));
  const { setup, theta } = s;
  // Random resting orientations; the simulation's rotation is applied on top
  // of these during playback so the balls never jump at the stroke.
  const randQ = () => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), Math.random() * 6.28);
  shot.q0 = [randQ(), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.random() * 6.28).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (Math.random() - 0.5) * 0.6))];
  cueBall.position.set(setup.cb[0], setup.cb[1], R); cueBall.quaternion.copy(shot.q0[0]); cueBall.visible = true;
  objBall.position.set(setup.ob[0], setup.ob[1], R);
  objBall.quaternion.copy(shot.q0[1]);
  objBall.visible = true;
  placeBridge(setup, theta);
  const { d, Q } = placeCue(setup, theta, 0.012);
  // Eye: above the cue, chin-over-cue stance, ~0.8 m behind the tip.
  const dh = new THREE.Vector3(Math.cos(theta), Math.sin(theta), 0);
  // chin-over-cue stance; the eye stays at least 0.45 m in front of the
  // bridge hand so the hand is in view on long (hard) strokes
  const back = Math.max(0.6, (strokeLength(setup.V0) + BRIDGE_GAP) * Math.cos(setup.el) + 0.45);
  const cueZ = Q.z + back * Math.tan(setup.el);
  const eye = [Q.x - dh.x * back, Q.y - dh.y * back, cueZ + 0.12];
  // pitch: look toward a point along the cue line near the object ball distance
  const dOb = Math.hypot(setup.ob[0] - setup.cb[0], setup.ob[1] - setup.cb[1]);
  const ahead = back + Math.min(dOb, 1.6) * 0.8;
  const pitch = -Math.atan2(eye[2] - R, ahead) - 2 * DEG;
  rig = { eye, yaw: theta, pitch, mid: [(setup.cb[0] + setup.ob[0]) / 2, (setup.cb[1] + setup.ob[1]) / 2] };
  look = { yaw: 0, pitch: 0, rise: 0, side: 0 };
  setCamera();
  void d;
  // HUD
  drawTip(setup.a, setup.b);
  const probe = makeBall(0, 0, 0);
  const info = strike(probe, { theta: 0, a: setup.a, b: setup.b, V0: setup.V0, el: setup.el }, P);
  shot.cbSpeed = info.speed;
  // Cue numbers: end mass, and this shot's squirt (cue ball deflection) from
  // the side offset; zero for a centre-line hit.
  { const sq = Math.abs(info.squirtDeg);
    $('cCueN').innerHTML = `<span class="nw">end mass ${Math.round(SHAFTS[shaftKey(s.shaft)].endMass * 1000)} g</span><br><span class="nw">squirt ${sq < 0.05 ? '0' : sq.toFixed(1)}°${sq < 0.05 ? ' (no side)' : ''}</span>`; }
  $('pwFill').style.height = `${Math.min(100, (info.speed / 4.5) * 100)}%`;
  $('pwWord').textContent = powerWord(info.speed);
  $('pwNum').textContent = `${info.speed.toFixed(1)} m/s · cue up ${(setup.el / DEG).toFixed(0)}°`;
  // map orientation: rotate so the shot direction is closest to "up"
  const ang = ((theta / DEG) % 360 + 360) % 360; // 0 = +x
  mapRot = Math.round(((ang - 90) + 360) % 360 / 90) % 4;
  // On a phone the map stands the table on end (longways) to fit the narrow
  // top row: pick whichever of the two portrait turns points the shot most up.
  if (NARROW.matches && mapRot % 2 === 0) {
    const f = (((ang - 90) + 360) % 360) / 90;
    const dist = (r) => Math.min(Math.abs(f - r), 4 - Math.abs(f - r));
    mapRot = dist(1) <= dist(3) ? 1 : 3;
  }
  drawMap(shot, null);
  phase = 'aim';
  updatePaths();
  $('bet').style.display = MODE === 'describe' ? 'none' : 'flex';
  if (typeof sideBetButtons === 'function') sideBetButtons();
  $('res').style.display = 'none'; $('status').style.display = 'none';
  shot.aidCB = !!settings.pathCB; shot.aidCheat = !!settings.pathAfter;
  if ($('nav')) $('nav').style.display = '';
  if (MODE === 'describe') $('shoot').style.display = 'flex';
}

async function newShot() {
  phase = 'loading';
  $('bet').style.display = 'none'; $('res').style.display = 'none';
  const t0 = performance.now();
  let s = nextShot ? await nextShot : null;
  if (!s || s.model !== settings.model || (settings.cond !== 'random' && s.cond !== settings.cond)) s = null;
  while (!s) {
    $('status').style.display = 'block';
    s = await requestShot();
  }
  if (performance.now() - t0 > 150) $('status').style.display = 'none';
  showShot(s);
  nextShot = requestShot();
}

// What actually happened, in the terms of the call. A miss is "thick" or
// "thin" by which side of the make window the cue was aimed: thick is the
// edge nearer the object ball's centre. A miss from inside the window (the
// cue ball or a cushion interfered after contact) has no side, so either
// side call counts as right.
// Near-straight shots (cut under 8 degrees) have no clear thick or thin, so
// the call is which side of the pocket the object ball misses, as the shooter
// sees it. Aiming left of the window (counter-clockwise, higher angle) hits
// the object ball left of centre and sends it right, and vice versa.
const STRAIGHT_CUT = 8;
function isStraight(s) { return Math.abs(s.setup.cut) < STRAIGHT_CUT; }
function truth(s) {
  if (s.outcome.made) return 'in';
  const { win, setup } = s;
  if (!win || (s.theta >= win.lo && s.theta <= win.hi)) return 'miss';
  if (isStraight(s)) return s.theta > win.hi ? 'right' : 'left';
  const thC = Math.atan2(setup.ob[1] - setup.cb[1], setup.ob[0] - setup.cb[0]);
  const thickIsLo = Math.abs(win.lo - thC) < Math.abs(win.hi - thC);
  return (s.theta < win.lo) === thickIsLo ? 'thick' : 'thin';
}
const round6 = (v) => (typeof v === 'number' ? (Number.isFinite(v) ? +v.toPrecision(9) : v) : Array.isArray(v) ? v.map(round6) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round6(x)])) : v);
function callRight(call, t) {
  if (call === 'in' || t === 'in') return call === t;
  return call === 'miss' || t === 'miss' || call === t;
}
function bet(call) {
  if (phase !== 'aim') return;
  if (call === true) call = 'in'; else if (call === false) call = 'miss';
  shot.call = call;
  $('bet').style.display = 'none';
  startPlayback();
}

function startPlayback() {
  phase = 'play';
  updatePaths();
  play = { t0: performance.now(), stroke: 0.55, frames: shot.outcome.sim.frames, drop: [null, null] };
  look = { yaw: 0, pitch: 0, rise: look.rise, side: look.side };
}

function finish() {
  phase = 'done';
  if (MODE !== 'describe' && shot.scored == null) {
    const right = callRight(shot.call, truth(shot));
    // A call made with Cheat (the after-contact paths) showing is not scored
    // and is left out of the patterns and the shot tree.
    if (!shot.aidCheat) {
      score.total++; if (right) { score.right++; score.streak++; score.best = Math.max(score.best, score.streak); } else score.streak = 0;
      store.set('score', score);
    }
    shot.scored = right;
    const { setup: su, theta: th } = shot;
    const thO = Math.atan2(su.ob[1] - su.cb[1], su.ob[0] - su.cb[0]);
    const cutSign = Math.sign(Math.sin(thO - th)); // +1: object ball goes left
    logShot({
      t: Date.now(), call: shot.call, truth: truth(shot), right,
      cut: Math.abs(su.cut), dist: Math.hypot(su.ob[0] - su.cb[0], su.ob[1] - su.cb[1]),
      pdist: TABLE.pockets[su.pocket] ? Math.hypot(TABLE.pockets[su.pocket].C[0] - su.ob[0], TABLE.pockets[su.pocket].C[1] - su.ob[1]) : null,
      speed: shot.cbSpeed, speedWord: powerWord(shot.cbSpeed), a: su.a, b: su.b, el: su.el / DEG,
      inside: su.a * cutSign < 0, cond: shot.cond, condName: CONDITIONS[shot.cond].name,
      shaft: shaftKey(shot.shaft), shaftName: SHAFTS[shaftKey(shot.shaft)].name, difficulty: settings.difficulty,
      ballK: shot.ballK ?? 1,
      eff: shot.effects ? { throw: shot.effects.throw, squirt: shot.effects.squirt, swerve: shot.effects.swerve, cue: shot.effects.cue, spin: shot.effects.spin, centreMade: shot.effects.centreMade, m: shot.effects.m } : null,
      made: shot.outcome.made,
      cheat: !!shot.aidCheat, cbPath: !!shot.aidCB,
      // The whole shot, enough to re-simulate it exactly (shot tree, replays).
      sh: round6({ setup: su, theta: th, theta0: shot.theta0, win: shot.win, errDeg: shot.errDeg, side: shot.side, ghostOffsetDeg: shot.ghostOffsetDeg, aimFromCenterDeg: shot.aimFromCenterDeg, cond: shot.cond, shaft: shot.shaft, ballK: shot.ballK, model: shot.model, num: shot.num, cloth: shot.clothName }),
    });
  }
  renderScore();
  drawMap(shot, shot.outcome.sim.frames);
  const made = shot.outcome.made;
  const tr = truth(shot);
  $('rVerdict').textContent = made ? 'In' : ({ thick: 'Missed thick', thin: 'Missed thin', left: 'Missed left', right: 'Missed right' })[tr] || 'Missed';
  $('rVerdict').style.color = made ? 'var(--in)' : 'var(--out)';
  $('rCall').textContent = MODE === 'describe' ? '' : shot.scored ? `You called it` : `You called ${{ in: 'in', miss: 'miss', thick: 'too thick', thin: 'too thin', left: 'miss left', right: 'miss right' }[shot.call]}`;
  $('rCall').style.color = shot.scored ? 'var(--in)' : 'var(--out)';
  if (MODE !== 'describe' && shot.aidCheat) $('rCall').textContent += ' · cheat on, not scored';
  // Outline the result box green for a right call, red for a wrong one, with
  // a short pulse on a right call.
  { const rb = $('res'); rb.classList.remove('ok', 'bad', 'pulse');
    if (MODE !== 'describe' && shot.scored != null) { rb.classList.add(shot.scored ? 'ok' : 'bad'); if (shot.scored) { void rb.offsetWidth; rb.classList.add('pulse'); } } }
  const { win, setup } = shot;
  const dGhost = Math.hypot(setup.ob[0] - setup.cb[0], setup.ob[1] - setup.cb[1]) - 2 * R;
  const mm = (rad) => { const v = Math.abs(rad * dGhost * 1000); return v < 10 ? v.toFixed(1) : v.toFixed(0); };
  const items = [];
  const thC = Math.atan2(setup.ob[1] - setup.cb[1], setup.ob[0] - setup.cb[0]);
  if (MODE === 'describe') items.push(...(shot.aimNote ? [shot.aimNote] : []));
  // "thick" side = towards the object ball centre
  const thickIsLo = win ? Math.abs(win.lo - thC) < Math.abs(win.hi - thC) : true;
  if (!win) {
    items.push('There is no make window for this shot: at this speed and spin no cue angle within 6° of the ghost-ball line drops it in the marked pocket.');
  } else if (shot.theta < win.lo || shot.theta > win.hi) {
    const off = shot.theta < win.lo ? win.lo - shot.theta : shot.theta - win.hi;
    const side = isStraight(shot) ? (shot.theta > win.hi ? 'far left' : 'far right') : (shot.theta < win.lo) === thickIsLo ? 'thick' : 'thin';
    items.push(`Aim was ${(off / DEG).toFixed(2)}° too ${side} (${mm(off)} mm at the object ball).`);
  } else {
    const toLo = shot.theta - win.lo, toHi = win.hi - shot.theta;
    const near = toLo < toHi ? 'lo' : 'hi';
    const side = isStraight(shot) ? (near === 'hi' ? 'left' : 'right') : (near === 'lo') === thickIsLo ? 'thick' : 'thin';
    items.push(`Aim was inside the window, ${(Math.min(toLo, toHi) / DEG).toFixed(2)}° (${mm(Math.min(toLo, toHi))} mm) from the ${side} edge.`);
  }
  if (win) {
  if (made !== (shot.theta >= win.lo && shot.theta <= win.hi)) items.push('The cue ball or a cushion changed the outcome after the first contact.');
  items.push(`Make window ${(win.width / DEG).toFixed(2)}° of cue angle, about ${mm(win.width)} mm of ghost-ball position.`);
  const ghostDeg = shot.ghostOffsetDeg;
  items.push(`Cut ${Math.abs(setup.cut).toFixed(0)}°. The window's centre sits ${Math.abs(ghostDeg).toFixed(2)}° (${mm(ghostDeg * DEG)} mm) ${ghostDeg * (thickIsLo ? 1 : -1) > 0 ? 'thinner' : 'thicker'} than the ghost-ball line to the pocket centre (throw, squirt, swerve and the pocket's shape combined).`);
  }
  const ev = shot.outcome.sim.events.find((e) => e.type === 'ball');
  if (ev && ev.roll1 != null) {
    const r = ev.roll1;
    const kind = r < -0.05 ? `draw (spin ratio ${r.toFixed(2)})` : r < 0.15 ? 'stun (almost no spin)' : r < 0.9 ? `partial follow (spin ratio ${r.toFixed(2)})` : 'natural roll';
    items.push(`Cue ball reached the object ball at ${ev.speed1.toFixed(1)} m/s with ${kind}.`);
  }
  { const sq = strike(makeBall(0, 0, 0), { theta: 0, a: setup.a, b: setup.b, V0: setup.V0, el: setup.el }, P).squirtDeg;
    if (Math.abs(setup.a) > 0.05) items.push(`Squirt ${Math.abs(sq).toFixed(1)}° (${SHAFTS[shaftKey(shot.shaft)].name.toLowerCase()}); swerve from the ${(setup.el / DEG).toFixed(0)}° cue elevation then curves the cue ball back.`); }
  if (ev) items.push(`Throw at contact ${ev.throwDeg.toFixed(1)}° (ball-ball friction μ ${ev.mu.toFixed(3)}${ev.stuck ? ', contact gripped' : ''}).`);
  if (shot.effects) {
    const ef = shot.effects, made2 = made ? 'missed' : 'gone in';
    const names = { throw: 'throw', squirt: 'squirt', swerve: 'swerve' };
    const hit = Object.keys(names).filter((k) => ef[k]).map((k) => names[k]);
    const other = SHAFTS[ef.otherCue] ? SHAFTS[ef.otherCue].name.toLowerCase() : 'other shaft';
    let line = hit.length
      ? `Decided by ${hit.join(' and ')}: without ${hit.length > 1 ? 'any one of them' : 'it'}, the same aim would have ${made2}.`
      : 'No single effect decided it: removing throw, squirt or swerve alone gives the same result.';
    line += ef.cue ? ` With a ${other} the result would flip.` : ` A ${other} gives the same result.`;
    if (ef.spin) line += ` Hit centre ball with the same aim, it would have ${made2}.`;
    items.push(line);
  }
  items.push(`Cloth: ${CONDITIONS[shot.cond].name.toLowerCase()} (lag ${lagTime(P).toFixed(1)} s) · Balls: ${ballWord(shot.ballK ?? 1)} · Cue: ${shaftKey(shot.shaft) === 'carbon' ? 'carbon fiber' : 'wood'}.`);
  if (shot.outcome.cbPocket >= 0) items.push('The cue ball scratched.');
  if (shot.outcome.obPocket >= 0 && !made) items.push('The object ball dropped in a different pocket.');
  // Brief heading: which reasonable change (side spin, cue angle, dirt,
  // shaft, speed) alone would have flipped the result. Same aim each time.
  if (shot.effects && shot.effects.m) {
    const m = shot.effects.m;
    const why = { squirt: 'half a tip more or less side spin', swerve: 'the cue 4° higher or lower', throw: 'cleaner or dirtier balls', deflection: 'the other shaft', power: 'a stroke 20% softer or harder' };
    const ks = Object.keys(why).filter((k) => m[k]);
    items.unshift(ks.length
      ? `<b class="mat">What mattered: ${ks.map((k) => (k === 'deflection' ? 'shaft type' : k)).join(', ')}.</b> <span class="mute">Each alone would have flipped it: ${ks.map((k) => why[k]).join('; ')}.</span>`
      : '<b class="mat">What mattered: nothing small.</b> <span class="mute">No half-tip of spin, 4° of cue angle, change of ball dirt, other shaft or 20% of speed would have flipped it.</span>');
  }
  $('rList').innerHTML = items.map((t) => `<li>${t}</li>`).join('');
  $('res').style.display = 'block';
  if ($('nav')) $('nav').style.display = 'none';
  if (MODE === 'describe') { $('bNext').style.display = 'none'; $('dPanel').style.display = 'block'; }
  else $('bNext').focus({ preventScroll: true });
}

function renderScore() {
  $('sScore').textContent = `${score.right}/${score.total}`;
  $('sPct').textContent = score.total ? `${Math.round((100 * score.right) / score.total)}%` : '–';
  $('sStreak').textContent = `${score.streak}`;
  $('sStreak').title = `Best ${score.best}`;
}

// ------------------------------------------------------------------ animation
const qTmp = new THREE.Quaternion();
function applyFrame(f, tSim) {
  [cueBall, objBall].forEach((m, k) => {
    const b = f.b[k];
    if (b.s === 'pocketed' && b.pk >= 0) {
      if (play.drop[k] == null) play.drop[k] = tSim;
      const dt = tSim - play.drop[k];
      m.position.set(b.p[0], b.p[1], R - 0.5 * 9.81 * dt * dt);
      if (m.position.z < -0.12) m.visible = false;
    } else {
      m.position.set(b.p[0], b.p[1], R);
    }
    qTmp.set(b.q[1], b.q[2], b.q[3], b.q[0]);
    m.quaternion.copy(qTmp).multiply(shot.q0[k]);
  });
}

function tick(now) {
  requestAnimationFrame(tick);
  sinkRise(now);
  if (phase === 'play' && play) {
    const el = (now - play.t0) / 1000;
    const { setup, theta } = shot;
    const sp = settings.speed;
    const D = strokeLength(setup.V0), a = setup.V0 * setup.V0 / (2 * D);
    const tFwd = setup.V0 / a;                 // forward stroke duration
    const tBack = 0.7, tHold = 0.25;           // backswing and pause, real time
    const tPre = tBack + tHold + tFwd / sp;
    play.stroke = tPre;
    if (el < tBack) {
      const k = el / tBack;
      placeCue(setup, theta, 0.012 + (D - 0.012) * (1 - Math.cos(k * Math.PI)) / 2);
    } else if (el < tBack + tHold) {
      placeCue(setup, theta, D);
    } else if (el < tPre) {
      const t = (el - tBack - tHold) * sp;     // constant acceleration from rest
      placeCue(setup, theta, D - 0.5 * a * t * t);
    } else {
      const tSim = (el - tPre) * sp;
      // After impact the cue keeps (M - e m)/(M + m) of its speed for a centre
      // hit (about half), then the stroke decelerates evenly to a stop.
      const v1 = setup.V0 * (P.M - P.eTip * P.m) / (P.M + P.m);
      const el0 = setup.el, c = R * Math.sqrt(Math.max(0, 1 - setup.a ** 2 - setup.b ** 2));
      const zQ = R + setup.b * R * Math.cos(el0);
      const F = Math.min(FOLLOW, el0 > 0.001 ? c + (zQ - 0.008) / Math.sin(el0) : FOLLOW);
      const T = 2 * F / Math.max(v1, 0.05);
      const tt = Math.min(tSim, T);
      placeCue(setup, theta, -(v1 * tt - v1 * tt * tt / (2 * T)));
      const fr = play.frames;
      let i = Math.min(fr.length - 1, Math.floor(tSim * 120));
      applyFrame(fr[i], tSim);
      if (i >= fr.length - 1 && tSim > fr[fr.length - 1].t + 0.3) { play = null; finish(); }
    }
  }
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ controls
$('bIn').onclick = () => bet(true);
$('bOut').onclick = () => bet(false);
$('bNext').onclick = () => newShot();
$('bReplay').onclick = () => { if (phase !== 'done') return; showShotState(); startPlayback(); $('res').style.display = 'none'; };
function showShotState() {
  const { setup } = shot;
  cueBall.position.set(setup.cb[0], setup.cb[1], R); cueBall.visible = true; cueBall.quaternion.copy(shot.q0[0]);
  objBall.quaternion.copy(shot.q0[1]);
  objBall.position.set(setup.ob[0], setup.ob[1], R); objBall.visible = true;
}
$('gear').onclick = () => { const s = $('settings'); s.style.display = s.style.display === 'block' ? 'none' : 'block'; };
$('setClose').onclick = () => { $('settings').style.display = 'none'; };
// Tapping or clicking anywhere outside an open panel closes it.
document.addEventListener('pointerdown', (e) => {
  for (const [id, opener] of [['settings', 'gear'], ['rep', 'bPat'], ['tree', 'bTree'], ['rep', 'topPat'], ['tree', 'topTree'], ['tree', 'bTreeR']]) {
    const el = $(id);
    if (!el || el.style.display !== 'block') continue;
    if (el.contains(e.target) || $(opener)?.contains(e.target) || (id === 'rep' && $('patLink')?.contains(e.target)) || (id === 'tree' && $('treeLink')?.contains(e.target))) continue;
    el.style.display = 'none';
  }
}, true);
const bindSel = (id, key, parse, fmt) => {
  const el = $(id); el.value = fmt(settings[key]);
  el.onchange = () => { settings[key] = parse(el.value); store.set('settings', settings); nextShot = null; };
};
bindSel('optDiff', 'difficulty', (v) => v, (v) => v);
bindSel('optEng', 'english', (v) => v === 'on', (v) => (v ? 'on' : 'off'));
bindSel('optModel', 'model', (v) => v, (v) => v);
bindSel('optSpeed', 'speed', (v) => +v, (v) => String(v));
bindSel('optCond', 'cond', (v) => v, (v) => v);
bindSel('optBalls', 'balls', (v) => v, (v) => v);
bindSel('optShaft', 'cue', (v) => v, (v) => v);
bindSel('optCall', 'call3', (v) => v === 'side', (v) => (v ? 'side' : 'inout'));
$('optCall').addEventListener('change', setBetButtons);
function setBetButtons() {
  const side = settings.call3;
  $('bThin').style.display = $('bThick').style.display = side ? '' : 'none';
  $('bOut').style.display = side ? 'none' : '';
  $('keysLine').textContent = side
    ? 'Keys: 1 = left button, 2 or Y = it goes, 3 = right button, Space = next, R = recentre view'
    : 'Keys: → or Y = it goes, ← or N = it misses, Space = next, R = recentre view';
}
setBetButtons();
// Put "too thick" on the side of the object ball's centre as the shooter sees
// it (left of the cue line = counter-clockwise), "too thin" on the other.
function sideBetButtons() {
  if (!shot) return;
  const { setup, theta } = shot;
  const thC = Math.atan2(setup.ob[1] - setup.cb[1], setup.ob[0] - setup.cb[0]);
  if (isStraight(shot)) {
    // left button = object ball misses left, right button = misses right
    $('bThin').textContent = 'Miss left'; $('bThin').dataset.call = 'left'; $('bThin').style.order = 1;
    $('bThick').textContent = 'Miss right'; $('bThick').dataset.call = 'right'; $('bThick').style.order = 3;
  } else {
    const thickLeft = Math.sin(thC - theta) > 0;
    $('bThin').textContent = 'Too thin'; $('bThin').dataset.call = 'thin';
    $('bThick').textContent = 'Too thick'; $('bThick').dataset.call = 'thick';
    $('bThick').style.order = thickLeft ? 1 : 3;
    $('bThin').style.order = thickLeft ? 3 : 1;
  }
  $('bIn').style.order = 2; $('bOut').style.order = 2;
}
// Replay a logged shot exactly as it was (same table, balls, shaft, aim).
async function replayLogged(e) {
  phase = 'loading';
  $('bet').style.display = 'none'; $('res').style.display = 'none'; $('rep').style.display = 'none';
  const s = await workerCall({ replay: e.sh });
  if (e.eff) s.effects = { ...e.eff, otherCue: shaftKey(e.sh.shaft) === 'carbon' ? 'wood' : 'carbon' };
  showShot(s);
  shot.call = e.call; shot.scored = e.right;
  $('bet').style.display = 'none';
  startPlayback();
}
const openTree = initTree({
  $, workerCall, replay: replayLogged,
  clothColor: (name) => (CLOTHS.find((c) => c.name === name) || CLOTHS[0]).c,
  ballColor: (n) => BALLS[((n || 1) - 1) % 8][0],
});
if ($('topTree')) $('topTree').onclick = () => { $('rep').style.display = 'none'; $('settings').style.display = 'none'; openTree(); };
if ($('bTree')) $('bTree').onclick = () => { $('rep').style.display = 'none'; openTree(); };
if ($('treeLink')) $('treeLink').onclick = (e) => { e.preventDefault(); $('settings').style.display = 'none'; openTree(); };
function openReport() { renderReport($('repBody')); $('rep').style.display = 'block'; }
// Tapping a Big finding opens the shot tree filtered to that finding's shots.
$('repBody').addEventListener('click', (ev) => {
  const li = ev.target.closest && ev.target.closest('li[data-f]');
  if (!li) return;
  let f = {}; try { f = JSON.parse(li.dataset.f); } catch { /* ignore */ }
  $('rep').style.display = 'none'; openTree(f);
});
if ($('rep')) {
  $('bPat').onclick = openReport;
  if ($('bTreeR')) $('bTreeR').onclick = () => { $('rep').style.display = 'none'; openTree(); };
  if ($('topPat')) $('topPat').onclick = () => { $('tree').style.display = 'none'; $('settings').style.display = 'none'; openReport(); };
  $('patLink').onclick = (e) => { e.preventDefault(); $('settings').style.display = 'none'; openReport(); };
  $('repClose').onclick = () => { $('rep').style.display = 'none'; };
  $('repClear').onclick = () => { if ($('repClear').dataset.armed) { clearLog(); delete $('repClear').dataset.armed; $('repClear').textContent = 'Clear history'; openReport(); } else { $('repClear').dataset.armed = '1'; $('repClear').textContent = 'Tap again to clear'; } };
}
$('bThin').onclick = () => bet($('bThin').dataset.call || 'thin');
$('bThick').onclick = () => bet($('bThick').dataset.call || 'thick');
for (const [id, key] of [['tgCB', 'pathCB'], ['tgAfter', 'pathAfter']]) {
  $(id).onclick = () => {
    settings[key] = !settings[key]; store.set('settings', settings); updatePaths();
    // Turning an aid on at any point before the call marks the shot.
    if (phase === 'aim' && shot && settings[key]) shot[key === 'pathCB' ? 'aidCB' : 'aidCheat'] = true;
  };
}
$('resetScore').onclick = () => { score = { right: 0, total: 0, streak: 0, best: 0 }; store.set('score', score); renderScore(); };
window.addEventListener('keyup', (e) => { if (e.key === 'ArrowDown') riseHold.key = false; });
window.addEventListener('keydown', (e) => {
  if (['SELECT', 'TEXTAREA', 'INPUT'].includes(e.target.tagName)) return;
  if (MODE === 'describe' && e.key.toLowerCase() !== 'r' && e.key !== 'Escape') return;
  const k = e.key.toLowerCase();
  if (phase === 'aim' && (k === 'arrowright' || k === 'y' || (settings.call3 && k === '2'))) bet(true);
  else if (phase === 'aim' && !settings.call3 && (k === 'arrowleft' || k === 'n')) bet(false);
  else if (phase === 'aim' && settings.call3 && (k === '1' || k === '3')) {
    const want = k === '1' ? '1' : '3';
    const btn = ['bThin', 'bThick'].map($).find((b) => String(b.style.order) === want);
    if (btn) btn.click();
  }
  else if (phase === 'done' && (k === ' ' || k === 'enter')) { e.preventDefault(); newShot(); }
  else if (k === 'arrowdown') { e.preventDefault(); riseHold.key = true; look.rise = Math.min(1, look.rise + 0.25); setCamera(); }
  else if (k === 'r') { look = { yaw: 0, pitch: 0, rise: 0, side: 0 }; setCamera(); }
  else if (k === 'escape') { $('settings').style.display = 'none'; if ($('rep')) $('rep').style.display = 'none'; }
});

renderScore();
resize();
drawMap(null);
requestAnimationFrame(tick);
// Startup: draw the map and tip boxes at their final size and orientation so
// nothing jumps when the first shot arrives.
mapRot = NARROW.matches ? 1 : 0;
try { drawMap(null, null); } catch { /* table not ready */ }
drawTip(0, 0);
if (MODE === 'describe') import('./describe.js?v=2737f6895a').then((m) => m.init({ workerCall, pickShaft, pickBallK, showShot, startPlayback, settings, $, get phase() { return phase; }, set phase(v) { phase = v; } }));
else newShot();
window.__pat = { get shot() { return shot; }, get phase() { return phase; }, get look() { return look; }, bet, showShot };
