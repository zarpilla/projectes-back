'use strict';

/**
 * The comarca of a town (issues/489, «Impuls comercialització»): the office
 * filters a member's list of points by comarca, so the server has to know it.
 *
 * Same resolution as the routes map of the front (projectes-front
 * src/domain/routeMap.js, issues/356): the town's municipality_code, else a
 * village named in VILLAGES, else the municipality with the same name. A town
 * is a free name (a village, a typo, a warehouse). `src/data/comarques.json` is
 * src/data/catalunyaMap.json of the front without the shapes; keep VILLAGES
 * in step with the front's.
 */

const DATA = require('../data/comarques.json');

// city.municipality_code of a town the office keeps off the map
const OFF_MAP = 'none';

const normalizeName = (name) =>
  String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

// lower case, no accents, no article, no notes: "L'Escala" = "l'Escala",
// "Sant Gregori (7h - 8h)" = "Sant Gregori"
const placeKey = (name) =>
  normalizeName(String(name || '').replace(/[([].*$/, ''))
    .replace(/^(el|la|els|les)\s+/, '')
    .replace(/^l'\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();

// towns that are not named as their municipality (as in the front)
const VILLAGES = {
  "can blanc": "Santa Pau",
  calonge: "Calonge i Sant Antoni",
  "sant antoni de calonge": "Calonge i Sant Antoni",
  camallera: "Saus, Camallera i Llampaies",
  cogolls: "les Planes d'Hostoles",
  "corro d'avall": "les Franqueses del Vallès",
  llerona: "les Franqueses del Vallès",
  cruilles: "Cruïlles, Monells i Sant Sadurní de l'Heura",
  monells: "Cruïlles, Monells i Sant Sadurní de l'Heura",
  "sant sadurni de l'heura": "Cruïlles, Monells i Sant Sadurní de l'Heura",
  empuriabrava: "Castelló d'Empúries",
  esparraguera: "Esparreguera",
  fellines: "Viladasens",
  floresta: "Sant Cugat del Vallès",
  valldoreix: "Sant Cugat del Vallès",
  fontclara: "Palau-sator",
  fonteta: "Forallac",
  peratallada: "Forallac",
  vulpellac: "Forallac",
  gauses: "Vilopriu",
  ginestar: "Sant Gregori",
  estartit: "Torroella de Montgrí",
  canya: "la Vall de Bianya",
  llabia: "Fontanilles",
  marza: "Pedret i Marzà",
  mata: "Porqueres",
  montagut: "Montagut i Oix",
  "platja d'aro": "Castell-Platja d'Aro",
  riudellots: "Riudellots de la Selva",
  riuderenes: "Riudarenes",
  "sant miquel de balanya": "Seva",
  "sant vicencs de torello": "Sant Vicenç de Torelló",
  "sant vicens dels horts": "Sant Vicenç dels Horts",
  "santa coloma de gramanet": "Santa Coloma de Gramenet",
  terradelles: "Vilademuls",
  vilafreser: "Vilademuls",
  ullestret: "Ullastret",
  "vila-robau": "Ventalló",
  vilavenut: "Fontcoberta"
};

const MUNICIPIS = DATA.municipis.map(([code, name, comarca]) => ({ code, name, comarca }));
const BY_CODE = new Map(MUNICIPIS.map((m) => [m.code, m]));
const BY_KEY = new Map(MUNICIPIS.map((m) => [placeKey(m.name), m]));

/** The municipality `{ code, name, comarca }` of a town `{ name, municipality_code }`, or null. */
function townPlace(city) {
  if (!city) return null;
  const code = city.municipality_code;
  if (code === OFF_MAP) return null;
  if (code && BY_CODE.has(code)) return BY_CODE.get(code);
  const key = placeKey(city.name);
  if (VILLAGES[key]) return BY_KEY.get(placeKey(VILLAGES[key])) || null;
  return BY_KEY.get(key) || null;
}

/** `{ code, name }` of the comarca of a town, or null when it can't be placed. */
function comarcaOf(city) {
  const place = townPlace(city);
  if (!place || !DATA.comarques[place.comarca]) return null;
  return { code: place.comarca, name: DATA.comarques[place.comarca] };
}

/** Every comarca, `[{ code, name }]` by name. */
const COMARQUES = Object.entries(DATA.comarques)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name, 'ca'));

module.exports = { comarcaOf, townPlace, placeKey, COMARQUES, VILLAGES };
