# Rizzy

A personal assistant that lives on your Mac and has its own brain. Talk or type; it opens apps, takes screenshots, sets reminders, searches the web, writes documents and spreadsheets (opened in WPS Office), and types into other apps. A 3D robot face reacts while it listens, thinks and speaks.

![Rizzy home screen](docs/screenshots/01-home.png)

## Read this first: what is and is not verified

Built and tested on Linux, where there is no Mac, no microphone and no screen.

| Part | Status |
| --- | --- |
| Brain (rules, reminders, documents, safety gate, local API, MCP connector) | Unit tested, 95 tests, lint and typecheck clean, checked in CI |
| Robot face and chat screen | Rendered and clicked through in headless Chromium (screenshots below) |
| Mac control (open, quit, type, keys, screenshot, speak, browser page) | Only checked as the exact commands it would run, using a fake runner. **Never run on a real Mac**, so expect small fixes on first use |
| Voice in (Whisper), voice out, Electron window, menu bar item, Cmd+Shift+Space | **Not run anywhere** |
| Local model (Ollama) and Gemini paths | Tested with mocked network only |

The rule-based commands score 100% on the 49 development phrases and 97.4% on 38 held-out phrases. The held-out set is no longer clean: I added phrasings after the first run (76.3%), so treat 97.4% as optimistic.

## Screens

| Asks before typing | Asks before closing an app |
| --- | --- |
| ![](docs/screenshots/03-asks-before-typing.png) | ![](docs/screenshots/04-asks-before-closing.png) |

| Reminders | Documents and screenshots |
| --- | --- |
| ![](docs/screenshots/02-open-and-remind.png) | ![](docs/screenshots/05-documents-and-screenshot.png) |

Moods: listening, thinking, speaking, happy, error.

<p>
<img src="docs/screenshots/mood-listening.png" width="19%"> <img src="docs/screenshots/mood-thinking.png" width="19%"> <img src="docs/screenshots/mood-speaking.png" width="19%"> <img src="docs/screenshots/mood-happy.png" width="19%"> <img src="docs/screenshots/mood-error.png" width="19%">
</p>

(Pictures come from the browser demo, where nothing touches a computer. Regenerate with `scripts/screenshots.cjs`.)

## How it decides

1. Fast rules first, offline: "open WPS", "remind me in 10 minutes", "screenshot", "search ...".
2. Otherwise a language model: local Ollama (any installed chat model) or Gemini if `GEMINI_API_KEY` is set. The model can only choose from Rizzy's fixed tool list; unknown tools and bad arguments are dropped.
3. Otherwise, for questions, a web search. Otherwise it says it did not understand.

## Safety

- Harmless things run at once: open an app or page, screenshot, reminders, search, create a document.
- Anything that changes things (typing, key presses, closing apps, clearing reminders) shows an Approve / Cancel card and waits for yes. The request expires after 60 seconds.
- This also applies when the language model picked the action.
- Rizzy never deletes files.
- The audit log (`~/.rizzy/log.jsonl`) stores typed text only as a character count.
- The local API listens on 127.0.0.1 only, needs a token (`~/.rizzy/token`) and rejects browser requests. The MCP connector can never approve for you.

## Run it

Needs Node 22 and a Mac for real control.

```bash
npm install
npm test                      # 95 tests
npm run ask -- "remind me to call mom in 10 minutes"   # dry run in the terminal
npm run dev                   # browser demo with the robot at http://127.0.0.1:5173 (nothing touches your computer)
npm run app                   # desktop app (builds first, then opens Electron)
npm run serve                 # background service + local API for Siri and the connector
```

On first real use macOS will ask for Accessibility (typing, keys), Screen Recording (screenshots) and Automation (browser page). Rizzy names the switch when one is missing. The first use of the microphone downloads a speech model (about 80 MB) once; after that voice works offline. Set `RIZZY_OFFICE_APP` to change the office app (default WPS).

Siri: see [docs/SIRI.md](docs/SIRI.md). MCP connector for desktop assistants: see [docs/CLAUDE-CONNECTOR.md](docs/CLAUDE-CONNECTOR.md).

## How it was built

1. Core: command rules, time parsing, reminders, documents, safety gate, evaluation sets (PR 1).
2. Mac control, local API, MCP connector, Siri shortcut (PR 2).
3. Desktop app: robot face, chat, voice, Electron shell (PR 3).
4. This README, screenshots, and a bug found while taking them: an empty spreadsheet crashed (PR 4).

## Not built

No hand-gesture mouse (dropped on purpose; voice replaces it). No hosting. No Windows or Linux control layer.
