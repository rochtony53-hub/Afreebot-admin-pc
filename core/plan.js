'use strict';
/** Calcul de la fin d'un jeton : port de TokenPlan.java (heure locale de l'ordinateur). */
const { UNITS_PER_DAY, DATE_BASE_EPOCH_DAY, MAX_DATE_OFFSET } = require('./codec');

const MAX_DAYS = 3650;
const PUBLIC_MAX_DAYS = 30;
const PUBLIC_MAX_MS = 31 * 86400000 - 10 * 60000;

function utcEpochDay(year, month0, day) { return Math.floor(Date.UTC(year, month0, day) / 86400000); }
function localEpochDay(nowMs) { const d = new Date(nowMs); return utcEpochDay(d.getFullYear(), d.getMonth(), d.getDate()); }
function ymd(epochDay) { const d = new Date(epochDay * 86400000); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; }

/** Minuit local du jour + units x 10 min (en ms). */
function endMs(epochDay, units) {
  const [y, m, d] = ymd(epochDay);
  return new Date(y, m, d, 0, 0, 0, 0).getTime() + units * 600000;
}
function hoursLeft(epochDay, units, nowMs) {
  const left = endMs(epochDay, units) - nowMs;
  return Math.max(1, Math.floor((left + 3599999) / 3600000));
}
const pad2 = (n) => String(n).padStart(2, '0');
function fmtDay(epochDay) { const [y, m, d] = ymd(epochDay); return pad2(d) + '/' + pad2(m + 1) + '/' + String(y).padStart(4, '0'); }
function fmtUnits(units) { const min = units * 10; return pad2(Math.floor(min / 60) % 24) + ':' + pad2(min % 60); }
function fmtEnd(epochDay, units) { return units >= UNITS_PER_DAY ? fmtDay(epochDay) : fmtDay(epochDay) + ' à ' + fmtUnits(units); }
function durText(days, hours) { return days + ' j' + (hours > 0 ? ' ' + hours + ' h' : ''); }
function soldText(days, hours) { return hours > 0 ? days + ' j + ' + hours + ' h' : days + ' jours'; }

/**
 * @param untilMode  vrai : date limite ; faux : duree (jours + heures a partir de maintenant)
 * @param daysIn / hoursIn  entiers >= 0 (-1 si illisible)
 */
function compute(untilMode, untilEpochDay, endUnits, daysIn, hoursIn, nowMs) {
  const p = { until: 0, units: UNITS_PER_DAY, days: 0, hours: 0, err: null };
  const today = localEpochDay(nowMs);
  if (untilMode) {
    p.until = untilEpochDay;
    if (p.until < today) { p.err = "La date limite doit être aujourd'hui ou plus tard"; return p; }
    p.units = endUnits;
    p.days = Math.max(0, p.until - today);
    if (p.until === today) p.hours = hoursLeft(p.until, p.units, nowMs);
  } else {
    const d = daysIn, h = hoursIn;
    if (d < 0 || h < 0) { p.err = 'Jours et heures : des nombres entiers'; return p; }
    if (d > MAX_DAYS) { p.err = 'Jours : au plus ' + MAX_DAYS; return p; }
    if (h > 23) { p.err = 'Heures : de 0 à 23 (au-delà, utilisez les jours)'; return p; }
    if (d === 0 && h === 0) {
      if (endUnits >= UNITS_PER_DAY) { p.err = 'Indiquez une durée : au moins 1 heure ou 1 jour'; return p; }
      p.until = today; p.units = endUnits; p.hours = hoursLeft(p.until, p.units, nowMs);
    } else if (h === 0) {
      p.until = today + d; p.units = endUnits; p.days = d;
    } else {
      const c = new Date(nowMs);
      c.setDate(c.getDate() + d);
      const e = new Date(c.getTime() + h * 3600000);
      const mins = e.getHours() * 60 + e.getMinutes() + (e.getSeconds() > 0 || e.getMilliseconds() > 0 ? 1 : 0);
      let u = Math.floor((mins + 9) / 10);                       // arrondi AU-DESSUS
      p.until = utcEpochDay(e.getFullYear(), e.getMonth(), e.getDate());
      if (u <= 0) { p.until -= 1; u = UNITS_PER_DAY; }
      p.units = Math.min(u, UNITS_PER_DAY); p.days = d; p.hours = h;
    }
  }
  const off = p.until - DATE_BASE_EPOCH_DAY;
  if (off < 0 || off > MAX_DATE_OFFSET) { p.err = 'Date hors limites'; return p; }
  if (p.units < UNITS_PER_DAY && endMs(p.until, p.units) <= nowMs + 60000) p.err = "L'heure limite (" + fmtUnits(p.units) + ') est déjà passée';
  return p;
}

/** Jeton public (essai, tout telephone) : 30 jours au plus. */
function computePublic(untilEpochDay, endUnits, nowMs) {
  const p = compute(true, untilEpochDay, endUnits, 0, 0, nowMs);
  if (p.err) return p;
  const today = localEpochDay(nowMs);
  if (p.until > today + PUBLIC_MAX_DAYS || endMs(p.until, p.units) - nowMs > PUBLIC_MAX_MS) p.err = 'Jeton public : ' + PUBLIC_MAX_DAYS + " jours au maximum à partir d'aujourd'hui";
  return p;
}

function endOfMonthEpochDay(monthsAhead, nowMs) {
  const n = new Date(nowMs);
  const last = new Date(n.getFullYear(), n.getMonth() + monthsAhead + 1, 0);
  return utcEpochDay(last.getFullYear(), last.getMonth(), last.getDate());
}
function endOfYearEpochDay(nowMs) { return utcEpochDay(new Date(nowMs).getFullYear(), 11, 31); }

module.exports = {
  MAX_DAYS, PUBLIC_MAX_DAYS, utcEpochDay, localEpochDay, ymd, endMs, fmtDay, fmtUnits, fmtEnd, durText, soldText,
  compute, computePublic, endOfMonthEpochDay, endOfYearEpochDay,
};
