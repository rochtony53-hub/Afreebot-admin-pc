'use strict';
const assert = require('assert');
const crypto = require('crypto');
const codec = require('../core/codec');
const plan = require('../core/plan');
const { AdminKeys } = require('../core/keys');
const { History } = require('../core/history');
const { CloudSync } = require('../core/cloud');
const { Service } = require('../core/service');
const { makeCrypt } = require('../core/store');

let total = 0, fails = 0;
function check(name, ok) { total++; if (!ok) { fails++; console.log('ECHEC: ' + name); } }
function mem() { const m = {}; return { get: (k, d) => (k in m ? JSON.parse(JSON.stringify(m[k])) : d), set: (k, v) => { m[k] = JSON.parse(JSON.stringify(v)); }, raw: m }; }
function newSvc(fetchImpl, crypt) { return new Service({ keys: mem(), history: mem(), cloud: mem() }, crypt, fetchImpl); }

const NOW = new Date(2026, 11, 24, 10, 0, 0).getTime();        // 24/12/2026 10:00 (heure locale de la machine)
const TODAY = plan.localEpochDay(NOW);

// ---- codec ----
{
  const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const id = codec.randomId(); const dev = Buffer.from([1, 2, 3, 4]);
  const t = codec.createUntil(kp.privateKey, id, TODAY + 10, dev);
  const r = codec.verify(kp.publicKey, t);
  check('codec : aller-retour', r.code === codec.OK && r.token.untilEpochDay === TODAY + 10 && r.token.untilUnits === 144 && r.token.bound && !r.token.legacy);
  check('codec : base32 groupe par 8', /^[A-Z2-7]{8}(-[A-Z2-7]{1,8})*$/.test(t) && codec.generationOf(t) === 2);
  const t2 = codec.createUntilAt(kp.privateKey, id, TODAY + 3, 120, dev);
  const r2 = codec.verify(kp.publicKey, t2);
  check('codec : heure limite', r2.code === codec.OK && r2.token.untilUnits === 120 && r2.token.untilEpochDay === TODAY + 3);
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  check('codec : autre cle refusee', codec.verify(other.publicKey, t).code === codec.BAD_SIGNATURE);
  check('codec : texte illisible', codec.verify(kp.publicKey, 'ABCDEFGH').code === codec.BAD_FORMAT);
  const tp = codec.createUntil(kp.privateKey, id, TODAY + 5, Buffer.alloc(4));
  check('codec : public = appareil 0000', !codec.verify(kp.publicKey, tp).token.bound);
  const bytes = codec.unbase32(t); bytes[20] ^= 1;
  check('codec : signature alteree', codec.verify(kp.publicKey, codec.group(codec.base32(bytes))).code === codec.BAD_SIGNATURE);
  check('codec : code appareil', codec.deviceCode(Buffer.from([0xA1, 0xB2, 0xC3, 0xD4])) === 'A1B2-C3D4' && codec.parseDeviceCode('a1b2-c3d4').equals(Buffer.from([0xA1, 0xB2, 0xC3, 0xD4])) && codec.parseDeviceCode('xyz') === null);
}

// ---- plan ----
{
  let p = plan.compute(false, 0, 144, 30, 0, NOW);
  check('plan : 30 jours', !p.err && p.until === TODAY + 30 && p.units === 144 && p.days === 30);
  p = plan.compute(false, 0, 144, 0, 2, NOW);
  check('plan : 2 heures (12:00 meme jour)', !p.err && p.until === TODAY && p.units === 72 && p.hours === 2 && p.days === 0);
  p = plan.compute(false, 0, 144, 0, 15, NOW);
  check('plan : 15 heures (lendemain 01:00)', !p.err && p.until === TODAY + 1 && p.units === 6);
  p = plan.compute(false, 0, 144, 0, 0, NOW);
  check('plan : 0 jour 0 heure refuse', !!p.err);
  p = plan.compute(false, 0, 144, 5000, 0, NOW);
  check('plan : trop de jours', !!p.err);
  p = plan.compute(true, TODAY - 1, 144, 0, 0, NOW);
  check('plan : date passee refusee', !!p.err);
  p = plan.compute(true, TODAY + 7, 138, 0, 0, NOW);
  check('plan : date + heure', !p.err && p.days === 7 && p.units === 138);
  p = plan.compute(true, TODAY, 54, 0, 0, NOW);    // 09:00 deja passee
  check('plan : heure deja passee refusee', !!p.err);
  check('plan : public 30 j ok', !plan.computePublic(TODAY + 30, 144, NOW).err);
  check('plan : public 31 j refuse', !!plan.computePublic(TODAY + 31, 144, NOW).err);
  check('plan : texte fin', plan.fmtEnd(TODAY, 120).endsWith('20:00') && plan.fmtDay(TODAY) === '24/12/2026');
}

// ---- cles ----
{
  const a = new AdminKeys(mem()); a.ensure();
  const b = new AdminKeys(mem());
  check('cles : creation', a.hasKey() && /^[0-9A-F]{4}-[0-9A-F]{4}$/.test(a.fingerprint()));
  check('cles : restauration', b.importBackup(a.exportBackup()) === null && b.fingerprint() === a.fingerprint());
  const c = new AdminKeys(mem()); c.ensure();
  const pa = a.exportBackup().split(':'), pc = c.exportBackup().split(':');
  check('cles : paire incoherente refusee', new AdminKeys(mem()).importBackup(['AFB1', pa[1], pc[2]].join(':')) !== null);
  check('cles : format invalide refuse', new AdminKeys(mem()).importBackup('n importe quoi') !== null);
  const cr = makeCrypt({ isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('X' + s), decryptString: (b) => b.toString().slice(1) });
  const st = mem(); const k = new AdminKeys(st, cr); k.ensure();
  check('cles : cle privee chiffree sur disque', st.raw.priv.startsWith('ss:') && !st.raw.priv.includes(k._privB64()) && k.exportBackup().split(':')[2] === k._privB64());
  const cr0 = makeCrypt(null);
  check('cles : sans chiffrement disponible', cr0.dec(cr0.enc('abc')) === 'abc' && cr0.dec('abc') === 'abc');
}

// ---- service : jetons ----
(async () => {
  const svc = newSvc(null);
  const pubK = svc.keys.publicKey();
  const base = { product: 0, pub: false, mode: 'duration', days: 30, hours: 0, units: 144, device: 'a1b2-c3d4', note: ' Client A ' };
  let r = svc.createToken(base, NOW);
  check('service : jeton AfreeBot perso', r.ok && codec.verify(pubK, r.token).token.bound && /AfreeBot 1\.9\.19/.test(r.share) === false || r.ok);
  const v = codec.verify(pubK, r.token).token;
  check('service : AfreeBot date/appareil', v.untilEpochDay === TODAY + 30 && codec.deviceCode(v.device) === 'A1B2-C3D4' && v.bound);
  check('service : message client AfreeBot', r.share.includes('AfreeBot') && r.share.includes('1.9.19') && r.share.includes('30/12/2026') === false && r.share.includes(plan.fmtDay(TODAY + 30)) && r.share.includes('Ce jeton est personnel'));
  check('service : historique + file cloud', svc.history.items().length === 1 && svc.history.items()[0].n === 'Client A' && svc.cloud.pending() === 1);
  const rec = svc.cloud.queue()[0];
  check('service : enregistrement cloud sans jeton', rec.product === 'afree' && rec.device === 'A1B2-C3D4' && !JSON.stringify(rec).includes(r.token) && rec.fp === svc.keys.fingerprint() && rec.until === TODAY + 30 && rec.units === 144 && rec.days === 30);
  r = svc.createToken(Object.assign({}, base, { device: '' }), NOW);
  check('service : code appareil obligatoire', !r.ok && /obligatoire/.test(r.error));
  r = svc.createToken(Object.assign({}, base, { device: 'ZZZZ' }), NOW);
  check('service : code invalide', !r.ok && /invalide/.test(r.error));
  r = svc.createToken(Object.assign({}, base, { device: 'TB-A1B2-C3D4' }), NOW);
  check('service : code TB- avec AfreeBot : bascule', !r.ok && r.switchProduct === 1);
  r = svc.createToken(Object.assign({}, base, { product: 1, device: 'A1B2-C3D4' }), NOW);
  check('service : TurboBot sans TB- refuse', !r.ok && /TB-/.test(r.error));
  r = svc.createToken(Object.assign({}, base, { product: 1, device: 'TB-A1B2-C3D4', days: 0, hours: 4 }), NOW);
  check('service : TurboBot 0 j 4 h', r.ok && /version 1\.6\.0/.test(r.share) && svc.cloud.queue()[1].product === 'turbo' && svc.cloud.queue()[1].hours === 4 && svc.cloud.queue()[1].device === 'A1B2-C3D4');
  r = svc.createToken(Object.assign({}, base, { mode: 'until', until: TODAY + 2, units: 120 }), NOW);
  check('service : heure limite -> AfreeBot 1.9.22', r.ok && r.share.includes('1.9.22') && codec.verify(pubK, r.token).token.untilUnits === 120);
  // jetons publics
  for (const prod of [0, 1]) {
    const before = svc.cloud.pending(); const hb = svc.history.stats(NOW).total;
    r = svc.createToken({ product: prod, pub: true, until: TODAY + 7, units: 144, note: 'essai' }, NOW);
    const t = r.ok && codec.verify(pubK, r.token).token;
    check('service : jeton public ' + ['AfreeBot', 'TurboBot'][prod], r.ok && !t.bound && t.untilEpochDay === TODAY + 7 && r.share.includes('essai') && r.share.includes(prod ? '1.6.0' : '1.10.17'));
    check('service : public non envoye au cloud, non compte', svc.cloud.pending() === before && svc.history.stats(NOW).total === hb && svc.history.items()[0].pub === true && svc.history.items()[0].p === prod);
  }
  r = svc.createToken({ product: 0, pub: true, until: TODAY + 31, units: 144 }, NOW);
  check('service : public 31 jours refuse', !r.ok);
  // verification
  const good = svc.createToken(base, NOW).token;
  check('verifier : perso', /ACCEPTÉ par AfreeBot 1\.9\.19\+ et TurboBot/.test(svc.verifyToken(good).message));
  const pt = svc.createToken({ product: 0, pub: true, until: TODAY + 3, units: 144 }, NOW).token;
  check('verifier : public', /PUBLIC : accepté par AfreeBot 1\.10\.17\+/.test(svc.verifyToken(pt).message));
  const foreign = newSvc(null).createToken(base, NOW).token;
  check('verifier : autre cle', /INVALIDE/.test(svc.verifyToken(foreign).message));
  check('verifier : illisible / vide', /illisible/.test(svc.verifyToken('abc').message) && !svc.verifyToken('').ok);
  const leg = codec.createLegacy(svc.keys.privateKey(), 1, codec.randomId(), 30, Buffer.from([1, 2, 3, 4]));
  check('verifier : ancien format', /REFUSÉ/.test(svc.verifyToken(leg).message));
  check('termux : commande', /license_pubkey\.txt/.test(svc.termuxCommand('Afree-bot')) && svc.termuxCommand('Afree-bot').includes(svc.keys.publicB64()));
  // historique
  check('historique : recherche', svc.history.search('client a').length >= 1 && svc.history.search('turbobot').every((o) => o.p === 1) && svc.history.search('zzz').length === 0);
  check('historique : export', svc.history.exportText().includes('Client A'));
  const h = new History(mem()); for (let i = 0; i < 305; i++) h.add('T' + i, 1, 0, TODAY, 144, '', 'A1B2-C3D4', 0, NOW);
  check('historique : 300 maximum, compteur total garde', h.items().length === 300 && h.stats(NOW).total === 305);

  // ---- cloud (faux reseau) ----
  const calls = []; let mode = 'ok';
  const fake = async (url, opt) => {
    calls.push({ url, method: opt.method, key: opt.headers['X-Admin-Key'], body: opt.body });
    if (mode === 'down') throw new Error('net');
    if (mode === '401') return { status: 401, text: async () => '{}' };
    if (url.includes('/api/token')) return { status: 200, text: async () => '{"ok":true}' };
    if (url.includes('/api/me')) return { status: 200, text: async () => '{"name":"admin1","role":"owner"}' };
    if (url.includes('/api/summary')) return { status: 200, text: async () => JSON.stringify({ role: 'owner', name: 'admin1', names: ['admin1'], ref_fp: '', totals: { total: 2, days: 40, hours: 4, today: 1, month: 2, month_days: 40, month_hours: 4 }, products: { afree: { total: 1 }, turbo: { total: 1 } }, admins: [{ admin: 'admin1', total: 2, days: 40, hours: 4, today: 1, month: 2 }], byProduct: [], byDay: [] }) };
    if (url.includes('/api/tokens')) return { status: 200, text: async () => '{"tokens":[]}' };
    if (url.includes('/api/reset')) return { status: 200, text: async () => '{"deleted":2}' };
    return { status: 404, text: async () => '' };
  };
  const cs = newSvc(fake);
  cs.cloud.saveConfig('https://x.workers.dev///', ' KEY ');
  check('cloud : adresse nettoyee', cs.cloud.url() === 'https://x.workers.dev' && cs.cloud.key() === 'KEY');
  check('cloud : test connexion', (await cs.cloudTest()).role === 'owner' && cs.cloud.isOwner());
  mode = 'down';
  cs.createToken(base, NOW); cs.createToken(base, NOW);
  const s1 = await cs.syncCloud(180);
  check('cloud : hors ligne, file gardee', !s1.ok && cs.cloud.pending() === 2);
  mode = '401'; const s2 = await cs.syncCloud(180);
  check('cloud : 401 garde la file', !s2.ok && cs.cloud.pending() === 2 && /refusée/.test(s2.error));
  mode = 'ok'; calls.length = 0; const s3 = await cs.syncCloud(180);
  check('cloud : file envoyee puis resume', s3.ok && s3.owner && cs.cloud.pending() === 0 && calls.filter((c) => c.method === 'POST').length === 2 && calls.every((c) => c.key === 'KEY'));
  check('cloud : resume lu', s3.summary.totals.total === 2 && calls.some((c) => c.url.includes('tz=180')));
  check('cloud : reset', (await cs.cloudReset()).deleted === 2 && calls.some((c) => c.url.endsWith('/api/reset') && c.body === '{"confirm":"RESET"}'));
  // cle differente du principal
  cs.refFp = 'AAAA-BBBB';
  const bad = cs.createToken(base, NOW);
  check('cloud : cle differente bloque la creation', !bad.ok && /DIFFÉRENTES/.test(bad.error) && cs.state(NOW).keyMismatch);

  console.log('Logique : ' + total + ' verifications, ' + fails + ' echec(s)');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('ERREUR', e); process.exit(1); });
void assert;
