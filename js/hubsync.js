// Privat-Hub: kleine Zusammenfassung (Gewichtstrend, Trainings, Kalorien heute) an die Brücke im eigenen
// Google-Konto schicken. Nur diese Zahlen verlassen das Gerät – keine Einträge, keine Notizen, kein Backup.
// Adresse + Gym-Schlüssel liegen nur in diesem Browser (nicht im Backup). Der Schlüssel darf nichts außer senden.
import { state, totalsFor, currentWeightKg } from './store.js';
import { computeTargets, movingAverage, weightTrend, e1rm, sessionVolume } from './calc.js';
import { today, addDays, isoWeekday, round } from './util.js';

const KEY = 'gymtracker.hub';
const LAST = 'gymtracker.hub.last';

export function getHub() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

/** „https://script.google.com/macros/s/…/exec#schluessel“ aus dem Privat-Hub (Einstellungen → Brücke). */
export function setHub(text) {
  const t = String(text || '').trim();
  if (!t) {
    localStorage.removeItem(KEY);
    localStorage.removeItem(LAST);
    return true;
  }
  const m = t.match(/^(https:\/\/script\.google\.com\/(?:a\/macros\/[^/]+\/|macros\/)s\/[A-Za-z0-9_-]{20,}\/exec)#([A-Za-z0-9_-]{16,})$/);
  if (!m) return false;
  localStorage.setItem(KEY, JSON.stringify({ url: m[1], key: m[2] }));
  localStorage.removeItem(LAST);
  return true;
}

export function lastSent() {
  try {
    return JSON.parse(localStorage.getItem(LAST) || 'null');
  } catch {
    return null;
  }
}

const daysOn = (date) => state.plan.days.filter((d) => d.weekdays.includes(isoWeekday(date)) && d.exercises.length);

export function summary() {
  const d = today();
  const avg = movingAverage(state.weights, 7);
  const lastAvg = avg.length ? avg[avg.length - 1] : null;
  const trend = weightTrend(state.weights, d, 21);
  const lastW = [...state.weights].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;

  const sessions = [...state.sessions].sort((a, b) => (a.date + (a.startedAt || '')).localeCompare(b.date + (b.startedAt || '')));
  const last = sessions[sessions.length - 1] ?? null;
  let prs = 0;
  if (last) {
    // PR = bestes geschätztes 1RM einer Übung höher als in allen Trainings davor
    const best = (s, name) => Math.max(0, ...(s.exercises.find((e) => e.name === name)?.sets ?? []).map((x) => e1rm(x.weight, x.reps)));
    for (const ex of last.exercises) {
      const now = best(last, ex.name);
      const before = Math.max(0, ...sessions.slice(0, -1).map((s) => best(s, ex.name)));
      if (now > 0 && before > 0 && now > before) prs++;
    }
  }
  const monday = addDays(d, -(isoWeekday(d) - 1));
  const doneToday = state.sessions.some((s) => s.date === d);
  let next = null;
  for (let i = doneToday ? 1 : 0; i <= 7 && !next; i++) {
    const date = addDays(d, i);
    const day = daysOn(date)[0];
    if (day) next = { datum: date, name: day.name };
  }
  const planned = state.plan.days.reduce((n, x) => n + (x.exercises.length ? x.weekdays.length : 0), 0);

  const w = currentWeightKg();
  const targets = w ? computeTargets(state.profile, state.goal, w) : null;
  const t = totalsFor(d);

  return {
    stand: new Date().toISOString(),
    gewicht: lastW ? {
      schnitt7: lastAvg ? round(lastAvg.kg, 1) : null,
      trendProWoche: trend ? round(trend.kgPerWeek, 2) : null,
      letzteMessung: lastW.date,
      letzterWert: lastW.kg,
    } : null,
    training: {
      letztes: last ? {
        datum: last.date,
        name: last.dayName,
        saetze: last.exercises.reduce((n, e) => n + e.sets.length, 0),
        volumenKg: round(sessionVolume({ exercises: last.exercises.map((e) => ({ sets: e.sets.map((x) => ({ ...x, done: true })) })) })),
        prs,
      } : null,
      naechstes: next,
      dieseWoche: state.sessions.filter((s) => s.date >= monday && s.date <= d).length,
      geplantProWoche: planned || null,
    },
    ernaehrung: { datum: d, kcal: round(t.kcal), protein: round(t.protein), zielKcal: targets?.kcal ?? null, zielProtein: targets?.protein ?? null },
    ziel: state.goal?.type ?? null,
  };
}

let timer = null;
/** Nach Änderungen gesammelt senden (10 s Ruhe), nur wenn sich etwas geändert hat. */
export function scheduleSync() {
  if (!getHub()) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 10_000);
}

/** Sofort senden. force = auch ohne Änderung (Knopf in den Einstellungen). */
export async function syncNow(force = false, keepalive = false) {
  clearTimeout(timer);
  const hub = getHub();
  if (!hub || !navigator.onLine) return { ok: false, error: 'offline' };
  const daten = summary();
  const vergleich = JSON.stringify({ ...daten, stand: null });
  const prev = lastSent();
  if (!force && prev?.hash === vergleich && prev.date === today()) return { ok: true, unchanged: true };
  try {
    // text/plain ohne eigene Header → kein CORS-Preflight; Apps Script liest den Text als JSON
    const res = await fetch(hub.url, { method: 'POST', body: JSON.stringify({ action: 'gym_senden', secret: hub.key, daten }), keepalive, redirect: 'follow' });
    const json = await res.json().catch(() => null);
    if (!json?.ok) return { ok: false, error: json?.error || `HTTP ${res.status}` };
    localStorage.setItem(LAST, JSON.stringify({ at: new Date().toISOString(), hash: vergleich, date: today() }));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
