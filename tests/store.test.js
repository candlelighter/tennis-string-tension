import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserStore } from '../public/js/store.js';
import { parseDriveFolderId } from '../public/js/gdrive.js';
import { RACKET_CATALOG, STRING_CATALOG } from '../public/js/catalog.js';
import {
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
  setLanguage,
  getLanguageMeta,
  t,
  translateMaterial,
} from '../public/js/i18n.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('BrowserStore seeds defaults, supports full CRUD, std/SNR tracking, snapshot sync, and CSV export', () => {
  const storage = createMemoryStorage();
  const store = new BrowserStore(storage, { seed: true });

  const strings = store.listStrings();
  const rackets = store.listRackets();
  assert.ok(strings.some((s) => s.brand === 'Solinco' && s.model === 'Hyper-G 120'));
  assert.ok(strings.some((s) => s.brand === 'Solinco' && s.model === 'Mach-10 125'));
  assert.ok(strings.some((s) => s.brand === 'Tennis Warehouse' && s.model === 'M1 Multi 16'));
  assert.ok(rackets.some((r) => r.name === 'Head Speed MP (2026)'));
  assert.ok(rackets.some((r) => r.name === 'Head Radical Team 700 (2023)'));

  const targetRacket = rackets.find((r) => r.name === 'Head Speed MP (2026)');
  assert.equal(targetRacket.calibration_factor, 1.04);
  const m = store.createMeasurement({
    racket_id: targetRacket.id,
    main_string_id: targetRacket.current_main_string_id,
    cross_string_id: targetRacket.current_cross_string_id,
    frequency_hz: 595.0,
    tap_measurements: [
      { frequency_hz: 594.0, snr_db: 31.2, source: 'microphone' },
      { frequency_hz: 595.0, snr_db: 33.4, source: 'microphone' },
      { frequency_hz: 596.0, snr_db: 32.0, source: 'microphone' },
    ],
    hours_played: 12,
    notes: 'GitHub Pages BrowserStore test',
  });
  assert.equal(m.frequency_std_hz, 1);
  assert.equal(m.tap_measurements.length, 3);
  assert.equal(m.tap_measurements[1].snr_db, 33.4);

  const csv = store.exportMeasurementsCsv(targetRacket.id);
  assert.ok(csv.includes('frequency_std_hz'));
  assert.ok(csv.includes('595Hz (33.4dB)'));

  // Snapshot export & re-import into a fresh BrowserStore (simulating Google Drive restore on another device)
  const snapshot = store.exportSnapshot();
  const secondStore = new BrowserStore(createMemoryStorage(), { seed: false });
  secondStore.importSnapshot(snapshot);
  assert.equal(secondStore.listRackets().length, store.listRackets().length);
  assert.equal(secondStore.listStrings().length, store.listStrings().length);
  assert.equal(secondStore.listMeasurements().length, store.listMeasurements().length);
});

test('parseDriveFolderId extracts folder IDs from URLs and raw IDs', () => {
  assert.equal(
    parseDriveFolderId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz'
  );
  assert.equal(
    parseDriveFolderId('https://drive.google.com/drive/u/0/folders/1XyZ9876543210_abc-DEF'),
    '1XyZ9876543210_abc-DEF'
  );
  assert.equal(parseDriveFolderId('1AbCdEfGhIjKlMnOpQrStUvWxYz'), '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(parseDriveFolderId('not a folder'), null);
});

test('i18n supports all 10 requested languages with complete translation keys and RTL for Arabic', () => {
  const expectedCodes = ['en', 'zh-CN', 'ja', 'ko', 'fr', 'de', 'it', 'es', 'ar', 'hi'];
  assert.deepEqual(
    SUPPORTED_LANGUAGES.map((l) => l.code),
    expectedCodes
  );

  const enKeys = Object.keys(TRANSLATIONS.en);
  assert.ok(enKeys.length > 100);

  for (const code of expectedCodes) {
    const dict = TRANSLATIONS[code];
    assert.ok(dict, `Missing translation dictionary for ${code}`);
    for (const key of enKeys) {
      assert.equal(typeof dict[key], 'string', `Missing key "${key}" in language "${code}"`);
      assert.ok(dict[key].length > 0, `Empty key "${key}" in language "${code}"`);
    }
  }

  setLanguage('ar');
  assert.equal(getLanguageMeta().dir, 'rtl');
  assert.equal(t('navMeasure'), 'القياس');

  setLanguage('zh-CN');
  assert.equal(getLanguageMeta().dir, 'ltr');
  assert.equal(t('allRacketsOption', { count: 5 }), '全部球拍（5 条记录）');
  assert.equal(translateMaterial('Natural Gut'), '天然羊肠线');

  setLanguage('hi');
  assert.equal(t('navMeasure'), 'मापें');

  setLanguage('en');
});

test('Tennis Warehouse catalog has 60+ rackets with model years and 50+ strings', () => {
  assert.ok(RACKET_CATALOG.length >= 60, `Expected >= 60 rackets, got ${RACKET_CATALOG.length}`);
  assert.ok(STRING_CATALOG.length >= 50, `Expected >= 50 strings, got ${STRING_CATALOG.length}`);
  for (const r of RACKET_CATALOG) {
    assert.ok(r.year >= 1995 && r.year <= 2026, `Invalid year for ${r.brand} ${r.model}`);
    assert.ok(r.notes.includes(String(r.year)), `Expected year ${r.year} in notes for ${r.brand} ${r.model}`);
    assert.ok(r.head_size_sqin >= 90 && r.head_size_sqin <= 115);
  }
  const pk5g = RACKET_CATALOG.find((r) => r.brand === 'ProKennex' && r.model.includes('5G'));
  assert.ok(pk5g, 'Expected ProKennex Kinetic Pro 5G Classic in catalog');
  assert.equal(pk5g.head_size_sqin, 100);
  assert.equal(pk5g.mains_count, 16);
  assert.equal(pk5g.crosses_count, 20);
});
