"""C++ computes every pixel. Python only feeds it the scene and packs the bytes into image files."""
import hashlib, json, re, struct, subprocess, zlib
from array import array
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

KEYS = {'size', 'yaw', 'pitch', 'distance', 'lens', 'target', 'shift', 'exposure', 'glow', 'background',
        'colors', 'parts', 'progress', 'omit', 'only', 'pulses', 'webp'}


def digest(x):
    return hashlib.sha256(x).hexdigest()


def png(w, h, rgba):
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data))
    stride = 4 * w
    if len(rgba) != stride * h:
        raise ValueError('Incomplete render')
    rows = b''.join(b'\0' + rgba[y:y + stride] for y in range(0, len(rgba), stride))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))


def webp(w, h, rgba, quality):
    """Same C++ pixels in a smaller container. Pillow is needed only for this step."""
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.frombytes('RGBA', (w, h), rgba).save(buf, 'WEBP', quality=quality, method=6, alpha_quality=90)
    return buf.getvalue()


def bake(exe, scene):
    """Ambient occlusion and key light per vertex, traced against the closed scene."""
    buf = bytearray(struct.pack('<I', len(scene['parts'])))
    for p in scene['parts']:
        solid = int(p['emit'] == 0 and p['id'] != 'packet')
        buf += struct.pack('<III', solid, len(p['vertices']) // 6, len(p['indices']))
        buf += array('f', p['vertices']).tobytes() + array('I', p['indices']).tobytes()
    out = subprocess.run([str(exe)], input=buf, stdout=subprocess.PIPE, check=True).stdout
    at = 0
    for p in scene['parts']:
        n = len(p['vertices']) // 6 * 2
        p['light'] = list(out[at:at + n])
        at += n
    if at != len(out):
        raise ValueError('Incomplete bake')


def length(points):
    return sum(sum((a - b) ** 2 for a, b in zip(p, q)) ** .5 for p, q in zip(points, points[1:]))


def view(exe, scene, name, cfg, out):
    if not re.fullmatch('[A-Za-z0-9_-]+', name):
        raise ValueError('View id')
    if set(cfg) - KEYS:
        raise ValueError(f'{name}: unknown {set(cfg) - KEYS}')
    ids = {p['id'] for p in scene['parts']}
    w, h = cfg.get('size', [768, 768])
    if not (16 <= w <= 4096 and 16 <= h <= 4096):
        raise ValueError('Size 16..4096')
    colors, moves, pulses = cfg.get('colors', {}), cfg.get('parts', {}), cfg.get('pulses', {})
    only, omit = cfg.get('only'), cfg.get('omit', [])
    group = lambda i: i.split('_')[0]
    unknown = (set(colors) | set(pulses)) - ids
    if unknown:
        raise ValueError(f'{name}: unknown mesh {unknown}')
    parts = [p for p in scene['parts'] if p['id'] != 'packet' and group(p['id']) not in omit and p['id'] not in omit
             and (only is None or group(p['id']) in only or p['id'] in only)]
    paper = cfg.get('background')
    buf = bytearray(struct.pack('<III11fII', w, h, len(parts), cfg.get('yaw', 0), cfg.get('pitch', 0), cfg.get('distance', 20),
                                cfg.get('lens', 4.2), *cfg.get('target', [0, 0, 0]), *cfg.get('shift', [0, 0]),
                                cfg.get('exposure', 1), cfg.get('glow', 1), int(paper is not None), int((paper or '#0').lstrip('#'), 16)))
    for p in parts:
        n = len(p['vertices']) // 6
        c = colors.get(p['id'], p['color'])
        c = int(c.lstrip('#'), 16) if isinstance(c, str) else c
        t = moves.get(p['id'], moves.get(group(p['id']), cfg.get('progress', 0)))
        kind = 1 if p['flow'] else 2 if p['id'] == 'plate_top' else 0
        run = length(scene['paths'][p['id'][6:]]) if p['flow'] else 1
        buf += struct.pack('<IIII4f11f', n, len(p['indices']), c, kind, p['rough'], p['metal'], p['emit'], run,
                           *p['pivot'], *p['travel'], *p['axis'], p['angle'], t)
        beats = pulses.get(p['id'], [])
        buf += struct.pack('<I', len(beats))
        for head in beats:
            buf += struct.pack('<3f', abs(head), 1 if head >= 0 else -1, 2.2)
        light, uv = p['light'], p['uv']
        buf += array('f', p['vertices']).tobytes()
        buf += array('f', (k for i in range(n) for k in (light[2 * i] / 255, light[2 * i + 1] / 255, uv[2 * i], uv[2 * i + 1]))).tobytes()
        buf += array('I', p['indices']).tobytes()
    rgba = subprocess.run([str(exe)], input=buf, stdout=subprocess.PIPE, check=True).stdout
    quality = cfg.get('webp')
    file = out / (name + ('.webp' if quality else '.png'))
    content = webp(w, h, rgba, quality) if quality else png(w, h, rgba)
    file.write_bytes(content)
    return file.name, dict(sha256=digest(content), size=[w, h], bytes=len(content), view=name, renderer='engine/render.cpp')


def render(root, exe, scene, out, names=None):
    views = json.loads((root / 'views.json').read_text('utf8'))
    if 'hero' not in views or len(views) < 2:
        raise ValueError('Define hero and at least one more view in views.json')
    chosen = {k: v for k, v in views.items() if not names or k in names}
    with ThreadPoolExecutor(2) as pool:
        return dict(pool.map(lambda kv: view(exe, scene, kv[0], kv[1], out), chosen.items()))
