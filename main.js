'use strict';
const { app, BrowserWindow, ipcMain, clipboard, dialog, safeStorage, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { Service } = require('./core/service');
const { FileStore, makeCrypt } = require('./core/store');

let svc = null;
let win = null;
let crypt = null;

function service() {
  if (svc) return svc;
  const dir = app.getPath('userData');
  crypt = makeCrypt(safeStorage);
  svc = new Service({
    keys: new FileStore(path.join(dir, 'keys.json')),
    history: new FileStore(path.join(dir, 'history.json')),
    cloud: new FileStore(path.join(dir, 'cloud.json')),
  }, crypt, (url, opt) => fetch(url, opt));
  return svc;
}

function handle(name, fn) {
  ipcMain.handle('api:' + name, async (_e, arg) => {
    try { return await fn(service(), arg || {}); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

function registerApi() {
  handle('state', (s) => s.state(Date.now()));
  handle('info', () => ({ version: app.getVersion(), protectedKey: crypt ? crypt.protectedOnDisk() : false, dir: app.getPath('userData') }));
  handle('generate', (s, a) => s.createToken(a, Date.now()));
  handle('verify', (s, a) => s.verifyToken(a.text));
  handle('historyList', (s, a) => ({ items: s.history.search(a.q), stats: s.history.stats(Date.now()) }));
  handle('shareText', (s, a) => { const o = a.item || {}; return { text: s.shareText(String(o.t || ''), o.p === 1 ? 1 : 0, o.d | 0, o.hr | 0, o.u | 0, ((o.h | 0) || 144), o.v === 'PUBLIC') }; });
  handle('historyRemove', (s, a) => { s.history.remove(a.token); return { ok: true }; });
  handle('historyExport', (s) => ({ text: s.history.exportText() }));
  handle('cloudSave', (s, a) => { s.cloud.saveConfig(a.url, a.key); return s.cloudTest(); });
  handle('cloudClear', (s) => { s.cloud.clear(); s.refFp = ''; return { ok: true }; });
  handle('cloudSync', (s) => s.syncCloud(-new Date().getTimezoneOffset()));
  handle('cloudTest', (s) => s.cloudTest());
  handle('cloudReset', (s) => s.cloudReset());
  handle('keyBackup', (s) => ({ ok: true, text: s.keys.exportBackup() }));
  handle('keyRestore', (s, a) => { const err = s.keys.importBackup(a.text); return err ? { ok: false, error: err } : { ok: true, fp: s.keys.fingerprint() }; });
  handle('termux', (s, a) => ({ text: s.termuxCommand(String(a.dir || 'Afree-bot').replace(/[^A-Za-z0-9._-]/g, '')) }));
  handle('copy', (_s, a) => { clipboard.writeText(String(a.text || '')); return { ok: true }; });
  handle('saveText', async (_s, a) => {
    const r = await dialog.showSaveDialog(win, { defaultPath: String(a.name || 'export.txt').replace(/[^A-Za-z0-9 ._-]/g, ''), filters: [{ name: 'Texte', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, String(a.text || ''), 'utf8');
    return { ok: true, path: r.filePath };
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 780, minWidth: 820, minHeight: 600, backgroundColor: '#0b1020', title: 'AfreeBot Admin PC',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { service(); registerApi(); createWindow(); });
  app.on('window-all-closed', () => app.quit());
}
