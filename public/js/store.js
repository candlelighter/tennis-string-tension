import {
  MATERIAL_DENSITIES,
  DEFAULT_CALIBRATION_FACTOR,
  calculateLinearDensity,
  calculateTensionFromFrequency,
  calculateRetentionPercent,
  calculateExpectedFrequency,
  calculateCalibrationFactor,
  calculateFrequencyStats,
} from './physics.js';

const STORAGE_KEY = 'stringpulse_local_db_v1';

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Pure-JS relational store for static hosting (GitHub Pages) and Google Drive sync.
 * Mirrors the exact validation, physics calculations, and data model of src/db.js.
 */
export class BrowserStore {
  constructor(storage = null, { seed = true } = {}) {
    this.storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.data = null;
    this.load(seed);
  }

  load(seed = true) {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.strings) && Array.isArray(parsed.rackets) && Array.isArray(parsed.measurements)) {
            this.data = parsed;
            this.ensureNextIds();
            return;
          }
        }
      } catch {
        // Fall through to clean init
      }
    }
    this.data = {
      version: 1,
      nextIds: { strings: 1, rackets: 1, measurements: 1 },
      strings: [],
      rackets: [],
      measurements: [],
      updatedAt: new Date().toISOString(),
    };
    if (seed) {
      this.seedDefaults();
    }
    this.persist();
  }

  ensureNextIds() {
    const maxId = (arr) => arr.reduce((m, item) => Math.max(m, Number(item.id) || 0), 0);
    this.data.nextIds = {
      strings: Math.max(Number(this.data.nextIds?.strings || 1), maxId(this.data.strings) + 1),
      rackets: Math.max(Number(this.data.nextIds?.rackets || 1), maxId(this.data.rackets) + 1),
      measurements: Math.max(Number(this.data.nextIds?.measurements || 1), maxId(this.data.measurements) + 1),
    };
  }

  persist() {
    this.data.updatedAt = new Date().toISOString();
    if (this.storage) {
      try {
        this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      } catch {
        // Ignore quota errors gracefully
      }
    }
  }

  exportSnapshot() {
    return {
      schema_version: 1,
      exported_at: new Date().toISOString(),
      rackets: structuredClone(this.data.rackets),
      strings: structuredClone(this.data.strings),
      measurements: structuredClone(this.data.measurements),
    };
  }

  importSnapshot({ rackets, strings, measurements }) {
    if (!Array.isArray(strings) || !Array.isArray(rackets) || !Array.isArray(measurements)) {
      throw new Error('Invalid database snapshot: expected rackets, strings, and measurements arrays.');
    }
    this.data = {
      version: 1,
      nextIds: { strings: 1, rackets: 1, measurements: 1 },
      strings: structuredClone(strings),
      rackets: structuredClone(rackets),
      measurements: structuredClone(measurements),
      updatedAt: new Date().toISOString(),
    };
    this.ensureNextIds();
    this.persist();
  }

  seedDefaults() {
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
      name: 'Head Speed MP 2026',
      brand: 'Head',
      model: 'Speed MP 2026',
      head_size_sqin: 100,
      mains_count: 16,
      crosses_count: 19,
      aspect_ratio: 1.33,
      calibration_factor: DEFAULT_CALIBRATION_FACTOR,
      current_main_string_id: stringIds['Solinco Hyper-G 120'],
      current_cross_string_id: stringIds['Solinco Hyper-G 120'],
      target_tension_lbs: 52,
      strung_at: '2026-12-10',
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
      current_main_string_id: stringIds['Tennis Warehouse M1 Multi 16'],
      current_cross_string_id: stringIds['Tennis Warehouse M1 Multi 16'],
      target_tension_lbs: 50,
      strung_at: '2026-12-14',
      notes: 'CPI 700, 280g unstrung, 22/25/23mm beam, Auxetic',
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

    const r1Main = this.getStringById(r1.current_main_string_id);
    const r1Series = [
      { daysAgo: 10, hours: 0, dynamicLbs: 40.8, notes: 'Fresh off stringer (52 lbs pull)' },
      { daysAgo: 7, hours: 2.5, dynamicLbs: 38.4, notes: 'After 2.5h singles session' },
      { daysAgo: 4, hours: 6.0, dynamicLbs: 36.2, notes: 'League match' },
      { daysAgo: 1, hours: 10.0, dynamicLbs: 34.4, notes: 'Gradual tension settling' },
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
        tap_measurements: [
          { frequency_hz: Number((freq - 0.5).toFixed(2)), snr_db: 26.2, source: 'microphone' },
          { frequency_hz: freq, snr_db: 27.4, source: 'microphone' },
          { frequency_hz: Number((freq + 0.4).toFixed(2)), snr_db: 25.9, source: 'microphone' },
        ],
        hours_played: pt.hours,
        source: 'microphone',
        notes: pt.notes,
        measured_at: measuredAt,
      });
    }

    const r2Main = this.getStringById(r2.current_main_string_id);
    const r2Cross = this.getStringById(r2.current_cross_string_id);
    const r2Series = [
      { daysAgo: 11, hours: 0, dynamicLbs: 43.2, notes: 'Fresh gut/poly hybrid off machine' },
      { daysAgo: 6, hours: 4.0, dynamicLbs: 41.6, notes: 'Great tension stability from VS Touch' },
      { daysAgo: 1, hours: 8.5, dynamicLbs: 40.3, notes: 'Holding tension very well' },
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
        tap_measurements: [
          { frequency_hz: Number((freq - 0.4).toFixed(2)), snr_db: 28.1, source: 'microphone' },
          { frequency_hz: freq, snr_db: 29.0, source: 'microphone' },
          { frequency_hz: Number((freq + 0.3).toFixed(2)), snr_db: 27.6, source: 'microphone' },
        ],
        hours_played: pt.hours,
        source: 'microphone',
        notes: pt.notes,
        measured_at: measuredAt,
      });
    }
  }

  // ==================== STRINGS ====================

  listStrings() {
    return [...this.data.strings]
      .sort((a, b) => a.brand.localeCompare(b.brand, undefined, { sensitivity: 'base' })
        || a.model.localeCompare(b.model, undefined, { sensitivity: 'base' }))
      .map((s) => ({
        ...s,
        active_rackets_count: this.data.rackets.filter(
          (r) => r.current_main_string_id === s.id || r.current_cross_string_id === s.id
        ).length,
        measurements_count: this.data.measurements.filter(
          (m) => m.main_string_id === s.id || m.cross_string_id === s.id
        ).length,
      }));
  }

  getStringById(id) {
    return this.data.strings.find((s) => s.id === Number(id)) || null;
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

    if (!brand || !model) throw new Error('String brand and model are required.');
    if (!Number.isFinite(gaugeMm) || gaugeMm < 0.8 || gaugeMm > 2.0) throw new Error('String gauge must be between 0.80 mm and 2.00 mm.');
    if (!Number.isFinite(density) || density < 0.5 || density > 3.0) throw new Error('Material density must be between 0.5 and 3.0 g/cm³.');
    if (!Number.isFinite(linearDensity) || linearDensity < 0.4 || linearDensity > 6.0) throw new Error('Linear mass density must be between 0.4 and 6.0 g/m.');

    const now = new Date().toISOString();
    const record = {
      id: this.data.nextIds.strings++,
      brand,
      model,
      material,
      gauge_mm: gaugeMm,
      gauge_label: gaugeLabel,
      density_g_cm3: density,
      linear_density_g_m: linearDensity,
      notes,
      created_at: now,
      updated_at: now,
    };
    this.data.strings.push(record);
    this.persist();
    return { ...record };
  }

  updateString(id, input) {
    const idx = this.data.strings.findIndex((s) => s.id === Number(id));
    if (idx === -1) throw new Error('String not found.');
    const existing = this.data.strings[idx];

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

    if (!brand || !model) throw new Error('String brand and model are required.');
    if (!Number.isFinite(gaugeMm) || gaugeMm < 0.8 || gaugeMm > 2.0) throw new Error('String gauge must be between 0.80 mm and 2.00 mm.');
    if (!Number.isFinite(density) || density < 0.5 || density > 3.0) throw new Error('Material density must be between 0.5 and 3.0 g/cm³.');
    if (!Number.isFinite(linearDensity) || linearDensity < 0.4 || linearDensity > 6.0) throw new Error('Linear mass density must be between 0.4 and 6.0 g/m.');

    this.data.strings[idx] = {
      ...existing,
      brand,
      model,
      material,
      gauge_mm: gaugeMm,
      gauge_label: gaugeLabel,
      density_g_cm3: density,
      linear_density_g_m: linearDensity,
      notes,
      updated_at: new Date().toISOString(),
    };
    this.persist();
    return { ...this.data.strings[idx] };
  }

  deleteString(id) {
    const existing = this.getStringById(id);
    if (!existing) throw new Error('String not found.');
    const used = this.data.measurements.filter(
      (m) => m.main_string_id === Number(id) || m.cross_string_id === Number(id)
    ).length;
    if (used > 0) {
      throw new Error(`Cannot delete "${existing.brand} ${existing.model}" because it is referenced by ${used} saved measurement(s).`);
    }
    this.data.strings = this.data.strings.filter((s) => s.id !== Number(id));
    for (const r of this.data.rackets) {
      if (r.current_main_string_id === Number(id)) r.current_main_string_id = null;
      if (r.current_cross_string_id === Number(id)) r.current_cross_string_id = null;
    }
    this.persist();
    return { deleted: true };
  }

  // ==================== RACKETS ====================

  enrichRacket(r) {
    const ms = r.current_main_string_id ? this.getStringById(r.current_main_string_id) : null;
    const cs = r.current_cross_string_id ? this.getStringById(r.current_cross_string_id) : null;

    const measurements = this.data.measurements
      .filter((m) => m.racket_id === r.id)
      .sort((a, b) => new Date(a.measured_at) - new Date(b.measured_at) || a.id - b.id);

    const latest = measurements.length > 0 ? measurements[measurements.length - 1] : null;
    let jobMeasurements = measurements;
    if (r.strung_at) {
      const sameJob = measurements.filter((m) => m.strung_at === r.strung_at);
      if (sameJob.length > 0) jobMeasurements = sameJob;
    } else if (r.current_main_string_id) {
      const sameStrings = measurements.filter(
        (m) => m.main_string_id === r.current_main_string_id
          && (m.cross_string_id ?? m.main_string_id) === (r.current_cross_string_id ?? r.current_main_string_id)
      );
      if (sameStrings.length > 0) jobMeasurements = sameStrings;
    }

    const baseline = jobMeasurements.length > 0 ? jobMeasurements[0] : null;
    const latestJob = jobMeasurements.length > 0 ? jobMeasurements[jobMeasurements.length - 1] : null;
    const retentionPercent = (baseline && latestJob)
      ? calculateRetentionPercent(latestJob.frequency_hz, baseline.frequency_hz)
      : null;

    return {
      ...r,
      main_string_brand: ms?.brand ?? null,
      main_string_model: ms?.model ?? null,
      main_string_material: ms?.material ?? null,
      main_string_gauge_mm: ms?.gauge_mm ?? null,
      main_string_linear_density: ms?.linear_density_g_m ?? null,
      cross_string_brand: cs?.brand ?? null,
      cross_string_model: cs?.model ?? null,
      cross_string_material: cs?.material ?? null,
      cross_string_gauge_mm: cs?.gauge_mm ?? null,
      cross_string_linear_density: cs?.linear_density_g_m ?? null,
      measurement_count: measurements.length,
      latest_measurement: latest,
      baseline_measurement: baseline,
      retention_percent: retentionPercent,
    };
  }

  listRackets() {
    return [...this.data.rackets]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .map((r) => this.enrichRacket(r));
  }

  getRacketById(id) {
    const r = this.data.rackets.find((item) => item.id === Number(id));
    return r ? this.enrichRacket(r) : null;
  }

  validateRacketFields(fields) {
    if (!fields.name || !fields.brand || !fields.model) throw new Error('Racket name, brand, and model are required.');
    if (!Number.isFinite(fields.head_size_sqin) || fields.head_size_sqin < 60 || fields.head_size_sqin > 140) throw new Error('Head size must be between 60 and 140 sq in.');
    if (!Number.isInteger(fields.mains_count) || fields.mains_count < 12 || fields.mains_count > 24) throw new Error('Mains count must be a whole number between 12 and 24.');
    if (!Number.isInteger(fields.crosses_count) || fields.crosses_count < 12 || fields.crosses_count > 26) throw new Error('Crosses count must be a whole number between 12 and 26.');
    if (!Number.isFinite(fields.aspect_ratio) || fields.aspect_ratio < 1.0 || fields.aspect_ratio > 1.7) throw new Error('Head aspect ratio must be between 1.0 and 1.7.');
    if (!Number.isFinite(fields.calibration_factor) || fields.calibration_factor < 0.5 || fields.calibration_factor > 2.0) throw new Error('Calibration factor must be between 0.50 and 2.00.');
    if (fields.target_tension_lbs !== null && (!Number.isFinite(fields.target_tension_lbs) || fields.target_tension_lbs < 20 || fields.target_tension_lbs > 85)) {
      throw new Error('Target tension must be between 20 and 85 lbs.');
    }
    if (fields.current_main_string_id !== null && !this.getStringById(fields.current_main_string_id)) {
      throw new Error('Selected main string does not exist.');
    }
    if (fields.current_cross_string_id !== null && !this.getStringById(fields.current_cross_string_id)) {
      throw new Error('Selected cross string does not exist.');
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

    const now = new Date().toISOString();
    const record = {
      id: this.data.nextIds.rackets++,
      ...fields,
      created_at: now,
      updated_at: now,
    };
    this.data.rackets.push(record);
    this.persist();
    return this.getRacketById(record.id);
  }

  updateRacket(id, input) {
    const idx = this.data.rackets.findIndex((r) => r.id === Number(id));
    if (idx === -1) throw new Error('Racket not found.');
    const existing = this.data.rackets[idx];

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

    this.data.rackets[idx] = {
      ...existing,
      ...fields,
      updated_at: new Date().toISOString(),
    };
    this.persist();
    return this.getRacketById(id);
  }

  deleteRacket(id) {
    const exists = this.data.rackets.some((r) => r.id === Number(id));
    if (!exists) throw new Error('Racket not found.');
    this.data.rackets = this.data.rackets.filter((r) => r.id !== Number(id));
    this.data.measurements = this.data.measurements.filter((m) => m.racket_id !== Number(id));
    this.persist();
    return { deleted: true };
  }

  calibrateRacket(id, body) {
    const racket = this.getRacketById(id);
    if (!racket) throw new Error('Racket not found.');
    const mainStringId = Number(body.main_string_id || racket.current_main_string_id);
    const crossStringId = Number(body.cross_string_id || racket.current_cross_string_id || mainStringId);
    const mainString = this.getStringById(mainStringId);
    const crossString = this.getStringById(crossStringId);
    if (!mainString || !crossString) {
      throw new Error('Valid main and cross strings are required for calibration.');
    }
    const factor = calculateCalibrationFactor({
      knownTensionLbs: body.known_tension_lbs,
      frequencyHz: body.frequency_hz,
      headSizeSqIn: racket.head_size_sqin,
      mainsCount: racket.mains_count,
      crossesCount: racket.crosses_count,
      mainLinearDensityGM: mainString.linear_density_g_m,
      crossLinearDensityGM: crossString.linear_density_g_m,
      aspectRatio: racket.aspect_ratio,
    });
    const updated = this.updateRacket(id, { calibration_factor: factor });
    return { racket: updated, calibration_factor: factor };
  }

  // ==================== MEASUREMENTS ====================

  listMeasurements(filters = {}) {
    let rows = [...this.data.measurements];
    if (filters.racket_id) {
      rows = rows.filter((m) => m.racket_id === Number(filters.racket_id));
    }
    if (filters.string_id) {
      rows = rows.filter((m) => m.main_string_id === Number(filters.string_id) || m.cross_string_id === Number(filters.string_id));
    }

    rows.sort((a, b) => new Date(b.measured_at) - new Date(a.measured_at) || b.id - a.id);

    const baselines = new Map();
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      const jobKey = `${row.racket_id}::${row.strung_at || `${row.main_string_id}-${row.cross_string_id || row.main_string_id}`}`;
      if (!baselines.has(jobKey)) {
        baselines.set(jobKey, row.frequency_hz);
      }
    }

    return rows.map((row) => {
      const racket = this.data.rackets.find((r) => r.id === row.racket_id);
      const ms = this.getStringById(row.main_string_id);
      const cs = row.cross_string_id ? this.getStringById(row.cross_string_id) : null;
      const jobKey = `${row.racket_id}::${row.strung_at || `${row.main_string_id}-${row.cross_string_id || row.main_string_id}`}`;
      const baselineFreq = baselines.get(jobKey);

      const tapMeasurements = Array.isArray(row.tap_measurements) && row.tap_measurements.length > 0
        ? row.tap_measurements
        : (Array.isArray(row.tap_frequencies) ? row.tap_frequencies : [row.frequency_hz]).map((f) => ({
            frequency_hz: Number(f),
            snr_db: Number(row.confidence_db || 0),
            source: row.source || 'microphone',
          }));

      return {
        ...row,
        racket_name: racket?.name ?? 'Unknown Racket',
        racket_brand: racket?.brand ?? '',
        racket_model: racket?.model ?? '',
        head_size_sqin: racket?.head_size_sqin ?? 0,
        mains_count: racket?.mains_count ?? 0,
        crosses_count: racket?.crosses_count ?? 0,
        main_string_brand: ms?.brand ?? 'Unknown',
        main_string_model: ms?.model ?? 'String',
        main_string_gauge_mm: ms?.gauge_mm ?? 0,
        main_string_material: ms?.material ?? '',
        cross_string_brand: cs?.brand ?? null,
        cross_string_model: cs?.model ?? null,
        cross_string_gauge_mm: cs?.gauge_mm ?? null,
        cross_string_material: cs?.material ?? null,
        tap_frequencies: tapMeasurements.map((t) => t.frequency_hz),
        tap_measurements: tapMeasurements,
        retention_percent: calculateRetentionPercent(row.frequency_hz, baselineFreq),
      };
    });
  }

  createMeasurement(input) {
    const racket = this.data.rackets.find((r) => r.id === Number(input.racket_id));
    if (!racket) throw new Error('Selected racket does not exist.');

    const mainStringId = Number(input.main_string_id || racket.current_main_string_id);
    const crossStringId = Number(input.cross_string_id || racket.current_cross_string_id || mainStringId);
    const mainString = this.getStringById(mainStringId);
    const crossString = this.getStringById(crossStringId);
    if (!mainString) throw new Error('A valid main string is required to calculate and save tension.');
    if (!crossString) throw new Error('Selected cross string does not exist.');

    const allowedSources = new Set(['microphone', 'audio_file', 'simulated', 'manual']);
    const defaultSource = allowedSources.has(input.source) ? input.source : 'microphone';
    const fallbackSnr = input.confidence_db !== undefined && input.confidence_db !== '' ? Number(input.confidence_db) : 0;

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
        .map((f) => ({ frequency_hz: Number(f), snr_db: fallbackSnr, source: defaultSource }))
        .filter((t) => Number.isFinite(t.frequency_hz) && t.frequency_hz >= 150 && t.frequency_hz <= 1500);
    }

    const stats = rawTaps.length > 0 ? calculateFrequencyStats(rawTaps) : null;
    const frequencyHz = input.frequency_hz !== undefined && input.frequency_hz !== '' && input.frequency_hz !== null
      ? Number(input.frequency_hz)
      : (stats?.frequencyHz ?? NaN);
    if (!Number.isFinite(frequencyHz) || frequencyHz < 150 || frequencyHz > 1500) {
      throw new Error('Measured frequency must be between 150 Hz and 1500 Hz.');
    }

    const finalTapMeasurements = stats
      ? stats.tapMeasurements
      : [{ frequency_hz: Number(frequencyHz.toFixed(2)), snr_db: Number(fallbackSnr.toFixed(1)), source: defaultSource }];

    const frequencyStdHz = finalTapMeasurements.length > 1
      ? (input.frequency_std_hz !== undefined && input.frequency_std_hz !== null && input.frequency_std_hz !== ''
          ? Number(Number(input.frequency_std_hz).toFixed(2))
          : (stats?.stdHz ?? null))
      : null;

    const hoursPlayed = input.hours_played !== undefined && input.hours_played !== '' ? Number(input.hours_played) : 0;
    if (!Number.isFinite(hoursPlayed) || hoursPlayed < 0 || hoursPlayed > 1000) {
      throw new Error('Hours played must be between 0 and 1000.');
    }

    const confidenceDb = stats ? stats.avgSnrDb : Number(fallbackSnr.toFixed(1));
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

    const record = {
      id: this.data.nextIds.measurements++,
      racket_id: racket.id,
      main_string_id: mainStringId,
      cross_string_id: crossStringId,
      frequency_hz: Number(frequencyHz.toFixed(2)),
      frequency_std_hz: frequencyStdHz,
      tap_frequencies: finalTapMeasurements.map((t) => t.frequency_hz),
      tap_measurements: finalTapMeasurements,
      tension_lbs: calc.tensionLbs,
      tension_kg: calc.tensionKg,
      target_tension_lbs: input.target_tension_lbs !== undefined && input.target_tension_lbs !== '' && input.target_tension_lbs !== null
        ? Number(input.target_tension_lbs)
        : racket.target_tension_lbs,
      strung_at: input.strung_at !== undefined ? input.strung_at : racket.strung_at,
      hours_played: hoursPlayed,
      confidence_db: Number(confidenceDb.toFixed(1)),
      source: defaultSource,
      notes: String(input.notes || '').trim(),
      measured_at: input.measured_at ? String(input.measured_at) : new Date().toISOString(),
    };

    this.data.measurements.push(record);
    this.persist();
    return this.listMeasurements().find((m) => m.id === record.id);
  }

  deleteMeasurement(id) {
    const exists = this.data.measurements.some((m) => m.id === Number(id));
    if (!exists) throw new Error('Measurement not found.');
    this.data.measurements = this.data.measurements.filter((m) => m.id !== Number(id));
    this.persist();
    return { deleted: true };
  }

  exportMeasurementsCsv(racketId = null) {
    const rows = this.listMeasurements({ racket_id: racketId || undefined });
    const header = [
      'id', 'measured_at', 'racket_name', 'racket_brand', 'racket_model', 'head_size_sqin',
      'pattern', 'main_string', 'cross_string', 'frequency_hz', 'frequency_std_hz',
      'tap_count', 'tap_measurements', 'tension_lbs', 'tension_kg', 'target_tension_lbs',
      'retention_percent', 'hours_played', 'confidence_db', 'source', 'strung_at', 'notes',
    ];
    const lines = [header.join(',')];
    for (const m of rows) {
      const tapSummary = (m.tap_measurements || [])
        .map((t) => `${t.frequency_hz}Hz (${t.snr_db}dB)`)
        .join('; ');
      lines.push([
        m.id, m.measured_at, m.racket_name, m.racket_brand, m.racket_model, m.head_size_sqin,
        `${m.mains_count}x${m.crosses_count}`,
        `${m.main_string_brand} ${m.main_string_model}`,
        m.cross_string_brand ? `${m.cross_string_brand} ${m.cross_string_model}` : `${m.main_string_brand} ${m.main_string_model}`,
        m.frequency_hz, m.frequency_std_hz ?? '', (m.tap_measurements || []).length, tapSummary,
        m.tension_lbs, m.tension_kg, m.target_tension_lbs ?? '', m.retention_percent ?? '',
        m.hours_played, m.confidence_db, m.source, m.strung_at ?? '', m.notes,
      ].map(csvEscape).join(','));
    }
    return lines.join('\n');
  }
}
