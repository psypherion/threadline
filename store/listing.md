# Chrome Web Store listing

> **Not published yet.** Threadline is currently distributed through GitHub releases only. This file is kept ready for when the listing is made (one-time $5 developer fee).

Copy these into the Chrome Web Store Developer Dashboard (https://chrome.google.com/webstore/devconsole).

## Package

Zip the contents of `extension/` so that `manifest.json` is at the top level of the zip:

```bash
cd extension && zip -r ../threadline-1.0.0.zip . -x "*.DS_Store"
```

Upload `threadline-1.0.0.zip` under **Package → Upload new package**.

## Store listing tab

**Name:** Threadline

**Summary** (from the manifest, 119 characters):
A Claude toolkit 4 U: response modes, one-click Continue, chat forking, full export, message navigation and pixel cats.

**Short description** (347 characters, for listings capped near 350):

```
Threadline adds the small things claude.ai is missing: one-click reply modes, a full literature-review research mode, Continue from a notification button, chat forking that copies artifacts and uploads, full chat export to one zip, quick message navigation, and pixel cats that react to your chat. Free, open source (MIT), no accounts or tracking.
```

**Description:**

```
Threadline is a free, open-source toolkit for claude.ai. It adds the small things you keep wishing were there.

MODES
Choose how Claude answers with one click: Concise, Explanatory, Keep going, Code only, Plan first, Step by step, or modes you write yourself. Each chat remembers its mode.

RESEARCH MODE
Set years, fields, venues and databases, then ask your question. It goes out with a full literature-review protocol: scope, logged search, citation chasing, screening, an evidence table and a synthesis, with every reference linked.

ONE-CLICK CONTINUE
When Claude stops to ask "Shall I continue?", continue from the page, or straight from a desktop notification while you're on another tab. Nothing is sent unless you click.

NAVIGATION
Jump to the top, the bottom, the previous or next message, or any message from a searchable list. Keyboard shortcuts included.

FORK A CHAT
Copy a chat, with its artifacts and uploads, into a new chat and carry on in both. Progress and time left are shown, and an interrupted fork can be resumed.

DOWNLOAD EVERYTHING
One zip with the transcript, your uploads, Claude's files, artifacts and every code block, sorted into folders.

PIXEL CATS
Up to four cats with moods. They nap, chase your cursor, walk over to watch Claude write, chat with each other in meows, and tell you facts about your chat or a fitting joke when you pet them.

TOKEN COUNTER
See how many tokens your message is and how much of the context window the chat already uses, with a breakdown and warnings at 70% and 90%.

LIGHT OR DARK
Threadline's look follows claude.ai, or fix it to light or dark. Three fonts to choose from.

TASK DONE
When a long reply finishes while you're elsewhere, you get a notification, and if you like, your cats come to whatever tab you're on to tell you.

PRIVATE BY DESIGN
No accounts, servers, analytics or tracking. Your chats only travel between your browser and claude.ai. Pet facts send just the chat's title and a few keywords to DuckDuckGo and Wikipedia, only when you pet a cat.

Free and open source (MIT): https://github.com/psypherion/threadline
Guide: https://psypherion.github.io/threadline/

Threadline is an independent project. It isn't made, endorsed or supported by Anthropic. "Claude" is a trademark of Anthropic, used only to say which site the extension works with.
```

**Category:** Productivity → Tools (or Workflow & Planning)

**Language:** English

**Store icon:** `store/icon-128.png` (128×128, artwork 96×96 with transparent padding)

**Screenshots** (1280×800), in this order:
1. `store/screenshots/1-modes.png`
2. `store/screenshots/2-research.png`
3. `store/screenshots/3-pets.png`
4. `store/screenshots/4-popup.png`
5. `store/screenshots/5-visit.png`

**Small promo tile** (440×280): `store/promo-small-440x280.png`

**Official URL / Homepage:** https://psypherion.github.io/threadline/
**Support URL:** https://github.com/psypherion/threadline/issues

## Privacy practices tab

**Single purpose:**
Threadline adds productivity tools to claude.ai: response modes, a research setup, one-click continue, navigation, chat forking and export, task-done notifications, and optional desk-pet cats.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `storage` | Saves the user's settings (modes, pets, switches) and the progress of an interrupted fork, locally in the browser. |
| `notifications` | Shows "task done" and "Claude is asking to continue" notifications, with buttons to continue or open the chat. |
| `scripting` | Only used when the user switches on "A cat comes to tell me on the tab I'm on": after a long Claude task finishes, it shows the user's pet cats on the active tab in an isolated shadow root. It doesn't read or change the page. |
| Host `https://claude.ai/*` | Runs the extension's features on claude.ai, using the user's own session. |
| Host `https://en.wikipedia.org/*`, `https://api.duckduckgo.com/*` | Looks up a short fact about one of the chat's topics when the user pets a cat with "Facts from the web" switched on. |
| Host `https://www.googleapis.com/*` | Optional alternative for pet facts, only when the user enters their own Google Programmable Search API key. |
| Optional host `<all_urls>` | Requested at runtime only when the user switches on cat visits to other tabs, so the cats can appear on the tab the user is viewing. Never granted by default. |

**Remote code:** No, I am not using remote code. (All scripts are in the package; the only network calls fetch JSON data from claude.ai and the fact APIs.)

**Data usage** (what to tick):
- **Website content:** yes. Threadline reads claude.ai chats to provide its features. Everything stays between the user's browser and claude.ai, except the chat's title and a few keywords sent to DuckDuckGo/Wikipedia (or Google with the user's key) when the user pets a cat with facts on.
- Everything else (personally identifiable information, health, financial, authentication, personal communications, location, web history, user activity): not collected.

**Certify all three:**
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://psypherion.github.io/threadline/privacy.html

## Distribution tab

- **Visibility:** Public
- **Regions:** All regions
- **Pricing:** Free

## Test instructions for the reviewer

```
Threadline works on claude.ai and needs a (free) Claude account to test.
1. Install, open https://claude.ai and start or open a chat. Reload the tab once if it was already open.
2. Modes: chips appear above the message box. Pick "Concise" and send a message; the message starts with "[Concise mode]".
3. Navigation: in a chat with a few messages, use the rail on the right (top / previous / list / next / bottom).
4. Toolbar popup: click the Threadline icon. "This chat" shows the mode; "Download everything" saves a zip of the chat.
5. Pets: in the popup, switch on Pet mode. A cat appears at the bottom of the page; click it.
6. Fork: click "Fork" (bottom right) and then "Fork into new chat".
No login to Threadline itself is required; it has no accounts.
```

## After the listing is live

1. Put the store link in `extension/config.js` (`STORE_URL`) so the popup's "Rate it" link works, then bump the version in `extension/manifest.json` for the next upload.
2. In `docs/index.html`, point the **Add to Chrome** button (`id="store-link"`) at the listing.
3. In `README.md`, replace "Chrome Web Store: coming soon" with the link.
