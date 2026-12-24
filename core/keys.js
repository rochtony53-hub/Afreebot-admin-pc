'use strict';
/** Paire de cles ECDSA P-256 de l'administrateur (meme format de sauvegarde « AFB1:<publique>:<privee> » que l'Admin Android). */
const crypto = require('crypto');
const codec = require('./codec');

const PREFIX = 'AFB1';

class AdminKeys {
  /** store : {get(k,def), set(k,v)} ; crypt : {enc(s), dec(s)} (protege la cle privee sur le disque ; identite par defaut). */
  constructor(store, crypt) {
    this.store = store;
    this.crypt = crypt || { enc: (s) => s, dec: (s) => s };
  }
  hasKey() { return !!(this.publicB64() && this.store.get('priv', '')); }
  ensure() {
    if (this.hasKey()) return false;
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    this._save(kp.publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
      kp.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'));
    return true;
  }
  _save(pub, priv) { this.store.set('pub', pub); this.store.set('priv', this.crypt.enc(priv)); }
  publicB64() { return this.store.get('pub', ''); }
  _privB64() { return this.crypt.dec(this.store.get('priv', '')); }
  publicKey() { return codec.publicKeyFromB64(this.publicB64()); }
  privateKey() { return codec.privateKeyFromB64(this._privB64()); }
  fingerprint() {
    try {
      const h = crypto.createHash('sha256').update(Buffer.from(this.publicB64(), 'base64')).digest();
      const x = h.subarray(0, 4).toString('hex').toUpperCase();
      return x.slice(0, 4) + '-' + x.slice(4, 8);
    } catch (e) { return '?'; }
  }
  exportBackup() { return PREFIX + ':' + this.publicB64() + ':' + this._privB64(); }

  /** Restaure une sauvegarde apres avoir verifie que les deux cles vont ensemble. Retourne null si OK, sinon le message d'erreur. */
  importBackup(text) {
    try {
      const p = String(text || '').trim().split(':');
      if (p.length !== 3 || p[0] !== PREFIX) return 'Format de sauvegarde invalide.';
      const pub = codec.publicKeyFromB64(p[1]);
      const prv = codec.privateKeyFromB64(p[2]);
      const tok = codec.createUntil(prv, Buffer.alloc(8, 9), codec.DATE_BASE_EPOCH_DAY + 10, Buffer.alloc(4));
      if (codec.verify(pub, tok).code !== codec.OK) return 'Les deux clés ne correspondent pas.';
      this._save(p[1], p[2]);
      return null;
    } catch (e) { return 'Sauvegarde illisible.'; }
  }
}

module.exports = { AdminKeys, PREFIX };
