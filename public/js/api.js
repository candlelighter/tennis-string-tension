import { BrowserStore } from './store.js';
import { GoogleDriveSync } from './gdrive.js';

/**
 * Unified data layer for StringPulse:
 * - Auto-detects local Node + SQLite backend (/api/summary) when running via `npm start`.
 * - Falls back seamlessly to BrowserStore (localStorage) on static hosts like GitHub Pages.
 * - Integrates optional Google Drive Cloud Sync (saving rackets.json, strings.json,
 *   measurements.json inside the user's `tennis_string_tension` Google Drive folder).
 */

async function serverRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

class DataClient {
  constructor() {
    this.mode = 'browser'; // 'server' | 'browser' | 'gdrive'
    this.serverAvailable = false;
    this.store = new BrowserStore();
    this.drive = new GoogleDriveSync();
    this.syncListeners = new Set();
    this.syncState = { status: 'idle', message: '' }; // 'idle' | 'syncing' | 'synced' | 'error'
  }

  onSyncChange(fn) {
    this.syncListeners.add(fn);
    return () => this.syncListeners.delete(fn);
  }

  emitSyncState(status, message = '') {
    this.syncState = { status, message };
    for (const fn of this.syncListeners) {
      fn({ ...this.syncState, mode: this.mode, drive: this.getCloudStatus() });
    }
  }

  async init() {
    // Detect whether a local Node/SQLite backend is serving this origin
    const isGithubPages = typeof location !== 'undefined' && /\.github\.io$/i.test(location.hostname);
    if (!isGithubPages && typeof fetch === 'function') {
      try {
        const res = await fetch('/api/summary', { cache: 'no-store' });
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            const json = await res.json();
            if (json && typeof json.rackets_count === 'number') {
              this.serverAvailable = true;
              this.mode = 'server';
            }
          }
        }
      } catch {
        this.serverAvailable = false;
      }
    }
    if (!this.serverAvailable) {
      this.mode = 'browser';
    }
    this.emitSyncState('idle');
    return this.mode;
  }

  getCloudStatus() {
    return {
      mode: this.mode,
      serverAvailable: this.serverAvailable,
      signedIn: this.drive.isSignedIn(),
      user: this.drive.user,
      clientId: this.drive.getClientId(),
      folder: this.drive.getFolderInfo(),
      syncState: this.syncState,
    };
  }

  async syncToDriveIfConnected() {
    if (this.mode !== 'gdrive' || !this.drive.isSignedIn()) return;
    this.emitSyncState('syncing', 'Saving to Google Drive…');
    try {
      const snapshot = this.store.exportSnapshot();
      await this.drive.saveToFolder(snapshot);
      this.emitSyncState('synced', 'Saved to Google Drive');
    } catch (err) {
      this.emitSyncState('error', err.message || 'Drive sync failed');
      throw err;
    }
  }

  /**
   * Snapshot current active data (from SQLite server or BrowserStore) so it can be
   * pushed to Google Drive or exported as a JSON backup.
   */
  async getCurrentSnapshot() {
    if (this.mode === 'server') {
      const [rackets, strings, measurements] = await Promise.all([
        this.listRackets(),
        this.listStrings(),
        this.listMeasurements(),
      ]);
      // Strip computed view-only fields so snapshots match canonical table schemas
      const cleanStrings = strings.map(({ active_rackets_count, measurements_count, ...s }) => s);
      const cleanRackets = rackets.map(({
        main_string_brand, main_string_model, main_string_material, main_string_gauge_mm, main_string_linear_density,
        cross_string_brand, cross_string_model, cross_string_material, cross_string_gauge_mm, cross_string_linear_density,
        measurement_count, latest_measurement, baseline_measurement, retention_percent,
        ...r
      }) => r);
      const cleanMeasurements = measurements.map(({
        racket_name, racket_brand, racket_model, head_size_sqin, mains_count, crosses_count,
        main_string_brand, main_string_model, main_string_gauge_mm, main_string_material,
        cross_string_brand, cross_string_model, cross_string_gauge_mm, cross_string_material,
        retention_percent, tap_frequencies_json, tap_measurements_json,
        ...m
      }) => m);
      return {
        schema_version: 1,
        exported_at: new Date().toISOString(),
        rackets: cleanRackets,
        strings: cleanStrings,
        measurements: cleanMeasurements,
      };
    }
    return this.store.exportSnapshot();
  }

  /**
   * Sign into Google Drive, connect to the target folder (default: tennis_string_tension),
   * and either load existing cloud data or initialize it with current local data.
   */
  async connectGoogleDrive({ clientId, folderName } = {}) {
    await this.drive.signIn({ clientId });
    this.emitSyncState('syncing', 'Connecting to Google Drive folder…');
    try {
      const currentSnapshot = await this.getCurrentSnapshot();
      const folder = await this.drive.findOrCreateFolder(folderName || this.drive.getFolderInfo().name);
      const loaded = await this.drive.loadFromFolder(folder.id);

      let action = 'loaded';
      if (loaded.exists) {
        this.store.importSnapshot(loaded);
      } else {
        this.store.importSnapshot(currentSnapshot);
        await this.drive.saveToFolder(this.store.exportSnapshot(), folder.id);
        action = 'created';
      }

      this.mode = 'gdrive';
      this.emitSyncState('synced', action === 'loaded' ? `Loaded from ${folder.name}` : `Saved to ${folder.name}`);
      return { folder, action, user: this.drive.user };
    } catch (err) {
      this.emitSyncState('error', err.message || 'Could not connect Drive folder');
      throw err;
    }
  }

  async pointGoogleDriveFolder(folderIdOrUrl, { mode = 'load_or_init' } = {}) {
    this.emitSyncState('syncing', 'Switching Google Drive folder…');
    try {
      const currentSnapshot = await this.getCurrentSnapshot();
      const folder = await this.drive.pointToFolder(folderIdOrUrl);
      const loaded = await this.drive.loadFromFolder(folder.id);

      let action = 'loaded';
      if (loaded.exists && mode !== 'overwrite') {
        this.store.importSnapshot(loaded);
      } else {
        this.store.importSnapshot(currentSnapshot);
        await this.drive.saveToFolder(this.store.exportSnapshot(), folder.id);
        action = 'saved';
      }

      this.mode = 'gdrive';
      this.emitSyncState('synced', `Connected to ${folder.name}`);
      return { folder, action };
    } catch (err) {
      this.emitSyncState('error', err.message);
      throw err;
    }
  }

  async pullFromGoogleDrive() {
    this.emitSyncState('syncing', 'Loading from Google Drive…');
    try {
      const loaded = await this.drive.loadFromFolder();
      if (!loaded.exists) {
        throw new Error('No saved JSON data found in this Google Drive folder yet.');
      }
      this.store.importSnapshot(loaded);
      this.mode = 'gdrive';
      this.emitSyncState('synced', 'Loaded from Google Drive');
      return loaded;
    } catch (err) {
      this.emitSyncState('error', err.message);
      throw err;
    }
  }

  async pushToGoogleDrive() {
    this.emitSyncState('syncing', 'Saving to Google Drive…');
    try {
      const snap = await this.getCurrentSnapshot();
      this.store.importSnapshot(snap);
      const res = await this.drive.saveToFolder(this.store.exportSnapshot());
      this.mode = 'gdrive';
      this.emitSyncState('synced', 'Saved to Google Drive');
      return res;
    } catch (err) {
      this.emitSyncState('error', err.message);
      throw err;
    }
  }

  disconnectGoogleDrive() {
    this.drive.signOut();
    this.mode = this.serverAvailable ? 'server' : 'browser';
    this.emitSyncState('idle', 'Signed out of Google Drive');
  }

  async importLocalSnapshot(snapshot) {
    this.store.importSnapshot(snapshot);
    if (this.mode === 'gdrive' && this.drive.isSignedIn()) {
      await this.syncToDriveIfConnected();
    } else if (this.mode === 'server') {
      // Switch to browser mode if user imports a snapshot locally so they see it immediately
      this.mode = 'browser';
      this.emitSyncState('idle', 'Imported JSON backup into browser storage');
    }
  }

  // ==================== STRINGS ====================
  async listStrings() {
    if (this.mode === 'server') {
      return serverRequest('/api/strings').then((d) => d.strings);
    }
    return this.store.listStrings();
  }

  async createString(payload) {
    if (this.mode === 'server') {
      return serverRequest('/api/strings', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.string);
    }
    const created = this.store.createString(payload);
    await this.syncToDriveIfConnected();
    return created;
  }

  async updateString(id, payload) {
    if (this.mode === 'server') {
      return serverRequest(`/api/strings/${id}`, { method: 'PUT', body: JSON.stringify(payload) }).then((d) => d.string);
    }
    const updated = this.store.updateString(id, payload);
    await this.syncToDriveIfConnected();
    return updated;
  }

  async deleteString(id) {
    if (this.mode === 'server') {
      return serverRequest(`/api/strings/${id}`, { method: 'DELETE' });
    }
    const res = this.store.deleteString(id);
    await this.syncToDriveIfConnected();
    return res;
  }

  // ==================== RACKETS ====================
  async listRackets() {
    if (this.mode === 'server') {
      return serverRequest('/api/rackets').then((d) => d.rackets);
    }
    return this.store.listRackets();
  }

  async createRacket(payload) {
    if (this.mode === 'server') {
      return serverRequest('/api/rackets', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.racket);
    }
    const created = this.store.createRacket(payload);
    await this.syncToDriveIfConnected();
    return created;
  }

  async updateRacket(id, payload) {
    if (this.mode === 'server') {
      return serverRequest(`/api/rackets/${id}`, { method: 'PUT', body: JSON.stringify(payload) }).then((d) => d.racket);
    }
    const updated = this.store.updateRacket(id, payload);
    await this.syncToDriveIfConnected();
    return updated;
  }

  async deleteRacket(id) {
    if (this.mode === 'server') {
      return serverRequest(`/api/rackets/${id}`, { method: 'DELETE' });
    }
    const res = this.store.deleteRacket(id);
    await this.syncToDriveIfConnected();
    return res;
  }

  async calibrateRacket(id, payload) {
    if (this.mode === 'server') {
      return serverRequest(`/api/rackets/${id}/calibrate`, { method: 'POST', body: JSON.stringify(payload) });
    }
    const res = this.store.calibrateRacket(id, payload);
    await this.syncToDriveIfConnected();
    return res;
  }

  // ==================== MEASUREMENTS ====================
  async listMeasurements(params = {}) {
    if (this.mode === 'server') {
      const qs = new URLSearchParams();
      if (params.racket_id) qs.set('racket_id', String(params.racket_id));
      if (params.string_id) qs.set('string_id', String(params.string_id));
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return serverRequest(`/api/measurements${query}`).then((d) => d.measurements);
    }
    return this.store.listMeasurements(params);
  }

  async createMeasurement(payload) {
    if (this.mode === 'server') {
      return serverRequest('/api/measurements', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.measurement);
    }
    const created = this.store.createMeasurement(payload);
    await this.syncToDriveIfConnected();
    return created;
  }

  async deleteMeasurement(id) {
    if (this.mode === 'server') {
      return serverRequest(`/api/measurements/${id}`, { method: 'DELETE' });
    }
    const res = this.store.deleteMeasurement(id);
    await this.syncToDriveIfConnected();
    return res;
  }

  async exportMeasurementsCsv(racketId = null) {
    if (this.mode === 'server') {
      const url = racketId && racketId !== 'all'
        ? `/api/measurements/export.csv?racket_id=${encodeURIComponent(racketId)}`
        : '/api/measurements/export.csv';
      const res = await fetch(url);
      if (!res.ok) throw new Error('Failed to export CSV.');
      return res.text();
    }
    return this.store.exportMeasurementsCsv(racketId && racketId !== 'all' ? racketId : null);
  }
}

export const api = new DataClient();
