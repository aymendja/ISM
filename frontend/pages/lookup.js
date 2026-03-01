/* pages/lookup.js */
function initLookupPage() {
  const root = document.getElementById('lookup-root');
  root.innerHTML = `
    <div class="page-header">
      <div class="page-title">Lookup <span>by ID</span></div>
      <div class="page-sub">Enter an identity ID to load the full profile</div>
    </div>
    <div class="card" style="max-width:500px">
      <div class="card-body">
        <div class="form-group">
          <label>Identity ID</label>
          <div style="display:flex;gap:8px">
            <input type="text" id="lookup-id-input" placeholder="e.g. STU202400001" style="text-transform:uppercase;font-family:var(--mono)" />
            <button class="btn btn-primary" id="lookup-btn">Load</button>
          </div>
        </div>
      </div>
    </div>
    <div id="lookup-result" style="margin-top:20px"></div>`;

  const inp = root.querySelector('#lookup-id-input');
  const btn = root.querySelector('#lookup-btn');
  const res = root.querySelector('#lookup-result');

  async function doLookup() {
    const id = inp.value.trim().toUpperCase();
    if (!id) return;
    res.innerHTML = `<div style="padding:20px"><div class="spinner"></div></div>`;
    try {
      const data = await api.getById(id);
      renderProfile(data.data, res);
    } catch(e) {
      res.innerHTML = `<div class="error-box show">⚠ ${e.message}</div>`;
    }
  }
  btn.addEventListener('click', doLookup);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') doLookup(); });
}

/* ── Full profile renderer (used by lookup page AND modal) ── */
function renderProfile(d, container) {
  const type = d.identity_type;
  const sub  = d.sub_category;
  const allDetailFields = DETAIL_FIELDS[type] || [];
  const visibleDetailFields = filterDetailFields(allDetailFields, sub);

  const typeColors = {
    student:  { color:'var(--c-student)',  bg:'rgba(96,165,250,.12)' },
    faculty:  { color:'var(--c-faculty)',  bg:'rgba(167,139,250,.12)' },
    staff:    { color:'var(--c-staff)',    bg:'rgba(251,146,60,.12)' },
    external: { color:'var(--c-external)', bg:'rgba(244,114,182,.12)' },
  };
  const tc = typeColors[type] || { color:'var(--accent)', bg:'var(--accent-bg)' };

  container.innerHTML = `
    <div class="card">
      <div class="card-body">

        <div class="profile-header">
          <div class="profile-avatar" style="background:${tc.bg};color:${tc.color};border:2px solid ${tc.color}">
            ${(d.first_name[0]+d.last_name[0]).toUpperCase()}
          </div>
          <div class="profile-meta">
            <h2>${escHtml(d.first_name)} ${escHtml(d.last_name)}</h2>
            <div class="meta-row">
              <span class="id-chip chip-${type}">${d.identity_id}</span>
              ${typeBadge(type, sub)}
              ${statusBadge(d.status)}
            </div>
          </div>
        </div>

        <div class="tabs">
          <button class="tab-btn active" data-tab="info">Profile</button>
          <button class="tab-btn" data-tab="edit">Edit</button>
          <button class="tab-btn" data-tab="status">Status</button>
          <button class="tab-btn" data-tab="fhistory">Field History</button>
          <button class="tab-btn" data-tab="shistory">Status History</button>
          <button class="tab-btn tab-danger" data-tab="danger">Danger Zone</button>
        </div>

        <!-- INFO TAB -->
        <div class="tab-panel active" data-panel="info">
          <div class="section-label">Core</div>
          <div class="profile-grid">
            ${pf('Date of Birth',  fmtDate(d.date_of_birth))}
            ${pf('Place of Birth', d.place_of_birth)}
            ${pf('Nationality',    d.nationality)}
            ${pf('Gender',         d.gender)}
            ${pf('Email',          d.personal_email)}
            ${pf('Phone',          d.phone_number, true)}
            ${pf('Created',        fmtTS(d.created_at))}
            ${pf('Updated',        fmtTS(d.updated_at))}
          </div>
          ${renderDetailReadonly(visibleDetailFields, d)}
        </div>

        <!-- EDIT TAB -->
        <div class="tab-panel" data-panel="edit">
          ${renderEditForm(d, visibleDetailFields)}
        </div>

        <!-- STATUS TAB -->
        <div class="tab-panel" data-panel="status">
          ${renderStatusPanel(d)}
        </div>

        <!-- FIELD HISTORY TAB -->
        <div class="tab-panel" data-panel="fhistory">
          <button class="btn btn-secondary btn-sm" id="load-fh">Load Field History</button>
          <div id="fh-content" style="margin-top:14px"></div>
        </div>

        <!-- STATUS HISTORY TAB -->
        <div class="tab-panel" data-panel="shistory">
          <button class="btn btn-secondary btn-sm" id="load-sh">Load Status History</button>
          <div id="sh-content" style="margin-top:14px"></div>
        </div>

        <!-- DANGER ZONE TAB -->
        <div class="tab-panel" data-panel="danger">
          ${renderDangerPanel(d)}
        </div>

      </div>
    </div>`;

  /* bind tabs */
  bindTabs(container);

  /* bind all interactive panels */
  bindEditForm(container, d, visibleDetailFields);
  bindStatusPanel(container, d);
  bindHistoryLoaders(container, d.identity_id);
  bindDangerPanel(container, d);
}

/* ── profile field helper ── */
function pf(label, value, mono = false) {
  const cls = mono ? ' class="field-value mono"' : ' class="field-value"';
  return `<div class="field-row">
    <div class="field-label">${label}</div>
    <div${cls}>${escHtml(String(value||'—'))}</div>
  </div>`;
}

function renderDetailReadonly(fields, d) {
  if (!fields.length) return '';
  const rows = fields.map(f => {
    let v = d[f.name];
    if (Array.isArray(v))          v = v.join(', ');
    else if (typeof v === 'boolean') v = v ? 'Yes' : 'No';
    else if (f.type === 'date')    v = fmtDate(v);
    return pf(f.label, v);
  }).join('');
  return `<div class="section-label" style="margin-top:8px">Type Details</div>
    <div class="profile-grid">${rows}</div>`;
}

/* ── Edit form ── */
function renderEditForm(d, visibleDetailFields) {
  return `<form id="edit-form">
    <div class="form-section">
      <div class="form-section-title">Core Fields</div>
      <div class="form-grid">${renderFields(CORE_UPDATE_FIELDS, d)}</div>
    </div>
    ${visibleDetailFields.length ? `
    <div class="form-section" style="margin-top:8px">
      <div class="form-section-title">Type-specific Details</div>
      <div class="form-grid">${renderFields(visibleDetailFields, d)}</div>
    </div>` : ''}
    <div class="btn-row">
      <button type="submit" class="btn btn-primary btn-sm">Save Changes</button>
    </div>
    <div class="error-box" id="edit-err"></div>
  </form>`;
}

function bindEditForm(container, d, visibleDetailFields) {
  const form = container.querySelector('#edit-form');
  if (!form) return;
  bindTagInputs(form);

  form.addEventListener('input',  () => clearFieldErrors(form));
  form.addEventListener('change', () => clearFieldErrors(form));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = container.querySelector('#edit-err');
    clearFieldErrors(form);
    errEl.classList.remove('show');
    const raw = collectForm(form);

    const body = {};
    CORE_UPDATE_FIELDS.map(f=>f.name).forEach(k => {
      if (raw[k] !== '' && raw[k] !== undefined) body[k] = raw[k];
    });
    const detailKeys = visibleDetailFields.map(f=>f.name);
    const detail = {};
    detailKeys.forEach(k => {
      if (raw[k] !== '' && raw[k] !== undefined) detail[k] = raw[k];
    });
    if (Object.keys(detail).length) body.detail = detail;

    try {
      await api.update(d.identity_id, body);
      showToast('✓ Identity updated', 'success');
      const res = await api.getById(d.identity_id);
      renderProfile(res.data, container);
    } catch(err) {
      const msgs = err.errors || [err.message];
      showFieldErrors(msgs, form, errEl);
    }
  });
}

/* ── Status panel ── */
function renderStatusPanel(d) {
  const allowed = STATUS_TRANSITIONS[d.status] || [];
  if (!allowed.length) {
    return `<div style="background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:16px 18px;display:flex;align-items:center;gap:10px">
      <div>${statusBadge(d.status)}</div>
      <div style="color:var(--text2);font-size:13px">This is a terminal state — no further transitions are allowed.</div>
    </div>`;
  }
  return `
    <div class="status-flow">
      ${statusBadge(d.status)}
      <span class="status-arrow">→</span>
      <select id="new-status-sel" style="width:auto">
        ${allowed.map(s=>`<option value="${s}">${s}</option>`).join('')}
      </select>
    </div>
    <form id="status-form">
      <div class="form-grid">
        <div class="form-group">
          <label>Reason <span style="color:var(--text3);text-transform:none;font-weight:400">(optional)</span></label>
          <input type="text" name="reason" placeholder="e.g. Documents verified" />
        </div>
        <div class="form-group">
          <label>Changed By <span style="color:var(--text3);text-transform:none;font-weight:400">(optional)</span></label>
          <input type="text" name="changed_by" placeholder="Admin username" />
        </div>
      </div>
      <div class="btn-row">
        <button type="submit" class="btn btn-primary btn-sm">Apply Status Change</button>
      </div>
      <div class="error-box" id="status-err"></div>
    </form>`;
}

function bindStatusPanel(container, d) {
  const form = container.querySelector('#status-form');
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const errEl   = container.querySelector('#status-err');
    const newStat = container.querySelector('#new-status-sel').value;
    const raw     = collectForm(form);
    const body    = { new_status: newStat };
    if (raw.reason)     body.reason     = raw.reason;
    if (raw.changed_by) body.changed_by = raw.changed_by;
    try {
      await api.changeStatus(d.identity_id, body);
      showToast(`✓ Status → ${newStat}`, 'success');
      const res = await api.getById(d.identity_id);
      renderProfile(res.data, container);
    } catch(err) {
      const msgs = err.errors || [err.message];
      errEl.innerHTML = `<strong>Status change failed:</strong>${msgs.map(m=>`<div>⚠ ${escHtml(m)}</div>`).join('')}`;
      errEl.classList.add('show');
    }
  });
}

/* ── History loaders ── */
function bindHistoryLoaders(container, id) {
  container.querySelector('#load-fh').addEventListener('click', async () => {
    const el = container.querySelector('#fh-content');
    el.innerHTML = `<div class="spinner"></div>`;
    try {
      const res = await api.getHistory(id);
      if (!res.data.length) { el.innerHTML = '<div style="color:var(--text2);font-size:13px">No field changes recorded yet.</div>'; return; }
      el.innerHTML = `
        <div class="history-item history-header">
          <div>Field</div><div>Old Value</div><div>New Value</div><div>Changed At</div>
        </div>` +
        res.data.map(h => `
          <div class="history-item">
            <div class="history-field">${h.field_name}</div>
            <div class="history-old">${escHtml(String(h.old_value??'—'))}</div>
            <div class="history-new">${escHtml(String(h.new_value??'—'))}</div>
            <div class="history-date">${fmtTS(h.changed_at)}${h.changed_by ? '\n'+h.changed_by : ''}</div>
          </div>`).join('');
    } catch(e) { el.innerHTML = `<div class="error-box show">⚠ ${e.message}</div>`; }
  });

  container.querySelector('#load-sh').addEventListener('click', async () => {
    const el = container.querySelector('#sh-content');
    el.innerHTML = `<div class="spinner"></div>`;
    try {
      const res = await api.getStatusHistory(id);
      if (!res.data.length) { el.innerHTML = '<div style="color:var(--text2);font-size:13px">No status changes recorded yet.</div>'; return; }
      el.innerHTML = `
        <div class="history-item history-header">
          <div>Old Status</div><div>New Status</div><div>Reason</div><div>Changed At</div>
        </div>` +
        res.data.map(h => `
          <div class="history-item">
            <div>${statusBadge(h.old_status)}</div>
            <div>${statusBadge(h.new_status)}</div>
            <div style="color:var(--text2);font-size:12px">${escHtml(h.reason||'—')}${h.changed_by ? ` <span style="color:var(--text3)">(${h.changed_by})</span>` : ''}</div>
            <div class="history-date">${fmtTS(h.changed_at)}</div>
          </div>`).join('');
    } catch(e) { el.innerHTML = `<div class="error-box show">⚠ ${e.message}</div>`; }
  });
}

/* ── Danger panel ── */
function renderDangerPanel(d) {
  return `<div class="danger-zone">
    <div class="danger-zone-title">⚠ Danger Zone</div>
    <p>
      Permanently deletes <strong>${d.identity_id}</strong> (${escHtml(d.first_name+' '+d.last_name)})
      and all associated records (details, audit history, status history) via CASCADE.<br/>
      This action <strong>cannot be undone</strong>. Consider changing status to
      <code style="font-family:var(--mono);font-size:11px">inactive</code> or
      <code style="font-family:var(--mono);font-size:11px">archived</code> instead.
    </p>
    <button class="btn btn-danger btn-sm" id="delete-btn">Delete ${d.identity_id}</button>
    <div class="error-box" id="delete-err"></div>
  </div>`;
}

function bindDangerPanel(container, d) {
  const btn = container.querySelector('#delete-btn');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    if (!confirm(`Permanently delete ${d.identity_id} — ${d.first_name} ${d.last_name}?\nThis CANNOT be undone.`)) return;
    const errEl = container.querySelector('#delete-err');
    btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      await api.remove(d.identity_id);
      showToast(`✓ Deleted ${d.identity_id}`, 'success');
      closeModal();
      container.innerHTML = '';
    } catch(e) {
      errEl.innerHTML = `⚠ ${e.message}`;
      errEl.classList.add('show');
      btn.disabled = false; btn.textContent = `Delete ${d.identity_id}`;
    }
  });
}

/* ── Tabs ── */
function bindTabs(container) {
  const tabs   = container.querySelectorAll('.tab-btn');
  const panels = container.querySelectorAll('.tab-panel');
  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(x => x.classList.remove('active'));
    panels.forEach(x => x.classList.remove('active'));
    t.classList.add('active');
    container.querySelector(`[data-panel="${t.dataset.tab}"]`).classList.add('active');
  }));
}