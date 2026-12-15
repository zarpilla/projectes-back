'use strict';

/**
 * «Impuls comercialització» settings (issues/489): what each user reads of
 * them and the office's changes, checked.
 */

const { memberFilters } = require('./impulse-points');
const { COMARQUES } = require('../../../services/comarca');

const DISABLED_MESSAGE = 'Parla amb la coordinació de la Diligència per activar aquesta funcionalitat';

/** What the settings endpoint answers: everything for the office, her own part for a member. */
function settingsView(settings, { office, userId }) {
  const base = {
    weeks: settings.weeks,
    weekly_pct: settings.weekly_pct,
    fortnightly_pct: settings.fortnightly_pct,
    comarques: COMARQUES,
  };
  if (office) {
    const members = {};
    for (const [id, raw] of Object.entries(settings.members)) members[id] = memberFilters(raw);
    return { ...base, members };
  }
  return { ...base, own: memberFilters(settings.members[String(userId)]) };
}

/** The office's changes, checked: `null` and a message when they can't be saved. */
function settingsChanges(payload) {
  const changes = {};
  if ('weeks' in payload) {
    const weeks = Number(payload.weeks);
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 104) return { error: 'Les setmanes han de ser un nombre enter entre 1 i 104.' };
    changes.weeks = weeks;
  }
  for (const key of ['weekly_pct', 'fortnightly_pct']) {
    if (key in payload) {
      const pct = Number(payload[key]);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { error: 'Els percentatges han de ser entre 0 i 100.' };
      changes[key] = pct;
    }
  }
  if ('members' in payload) {
    const members = payload.members;
    if (!members || typeof members !== 'object' || Array.isArray(members)) return { error: 'Configuració de sòcies no vàlida.' };
    changes.members = {};
    for (const [id, raw] of Object.entries(members)) {
      if (!/^\d+$/.test(id)) continue;
      changes.members[id] = memberFilters(raw);
    }
  }
  return { changes };
}

module.exports = { DISABLED_MESSAGE, settingsView, settingsChanges };
