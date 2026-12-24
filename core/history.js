'use strict';
/** Historique local des jetons et compteurs (port de AdminActivity : addHistory / refreshStats / exportHistory). */
const plan = require('./plan');

const HISTORY_MAX = 300;
const PUBLIC_DEV = 'PUBLIC';
const PRODUCT_NAME = ['AfreeBot', 'TurboBot'];

class History {
  constructor(store) { this.store = store; }
  items() { const a = this.store.get('items', []); return Array.isArray(a) ? a : []; }
  static countSold(a) { return a.filter((o) => o && !o.pub).length; }

  add(token, days, hours, until, units, note, dev, prod, now) {
    const old = this.items();
    const o = { t: token, d: days, hr: hours, p: prod, u: until, h: units, n: note || '', v: dev, ts: now || Date.now() };
    if (dev === PUBLIC_DEV) o.pub = true;
    const out = [o].concat(old).slice(0, HISTORY_MAX);
    this.store.set('items', out);
    if (dev !== PUBLIC_DEV) this.store.set('count_total', Math.max(this.store.get('count_total', 0), History.countSold(old)) + 1);
  }
  remove(token) { this.store.set('items', this.items().filter((o) => o.t !== token)); }

  /** {total, month, today} (les essais publics ne sont pas des ventes). */
  stats(nowMs) {
    const a = this.items();
    let total = this.store.get('count_total', 0);
    const sold = History.countSold(a);
    if (total < sold) total = sold;
    const n = new Date(nowMs || Date.now());
    const startDay = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    const startMonth = new Date(n.getFullYear(), n.getMonth(), 1).getTime();
    let month = 0, today = 0;
    for (const o of a) {
      if (o.pub) continue;
      if ((o.ts || 0) >= startMonth) month++;
      if ((o.ts || 0) >= startDay) today++;
    }
    return { total, month, today };
  }

  search(q) {
    const s = String(q || '').trim().toLowerCase();
    const a = this.items();
    if (!s) return a;
    return a.filter((o) => [o.n, o.v, o.t, PRODUCT_NAME[o.p === 1 ? 1 : 0]].join(' ').toLowerCase().includes(s));
  }

  exportText() {
    const pad = (n) => String(n).padStart(2, '0');
    let sb = 'Admin AfreeBot / TurboBot - historique des jetons\n';
    for (const o of this.items()) {
      const d = new Date(o.ts);
      const when = pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
      sb += '\n' + when + ' | ' + PRODUCT_NAME[o.p === 1 ? 1 : 0] + ' | ' + plan.durText(o.d || 0, o.hr || 0) + ' | '
        + (o.u > 0 ? "jusqu'au " + plan.fmtEnd(o.u, o.h || 144) : '') + ' | ' + (o.n || '') + ' | ' + (o.v || '') + ' | ' + o.t;
    }
    return sb;
  }
}

module.exports = { History, HISTORY_MAX, PUBLIC_DEV, PRODUCT_NAME };
