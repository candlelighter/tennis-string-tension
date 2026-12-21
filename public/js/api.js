/**
 * Frontend REST API client for StringPulse SQLite backend.
 */

async function request(url, options = {}) {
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

export const api = {
  getSummary: () => request('/api/summary'),

  // Strings
  listStrings: () => request('/api/strings').then((d) => d.strings),
  createString: (payload) => request('/api/strings', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.string),
  updateString: (id, payload) => request(`/api/strings/${id}`, { method: 'PUT', body: JSON.stringify(payload) }).then((d) => d.string),
  deleteString: (id) => request(`/api/strings/${id}`, { method: 'DELETE' }),

  // Rackets
  listRackets: () => request('/api/rackets').then((d) => d.rackets),
  createRacket: (payload) => request('/api/rackets', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.racket),
  updateRacket: (id, payload) => request(`/api/rackets/${id}`, { method: 'PUT', body: JSON.stringify(payload) }).then((d) => d.racket),
  deleteRacket: (id) => request(`/api/rackets/${id}`, { method: 'DELETE' }),
  calibrateRacket: (id, payload) => request(`/api/rackets/${id}/calibrate`, { method: 'POST', body: JSON.stringify(payload) }),

  // Measurements
  listMeasurements: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.racket_id) qs.set('racket_id', String(params.racket_id));
    if (params.string_id) qs.set('string_id', String(params.string_id));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/measurements${query}`).then((d) => d.measurements);
  },
  createMeasurement: (payload) =>
    request('/api/measurements', { method: 'POST', body: JSON.stringify(payload) }).then((d) => d.measurement),
  deleteMeasurement: (id) => request(`/api/measurements/${id}`, { method: 'DELETE' }),
};
