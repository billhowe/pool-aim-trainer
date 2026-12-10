#!/usr/bin/env python3
"""Cache-bust the app's own modules so a browser never mixes old and new files.

GitHub Pages lets browsers cache files for 10 minutes. If app.js updates but a
cached physics.js does not, an import of a new export fails and the page stays
black. Every relative import of our modules (and the HTML script tag) gets
?v=<hash of all src files>, so a new version is fetched as a whole.
Run before each commit: python3 scripts/stamp.py
"""
import hashlib, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
src = sorted((root / 'src').glob('*.js'))
strip = lambda t: re.sub(r"(\./[a-z]+\.js|src/app\.js)\?v=[0-9a-f]+", r"\1", t)
h = hashlib.sha1(b''.join(strip(p.read_text()).encode() for p in src)).hexdigest()[:10]
pat = re.compile(r"(['\"])(\./(?:app|physics|shots|worker|describe|patterns|tree)\.js)(?:\?v=[0-9a-f]+)?(['\"])")
for p in src:
    t = p.read_text(); n = pat.sub(lambda m: f"{m[1]}{m[2]}?v={h}{m[3]}", t)
    if n != t: p.write_text(n)
for name in ['index.html', 'describe.html']:
    p = root / name; t = p.read_text()
    n = re.sub(r'src="src/app\.js(?:\?v=[0-9a-f]+)?"', f'src="src/app.js?v={h}"', t)
    if n != t: p.write_text(n)
print(h)
