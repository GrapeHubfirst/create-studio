# Create Studio

AI image/video creation studio — Node server (`server/`), web front end (`site/`), and Electron desktop wrapper (`desktop/`).

## Setup
1. Copy `site/config.example.js` → `site/config.js` and fill in your values.
2. Copy `desktop/root.example.json` → `desktop/root.json` and point `root` at your checkout.
3. Add your provider API keys through the app (stored locally in `server/keys.json`, which is git-ignored).
4. Paths containing `YOUR_USER` are local-machine defaults; adjust or set `CS_PYTHON` etc.

## First run
The first time you open the studio it asks for your name and shows it in the top bar.
Double-click your name in the top bar to change it. It is saved only on your computer
(`account.json` in the project root, which is git-ignored).

Secrets, keys, databases, logs and personal data are intentionally not in this repo.
