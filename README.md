# StringPulse — Acoustic Tennis String Tension Meter & Database

A local full-stack web application that measures tennis stringbed tension from microphone audio (or uploaded audio clips) using the physical 2D elliptical membrane stringbed model (Cross & Bower, 2001) and persists **rackets**, **strings**, and **measurements** in a relational SQLite database.

## Features

- **Live Acoustic Tension Meter (Web Audio API)**
  - Captures unprocessed microphone audio (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`).
  - Automatic tap onset detection with post-impact ring windowing, 16,384-point FFT, and parabolic peak interpolation (< 0.2 Hz resolution).
  - Multi-tap trimmed averaging to discard outlier taps, plus **Audio File Upload**, **Simulated Ping**, and **Manual Hz** entry.
  - Real-time dark-bezel frequency spectrum visualizer and dB input level meter.
- **Physics-Based Tension Calculation**
  - Models head size (sq in), string pattern (mains × crosses), aspect ratio, full-bed or hybrid main/cross string linear mass densities (g/m), and optional per-racket calibration factor.
  - Tracks frequency-squared tension retention `%` relative to the fresh baseline of each string job.
- **SQLite Relational Database (`data/tension.db`)** *(auto-created on first launch and gitignored)*
  - `rackets` — frames, head sizes, patterns, active string setup, target pull tension, restring date, calibration factor.
  - `strings` — catalog of strings with brand, model, material, gauge (mm / label), material density (g/cm³), and linear mass density (g/m).
  - `measurements` — timestamped readings linked to rackets and main/cross strings, storing every individual tap's frequency & SNR (`tap_measurements_json`), final trimmed average (`frequency_hz`), sample standard deviation (`frequency_std_hz` when > 1 tap), average SNR (`confidence_db`), tension (lbs & kg), court hours played, and notes.
- **Tension Tracking & Analytics**
  - Interactive SVG tension-decay chart (plot by **Date** or **Hours Played**) with 85% restring alert threshold and pull-target reference line.
  - Per-racket KPIs (latest tension, retention %, loss per playing hour, restring status) and CSV export.

## Quick Start

Requires Node.js >= 22.5 (uses built-in `node:sqlite`, zero external npm dependencies).

```bash
npm start
```

Open **http://127.0.0.1:3000** in your browser.

### Run Tests

```bash
npm test
```
