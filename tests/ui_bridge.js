'use strict';
/** Serveur local de test : expose le vrai Service Node derriere POST /call/<nom> (remplace l'IPC d'Electron). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const { Service } = require('../core/service');
function mem() { const m = {}; return { get: (k, d) => (k in m ? JSON.parse(JSON.stringify(m[k])) : d), set: (k, v) => { m[k] = JSON.parse(JSON.stringify(v)); } }; }
const svc = new Service({ keys: mem(), history: mem(), cloud: mem() }, null, async (url, opt) => {
  if (url.includes('/api/me')) return { status: 200, text: async () => '{"name":"principal","role":"owner"}' };
  if (url.includes('/api/summary')) return { status: 200, text: async () => JSON.stringify({ role: 'owner', name: 'principal', names: ['principal', 'admin2', 'admin3'], ref_fp: '', totals: { total: 14, days: 330, hours: 6, today: 2, month: 9, month_days: 210, month_hours: 6 }, products: { afree: { total: 9 }, turbo: { total: 5 } }, admins: [{ admin: 'principal', total: 8, days: 200, hours: 4, today: 1, month: 5 }, { admin: 'admin2', total: 6, days: 130, hours: 2, today: 1, month: 4 }], byProduct: [{ admin: 'principal', product: 'afree', total: 5 }, { admin: 'principal', product: 'turbo', total: 3 }, { admin: 'admin2', product: 'afree', total: 4 }, { admin: 'admin2', product: 'turbo', total: 2 }], byDay: [{ day: '2026-12-23', admin: 'principal', n: 1, days: 30, hours: 0 }, { day: '2026-12-23', admin: 'admin2', n: 1, days: 7, hours: 0 }] }) };
  if (url.includes('/api/tokens')) return { status: 200, text: async () => JSON.stringify({ tokens: [{ id: 'a', admin: 'principal', device: 'A1B2-C3D4', until_day: 20900, units: 144, days: 30, hours: 0, note: '<img src=x onerror=alert(1)>', created_at: Date.now() - 3600000, fp: svc.keys.fingerprint(), product: 'afree', device_count: 1 }] }) };
  return { status: 200, text: async () => '{"ok":true}' };
});
const stored = {};
const handlers = {
  state: () => svc.state(Date.now()),
  info: () => ({ version: 'test', protectedKey: true, dir: '/tmp' }),
  generate: (a) => svc.createToken(a, Date.now()),
  verify: (a) => svc.verifyToken(a.text),
  historyList: (a) => ({ items: svc.history.search(a.q), stats: svc.history.stats(Date.now()) }),
  historyRemove: (a) => { svc.history.remove(a.token); return { ok: true }; },
  historyExport: () => ({ text: svc.history.exportText() }),
  shareText: (a) => { const o = a.item; return { text: svc.shareText(o.t, o.p === 1 ? 1 : 0, o.d | 0, o.hr | 0, o.u | 0, (o.h | 0) || 144, o.v === 'PUBLIC') }; },
  cloudSave: (a) => { svc.cloud.saveConfig(a.url, a.key); return svc.cloudTest(); },
  cloudClear: () => { svc.cloud.clear(); return { ok: true }; },
  cloudSync: () => svc.syncCloud(180),
  cloudTest: () => svc.cloudTest(),
  cloudReset: () => svc.cloudReset(),
  keyBackup: () => ({ ok: true, text: svc.keys.exportBackup() }),
  keyRestore: (a) => { const e = svc.keys.importBackup(a.text); return e ? { ok: false, error: e } : { ok: true, fp: svc.keys.fingerprint() }; },
  termux: (a) => ({ text: svc.termuxCommand(a.dir) }),
  copy: (a) => { stored.clip = a.text; return { ok: true }; },
  saveText: () => ({ ok: true }),
};
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.end(); return; }
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', async () => {
    if (req.method === 'GET') {                       // sert renderer/ (test seulement : la CSP recoit connect-src vers ce serveur)
      const f = path.join(__dirname, '..', 'renderer', req.url === '/' ? 'index.html' : req.url.split('?')[0]);
      if (!f.startsWith(path.join(__dirname, '..', 'renderer')) || !fs.existsSync(f)) { res.statusCode = 404; res.end(); return; }
      let data = fs.readFileSync(f);
      if (f.endsWith('index.html')) data = Buffer.from(data.toString('utf8').replace("img-src 'self' data:;", "img-src 'self' data:; connect-src http://127.0.0.1:*;"));
      res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream'); res.end(data); return;
    }
    const name = req.url.replace('/call/', '');
    if (name === 'clip') { res.end(JSON.stringify({ text: stored.clip || '' })); return; }
    try { const out = await handlers[name](body ? JSON.parse(body) : {}); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out)); }
    catch (e) { res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: String(e) })); }
  });
});
server.listen(0, '127.0.0.1', () => { console.log('PORT=' + server.address().port); });
