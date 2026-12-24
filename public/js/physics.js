/**
 * Acoustic physics engine for tennis stringbed tension measurement.
 *
 * Based on the 2D elliptical vibrating string-grid / membrane model
 * (Cross & Bower, "Measurements of string tension in a tennis racket", Sports Engineering, 2001).
 *
 * For an elliptical stringbed of area A = pi * a * b (aspect ratio r = b / a),
 * with N_m mains (spacing s_m) and N_c crosses (spacing s_c),
 * linear mass densities mu_m (mains) and mu_c (crosses) in kg/m:
 *
 *   Surface mass density:  sigma = mu_m / s_m + mu_c / s_c
 *   Restoring stiffness:   T * (1 / (2 * a^2 * s_c) + 1 / (2 * b^2 * s_m))
 *   Fundamental frequency: f = (J_01 / (2 * pi)) * sqrt( (T / sigma) * (1/(2*a^2*s_c) + 1/(2*b^2*s_m)) )
 *
 * where J_01 = 2.4048255577 is the first zero of Bessel function J_0.
 */

export const BESSEL_J01 = 2.4048255577;
export const SQIN_TO_M2 = 0.00064516;
export const NEWTON_TO_KG = 1 / 9.80665;
export const KG_TO_LBS = 2.20462262185;
export const LBS_TO_KG = 1 / KG_TO_LBS;
export const DEFAULT_ASPECT_RATIO = 1.33;

/**
 * Default acoustic calibration factor (k_cal = 1.04) for standard oval tennis frames
 * (aspect ratio r = b/a = 1.33), derived from 2D elliptical PDE and discrete woven
 * string-grid Finite Element (FEM) eigenvalue simulations:
 *
 *   1. Pure 2D elliptical continuum PDE vs. analytical formula (r = 1.33):
 *        k_cal = 1.0014 (+0.14%)
 *   2. Discrete 2D woven string-grid FEM, uniform grommet spacing (16x19..18x20):
 *        k_cal = 1.0015–1.0021 (+0.2%)
 *   3. Discrete 2D woven string-grid FEM, realistic denser sweet-spot grommet spacing
 *      (pure oval & egg-shaped hoop of equal area, 98–102 in², 16x19 / 16x20 / 18x20):
 *        k_cal = 1.018–1.020 (+1.8%–2.0%)
 *   4. Typical post-stringing cross/main tension ratio from weave friction on an oval
 *      head (crosses are shorter so they contribute r^2 ≈ 1.77x more stiffness/tension):
 *        - T_c / T_m = 0.90 -> k_cal ≈ 1.030
 *        - T_c / T_m = 0.80 (typical freshly strung racket) -> k_cal ≈ 1.043
 *        - T_c / T_m = 0.75 -> k_cal ≈ 1.051
 *   (Air added mass on an open string mesh is ~0.09% and poly bending stiffness EI is
 *    < 0.03% in frequency, both negligible for the fundamental mode.)
 *
 * Setting default k_cal = 1.04 estimates true average physical tension in the stringbed.
 * Users can override k_cal per racket via "Calibrate Racket" (e.g., ~1.25–1.45 if they
 * prefer readings scaled to their stringing machine's reference pull tension).
 */
export const DEFAULT_CALIBRATION_FACTOR = 1.04;

/** Typical material densities in g/cm^3 */
export const MATERIAL_DENSITIES = {
  Polyester: 1.38,
  Multifilament: 1.14,
  'Natural Gut': 1.30,
  'Synthetic Gut': 1.14,
  'Kevlar/Aramid': 1.44,
  Zyex: 1.30,
  Other: 1.25,
};

/**
 * Compute linear mass density (g/m) from diameter (mm) and material density (g/cm^3).
 * Volume of 1m cylinder = pi * (d_mm / 2000)^2 * 1 m^3
 * Mass in grams = density_g_cm3 * 1e6 * pi * (d_mm / 2000)^2 = density * pi * d_mm^2 / 4
 */
export function calculateLinearDensity(gaugeMm, densityGCm3) {
  const d = Number(gaugeMm);
  const rho = Number(densityGCm3);
  if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(rho) || rho <= 0) {
    throw new Error('Gauge (mm) and density (g/cm^3) must be positive numbers.');
  }
  return Number(((rho * Math.PI * d * d) / 4).toFixed(4));
}

/**
 * Compute internal geometry and surface mass terms for a racket + string setup.
 */
function getStringbedGeometry({
  headSizeSqIn,
  mainsCount,
  crossesCount,
  mainLinearDensityGM,
  crossLinearDensityGM,
  aspectRatio = DEFAULT_ASPECT_RATIO,
}) {
  const headSqIn = Number(headSizeSqIn);
  const nm = Number(mainsCount);
  const nc = Number(crossesCount);
  const muMain = Number(mainLinearDensityGM) / 1000; // kg/m
  const muCross = Number(crossLinearDensityGM ?? mainLinearDensityGM) / 1000; // kg/m
  const r = Number(aspectRatio) > 0.5 ? Number(aspectRatio) : DEFAULT_ASPECT_RATIO;

  if (!Number.isFinite(headSqIn) || headSqIn <= 20 || headSqIn > 200) {
    throw new Error('Head size must be between 20 and 200 sq in.');
  }
  if (!Number.isFinite(nm) || nm < 8 || nm > 30) {
    throw new Error('Mains count must be between 8 and 30.');
  }
  if (!Number.isFinite(nc) || nc < 8 || nc > 30) {
    throw new Error('Crosses count must be between 8 and 30.');
  }
  if (!Number.isFinite(muMain) || muMain <= 0 || !Number.isFinite(muCross) || muCross <= 0) {
    throw new Error('String linear density must be a positive number.');
  }

  const areaM2 = headSqIn * SQIN_TO_M2;
  // Ellipse area = pi * a * b, with b = r * a => a = sqrt(A / (pi * r))
  const semiWidthA = Math.sqrt(areaM2 / (Math.PI * r));
  const semiLengthB = semiWidthA * r;

  // Average center-to-center spacing across width (mains) and length (crosses)
  const spacingMains = (2 * semiWidthA) / (nm + 1);
  const spacingCrosses = (2 * semiLengthB) / (nc + 1);

  // Surface mass density (kg/m^2)
  const sigma = muMain / spacingMains + muCross / spacingCrosses;

  // Geometric restoring factor (1/m^3)
  const geomRestoring =
    1 / (2 * semiWidthA * semiWidthA * spacingCrosses) +
    1 / (2 * semiLengthB * semiLengthB * spacingMains);

  return {
    areaM2,
    semiWidthA,
    semiLengthB,
    spacingMains,
    spacingCrosses,
    sigma,
    geomRestoring,
  };
}

/**
 * Calculate string tension from measured fundamental frequency (Hz) and racket/string specs.
 *
 * Returns { tensionNewtons, tensionKg, tensionLbs, uncalibratedLbs }.
 */
export function calculateTensionFromFrequency({
  frequencyHz,
  headSizeSqIn,
  mainsCount,
  crossesCount,
  mainLinearDensityGM,
  crossLinearDensityGM,
  aspectRatio = DEFAULT_ASPECT_RATIO,
  calibrationFactor = DEFAULT_CALIBRATION_FACTOR,
}) {
  const f = Number(frequencyHz);
  const cal = Number(calibrationFactor);
  if (!Number.isFinite(f) || f < 100 || f > 2000) {
    throw new Error('Frequency must be between 100 Hz and 2000 Hz.');
  }
  if (!Number.isFinite(cal) || cal <= 0.3 || cal > 3.0) {
    throw new Error('Calibration factor must be between 0.3 and 3.0.');
  }

  const { sigma, geomRestoring } = getStringbedGeometry({
    headSizeSqIn,
    mainsCount,
    crossesCount,
    mainLinearDensityGM,
    crossLinearDensityGM,
    aspectRatio,
  });

  const coeff = (2 * Math.PI) / BESSEL_J01;
  const rawNewtons = (coeff * f) ** 2 * (sigma / geomRestoring);
  const calibratedNewtons = rawNewtons * cal;

  const tensionKg = calibratedNewtons * NEWTON_TO_KG;
  const tensionLbs = tensionKg * KG_TO_LBS;
  const uncalibratedLbs = rawNewtons * NEWTON_TO_KG * KG_TO_LBS;

  return {
    tensionNewtons: Number(calibratedNewtons.toFixed(2)),
    tensionKg: Number(tensionKg.toFixed(2)),
    tensionLbs: Number(tensionLbs.toFixed(2)),
    uncalibratedLbs: Number(uncalibratedLbs.toFixed(2)),
  };
}

/**
 * Inverse calculation: expected fundamental frequency (Hz) for a given tension (lbs).
 * Useful for narrowing acoustic search window and synthesizing realistic test pings.
 */
export function calculateExpectedFrequency({
  tensionLbs,
  headSizeSqIn,
  mainsCount,
  crossesCount,
  mainLinearDensityGM,
  crossLinearDensityGM,
  aspectRatio = DEFAULT_ASPECT_RATIO,
  calibrationFactor = DEFAULT_CALIBRATION_FACTOR,
}) {
  const tLbs = Number(tensionLbs);
  const cal = Number(calibrationFactor) || DEFAULT_CALIBRATION_FACTOR;
  if (!Number.isFinite(tLbs) || tLbs <= 0) {
    throw new Error('Tension (lbs) must be a positive number.');
  }

  const { sigma, geomRestoring } = getStringbedGeometry({
    headSizeSqIn,
    mainsCount,
    crossesCount,
    mainLinearDensityGM,
    crossLinearDensityGM,
    aspectRatio,
  });

  const tensionNewtons = (tLbs * LBS_TO_KG) / NEWTON_TO_KG;
  const uncalibratedNewtons = tensionNewtons / cal;
  const f = (BESSEL_J01 / (2 * Math.PI)) * Math.sqrt((uncalibratedNewtons * geomRestoring) / sigma);
  return Number(f.toFixed(1));
}

/**
 * Compute calibration factor required so a measured frequency yields a known target tension (lbs).
 */
export function calculateCalibrationFactor({
  knownTensionLbs,
  frequencyHz,
  headSizeSqIn,
  mainsCount,
  crossesCount,
  mainLinearDensityGM,
  crossLinearDensityGM,
  aspectRatio = DEFAULT_ASPECT_RATIO,
}) {
  const { uncalibratedLbs } = calculateTensionFromFrequency({
    frequencyHz,
    headSizeSqIn,
    mainsCount,
    crossesCount,
    mainLinearDensityGM,
    crossLinearDensityGM,
    aspectRatio,
    calibrationFactor: 1.0,
  });
  const factor = Number(knownTensionLbs) / uncalibratedLbs;
  if (!Number.isFinite(factor) || factor <= 0.3 || factor > 3.0) {
    throw new Error('Calculated calibration factor is outside realistic bounds (0.3–3.0). Check frequency and string specs.');
  }
  return Number(factor.toFixed(4));
}

/**
 * Compute frequency-based tension retention percentage relative to a baseline frequency.
 * Because T ~ f^2 for fixed racket and string, retention = (f / f_0)^2 * 100.
 */
export function calculateRetentionPercent(currentFreqHz, baselineFreqHz) {
  if (!baselineFreqHz || baselineFreqHz <= 0 || !currentFreqHz || currentFreqHz <= 0) {
    return null;
  }
  return Number((((currentFreqHz / baselineFreqHz) ** 2) * 100).toFixed(1));
}

/**
 * Compute robust aggregated frequency statistics (final trimmed average, sample std,
 * average SNR, and normalized per-tap measurements) from 1 or more tap readings.
 *
 * Accepts an array of tap objects ({ frequencyHz / frequency_hz, snrDb / snr_db, source })
 * or plain numeric frequencies.
 * Returns null if no valid frequencies are provided.
 * stdHz is null when only 1 measurement is present, and sample std dev when > 1.
 */
export function calculateFrequencyStats(taps) {
  if (!Array.isArray(taps) || taps.length === 0) return null;

  const normalized = [];
  for (const item of taps) {
    if (typeof item === 'number') {
      if (Number.isFinite(item) && item > 0) {
        normalized.push({ frequency_hz: Number(item.toFixed(2)), snr_db: 0, source: 'microphone' });
      }
    } else if (item && typeof item === 'object') {
      const f = Number(item.frequencyHz ?? item.frequency_hz);
      const snr = Number(item.snrDb ?? item.snr_db ?? 0);
      const source = item.source || 'microphone';
      if (Number.isFinite(f) && f > 0) {
        normalized.push({
          frequency_hz: Number(f.toFixed(2)),
          snr_db: Number.isFinite(snr) ? Number(snr.toFixed(1)) : 0,
          source,
        });
      }
    }
  }

  if (normalized.length === 0) return null;

  const sortedFreqs = normalized.map((t) => t.frequency_hz).sort((a, b) => a - b);
  const mid = Math.floor(sortedFreqs.length / 2);
  const median = sortedFreqs.length % 2 === 1
    ? sortedFreqs[mid]
    : (sortedFreqs[mid - 1] + sortedFreqs[mid]) / 2;

  const inliers = sortedFreqs.length >= 3
    ? sortedFreqs.filter((f) => Math.abs(f - median) / median <= 0.06)
    : sortedFreqs;
  const used = inliers.length > 0 ? inliers : sortedFreqs;

  const mean = used.reduce((sum, f) => sum + f, 0) / used.length;

  let stdHz = null;
  if (used.length > 1) {
    const variance = used.reduce((sum, f) => sum + (f - mean) ** 2, 0) / (used.length - 1);
    stdHz = Number(Math.sqrt(variance).toFixed(2));
  }

  const avgSnrDb = normalized.reduce((sum, t) => sum + t.snr_db, 0) / normalized.length;
  const primarySource = normalized[normalized.length - 1].source;

  return {
    frequencyHz: Number(mean.toFixed(2)),
    stdHz,
    avgSnrDb: Number(avgSnrDb.toFixed(1)),
    source: primarySource,
    inlierCount: used.length,
    totalCount: normalized.length,
    tapMeasurements: normalized,
    tapFrequencies: normalized.map((t) => t.frequency_hz),
  };
}
