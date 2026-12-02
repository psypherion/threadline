<p align="center"><img src="docs/assets/logo.png" width="120" alt="Threadline logo"></p>

<h1 align="center">Threadline</h1>
<p align="center"><b>A Claude toolkit 4 U</b><br>
A free, open-source Chrome extension for claude.ai.</p>

<p align="center">
  <a href="https://psypherion.github.io/threadline/">Guide</a> ·
  <a href="https://psypherion.github.io/threadline/privacy.html">Privacy</a> ·
  <a href="https://github.com/psypherion/threadline/issues/new?template=bug_report.md">Report a problem</a> ·
  <a href="https://github.com/psypherion/threadline/issues/new?template=feature_request.md">Request a feature</a>
</p>

<p align="center"><img src="docs/assets/shots/modes.png" width="760" alt="Threadline's mode chips above the message box"></p>

## Features

- **Modes:** Concise, Explanatory, Keep going, Code only, Plan first, Step by step, or your own. One click, remembered per chat.
- **Research mode:** pick years, fields, venues and databases; your question goes out with a full literature-review protocol.
- **One-click Continue:** when Claude stops to ask, continue from the page or straight from a desktop notification.
- **Navigation:** top, bottom, previous, next, and a searchable list of every message, with keyboard shortcuts.
- **Fork a chat:** copy a chat, with its artifacts and uploads, into a new one and keep going in both.
- **Download everything:** transcript, uploads, Claude's files, artifacts and code blocks in one zip, sorted into folders.
- **Token counter:** how many tokens your draft is and how much of the context window the chat uses, with a breakdown and a warning at 70% and 90%.
- **Pixel cats:** up to four cats with moods. They nap, chase your cursor, watch Claude write, chat in meows, and tell you facts about your chat: its own numbers (messages, words, code, longest reply) and web facts on its topics.
- **Task done:** a notification, and optionally your cats on whatever tab you're on, when a long reply finishes.
- **Light or dark:** Threadline's look follows claude.ai, or fix it to light or dark; three fonts to choose from.

The [guide](https://psypherion.github.io/threadline/) walks through every feature with screenshots.

## Install

Threadline isn't on the Chrome Web Store yet. Install it from GitHub:

1. Download **[threadline.zip](https://github.com/psypherion/threadline/releases/latest/download/threadline.zip)** (latest release), or clone this repository.
2. Unzip it into a folder you'll keep. Chrome runs the extension from there, so don't delete or move it.
3. Open `chrome://extensions` and switch on **Developer mode**.
4. Click **Load unpacked** and choose the folder with `manifest.json` directly inside it (from a clone, that's `extension/`).
5. Pin Threadline from the puzzle-piece menu and reload your claude.ai tabs.

**Updating:** unzip the new release over the same folder, click **↻** on Threadline's card in `chrome://extensions`, and reload claude.ai. Your settings are kept.

Works in Chrome and other Chromium browsers (Edge, Brave, Arc, Opera).

## Privacy

No servers, accounts, analytics or tracking. Your chats only travel between your browser and claude.ai. The single exception is pet facts: when you pet a cat with facts switched on, the chat's title and a few keywords are looked up on DuckDuckGo and Wikipedia (or Google, with your own key). See the [privacy policy](PRIVACY.md).

## Repository layout

```
extension/   the extension itself (load this folder in Chrome, or zip it for the store)
docs/        the documentation site, served by GitHub Pages
store/       Chrome Web Store listing material, kept for a future listing
tests/       automated tests (Node + jsdom)
tools/       screenshot tooling for the docs and the store
```

## Development

```bash
cd tests
npm install
npm test
```

The tests run the real extension scripts in simulated pages with fake claude.ai responses. To regenerate the screenshots, run `python3 tools/screenshots/shoot.py`, then `python3 tools/screenshots/store_images.py` (needs `pip install playwright pillow` and Chrome).

## Releasing

Push a version tag and GitHub Actions builds `threadline.zip` from `extension/` and attaches it to a release:

```bash
git tag v1.1.0 && git push origin v1.1.0
```

Bump `"version"` in `extension/manifest.json` first so it matches the tag. To build the zip by hand: `cd extension && zip -r ../threadline.zip . -x "*.DS_Store"`.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and licence

Made by [Psypherion](https://github.com/psypherion) · [sayan84c@gmail.com](mailto:sayan84c@gmail.com)

Code is released under the [MIT licence](LICENSE). Cat sprites belong to their artists and are used under their own terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Threadline is an independent project. It isn't made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic, used here only to say which site the extension works with.

## Support

Threadline is free and open source. If it saves you time, you can buy me a coffee:

- [Donate page](https://psypherion.github.io/threadline/donate.html) (UPI QR code)
- UPI ID: `delirious.physicist@oksbi`
- [GitHub Sponsors](https://github.com/sponsors/psypherion)

## Font

Open the popup and pick **Look → Font**: Normal, Times New Roman or Typewriter. Switch on **Use it for the chat text too** to change the chat messages as well.
