'use strict';
/**
 * Compteur partage des jetons (Cloudflare Workers + D1, dossier cloud/ du depot Admin).
 * Le jeton n'est JAMAIS envoye : seulement id, code appareil, date/heure limite, jours, heures, produit, note.
 * Hors ligne : les envois restent dans une file persistante (500 au plus) et repartent plus tard.
 */
const QUEUE_MAX = 500;

class CloudSync {
  constructor(store, fetchImpl) {
    this.store = store;
    this.fetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    this._flushing = null;
  }
  url() { return this.store.get('url', ''); }
  key() { return this.store.get('key', ''); }
  name() { return this.store.get('name', ''); }
  isOwner() { return this.store.get('role', '') === 'owner'; }
  configured() { return !!(this.url() && this.key()); }

  saveConfig(url, key) {
    let u = String(url || '').trim();
    while (u.endsWith('/')) u = u.slice(0, -1);
    this.store.set('url', u); this.store.set('key', String(key || '').trim()); this.store.set('name', ''); this.store.set('role', '');
  }
  saveIdentity(name, role) { this.store.set('name', name); this.store.set('role', role); }
  clear() { for (const k of ['url', 'key', 'name', 'role', 'queue']) this.store.set(k, k === 'queue' ? [] : ''); }

  queue() { const q = this.store.get('queue', []); return Array.isArray(q) ? q : []; }
  pending() { return this.queue().length; }
  enqueue(rec) { this.store.set('queue', this.queue().concat([rec]).slice(-QUEUE_MAX)); }

  /** Envoie la file ; retourne le nombre restant. */
  async flush() {
    if (!this.configured()) return this.pending();
    if (this._flushing) return this._flushing;
    this._flushing = (async () => {
      try {
        for (;;) {
          const q = this.queue();
          if (!q.length) return 0;
          const r = await this.request('POST', '/api/token', JSON.stringify(q[0]));
          const drop = (r.status >= 200 && r.status < 300) || r.status === 400;   // 400 : enregistrement invalide, inutile de reessayer
          if (!drop) return this.pending();                                         // reseau coupe, 401, serveur en panne : on garde
          this.store.set('queue', this.queue().slice(1));
        }
      } finally { this._flushing = null; }
    })();
    return this._flushing;
  }

  /** {status, body} ; status 0 = pas de reseau. */
  async request(method, path, body) {
    if (!this.fetch) return { status: 0, body: '' };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await this.fetch(this.url() + path, {
        method, signal: ctl.signal, cache: 'no-store',
        headers: Object.assign({ 'X-Admin-Key': this.key(), Accept: 'application/json' }, body != null ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
        body: body != null ? body : undefined,
      });
      const text = (await res.text()).slice(0, 2000000);
      return { status: res.status, body: text };
    } catch (e) { return { status: 0, body: '' }; } finally { clearTimeout(timer); }
  }

  /** Resume + liste (comme loadCloud de l'Admin Android). */
  async load(tzMinutes) {
    const sum = await this.request('GET', '/api/summary?tz=' + tzMinutes, null);
    const lst = sum.status >= 200 && sum.status < 300 ? await this.request('GET', '/api/tokens?limit=400', null) : sum;
    const ok = (r) => r.status >= 200 && r.status < 300;
    const out = { status: sum.status, ok: ok(sum) && ok(lst), pending: this.pending() };
    if (out.ok) {
      try {
        out.summary = JSON.parse(sum.body); out.tokens = JSON.parse(lst.body).tokens || [];
        this.saveIdentity(out.summary.name || this.name(), out.summary.role === 'owner' ? 'owner' : 'admin');
      } catch (e) { out.ok = false; }
    }
    return out;
  }
}

module.exports = { CloudSync, QUEUE_MAX };
