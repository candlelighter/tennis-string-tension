import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TensionDatabase, ValidationError, ConflictError } from './db.js';
import { calculateCalibrationFactor } from './physics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PHYSICS_FILE = path.resolve(__dirname, 'physics.js');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
};

const MAX_BODY_BYTES = 1_048_576; // 1 MB

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, err) {
  if (err instanceof ValidationError || err instanceof ConflictError) {
    return sendJson(res, err.statusCode, { error: err.message });
  }
  console.error('[Server Error]', err);
  return sendJson(res, 500, { error: 'Internal server error' });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new ValidationError('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        reject(new ValidationError('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

function csvEscape(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function serveStaticFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    res.end(data);
  });
}

export function createAppServer(db) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      // ---------- API Routes ----------
      if (pathname.startsWith('/api/')) {
        // Summary
        if (pathname === '/api/summary' && method === 'GET') {
          return sendJson(res, 200, db.getSummaryStats());
        }

        // Strings CRUD
        if (pathname === '/api/strings' && method === 'GET') {
          return sendJson(res, 200, { strings: db.listStrings() });
        }
        if (pathname === '/api/strings' && method === 'POST') {
          const body = await readJsonBody(req);
          const created = db.createString(body);
          return sendJson(res, 201, { string: created });
        }
        const stringMatch = pathname.match(/^\/api\/strings\/(\d+)$/);
        if (stringMatch) {
          const id = Number(stringMatch[1]);
          if (method === 'GET') {
            const found = db.getStringById(id);
            return found ? sendJson(res, 200, { string: found }) : sendJson(res, 404, { error: 'String not found' });
          }
          if (method === 'PUT' || method === 'PATCH') {
            const body = await readJsonBody(req);
            const updated = db.updateString(id, body);
            return updated ? sendJson(res, 200, { string: updated }) : sendJson(res, 404, { error: 'String not found' });
          }
          if (method === 'DELETE') {
            const result = db.deleteString(id);
            return result.deleted ? sendJson(res, 200, { deleted: true }) : sendJson(res, 404, { error: 'String not found' });
          }
        }

        // Rackets CRUD + Calibrate
        if (pathname === '/api/rackets' && method === 'GET') {
          return sendJson(res, 200, { rackets: db.listRackets() });
        }
        if (pathname === '/api/rackets' && method === 'POST') {
          const body = await readJsonBody(req);
          const created = db.createRacket(body);
          return sendJson(res, 201, { racket: created });
        }
        const calibrateMatch = pathname.match(/^\/api\/rackets\/(\d+)\/calibrate$/);
        if (calibrateMatch && method === 'POST') {
          const id = Number(calibrateMatch[1]);
          const racket = db.getRacketById(id);
          if (!racket) return sendJson(res, 404, { error: 'Racket not found' });

          const body = await readJsonBody(req);
          const mainStringId = Number(body.main_string_id || racket.current_main_string_id);
          const crossStringId = Number(body.cross_string_id || racket.current_cross_string_id || mainStringId);
          const mainString = db.getStringById(mainStringId);
          const crossString = db.getStringById(crossStringId);
          if (!mainString || !crossString) {
            throw new ValidationError('Valid main and cross strings are required for calibration.');
          }
          let factor;
          try {
            factor = calculateCalibrationFactor({
              knownTensionLbs: body.known_tension_lbs,
              frequencyHz: body.frequency_hz,
              headSizeSqIn: racket.head_size_sqin,
              mainsCount: racket.mains_count,
              crossesCount: racket.crosses_count,
              mainLinearDensityGM: mainString.linear_density_g_m,
              crossLinearDensityGM: crossString.linear_density_g_m,
              aspectRatio: racket.aspect_ratio,
            });
          } catch (err) {
            throw new ValidationError(err.message);
          }

          const updated = db.updateRacket(id, { calibration_factor: factor });
          return sendJson(res, 200, { racket: updated, calibration_factor: factor });
        }

        const racketMatch = pathname.match(/^\/api\/rackets\/(\d+)$/);
        if (racketMatch) {
          const id = Number(racketMatch[1]);
          if (method === 'GET') {
            const found = db.getRacketById(id);
            return found ? sendJson(res, 200, { racket: found }) : sendJson(res, 404, { error: 'Racket not found' });
          }
          if (method === 'PUT' || method === 'PATCH') {
            const body = await readJsonBody(req);
            const updated = db.updateRacket(id, body);
            return updated ? sendJson(res, 200, { racket: updated }) : sendJson(res, 404, { error: 'Racket not found' });
          }
          if (method === 'DELETE') {
            const result = db.deleteRacket(id);
            return result.deleted ? sendJson(res, 200, { deleted: true }) : sendJson(res, 404, { error: 'Racket not found' });
          }
        }

        // Measurements CRUD + CSV Export
        if (pathname === '/api/measurements/export.csv' && method === 'GET') {
          const racketId = url.searchParams.get('racket_id');
          const rows = db.listMeasurements({ racket_id: racketId || undefined });
          const header = [
            'id',
            'measured_at',
            'racket_name',
            'racket_brand',
            'racket_model',
            'head_size_sqin',
            'pattern',
            'main_string',
            'cross_string',
            'frequency_hz',
            'frequency_std_hz',
            'tap_count',
            'tap_measurements',
            'tension_lbs',
            'tension_kg',
            'target_tension_lbs',
            'retention_percent',
            'hours_played',
            'confidence_db',
            'source',
            'strung_at',
            'notes',
          ];
          const lines = [header.join(',')];
          for (const m of rows) {
            const tapSummary = (m.tap_measurements || [])
              .map((t) => `${t.frequency_hz}Hz (${t.snr_db}dB)`)
              .join('; ');
            lines.push([
              m.id,
              m.measured_at,
              m.racket_name,
              m.racket_brand,
              m.racket_model,
              m.head_size_sqin,
              `${m.mains_count}x${m.crosses_count}`,
              `${m.main_string_brand} ${m.main_string_model}`,
              m.cross_string_brand ? `${m.cross_string_brand} ${m.cross_string_model}` : `${m.main_string_brand} ${m.main_string_model}`,
              m.frequency_hz,
              m.frequency_std_hz ?? '',
              (m.tap_measurements || []).length,
              tapSummary,
              m.tension_lbs,
              m.tension_kg,
              m.target_tension_lbs ?? '',
              m.retention_percent ?? '',
              m.hours_played,
              m.confidence_db,
              m.source,
              m.strung_at ?? '',
              m.notes,
            ].map(csvEscape).join(','));
          }
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="tennis-tension-measurements.csv"',
          });
          res.end(lines.join('\n'));
          return;
        }

        if (pathname === '/api/measurements' && method === 'GET') {
          const racketId = url.searchParams.get('racket_id') || undefined;
          const stringId = url.searchParams.get('string_id') || undefined;
          return sendJson(res, 200, {
            measurements: db.listMeasurements({ racket_id: racketId, string_id: stringId }),
          });
        }
        if (pathname === '/api/measurements' && method === 'POST') {
          const body = await readJsonBody(req);
          const created = db.createMeasurement(body);
          return sendJson(res, 201, { measurement: created });
        }
        const measurementMatch = pathname.match(/^\/api\/measurements\/(\d+)$/);
        if (measurementMatch) {
          const id = Number(measurementMatch[1]);
          if (method === 'GET') {
            const found = db.getMeasurementById(id);
            return found ? sendJson(res, 200, { measurement: found }) : sendJson(res, 404, { error: 'Measurement not found' });
          }
          if (method === 'DELETE') {
            const result = db.deleteMeasurement(id);
            return result.deleted ? sendJson(res, 200, { deleted: true }) : sendJson(res, 404, { error: 'Measurement not found' });
          }
        }

        return sendJson(res, 404, { error: 'API endpoint not found' });
      }

      // ---------- Shared physics module ----------
      if (pathname === '/js/physics.js' && method === 'GET') {
        return serveStaticFile(res, PHYSICS_FILE);
      }

      // ---------- Static Frontend Assets ----------
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const safePath = pathname === '/' ? '/index.html' : pathname;
      const resolvedPath = path.resolve(PUBLIC_DIR, `.${safePath}`);
      if (!resolvedPath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
        return serveStaticFile(res, resolvedPath);
      }

      // SPA fallback to index.html for unknown non-file routes
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    } catch (err) {
      return sendError(res, err);
    }
  });
}

// Start server when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  const dbPath = process.env.DB_PATH || undefined;
  const db = new TensionDatabase(dbPath);
  const server = createAppServer(db);
  server.listen(port, host, () => {
    console.log(`StringPulse Tension Meter running at http://${host}:${port}`);
    console.log(`SQLite database: ${db.dbPath}`);
  });

  process.on('SIGINT', () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  });
}
