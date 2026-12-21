import { t } from './i18n.js';

/**
 * Interactive responsive SVG tension-tracking chart.
 * Zero external dependencies, crisp scaling, hover/focus tooltips, and target/restring markers.
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatShortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatFullDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function renderTensionChart(container, {
  measurements,
  unit = 'lbs',
  xMode = 'date', // 'date' | 'hours'
  targetTensionLbs = null,
}) {
  if (!container) return;

  if (!measurements || measurements.length === 0) {
    container.innerHTML = `
      <div class="chart-empty">
        <p>${escapeHtml(t('chartEmpty'))}</p>
      </div>
    `;
    return;
  }

  // Sort ascending by date / id
  const points = [...measurements].sort((a, b) => {
    if (xMode === 'hours') {
      return (a.hours_played - b.hours_played) || (new Date(a.measured_at) - new Date(b.measured_at));
    }
    return new Date(a.measured_at) - new Date(b.measured_at) || a.id - b.id;
  });

  const getVal = (m) => (unit === 'kg' ? Number(m.tension_kg) : Number(m.tension_lbs));
  const convertLbs = (lbs) => (unit === 'kg' ? Number((lbs * 0.45359237).toFixed(2)) : Number(lbs));

  const values = points.map(getVal);
  const targetVal = targetTensionLbs ? convertLbs(targetTensionLbs) : null;
  const baselineVal = values[0];
  const restringThreshold = baselineVal ? Number((baselineVal * 0.85).toFixed(2)) : null;

  let minY = Math.min(...values, restringThreshold ?? Infinity);
  let maxY = Math.max(...values);
  // Keep target line in scale only if reasonably close to dynamic measurements
  if (targetVal !== null && targetVal <= maxY * 1.45) {
    maxY = Math.max(maxY, targetVal);
  }
  const yPad = Math.max(2, (maxY - minY) * 0.18);
  minY = Math.max(0, Math.floor(minY - yPad));
  maxY = Math.ceil(maxY + yPad);
  if (maxY <= minY) maxY = minY + 5;

  const width = 760;
  const height = 280;
  const pad = { top: 24, right: 24, bottom: 44, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const getXRaw = (m, idx) => {
    if (xMode === 'hours') return Number(m.hours_played || 0);
    const t = new Date(m.measured_at).getTime();
    return Number.isNaN(t) ? idx : t;
  };

  const xRawVals = points.map(getXRaw);
  let minX = Math.min(...xRawVals);
  let maxX = Math.max(...xRawVals);
  if (maxX === minX) {
    minX -= 1;
    maxX += 1;
  }

  const mapX = (raw) => pad.left + ((raw - minX) / (maxX - minX)) * plotW;
  const mapY = (val) => pad.top + plotH - ((val - minY) / (maxY - minY)) * plotH;

  const coords = points.map((m, idx) => ({
    m,
    val: getVal(m),
    x: mapX(xRawVals[idx]),
    y: mapY(getVal(m)),
  }));

  // Build SVG polyline & gradient area path
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = coords.length > 1
    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(pad.top + plotH).toFixed(1)} Z`
    : '';

  // Y-axis ticks (5 ticks)
  const yTicks = [];
  for (let i = 0; i <= 4; i++) {
    const val = minY + ((maxY - minY) * i) / 4;
    yTicks.push({ val, y: mapY(val) });
  }

  // X-axis ticks (up to 6 ticks)
  const xTicks = [];
  const tickCount = Math.min(6, Math.max(2, points.length));
  for (let i = 0; i < tickCount; i++) {
    const frac = tickCount === 1 ? 0.5 : i / (tickCount - 1);
    const raw = minX + (maxX - minX) * frac;
    const label = xMode === 'hours' ? `${raw.toFixed(1)}h` : formatShortDate(new Date(raw).toISOString());
    xTicks.push({ x: mapX(raw), label });
  }

  const restringY = restringThreshold !== null ? mapY(restringThreshold) : null;
  const showTarget = targetVal !== null && targetVal <= maxY && targetVal >= minY;
  const targetY = showTarget ? mapY(targetVal) : null;

  container.innerHTML = `
    <div class="chart-wrap">
      <svg class="tension-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="String tension history chart in ${unit}">
        <defs>
          <linearGradient id="tensionAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#165b44" stop-opacity="0.26" />
            <stop offset="100%" stop-color="#165b44" stop-opacity="0.01" />
          </linearGradient>
        </defs>

        <!-- Horizontal grid lines -->
        ${yTicks.map((t) => `
          <line x1="${pad.left}" y1="${t.y.toFixed(1)}" x2="${width - pad.right}" y2="${t.y.toFixed(1)}" stroke="#e3e8e5" stroke-width="1" />
          <text x="${pad.left - 10}" y="${(t.y + 4).toFixed(1)}" text-anchor="end" fill="#52645e" font-size="11" font-family="ui-monospace, SFMono-Regular, monospace">${t.val.toFixed(1)}</text>
        `).join('')}

        <!-- X-axis ticks -->
        ${xTicks.map((t) => `
          <text x="${t.x.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#52645e" font-size="11">${escapeHtml(t.label)}</text>
        `).join('')}

        <!-- Axis labels -->
        <text x="14" y="${(pad.top + plotH / 2).toFixed(1)}" text-anchor="middle" fill="#52645e" font-size="11" font-weight="600" transform="rotate(-90 14 ${(pad.top + plotH / 2).toFixed(1)})">${escapeHtml(t('chartAxisTension', { unit }))}</text>

        <!-- 85% Restring Alert Threshold -->
        ${restringY !== null && points.length > 1 ? `
          <line x1="${pad.left}" y1="${restringY.toFixed(1)}" x2="${width - pad.right}" y2="${restringY.toFixed(1)}" stroke="#d95d39" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.8" />
          <text x="${width - pad.right - 4}" y="${(restringY - 5).toFixed(1)}" text-anchor="end" fill="#b84220" font-size="10.5" font-weight="600">${escapeHtml(t('chartRestringZone', { val: restringThreshold.toFixed(1), unit }))}</text>
        ` : ''}

        <!-- Reference Pull Target Line -->
        ${showTarget ? `
          <line x1="${pad.left}" y1="${targetY.toFixed(1)}" x2="${width - pad.right}" y2="${targetY.toFixed(1)}" stroke="#0b6e4f" stroke-width="1.25" stroke-dasharray="3 3" opacity="0.6" />
          <text x="${pad.left + 6}" y="${(targetY - 5).toFixed(1)}" text-anchor="start" fill="#0b6e4f" font-size="10.5" font-weight="600">${escapeHtml(t('chartPullTarget', { val: targetVal.toFixed(1), unit }))}</text>
        ` : ''}

        <!-- Area fill -->
        ${areaPath ? `<path d="${areaPath}" fill="url(#tensionAreaGrad)" />` : ''}

        <!-- Trend line -->
        ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="#165b44" stroke-width="2.75" stroke-linejoin="round" stroke-linecap="round" />` : ''}

        <!-- Interactive points -->
        ${coords.map((c, i) => `
          <g class="chart-point" data-point-index="${i}" tabindex="0" role="button" aria-label="${c.val.toFixed(1)} ${unit} on ${formatShortDate(c.m.measured_at)}">
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="12" fill="transparent" />
            <circle class="chart-dot" cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="5" fill="#ffffff" stroke="#165b44" stroke-width="2.75" />
          </g>
        `).join('')}
      </svg>
      <div class="chart-tooltip" hidden role="status"></div>
    </div>
  `;

  const tooltip = container.querySelector('.chart-tooltip');
  const wrap = container.querySelector('.chart-wrap');
  const pointEls = container.querySelectorAll('.chart-point');

  const showTooltip = (idx, el) => {
    const { m, val } = coords[idx];
    const stringText = m.cross_string_id && m.cross_string_id !== m.main_string_id
      ? `${m.main_string_brand} ${m.main_string_model} / ${m.cross_string_brand} ${m.cross_string_model}`
      : `${m.main_string_brand} ${m.main_string_model}`;

    const stdLabel = m.frequency_std_hz != null ? ` ± ${Number(m.frequency_std_hz).toFixed(2)}` : '';
    tooltip.innerHTML = `
      <div class="tt-head">${escapeHtml(m.racket_name)}</div>
      <div class="tt-val">${val.toFixed(1)} ${unit} <span>(${m.frequency_hz.toFixed(1)}${stdLabel} Hz)</span></div>
      <div class="tt-meta">
        <div>${escapeHtml(formatFullDate(m.measured_at))}</div>
        <div>${escapeHtml(stringText)}</div>
        <div>${escapeHtml(t('thRetention'))}: <strong>${m.retention_percent != null ? `${m.retention_percent}%` : '—'}</strong> · ${m.hours_played}h</div>
        ${m.notes ? `<div class="tt-note">${escapeHtml(m.notes)}</div>` : ''}
      </div>
    `;
    tooltip.hidden = false;

    const wrapRect = wrap.getBoundingClientRect();
    const dotRect = el.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, dotRect.left - wrapRect.left - tooltip.offsetWidth / 2 + 12),
      Math.max(8, wrapRect.width - tooltip.offsetWidth - 8)
    );
    const top = Math.max(8, dotRect.top - wrapRect.top - tooltip.offsetHeight - 10);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  };

  const hideTooltip = () => {
    tooltip.hidden = true;
  };

  pointEls.forEach((el) => {
    const idx = Number(el.dataset.pointIndex);
    el.addEventListener('mouseenter', () => showTooltip(idx, el));
    el.addEventListener('focus', () => showTooltip(idx, el));
    el.addEventListener('mouseleave', hideTooltip);
    el.addEventListener('blur', hideTooltip);
  });
}
