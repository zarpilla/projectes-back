'use strict';

/**
 * Texts of the order slip (albarà PDF). The time slots are stored as decimal
 * hours and the kilos as a decimal: the slip read «De 9.5h a 13.5h» and
 * «13.8 kg» instead of «De 9:30 a 13:30» and «13,8 kg» (issues/298).
 */

/** 9.5 → «9:30», 18 → «18:00». */
function hourText(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  let hours = Math.floor(n);
  let minutes = Math.round((n - hours) * 60);
  if (minutes === 60) {
    hours += 1;
    minutes = 0;
  }
  return `${hours}:${String(minutes).padStart(2, '0')}`;
}

/** «De 9:30 a 13:30», or null when the slot is not set. */
function timeSlotText(start, end) {
  if (start === null || start === undefined || start === '' || end === null || end === undefined || end === '') {
    return null;
  }
  return `De ${hourText(start)} a ${hourText(end)}`;
}

/** Kilos with a decimal comma and at most two decimals: «13,8». */
function kilogramsText(value) {
  const n = Number(value) || 0;
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/** «3 caixes - 13,8 kg». */
function loadText(order) {
  const units = Number(order.units) || 0;
  return `${units} ${units === 1 ? 'caixa' : 'caixes'} - ${kilogramsText(order.kilograms)} kg`;
}

const filled = (value) => (value === null || value === undefined ? '' : String(value).trim());

/** Whether the point's sector is «Particular» (a private customer, issues/360). */
function isParticular(contact) {
  const name = contact && contact.sector && typeof contact.sector === 'object' ? contact.sector.name : '';
  return (
    filled(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '') === 'particular'
  );
}

/**
 * The alternative point of a delivery point (issues/352): where the boxes go
 * when the point is closed, a neighbour. «Maria (veïna) - C/ Major 3, 2n», or
 * null without an address.
 */
function alternativePointText(contact) {
  if (!contact || !filled(contact.alt_address)) return null;
  return [filled(contact.alt_name), filled(contact.alt_address)].filter(Boolean).join(' - ');
}

/**
 * What the slip's NOTES add from the point (issues/352): the phone of a
 * private customer, always, and the alternative point with its hours and
 * phone when there is one.
 */
function slipPointNotes(order) {
  const contact = (order && order.contact) || {};
  const lines = [];
  const phone = filled(order && order.contact_phone) || filled(contact.phone);
  if (isParticular(contact) && phone) lines.push(`Tel.: ${phone}`);
  const alternative = alternativePointText(contact);
  if (alternative) {
    const more = [filled(contact.alt_schedule), filled(contact.alt_phone) && `Tel. ${filled(contact.alt_phone)}`];
    lines.push(`PUNT ALTERNATIU: ${[alternative, ...more].filter(Boolean).join(' - ')}`);
  }
  return lines;
}

module.exports = {
  hourText,
  timeSlotText,
  kilogramsText,
  loadText,
  isParticular,
  alternativePointText,
  slipPointNotes,
};
