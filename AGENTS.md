# Pi Roam Telegram

**Mario Zechner’s [pi-roam-discord](https://github.com/badlogic/pi-roam-discord) source code is our bible.** This is a Telegram port, not a redesign.

- Before changing anything, read Mario’s corresponding implementation and tests. Start with the [bot-only revision we ported](https://github.com/badlogic/pi-roam-discord/tree/575ff0c). For newer upstream features, read the revision that implements them.
- **Copy-paste Mario’s code wherever possible.** Keep his file layout, names, control flow, defaults, error handling, UI and tests. Change only what Telegram, the supported Pi Roam API or an explicit user request requires.
- **Even if Mario is wrong, copy him.** Preserve his bugs, quirks and limitations. Don’t silently fix, refactor, optimize or add safeguards because you think you know better. Only diverge to fix an upstream bug when the user explicitly asks.
- In reviews, distinguish a porting mistake from behavior inherited from Mario. Don’t turn inherited behavior into a fix list.
- If there’s no upstream equivalent and the choice affects behavior, ask before inventing one. Never patch Pi Roam or Pi Durable to force a match.

## Telegram scope

- Private messages are for the configured owner only. Groups start off. Everyone in an enabled group can use its agent and commands.
- One session per chat. No channels, forums or topics.

Run `npm run check` and `npm test` after code changes. Set `CHROMIUM_BIN` to include the browser test.
