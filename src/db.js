import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import {
  MATERIAL_DENSITIES,
  DEFAULT_CALIBRATION_FACTOR,
  calculateLinearDensity,
  calculateTensionFromFrequency,
  calculateRetentionPercent,
  calculateExpectedFrequency,
  calculateFrequencyStats,
} from './physics.js';

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'tension.db');

export class TensionDatabase {
  constructor(dbPath = DEFAULT_DB_PATH, options = {}) {
    const { seed = true } = options;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.initSchema();
    if (seed) {
      this.seedIfEmpty();
    }
  }

  close() {
    this.db.close();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS strings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        material TEXT NOT NULL,
        gauge_mm REAL NOT NULL,
        gauge_label TEXT NOT NULL DEFAULT '',
        density_g_cm3 REAL NOT NULL,
        linear_density_g_m REAL NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS rackets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        head_size_sqin REAL NOT NULL,
        mains_count INTEGER NOT NULL,
        crosses_count INTEGER NOT NULL,
        aspect_ratio REAL NOT NULL DEFAULT 1.33,
        calibration_factor REAL NOT NULL DEFAULT 1.04,
        current_main_string_id INTEGER REFERENCES strings(id) ON DELETE SET NULL,
        current_cross_string_id INTEGER REFERENCES strings(id) ON DELETE SET NULL,
        target_tension_lbs REAL,
        strung_at TEXT,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS measurements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        racket_id INTEGER NOT NULL REFERENCES rackets(id) ON DELETE CASCADE,
        main_string_id INTEGER NOT NULL REFERENCES strings(id) ON DELETE RESTRICT,
        cross_string_id INTEGER REFERENCES strings(id) ON DELETE RESTRICT,
        frequency_hz REAL NOT NULL,
        frequency_std_hz REAL,
        tap_frequencies_json TEXT NOT NULL DEFAULT '[]',
        tap_measurements_json TEXT NOT NULL DEFAULT '[]',
        tension_lbs REAL NOT NULL,
        tension_kg REAL NOT NULL,
        target_tension_lbs REAL,
        strung_at TEXT,
        hours_played REAL NOT NULL DEFAULT 0,
        confidence_db REAL NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'microphone',
        notes TEXT NOT NULL DEFAULT '',
        measured_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_measurements_racket_time
        ON measurements(racket_id, measured_at DESC);
      CREATE INDEX IF NOT EXISTS idx_measurements_strings
        ON measurements(main_string_id, cross_string_id);
    `);

    // Non-destructive schema migration for existing SQLite databases
    const cols = new Set(
      this.db.prepare('PRAGMA table_info(measurements)').all().map((c) => c.name)
    );
    if (!cols.has('frequency_std_hz')) {
      this.db.exec('ALTER TABLE measurements ADD COLUMN frequency_std_hz REAL;');
    }
    if (!cols.has('tap_measurements_json')) {
      this.db.exec("ALTER TABLE measurements ADD COLUMN tap_measurements_json TEXT NOT NULL DEFAULT '[]';");
    }

    // Backfill legacy rows missing tap_measurements_json or frequency_std_hz
    const legacyRows = this.db.prepare(`
      SELECT id, frequency_hz, frequency_std_hz, tap_frequencies_json, tap_measurements_json, confidence_db, source
      FROM measurements
      WHERE tap_measurements_json = '[]' OR tap_measurements_json IS NULL
    `).all();
    const backfillStmt = this.db.prepare(`
      UPDATE measurements
      SET frequency_std_hz = ?, tap_measurements_json = ?
      WHERE id = ?
    `);
    for (const row of legacyRows) {
      let freqs = [];
      try {
        freqs = JSON.parse(row.tap_frequencies_json || '[]');
      } catch {
        freqs = [];
      }
      if (!Array.isArray(freqs) || freqs.length === 0) {
        freqs = [row.frequency_hz];
      }
      const taps = freqs.map((f) => ({
        frequency_hz: Number(Number(f).toFixed(2)),
        snr_db: Number(row.confidence_db || 0),
        source: row.source || 'microphone',
      }));
      const stats = calculateFrequencyStats(taps);
      const stdHz = row.frequency_std_hz !== null && row.frequency_std_hz !== undefined
        ? row.frequency_std_hz
        : (stats?.stdHz ?? null);
      backfillStmt.run(stdHz, JSON.stringify(taps), row.id);
    }
  }

  seedIfEmpty() {
    const stringCount = this.db.prepare('SELECT COUNT(*) AS count FROM strings').get().count;
    const racketCount = this.db.prepare('SELECT COUNT(*) AS count FROM rackets').get().count;
    if (stringCount > 0 || racketCount > 0) return;

    const initialStrings = [
      { brand: 'Luxilon', model: 'ALU Power 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Crisp co-poly tour benchmark' },
      { brand: 'Babolat', model: 'RPM Blast 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.38, notes: 'Octagonal spin-oriented co-poly' },
      { brand: 'Solinco', model: 'Hyper-G 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.37, notes: 'Square-shaped medium-firm co-poly' },
      { brand: 'Solinco', model: 'Hyper-G 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.37, notes: 'Square-shaped spin co-poly, 17 gauge (1.20mm)' },
      { brand: 'Tennis Warehouse', model: 'M1 Multi 16', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: '1,000+ microfiber plush arm-friendly multifilament (16g)' },
      { brand: 'Tennis Warehouse', model: 'M1 Multi 17', material: 'Multifilament', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.14, notes: '1,000+ microfiber plush arm-friendly multifilament (17g)' },
      { brand: 'Yonex', model: 'Poly Tour Pro 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.38, notes: 'Soft round co-poly with good tension stability' },
      { brand: 'Head', model: 'Lynx Tour 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.38, notes: '6-edge co-poly for control and spin' },
      { brand: 'Tecnifibre', model: 'Razor Soft 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '17', density_g_cm3: 1.36, notes: 'Polyurethane-infused comfort poly' },
      { brand: 'Solinco', model: 'Confidential 120', material: 'Polyester', gauge_mm: 1.20, gauge_label: '17', density_g_cm3: 1.38, notes: 'Thinner gauge crisp control poly' },
      { brand: 'Luxilon', model: '4G 125', material: 'Polyester', gauge_mm: 1.25, gauge_label: '16L', density_g_cm3: 1.39, notes: 'High tension maintenance tour poly' },
      { brand: 'Babolat', model: 'VS Touch 130', material: 'Natural Gut', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.30, notes: 'Premium natural gut for power, feel, and tension retention' },
      { brand: 'Tecnifibre', model: 'NRG2 132', material: 'Multifilament', gauge_mm: 1.32, gauge_label: '16', density_g_cm3: 1.14, notes: 'Plush power multifilament' },
      { brand: 'Wilson', model: 'NXT 130', material: 'Multifilament', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'Arm-friendly comfort multifilament' },
      { brand: 'Prince', model: 'Synthetic Gut w/ Duraflex 130', material: 'Synthetic Gut', gauge_mm: 1.30, gauge_label: '16', density_g_cm3: 1.14, notes: 'All-around nylon solid core synthetic gut' },
    ];

    const stringIds = {};
    for (const s of initialStrings) {
      const created = this.createString(s);
      stringIds[`${s.brand} ${s.model}`] = created.id;
    }

    const r1 = this.createRacket({
      name: 'Pure Aero 98 #1',
      brand: 'Babolat',
      model: 'Pure Aero 98',
      head_size_sqin: 98,
      mains_count: 16,
      crosses_count: 20,
      aspect_ratio: 1.33,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Babolat RPM Blast 125'],
      current_cross_string_id: stringIds['Babolat RPM Blast 125'],
      target_tension_lbs: 52,
      strung_at: '2026-12-06',
      notes: 'Primary match frame, 3g lead at 12 o\'clock',
    });

    const r2 = this.createRacket({
      name: 'Blade 98 v9 (Hybrid)',
      brand: 'Wilson',
      model: 'Blade 98 16x19 v9',
      head_size_sqin: 98,
      mains_count: 16,
      crosses_count: 19,
      aspect_ratio: 1.33,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Babolat VS Touch 130'],
      current_cross_string_id: stringIds['Luxilon ALU Power 125'],
      target_tension_lbs: 54,
      strung_at: '2026-12-09',
      notes: 'Gut mains / ALU Power crosses hybrid setup',
    });

    const r3 = this.createRacket({
      name: 'EZONE 100 Practice',
      brand: 'Yonex',
      model: 'EZONE 100 (2025)',
      head_size_sqin: 100,
      mains_count: 16,
      crosses_count: 19,
      aspect_ratio: 1.32,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Yonex Poly Tour Pro 125'],
      current_cross_string_id: stringIds['Yonex Poly Tour Pro 125'],
      target_tension_lbs: 50,
      strung_at: '2026-12-14',
      notes: 'Practice and doubles frame',
    });

    this.createRacket({
      name: 'Head Speed MP 2026',
      brand: 'Head',
      model: 'Speed MP 2026',
      head_size_sqin: 100,
      mains_count: 16,
      crosses_count: 19,
      aspect_ratio: 1.33,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Head Lynx Tour 125'],
      current_cross_string_id: stringIds['Head Lynx Tour 125'],
      target_tension_lbs: 52,
      strung_at: '2026-12-18',
      notes: '300g unstrung, 23mm beam, Hy-Bor / Auxetic 2.0',
    });

    this.createRacket({
      name: 'Head Radical Team 700 2023',
      brand: 'Head',
      model: 'Radical Team 700 2023',
      head_size_sqin: 102,
      mains_count: 16,
      crosses_count: 19,
      aspect_ratio: 1.32,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Head Lynx Tour 125'],
      current_cross_string_id: stringIds['Head Lynx Tour 125'],
      target_tension_lbs: 50,
      strung_at: '2026-12-18',
      notes: 'CPI 700, 280g unstrung, 22/25/23mm beam, Auxetic',
    });

    // Seed realistic tension decay curves using the physics model
    const r1Main = this.getStringById(r1.current_main_string_id);
    const r1Series = [
      { daysAgo: 14, hours: 0, dynamicLbs: 40.4, notes: 'Fresh off stringer (52 lbs pull)' },
      { daysAgo: 12, hours: 2.0, dynamicLbs: 37.9, notes: 'After 2h singles hit' },
      { daysAgo: 9, hours: 5.5, dynamicLbs: 35.8, notes: 'League match + practice' },
      { daysAgo: 5, hours: 9.0, dynamicLbs: 34.1, notes: 'Noticeably livelier launch angle' },
      { daysAgo: 1, hours: 13.5, dynamicLbs: 32.3, notes: 'Approaching restring threshold' },
    ];
    for (const pt of r1Series) {
      const freq = calculateExpectedFrequency({
        tensionLbs: pt.dynamicLbs,
        headSizeSqIn: r1.head_size_sqin,
        mainsCount: r1.mains_count,
        crossesCount: r1.crosses_count,
        mainLinearDensityGM: r1Main.linear_density_g_m,
        crossLinearDensityGM: r1Main.linear_density_g_m,
        aspectRatio: r1.aspect_ratio,
        calibrationFactor: r1.calibration_factor,
      });
      const measuredAt = new Date(Date.now() - pt.daysAgo * 86400_000).toISOString();
      this.createMeasurement({
        racket_id: r1.id,
        main_string_id: r1.current_main_string_id,
        cross_string_id: r1.current_cross_string_id,
        frequency_hz: freq,
        tap_frequencies: [Number((freq - 0.8).toFixed(1)), freq, Number((freq + 0.7).toFixed(1))],
        hours_played: pt.hours,
        confidence_db: 24.5,
        source: 'microphone',
        notes: pt.notes,
        measured_at: measuredAt,
      });
    }

    const r2Main = this.getStringById(r2.current_main_string_id);
    const r2Cross = this.getStringById(r2.current_cross_string_id);
    const r2Series = [
      { daysAgo: 11, hours: 0, dynamicLbs: 43.2, notes: 'Fresh gut/poly hybrid off machine' },
      { daysAgo: 8, hours: 3.0, dynamicLbs: 41.8, notes: 'Great tension stability from VS Touch' },
      { daysAgo: 4, hours: 6.5, dynamicLbs: 40.9, notes: 'Consistent pocketing' },
      { daysAgo: 1, hours: 10.0, dynamicLbs: 40.1, notes: 'Holding tension very well' },
    ];
    for (const pt of r2Series) {
      const freq = calculateExpectedFrequency({
        tensionLbs: pt.dynamicLbs,
        headSizeSqIn: r2.head_size_sqin,
        mainsCount: r2.mains_count,
        crossesCount: r2.crosses_count,
        mainLinearDensityGM: r2Main.linear_density_g_m,
        crossLinearDensityGM: r2Cross.linear_density_g_m,
        aspectRatio: r2.aspect_ratio,
        calibrationFactor: r2.calibration_factor,
      });
      const measuredAt = new Date(Date.now() - pt.daysAgo * 86400_000).toISOString();
      this.createMeasurement({
        racket_id: r2.id,
        main_string_id: r2.current_main_string_id,
        cross_string_id: r2.current_cross_string_id,
        frequency_hz: freq,
        tap_frequencies: [Number((freq - 0.5).toFixed(1)), freq, Number((freq + 0.6).toFixed(1))],
        hours_played: pt.hours,
        confidence_db: 27.1,
        source: 'microphone',
        notes: pt.notes,
        measured_at: measuredAt,
      });
    }

    const r3Main = this.getStringById(r3.current_main_string_id);
    const r3Series = [
      { daysAgo: 6, hours: 0, dynamicLbs: 38.8, notes: 'Freshly strung at 50 lbs' },
      { daysAgo: 2, hours: 3.5, dynamicLbs: 36.9, notes: 'Doubles session' },
    ];
    for (const pt of r3Series) {
      const freq = calculateExpectedFrequency({
        tensionLbs: pt.dynamicLbs,
        headSizeSqIn: r3.head_size_sqin,
        mainsCount: r3.mains_count,
        crossesCount: r3.crosses_count,
        mainLinearDensityGM: r3Main.linear_density_g_m,
        crossLinearDensityGM: r3Main.linear_density_g_m,
        aspectRatio: r3.aspect_ratio,
        calibrationFactor: r3.calibration_factor,
      });
      const measuredAt = new Date(Date.now() - pt.daysAgo * 86400_000).toISOString();
      this.createMeasurement({
        racket_id: r3.id,
        main_string_id: r3.current_main_string_id,
        cross_string_id: r3.current_cross_string_id,
        frequency_hz: freq,
        tap_frequencies: [freq, Number((freq + 0.4).toFixed(1)), Number((freq - 0.4).toFixed(1))],
        hours_played: pt.hours,
        confidence_db: 25.8,
        source: 'microphone',
        notes: pt.notes,
        measured_at: measuredAt,
      });
    }
  }

  // ==================== STRINGS ====================

  listStrings() {
    const rows = this.db.prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM rackets r WHERE r.current_main_string_id = s.id OR r.current_cross_string_id = s.id) AS active_rackets_count,
        (SELECT COUNT(*) FROM measurements m WHERE m.main_string_id = s.id OR m.cross_string_id = s.id) AS measurements_count
      FROM strings s
      ORDER BY s.brand COLLATE NOCASE ASC, s.model COLLATE NOCASE ASC
    `).all();
    return rows;
  }

  getStringById(id) {
    return this.db.prepare('SELECT * FROM strings WHERE id = ?').get(Number(id)) || null;
  }

  createString(input) {
    const brand = String(input.brand || '').trim();
    const model = String(input.model || '').trim();
    const material = String(input.material || 'Polyester').trim();
    const gaugeMm = Number(input.gauge_mm);
    const gaugeLabel = String(input.gauge_label || '').trim();
    const density = input.density_g_cm3 !== undefined && input.density_g_cm3 !== '' && input.density_g_cm3 !== null
      ? Number(input.density_g_cm3)
      : (MATERIAL_DENSITIES[material] ?? MATERIAL_DENSITIES.Other);
    const linearDensity = input.linear_density_g_m !== undefined && input.linear_density_g_m !== '' && input.linear_density_g_m !== null
      ? Number(input.linear_density_g_m)
      : calculateLinearDensity(gaugeMm, density);
    const notes = String(input.notes || '').trim();

    if (!brand || !model) {
      throw new ValidationError('String brand and model are required.');
    }
    if (!Number.isFinite(gaugeMm) || gaugeMm < 0.8 || gaugeMm > 2.0) {
      throw new ValidationError('String gauge must be between 0.80 mm and 2.00 mm.');
    }
    if (!Number.isFinite(density) || density < 0.5 || density > 3.0) {
      throw new ValidationError('Material density must be between 0.5 and 3.0 g/cm³.');
    }
    if (!Number.isFinite(linearDensity) || linearDensity < 0.4 || linearDensity > 6.0) {
      throw new ValidationError('Linear mass density must be between 0.4 and 6.0 g/m.');
    }

    const res = this.db.prepare(`
      INSERT INTO strings (brand, model, material, gauge_mm, gauge_label, density_g_cm3, linear_density_g_m, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(brand, model, material, gaugeMm, gaugeLabel, density, linearDensity, notes);

    return this.getStringById(res.lastInsertRowid);
  }

  updateString(id, input) {
    const existing = this.getStringById(id);
    if (!existing) return null;

    const brand = input.brand !== undefined ? String(input.brand).trim() : existing.brand;
    const model = input.model !== undefined ? String(input.model).trim() : existing.model;
    const material = input.material !== undefined ? String(input.material).trim() : existing.material;
    const gaugeMm = input.gauge_mm !== undefined ? Number(input.gauge_mm) : existing.gauge_mm;
    const gaugeLabel = input.gauge_label !== undefined ? String(input.gauge_label).trim() : existing.gauge_label;
    const density = input.density_g_cm3 !== undefined ? Number(input.density_g_cm3) : existing.density_g_cm3;
    const linearDensity = input.linear_density_g_m !== undefined
      ? Number(input.linear_density_g_m)
      : calculateLinearDensity(gaugeMm, density);
    const notes = input.notes !== undefined ? String(input.notes).trim() : existing.notes;

    if (!brand || !model) {
      throw new ValidationError('String brand and model are required.');
    }
    if (!Number.isFinite(gaugeMm) || gaugeMm < 0.8 || gaugeMm > 2.0) {
      throw new ValidationError('String gauge must be between 0.80 mm and 2.00 mm.');
    }
    if (!Number.isFinite(density) || density < 0.5 || density > 3.0) {
      throw new ValidationError('Material density must be between 0.5 and 3.0 g/cm³.');
    }
    if (!Number.isFinite(linearDensity) || linearDensity < 0.4 || linearDensity > 6.0) {
      throw new ValidationError('Linear mass density must be between 0.4 and 6.0 g/m.');
    }

    this.db.prepare(`
      UPDATE strings
      SET brand = ?, model = ?, material = ?, gauge_mm = ?, gauge_label = ?,
          density_g_cm3 = ?, linear_density_g_m = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(brand, model, material, gaugeMm, gaugeLabel, density, linearDensity, notes, Number(id));

    return this.getStringById(id);
  }

  deleteString(id) {
    const existing = this.getStringById(id);
    if (!existing) return { deleted: false, reason: 'not_found' };

    const usedInMeasurements = this.db.prepare(
      'SELECT COUNT(*) AS count FROM measurements WHERE main_string_id = ? OR cross_string_id = ?'
    ).get(Number(id), Number(id)).count;

    if (usedInMeasurements > 0) {
      throw new ConflictError(
        `Cannot delete "${existing.brand} ${existing.model}" because it is referenced by ${usedInMeasurements} saved measurement(s).`
      );
    }

    this.db.prepare('DELETE FROM strings WHERE id = ?').run(Number(id));
    return { deleted: true };
  }

  // ==================== RACKETS ====================

  listRackets() {
    const rackets = this.db.prepare(`
      SELECT r.*,
        ms.brand AS main_string_brand,
        ms.model AS main_string_model,
        ms.material AS main_string_material,
        ms.gauge_mm AS main_string_gauge_mm,
        ms.linear_density_g_m AS main_string_linear_density,
        cs.brand AS cross_string_brand,
        cs.model AS cross_string_model,
        cs.material AS cross_string_material,
        cs.gauge_mm AS cross_string_gauge_mm,
        cs.linear_density_g_m AS cross_string_linear_density
      FROM rackets r
      LEFT JOIN strings ms ON ms.id = r.current_main_string_id
      LEFT JOIN strings cs ON cs.id = r.current_cross_string_id
      ORDER BY r.name COLLATE NOCASE ASC
    `).all();

    return rackets.map((r) => this.enrichRacketStats(r));
  }

  getRacketById(id) {
    const racket = this.db.prepare(`
      SELECT r.*,
        ms.brand AS main_string_brand,
        ms.model AS main_string_model,
        ms.material AS main_string_material,
        ms.gauge_mm AS main_string_gauge_mm,
        ms.linear_density_g_m AS main_string_linear_density,
        cs.brand AS cross_string_brand,
        cs.model AS cross_string_model,
        cs.material AS cross_string_material,
        cs.gauge_mm AS cross_string_gauge_mm,
        cs.linear_density_g_m AS cross_string_linear_density
      FROM rackets r
      LEFT JOIN strings ms ON ms.id = r.current_main_string_id
      LEFT JOIN strings cs ON cs.id = r.current_cross_string_id
      WHERE r.id = ?
    `).get(Number(id));
    if (!racket) return null;
    return this.enrichRacketStats(racket);
  }

  enrichRacketStats(racket) {
    const measurements = this.db.prepare(`
      SELECT id, frequency_hz, tension_lbs, tension_kg, hours_played, measured_at,
             main_string_id, cross_string_id, strung_at
      FROM measurements
      WHERE racket_id = ?
      ORDER BY measured_at ASC, id ASC
    `).all(racket.id);

    const latest = measurements.length > 0 ? measurements[measurements.length - 1] : null;
    // Find baseline for the current string job (matching strung_at if present, else matching current string ids, else first measurement)
    let jobMeasurements = measurements;
    if (racket.strung_at) {
      const sameJob = measurements.filter((m) => m.strung_at === racket.strung_at);
      if (sameJob.length > 0) jobMeasurements = sameJob;
    } else if (racket.current_main_string_id) {
      const sameStrings = measurements.filter(
        (m) => m.main_string_id === racket.current_main_string_id &&
          (m.cross_string_id ?? m.main_string_id) === (racket.current_cross_string_id ?? racket.current_main_string_id)
      );
      if (sameStrings.length > 0) jobMeasurements = sameStrings;
    }

    const baseline = jobMeasurements.length > 0 ? jobMeasurements[0] : null;
    const latestJob = jobMeasurements.length > 0 ? jobMeasurements[jobMeasurements.length - 1] : null;
    const retentionPercent = (baseline && latestJob)
      ? calculateRetentionPercent(latestJob.frequency_hz, baseline.frequency_hz)
      : null;

    return {
      ...racket,
      measurement_count: measurements.length,
      latest_measurement: latest,
      baseline_measurement: baseline,
      retention_percent: retentionPercent,
    };
  }

  validateRacketFields(fields) {
    if (!fields.name || !fields.brand || !fields.model) {
      throw new ValidationError('Racket name, brand, and model are required.');
    }
    if (!Number.isFinite(fields.head_size_sqin) || fields.head_size_sqin < 60 || fields.head_size_sqin > 140) {
      throw new ValidationError('Head size must be between 60 and 140 sq in.');
    }
    if (!Number.isInteger(fields.mains_count) || fields.mains_count < 12 || fields.mains_count > 24) {
      throw new ValidationError('Mains count must be a whole number between 12 and 24.');
    }
    if (!Number.isInteger(fields.crosses_count) || fields.crosses_count < 12 || fields.crosses_count > 26) {
      throw new ValidationError('Crosses count must be a whole number between 12 and 26.');
    }
    if (!Number.isFinite(fields.aspect_ratio) || fields.aspect_ratio < 1.0 || fields.aspect_ratio > 1.7) {
      throw new ValidationError('Head aspect ratio must be between 1.0 and 1.7.');
    }
    if (!Number.isFinite(fields.calibration_factor) || fields.calibration_factor < 0.5 || fields.calibration_factor > 2.0) {
      throw new ValidationError('Calibration factor must be between 0.50 and 2.00.');
    }
    if (fields.target_tension_lbs !== null && (!Number.isFinite(fields.target_tension_lbs) || fields.target_tension_lbs < 20 || fields.target_tension_lbs > 85)) {
      throw new ValidationError('Target tension must be between 20 and 85 lbs.');
    }
    if (fields.current_main_string_id !== null && !this.getStringById(fields.current_main_string_id)) {
      throw new ValidationError('Selected main string does not exist.');
    }
    if (fields.current_cross_string_id !== null && !this.getStringById(fields.current_cross_string_id)) {
      throw new ValidationError('Selected cross string does not exist.');
    }
  }

  createRacket(input) {
    const mainId = input.current_main_string_id ? Number(input.current_main_string_id) : null;
    const crossId = input.current_cross_string_id ? Number(input.current_cross_string_id) : mainId;
    const fields = {
      name: String(input.name || '').trim(),
      brand: String(input.brand || '').trim(),
      model: String(input.model || '').trim(),
      head_size_sqin: Number(input.head_size_sqin),
      mains_count: Number(input.mains_count),
      crosses_count: Number(input.crosses_count),
      aspect_ratio: input.aspect_ratio !== undefined && input.aspect_ratio !== '' ? Number(input.aspect_ratio) : 1.33,
      calibration_factor: input.calibration_factor !== undefined && input.calibration_factor !== '' ? Number(input.calibration_factor) : DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: mainId,
      current_cross_string_id: crossId,
      target_tension_lbs: input.target_tension_lbs !== undefined && input.target_tension_lbs !== '' && input.target_tension_lbs !== null
        ? Number(input.target_tension_lbs) : null,
      strung_at: input.strung_at ? String(input.strung_at).trim() : null,
      notes: String(input.notes || '').trim(),
    };

    this.validateRacketFields(fields);

    const res = this.db.prepare(`
      INSERT INTO rackets (
        name, brand, model, head_size_sqin, mains_count, crosses_count,
        aspect_ratio, calibration_factor, current_main_string_id, current_cross_string_id,
        target_tension_lbs, strung_at, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fields.name,
      fields.brand,
      fields.model,
      fields.head_size_sqin,
      fields.mains_count,
      fields.crosses_count,
      fields.aspect_ratio,
      fields.calibration_factor,
      fields.current_main_string_id,
      fields.current_cross_string_id,
      fields.target_tension_lbs,
      fields.strung_at,
      fields.notes
    );

    return this.getRacketById(res.lastInsertRowid);
  }

  updateRacket(id, input) {
    const existing = this.db.prepare('SELECT * FROM rackets WHERE id = ?').get(Number(id));
    if (!existing) return null;

    const mainId = input.current_main_string_id !== undefined
      ? (input.current_main_string_id ? Number(input.current_main_string_id) : null)
      : existing.current_main_string_id;
    const crossId = input.current_cross_string_id !== undefined
      ? (input.current_cross_string_id ? Number(input.current_cross_string_id) : mainId)
      : existing.current_cross_string_id;

    const fields = {
      name: input.name !== undefined ? String(input.name).trim() : existing.name,
      brand: input.brand !== undefined ? String(input.brand).trim() : existing.brand,
      model: input.model !== undefined ? String(input.model).trim() : existing.model,
      head_size_sqin: input.head_size_sqin !== undefined ? Number(input.head_size_sqin) : existing.head_size_sqin,
      mains_count: input.mains_count !== undefined ? Number(input.mains_count) : existing.mains_count,
      crosses_count: input.crosses_count !== undefined ? Number(input.crosses_count) : existing.crosses_count,
      aspect_ratio: input.aspect_ratio !== undefined ? Number(input.aspect_ratio) : existing.aspect_ratio,
      calibration_factor: input.calibration_factor !== undefined ? Number(input.calibration_factor) : existing.calibration_factor,
      current_main_string_id: mainId,
      current_cross_string_id: crossId,
      target_tension_lbs: input.target_tension_lbs !== undefined
        ? (input.target_tension_lbs === '' || input.target_tension_lbs === null ? null : Number(input.target_tension_lbs))
        : existing.target_tension_lbs,
      strung_at: input.strung_at !== undefined
        ? (input.strung_at ? String(input.strung_at).trim() : null)
        : existing.strung_at,
      notes: input.notes !== undefined ? String(input.notes).trim() : existing.notes,
    };

    this.validateRacketFields(fields);

    this.db.prepare(`
      UPDATE rackets
      SET name = ?, brand = ?, model = ?, head_size_sqin = ?, mains_count = ?, crosses_count = ?,
          aspect_ratio = ?, calibration_factor = ?, current_main_string_id = ?, current_cross_string_id = ?,
          target_tension_lbs = ?, strung_at = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      fields.name,
      fields.brand,
      fields.model,
      fields.head_size_sqin,
      fields.mains_count,
      fields.crosses_count,
      fields.aspect_ratio,
      fields.calibration_factor,
      fields.current_main_string_id,
      fields.current_cross_string_id,
      fields.target_tension_lbs,
      fields.strung_at,
      fields.notes,
      Number(id)
    );

    return this.getRacketById(id);
  }

  deleteRacket(id) {
    const existing = this.db.prepare('SELECT id FROM rackets WHERE id = ?').get(Number(id));
    if (!existing) return { deleted: false };
    this.db.prepare('DELETE FROM rackets WHERE id = ?').run(Number(id));
    return { deleted: true };
  }

  // ==================== MEASUREMENTS ====================

  listMeasurements(filters = {}) {
    const clauses = [];
    const params = [];

    if (filters.racket_id) {
      clauses.push('m.racket_id = ?');
      params.push(Number(filters.racket_id));
    }
    if (filters.string_id) {
      clauses.push('(m.main_string_id = ? OR m.cross_string_id = ?)');
      params.push(Number(filters.string_id), Number(filters.string_id));
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(`
      SELECT m.*,
        r.name AS racket_name,
        r.brand AS racket_brand,
        r.model AS racket_model,
        r.head_size_sqin,
        r.mains_count,
        r.crosses_count,
        ms.brand AS main_string_brand,
        ms.model AS main_string_model,
        ms.gauge_mm AS main_string_gauge_mm,
        ms.material AS main_string_material,
        cs.brand AS cross_string_brand,
        cs.model AS cross_string_model,
        cs.gauge_mm AS cross_string_gauge_mm,
        cs.material AS cross_string_material
      FROM measurements m
      JOIN rackets r ON r.id = m.racket_id
      JOIN strings ms ON ms.id = m.main_string_id
      LEFT JOIN strings cs ON cs.id = m.cross_string_id
      ${whereSql}
      ORDER BY m.measured_at DESC, m.id DESC
    `).all(...params);

    // Compute baseline retention per (racket_id, strung_at || main+cross)
    const baselines = new Map();
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const jobKey = `${row.racket_id}::${row.strung_at || `${row.main_string_id}-${row.cross_string_id || row.main_string_id}`}`;
      if (!baselines.has(jobKey)) {
        baselines.set(jobKey, row.frequency_hz);
      }
    }

    return rows.map((row) => {
      const jobKey = `${row.racket_id}::${row.strung_at || `${row.main_string_id}-${row.cross_string_id || row.main_string_id}`}`;
      const baselineFreq = baselines.get(jobKey);
      let tapFrequencies = [];
      try {
        tapFrequencies = JSON.parse(row.tap_frequencies_json || '[]');
      } catch {
        tapFrequencies = [];
      }
      let tapMeasurements = [];
      try {
        tapMeasurements = JSON.parse(row.tap_measurements_json || '[]');
      } catch {
        tapMeasurements = [];
      }
      if (tapMeasurements.length === 0 && tapFrequencies.length > 0) {
        tapMeasurements = tapFrequencies.map((f) => ({
          frequency_hz: Number(f),
          snr_db: Number(row.confidence_db || 0),
          source: row.source || 'microphone',
        }));
      }
      return {
        ...row,
        tap_frequencies: tapFrequencies,
        tap_measurements: tapMeasurements,
        retention_percent: calculateRetentionPercent(row.frequency_hz, baselineFreq),
      };
    });
  }

  getMeasurementById(id) {
    const all = this.listMeasurements();
    return all.find((m) => m.id === Number(id)) || null;
  }

  createMeasurement(input) {
    const racketId = Number(input.racket_id);
    const racket = this.db.prepare('SELECT * FROM rackets WHERE id = ?').get(racketId);
    if (!racket) {
      throw new ValidationError('Selected racket does not exist.');
    }

    const mainStringId = Number(input.main_string_id || racket.current_main_string_id);
    const crossStringId = Number(input.cross_string_id || racket.current_cross_string_id || mainStringId);
    const mainString = this.getStringById(mainStringId);
    const crossString = this.getStringById(crossStringId);
    if (!mainString) {
      throw new ValidationError('A valid main string is required to calculate and save tension.');
    }
    if (!crossString) {
      throw new ValidationError('Selected cross string does not exist.');
    }

    const allowedSources = new Set(['microphone', 'audio_file', 'simulated', 'manual']);
    const defaultSource = allowedSources.has(input.source) ? input.source : 'microphone';
    const fallbackSnr = input.confidence_db !== undefined && input.confidence_db !== ''
      ? Number(input.confidence_db) : 0;

    // Build normalized per-tap measurements (each with frequency_hz, snr_db, source)
    let rawTaps = [];
    if (Array.isArray(input.tap_measurements) && input.tap_measurements.length > 0) {
      rawTaps = input.tap_measurements
        .map((t) => ({
          frequency_hz: Number(t.frequency_hz ?? t.frequencyHz),
          snr_db: Number(t.snr_db ?? t.snrDb ?? fallbackSnr),
          source: allowedSources.has(t.source) ? t.source : defaultSource,
        }))
        .filter((t) => Number.isFinite(t.frequency_hz) && t.frequency_hz >= 150 && t.frequency_hz <= 1500);
    } else if (Array.isArray(input.tap_frequencies) && input.tap_frequencies.length > 0) {
      rawTaps = input.tap_frequencies
        .map((f) => ({
          frequency_hz: Number(f),
          snr_db: fallbackSnr,
          source: defaultSource,
        }))
        .filter((t) => Number.isFinite(t.frequency_hz) && t.frequency_hz >= 150 && t.frequency_hz <= 1500);
    }

    const stats = rawTaps.length > 0 ? calculateFrequencyStats(rawTaps) : null;
    const frequencyHz = input.frequency_hz !== undefined && input.frequency_hz !== '' && input.frequency_hz !== null
      ? Number(input.frequency_hz)
      : (stats?.frequencyHz ?? NaN);
    if (!Number.isFinite(frequencyHz) || frequencyHz < 150 || frequencyHz > 1500) {
      throw new ValidationError('Measured frequency must be between 150 Hz and 1500 Hz.');
    }

    const finalTapMeasurements = stats
      ? stats.tapMeasurements
      : [{ frequency_hz: Number(frequencyHz.toFixed(2)), snr_db: Number(fallbackSnr.toFixed(1)), source: defaultSource }];
    const tapFrequencies = finalTapMeasurements.map((t) => t.frequency_hz);

    const frequencyStdHz = finalTapMeasurements.length > 1
      ? (input.frequency_std_hz !== undefined && input.frequency_std_hz !== null && input.frequency_std_hz !== ''
          ? Number(Number(input.frequency_std_hz).toFixed(2))
          : (stats?.stdHz ?? null))
      : null;

    const hoursPlayed = input.hours_played !== undefined && input.hours_played !== ''
      ? Number(input.hours_played) : 0;
    if (!Number.isFinite(hoursPlayed) || hoursPlayed < 0 || hoursPlayed > 1000) {
      throw new ValidationError('Hours played must be between 0 and 1000.');
    }

    const confidenceDb = stats ? stats.avgSnrDb : Number(fallbackSnr.toFixed(1));
    const source = defaultSource;
    const notes = String(input.notes || '').trim();
    const targetTensionLbs = input.target_tension_lbs !== undefined && input.target_tension_lbs !== '' && input.target_tension_lbs !== null
      ? Number(input.target_tension_lbs)
      : racket.target_tension_lbs;
    const strungAt = input.strung_at !== undefined ? input.strung_at : racket.strung_at;
    const measuredAt = input.measured_at ? String(input.measured_at) : new Date().toISOString();

    // Always compute authoritative tension server-side from physics engine
    const calc = calculateTensionFromFrequency({
      frequencyHz,
      headSizeSqIn: racket.head_size_sqin,
      mainsCount: racket.mains_count,
      crossesCount: racket.crosses_count,
      mainLinearDensityGM: mainString.linear_density_g_m,
      crossLinearDensityGM: crossString.linear_density_g_m,
      aspectRatio: racket.aspect_ratio,
      calibrationFactor: racket.calibration_factor,
    });

    const res = this.db.prepare(`
      INSERT INTO measurements (
        racket_id, main_string_id, cross_string_id, frequency_hz, frequency_std_hz,
        tap_frequencies_json, tap_measurements_json, tension_lbs, tension_kg,
        target_tension_lbs, strung_at, hours_played, confidence_db, source, notes, measured_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      racketId,
      mainStringId,
      crossStringId,
      Number(frequencyHz.toFixed(2)),
      frequencyStdHz,
      JSON.stringify(tapFrequencies),
      JSON.stringify(finalTapMeasurements),
      calc.tensionLbs,
      calc.tensionKg,
      targetTensionLbs,
      strungAt,
      hoursPlayed,
      Number(confidenceDb.toFixed(1)),
      source,
      notes,
      measuredAt
    );

    return this.getMeasurementById(res.lastInsertRowid);
  }

  deleteMeasurement(id) {
    const existing = this.db.prepare('SELECT id FROM measurements WHERE id = ?').get(Number(id));
    if (!existing) return { deleted: false };
    this.db.prepare('DELETE FROM measurements WHERE id = ?').run(Number(id));
    return { deleted: true };
  }

  getSummaryStats() {
    const rackets = this.listRackets();
    const stringsCount = this.db.prepare('SELECT COUNT(*) AS count FROM strings').get().count;
    const measurementsCount = this.db.prepare('SELECT COUNT(*) AS count FROM measurements').get().count;
    const lowRetentionRackets = rackets.filter(
      (r) => r.retention_percent !== null && r.retention_percent < 85
    ).length;

    return {
      rackets_count: rackets.length,
      strings_count: stringsCount,
      measurements_count: measurementsCount,
      low_retention_rackets: lowRetentionRackets,
    };
  }
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
  }
}

export class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConflictError';
    this.statusCode = 409;
  }
}
