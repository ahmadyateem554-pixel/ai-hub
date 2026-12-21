'use strict';
// Desktop shell: runs the AI Hub server inside the app and shows it in a window, with a tray icon so runs keep
// going when the window is closed. All logic stays in server.js; this file only hosts it.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage } = require('electron');
const net = require('net');
const path = require('path');

if (!app.requestSingleInstanceLock()) app.quit();

// A free port: 4317 when available (same as start.cmd), otherwise any free one.
const freePort = (p) => new Promise((resolve) => {
  const s = net.createServer().once('error', () => resolve(p ? freePort(0) : 0))
    .listen(p, '127.0.0.1', () => { const got = s.address().port; s.close(() => resolve(got)); });
});

const up = (port) => new Promise((resolve) => {
  require('http').get({ host: '127.0.0.1', port, path: '/' }, (r) => { r.resume(); resolve(true); }).on('error', () => resolve(false));
});

let win = null, tray = null, quitting = false, url = '';
const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));

function show() {
  if (!win) {
    win = new BrowserWindow({ width: 1400, height: 880, minWidth: 900, minHeight: 600, backgroundColor: '#0b0d14', icon, title: 'AI Hub', autoHideMenuBar: true });
    win.loadURL(url);
    // links to other sites open in the normal browser, never inside the app
    win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https?:/.test(u)) shell.openExternal(u); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url)) { e.preventDefault(); if (/^https?:/.test(u)) shell.openExternal(u); } });
    // closing the window keeps AI Hub running in the tray, so a long run is not cut off
    win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
    win.on('closed', () => { win = null; });
  }
  win.show();
  win.focus();
}

app.on('second-instance', show);
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { /* stay in the tray */ });

app.whenReady().then(async () => {
  const port = await freePort(4317);
  process.env.PORT = String(port);
  // installed app folders are read-only: chats, uploads and usage live in the user's app-data folder
  process.env.AIHUB_DATA = process.env.AIHUB_DATA || path.join(app.getPath('userData'), 'data');
  require('../server.js');
  url = `http://127.0.0.1:${port}/`;
  // the server starts listening asynchronously: wait until it answers before opening the window
  for (let i = 0; i < 50 && !(await up(port)); i++) await new Promise((r) => setTimeout(r, 100));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('AI Hub');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open AI Hub', click: show },
    { type: 'separator' },
    { label: 'Quit (stops running tasks)', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', show);
  show();
});
