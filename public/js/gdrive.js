import { DEFAULT_GOOGLE_CLIENT_ID, DEFAULT_DRIVE_FOLDER_NAME, DRIVE_FILES } from './config.js';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const USERINFO_API = 'https://www.googleapis.com/oauth2/v3/userinfo';
const OAUTH_SCOPE = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';

const PREFS_KEY = 'stringpulse_gdrive_prefs_v1';

/**
 * Extract a Google Drive folder ID from either a raw ID or a shared Google Drive folder URL.
 * Supports:
 * - 1AbCdEfGhIjKlMnOpQrStUvWxYz
 * - https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing
 * - https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz
 */
export function parseDriveFolderId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];
  const idParam = raw.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParam) return idParam[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(raw)) return raw;
  return null;
}

function loadGisScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Identity Services script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Identity Services script. Check your internet connection.'));
    document.head.appendChild(script);
  });
}

export function preloadGisScript() {
  return loadGisScript().catch(() => {});
}

export class GoogleDriveSync {
  constructor() {
    this.prefs = this.loadPrefs();
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.user = this.prefs.lastUser || null;
    this.fileIds = {}; // { rackets: id, strings: id, measurements: id }
  }

  loadPrefs() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFS_KEY) : null;
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return {
      clientId: '',
      folderId: '',
      folderName: DEFAULT_DRIVE_FOLDER_NAME,
      lastUser: null,
      lastSyncedAt: null,
    };
  }

  savePrefs() {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      // ignore
    }
  }

  getClientId() {
    return (this.prefs.clientId || DEFAULT_GOOGLE_CLIENT_ID || '').trim();
  }

  setClientId(clientId) {
    this.prefs.clientId = String(clientId || '').trim();
    this.savePrefs();
  }

  getFolderInfo() {
    return {
      id: this.prefs.folderId || '',
      name: this.prefs.folderName || DEFAULT_DRIVE_FOLDER_NAME,
      url: this.prefs.folderId ? `https://drive.google.com/drive/folders/${this.prefs.folderId}` : '',
      lastSyncedAt: this.prefs.lastSyncedAt || null,
    };
  }

  isSignedIn() {
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 30_000);
  }

  async ensureToken({ interactive = false } = {}) {
    if (this.isSignedIn()) return this.accessToken;
    if (!interactive) {
      throw new Error('Google Drive session expired. Please click "Sign in with Google" to reconnect.');
    }
    await this.signIn({ prompt: '' });
    return this.accessToken;
  }

  async signIn({ clientId, prompt = 'select_account' } = {}) {
    if (clientId !== undefined) {
      this.setClientId(clientId);
    }
    const activeClientId = this.getClientId();
    if (!activeClientId) {
      throw new Error('A Google OAuth Client ID is required before signing in. Enter it in the Google Drive Sync settings.');
    }

    await loadGisScript();

    const tokenResp = await new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: activeClientId,
        scope: OAUTH_SCOPE,
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
          } else {
            resolve(resp);
          }
        },
        error_callback: (err) => {
          reject(new Error(err?.message || 'Google sign-in popup was closed or blocked.'));
        },
      });
      tokenClient.requestAccessToken({ prompt });
    });

    this.accessToken = tokenResp.access_token;
    const expiresInSec = Number(tokenResp.expires_in || 3600);
    this.tokenExpiresAt = Date.now() + expiresInSec * 1000;

    // Fetch basic Google profile info (email & display name)
    try {
      const profileRes = await fetch(USERINFO_API, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      });
      if (profileRes.ok) {
        const profile = await profileRes.json();
        this.user = {
          email: profile.email || '',
          name: profile.name || profile.email || 'Google User',
          picture: profile.picture || '',
        };
        this.prefs.lastUser = this.user;
        this.savePrefs();
      }
    } catch {
      // Non-fatal
    }

    return this.user;
  }

  signOut() {
    if (this.accessToken && window.google?.accounts?.oauth2) {
      try {
        window.google.accounts.oauth2.revoke(this.accessToken, () => {});
      } catch {
        // ignore
      }
    }
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.user = null;
    this.fileIds = {};
    this.prefs.lastUser = null;
    this.savePrefs();
  }

  async driveFetch(url, options = {}) {
    const token = await this.ensureToken({ interactive: false });
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      throw new Error('Google Drive authorization expired. Please sign in again.');
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error?.message || `Google Drive API error (${res.status})`);
    }
    return res;
  }

  /**
   * List folders accessible to this app in Google Drive so users can point to an existing folder.
   */
  async listAccessibleFolders() {
    const q = encodeURIComponent("mimeType = 'application/vnd.google-apps.folder' and trashed = false");
    const fields = encodeURIComponent('files(id, name, modifiedTime)');
    const res = await this.driveFetch(
      `${DRIVE_API}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=30`
    );
    const data = await res.json();
    return data.files || [];
  }

  /**
   * Verify and point sync to an existing folder ID or shared folder URL.
   */
  async pointToFolder(folderIdOrUrl) {
    const folderId = parseDriveFolderId(folderIdOrUrl);
    if (!folderId) {
      throw new Error('Enter a valid Google Drive folder URL or folder ID.');
    }
    const fields = encodeURIComponent('id, name, mimeType, trashed');
    const res = await this.driveFetch(`${DRIVE_API}/files/${encodeURIComponent(folderId)}?fields=${fields}`);
    const meta = await res.json();
    if (meta.trashed) {
      throw new Error('That Google Drive folder is in the trash.');
    }
    if (meta.mimeType !== 'application/vnd.google-apps.folder') {
      throw new Error('The specified Google Drive item is not a folder.');
    }
    this.prefs.folderId = meta.id;
    this.prefs.folderName = meta.name;
    this.fileIds = {};
    this.savePrefs();
    return { id: meta.id, name: meta.name };
  }

  /**
   * Find an existing folder by name (default: tennis_string_tension) or create it in My Drive root.
   */
  async findOrCreateFolder(folderName = DEFAULT_DRIVE_FOLDER_NAME) {
    const safeName = String(folderName || DEFAULT_DRIVE_FOLDER_NAME).trim() || DEFAULT_DRIVE_FOLDER_NAME;

    // First verify if our remembered folderId still exists and matches
    if (this.prefs.folderId && this.prefs.folderName === safeName) {
      try {
        const verified = await this.pointToFolder(this.prefs.folderId);
        return verified;
      } catch {
        this.prefs.folderId = '';
      }
    }

    // Search for an existing non-trashed folder with this name
    const escaped = safeName.replace(/'/g, "\\'");
    const q = encodeURIComponent(
      `mimeType = 'application/vnd.google-apps.folder' and name = '${escaped}' and trashed = false`
    );
    const fields = encodeURIComponent('files(id, name, modifiedTime)');
    const listRes = await this.driveFetch(
      `${DRIVE_API}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=5`
    );
    const listData = await listRes.json();
    if (listData.files && listData.files.length > 0) {
      const folder = listData.files[0];
      this.prefs.folderId = folder.id;
      this.prefs.folderName = folder.name;
      this.fileIds = {};
      this.savePrefs();
      return { id: folder.id, name: folder.name, created: false };
    }

    // Create the folder in Drive root
    const createRes = await this.driveFetch(`${DRIVE_API}/files?fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: safeName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const created = await createRes.json();
    this.prefs.folderId = created.id;
    this.prefs.folderName = created.name;
    this.fileIds = {};
    this.savePrefs();
    return { id: created.id, name: created.name, created: true };
  }

  async listDataFilesInFolder(folderId) {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const fields = encodeURIComponent('files(id, name, modifiedTime, mimeType)');
    const res = await this.driveFetch(`${DRIVE_API}/files?q=${q}&fields=${fields}&pageSize=50`);
    const data = await res.json();
    const map = {};
    for (const f of data.files || []) {
      map[f.name] = f;
    }
    return map;
  }

  async downloadJsonFile(fileId) {
    const res = await this.driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
    return res.json();
  }

  async upsertJsonFile(folderId, filename, payload, existingFileId = null) {
    const metadata = existingFileId
      ? { name: filename, mimeType: 'application/json' }
      : { name: filename, mimeType: 'application/json', parents: [folderId] };

    const boundary = `stringpulse_boundary_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const body = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(metadata),
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(payload, null, 2),
      `--${boundary}--`,
    ].join('\r\n');

    const url = existingFileId
      ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime`
      : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime`;

    const res = await this.driveFetch(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    return res.json();
  }

  /**
   * Load rackets.json, strings.json, and measurements.json from the connected Drive folder.
   */
  async loadFromFolder(folderId = this.prefs.folderId) {
    if (!folderId) throw new Error('No Google Drive folder is connected.');
    const filesMap = await this.listDataFilesInFolder(folderId);

    const racketsFile = filesMap[DRIVE_FILES.rackets];
    const stringsFile = filesMap[DRIVE_FILES.strings];
    const measurementsFile = filesMap[DRIVE_FILES.measurements];

    this.fileIds = {
      rackets: racketsFile?.id || null,
      strings: stringsFile?.id || null,
      measurements: measurementsFile?.id || null,
    };

    if (!racketsFile && !stringsFile && !measurementsFile) {
      return { exists: false, rackets: [], strings: [], measurements: [] };
    }

    const [rackets, strings, measurements] = await Promise.all([
      racketsFile ? this.downloadJsonFile(racketsFile.id) : Promise.resolve([]),
      stringsFile ? this.downloadJsonFile(stringsFile.id) : Promise.resolve([]),
      measurementsFile ? this.downloadJsonFile(measurementsFile.id) : Promise.resolve([]),
    ]);

    this.prefs.lastSyncedAt = new Date().toISOString();
    this.savePrefs();

    return {
      exists: true,
      rackets: Array.isArray(rackets) ? rackets : (rackets?.rackets || []),
      strings: Array.isArray(strings) ? strings : (strings?.strings || []),
      measurements: Array.isArray(measurements) ? measurements : (measurements?.measurements || []),
    };
  }

  /**
   * Save rackets.json, strings.json, and measurements.json into the connected Drive folder.
   */
  async saveToFolder(snapshot, folderId = this.prefs.folderId) {
    if (!folderId) throw new Error('No Google Drive folder is connected.');

    // Discover existing file IDs if not cached yet
    if (!this.fileIds.rackets || !this.fileIds.strings || !this.fileIds.measurements) {
      const filesMap = await this.listDataFilesInFolder(folderId);
      this.fileIds.rackets = this.fileIds.rackets || filesMap[DRIVE_FILES.rackets]?.id || null;
      this.fileIds.strings = this.fileIds.strings || filesMap[DRIVE_FILES.strings]?.id || null;
      this.fileIds.measurements = this.fileIds.measurements || filesMap[DRIVE_FILES.measurements]?.id || null;
    }

    const [rRes, sRes, mRes] = await Promise.all([
      this.upsertJsonFile(folderId, DRIVE_FILES.rackets, snapshot.rackets || [], this.fileIds.rackets),
      this.upsertJsonFile(folderId, DRIVE_FILES.strings, snapshot.strings || [], this.fileIds.strings),
      this.upsertJsonFile(folderId, DRIVE_FILES.measurements, snapshot.measurements || [], this.fileIds.measurements),
    ]);

    this.fileIds = {
      rackets: rRes.id,
      strings: sRes.id,
      measurements: mRes.id,
    };
    this.prefs.lastSyncedAt = new Date().toISOString();
    this.savePrefs();
    return {
      folderId,
      syncedAt: this.prefs.lastSyncedAt,
      fileIds: { ...this.fileIds },
    };
  }
}
