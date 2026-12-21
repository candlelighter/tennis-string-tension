# StringPulse — Acoustic Tennis String Tension Meter & Database

A web application that measures tennis stringbed tension from microphone audio (or uploaded audio clips) using the 2D elliptical membrane stringbed model (Cross & Bower, 2001) and tracks **rackets**, **strings**, and **measurements**—either locally in SQLite or publicly on **GitHub Pages** with **Google Drive Cloud Sync**.

## Live Web App (GitHub Pages)

Once GitHub Pages is enabled in repository settings, anyone can open the app directly over HTTPS (enabling live microphone capture on phones, tablets, and laptops):

`https://candlelighter.github.io/tennis-string-tension/`

## Features

- **Live Acoustic Tension Meter (Web Audio API)**
  - Captures unprocessed microphone audio (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`).
  - Automatic tap onset detection with post-impact ring windowing, 16,384-point FFT, and parabolic peak interpolation (< 0.2 Hz resolution).
  - Multi-tap trimmed averaging with **sample standard deviation (`std`)** for > 1 tap and per-tap **SNR** logging, plus **Audio File Upload**, **Simulate Tap**, and **Manual Hz** entry.
  - Real-time dark-bezel frequency spectrum visualizer and dB input level meter.
- **Physics-Based Tension Calculation**
  - Models head size (sq in), string pattern (mains × crosses), aspect ratio, full-bed or hybrid main/cross string linear mass densities (g/m), and optional per-racket calibration factor.
  - Tracks frequency-squared tension retention `%` relative to the fresh baseline of each string job.
- **Flexible Storage (SQLite Local + Browser + Google Drive Cloud Sync)**
  - **GitHub Pages / Static Mode**: Works out of the box with browser `localStorage` and portable JSON backup/import + CSV export.
  - **Google Drive Cloud Sync**: Sign in with Google to automatically save and load `rackets.json`, `strings.json`, and `measurements.json` inside your own Google Drive `tennis_string_tension/` folder. Sign in from any device later and automatically load—or point directly to—your saved Drive folder.
  - **Local SQLite Mode (`npm start`)**: Persists to `data/tension.db` (auto-created on first launch and gitignored) with `rackets`, `strings`, and `measurements` tables.
- **Tension Tracking & Analytics**
  - Interactive SVG tension-decay chart (plot by **Date** or **Hours Played**) with 85% restring alert threshold, pull-target reference line, and CSV export.

## Setting Up GitHub Pages + Google Drive Login

### 1. Enable GitHub Pages
1. Push your `main` branch (includes [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml)).
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Your site will automatically deploy to `https://<your-username>.github.io/tennis-string-tension/`.

### 2. Enable "Sign in with Google" (Google Drive Sync)
To let yourself (and any visitors) sign into their own Google Drive with one click:
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a project.
2. Go to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Go to **Google Auth Platform → Branding / Audience** (OAuth consent screen):
   - Choose **External**.
   - Add scope `https://www.googleapis.com/auth/drive.file` (restricted strictly to files/folders created or opened by this app).
   - While in Testing mode, add your Google email(s) under **Test users** (or publish the app for any Google user).
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Under **Authorized JavaScript origins**, add:
     - `https://candlelighter.github.io` (your GitHub Pages origin, no trailing slash or subpath)
     - `http://127.0.0.1:3000` (optional, for local dev)
5. Copy the generated **Client ID** (`xxxx.apps.googleusercontent.com`) and either:
   - Paste it into `DEFAULT_GOOGLE_CLIENT_ID` in `public/js/config.js` and push (so every visitor gets one-click sign-in immediately), **or**
   - Paste it directly into the app's **Google Drive → Google OAuth Client ID Setup** panel in the browser.

## Local Development (Node + SQLite)

Requires Node.js >= 22.5 (uses built-in `node:sqlite`, zero external npm dependencies).

```bash
npm start
```

Open **http://127.0.0.1:3000** in your browser.

### Run Tests

```bash
npm test
```
