'use strict';
/** Controle croise : jetons crees ici verifies par le VRAI LicenseCodec.java d'AfreeBot, et jetons Java verifies ici. */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const codec = require('../core/codec');

function has(cmd) { const r = spawnSync(cmd, ['-version'], { encoding: 'utf8' }); return !r.error; }
if (!has('javac') || !has('java')) { console.log('Croise : Java absent, controle ignore'); process.exit(0); }

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'cross-'));
const src = ['LicenseCodec.java', 'CrossCheck.java'].map((f) => path.join(__dirname, 'java', f));
let r = spawnSync('javac', ['-encoding', 'UTF-8', '-d', out].concat(src), { encoding: 'utf8' });
if (r.status !== 0) { console.log('Compilation Java impossible :\n' + r.stderr); process.exit(1); }
function java(mode, keyB64, lines) {
  const x = spawnSync('java', ['-cp', out, 'mg.afreebot.CrossCheck', mode, keyB64], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  if (x.status !== 0) throw new Error(x.stderr);
  return x.stdout.split(/\r?\n/).filter((l) => l.length && !l.startsWith('Picked up'));
}

let total = 0, fails = 0;
function check(n, ok) { total++; if (!ok) { fails++; console.log('ECHEC: ' + n); } }

const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = kp.publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
const prv = kp.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const cases = [];
for (let i = 0; i < 40; i++) {
  const day = codec.DATE_BASE_EPOCH_DAY + 8000 + Math.floor(Math.random() * 3000);
  const units = i % 3 === 0 ? 144 : 1 + Math.floor(Math.random() * 143);
  const dev = i % 4 === 0 ? Buffer.alloc(4) : crypto.randomBytes(4);
  if (!dev.some((b) => b)) dev[0] = 7;
  cases.push({ day, units, dev, bound: dev.some((b) => b), id: codec.randomId() });
}
// 1) Node cree -> Java verifie
const toks = cases.map((c) => (c.units >= 144 ? codec.createUntil(kp.privateKey, c.id, c.day, c.dev) : codec.createUntilAt(kp.privateKey, c.id, c.day, c.units, c.dev)));
const res = java('verify', pub, toks);
check('Java a lu tous les jetons', res.length === cases.length);
cases.forEach((c, i) => {
  const p = (res[i] || '').split('|');
  check('Node->Java #' + i + ' (jour ' + c.day + ', ' + c.units + ')', p[0] === 'OK' && +p[1] === c.day && +p[2] === c.units && +p[3] === (c.bound ? 1 : 0) && p[4] === '0' && p[5] === '1' && p[6] === c.dev.toString('hex'));
});
// jeton altere -> Java refuse
const bytes = codec.unbase32(toks[0]); bytes[30] ^= 4;
const bad = java('verify', pub, [codec.group(codec.base32(bytes))]);
check('Java refuse un jeton altere', bad[0] === 'ERR|2');
// 2) Java cree -> Node verifie
const lines = cases.map((c) => [c.id.toString('hex'), c.day, c.units, c.dev.toString('hex')].join('|'));
const jt = java('sign', prv, lines);
check('Java a signe tous les jetons', jt.length === cases.length);
cases.forEach((c, i) => {
  const v = codec.verify(kp.publicKey, jt[i] || '');
  check('Java->Node #' + i, v.code === codec.OK && v.token.untilEpochDay === c.day && v.token.untilUnits === c.units && v.token.bound === c.bound && v.token.device.equals(c.dev) && v.token.absolute && !v.token.legacy);
});
// 3) meme clef publique/privee que l'Admin Android : sauvegarde AFB1 relue par Node
const { AdminKeys } = require('../core/keys');
const st = {}; const k = new AdminKeys({ get: (a, d) => (a in st ? st[a] : d), set: (a, v) => { st[a] = v; } });
check('Sauvegarde AFB1 du format Android relue', k.importBackup('AFB1:' + pub + ':' + prv) === null && k.publicB64() === pub);
console.log('Croise (Node <-> LicenseCodec.java) : ' + total + ' verifications, ' + fails + ' echec(s)');
process.exit(fails ? 1 : 0);
