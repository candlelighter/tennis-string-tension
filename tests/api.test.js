import test from 'node:test';
import assert from 'node:assert/strict';
import { TensionDatabase } from '../src/db.js';
import { createAppServer } from '../src/server.js';

async function startTestServer(seed = true) {
  const db = new TensionDatabase(':memory:', { seed });
  const server = createAppServer(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    db,
    server,
    baseUrl,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

test('seeded database initializes strings, rackets, and measurement history', async () => {
  const env = await startTestServer(true);
  try {
    const summaryRes = await fetch(`${env.baseUrl}/api/summary`);
    assert.equal(summaryRes.status, 200);
    const summary = await summaryRes.json();
    assert.ok(summary.strings_count >= 10);
    assert.ok(summary.rackets_count >= 3);
    assert.ok(summary.measurements_count >= 8);

    const racketsRes = await fetch(`${env.baseUrl}/api/rackets`);
    const { rackets } = await racketsRes.json();
    assert.equal(rackets.length, summary.rackets_count);
    assert.ok(rackets[0].latest_measurement !== null);
    assert.ok(typeof rackets[0].retention_percent === 'number');
  } finally {
    await env.close();
  }
});

test('full CRUD lifecycle for strings, rackets, calibration, measurements, and CSV export', async () => {
  const env = await startTestServer(false);
  try {
    // 1. Create String
    const createStrRes = await fetch(`${env.baseUrl}/api/strings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brand: 'Solinco',
        model: 'Tour Bite 125',
        material: 'Polyester',
        gauge_mm: 1.25,
        gauge_label: '16L',
        density_g_cm3: 1.38,
      }),
    });
    assert.equal(createStrRes.status, 201);
    const { string: str } = await createStrRes.json();
    assert.equal(str.brand, 'Solinco');
    assert.ok(str.linear_density_g_m > 1.68 && str.linear_density_g_m < 1.71);

    // 2. Create Racket
    const createRacketRes = await fetch(`${env.baseUrl}/api/rackets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Pro Staff',
        brand: 'Wilson',
        model: 'Pro Staff 97',
        head_size_sqin: 97,
        mains_count: 16,
        crosses_count: 19,
        current_main_string_id: str.id,
        current_cross_string_id: str.id,
        target_tension_lbs: 52,
        strung_at: '2026-12-19',
      }),
    });
    assert.equal(createRacketRes.status, 201);
    const { racket } = await createRacketRes.json();
    assert.equal(racket.name, 'Test Pro Staff');

    // 3. Create 2 Measurements and check retention, std, and per-tap SNR persistence
    const m1Res = await fetch(`${env.baseUrl}/api/measurements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        racket_id: racket.id,
        main_string_id: str.id,
        cross_string_id: str.id,
        frequency_hz: 600,
        tap_measurements: [
          { frequency_hz: 599.0, snr_db: 21.5, source: 'microphone' },
          { frequency_hz: 600.0, snr_db: 24.0, source: 'microphone' },
          { frequency_hz: 601.0, snr_db: 23.5, source: 'microphone' },
        ],
        hours_played: 0,
        source: 'microphone',
        notes: 'Fresh',
        measured_at: '2026-12-19T10:00:00.000Z',
      }),
    });
    assert.equal(m1Res.status, 201);
    const { measurement: m1 } = await m1Res.json();
    assert.equal(m1.retention_percent, 100);
    assert.equal(m1.frequency_std_hz, 1);
    assert.equal(m1.tap_measurements.length, 3);
    assert.equal(m1.tap_measurements[0].snr_db, 21.5);
    assert.equal(m1.confidence_db, 23);
    assert.ok(m1.tension_lbs > 30 && m1.tension_lbs < 50);

    const m2Res = await fetch(`${env.baseUrl}/api/measurements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        racket_id: racket.id,
        main_string_id: str.id,
        cross_string_id: str.id,
        frequency_hz: 570,
        tap_measurements: [{ frequency_hz: 570, snr_db: 19.2, source: 'microphone' }],
        hours_played: 4,
        source: 'microphone',
        notes: 'After 4 hours',
        measured_at: '2026-12-20T10:00:00.000Z',
      }),
    });
    assert.equal(m2Res.status, 201);
    const { measurement: m2 } = await m2Res.json();
    assert.equal(m2.retention_percent, 90.3); // (570/600)^2 = 90.25% -> 90.3
    assert.equal(m2.frequency_std_hz, null); // Single tap => null std
    assert.equal(m2.tap_measurements.length, 1);
    assert.equal(m2.tap_measurements[0].snr_db, 19.2);

    // 4. Calibrate Racket
    const calRes = await fetch(`${env.baseUrl}/api/rackets/${racket.id}/calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        frequency_hz: 600,
        known_tension_lbs: 52,
      }),
    });
    assert.equal(calRes.status, 200);
    const calData = await calRes.json();
    assert.ok(calData.calibration_factor > 1.0);

    // 5. String referenced by measurements cannot be deleted (409 Conflict)
    const delStrConflict = await fetch(`${env.baseUrl}/api/strings/${str.id}`, { method: 'DELETE' });
    assert.equal(delStrConflict.status, 409);

    // 6. Export CSV
    const csvRes = await fetch(`${env.baseUrl}/api/measurements/export.csv?racket_id=${racket.id}`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('frequency_std_hz'));
    assert.ok(csvText.includes('599Hz (21.5dB)'));
    assert.ok(csvText.includes('Test Pro Staff'));
    assert.ok(csvText.includes('Solinco Tour Bite 125'));

    // 7. Delete Racket cascades measurements, then string can be deleted
    const delRacket = await fetch(`${env.baseUrl}/api/rackets/${racket.id}`, { method: 'DELETE' });
    assert.equal(delRacket.status, 200);

    const delStrOk = await fetch(`${env.baseUrl}/api/strings/${str.id}`, { method: 'DELETE' });
    assert.equal(delStrOk.status, 200);
  } finally {
    await env.close();
  }
});

test('serves HTML, CSS, and all ES module frontend assets including shared physics.js', async () => {
  const env = await startTestServer(true);
  try {
    const paths = [
      ['/', 'text/html'],
      ['/styles.css', 'text/css'],
      ['/js/app.js', 'application/javascript'],
      ['/js/api.js', 'application/javascript'],
      ['/js/audio.js', 'application/javascript'],
      ['/js/chart.js', 'application/javascript'],
      ['/js/physics.js', 'application/javascript'],
      ['/js/config.js', 'application/javascript'],
      ['/js/store.js', 'application/javascript'],
      ['/js/catalog.js', 'application/javascript'],
      ['/js/gdrive.js', 'application/javascript'],
      ['/js/i18n.js', 'application/javascript'],
    ];
    for (const [assetPath, expectedType] of paths) {
      const res = await fetch(`${env.baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.ok(
        (res.headers.get('content-type') || '').includes(expectedType),
        `Expected ${expectedType} for ${assetPath}, got ${res.headers.get('content-type')}`
      );
      const text = await res.text();
      assert.ok(text.length > 100, `Expected non-empty body for ${assetPath}`);
    }
  } finally {
    await env.close();
  }
});

