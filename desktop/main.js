// Create Studio desktop shell: starts the local server hidden (or reuses one already running) and opens the studio
// in its own window. No browser, no address bar. Closing the window keeps it running in the tray (the ^ area by the
// clock), so the server — and your AI agent's connection to it — stays up; quit from the tray icon.
const { app, BrowserWindow, shell, dialog, Menu, Tray, Notification, nativeImage, clipboard } = require('electron');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const cfg = require('./root.json');
const ROOT = process.env.CS_ROOT || cfg.root;
const PORT = Number(process.env.CS_PORT || cfg.port || 8795);
const URL_ = `http://127.0.0.1:${PORT}/`;
const ICON = path.join(__dirname, 'icon.ico');
const START_HIDDEN = process.argv.includes('--hidden');

app.setAppUserModelId('Create Studio');

// ---- installer events (Squirrel runs the app with these once at install, update and uninstall, then expects it to exit) ----
const SQUIRREL = process.argv[1] && process.argv[1].startsWith('--squirrel') ? process.argv[1] : null;
const UPDATE_EXE = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
const SENDTO = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'SendTo', 'Create Studio.lnk');
if (SQUIRREL) {
  const exeName = path.basename(process.execPath);
  try {
    if (SQUIRREL === '--squirrel-install' || SQUIRREL === '--squirrel-updated') execFileSync(UPDATE_EXE, ['--createShortcut', exeName, '--shortcut-locations', 'Desktop,StartMenu'], { windowsHide: true });
    if (SQUIRREL === '--squirrel-uninstall') { execFileSync(UPDATE_EXE, ['--removeShortcut', exeName], { windowsHide: true }); try { fs.rmSync(SENDTO, { force: true }); } catch {} }
  } catch {}
  if (SQUIRREL !== '--squirrel-firstrun') { app.quit(); return; }
}

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

let server = null; let win = null; let tray = null; let quitting = false;

// ---- settings kept between runs (window size and place, tray hint shown once) ----
const SETTINGS = path.join(app.getPath('userData'), 'settings.json');
const settings = (() => { try { return JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch { return {}; } })();
const save = () => { try { fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 1)); } catch {} };

// ---- the local server ----
const health = () => new Promise((resolve) => {
  const req = http.get(`${URL_}api/health`, { timeout: 1500 }, (res) => {
    let b = ''; res.on('data', (d) => (b += d));
    res.on('end', () => { try { resolve(JSON.parse(b).ok === true); } catch { resolve(false); } });
  });
  req.on('error', () => resolve(false)); req.on('timeout', () => { req.destroy(); resolve(false); });
});

// Node to run the server with: the system's node if it is installed, else Electron's own.
function nodeCmd() {
  try {
    const p = execFileSync('where', ['node'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).find(Boolean);
    if (p && fs.existsSync(p.trim())) return { cmd: p.trim(), env: {} };
  } catch {}
  return { cmd: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

const crashes = [];
function startServer() {
  const { cmd, env } = nodeCmd();
  const logDir = path.join(ROOT, 'server');
  const out = fs.openSync(path.join(logDir, 'server.log'), 'a');
  const err = fs.openSync(path.join(logDir, 'server.err'), 'a');
  server = spawn(cmd, [path.join(ROOT, 'server', 'server.mjs')], {
    cwd: ROOT, env: { ...process.env, ...env, PORT: String(PORT) },
    stdio: ['ignore', out, err], windowsHide: true,
  });
  server.on('exit', (code) => {
    server = null;
    if (quitting) return;
    // Restart on its own; only after 3 stops in a minute does it ask you to look.
    const now = Date.now(); crashes.push(now); while (crashes.length && now - crashes[0] > 60000) crashes.shift();
    if (crashes.length <= 3) { startServer(); return; }
    dialog.showErrorBox('Create Studio', `The studio's server keeps stopping (code ${code}). See server/server.err in ${ROOT}.`);
  });
}
function stopServer() {
  if (!server) return;
  try { process.platform === 'win32' ? execFileSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { windowsHide: true }) : server.kill(); } catch {}
  server = null;
}
async function waitReady(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await health()) return true; await new Promise((r) => setTimeout(r, 300)); }
  return false;
}
async function ensureServer() {
  if (await health()) return true;
  if (!fs.existsSync(path.join(ROOT, 'server', 'server.mjs'))) { dialog.showErrorBox('Create Studio', `Can't find the studio files in ${ROOT}`); return false; }
  if (!server) startServer();
  return waitReady(60000);
}
// A server started outside the app (a terminal) that goes away is replaced, so the studio and MCP stay up.
setInterval(async () => { if (!quitting && !server && !(await health())) ensureServer(); }, 15000);

// ---- window ----
function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}
function rememberBounds() {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  settings.maximized = win.isMaximized();
  if (!settings.maximized) settings.bounds = win.getBounds();
  save();
}

function loadingHtml(text = 'Opening Create Studio…') {
  return 'data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:#BFBFBF;display:flex;align-items:center;justify-content:center;height:100vh;font:15px system-ui;color:#333">${text}</body></html>`);
}

// Right-click menu: what a browser gives you for free (copy/paste, spelling, links, images).
function contextMenu(wc, p) {
  const items = [];
  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => wc.replaceMisspelling(s) });
    items.push({ label: 'Add to dictionary', click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) }, { type: 'separator' });
  }
  if (p.linkURL) items.push({ label: 'Copy link', click: () => clipboard.writeText(p.linkURL) }, { label: 'Open link in browser', click: () => shell.openExternal(p.linkURL) }, { type: 'separator' });
  if (p.mediaType === 'image' && p.srcURL) items.push({ label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) }, { label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) }, { type: 'separator' });
  if (p.mediaType === 'video' && p.srcURL) items.push({ label: 'Save video as…', click: () => wc.downloadURL(p.srcURL) }, { type: 'separator' });
  if (p.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
  else if (p.selectionText) items.push({ role: 'copy' });
  else items.push({ label: 'Reload', click: () => wc.reload() });
  Menu.buildFromTemplate(items).popup();
}

// Keys a browser would give you: reload, zoom, full screen, back/forward.
function keys(wc) {
  wc.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    const k = i.key.toLowerCase(); const ctrl = i.control || i.meta;
    if ((ctrl && k === 'r') || k === 'f5') { wc.reload(); e.preventDefault(); }
    else if (ctrl && (k === '=' || k === '+')) { wc.setZoomLevel(Math.min(wc.getZoomLevel() + 0.5, 4)); e.preventDefault(); }
    else if (ctrl && k === '-') { wc.setZoomLevel(Math.max(wc.getZoomLevel() - 0.5, -3)); e.preventDefault(); }
    else if (ctrl && k === '0') { wc.setZoomLevel(0); e.preventDefault(); }
    else if (k === 'f11') { const w = BrowserWindow.fromWebContents(wc); if (w) w.setFullScreen(!w.isFullScreen()); e.preventDefault(); }
    else if (i.alt && k === 'arrowleft' && wc.navigationHistory.canGoBack()) { wc.navigationHistory.goBack(); e.preventDefault(); }
    else if (i.alt && k === 'arrowright' && wc.navigationHistory.canGoForward()) { wc.navigationHistory.goForward(); e.preventDefault(); }
    else if (ctrl && i.shift && k === 'i') { wc.toggleDevTools(); e.preventDefault(); }
  });
}

// App look: no scrollbars anywhere (pages still scroll by wheel, touchpad and keys), so it doesn't read as a browser.
const APP_CSS = '*{scrollbar-width:none !important}::-webkit-scrollbar{width:0 !important;height:0 !important;display:none !important}';
function dress(wc) {
  wc.on('dom-ready', () => { if (wc.getURL().startsWith(URL_)) wc.insertCSS(APP_CSS, { cssOrigin: 'user' }).catch(() => {}); });
  wc.on('context-menu', (_e, p) => contextMenu(wc, p));
  keys(wc);
  // Links to other sites open in your normal browser; the studio stays here.
  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(URL_)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON } };
    shell.openExternal(url); return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!url.startsWith(URL_) && !url.startsWith('data:')) { e.preventDefault(); shell.openExternal(url); } });
}

function createWindow() {
  const b = settings.bounds || {};
  win = new BrowserWindow({
    width: b.width || 1440, height: b.height || 900, x: b.x, y: b.y, minWidth: 900, minHeight: 600,
    title: 'Create Studio', backgroundColor: '#BFBFBF', icon: ICON, autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: true },
  });
  win.once('ready-to-show', () => { if (settings.maximized !== false) win.maximize(); if (!START_HIDDEN) win.show(); });
  win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('Create Studio'); });
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, () => { clearTimeout(win._bt); win._bt = setTimeout(rememberBounds, 400); });
  // Close keeps the app in the tray; only Quit (tray menu) really closes it.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); rememberBounds(); win.hide();
    if (!settings.trayHintShown && tray) {
      settings.trayHintShown = true; save();
      tray.displayBalloon({ iconType: 'info', title: 'Create Studio is still running', content: 'It stays here so your AI agent can keep working. Click the icon to open it, right-click to quit.' });
    }
  });
  dress(win.webContents);
  // Downloads: Windows' Save dialog, then a note you can click to see the file.
  win.webContents.session.on('will-download', (_e, item) => {
    item.once('done', (_e2, state) => {
      if (state !== 'completed' || !Notification.isSupported()) return;
      const file = item.getSavePath();
      const n = new Notification({ title: 'Download finished', body: path.basename(file), icon: ICON });
      n.on('click', () => shell.showItemInFolder(file)); n.show();
    });
  });
  win.loadURL(loadingHtml());
}

// ---- talking to the local server (the same calls the page makes) ----
function api(method, urlPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const h = { ...headers }; if (data) { h['Content-Length'] = data.length; h['Content-Type'] ||= 'application/json'; }
    const req = http.request(`${URL_.slice(0, -1)}${urlPath}`, { method, headers: h }, (res) => {
      let t = ''; res.on('data', (c) => (t += c));
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} if (res.statusCode >= 400) reject(new Error((j && (j.message || j.error)) || `HTTP ${res.statusCode}`)); else resolve(j); });
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}

// ---- Send to Create Studio: files from Explorer's Send to menu go into a Video Editing project called "Inbox" ----
const MIME = { mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown' };
const fileArgs = (argv) => argv.slice(1).filter((a) => a && !a.startsWith('--') && a !== '.' && (() => { try { return fs.statSync(a).isFile(); } catch { return false; } })());
async function sendFiles(files) {
  if (!files.length) return;
  if (!(await ensureServer())) return;
  const note = (title, body, hash) => { if (!Notification.isSupported()) return; const n = new Notification({ title, body, icon: ICON }); n.on('click', () => open(hash)); n.show(); };
  try {
    const list = await api('GET', '/api/edits');
    let inbox = (list.items || []).find((e) => e.name === 'Inbox');
    if (!inbox) inbox = await api('POST', '/api/edits', { name: 'Inbox' });
    let ok = 0; const bad = [];
    for (const f of files) {
      const name = path.basename(f); const size = fs.statSync(f).size; const type = MIME[name.split('.').pop().toLowerCase()] || 'application/octet-stream';
      try {
        if (size <= 90 * 1024 * 1024) await api('POST', `/api/edits/${inbox.id}/assets`, fs.readFileSync(f), { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) });
        else {
          const start = await api('POST', `/api/edits/${inbox.id}/uploads`, { name, type, size });
          const parts = []; const fd = fs.openSync(f, 'r');
          try {
            for (let n = 1; n <= start.parts; n++) {
              const buf = Buffer.alloc(Math.min(start.part_bytes, size - (n - 1) * start.part_bytes));
              fs.readSync(fd, buf, 0, buf.length, (n - 1) * start.part_bytes);
              const r = await api('PUT', `/api/edits/${inbox.id}/uploads/${n}`, buf, { 'X-Upload-Token': start.token, 'Content-Type': 'application/octet-stream' });
              parts.push({ part: r.part, etag: r.etag });
            }
          } finally { fs.closeSync(fd); }
          await api('POST', `/api/edits/${inbox.id}/uploads/complete`, { token: start.token, parts });
        }
        ok++;
      } catch (e) { bad.push(`${name}: ${e.message}`); }
    }
    note(ok ? `Added ${ok} file${ok > 1 ? 's' : ''} to Create Studio` : 'Could not add the files', bad.length ? bad.join('\n').slice(0, 250) : 'In Video Editing → Inbox. Click to open.', `edit/${inbox.id}`);
    if (ok) open(`edit/${inbox.id}`);
  } catch (e) { note('Could not add the files', String(e.message || e), ''); }
}
function open(hash) { showWindow(); if (hash) win?.loadURL(`${URL_}app#${hash}`); }

// Explorer's "Send to" menu entry; rewritten at every start so it always points at the running copy.
function syncSendTo() {
  try {
    if (settings.sendTo === false) { fs.rmSync(SENDTO, { force: true }); return; }
    fs.mkdirSync(path.dirname(SENDTO), { recursive: true });
    shell.writeShortcutLink(SENDTO, fs.existsSync(SENDTO) ? 'replace' : 'create', { target: process.execPath, icon: process.execPath, iconIndex: 0, description: 'Send files to Create Studio (Video Editing → Inbox)' });
  } catch {}
}

// ---- "ready" notifications: the server lists what finished since the last check ----
let since = new Date().toISOString();
async function pollEvents() {
  if (quitting) return;
  try {
    const r = await api('GET', `/api/events?since=${encodeURIComponent(since)}`);
    since = r.now;
    const watching = win && win.isVisible() && win.isFocused();
    if (watching || !Notification.isSupported()) return;
    const items = r.items.slice(-4);
    for (const it of items) {
      const failed = it.state === 'failed';
      const title = it.kind === 'ad' ? (failed ? 'Ad failed to render' : 'Your ad is ready')
        : failed ? `${it.kind[0].toUpperCase() + it.kind.slice(1)} failed` : (it.count > 1 ? `${it.count} ${it.kind}s are ready` : `Your ${it.kind} is ready`);
      const n = new Notification({ title, body: (failed && it.detail ? it.detail : it.title || '').slice(0, 200), icon: ICON });
      n.on('click', () => open(it.hash)); n.show();
    }
    if (r.items.length > 4) new Notification({ title: `${r.items.length - 4} more finished`, body: 'Open Create Studio to see them.', icon: ICON }).show();
  } catch {}
}
setInterval(pollEvents, 8000);

// The login item must start the right thing: with the installer that is its Update.exe stub (it finds the newest version).
function loginArgs(on) {
  const hidden = ['--hidden'];
  if (fs.existsSync(UPDATE_EXE)) return { openAtLogin: on, path: UPDATE_EXE, args: ['--processStart', path.basename(process.execPath), '--process-start-args', '--hidden'] };
  return { openAtLogin: on, args: hidden };
}
const loginOn = () => { try { return app.getLoginItemSettings(fs.existsSync(UPDATE_EXE) ? { path: UPDATE_EXE, args: loginArgs(true).args } : { args: ['--hidden'] }).openAtLogin; } catch { return false; } };

// ---- tray ----
function buildTray() {
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.setToolTip('Create Studio');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Create Studio', click: showWindow },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: loginOn(),
      click: (m) => { app.setLoginItemSettings(loginArgs(m.checked)); tray.setContextMenu(menu()); } },
    { label: "Show in the right-click 'Send to' menu", type: 'checkbox', checked: settings.sendTo !== false,
      click: (m) => { settings.sendTo = m.checked; save(); syncSendTo(); } },
    { label: 'Restart studio server', click: async () => {
      stopServer(); if (await health()) { dialog.showMessageBox({ message: 'The server running now was started outside the app; restart it there.' }); return; }
      win?.loadURL(loadingHtml('Restarting the studio…')); crashes.length = 0;
      if (await ensureServer()) win?.loadURL(URL_);
    } },
    { label: 'Open project folder', click: () => shell.openPath(ROOT) },
    { label: 'Open server log', click: () => shell.openPath(path.join(ROOT, 'server', 'server.log')) },
    { type: 'separator' },
    { label: 'Quit Create Studio', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
  tray.on('balloon-click', showWindow);
}

app.on('before-quit', () => { quitting = true; rememberBounds(); stopServer(); });
app.on('second-instance', (_e, argv) => { showWindow(); sendFiles(fileArgs(argv)); });
app.on('window-all-closed', () => { /* stays in the tray */ });

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  app.on('web-contents-created', (_e, wc) => { if (win && wc !== win.webContents && wc.getType() === 'window') dress(wc); });
  buildTray();
  createWindow();
  if (!(await ensureServer())) { dialog.showErrorBox('Create Studio', 'The studio did not start in time. See server/server.err.'); quitting = true; app.quit(); return; }
  win.loadURL(URL_);
  syncSendTo();
  const first = fileArgs(process.argv); if (first.length) sendFiles(first);
  // Self-test: CS_SELFTEST=<json path> closes the window, checks the app stayed in the tray with the studio up, then quits.
  if (process.env.CS_SELFTEST) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    win.close();
    await new Promise((r) => setTimeout(r, 2000));
    const out = { windowVisibleAfterClose: win.isVisible(), windowDestroyed: win.isDestroyed(), trayIcon: Boolean(tray && !tray.isDestroyed()),
      serverUp: await health(), ownServer: Boolean(server), settings };
    showWindow(); await new Promise((r) => setTimeout(r, 1000)); out.windowVisibleAfterTrayOpen = win.isVisible();
    fs.writeFileSync(process.env.CS_SELFTEST, JSON.stringify(out, null, 1));
    quitting = true; app.quit();
  }, 4000));
  // Self-test: CS_SHOT=<png path> saves what the window shows 6 s after the studio loads, then quits.
  if (process.env.CS_SHOT) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.CS_SHOT, img.toPNG());
    fs.writeFileSync(process.env.CS_SHOT + '.txt', `${win.webContents.getURL()}\n${await win.webContents.executeJavaScript('document.body.innerText.slice(0, 400)')}`);
    quitting = true; app.quit();
  }, 6000));
});
