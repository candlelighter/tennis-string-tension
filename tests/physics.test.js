import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CALIBRATION_FACTOR,
  calculateLinearDensity,
  calculateTensionFromFrequency,
  calculateExpectedFrequency,
  calculateCalibrationFactor,
  calculateRetentionPercent,
  calculateFrequencyStats,
} from '../src/physics.js';
import { analyzePcmBuffer } from '../public/js/audio.js';

test('calculateLinearDensity matches physical cylinder mass for 1.25mm poly', () => {
  const mu = calculateLinearDensity(1.25, 1.38);
  assert.ok(mu > 1.68 && mu < 1.71, `Expected ~1.693 g/m, got ${mu}`);
});

test('calculateTensionFromFrequency and calculateExpectedFrequency are exact inverses', () => {
  const setup = {
    headSizeSqIn: 98,
    mainsCount: 16,
    crossesCount: 19,
    mainLinearDensityGM: 1.693,
    crossLinearDensityGM: 1.693,
    aspectRatio: 1.33,
    calibrationFactor: 1.0,
  };

  const targetLbs = 42.5;
  const freq = calculateExpectedFrequency({ ...setup, tensionLbs: targetLbs });
  assert.ok(freq > 550 && freq < 700, `Expected realistic stringbed Hz, got ${freq}`);

  const back = calculateTensionFromFrequency({ ...setup, frequencyHz: freq });
  assert.ok(Math.abs(back.tensionLbs - targetLbs) < 0.15, `Expected ~${targetLbs} lbs, got ${back.tensionLbs}`);
});

test('hybrid stringbed with heavier mains yields higher tension at same frequency', () => {
  const fullPoly = calculateTensionFromFrequency({
    frequencyHz: 600,
    headSizeSqIn: 98,
    mainsCount: 16,
    crossesCount: 19,
    mainLinearDensityGM: 1.693,
    crossLinearDensityGM: 1.693,
  });
  const hybridGut = calculateTensionFromFrequency({
    frequencyHz: 600,
    headSizeSqIn: 98,
    mainsCount: 16,
    crossesCount: 19,
    mainLinearDensityGM: 1.725,
    crossLinearDensityGM: 1.693,
  });
  assert.ok(hybridGut.tensionLbs > fullPoly.tensionLbs);
});

test('default calibrationFactor is 1.04 and calibration factor scales reading to known reference tension', () => {
  assert.equal(DEFAULT_CALIBRATION_FACTOR, 1.04);
  const setup = {
    headSizeSqIn: 100,
    mainsCount: 16,
    crossesCount: 19,
    mainLinearDensityGM: 1.693,
    crossLinearDensityGM: 1.693,
  };
  const defaultCalc = calculateTensionFromFrequency({ ...setup, frequencyHz: 600 });
  assert.ok(Math.abs(defaultCalc.tensionLbs / defaultCalc.uncalibratedLbs - 1.04) < 0.002);

  const factor = calculateCalibrationFactor({ ...setup, frequencyHz: 600, knownTensionLbs: 52 });
  const calibrated = calculateTensionFromFrequency({ ...setup, frequencyHz: 600, calibrationFactor: factor });
  assert.ok(Math.abs(calibrated.tensionLbs - 52) < 0.05);
});

test('calculateRetentionPercent follows frequency-squared law', () => {
  assert.equal(calculateRetentionPercent(600, 600), 100);
  // 10% frequency drop => 0.9^2 = 81% tension retention
  assert.equal(calculateRetentionPercent(540, 600), 81);
});

test('FFT peak detector recovers exact frequency from synthetic stringbed audio within 0.3 Hz', () => {
  const sampleRate = 48000;
  const targetHz = 573.4;
  const samples = new Float32Array(Math.floor(sampleRate * 0.3));
  const onset = Math.floor(sampleRate * 0.01);
  for (let i = onset; i < samples.length; i++) {
    const t = (i - onset) / sampleRate;
    samples[i] = 0.7 * Math.sin(2 * Math.PI * targetHz * t) * Math.exp(-t * 12)
      + 0.15 * Math.sin(2 * Math.PI * (targetHz * 1.6) * t) * Math.exp(-t * 25);
  }
  const result = analyzePcmBuffer(samples, sampleRate, 300, 900);
  assert.ok(Math.abs(result.frequencyHz - targetHz) < 0.3, `Expected ~${targetHz} Hz, got ${result.frequencyHz} Hz`);
  assert.ok(result.snrDb > 20, `Expected high SNR, got ${result.snrDb} dB`);
});

test('calculateFrequencyStats returns null std for single tap and sample std for multiple taps', () => {
  const single = calculateFrequencyStats([{ frequencyHz: 580.5, snrDb: 22.4, source: 'microphone' }]);
  assert.equal(single.frequencyHz, 580.5);
  assert.equal(single.stdHz, null);
  assert.equal(single.avgSnrDb, 22.4);
  assert.equal(single.tapMeasurements.length, 1);

  const multi = calculateFrequencyStats([
    { frequencyHz: 580.0, snrDb: 20.0, source: 'microphone' },
    { frequencyHz: 581.0, snrDb: 24.0, source: 'microphone' },
    { frequencyHz: 582.0, snrDb: 22.0, source: 'microphone' },
  ]);
  assert.equal(multi.frequencyHz, 581);
  assert.equal(multi.stdHz, 1);
  assert.equal(multi.avgSnrDb, 22);
  assert.equal(multi.tapMeasurements.length, 3);
  assert.equal(multi.tapMeasurements[1].snr_db, 24);
});
