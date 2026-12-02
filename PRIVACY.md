# Privacy policy

*Last updated: 2 December 2026*

Threadline is a free, open-source browser extension made by Psypherion. This policy explains what it does with your information. In short: nothing leaves your browser except a few keywords when you ask a pet cat for a fact, and the developer never receives any of your data.

## What Threadline doesn't do

- It has no servers, accounts, analytics, advertising or tracking.
- It doesn't sell, share or transfer your data to anyone, and it doesn't use it for anything other than the features below.
- The developer can't see your chats, settings or activity.

## What it works with, and where that stays

| Data | Why | Where it goes |
|---|---|---|
| Your claude.ai chats, artifacts and uploads | To add mode instructions, offer Continue, navigate, count tokens, fork and export chats, and work out the cats' facts about the chat | Read and sent only between your browser and claude.ai, using your own signed-in session, exactly as the site does. Exports are saved to your computer. |
| Settings (modes, pets, switches, theme, font, context size) and an unfinished fork's progress | So your choices and an interrupted fork survive a reload | Stored in your browser (`chrome.storage.local`). Removed when you uninstall. |
| The chat's title and a few keywords from recent messages | Only when you pet a cat with "Facts from the web on its topics" switched on | Sent to DuckDuckGo's Instant Answer API and Wikipedia's API, or to Google's Programmable Search API if you chose Google and entered your own key. The conversation itself is never sent. |
| Your Google API key and search engine ID (optional) | To use Google for pet facts | Stored in your browser and sent only to Google's API. |

## Permissions

- **claude.ai:** to run the features on the site.
- **Wikipedia, DuckDuckGo, Google APIs:** only for the pet facts described above.
- **Notifications:** for "task done" and Continue notifications.
- **Storage:** to keep your settings.
- **Scripting** and the optional **access to the sites you visit:** only if you switch on "A cat comes to tell me on the tab I'm on". Then, after Claude finishes a long task, Threadline shows the cats on the tab you're looking at, in a sealed box that can't read or change the page. Nothing is read from that page and nothing is sent anywhere. You can switch it off, or remove the permission in Chrome's extension settings, at any time.

## Third parties

Pet facts are fetched from DuckDuckGo, Wikipedia (Wikimedia Foundation) or Google, under their own privacy policies. Threadline sends them only the keywords described above.

## Children

Threadline doesn't knowingly collect information from anyone, including children.

## Changes and contact

Changes to this policy are published on this page and in the project's GitHub history. Questions: [sayan84c@gmail.com](mailto:sayan84c@gmail.com) or [GitHub issues](https://github.com/psypherion/threadline/issues).

> Threadline is an independent project, not made, endorsed or supported by Anthropic.
