'use strict';
/** Stockage JSON sur disque (ecriture atomique) + protection facultative de la cle privee (Electron safeStorage). */
const fs = require('fs');
const path = require('path');

class FileStore {
  constructor(file) { this.file = file; this.data = null; }
  _load() {
    if (this.data) return;
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { this.data = {}; }
    if (!this.data || typeof this.data !== 'object') this.data = {};
  }
  get(k, def) { this._load(); return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : def; }
  set(k, v) {
    this._load();
    this.data[k] = v;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }
}

/** safe : objet de type safeStorage {isEncryptionAvailable, encryptString, decryptString} ou null. */
function makeCrypt(safe) {
  const can = () => { try { return !!safe && safe.isEncryptionAvailable(); } catch (e) { return false; } };
  return {
    enc(s) { return can() ? 'ss:' + safe.encryptString(s).toString('base64') : 'pt:' + s; },
    dec(s) {
      if (typeof s !== 'string') return '';
      if (s.startsWith('ss:')) return safe.decryptString(Buffer.from(s.slice(3), 'base64'));
      if (s.startsWith('pt:')) return s.slice(3);
      return s;
    },
    protectedOnDisk: can,
  };
}

module.exports = { FileStore, makeCrypt };
