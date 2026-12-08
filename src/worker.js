// Generates shots off the main thread.
import { DEFAULTS, buildTable, applyConditions } from './physics.js';
import { generateShot, rng } from './shots.js';

self.onmessage = (e) => {
  const { id, settings, seed } = e.data;
  const P = applyConditions({ ...DEFAULTS, bbModel: settings.model }, settings.cond);
  const table = buildTable(P);
  const rand = rng(seed);
  const t0 = performance.now();
  const shot = generateShot(table, rand, { difficulty: settings.difficulty, english: settings.english });
  if (shot) {
    shot.seed = seed;
    shot.genMs = performance.now() - t0;
    shot.model = settings.model;
    shot.cond = settings.cond;
  }
  self.postMessage({ id, shot });
};
