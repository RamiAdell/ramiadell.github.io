"""Browser check of the finished page, always starting from its first screen.

    python verify.py            needs: pip install playwright, and a GPU for the live model

Runs the steps in journey.json at 1440 and 390 px, and once more with WebGL switched off.
Microsoft Edge on Windows, Playwright's Chromium elsewhere. SAQL_BROWSER picks another channel. Nothing is submitted.
"""
import json, os, sys, threading
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import Error as PlaywrightError, sync_playwright

from audit import audit, check, folder, root, site

COUNT = """(() => { const draw = WebGL2RenderingContext.prototype.drawElements; window.saqlDraws = [];
  WebGL2RenderingContext.prototype.drawElements = function (...a) { if (a[0] === this.TRIANGLES) { saqlDraws.push(a[1]); if (saqlDraws.length > 9000) saqlDraws.splice(0, 5000); } return draw.apply(this, a); }; })()"""


class Files(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.webp': 'image/webp', '.woff2': 'font/woff2'}
    protocol_version = 'HTTP/1.1'

    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True


def expected_draws():
    """Triangles per part as C++ built them. A frame at rest must draw exactly these, in this order."""
    scene = json.loads((folder / 'scene.js').read_text('utf8').split('=', 1)[1].strip()[:-1])
    return [sum(6 * p['grids'][k] * p['grids'][k + 1] for k in range(0, len(p['grids']), 2)) for p in scene['parts'] if p['id'] != 'packet']


def run(case):
    width, height, live, base, report, steps, draws = case
    errors, pictures, posts, done = [], set(), [], []
    where = f'{width}px' + ('' if live else ' without WebGL')
    ok = lambda value, reason: check(value, f'{reason} ({where}, after: {done[-1] if done else "load"})')
    gpu = ['--enable-gpu', '--ignore-gpu-blocklist'] + (['--use-angle=d3d11'] if sys.platform == 'win32' else []) if live else ['--disable-3d-apis']
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv('SAQL_BROWSER') or ('msedge' if sys.platform == 'win32' else None), headless=True, args=gpu)
        page = browser.new_page(viewport={'width': width, 'height': height}, reduced_motion='reduce', has_touch=width < 800, is_mobile=width < 800)
        page.set_default_timeout(8000)
        page.add_init_script(COUNT)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda r: posts.append(r.url) if r.method != 'GET' else pictures.add(r.url.split('?')[0]) if r.resource_type in ('image', 'media') else None)
        page.on('response', lambda r: errors.append(f'{r.status} {r.url}') if r.status >= 400 else None)
        allowed = {f'{base}saql/generated/{name}' for name in report['assets']}

        def inspect():
            page.wait_for_timeout(300)
            ok(not errors, 'errors: ' + '; '.join(errors)[:400])
            ok(pictures <= allowed, 'pictures from elsewhere ' + str(pictures - allowed)[:300])
            ok(not posts, 'something was sent ' + str(posts))
            ok(page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'the page scrolls sideways')

        def on_screen(selector, share):
            box = page.locator(selector).first.bounding_box()
            seen = max(0, min(width, box['x'] + box['width']) - max(0, box['x'])) * max(0, min(height, box['y'] + box['height']) - max(0, box['y']))
            ok(seen > share * width * height, selector + ' is not on screen')

        page.goto(base)
        model = f'canvas[data-saql-build="{report["build"]}"]' if live else '#poster.lit'
        page.locator(model).wait_for(state='visible')
        page.wait_for_timeout(600)
        on_screen(model, .2)
        if live:
            ok(page.evaluate(f'saqlDraws.slice(-{len(draws)})') == draws, 'the frame differs from the C++ scene')
        shot = page.screenshot()
        page.add_style_tag(content=model + ' { visibility: hidden !important }').evaluate('s => { s.id = "hide" }')
        ok(page.screenshot() != shot, 'the model is on the page but cannot be seen')
        page.evaluate('document.getElementById("hide").remove()')
        inspect()

        for step in steps:
            try:
                if 'goto' in step:
                    page.evaluate('id => document.querySelector(id).scrollIntoView()', step['goto'])
                if 'click' in step:
                    page.locator(step['click']).first.click()
                if 'wait' in step:
                    page.locator(step['wait']).first.wait_for(state='visible')
                if 'gone' in step:
                    page.locator(step['gone']).first.wait_for(state='hidden')
                if 'text' in step:
                    ok(step['text'] in page.locator(step['wait']).first.inner_text(), 'expected text ' + step['text'])
                if live and 'live' in step:
                    page.locator(step['live']).wait_for(state='visible')
            except PlaywrightError as error:
                ok(False, step['stage'] + ': ' + str(error).split('\n')[0])
            done.append(step['stage'])
            inspect()
        browser.close()
    return dict(viewport=[width, height], webgl=live, draws=len(draws) if live else 0, stages=done)


def verify():
    report, steps = audit(), json.loads((root / 'journey.json').read_text('utf8'))
    server = Server(('127.0.0.1', 0), lambda *a: Files(*a, directory=str(site.parent)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base, draws = f'http://127.0.0.1:{server.server_port}/{site.name}/', expected_draws()
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(run, [(*size, live, base, report, steps, draws) for size, live in (((1440, 900), True), ((390, 844), True), ((1440, 900), False))]))
    print('PASS. Build', report['build'], report['triangles'], 'triangles')
    for r in results:
        print(f"  {r['viewport'][0]} x {r['viewport'][1]}", f"live model, {r['draws']} parts drawn" if r['webgl'] else 'WebGL off, still shown', '-', len(r['stages']), 'steps')


if __name__ == '__main__':
    verify()
