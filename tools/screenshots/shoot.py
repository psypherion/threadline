"""Takes the documentation and store screenshots.

Runs Threadline's real scripts on a plain stand-in chat page (not Claude's
interface) with the browser-extension APIs faked, in real Chrome via Playwright.

    pip install playwright   (uses the Chrome already installed)
    python3 tools/screenshots/shoot.py

Writes PNGs to docs/assets/shots/.
"""
import http.server
import json
import pathlib
import socketserver
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "assets" / "shots"
OUT.mkdir(parents=True, exist_ok=True)
PORT = 8791
W, H = 1280, 800


class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):
        pass


def serve():
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), Quiet)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


manifest = json.loads((ROOT / "extension" / "manifest.json").read_text())
CONTENT = manifest["content_scripts"][0]["js"]


def open_chat(page, scene):
    page.goto(f"http://127.0.0.1:{PORT}/tools/screenshots/mock-chat.html?scene={scene}")
    page.add_style_tag(url="/extension/styles.css")
    for f in CONTENT:
        page.add_script_tag(url=f"/extension/{f}")
    page.wait_for_timeout(900)


def shot(page, name):
    page.screenshot(path=str(OUT / f"{name}.png"))
    print("saved", name)


def main():
    httpd = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": W, "height": H}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("pageerror", lambda e: print("page error:", e))

        # 1. Modes
        open_chat(page, "modes")
        page.evaluate("document.querySelector('.ProseMirror').textContent = 'Make the practice questions a bit harder'")
        page.wait_for_timeout(500)
        shot(page, "modes")

        # 2. Research form
        open_chat(page, "research")
        page.click("text=Research")
        page.wait_for_timeout(300)
        page.evaluate("""() => {
          const pop = document.querySelector('.cf-pop');
          const field = (label) => [...pop.querySelectorAll('.cf-field')].find((d) => d.querySelector('.cf-flabel').textContent === label);
          const pick = (label, items) => { const f = field(label); f.querySelector('.cf-ms-btn').click();
            for (const it of items) [...f.querySelectorAll('.cf-ms-item')].find((r) => r.textContent === it).querySelector('input').click(); };
          pick('Fields', ['Biology', 'Chemistry']);
          field('Fields').querySelector('.cf-ms-btn').click();
          pick('Venues', ['Nature', 'Science', 'PNAS']);
          pop.querySelectorAll('select')[0].value = '2015';
        }""")
        page.wait_for_timeout(300)
        shot(page, "research")

        # 3. Continue
        open_chat(page, "continue")
        page.evaluate("CF.cont.check()")
        page.wait_for_timeout(700)
        shot(page, "continue")

        # 4. Message list
        open_chat(page, "outline")
        page.evaluate("CF.nav.update(); CF.nav.toggleOutline()")
        page.wait_for_timeout(400)
        shot(page, "outline")

        # 5. Fork panel, mid-import
        open_chat(page, "fork")
        page.click(".cf-fab")
        page.wait_for_timeout(700)
        page.evaluate("""() => {
          const log = document.querySelector('.cf-log');
          log.textContent = ['Branch has 6 messages.', 'Artifacts: 1 rebuilt from the chat, 0 published links found.',
            'Uploads: 2 copied.', 'Plan: 3 part(s) to read, then a title and recap. Estimated time: about a minute.',
            'New chat created. You can keep working while it imports; keep this tab open.',
            'Sending part 1 of 3 (about a minute left)', 'Sending part 2 of 3 (under a minute left)'].join('\\n');
          document.querySelector('.cf-status').textContent = 'Sending part 2 of 3 (under a minute left)';
          const fab = document.querySelector('.cf-fab');
          fab.classList.add('cf-busy');
          fab.querySelector('.cf-fab-label').textContent = '2/3 · <1 min';
        }""")
        page.wait_for_timeout(300)
        shot(page, "fork")

        # 6. Pets
        open_chat(page, "pets")
        page.evaluate("""() => {
          const P = CF.pet.pets();
          const xs = [6, 96, 300];
          P.forEach((p, i) => { p.x = xs[i]; p.y = p.floor = 6; p.target = null; p.state = 'idle'; p.until = Infinity; p.busy = false; p.dir = i === 0 ? 1 : -1; });
          CF.pet.startConvo(0, 1, 'gossip');
        }""")
        page.wait_for_timeout(2400)
        page.evaluate("CF.pet.pets()[2].petIt()")
        page.wait_for_timeout(1900)
        shot(page, "pets")

        # 6b. Token counter with its breakdown open
        open_chat(page, "counter")
        page.evaluate("""() => {
          const b = document.querySelector('.ProseMirror');
          b.textContent = 'Can you turn the revision sheet into twenty flashcards, each with a short question on the front and a two-line answer on the back? Keep the wording simple.';
          b.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        page.wait_for_timeout(1300)
        page.hover(".cf-count")
        page.wait_for_timeout(400)
        shot(page, "counter")

        # 6c. Light theme, with a cat telling a fact about this chat
        open_chat(page, "light")
        page.wait_for_timeout(1300)
        page.evaluate("""() => {
          const P = CF.pet.pets();
          P.forEach((p, i) => { p.x = [40, 150][i]; p.y = p.floor = 6; p.target = null; p.state = 'idle'; p.until = Infinity; p.busy = false; p.dir = 1; });
          P[0].petIt();
        }""")
        page.wait_for_timeout(900)
        shot(page, "light")

        # 7. Popup
        popup = ctx.new_page()
        popup.set_viewport_size({"width": 380, "height": 1500})
        popup.add_init_script("""
          window.chrome = {
            runtime: { getManifest: () => ({ name: 'Threadline', version: '%s' })""" % manifest["version"] + """, lastError: null },
            tabs: { query: (q, cb) => cb([{ id: 1, url: 'https://claude.ai/chat/x' }]),
                    sendMessage: (i, m, cb) => cb(m.type === 'cf-state' ? { onChat: true, mode: 'concise', modes: [{ id: 'concise', label: 'Concise' }] } : { ok: true }),
                    create() {}, reload() {} },
            storage: { local: { get: (k, cb) => cb(k === 'cfPet' ? { cfPet: { enabled: true, cats: ['ginger50', 'orange', 'vampire'] } }
                                                 : k === 'cfTask' ? { cfTask: { notify: true, visit: true, minSec: 20 } } : {}),
                                 set() {} } },
            permissions: { contains: (o, cb) => cb(true), request: (o, cb) => cb(true) },
            management: { uninstallSelf() {} },
          };
        """)
        popup.emulate_media(color_scheme="dark")
        popup.goto(f"http://127.0.0.1:{PORT}/extension/popup.html")
        popup.add_style_tag(content=".switch i, .switch i::after { transition: none !important; } body { height: auto; }")
        popup.wait_for_timeout(500)
        popup.locator("body").screenshot(path=str(OUT / "popup.png"))
        print("saved popup")

        # 8. A cat visit on another site
        page.goto(f"http://127.0.0.1:{PORT}/tools/screenshots/other-site.html")
        page.add_script_tag(url="/extension/lib/pets.js")
        page.add_script_tag(url="/extension/visit.js")
        page.evaluate("""async () => {
          const b64 = async (file) => { const buf = await (await fetch('/extension/' + file)).arrayBuffer();
            let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
          const visitors = [];
          for (const id of ['orange', 'mochi']) {
            const d = CF.pets[id]; const anims = {}, files = {};
            for (const n of [d.idle[0], d.walk, d.pet].filter(Boolean)) {
              const a = d.anims[n]; anims[n] = { frames: a.frames, fps: a.fps, once: !!a.once, file: a.file };
              files[a.file] = files[a.file] || await b64(a.file);
            }
            visitors.push({ id, cell: d.cell, base: d.base, scale: d.scale, facing: d.facing, smooth: !!d.smooth,
              idle: d.idle[0], walk: d.walk || null, pet: d.pet || null, speed: 900, anims, files });
          }
          await window.__threadlineVisit({ visitors, title: 'Photosynthesis, explained', seconds: 95, tabId: 1 });
        }""")
        page.wait_for_timeout(3500)
        shot(page, "visit")

        browser.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
