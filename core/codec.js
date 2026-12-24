'use strict';
/**
 * Format des jetons AfreeBot / TurboBot : port exact de LicenseCodec.java (Admin Android).
 * 79 octets : [0] version, [1..8] id, [9..10] jour limite (ou duree), [11..14] code appareil, [15..78] signature ECDSA P-256 (r||s).
 * Formats creables : 4 (date limite, fin de journee) et 5 (date limite + heure limite en tranches de 10 min).
 */
const crypto = require('crypto');

const VERSION = 3, VERSION_UNTIL = 4, VERSION_UNTIL_AT = 5, LEGACY_VERSION = 1, LEGACY_VERSION_UNTIL = 2;
const UNITS_PER_DAY = 144;
const DATE_BASE_EPOCH_DAY = 18262;
const MAX_DATE_OFFSET = 65535;
const HEADER_LEN = 15, SIG_LEN = 64, TOKEN_LEN = 79;
const OK = 0, BAD_FORMAT = 1, BAD_SIGNATURE = 2;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32(buf) {
  let out = '', bits = 0, acc = 0;
  for (const b of buf) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(acc >> (bits - 5)) & 31]; bits -= 5; }
    acc &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(acc << (5 - bits)) & 31];
  return out;
}

/** Texte saisi par un humain : casse, espaces, tirets, retours ignores. null si caractere invalide. */
function unbase32(text) {
  if (typeof text !== 'string') return null;
  const clean = text.replace(/[-\s\u00A0\u200B]/g, '').toUpperCase();
  if (!clean.length) return null;
  const out = Buffer.alloc(Math.floor(clean.length * 5 / 8));
  let acc = 0, bits = 0, idx = 0;
  for (const ch of clean) {
    const v = B32.indexOf(ch);
    if (v < 0) return null;
    acc = (acc << 5) | v; bits += 5;
    if (bits >= 8) {
      if (idx < out.length) out[idx++] = (acc >> (bits - 8)) & 0xFF;
      bits -= 8; acc &= (1 << bits) - 1;
    }
  }
  return idx === out.length ? out : null;
}

function group(s) { return s.replace(/(.{8})(?=.)/g, '$1-'); }
function hex(b) { return Buffer.from(b).toString('hex'); }

function privateKeyFromB64(b64) { return crypto.createPrivateKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'pkcs8' }); }
function publicKeyFromB64(b64) { return crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' }); }

function signAndEncode(privKey, head) {
  const sig = crypto.sign('sha256', head, { key: privKey, dsaEncoding: 'ieee-p1363' });
  if (sig.length !== SIG_LEN) throw new Error('signature');
  return group(base32(Buffer.concat([head, sig])));
}

function checkIdDevice(id, device) {
  if (!Buffer.isBuffer(id) || id.length !== 8) throw new Error('id : 8 octets');
  if (!Buffer.isBuffer(device) || device.length !== 4) throw new Error('device : 4 octets');
}

/** Jeton valable jusqu'a un jour (inclus) : format 4. */
function createUntil(privKey, id, untilEpochDay, device) {
  checkIdDevice(id, device);
  const off = untilEpochDay - DATE_BASE_EPOCH_DAY;
  if (!Number.isInteger(off) || off < 0 || off > MAX_DATE_OFFSET) throw new Error('date hors limites');
  const head = Buffer.alloc(HEADER_LEN);
  head[0] = VERSION_UNTIL; id.copy(head, 1); head[9] = off >> 8; head[10] = off & 255; device.copy(head, 11);
  return signAndEncode(privKey, head);
}

/** Jeton valable jusqu'a un jour ET une heure (format 5). units : 1..144 tranches de 10 min depuis minuit. */
function createUntilAt(privKey, id, untilEpochDay, units, device) {
  checkIdDevice(id, device);
  if (!Number.isInteger(units) || units < 1 || units > UNITS_PER_DAY) throw new Error('heure hors limites');
  const off = untilEpochDay - DATE_BASE_EPOCH_DAY;
  if (!Number.isInteger(off) || off < 0 || off > MAX_DATE_OFFSET) throw new Error('date hors limites');
  const head = Buffer.alloc(HEADER_LEN);
  head[0] = VERSION_UNTIL_AT; id.copy(head, 1, 0, 7); head[8] = units; head[9] = off >> 8; head[10] = off & 255; device.copy(head, 11);
  return signAndEncode(privKey, head);
}

/** Jeton de generation 1/3 (anciens formats) : uniquement pour les tests croises. */
function createLegacy(privKey, version, id, daysOrUntil, device) {
  checkIdDevice(id, device);
  const head = Buffer.alloc(HEADER_LEN);
  head[0] = version; id.copy(head, 1);
  let field = daysOrUntil;
  if (version === LEGACY_VERSION_UNTIL) field = daysOrUntil - DATE_BASE_EPOCH_DAY;
  head[9] = field >> 8; head[10] = field & 255; device.copy(head, 11);
  return signAndEncode(privKey, head);
}

function knownVersion(v) { return v === VERSION || v === VERSION_UNTIL || v === VERSION_UNTIL_AT || v === LEGACY_VERSION || v === LEGACY_VERSION_UNTIL; }

/** Verifie un jeton. Retourne {code, token}. */
function verify(pubKey, text) {
  const all = unbase32(text);
  if (!all || all.length !== TOKEN_LEN || !knownVersion(all[0])) return { code: BAD_FORMAT, token: null };
  const head = all.subarray(0, HEADER_LEN);
  const raw = all.subarray(HEADER_LEN);
  let ok = false;
  try { ok = crypto.verify('sha256', head, { key: pubKey, dsaEncoding: 'ieee-p1363' }, raw); } catch (e) { ok = false; }
  if (!ok) return { code: BAD_SIGNATURE, token: null };
  const field = (head[9] << 8) | head[10];
  const id = Buffer.from(head.subarray(1, 9));
  const device = Buffer.from(head.subarray(11, 15));
  const bound = device.some((b) => b !== 0);
  if (head[0] === VERSION_UNTIL_AT) {
    const units = head[8];
    if (units < 1 || units > UNITS_PER_DAY) return { code: BAD_FORMAT, token: null };
    id[7] = 0;
    return { code: OK, token: { id, idHex: hex(id), days: 0, device, bound, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, untilUnits: units, legacy: false } };
  }
  if (head[0] === VERSION_UNTIL || head[0] === LEGACY_VERSION_UNTIL) {
    return { code: OK, token: { id, idHex: hex(id), days: 0, device, bound, absolute: true, untilEpochDay: DATE_BASE_EPOCH_DAY + field, untilUnits: UNITS_PER_DAY, legacy: head[0] !== VERSION_UNTIL } };
  }
  if (field < 1 || field > 3650) return { code: BAD_FORMAT, token: null };
  return { code: OK, token: { id, idHex: hex(id), days: field, device, bound, absolute: false, untilEpochDay: 0, untilUnits: UNITS_PER_DAY, legacy: true } };
}

/** 2 = jeton actuel (format 4 ou 5), 1 = ancien format, 0 = illisible. Sans verifier la signature. */
function generationOf(text) {
  const all = unbase32(text);
  if (!all || all.length !== TOKEN_LEN) return 0;
  const v = all[0];
  if (v === VERSION_UNTIL || v === VERSION_UNTIL_AT) return 2;
  if (v === VERSION || v === LEGACY_VERSION || v === LEGACY_VERSION_UNTIL) return 1;
  return 0;
}

/** Etiquette de 4 octets d'un identifiant d'appareil (jamais tout a zero). */
function deviceTag(seed) {
  const h = crypto.createHash('sha256').update('afreebot-device:' + seed, 'utf8').digest();
  const out = Buffer.from(h.subarray(0, 4));
  if (!out[0] && !out[1] && !out[2] && !out[3]) out[3] = 1;
  return out;
}
function deviceCode(tag) { const h = hex(tag).toUpperCase(); return h.slice(0, 4) + '-' + h.slice(4, 8); }
function parseDeviceCode(text) {
  if (typeof text !== 'string') return null;
  const s = text.replace(/[-\s]/g, '').toUpperCase();
  if (!/^[0-9A-F]{8}$/.test(s)) return null;
  return Buffer.from(s, 'hex');
}

function randomId() { return crypto.randomBytes(8); }

module.exports = {
  VERSION, VERSION_UNTIL, VERSION_UNTIL_AT, LEGACY_VERSION, LEGACY_VERSION_UNTIL, UNITS_PER_DAY, DATE_BASE_EPOCH_DAY, MAX_DATE_OFFSET,
  TOKEN_LEN, OK, BAD_FORMAT, BAD_SIGNATURE,
  base32, unbase32, group, hex, privateKeyFromB64, publicKeyFromB64, createUntil, createUntilAt, createLegacy, verify, generationOf,
  deviceTag, deviceCode, parseDeviceCode, randomId,
};
