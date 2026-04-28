/* api.js — thin wrapper around fetch for the IMS API */
const API_BASE = 'http://localhost:3000';

const api = {
  async request(method, path, body) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
    };
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(`${API_BASE}${path}`, opts);
    const data = await res.json();
    if (!res.ok) {
      // API returns either { errors: [...] }, { error: [...] }, or { message: "..." }
      const raw = data.errors || data.error || (data.message ? [data.message] : ['Unknown error']);
      const msgs = Array.isArray(raw) ? raw : [raw];
      throw Object.assign(new Error(msgs.join('\n')), { errors: msgs, status: res.status });
    }
    return data;
  },

  health() {
    return fetch(`${API_BASE}/health`).then(r => r.json());
  },

  // Identities
  create(body)              { return api.request('POST',   '/api/identities', body); },
  getById(id)               { return api.request('GET',    `/api/identities/${id}`); },
  search(params)            { return api.request('GET',    `/api/identities?${new URLSearchParams(params)}`); },
  update(id, body)          { return api.request('PATCH',  `/api/identities/${id}`, body); },
  upgrade(id, body)         { return api.request('POST',   `/api/identities/${id}/upgrade`, body); },
  changeStatus(id, body)    { return api.request('PATCH',  `/api/identities/${id}/status`, body); },
  remove(id)                { return api.request('DELETE', `/api/identities/${id}`); },
  getHistory(id)            { return api.request('GET',    `/api/identities/${id}/history`); },
  getStatusHistory(id)      { return api.request('GET',    `/api/identities/${id}/status-history`); },
};