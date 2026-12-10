// Builds installer/Create Studio Setup.exe from dist/ (run `npm run pack` first). The setup installs the app for the
// current user (no admin), adds Desktop and Start-menu shortcuts and an uninstaller entry in Settings -> Apps.
const { createWindowsInstaller } = require('electron-winstaller');
const path = require('node:path');
createWindowsInstaller({
  appDirectory: path.join(__dirname, 'dist', 'Create Studio-win32-x64'),
  outputDirectory: path.join(__dirname, 'installer'),
  exe: 'Create Studio.exe', name: 'CreateStudio', title: 'Create Studio', authors: 'Create Studio (local)', description: 'Create Studio',
  setupExe: 'Create Studio Setup.exe', setupIcon: path.join(__dirname, 'icon.ico'), noMsi: true,
}).then(() => console.log('installer built'), (e) => { console.error('FAILED', e.message); process.exit(1); });
