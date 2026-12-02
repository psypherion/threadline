# Contributing to Threadline

Thanks for helping. Every bug report, idea and pull request is welcome.

## Reporting problems and ideas

- **Bugs:** [open a bug report](https://github.com/psypherion/threadline/issues/new?template=bug_report.md). Include your browser and Threadline version (the popup's **Report a problem** link fills these in). For fork problems, the Fork panel's **Raw JSON** button saves data that helps, but check it first: it contains the chat.
- **Ideas:** [request a feature](https://github.com/psypherion/threadline/issues/new?template=feature_request.md).
- **Anything else:** [sayan84c@gmail.com](mailto:sayan84c@gmail.com).

## Working on the code

1. Load `extension/` unpacked in Chrome (`chrome://extensions` → Developer mode → Load unpacked).
2. After changing a file, click reload on Threadline's card and reload your claude.ai tab.
3. Run the tests before opening a pull request:

   ```bash
   cd tests && npm install && npm test
   ```

## Ground rules

- **Stay private.** No analytics, tracking or new outside requests without a switch that is off by default and a line in `PRIVACY.md`.
- **Never send on the user's behalf.** Anything that sends a message to Claude must come from a user's click.
- **Pets play only real animations.** Add a cat by adding its sprite sheet to `extension/pet/` and an entry to `extension/lib/pets.js` that lists only the animations the sheet contains. Only cats with walk, run or fly frames may move. Include the sprite's licence in `THIRD_PARTY_NOTICES.md`.
- **Plain, friendly wording** in the interface.
- Keep pull requests focused on one change.
