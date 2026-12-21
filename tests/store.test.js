import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserStore } from '../public/js/store.js';
import { parseDriveFolderId } from '../public/js/gdrive.js';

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
  assert.ok(strings.some((s) => s.brand === 'Tennis Warehouse' && s.model === 'M1 Multi 16'));
  assert.ok(rackets.some((r) => r.name === 'Head Speed MP 2026'));
  assert.ok(rackets.some((r) => r.name === 'Head Radical Team 700 2023'));

  const targetRacket = rackets.find((r) => r.name === 'Head Speed MP 2026');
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
