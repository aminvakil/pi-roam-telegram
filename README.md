# Telegram

**This is a clanker's attempt to copy-paste [pi-roam-discord](https://github.com/badlogic/pi-roam-discord) for Telegram.**<br>
**All credit goes to [Mario Zechner (@badlogic)](https://github.com/badlogic).**

A Telegram bot with one private chat for you and a separate Pi session for each group you enable.
**Anyone in an enabled group can use its agent, including its tools.** Only enable groups you trust.
Separate sessions keep conversations apart; they don't isolate files or credentials on a shared machine.
Choose a suitable project and machine in Pi before enabling a group.

## Install

In Pi Roam 1.12, use **Plugins → Add plugin** with this repository's URL, or run:

```sh
pi-roam plugin install https://github.com/aminvakil/pi-roam-telegram
```

For a local checkout, run `pi-roam plugin install "$PWD"` from this directory with a separately installed
Pi Roam server. Don't run the host from this checkout's `node_modules`: Roam won't load a folder that
contains its own built-in plugins.

## Set up

1. Send `/newbot` to [BotFather](https://t.me/BotFather). Use a dedicated bot with no webhook or other poller.
2. In the Pi project where the sessions should live, set a default model and choose **+ New → Telegram bot**.
   Paste the token. For private messages, enter your numeric Telegram user ID (not your username or bot ID).
   Leave it empty for groups only. Save the token. Pi stores it in Secrets.
3. For private chat, open the bot in Telegram and message it. Other people's DMs are ignored.
4. Add the bot to a group or non-forum supergroup. If it's already there, send `/ask@YourBot hello` to make
   the group appear in Settings. Check the chat ID and switch the group on. New groups start off.
5. In that group, anyone can send `/ask@YourBot hello` or reply to the bot. To use plain `@YourBot` mentions,
   disable **Group Privacy** in BotFather and re-add the bot. See [Telegram's privacy mode](https://core.telegram.org/bots/features#privacy-mode).
   Only addressed messages and the text they quote go to Pi, not the rest of the group history.

## How it works

- The first message creates a session using the bot's place and its session defaults. Click a chat in Settings
  to open its session. Archiving or deleting the session starts a new one on the next message.
- Messages sent during a run steer it at the next step. The bot shows typing and posts the final answer
  in plain text, split at 4,096 characters. Runs answering only people writing in Pi stay in Pi.
  Other plugins can trigger posts, too. An empty answer or exactly `NO_REPLY` posts nothing.
- Use `/stop`, `/status` or `/compact` in private. In groups, address the command to the bot,
  e.g. `/status@YourBot`. These operate on the group's shared conversation.
- Send a document, photo, audio, voice message or video (up to 20 MiB). In groups, address the bot
  in the caption or reply to it. The server saves the file on the agent's machine.
  The agent can send a file back as a document with `aminvakil__telegram__bot__send_file({ path, message? })` (up to 50 MiB).
- Replacing a token for the same bot keeps its links. Changing bots clears links, not the sessions in Pi.
  To change the private user ID, save the token again with the new ID. The new user gets a fresh session.
- Channels, forums, topics, edits and reactions aren't bridged. Telegram retains pending updates for up to 24 hours.
  Outgoing answers are not replayed if the server stops during delivery.

## Develop

```sh
npm ci --ignore-scripts
npm run check
npm test
```

Tests use a local stand-in Bot API (`PI_TELEGRAM_API_URL`) and Pi Roam's test server and model.
Set `CHROMIUM_BIN` to include the browser test.

Adapted from Mario Zechner's [pi-roam-discord](https://github.com/badlogic/pi-roam-discord/tree/575ff0c)
under the [MIT license](LICENSE).
