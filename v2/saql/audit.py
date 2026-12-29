"""Checks the whole site tree: every picture comes from the C++ renderer, and nothing built is stale.

    python audit.py
"""
import json, re
from pathlib import Path

from native import digest

root = Path(__file__).resolve().parent          # v2/saql
site = root.parent                              # v2
folder = root / 'generated'
PICTURE = {'.png', '.webp', '.jpg', '.jpeg', '.gif', '.avif', '.bmp', '.ico', '.tif', '.tiff', '.heic', '.svg', '.apng', '.jxl', '.webm', '.mp4', '.mov'}
CODE = {'.html', '.htm', '.css', '.js', '.mjs'}


def check(ok, reason):
    if not ok:
        raise SystemExit('FAIL: ' + reason)


def audit():
    check((folder / 'build.json').exists(), 'run python build.py first')
    report = json.loads((folder / 'build.json').read_text('utf8'))
    pictures = {(folder / name).resolve() for name in report['assets']}
    check({'hero.webp', 'gateway.webp'} <= set(report['assets']), 'missing stills')
    for name, info in report['assets'].items():
        p = folder / name
        check(p.is_file() and digest(p.read_bytes()) == info['sha256'], 'missing or stale render ' + name)
    for name, sha in report['sources'].items():
        p = root / name                          # hashes ignore line endings, so a Windows checkout still matches
        check(p.is_file() and digest(p.read_bytes().replace(b'\r\n', b'\n')) == sha, 'missing or stale source ' + name)
    scene = (folder / 'scene.js').read_text('utf8')
    check('"build":"' + report['build'] + '"' in scene, 'scene.js belongs to another build')

    used = set()
    for path in site.rglob('*'):
        if '__pycache__' in path.parts:
            continue
        rel = path.relative_to(site).as_posix()
        check(not path.is_symlink(), 'link leaves the site ' + rel)
        if not path.is_file():
            continue
        if path.suffix.lower() in PICTURE:
            check(path.resolve() in pictures, 'picture without a render record ' + rel)
        if path.suffix.lower() not in CODE or path == folder / 'scene.js':
            continue
        code = path.read_text('utf8')
        check(not re.search(r'data\s*:\s*(?:image|video)/|<image\b|<video\b', code, re.I), 'embedded picture in ' + rel)
        # Inline SVG is allowed for simple interface icons only, so every other picture is a file that can be traced.
        for url in re.findall(r'url\(\s*["\']?([^"\'()\s]+)|(?:src|href|content)="([^"]+\.(?:png|webp|jpe?g|gif|avif|svg|ico))"', code):
            url = next(filter(None, url))
            if url.startswith('#') or re.search(r'\.woff2$', url, re.I):
                continue
            target = (path.parent / re.sub(r'^https://ramiadel\.com/v2/', '', url)).resolve()
            check(target in pictures, f'unknown picture {url} in {rel}')
            used.add(target)
    check(used == pictures, 'rendered but never used: ' + ', '.join(p.name for p in pictures - used))
    return report


if __name__ == '__main__':
    result = audit()
    print('Asset audit OK. Build', result['build'], 'pictures:', ', '.join(result['assets']))
