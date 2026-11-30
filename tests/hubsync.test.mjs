import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimaler localStorage für Node (store.js lädt beim Import)
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { state } = await import('../js/store.js');
const { setHub, getHub, summary } = await import('../js/hubsync.js');
const { today, addDays } = await import('../js/util.js');

// Erfundener Platzhalter, kein echter Schlüssel
const FAKE = 'test'.repeat(5);
const URL_ = 'https://script.google.com/macros/s/' + 'A'.repeat(24) + '/exec';

test('Verbindung: nur Apps-Script-Adresse mit Schlüssel wird angenommen', () => {
  assert.equal(setHub(URL_.replace('script.google.com', 'example.com') + '#' + FAKE), false);
  assert.equal(setHub(URL_), false);
  assert.equal(setHub(URL_ + '#' + FAKE), true);
  assert.deepEqual(getHub(), { url: URL_, key: FAKE });
  assert.equal(setHub(''), true);
  assert.equal(getHub(), null);
});

test('Zusammenfassung: Gewicht, Trainings der Woche, PR, Kalorien – ohne Einzeleinträge', () => {
  const d = today();
  state.weights = [0, 2, 4, 6, 8, 10, 12, 14].map((i) => ({ date: addDays(d, -14 + i), kg: 90 - i * 0.1 }));
  state.sessions = [
    { id: 'a', date: addDays(d, -10), startedAt: 'x', dayName: 'Leg Day', exercises: [{ name: 'Kniebeugen', sets: [{ weight: 70, reps: 8, done: true }] }] },
    { id: 'b', date: d, startedAt: 'y', dayName: 'Leg Day', exercises: [{ name: 'Kniebeugen', sets: [{ weight: 75, reps: 8, done: true }, { weight: 75, reps: 7, done: true }] }] },
  ];
  state.foods = [{ id: 'f', date: d, meal: 'x', name: 'Geheimes Essen', kcal: 600, protein: 40 }];
  state.profile = { ...state.profile, sex: 'm', age: 30, heightCm: 180, weightKg: 89, activity: 1.55 };

  const s = summary();
  assert.equal(s.gewicht.letzterWert, 88.6);
  assert.ok(s.gewicht.trendProWoche < 0, 'Gewicht sinkt');
  assert.equal(s.training.letztes.name, 'Leg Day');
  assert.equal(s.training.letztes.saetze, 2);
  assert.equal(s.training.letztes.prs, 1);
  assert.equal(s.training.dieseWoche, 1);
  assert.equal(s.ernaehrung.kcal, 600);
  assert.ok(s.ernaehrung.zielKcal > 1000);
  // keine Namen einzelner Lebensmittel oder Notizen
  assert.ok(!JSON.stringify(s).includes('Geheimes Essen'));
});
