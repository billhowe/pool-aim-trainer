# Pool aim trainer

A browser-based pocket billiards aim trainer.

You see the shot from the shooter's eye, looking down the cue. There are no
guide lines. Two small insets show where the tip will strike the cue ball and
how hard the shot is, and an overhead map marks the target pocket. You call
whether the object ball will drop, and then the shot plays out.

The answer comes from a full physics simulation: cue-tip impact, squirt,
swerve, cloth slide and roll, throw, cushions and pocket facings. The model is
built on Shepard's *Amateur Physics for the Amateur Pool Player*. See
[PHYSICS.md](PHYSICS.md) for every equation and its source.

- Play: open `index.html` from any static host. GitHub Pages serves it from `main`.
- Physics checks: `node tests/validate.mjs`
- Shot generator benchmark: `node tests/gen.mjs medium 20`

No build step. Three.js r170 is vendored in `vendor/` (MIT licence).
