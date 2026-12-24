import { api } from './api.js';
import { DEFAULT_GOOGLE_CLIENT_ID } from './config.js';
import { RACKET_CATALOG } from './catalog.js';
import {
  t,
  translateMaterial,
  setLanguage,
  getLanguage,
  applyDomTranslations,
} from './i18n.js';
import {
  MATERIAL_DENSITIES,
  DEFAULT_CALIBRATION_FACTOR,
  calculateLinearDensity,
  calculateTensionFromFrequency,
  calculateExpectedFrequency,
  calculateCalibrationFactor,
  calculateRetentionPercent,
  calculateFrequencyStats,
  LBS_TO_KG,
} from './physics.js';
import {
  StringAcousticMeter,
  analyzeAudioFile,
  synthesizeAndAnalyzeTap,
  drawSpectrumCanvas,
} from './audio.js';
import { renderTensionChart } from './chart.js';

// ==================== APPLICATION STATE ====================
const state = {
  view: 'measure',
  unit: localStorage.getItem('sp_unit') === 'kg' ? 'kg' : 'lbs',
  rackets: [],
  strings: [],
  measurements: [],

  // Measure workspace state
  selectedRacketId: null,
  selectedMainStringId: null,
  selectedCrossStringId: null,
  taps: [], // [{ frequencyHz, snrDb, source }]
  lastSpectrum: null, // { magDb, sampleRate, fftSize }
  micRunning: false,
  bandMinHz: 300,
  bandMaxHz: 900,

  // History view state
  historyRacketId: 'all',
  historyXAxis: 'date',

  // Filters
  racketSearch: '',
  stringSearch: '',
  stringMaterial: 'all',
};

// ==================== HELPERS ====================
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTension(lbs, kg, unit = state.unit) {
  if (lbs == null && kg == null) return '—';
  const val = unit === 'kg'
    ? (kg != null ? Number(kg) : Number(lbs) * LBS_TO_KG)
    : Number(lbs);
  return `${val.toFixed(1)} ${unit}`;
}

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function todayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function showToast(message, isError = false) {
  const region = $('#toast-region');
  const toast = document.createElement('div');
  toast.className = `toast${isError ? ' is-error' : ''}`;
  toast.textContent = message;
  region.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4200);
}

function aggregateTaps(taps) {
  const stats = calculateFrequencyStats(taps);
  if (!stats) return null;
  return {
    frequencyHz: stats.frequencyHz,
    stdHz: stats.stdHz,
    snrDb: stats.avgSnrDb,
    source: stats.source,
    inlierCount: stats.inlierCount,
    totalCount: stats.totalCount,
    tapMeasurements: stats.tapMeasurements,
  };
}

function getRetentionBadge(retention) {
  if (retention == null) return { label: t('badgeNew'), cls: 'chip' };
  if (retention >= 92) return { label: t('badgeFresh', { pct: retention }), cls: 'chip badge-good' };
  if (retention >= 85) return { label: t('badgeOptimal', { pct: retention }), cls: 'chip badge-warn' };
  return { label: t('badgeRestringSoon', { pct: retention }), cls: 'chip badge-alert' };
}

function getSelectedRacket() {
  return state.rackets.find((r) => r.id === Number(state.selectedRacketId)) || null;
}

function getStringById(id) {
  return state.strings.find((s) => s.id === Number(id)) || null;
}

// ==================== ACOUSTIC METER INSTANCE ====================
const meter = new StringAcousticMeter({
  onSpectrum(frame) {
    state.lastSpectrum = {
      magDb: frame.magDb,
      sampleRate: frame.sampleRate,
      fftSize: frame.fftSize,
    };

    const pct = Math.max(0, Math.min(100, ((frame.levelDb + 65) / 60) * 100));
    $('#mic-level-fill').style.width = `${pct.toFixed(0)}%`;
    $('#mic-level-db').textContent = `${Math.max(-90, frame.levelDb).toFixed(0)} dB`;

    if (frame.isCapturing) {
      $('#mic-status-text').textContent = t('micAnalyzing');
    } else if (state.micRunning) {
      $('#mic-status-text').textContent = t('micListening');
    }

    renderSpectrum();
  },
  onTapDetected(tap) {
    state.lastSpectrum = {
      magDb: tap.magDb,
      sampleRate: tap.sampleRate,
      fftSize: tap.fftSize,
    };
    addCapturedTap({
      frequencyHz: tap.frequencyHz,
      snrDb: tap.snrDb,
      source: tap.source,
    });
    showToast(`${tap.frequencyHz.toFixed(1)} Hz (SNR ${tap.snrDb.toFixed(0)} dB)`);
  },
  onStateChange({ running, sampleRate }) {
    state.micRunning = running;
    const btn = $('#btn-toggle-mic');
    btn.classList.toggle('is-recording', running);
    $('#btn-toggle-mic-label').textContent = running ? t('btnStopMic') : t('btnStartMic');
    if (running) {
      $('#mic-status-text').textContent = t('micActive', { khz: Math.round(sampleRate / 1000) });
    } else {
      $('#mic-status-text').textContent = t('micIdle');
      $('#mic-level-fill').style.width = '0%';
      $('#mic-level-db').textContent = '— dB';
    }
  },
  onError(message) {
    showToast(message, true);
  },
});

// ==================== DATA LOADING ====================
async function refreshAllData() {
  const [rackets, strings, measurements] = await Promise.all([
    api.listRackets(),
    api.listStrings(),
    api.listMeasurements(),
  ]);
  state.rackets = rackets;
  state.strings = strings;
  state.measurements = measurements;

  // Ensure a valid racket is selected in Measure view
  if (!state.selectedRacketId || !rackets.some((r) => r.id === Number(state.selectedRacketId))) {
    state.selectedRacketId = rackets[0]?.id ?? null;
    syncStringsFromSelectedRacket();
  }

  // Ensure history filter stays valid
  if (state.historyRacketId !== 'all' && !rackets.some((r) => r.id === Number(state.historyRacketId))) {
    state.historyRacketId = 'all';
  }

  renderBadges();
  renderMeasureSelectors();
  renderMeasureReadout();
  renderHistoryView();
  renderRacketsView();
  renderStringsView();
}

function syncStringsFromSelectedRacket() {
  const racket = getSelectedRacket();
  if (!racket) {
    state.selectedMainStringId = state.strings[0]?.id ?? null;
    state.selectedCrossStringId = state.strings[0]?.id ?? null;
    return;
  }
  state.selectedMainStringId = racket.current_main_string_id || state.strings[0]?.id || null;
  state.selectedCrossStringId = racket.current_cross_string_id || state.selectedMainStringId;

  // Prefill hours played from latest measurement on same string job
  if (racket.latest_measurement && (!racket.strung_at || racket.latest_measurement.strung_at === racket.strung_at)) {
    $('#measure-hours').value = String(racket.latest_measurement.hours_played ?? 0);
  } else {
    $('#measure-hours').value = '0';
  }
}

// ==================== RENDERING: NAVIGATION & BADGES ====================
function renderBadges() {
  $('#badge-rackets').textContent = String(state.rackets.length);
  $('#badge-strings').textContent = String(state.strings.length);
}

function switchView(viewName) {
  state.view = viewName;
  $$('.nav-tab').forEach((tab) => {
    const active = tab.dataset.view === viewName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  $$('.view-panel').forEach((panel) => {
    panel.hidden = panel.id !== `panel-${viewName}`;
  });

  if (viewName === 'measure') {
    requestAnimationFrame(() => renderSpectrum());
  } else if (viewName === 'history') {
    renderHistoryView();
  }
}

// ==================== RENDERING: MEASURE VIEW ====================
function buildStringOptionsHtml(selectedId, includeSameAsMain = false) {
  const opts = [];
  if (includeSameAsMain) {
    opts.push('<option value="">Same as main string (full bed)</option>');
  }
  for (const s of state.strings) {
    const sel = Number(selectedId) === s.id ? ' selected' : '';
    const label = `${s.brand} ${s.model} (${s.gauge_mm.toFixed(2)}mm · ${s.linear_density_g_m.toFixed(2)} g/m)`;
    opts.push(`<option value="${s.id}"${sel}>${escapeHtml(label)}</option>`);
  }
  return opts.join('');
}

function renderMeasureSelectors() {
  const racketSel = $('#measure-racket');
  if (state.rackets.length === 0) {
    racketSel.innerHTML = '<option value="">No rackets in database — add one first</option>';
  } else {
    racketSel.innerHTML = state.rackets.map((r) => {
      const sel = r.id === Number(state.selectedRacketId) ? ' selected' : '';
      return `<option value="${r.id}"${sel}>${escapeHtml(r.name)} (${r.head_size_sqin} in², ${r.mains_count}×${r.crosses_count})</option>`;
    }).join('');
  }

  $('#measure-main-string').innerHTML = buildStringOptionsHtml(state.selectedMainStringId, false);
  $('#measure-cross-string').innerHTML = buildStringOptionsHtml(state.selectedCrossStringId, false);

  renderSpecStrip();
}

function getActivePhysicsContext() {
  const racket = getSelectedRacket();
  const mainStr = getStringById(state.selectedMainStringId);
  const crossStr = getStringById(state.selectedCrossStringId) || mainStr;
  if (!racket || !mainStr) return null;
  return { racket, mainStr, crossStr };
}

function getExpectedHzForCurrentSetup() {
  const ctx = getActivePhysicsContext();
  if (!ctx) return null;
  const { racket, mainStr, crossStr } = ctx;
  // Estimate expected dynamic tension (~76% of pull tension if fresh, or latest measured tension)
  const estLbs = racket.latest_measurement?.tension_lbs
    || (racket.target_tension_lbs ? racket.target_tension_lbs * 0.78 : 38);
  try {
    return calculateExpectedFrequency({
      tensionLbs: estLbs,
      headSizeSqIn: racket.head_size_sqin,
      mainsCount: racket.mains_count,
      crossesCount: racket.crosses_count,
      mainLinearDensityGM: mainStr.linear_density_g_m,
      crossLinearDensityGM: crossStr.linear_density_g_m,
      aspectRatio: racket.aspect_ratio,
      calibrationFactor: racket.calibration_factor,
    });
  } catch {
    return null;
  }
}

function renderSpecStrip() {
  const strip = $('#measure-spec-strip');
  const ctx = getActivePhysicsContext();
  if (!ctx) {
    strip.innerHTML = `<span class="spec-pill">${escapeHtml(t('specEmpty'))}</span>`;
    return;
  }
  const { racket, mainStr, crossStr } = ctx;
  const isHybrid = crossStr && crossStr.id !== mainStr.id;
  const expectedHz = getExpectedHzForCurrentSetup();

  strip.innerHTML = `
    <span class="spec-pill">${escapeHtml(t('specHead'))}: <strong>${racket.head_size_sqin} in²</strong></span>
    <span class="spec-pill">${escapeHtml(t('specPattern'))}: <strong>${racket.mains_count}×${racket.crosses_count}</strong></span>
    <span class="spec-pill">${escapeHtml(t('specLinearMass'))}: <strong>${mainStr.linear_density_g_m.toFixed(3)} g/m${isHybrid ? ` / ${crossStr.linear_density_g_m.toFixed(3)} g/m` : ''}</strong></span>
    <span class="spec-pill">${escapeHtml(t('specCalib'))}: <strong>${racket.calibration_factor.toFixed(2)}×</strong></span>
    ${racket.target_tension_lbs ? `<span class="spec-pill">${escapeHtml(t('specPullTarget'))}: <strong>${formatTension(racket.target_tension_lbs, null)}</strong></span>` : ''}
    ${expectedHz ? `<span class="spec-pill">${escapeHtml(t('specExpectedFreq'))}: <strong>~${expectedHz.toFixed(0)} Hz</strong></span>` : ''}
  `;
}

function addCapturedTap(tap) {
  state.taps.push(tap);
  renderMeasureReadout();
  renderSpectrum();
}

function renderSpectrum() {
  const canvas = $('#spectrum-canvas');
  const agg = aggregateTaps(state.taps);
  const expectedHz = getExpectedHzForCurrentSetup();
  drawSpectrumCanvas(canvas, {
    magDb: state.lastSpectrum?.magDb || null,
    sampleRate: state.lastSpectrum?.sampleRate || 48000,
    fftSize: state.lastSpectrum?.fftSize || 16384,
    minHz: state.bandMinHz,
    maxHz: state.bandMaxHz,
    detectedHz: agg?.frequencyHz || null,
    expectedHz,
    idleHint: t('spectrumIdleHint'),
  });
}

function renderMeasureReadout() {
  const agg = aggregateTaps(state.taps);
  const ctx = getActivePhysicsContext();

  $('#taps-count').textContent = String(state.taps.length);
  const tapsList = $('#taps-list');
  if (state.taps.length === 0) {
    tapsList.innerHTML = `<span class="taps-empty">${escapeHtml(t('tapsEmpty'))}</span>`;
  } else {
    tapsList.innerHTML = state.taps.map((tapItem, idx) => {
      const snrText = tapItem.snrDb > 0 ? ` · ${tapItem.snrDb.toFixed(1)} dB` : (tapItem.source === 'manual' ? ` · ${t('manualWord')}` : '');
      return `
      <span class="tap-chip">
        <span>#${idx + 1} · ${tapItem.frequencyHz.toFixed(1)} Hz${escapeHtml(snrText)}</span>
        <button type="button" data-remove-tap="${idx}" aria-label="Remove tap ${idx + 1}">&times;</button>
      </span>
    `;
    }).join('');
  }

  $('#live-tension-unit').textContent = state.unit;

  if (!agg || !ctx) {
    $('#live-tension-primary').innerHTML = `— <span class="readout-unit" id="live-tension-unit">${state.unit}</span>`;
    $('#live-tension-secondary').textContent = ctx ? t('tapToCalc') : t('selectRacketFirst');
    $('#live-freq-hz').textContent = '— Hz';
    $('#live-freq-std').textContent = '—';
    $('#live-snr-db').textContent = '— dB';
    $('#live-retention').textContent = '—';

    $('#save-summary-freq').textContent = '— Hz';
    $('#save-summary-std').textContent = '—';
    $('#save-summary-tension').textContent = '—';
    $('#save-summary-delta').textContent = '—';
    $('#save-summary-source').textContent = '—';
    return;
  }

  const { racket, mainStr, crossStr } = ctx;
  const calc = calculateTensionFromFrequency({
    frequencyHz: agg.frequencyHz,
    headSizeSqIn: racket.head_size_sqin,
    mainsCount: racket.mains_count,
    crossesCount: racket.crosses_count,
    mainLinearDensityGM: mainStr.linear_density_g_m,
    crossLinearDensityGM: crossStr.linear_density_g_m,
    aspectRatio: racket.aspect_ratio,
    calibrationFactor: racket.calibration_factor,
  });

  const primaryNum = state.unit === 'kg' ? calc.tensionKg : calc.tensionLbs;
  const secondaryStr = state.unit === 'kg'
    ? `${calc.tensionLbs.toFixed(1)} lbs (${calc.tensionNewtons.toFixed(0)} N)`
    : `${calc.tensionKg.toFixed(1)} kg (${calc.tensionNewtons.toFixed(0)} N)`;

  const baselineFreq = racket.baseline_measurement?.frequency_hz || agg.frequencyHz;
  const retention = calculateRetentionPercent(agg.frequencyHz, baselineFreq);

  $('#live-tension-primary').innerHTML = `${primaryNum.toFixed(1)} <span class="readout-unit" id="live-tension-unit">${state.unit}</span>`;
  $('#live-tension-secondary').textContent = secondaryStr;
  $('#live-freq-hz').textContent = `${agg.frequencyHz.toFixed(1)} Hz`;
  $('#live-freq-std').textContent = agg.stdHz != null ? `± ${agg.stdHz.toFixed(2)} Hz` : '—';
  $('#live-snr-db').textContent = agg.snrDb > 0 ? `${agg.snrDb.toFixed(1)} dB` : t('manualWord');
  $('#live-retention').textContent = retention != null ? `${retention}%` : '100%';

  // Save form summary
  const tapLabel = agg.totalCount === 1 ? t('tapWord') : t('tapsWord');
  $('#save-summary-freq').textContent = `${agg.frequencyHz.toFixed(1)} Hz (${agg.inlierCount}/${agg.totalCount} ${tapLabel})`;
  $('#save-summary-std').textContent = agg.stdHz != null ? `± ${agg.stdHz.toFixed(2)} Hz` : t('singleTapNote');
  $('#save-summary-tension').textContent = `${calc.tensionLbs.toFixed(1)} lbs / ${calc.tensionKg.toFixed(1)} kg`;

  const prev = racket.latest_measurement;
  if (prev) {
    const diff = state.unit === 'kg'
      ? calc.tensionKg - prev.tension_kg
      : calc.tensionLbs - prev.tension_lbs;
    const sign = diff > 0 ? '+' : '';
    $('#save-summary-delta').textContent = `${sign}${diff.toFixed(1)} ${state.unit}`;
  } else {
    $('#save-summary-delta').textContent = t('baselineFirst');
  }

  const sourceLabels = {
    microphone: t('sourceMic'),
    audio_file: t('sourceAudioFile'),
    simulated: t('sourceSimulated'),
    manual: t('sourceManual'),
  };
  $('#save-summary-source').textContent = sourceLabels[agg.source] || agg.source;
}

// ==================== RENDERING: HISTORY & TRENDS VIEW ====================
function renderHistoryView() {
  const filterSel = $('#history-racket-filter');
  filterSel.innerHTML = [
    `<option value="all"${state.historyRacketId === 'all' ? ' selected' : ''}>${escapeHtml(t('allRacketsOption', { count: state.measurements.length }))}</option>`,
    ...state.rackets.map((r) => {
      const sel = String(state.historyRacketId) === String(r.id) ? ' selected' : '';
      return `<option value="${r.id}"${sel}>${escapeHtml(r.name)} (${r.measurement_count})</option>`;
    }),
  ].join('');

  const filtered = state.historyRacketId === 'all'
    ? state.measurements
    : state.measurements.filter((m) => m.racket_id === Number(state.historyRacketId));

  // KPIs
  const selectedRacket = state.historyRacketId !== 'all'
    ? state.rackets.find((r) => r.id === Number(state.historyRacketId))
    : null;

  if (filtered.length > 0) {
    const latest = filtered[0]; // sorted DESC
    const oldest = filtered[filtered.length - 1];
    $('#kpi-latest').textContent = formatTension(latest.tension_lbs, latest.tension_kg);
    $('#kpi-latest-sub').textContent = `${latest.frequency_hz.toFixed(1)} Hz · ${formatShortDate(latest.measured_at)}`;

    const retention = latest.retention_percent;
    $('#kpi-retention').textContent = retention != null ? `${retention}%` : '—';
    const lost = state.unit === 'kg'
      ? (oldest.tension_kg - latest.tension_kg)
      : (oldest.tension_lbs - latest.tension_lbs);
    const deltaStr = `${lost >= 0 ? '-' : '+'}${Math.abs(lost).toFixed(1)} ${state.unit}`;
    $('#kpi-retention-sub').textContent = filtered.length > 1
      ? t('kpiFromFirst', { delta: deltaStr })
      : t('kpiBaselineEst');

    const hoursSpan = (latest.hours_played || 0) - (oldest.hours_played || 0);
    if (hoursSpan > 0.25 && filtered.length > 1) {
      const rate = lost / hoursSpan;
      $('#kpi-loss-rate').textContent = `${rate >= 0 ? '-' : '+'}${Math.abs(rate).toFixed(2)} ${state.unit}/h`;
      $('#kpi-loss-rate-sub').textContent = t('kpiAcrossHours', { hours: hoursSpan.toFixed(1) });
    } else {
      $('#kpi-loss-rate').textContent = '—';
      $('#kpi-loss-rate-sub').textContent = t('kpiLogHoursHint');
    }

    if (retention == null) {
      $('#kpi-status').textContent = t('statusFresh');
      $('#kpi-status-sub').textContent = t('statusBaselineSub');
    } else if (retention >= 92) {
      $('#kpi-status').textContent = t('statusFresh');
      $('#kpi-status-sub').textContent = t('statusFreshSub');
    } else if (retention >= 85) {
      $('#kpi-status').textContent = t('statusOptimal');
      $('#kpi-status-sub').textContent = t('statusOptimalSub');
    } else {
      $('#kpi-status').textContent = t('statusRestring');
      $('#kpi-status-sub').textContent = t('statusRestringSub');
    }
  } else {
    $('#kpi-latest').textContent = '—';
    $('#kpi-latest-sub').textContent = t('kpiNoData');
    $('#kpi-retention').textContent = '—';
    $('#kpi-retention-sub').textContent = t('kpiFreqRatio');
    $('#kpi-loss-rate').textContent = '—';
    $('#kpi-loss-rate-sub').textContent = t('kpiPerHour');
    $('#kpi-status').textContent = '—';
    $('#kpi-status-sub').textContent = t('kpiNoData');
  }

  // Chart (if "All Rackets" is selected, plot the racket with the most recent measurement or show note)
  let chartMeasurements = filtered;
  let chartTarget = selectedRacket?.target_tension_lbs ?? null;
  if (state.historyRacketId === 'all' && filtered.length > 0) {
    const primaryRacketId = filtered[0].racket_id;
    const primaryRacket = state.rackets.find((r) => r.id === primaryRacketId);
    chartMeasurements = filtered.filter((m) => m.racket_id === primaryRacketId);
    chartTarget = primaryRacket?.target_tension_lbs ?? null;
    $('#chart-caption').textContent = t('chartCaptionLatest', { name: primaryRacket?.name || '' });
  } else {
    $('#chart-caption').textContent = t('chartCaptionDefault');
  }

  renderTensionChart($('#tension-chart-container'), {
    measurements: chartMeasurements,
    unit: state.unit,
    xMode: state.historyXAxis,
    targetTensionLbs: chartTarget,
  });

  // Table
  $('#measurements-count-label').textContent = filtered.length === 1
    ? t('entryCountOne')
    : t('entriesCount', { count: filtered.length });
  const tbody = $('#measurements-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="10" class="muted-text">${escapeHtml(t('noMeasurementsFound'))}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((m) => {
    const isHybrid = m.cross_string_id && m.cross_string_id !== m.main_string_id;
    const stringText = isHybrid
      ? `${m.main_string_brand} ${m.main_string_model} / ${m.cross_string_brand} ${m.cross_string_model}`
      : `${m.main_string_brand} ${m.main_string_model}`;
    const retBadge = getRetentionBadge(m.retention_percent);
    const taps = Array.isArray(m.tap_measurements) ? m.tap_measurements : [];
    const tapsDetailHtml = taps.length > 0
      ? `
        <details class="taps-detail">
          <summary>${taps.length} ${escapeHtml(taps.length === 1 ? t('tapWord') : t('tapsWord'))}</summary>
          <ul class="taps-detail-list">
            ${taps.map((tapItem, idx) => `<li>#${idx + 1}: ${Number(tapItem.frequency_hz).toFixed(1)} Hz${Number(tapItem.snr_db) > 0 ? ` (${Number(tapItem.snr_db).toFixed(1)} dB)` : ''}</li>`).join('')}
          </ul>
        </details>
      `
      : '';
    return `
      <tr>
        <td>${escapeHtml(formatDateTime(m.measured_at))}</td>
        <td><strong>${escapeHtml(m.racket_name)}</strong></td>
        <td>${escapeHtml(stringText)}</td>
        <td class="num">
          <div>${m.frequency_hz.toFixed(1)}</div>
          ${tapsDetailHtml}
        </td>
        <td class="num">${m.frequency_std_hz != null ? `± ${Number(m.frequency_std_hz).toFixed(2)}` : '—'}</td>
        <td class="num"><strong>${escapeHtml(formatTension(m.tension_lbs, m.tension_kg))}</strong></td>
        <td class="num"><span class="${retBadge.cls}">${m.retention_percent != null ? `${m.retention_percent}%` : '—'}</span></td>
        <td class="num">${Number(m.hours_played || 0).toFixed(1)}h</td>
        <td>${escapeHtml(m.notes || '—')}</td>
        <td class="actions-col">
          <button type="button" class="btn btn-secondary btn-sm" data-delete-measurement="${m.id}">${escapeHtml(t('btnDelete'))}</button>
        </td>
      </tr>
    `;
  }).join('');
}

// ==================== RENDERING: RACKETS DATABASE VIEW ====================
function renderRacketsView() {
  const q = state.racketSearch.trim().toLowerCase();
  const filtered = state.rackets.filter((r) => {
    if (!q) return true;
    const hay = `${r.name} ${r.brand} ${r.model} ${r.main_string_brand || ''} ${r.main_string_model || ''} ${r.cross_string_model || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const grid = $('#rackets-grid');
  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="empty-state">
        <p>${escapeHtml(state.rackets.length === 0 ? t('noRacketsYet') : t('noRacketsMatch'))}</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map((r) => {
    const isHybrid = r.current_cross_string_id && r.current_cross_string_id !== r.current_main_string_id;
    const mainLabel = r.main_string_brand ? `${r.main_string_brand} ${r.main_string_model}` : t('unassigned');
    const crossLabel = r.cross_string_brand ? `${r.cross_string_brand} ${r.cross_string_model}` : mainLabel;
    const badge = getRetentionBadge(r.retention_percent);
    const latestStr = r.latest_measurement
      ? formatTension(r.latest_measurement.tension_lbs, r.latest_measurement.tension_kg)
      : t('notMeasured');
    const latestMeta = r.latest_measurement
      ? `${r.latest_measurement.frequency_hz.toFixed(1)} Hz · ${formatShortDate(r.latest_measurement.measured_at)}`
      : t('readingsCount', { count: r.measurement_count });

    return `
      <article class="racket-card">
        <div class="racket-card-head">
          <div>
            <h2>${escapeHtml(r.name)}</h2>
            <p class="racket-subtitle">${escapeHtml(r.brand)} ${escapeHtml(r.model)}</p>
          </div>
          <span class="${badge.cls}">${escapeHtml(badge.label)}</span>
        </div>

        <div class="racket-specs">
          <span class="chip">${r.head_size_sqin} in²</span>
          <span class="chip">${r.mains_count}×${r.crosses_count}</span>
          ${isHybrid ? `<span class="chip chip-hybrid">${escapeHtml(t('chipHybrid'))}</span>` : ''}
          ${Math.abs(r.calibration_factor - DEFAULT_CALIBRATION_FACTOR) > 0.001 ? `<span class="chip">${escapeHtml(t('specCalib'))} ${r.calibration_factor.toFixed(2)}×</span>` : ''}
        </div>

        <div class="racket-telemetry">
          <div>
            <div class="racket-tension-val">${escapeHtml(latestStr)}</div>
            <div class="muted-text">${escapeHtml(latestMeta)}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-measure-racket="${r.id}">${escapeHtml(t('navMeasure'))}</button>
        </div>

        <div class="racket-string-box">
          <div>${escapeHtml(t('labelMains'))}: <strong>${escapeHtml(mainLabel)}</strong></div>
          ${isHybrid ? `<div>${escapeHtml(t('labelCrosses'))}: <strong>${escapeHtml(crossLabel)}</strong></div>` : ''}
          <div>
            ${escapeHtml(t('labelTarget'))}: <strong>${r.target_tension_lbs ? formatTension(r.target_tension_lbs, null) : '—'}</strong>
            · ${escapeHtml(t('labelStrung'))}: <strong>${escapeHtml(r.strung_at || '—')}</strong>
          </div>
          ${r.notes ? `<div class="muted-text">${escapeHtml(r.notes)}</div>` : ''}
        </div>

        <div class="racket-card-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-restring-racket="${r.id}">${escapeHtml(t('btnLogRestring'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-track-racket="${r.id}">${escapeHtml(t('btnHistory'))} (${r.measurement_count})</button>
          <button type="button" class="btn btn-secondary btn-sm" data-edit-racket="${r.id}">${escapeHtml(t('btnEdit'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-delete-racket="${r.id}">${escapeHtml(t('btnDelete'))}</button>
        </div>
      </article>
    `;
  }).join('');
}

// ==================== RENDERING: STRINGS DATABASE VIEW ====================
function renderStringsView() {
  const q = state.stringSearch.trim().toLowerCase();
  const filtered = state.strings.filter((s) => {
    if (state.stringMaterial !== 'all' && s.material !== state.stringMaterial) return false;
    if (!q) return true;
    return `${s.brand} ${s.model} ${s.material} ${s.gauge_mm} ${s.gauge_label}`.toLowerCase().includes(q);
  });

  const tbody = $('#strings-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="muted-text">${escapeHtml(t('noStringsMatch'))}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((s) => `
    <tr>
      <td><strong>${escapeHtml(s.brand)}</strong></td>
      <td>
        <div>${escapeHtml(s.model)}</div>
        ${s.notes ? `<div class="hint">${escapeHtml(s.notes)}</div>` : ''}
      </td>
      <td><span class="chip">${escapeHtml(translateMaterial(s.material))}</span></td>
      <td class="num">${s.gauge_mm.toFixed(2)} mm${s.gauge_label ? ` (${escapeHtml(s.gauge_label)})` : ''}</td>
      <td class="num">${s.density_g_cm3.toFixed(2)}</td>
      <td class="num"><strong>${s.linear_density_g_m.toFixed(3)}</strong></td>
      <td class="num">${s.measurements_count || 0}</td>
      <td class="actions-col">
        <div class="table-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-edit-string="${s.id}">${escapeHtml(t('btnEdit'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-delete-string="${s.id}">${escapeHtml(t('btnDelete'))}</button>
        </div>
      </td>
    </tr>
  `).join('');
}

// ==================== DIALOG HELPERS ====================
function openConfirmDialog(title, message) {
  const dialog = $('#confirm-dialog');
  $('#confirm-dialog-title').textContent = title;
  $('#confirm-dialog-message').textContent = message;
  return new Promise((resolve) => {
    const onClose = () => {
      const confirmed = dialog.returnValue === 'confirm';
      dialog.returnValue = '';
      dialog.removeEventListener('close', onClose);
      resolve(confirmed);
    };
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

function populateRacketPresetDropdown() {
  const sel = $('#racket-preset');
  if (!sel) return;
  const groups = new Map();
  RACKET_CATALOG.forEach((item, index) => {
    if (!groups.has(item.brand)) groups.set(item.brand, []);
    groups.get(item.brand).push({ item, index });
  });

  const parts = [`<option value="">${escapeHtml(t('presetPlaceholder'))}</option>`];
  for (const [brand, entries] of groups.entries()) {
    parts.push(`<optgroup label="${escapeHtml(brand)}">`);
    for (const { item, index } of entries) {
      const label = `${item.brand} ${item.model} (${item.head_size_sqin} in², ${item.mains_count}×${item.crosses_count})`;
      parts.push(`<option value="${index}">${escapeHtml(label)}</option>`);
    }
    parts.push('</optgroup>');
  }
  sel.innerHTML = parts.join('');
}

function openRacketDialog(racket = null) {
  const dialog = $('#racket-dialog');
  const form = $('#racket-form');
  form.reset();
  $('#racket-form-error').hidden = true;
  populateRacketPresetDropdown();
  $('#racket-name').dataset.autoFilled = '';
  $('#racket-notes').dataset.autoFilled = '';

  $('#racket-main-string').innerHTML = `<option value="">— ${escapeHtml(t('unassigned'))} —</option>${buildStringOptionsHtml(racket?.current_main_string_id, false)}`;
  $('#racket-cross-string').innerHTML = `<option value="">${escapeHtml(t('sameAsMain'))}</option>${buildStringOptionsHtml(racket?.current_cross_string_id, false)}`;

  if (racket) {
    $('#racket-dialog-title').textContent = t('dlgEditRacket');
    $('#racket-id').value = String(racket.id);
    $('#racket-name').value = racket.name;
    $('#racket-brand').value = racket.brand;
    $('#racket-model').value = racket.model;
    $('#racket-head-size').value = String(racket.head_size_sqin);
    $('#racket-mains').value = String(racket.mains_count);
    $('#racket-crosses').value = String(racket.crosses_count);
    $('#racket-aspect-ratio').value = String(racket.aspect_ratio ?? 1.33);
    $('#racket-main-string').value = racket.current_main_string_id ? String(racket.current_main_string_id) : '';
    $('#racket-cross-string').value = racket.current_cross_string_id ? String(racket.current_cross_string_id) : '';
    $('#racket-target-tension').value = racket.target_tension_lbs != null ? String(racket.target_tension_lbs) : '';
    $('#racket-strung-at').value = racket.strung_at || '';
    $('#racket-calibration').value = String(racket.calibration_factor ?? DEFAULT_CALIBRATION_FACTOR);
    $('#racket-notes').value = racket.notes || '';
  } else {
    $('#racket-dialog-title').textContent = t('dlgAddRacket');
    $('#racket-id').value = '';
    $('#racket-head-size').value = '98';
    $('#racket-mains').value = '16';
    $('#racket-crosses').value = '19';
    $('#racket-aspect-ratio').value = '1.33';
    $('#racket-calibration').value = DEFAULT_CALIBRATION_FACTOR.toFixed(2);
    $('#racket-strung-at').value = todayIsoDate();
    if (state.strings[0]) {
      $('#racket-main-string').value = String(state.strings[0].id);
    }
  }
  dialog.showModal();
}

function openRestringDialog(racket) {
  const dialog = $('#restring-dialog');
  $('#restring-form-error').hidden = true;
  $('#restring-racket-id').value = String(racket.id);
  $('#restring-racket-label').textContent = `Logging fresh string job for ${racket.name} (${racket.brand} ${racket.model}).`;
  $('#restring-main-string').innerHTML = buildStringOptionsHtml(racket.current_main_string_id || state.strings[0]?.id, false);
  $('#restring-cross-string').innerHTML = buildStringOptionsHtml(racket.current_cross_string_id || racket.current_main_string_id || state.strings[0]?.id, false);
  $('#restring-target').value = racket.target_tension_lbs != null ? String(racket.target_tension_lbs) : '52';
  $('#restring-date').value = todayIsoDate();
  dialog.showModal();
}

function syncStringLinearDensityPreview() {
  if ($('#string-manual-linear').checked) return;
  const gauge = Number($('#string-gauge-mm').value);
  const density = Number($('#string-density').value);
  if (gauge > 0 && density > 0) {
    $('#string-linear-density').value = calculateLinearDensity(gauge, density).toFixed(3);
  }
}

function openStringDialog(str = null) {
  const dialog = $('#string-dialog');
  const form = $('#string-form');
  form.reset();
  $('#string-form-error').hidden = true;

  if (str) {
    $('#string-dialog-title').textContent = t('dlgEditString');
    $('#string-id').value = String(str.id);
    $('#string-brand').value = str.brand;
    $('#string-model').value = str.model;
    $('#string-material').value = str.material;
    $('#string-gauge-mm').value = String(str.gauge_mm);
    $('#string-gauge-label').value = str.gauge_label || '';
    $('#string-density').value = String(str.density_g_cm3);
    $('#string-linear-density').value = Number(str.linear_density_g_m).toFixed(3);
    $('#string-notes').value = str.notes || '';
    const autoVal = calculateLinearDensity(str.gauge_mm, str.density_g_cm3);
    const isManual = Math.abs(autoVal - str.linear_density_g_m) > 0.015;
    $('#string-manual-linear').checked = isManual;
    $('#string-linear-density').readOnly = !isManual;
  } else {
    $('#string-dialog-title').textContent = t('dlgAddString');
    $('#string-id').value = '';
    $('#string-material').value = 'Polyester';
    $('#string-gauge-mm').value = '1.25';
    $('#string-density').value = String(MATERIAL_DENSITIES.Polyester);
    $('#string-manual-linear').checked = false;
    $('#string-linear-density').readOnly = true;
    syncStringLinearDensityPreview();
  }
  dialog.showModal();
}

function updateCalibratePreview() {
  const ctx = getActivePhysicsContext();
  const freq = Number($('#calibrate-freq').value);
  const known = Number($('#calibrate-known-lbs').value);
  const preview = $('#calibrate-preview');
  if (!ctx || !freq || !known) {
    preview.textContent = '';
    return;
  }
  try {
    const factor = calculateCalibrationFactor({
      knownTensionLbs: known,
      frequencyHz: freq,
      headSizeSqIn: ctx.racket.head_size_sqin,
      mainsCount: ctx.racket.mains_count,
      crossesCount: ctx.racket.crosses_count,
      mainLinearDensityGM: ctx.mainStr.linear_density_g_m,
      crossLinearDensityGM: ctx.crossStr.linear_density_g_m,
      aspectRatio: ctx.racket.aspect_ratio,
    });
    preview.textContent = `New calibration factor will be ${factor.toFixed(3)}× (currently ${ctx.racket.calibration_factor.toFixed(3)}×).`;
  } catch (err) {
    preview.textContent = err.message;
  }
}

function openCalibrateDialog() {
  const ctx = getActivePhysicsContext();
  if (!ctx) {
    showToast('Select a racket and string before calibrating.', true);
    return;
  }
  const agg = aggregateTaps(state.taps);
  $('#calibrate-form-error').hidden = true;
  $('#calibrate-racket-desc').textContent = `Calibrating ${ctx.racket.name} (${ctx.mainStr.brand} ${ctx.mainStr.model}). Enter a freshly measured tap frequency and its known tension.`;
  $('#calibrate-freq').value = agg ? agg.frequencyHz.toFixed(1) : (getExpectedHzForCurrentSetup()?.toFixed(1) || '580');
  $('#calibrate-known-lbs').value = ctx.racket.target_tension_lbs ? String(ctx.racket.target_tension_lbs) : '52';
  updateCalibratePreview();
  $('#calibrate-dialog').showModal();
}

// ==================== EVENT WIRING ====================
function setupDialogClosedByFallback() {
  // Progressive enhancement fallback for Safari where closedby="any" is unsupported
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of $$('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dialog); });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e, dialog)) dialog.close();
      });
    }
  }

  $$('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.closeDialog);
      if (dlg?.open) dlg.close();
    });
  });
}

function wireEvents() {
  setupDialogClosedByFallback();

  // Navigation tabs
  $$('.nav-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchView(tab.dataset.view));
  });

  // Unit toggle
  const initUnitInput = $(`input[name="unit"][value="${state.unit}"]`);
  if (initUnitInput) initUnitInput.checked = true;
  $$('input[name="unit"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.unit = e.target.value;
      localStorage.setItem('sp_unit', state.unit);
      renderSpecStrip();
      renderMeasureReadout();
      renderHistoryView();
      renderRacketsView();
    });
  });

  // Measure selectors
  $('#measure-racket').addEventListener('change', (e) => {
    state.selectedRacketId = Number(e.target.value) || null;
    syncStringsFromSelectedRacket();
    state.taps = [];
    renderMeasureSelectors();
    renderMeasureReadout();
    renderSpectrum();
  });

  $('#measure-main-string').addEventListener('change', (e) => {
    state.selectedMainStringId = Number(e.target.value) || null;
    renderSpecStrip();
    renderMeasureReadout();
    renderSpectrum();
  });

  $('#measure-cross-string').addEventListener('change', (e) => {
    state.selectedCrossStringId = Number(e.target.value) || null;
    renderSpecStrip();
    renderMeasureReadout();
    renderSpectrum();
  });

  // Microphone toggle
  $('#btn-toggle-mic').addEventListener('click', async () => {
    if (state.micRunning) {
      meter.stop();
    } else {
      try {
        await meter.start();
      } catch {
        // Error already toasted in meter callback
      }
    }
  });

  // Sensitivity & Search band controls
  $('#mic-sensitivity').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    $('#mic-sensitivity-val').textContent = `${val}%`;
    meter.setSensitivity(val / 100);
  });

  const updateBand = () => {
    const minVal = Number($('#band-min-hz').value) || 300;
    const maxVal = Number($('#band-max-hz').value) || 900;
    if (maxVal > minVal + 40) {
      state.bandMinHz = minVal;
      state.bandMaxHz = maxVal;
      meter.setSearchBand(minVal, maxVal);
      renderSpectrum();
    }
  };
  $('#band-min-hz').addEventListener('change', updateBand);
  $('#band-max-hz').addEventListener('change', updateBand);

  // Simulate realistic ping
  $('#btn-simulate-tap').addEventListener('click', () => {
    const targetHz = getExpectedHzForCurrentSetup() || 585;
    try {
      const result = synthesizeAndAnalyzeTap(targetHz, state.bandMinHz, state.bandMaxHz, true);
      state.lastSpectrum = {
        magDb: result.magDb,
        sampleRate: result.sampleRate,
        fftSize: result.fftSize,
      };
      addCapturedTap({
        frequencyHz: result.frequencyHz,
        snrDb: result.snrDb,
        source: 'simulated',
      });
      showToast(`Simulated tap analyzed: ${result.frequencyHz.toFixed(1)} Hz`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Audio file upload
  $('#audio-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const result = await analyzeAudioFile(file, state.bandMinHz, state.bandMaxHz);
      state.lastSpectrum = {
        magDb: result.magDb,
        sampleRate: result.sampleRate,
        fftSize: result.fftSize,
      };
      addCapturedTap({
        frequencyHz: result.frequencyHz,
        snrDb: result.snrDb,
        source: 'audio_file',
      });
      showToast(`Audio file analyzed: ${result.frequencyHz.toFixed(1)} Hz (SNR ${result.snrDb.toFixed(0)} dB)`);
    } catch (err) {
      showToast(err.message || 'Could not analyze audio file.', true);
    }
  });

  // Manual frequency entry
  $('#btn-add-manual-tap').addEventListener('click', () => {
    const input = $('#manual-freq-input');
    const val = Number(input.value);
    if (!Number.isFinite(val) || val < 150 || val > 1500) {
      showToast('Enter a valid frequency between 150 Hz and 1500 Hz.', true);
      input.focus();
      return;
    }
    addCapturedTap({ frequencyHz: val, snrDb: 0, source: 'manual' });
    input.value = '';
  });

  // Remove / clear taps
  $('#taps-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-tap]');
    if (!btn) return;
    const idx = Number(btn.dataset.removeTap);
    state.taps.splice(idx, 1);
    renderMeasureReadout();
    renderSpectrum();
  });

  $('#btn-clear-taps').addEventListener('click', () => {
    state.taps = [];
    renderMeasureReadout();
    renderSpectrum();
  });

  // Save measurement form
  $('#save-measurement-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#save-form-error');
    errEl.hidden = true;

    const agg = aggregateTaps(state.taps);
    const ctx = getActivePhysicsContext();
    if (!ctx) {
      errEl.textContent = 'Please select a racket and main string first.';
      errEl.hidden = false;
      return;
    }
    if (!agg) {
      errEl.textContent = 'Capture at least one tap (via microphone, audio file, test tap, or manual Hz) before saving.';
      errEl.hidden = false;
      return;
    }

    const btn = $('#btn-save-measurement');
    btn.disabled = true;
    try {
      const saved = await api.createMeasurement({
        racket_id: ctx.racket.id,
        main_string_id: ctx.mainStr.id,
        cross_string_id: ctx.crossStr.id,
        frequency_hz: agg.frequencyHz,
        frequency_std_hz: agg.stdHz,
        tap_frequencies: state.taps.map((t) => t.frequencyHz),
        tap_measurements: agg.tapMeasurements,
        hours_played: Number($('#measure-hours').value || 0),
        confidence_db: agg.snrDb,
        source: agg.source,
        notes: $('#measure-notes').value.trim(),
      });
      state.taps = [];
      $('#measure-notes').value = '';
      await refreshAllData();
      showToast(`Saved: ${formatTension(saved.tension_lbs, saved.tension_kg)} (${saved.frequency_hz.toFixed(1)} Hz)`);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // History view controls
  $('#history-racket-filter').addEventListener('change', (e) => {
    state.historyRacketId = e.target.value;
    renderHistoryView();
  });

  $$('input[name="x_axis"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      state.historyXAxis = e.target.value;
      renderHistoryView();
    });
  });

  $('#measurements-tbody').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete-measurement]');
    if (!btn) return;
    const id = Number(btn.dataset.deleteMeasurement);
    const ok = await openConfirmDialog('Delete measurement?', 'This tension reading will be permanently removed from the database.');
    if (!ok) return;
    try {
      await api.deleteMeasurement(id);
      await refreshAllData();
      showToast('Measurement deleted.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Rackets view controls
  $('#btn-add-racket').addEventListener('click', () => openRacketDialog(null));
  $('#rackets-search').addEventListener('input', (e) => {
    state.racketSearch = e.target.value;
    renderRacketsView();
  });

  $('#rackets-grid').addEventListener('click', async (e) => {
    const measureBtn = e.target.closest('[data-measure-racket]');
    if (measureBtn) {
      state.selectedRacketId = Number(measureBtn.dataset.measureRacket);
      syncStringsFromSelectedRacket();
      state.taps = [];
      renderMeasureSelectors();
      renderMeasureReadout();
      switchView('measure');
      return;
    }

    const trackBtn = e.target.closest('[data-track-racket]');
    if (trackBtn) {
      state.historyRacketId = String(trackBtn.dataset.trackRacket);
      switchView('history');
      return;
    }

    const restringBtn = e.target.closest('[data-restring-racket]');
    if (restringBtn) {
      const racket = state.rackets.find((r) => r.id === Number(restringBtn.dataset.restringRacket));
      if (racket) openRestringDialog(racket);
      return;
    }

    const editBtn = e.target.closest('[data-edit-racket]');
    if (editBtn) {
      const racket = state.rackets.find((r) => r.id === Number(editBtn.dataset.editRacket));
      if (racket) openRacketDialog(racket);
      return;
    }

    const deleteBtn = e.target.closest('[data-delete-racket]');
    if (deleteBtn) {
      const racket = state.rackets.find((r) => r.id === Number(deleteBtn.dataset.deleteRacket));
      if (!racket) return;
      const ok = await openConfirmDialog(
        `Delete "${racket.name}"?`,
        `This removes the racket and all ${racket.measurement_count} associated tension measurement(s).`
      );
      if (!ok) return;
      try {
        await api.deleteRacket(racket.id);
        await refreshAllData();
        showToast(`Deleted racket "${racket.name}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // Racket preset selector (60+ Tennis Warehouse 2023–2026 models with model years)
  $('#racket-preset').addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === '') return;
    const item = RACKET_CATALOG[Number(val)];
    if (!item) return;
    const nameEl = $('#racket-name');
    if (!nameEl.value.trim() || nameEl.dataset.autoFilled === '1') {
      nameEl.value = `${item.brand} ${item.model}`;
      nameEl.dataset.autoFilled = '1';
    }
    $('#racket-brand').value = item.brand;
    $('#racket-model').value = item.model;
    $('#racket-head-size').value = String(item.head_size_sqin);
    $('#racket-mains').value = String(item.mains_count);
    $('#racket-crosses').value = String(item.crosses_count);
    $('#racket-aspect-ratio').value = String(item.aspect_ratio ?? 1.33);
    const notesEl = $('#racket-notes');
    if (!notesEl.value.trim() || notesEl.dataset.autoFilled === '1') {
      notesEl.value = item.notes || '';
      notesEl.dataset.autoFilled = '1';
    }
  });
  $('#racket-name').addEventListener('input', (e) => { e.target.dataset.autoFilled = ''; });
  $('#racket-notes').addEventListener('input', (e) => { e.target.dataset.autoFilled = ''; });

  // Racket form submit
  $('#racket-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#racket-form-error');
    errEl.hidden = true;
    const id = $('#racket-id').value;
    const mainStrId = $('#racket-main-string').value;
    const crossStrId = $('#racket-cross-string').value;

    const payload = {
      name: $('#racket-name').value.trim(),
      brand: $('#racket-brand').value.trim(),
      model: $('#racket-model').value.trim(),
      head_size_sqin: Number($('#racket-head-size').value),
      mains_count: Number($('#racket-mains').value),
      crosses_count: Number($('#racket-crosses').value),
      aspect_ratio: Number($('#racket-aspect-ratio').value || 1.33),
      current_main_string_id: mainStrId ? Number(mainStrId) : null,
      current_cross_string_id: crossStrId ? Number(crossStrId) : (mainStrId ? Number(mainStrId) : null),
      target_tension_lbs: $('#racket-target-tension').value !== '' ? Number($('#racket-target-tension').value) : null,
      strung_at: $('#racket-strung-at').value || null,
      calibration_factor: Number($('#racket-calibration').value || DEFAULT_CALIBRATION_FACTOR),
      notes: $('#racket-notes').value.trim(),
    };

    const btn = $('#btn-submit-racket');
    btn.disabled = true;
    try {
      if (id) {
        await api.updateRacket(Number(id), payload);
        showToast(`Updated "${payload.name}".`);
      } else {
        const created = await api.createRacket(payload);
        state.selectedRacketId = created.id;
        showToast(`Added racket "${created.name}".`);
      }
      $('#racket-dialog').close();
      await refreshAllData();
      syncStringsFromSelectedRacket();
      renderMeasureSelectors();
      renderMeasureReadout();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // Restring form submit
  $('#restring-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#restring-form-error');
    errEl.hidden = true;
    const id = Number($('#restring-racket-id').value);
    const payload = {
      current_main_string_id: Number($('#restring-main-string').value),
      current_cross_string_id: Number($('#restring-cross-string').value),
      target_tension_lbs: $('#restring-target').value !== '' ? Number($('#restring-target').value) : null,
      strung_at: $('#restring-date').value,
    };
    try {
      await api.updateRacket(id, payload);
      $('#restring-dialog').close();
      await refreshAllData();
      if (Number(state.selectedRacketId) === id) {
        syncStringsFromSelectedRacket();
        renderMeasureSelectors();
        renderMeasureReadout();
      }
      showToast('Fresh string job logged.');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  // Strings view controls
  $('#btn-add-string').addEventListener('click', () => openStringDialog(null));
  $('#strings-search').addEventListener('input', (e) => {
    state.stringSearch = e.target.value;
    renderStringsView();
  });

  $('#strings-material-filter').addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    state.stringMaterial = pill.dataset.material;
    $$('#strings-material-filter .pill').forEach((p) => p.classList.toggle('is-active', p === pill));
    renderStringsView();
  });

  $('#strings-tbody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-string]');
    if (editBtn) {
      const str = getStringById(editBtn.dataset.editString);
      if (str) openStringDialog(str);
      return;
    }
    const deleteBtn = e.target.closest('[data-delete-string]');
    if (deleteBtn) {
      const str = getStringById(deleteBtn.dataset.deleteString);
      if (!str) return;
      const ok = await openConfirmDialog(
        `Delete "${str.brand} ${str.model}"?`,
        'Strings referenced by saved measurements cannot be deleted until those measurements are removed.'
      );
      if (!ok) return;
      try {
        await api.deleteString(str.id);
        await refreshAllData();
        showToast(`Deleted "${str.brand} ${str.model}".`);
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });

  // String form reactive density calculation
  $('#string-material').addEventListener('change', (e) => {
    const def = MATERIAL_DENSITIES[e.target.value];
    if (def) {
      $('#string-density').value = String(def);
      syncStringLinearDensityPreview();
    }
  });
  $('#string-gauge-mm').addEventListener('input', syncStringLinearDensityPreview);
  $('#string-density').addEventListener('input', syncStringLinearDensityPreview);
  $('#string-manual-linear').addEventListener('change', (e) => {
    $('#string-linear-density').readOnly = !e.target.checked;
    if (!e.target.checked) syncStringLinearDensityPreview();
  });

  $('#string-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#string-form-error');
    errEl.hidden = true;
    const id = $('#string-id').value;
    const payload = {
      brand: $('#string-brand').value.trim(),
      model: $('#string-model').value.trim(),
      material: $('#string-material').value,
      gauge_mm: Number($('#string-gauge-mm').value),
      gauge_label: $('#string-gauge-label').value.trim(),
      density_g_cm3: Number($('#string-density').value),
      linear_density_g_m: Number($('#string-linear-density').value),
      notes: $('#string-notes').value.trim(),
    };
    const btn = $('#btn-submit-string');
    btn.disabled = true;
    try {
      if (id) {
        await api.updateString(Number(id), payload);
        showToast(`Updated string "${payload.brand} ${payload.model}".`);
      } else {
        await api.createString(payload);
        showToast(`Added string "${payload.brand} ${payload.model}".`);
      }
      $('#string-dialog').close();
      await refreshAllData();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // Calibrate dialog
  $('#btn-open-calibrate').addEventListener('click', openCalibrateDialog);
  $('#calibrate-freq').addEventListener('input', updateCalibratePreview);
  $('#calibrate-known-lbs').addEventListener('input', updateCalibratePreview);

  $('#btn-reset-calibration').addEventListener('click', async () => {
    const ctx = getActivePhysicsContext();
    if (!ctx) return;
    try {
      await api.updateRacket(ctx.racket.id, { calibration_factor: DEFAULT_CALIBRATION_FACTOR });
      $('#calibrate-dialog').close();
      await refreshAllData();
      showToast(`Reset calibration for ${ctx.racket.name} to ${DEFAULT_CALIBRATION_FACTOR.toFixed(2)}×.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('#calibrate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('#calibrate-form-error');
    errEl.hidden = true;
    const ctx = getActivePhysicsContext();
    if (!ctx) return;
    try {
      const res = await api.calibrateRacket(ctx.racket.id, {
        frequency_hz: Number($('#calibrate-freq').value),
        known_tension_lbs: Number($('#calibrate-known-lbs').value),
        main_string_id: ctx.mainStr.id,
        cross_string_id: ctx.crossStr.id,
      });
      $('#calibrate-dialog').close();
      await refreshAllData();
      showToast(`Calibrated ${ctx.racket.name} to ${res.calibration_factor.toFixed(3)}×.`);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  // Redraw spectrum canvas on resize
  window.addEventListener('resize', () => {
    if (state.view === 'measure') renderSpectrum();
  });

  // Client/server CSV export
  $('#btn-export-csv').addEventListener('click', async () => {
    try {
      const csv = await api.exportMeasurementsCsv(state.historyRacketId);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tennis-tension-measurements.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err.message || 'CSV export failed.', true);
    }
  });

  // Google Drive Cloud Sync & Backup dialog
  wireCloudSyncEvents();
}

// ==================== GOOGLE DRIVE CLOUD SYNC UI ====================
function renderCloudStatus() {
  const status = api.getCloudStatus();
  const pill = $('#btn-open-cloud');
  const label = $('#cloud-pill-label');

  pill.classList.remove('is-connected', 'is-syncing', 'is-error');
  if (status.syncState.status === 'syncing') {
    pill.classList.add('is-syncing');
    label.textContent = t('cloudSyncing');
  } else if (status.syncState.status === 'error') {
    pill.classList.add('is-error');
    label.textContent = t('cloudError');
  } else if (status.signedIn && status.mode === 'gdrive') {
    pill.classList.add('is-connected');
    label.textContent = `Drive: ${status.folder.name}`;
  } else if (status.mode === 'server') {
    label.textContent = t('cloudSqliteDrive');
  } else {
    label.textContent = t('cloudDrive');
  }

  const modeLabels = {
    server: t('storageServer'),
    browser: t('storageBrowser'),
    gdrive: t('storageGdrive'),
  };
  $('#cloud-mode-label').textContent = modeLabels[status.mode] || status.mode;
  $('#cloud-user-label').textContent = status.signedIn && status.user
    ? `${status.user.name}${status.user.email && status.user.email !== status.user.name ? ` (${status.user.email})` : ''}`
    : t('notSignedIn');
  $('#cloud-folder-label').textContent = status.folder.name || 'tennis_string_tension';
  $('#cloud-synced-label').textContent = status.folder.lastSyncedAt ? formatDateTime(status.folder.lastSyncedAt) : '—';

  const linkRow = $('#cloud-folder-link-row');
  if (status.signedIn && status.folder.url) {
    $('#cloud-folder-link').setAttribute('href', status.folder.url);
    linkRow.hidden = false;
  } else {
    linkRow.hidden = true;
  }

  $('#cloud-signed-out-section').hidden = status.signedIn;
  $('#cloud-signed-in-section').hidden = !status.signedIn;
}

async function populateDriveFoldersList() {
  const sel = $('#cloud-folders-select');
  sel.innerHTML = '<option value="">Loading folders…</option>';
  try {
    const folders = await api.drive.listAccessibleFolders();
    const activeId = api.drive.getFolderInfo().id;
    if (folders.length === 0) {
      sel.innerHTML = '<option value="">No accessible Drive folders found</option>';
      return;
    }
    sel.innerHTML = folders.map((f) => {
      const selected = f.id === activeId ? ' selected' : '';
      const mod = f.modifiedTime ? ` (${formatShortDate(f.modifiedTime)})` : '';
      return `<option value="${escapeHtml(f.id)}"${selected}>${escapeHtml(f.name)}${escapeHtml(mod)}</option>`;
    }).join('');
  } catch (err) {
    sel.innerHTML = `<option value="">${escapeHtml(err.message)}</option>`;
  }
}

function wireCloudSyncEvents() {
  api.onSyncChange(() => renderCloudStatus());

  $('#btn-open-cloud').addEventListener('click', async () => {
    $('#cloud-error').hidden = true;
    const status = api.getCloudStatus();
    const hasDefaultClientId = Boolean(DEFAULT_GOOGLE_CLIENT_ID);
    const detailsEl = $('#cloud-client-id-details');
    detailsEl.hidden = hasDefaultClientId;
    detailsEl.open = !status.clientId;
    $('#cloud-client-id').value = hasDefaultClientId ? '' : (status.clientId || '');
    $('#cloud-folder-name-init').value = status.folder.name || 'tennis_string_tension';
    renderCloudStatus();
    $('#cloud-dialog').showModal();
    if (status.signedIn) {
      await populateDriveFoldersList();
    }
  });

  $('#btn-google-signin').addEventListener('click', async () => {
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    const btn = $('#btn-google-signin');
    const customClientId = $('#cloud-client-id-details').hidden ? undefined : $('#cloud-client-id').value.trim();
    const folderName = $('#cloud-folder-name-init').value.trim() || 'tennis_string_tension';
    btn.disabled = true;
    try {
      const res = await api.connectGoogleDrive({ clientId: customClientId, folderName });
      await refreshAllData();
      renderCloudStatus();
      await populateDriveFoldersList();
      showToast(
        res.action === 'loaded'
          ? `Signed in and loaded saved data from Google Drive "${res.folder.name}".`
          : `Signed in and saved database to Google Drive "${res.folder.name}".`
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
      if (!api.drive.getClientId()) {
        $('#cloud-client-id-details').open = true;
      }
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-cloud-push').addEventListener('click', async () => {
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    try {
      await api.pushToGoogleDrive();
      renderCloudStatus();
      showToast('Saved rackets, strings, and measurements to Google Drive.');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  $('#btn-cloud-pull').addEventListener('click', async () => {
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    try {
      await api.pullFromGoogleDrive();
      await refreshAllData();
      renderCloudStatus();
      showToast('Reloaded data from Google Drive.');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  $('#btn-google-signout').addEventListener('click', async () => {
    api.disconnectGoogleDrive();
    await refreshAllData();
    renderCloudStatus();
    showToast('Signed out of Google Drive.');
  });

  $('#btn-refresh-folders').addEventListener('click', () => populateDriveFoldersList());

  $('#btn-use-selected-folder').addEventListener('click', async () => {
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    const folderId = $('#cloud-folders-select').value;
    if (!folderId) {
      errEl.textContent = 'Select a folder first.';
      errEl.hidden = false;
      return;
    }
    try {
      const res = await api.pointGoogleDriveFolder(folderId);
      await refreshAllData();
      renderCloudStatus();
      showToast(
        res.action === 'loaded'
          ? `Switched to "${res.folder.name}" and loaded saved data.`
          : `Switched to "${res.folder.name}" and initialized files.`
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  $('#btn-point-folder').addEventListener('click', async () => {
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    const inputVal = $('#cloud-folder-url').value.trim();
    if (!inputVal) {
      errEl.textContent = 'Paste a Google Drive folder URL or folder ID.';
      errEl.hidden = false;
      return;
    }
    try {
      const res = await api.pointGoogleDriveFolder(inputVal);
      $('#cloud-folder-url').value = '';
      await refreshAllData();
      renderCloudStatus();
      await populateDriveFoldersList();
      showToast(
        res.action === 'loaded'
          ? `Pointed to "${res.folder.name}" and loaded saved data.`
          : `Pointed to "${res.folder.name}" and saved current data.`
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });

  // Portable JSON Backup & Import
  $('#btn-export-json').addEventListener('click', async () => {
    try {
      const snapshot = await api.getCurrentSnapshot();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tennis_string_tension_backup_${todayIsoDate()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Downloaded full JSON backup.');
    } catch (err) {
      showToast(err.message || 'JSON backup failed.', true);
    }
  });

  $('#json-import-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const errEl = $('#cloud-error');
    errEl.hidden = true;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await api.importLocalSnapshot(parsed);
      await refreshAllData();
      renderCloudStatus();
      showToast(`Imported ${parsed.rackets?.length || 0} rackets, ${parsed.strings?.length || 0} strings, ${parsed.measurements?.length || 0} measurements.`);
    } catch (err) {
      errEl.textContent = err.message || 'Invalid JSON backup file.';
      errEl.hidden = false;
    }
  });
}

// ==================== BOOTSTRAP ====================
function wireLanguagePicker() {
  const langSelect = $('#lang-select');
  if (!langSelect) return;
  langSelect.value = getLanguage();
  applyDomTranslations();

  langSelect.addEventListener('change', (e) => {
    setLanguage(e.target.value);
    applyDomTranslations();
    renderCloudStatus();
    renderMeasureSelectors();
    renderMeasureReadout();
    renderSpectrum();
    renderHistoryView();
    renderRacketsView();
    renderStringsView();
    if (!state.micRunning) {
      $('#btn-toggle-mic-label').textContent = t('btnStartMic');
      $('#mic-status-text').textContent = t('micIdle');
    } else {
      $('#btn-toggle-mic-label').textContent = t('btnStopMic');
    }
  });
}

async function init() {
  wireLanguagePicker();
  wireEvents();
  meter.setSensitivity(Number($('#mic-sensitivity').value) / 100);
  try {
    await api.init();
    renderCloudStatus();
    await refreshAllData();
    renderSpectrum();
  } catch (err) {
    showToast(`Failed to initialize database: ${err.message}`, true);
  }
}

init();
