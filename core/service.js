'use strict';
/**
 * Logique de l'application (sans Electron) : creer / verifier un jeton, texte a envoyer, historique, cloud, cle.
 * Port de AdminActivity (Admin Android 2.5.2). Tout est injectable pour etre teste.
 */
const codec = require('./codec');
const plan = require('./plan');
const { AdminKeys } = require('./keys');
const { History, PUBLIC_DEV, PRODUCT_NAME } = require('./history');
const { CloudSync } = require('./cloud');

const PRODUCT_KEY = ['afree', 'turbo'];
const MIN_TURBO = '1.6.0';
const MIN_BOT = '1.9.19';
const MIN_BOT_HOUR = '1.9.22';
const MIN_BOT_PUBLIC = '1.10.17';

class Service {
  /** stores : {keys, history, cloud} (chacun {get,set}) ; crypt : protection de la cle privee ; fetchImpl : reseau. */
  constructor(stores, crypt, fetchImpl) {
    this.keys = new AdminKeys(stores.keys, crypt);
    this.history = new History(stores.history);
    this.cloud = new CloudSync(stores.cloud, fetchImpl);
    this.refFp = '';
    this.keys.ensure();
  }

  keyMismatch() { return !!this.refFp && this.refFp.toLowerCase() !== this.keys.fingerprint().toLowerCase(); }
  keyMismatchText() {
    return 'Clé de cet ordinateur : ' + this.keys.fingerprint() + '. Clé du principal : ' + this.refFp + '.\n'
      + 'Elles sont DIFFÉRENTES : AfreeBot et TurboBot REFUSERONT les jetons créés ici. Demandez au principal sa sauvegarde '
      + 'de clé, puis CLÉ & RÉGLAGES → Restaurer une sauvegarde.';
  }

  minVersion(prod, hour, pub) {
    if (prod === 1) return MIN_TURBO;
    if (pub) return MIN_BOT_PUBLIC;
    return hour ? MIN_BOT_HOUR : MIN_BOT;
  }

  /** Texte a envoyer au client (port de shareText). */
  shareText(token, prod, days, hours, until, units, pub) {
    const hour = units < codec.UNITS_PER_DAY;
    const name = PRODUCT_NAME[prod === 1 ? 1 : 0];
    const endFull = plan.fmtEnd(until, units);
    if (pub) {
      const e = hour ? endFull : plan.fmtDay(until) + ' inclus';
      return "Votre jeton d'essai " + name + " (valable jusqu'au " + e + ') :\n\n' + token + '\n\n'
        + '1. Mettez ' + name + ' à jour (version ' + this.minVersion(prod, hour, true) + ' ou plus récente)\n'
        + '2. Ouvrez ' + name + ', dans « Licence » collez le jeton\n'
        + '3. Touchez « Activer le jeton » (Internet nécessaire)\n\n'
        + "Ce jeton d'essai marche sur tout téléphone et ne marche plus du tout après le " + endFull
        + ", même si vous réinstallez l'application.";
    }
    const end = hour ? endFull : plan.fmtDay(until) + ' inclus';
    const dur = days > 0 || hours > 0 ? ' (' + plan.durText(days, hours) + ')' : '';
    return 'Votre jeton ' + name + dur + " (valable jusqu'au " + end + ') :\n\n' + token + '\n\n'
      + '1. Mettez ' + name + ' à jour (version ' + this.minVersion(prod, hour, false) + ' ou plus récente)\n'
      + '2. Ouvrez ' + name + ', dans « Licence » collez le jeton\n'
      + '3. Touchez « Activer le jeton » (Internet nécessaire)\n\n'
      + 'Ce jeton est personnel : il ne fonctionne que dans ' + name + ', sur votre téléphone (code appareil) '
      + 'et plus du tout après le ' + endFull + ", même si vous réinstallez l'application.";
  }

  /**
   * Cree un jeton. p : {product 0|1, pub bool, mode 'until'|'duration', until (jour epoch), units, days, hours, device, note}.
   * Retourne {ok, error?, token, summary, share, ...}.
   */
  createToken(p, nowMs) {
    nowMs = nowMs || Date.now();
    if (this.keyMismatch()) return { ok: false, error: this.keyMismatchText() };
    const prod = p.product === 1 ? 1 : 0;
    const pub = !!p.pub;
    const note = String(p.note || '').trim();
    const units = p.units == null ? codec.UNITS_PER_DAY : p.units;
    let pl;
    if (pub) pl = plan.computePublic(p.until, units, nowMs);
    else pl = plan.compute(p.mode === 'until', p.until, units, p.days == null ? -1 : p.days, p.hours == null ? -1 : p.hours, nowMs);
    if (pl.err) return { ok: false, error: pl.err };

    let tag; let devCode = PUBLIC_DEV; let fromTurbo = false;
    if (pub) {
      tag = Buffer.alloc(4);
    } else {
      const dev = String(p.device || '').trim();
      if (!dev) return { ok: false, error: 'Code appareil obligatoire (' + PRODUCT_NAME[prod] + ' > Licence > Code appareil)' };
      let compact = dev.replace(/[\s-]/g, '').toUpperCase();
      if (compact.startsWith('TB')) { fromTurbo = true; compact = compact.slice(2); }
      tag = codec.parseDeviceCode(compact);
      if (!tag) return { ok: false, error: 'Code appareil invalide (ex. A1B2-C3D4, ou TB-A1B2-C3D4 pour TurboBot)' };
      if (fromTurbo && prod !== 1) return { ok: false, switchProduct: 1, error: 'Ce code vient de TurboBot (TB-…) : produit TurboBot sélectionné. Vérifiez puis touchez Générer.' };
      if (!fromTurbo && prod === 1) return { ok: false, error: 'TurboBot : le code appareil commence par TB- (ex. TB-A1B2-C3D4). Copiez-le depuis TurboBot > Licence.' };
      devCode = codec.deviceCode(tag);
      if (tag.every((b) => b === 0)) return { ok: false, error: 'Code appareil invalide (0000-0000)' };
    }
    const id = codec.randomId();
    const priv = this.keys.privateKey();
    const token = pl.units >= codec.UNITS_PER_DAY
      ? codec.createUntil(priv, id, pl.until, tag)
      : codec.createUntilAt(priv, id, pl.until, pl.units, tag);
    const chk = codec.verify(this.keys.publicKey(), token);
    const good = chk.code === codec.OK && !chk.token.legacy && chk.token.absolute
      && chk.token.untilEpochDay === pl.until && chk.token.untilUnits === pl.units && chk.token.bound === !pub;
    if (!good) return { ok: false, error: 'Erreur interne : jeton non valide, réessayez' };

    this.history.add(token, pl.days, pl.hours, pl.until, pl.units, note, devCode, prod, nowMs);
    if (!pub) {
      this.cloud.enqueue({
        id: chk.token.idHex, device: devCode, until: pl.until, units: pl.units, days: pl.days, hours: pl.hours,
        product: PRODUCT_KEY[prod], note, created: nowMs, fp: this.keys.fingerprint(),
      });
    }
    const hour = pl.units < codec.UNITS_PER_DAY;
    const endTxt = plan.fmtEnd(pl.until, pl.units) + (hour ? '' : ' inclus');
    let summary;
    if (pub) {
      summary = PRODUCT_NAME[prod] + " · jeton PUBLIC · valable jusqu'au " + endTxt
        + '\nmarche sur tout téléphone (pas de code appareil) · ' + PRODUCT_NAME[prod] + ' ' + this.minVersion(prod, hour, true) + ' ou plus requis'
        + '\nnon compté dans les jetons vendus';
    } else {
      summary = PRODUCT_NAME[prod] + ' · ' + plan.durText(pl.days, pl.hours) + " · valable jusqu'au " + endTxt
        + "\nréservé à l'appareil " + (prod === 1 ? 'TB-' : '') + devCode + ' · se réinstaller ne change rien'
        + (prod === 1 ? '\nTurboBot ' + MIN_TURBO + ' ou plus requis.' : (hour ? '\nAfreeBot ' + MIN_BOT_HOUR + ' ou plus requis (heure limite).' : ''));
    }
    return {
      ok: true, token, pub, product: prod, summary, until: pl.until, units: pl.units, days: pl.days, hours: pl.hours,
      share: this.shareText(token, prod, pl.days, pl.hours, pl.until, pl.units, pub),
      cloudPending: pub ? 0 : this.cloud.pending(),
    };
  }

  /** Verification d'un jeton colle (port de onVerify). */
  verifyToken(text) {
    const t = String(text || '').trim();
    if (!t) return { ok: false, message: "Collez d'abord un jeton" };
    let r;
    try { r = codec.verify(this.keys.publicKey(), t); } catch (e) { return { ok: false, message: 'Vérification impossible : ' + e.message }; }
    if (r.code === codec.BAD_SIGNATURE) return { ok: false, message: "Signature INVALIDE : ce jeton n'a pas été créé avec votre clé." };
    if (r.code !== codec.OK) return { ok: false, message: 'Jeton illisible (format incorrect ou incomplet).' };
    const k = r.token;
    const ok = !k.legacy && k.absolute && k.bound;
    const pubTok = !k.legacy && k.absolute && !k.bound;
    const msg = 'Jeton AUTHENTIQUE (signé par votre clé).\n\n'
      + (k.absolute
        ? "Valable jusqu'au " + plan.fmtEnd(k.untilEpochDay, k.untilUnits) + (k.untilUnits >= codec.UNITS_PER_DAY ? ' inclus' : ' (heure limite)')
        : 'Durée : ' + k.days + ' jours après activation') + '\n'
      + 'Appareil : ' + (k.bound ? 'lié au code ' + codec.deviceCode(k.device) : 'AUCUN (jeton public, tout téléphone)') + '\n'
      + 'Statut : ' + (ok
        ? 'ACCEPTÉ par AfreeBot ' + MIN_BOT + '+ et TurboBot ' + MIN_TURBO + "+ (si le code appareil correspond)."
        : pubTok ? 'PUBLIC : accepté par AfreeBot ' + MIN_BOT_PUBLIC + '+ et TurboBot ' + MIN_TURBO + "+ (tout téléphone, si la fin est à 31 jours au plus) ; les versions d'AfreeBot plus anciennes le refusent."
          : 'REFUSÉ (ancien format). Créez un nouveau jeton.') + '\n'
      + 'Identifiant : ' + k.idHex + '\n\n'
      + 'Cette application ne peut pas savoir si le jeton a déjà été utilisé : c\'est le téléphone du client qui s\'en souvient.';
    return { ok: true, message: msg, public: pubTok, bound: k.bound };
  }

  termuxCommand(dir) {
    return 'cd ~/' + dir + " && printf '%s\\n' '" + this.keys.publicB64()
      + "' > app/src/main/assets/license_pubkey.txt && git add -A"
      + ' && git commit -m "Licence : cle publique" && git push';
  }

  /** Etat pour l'interface. */
  state(nowMs) {
    return {
      fp: this.keys.fingerprint(), pubB64: this.keys.publicB64(), stats: this.history.stats(nowMs),
      cloud: { configured: this.cloud.configured(), url: this.cloud.url(), name: this.cloud.name(), owner: this.cloud.isOwner(), pending: this.cloud.pending() },
      keyMismatch: this.keyMismatch(), keyMismatchText: this.keyMismatch() ? this.keyMismatchText() : '',
    };
  }

  /** Synchronise le cloud : envoie la file puis charge le resume. */
  async syncCloud(tzMinutes) {
    if (!this.cloud.configured()) return { configured: false };
    await this.cloud.flush();
    const r = await this.cloud.load(tzMinutes);
    if (r.status === 401 || r.status === 403) return { configured: true, ok: false, status: r.status, error: 'Clé du serveur refusée', pending: this.cloud.pending() };
    if (!r.ok) return { configured: true, ok: false, status: r.status, error: 'Hors ligne ou serveur injoignable', pending: this.cloud.pending() };
    const owner = r.summary.role === 'owner';
    this.refFp = owner ? '' : String(r.summary.ref_fp || '');
    return { configured: true, ok: true, owner, name: r.summary.name || '', summary: owner ? r.summary : null, tokens: owner ? r.tokens : [], pending: this.cloud.pending(), ownFp: this.keys.fingerprint() };
  }

  async cloudTest() {
    const r = await this.cloud.request('GET', '/api/me', null);
    if (r.status >= 200 && r.status < 300) {
      try { const o = JSON.parse(r.body); this.cloud.saveIdentity(o.name || '', o.role || ''); return { ok: true, name: o.name || '', role: o.role || '' }; } catch (e) { /* tombe plus bas */ }
    }
    return { ok: false, status: r.status };
  }

  async cloudReset() {
    if (!this.cloud.isOwner()) return { ok: false, error: 'Réservé au principal' };
    const r = await this.cloud.request('POST', '/api/reset', '{"confirm":"RESET"}');
    if (r.status >= 200 && r.status < 300) {
      let del = 0; try { del = JSON.parse(r.body).deleted || 0; } catch (e) { /* ignore */ }
      return { ok: true, deleted: del };
    }
    return { ok: false, error: 'Échec (' + r.status + ')' };
  }
}

module.exports = { Service, PRODUCT_KEY, MIN_TURBO, MIN_BOT, MIN_BOT_HOUR, MIN_BOT_PUBLIC };
