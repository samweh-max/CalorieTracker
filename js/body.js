// Samslimmer — smart-scale imports (body composition).
// Reads the CSV that scale apps export (Fitdays, Renpho, Arboleaf, Eufy and similar),
// keeps one reading per day, and works out trends and healthy ranges for the dashboard.
import * as S from './store.js';

// What each metric is, how to show it, and which direction is "good".
export const METRICS = {
  fat:      { name: 'Body fat',      unit: '%',  dec: 1, good: -1, short: 'Fat' },
  muscle:   { name: 'Muscle mass',   unit: 'kg', dec: 1, good: 1, mass: true, short: 'Muscle' },
  water:    { name: 'Body water',    unit: '%',  dec: 1, good: 1, short: 'Water' },
  visceral: { name: 'Visceral fat',  unit: '',   dec: 0, good: -1, short: 'Visceral', step: [1, 2, 5] },
  lean:     { name: 'Lean mass',     unit: 'kg', dec: 1, good: 1, mass: true, short: 'Lean' },
  fatkg:    { name: 'Fat mass',      unit: 'kg', dec: 1, good: -1, mass: true, short: 'Fat mass' },
  skm:      { name: 'Skeletal muscle', unit: 'kg', dec: 1, good: 1, mass: true, short: 'Skeletal' },
  protein:  { name: 'Protein',       unit: '%',  dec: 1, good: 1, short: 'Protein' },
  subfat:   { name: 'Subcutaneous fat', unit: '%', dec: 1, good: -1, short: 'Subcut. fat' },
  bone:     { name: 'Bone mass',     unit: 'kg', dec: 1, good: 0, mass: true, short: 'Bone' },
  bmr:      { name: 'BMR',           unit: 'kcal', dec: 0, good: 0, short: 'BMR', step: [5, 10, 20, 50, 100] },
  age:      { name: 'Body age',      unit: 'yrs', dec: 0, good: -1, short: 'Body age', step: [1, 2, 5] },
  bmi:      { name: 'BMI',           unit: '',   dec: 1, good: 0, short: 'BMI' }
};
export const ORDER = ['fat', 'muscle', 'water', 'visceral', 'lean', 'fatkg', 'skm', 'subfat', 'protein', 'bone', 'bmr', 'age', 'bmi'];

// Header text -> metric. Checked in order; the first match wins.
const COLS = [
  ['time', /^(time|date|date ?time|measured|measurement (time|date)|timestamp)/],
  ['weight', /^(body )?weight\b/],
  ['bmi', /^bmi\b/],
  ['fatkg', /(body )?fat mass/],
  ['subfat', /subcutaneous/],
  ['visceral', /visceral/],
  ['fat', /^(body )?fat\b|fat ?%|fat rate|body fat/],
  ['skm', /skeletal/],
  ['muscle', /^muscle( mass)?\b(?!.*%)/],
  ['water', /water|hydration/],
  ['lean', /lean|fat.?free/],
  ['bone', /^bone( mass)?\b(?!.*%)/],
  ['bmr', /\bbmr\b|basal metabolic/],
  ['protein', /^protein/],
  ['age', /body age|metabolic age/]
];

function splitCsv(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',' || ch === ';' || ch === '\t') { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out.map(s => s.trim());
}
function parseWhen(s) {
  s = (s || '').trim(); if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (m) return { k: m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'), min: m[4] ? +m[4] * 60 + +m[5] : 720 };
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/); // day first (UK)
  if (m) return { k: m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0'), min: m[4] ? +m[4] * 60 + +m[5] : 720 };
  const d = new Date(s); if (isNaN(d)) return null;
  return { k: S.keyOf(d), min: d.getHours() * 60 + d.getMinutes() };
}

// Returns { rows: [{k, min, kg, fat, ...}], found: [metric keys], person, error }
export function parseScaleCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return { error: 'That file is empty.' };
  const head = splitCsv(lines[0]).map(h => h.toLowerCase());
  const map = {}, lbCols = new Set();
  head.forEach((h, i) => {
    if (/%/.test(h) && /bone|muscle mass %/.test(h)) return; // bone % and muscle % duplicate the kg values
    for (const [key, re] of COLS) if (re.test(h) && map[key] == null) { map[key] = i; if (/\blbs?\b|pounds/.test(h)) lbCols.add(key); break; }
  });
  const nameCol = head.findIndex(h => /member|user|name|profile/.test(h));
  if (map.time == null || map.weight == null) return { error: 'Couldn\'t find a date and a weight column in that file.' };
  const rows = [], people = new Set();
  lines.slice(1).forEach(l => {
    const c = splitCsv(l), when = parseWhen(c[map.time]); if (!when) return;
    const r = { k: when.k, min: when.min };
    Object.keys(map).forEach(key => {
      if (key === 'time') return;
      let v = parseFloat(String(c[map[key]] || '').replace(',', '.'));
      if (!isFinite(v) || v <= 0) return; // scales write 0 for "not measured"
      if (lbCols.has(key)) v = v / S.LB;
      r[key === 'weight' ? 'kg' : key] = v;
    });
    if (!r.kg || r.kg < 25 || r.kg > 350) return;
    if (r.fat != null && (r.fat < 2 || r.fat > 70)) delete r.fat;
    if (nameCol >= 0 && c[nameCol]) people.add(c[nameCol]);
    rows.push(r);
  });
  if (!rows.length) return { error: 'No readings with a weight were found in that file.' };
  const found = ORDER.filter(k => rows.some(r => r[k] != null));
  return { rows, found, people: [...people] };
}

// One reading per day: earliest (usually the morning weigh-in), latest, or the day's average.
export function perDay(rows, pick) {
  const by = {};
  rows.forEach(r => (by[r.k] || (by[r.k] = [])).push(r));
  const out = {};
  Object.keys(by).forEach(k => {
    const list = by[k].sort((a, b) => a.min - b.min);
    // Prefer complete readings (a scale sometimes logs a weight-only reading first).
    const full = list.filter(r => r.fat != null); const L = full.length ? full : list;
    if (pick === 'latest') out[k] = L[L.length - 1];
    else if (pick === 'avg') { const a = { k, min: L[0].min }; ['kg'].concat(ORDER).forEach(m => { const v = L.map(r => r[m]).filter(x => x != null); if (v.length) a[m] = v.reduce((x, y) => x + y, 0) / v.length; }); out[k] = a; }
    else out[k] = L[0];
  });
  return out;
}

export function hasBody() { return !!(S.state.body && Object.keys(S.state.body).length); }
export function series(metric) {
  const b = S.state.body || {};
  return Object.keys(b).sort().filter(k => b[k][metric] != null).map(k => [k, b[k][metric]]);
}
// Rolling average of the last few readings, so one odd reading doesn't swing the line.
export function smooth(pts, n = 5) {
  return pts.map((p, i) => { const w = pts.slice(Math.max(0, i - n + 1), i + 1); return [p[0], w.reduce((a, x) => a + x[1], 0) / w.length]; });
}
// Change across a window, comparing the average of the first and last few readings.
export function change(pts, n = 4) {
  if (pts.length < 4) return null;
  const m = Math.min(n, Math.floor(pts.length / 2)), avg = a => a.reduce((s, x) => s + x[1], 0) / a.length;
  return avg(pts.slice(-m)) - avg(pts.slice(0, m));
}

// Typical healthy ranges (general guides, not a diagnosis).
export function healthyBand(metric, sex, age) {
  const f = sex === 'f', a = age || 35;
  if (metric === 'fat') return f ? (a < 40 ? [21, 33] : a < 60 ? [23, 34] : [24, 36]) : (a < 40 ? [8, 20] : a < 60 ? [11, 22] : [13, 25]);
  if (metric === 'water') return f ? [45, 60] : [50, 65];
  if (metric === 'visceral') return [1, 9];
  if (metric === 'bmi') return [18.5, 25];
  return null;
}
export function bandNote(metric) {
  return { fat: 'Shaded: typical healthy range for your age and sex', water: 'Shaded: typical range for adults', visceral: 'Shaded: 1–9 is the healthy range on most scales', bmi: 'Shaded: 18.5–25' }[metric] || '';
}
