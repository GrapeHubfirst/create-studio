# Create Studio

AI image/video creation studio — Node server (`server/`), web front end (`site/`), and Electron desktop wrapper (`desktop/`).

## Setup
1. Copy `site/config.example.js` → `site/config.js` and fill in your values.
2. Copy `desktop/root.example.json` → `desktop/root.json` and point `root` at your checkout.
3. Add your provider API keys through the app (stored locally in `server/keys.json`, which is git-ignored).
4. Paths containing `YOUR_USER` are local-machine defaults; adjust or set `CS_PYTHON` etc.

Secrets, keys, databases, logs, and tutorial videos are intentionally not in this repo.
