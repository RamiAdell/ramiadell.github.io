"""Builds the 3D installation: geometry, baked light, stills and the packed scene for the viewer.

    python build.py            full build
    python build.py hero og    re-render only these views while designing (no release files)

Needs Python 3 and any C++17 compiler (g++, clang++, cl or zig). Set CXX to choose one.
"""
import hashlib, json, math, os, re, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

root = Path(__file__).resolve().parent
from native import bake, digest, render

if sys.byteorder != 'little':
    raise SystemExit('Little-endian build machine required')
only = sys.argv[1:]
out = root / 'generated'
out.mkdir(exist_ok=True)
cxx = os.getenv('CXX') or next((shutil.which(k) for k in ['c++', 'g++', 'clang++', 'cl', 'zig'] if shutil.which(k)), None)
if not cxx:
    raise SystemExit('C++17 compiler unavailable. Set CXX to the executable path. No build claimed.')


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def compile_cpp(source):
    """Compiled tools are cached outside the project, keyed by their sources and compiler."""
    inputs = [source, *sorted((root / 'engine').glob('*.hpp'))]
    key = hashlib.sha256(b''.join(p.read_bytes() for p in inputs) + cxx.encode()).hexdigest()[:20]
    folder = Path(tempfile.gettempdir()) / 'saql-build' / key
    exe = folder / (source.stem + ('.exe' if os.name == 'nt' else ''))
    if exe.exists():
        return exe
    folder.mkdir(parents=True, exist_ok=True)
    kind = Path(cxx).stem.lower()
    if kind == 'cl':
        args = ['/nologo', '/std:c++17', '/O2', '/EHsc', '/I' + str(root), str(source), '/Fe:' + str(exe)]
    else:
        args = (['c++'] if kind == 'zig' else []) + ['-std=c++17', '-O2', '-I', str(root), str(source), '-o', str(exe)]
        args += [] if os.name == 'nt' else ['-pthread']
    subprocess.run([cxx, *args], cwd=folder, check=True)
    return exe


def validate(data):
    ids, vertices, triangles = set(), 0, 0
    for p in data['parts']:
        name, v, i = p['id'], p['vertices'], p['indices']
        require(re.fullmatch('[a-zA-Z0-9_-]+', name) and name not in ids, 'Invalid or duplicate part id ' + name)
        ids.add(name)
        require(v and len(v) % 6 == 0 and all(map(math.isfinite, v)), 'Invalid vertex data ' + name)
        require(i and len(i) % 3 == 0 and min(i) >= 0 and max(i) < len(v) // 6, 'Invalid triangles ' + name)
        require(0 <= p['color'] <= 0xffffff and all(0 <= p[k] <= 1 for k in ('rough', 'metal')), 'Invalid material ' + name)
        require(all(abs(sum(x * x for x in v[j:j + 3]) - 1) < .002 for j in range(3, len(v), 6)), 'Normals must be unit vectors ' + name)
        vertices += len(v) // 6
        triangles += len(i) // 3
    require(ids and triangles, 'Empty mesh')
    for name in data['paths']:
        require('trace_' + name in ids, 'Path without geometry ' + name)
    return sorted(ids), vertices, triangles


def pack(data):
    """Compact form for the browser: integers only, and grid sizes in place of index lists."""
    unit, parts = 5e-4, []
    r = lambda x: round(x, 5)
    for p in data['parts']:
        v, n = p['vertices'], len(p['vertices']) // 6
        q = dict(id=p['id'], color=p['color'], rough=p['rough'], metal=p['metal'], emit=p['emit'], grids=p['grids'],
                 pivot=[*map(r, p['pivot'])], travel=[*map(r, p['travel'])], axis=[*map(r, p['axis'])], angle=r(p['angle']),
                 p=[round(v[6 * i + k] / unit) for i in range(n) for k in range(3)],
                 n=[round(v[6 * i + k] * 127) for i in range(n) for k in range(3, 6)], l=p['light'])
        if p['flow']:
            q['uv'] = [round(x * 255) for x in p['uv']]
        parts.append(q)
    points = lambda a: [[r(k) for k in p] for p in a]
    return dict(version=2, unit=unit, parts=parts, paths={k: points(v) for k, v in data['paths'].items()})


encode = lambda x: json.dumps(x, allow_nan=False, separators=(',', ':'))
with ThreadPoolExecutor(3) as pool:
    product, baker, renderer = pool.map(lambda s: compile_cpp(root / s), ['product.cpp', 'engine/bake.cpp', 'engine/render.cpp'])
data = json.loads(subprocess.check_output([str(product)]))
ids, vertices, triangles = validate(data)
bake(baker, data)
assets = render(root, renderer, data, out, only)
if only:
    raise SystemExit(print(encode(dict(preview=list(assets), vertices=vertices, triangles=triangles))))

packed = pack(data)
packed['build'] = hashlib.sha256(encode(packed).encode()).hexdigest()[:16]
(out / 'scene.js').write_text('window.SAQL_SCENE=' + encode(packed) + ';\n', encoding='utf8', newline='\n')
# Label points are a tiny module of their own, so they also work on the still when WebGL 2 is missing.
anchors = {k: [round(x, 4) for x in v] for k, v in data['anchors'].items()}
(out / 'anchors.js').write_text('export default ' + encode(anchors) + ';\n', encoding='utf8', newline='\n')
for old in out.iterdir():                       # drop stills of views that no longer exist
    if old.suffix in ('.png', '.webp') and old.name not in assets:
        old.unlink()
sources = ['product.cpp', 'views.json', 'build.py', 'native.py', 'generated/scene.js', 'generated/anchors.js',
           *(f'engine/{k}' for k in ('saql.hpp', 'shapes.hpp', 'light.hpp', 'bake.cpp', 'render.cpp', 'viewer.js'))]
report = dict(input='product.cpp', build=packed['build'], vertices=vertices, triangles=triangles, parts=ids,
              assets=assets, sources={k: digest((root / k).read_bytes().replace(b'\r\n', b'\n')) for k in sources})
(out / 'build.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8', newline='\n')
print(encode({k: report[k] for k in ('build', 'vertices', 'triangles')} | dict(parts=len(ids), assets={k: v['bytes'] for k, v in assets.items()})))
