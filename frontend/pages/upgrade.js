/* pages/upgrade.js */
function initUpgradePage() {
  const root = document.getElementById('upgrade-root');
  if (!root) return;

  root.innerHTML = `
    <div class="page-header">
      <div class="page-title">Upgrade <span>Identity</span></div>
      <div class="page-sub">Promote or move an existing identity to a new role while keeping audit trail</div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="card-body">
        <div class="form-group" style="max-width:520px">
          <label>Source Identity ID</label>
          <div style="display:flex;gap:8px">
            <input type="text" id="up-source-id" placeholder="e.g. STU202400001" style="text-transform:uppercase;font-family:var(--mono)" />
            <button class="btn btn-secondary" id="up-load-btn">Load</button>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-body">
        <form id="upgrade-form">
          <div class="form-section">
            <div class="form-section-title">New Role</div>
            <div class="form-grid">
              <div class="form-group" data-field="new_type">
                <label for="up-new-type">New Type <span class="req">*</span></label>
                <select id="up-new-type" name="new_type" required>
                  <option value="">— select —</option>
                  ${IDENTITY_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
                </select>
              </div>
              <div class="form-group" data-field="new_sub_category">
                <label for="up-new-sub">New Sub-category <span class="req">*</span></label>
                <select id="up-new-sub" name="new_sub_category" required>
                  <option value="">— select —</option>
                </select>
              </div>
            </div>
          </div>

          <div class="form-section">
            <div class="form-section-title">Common Fields</div>
            <div class="form-grid" id="up-core-fields"></div>
          </div>

          <div class="form-section">
            <div class="form-section-title">Detail Fields</div>
            <div class="form-grid" id="up-detail-fields"></div>
          </div>

          <div class="btn-row">
            <button type="submit" class="btn btn-primary">Upgrade Identity</button>
          </div>
          <div class="error-box" id="up-err"></div>
        </form>
      </div>
    </div>

    <div id="up-success" style="margin-top:16px"></div>
  `;

  const sourceIdEl = root.querySelector('#up-source-id');
  const loadBtn = root.querySelector('#up-load-btn');
  const form = root.querySelector('#upgrade-form');
  const errEl = root.querySelector('#up-err');
  const successEl = root.querySelector('#up-success');
  const newTypeEl = root.querySelector('#up-new-type');
  const newSubEl = root.querySelector('#up-new-sub');
  const coreWrap = root.querySelector('#up-core-fields');
  const detailWrap = root.querySelector('#up-detail-fields');

  const upgradeCoreFields = CORE_FIELDS.filter(
    f => f.name !== 'identity_type' && f.name !== 'sub_category'
  );
  const UPGRADE_DETAIL_FIELD_NAMES = {
    faculty: ['rank', 'employment_category', 'appointment_start_date', 'primary_department', 'contract_type', 'contract_start_date', 'habilitation', 'teaching_hours_per_year'],
    staff: ['assigned_department', 'job_title', 'grade', 'entry_date'],
    student: ['program', 'entry_year', 'faculty_name', 'department', 'group_name', 'scholarship'],
    external: ['company_name', 'access_purpose', 'access_start_date', 'access_end_date', 'graduation_year', 'graduated_program'],
  };
  coreWrap.innerHTML = renderFields(upgradeCoreFields);

  function resetDetailFields() {
    detailWrap.innerHTML = '';
  }

  function setSubOptions(type, selected = '') {
    const subs = SUB_CATEGORIES[type] || [];
    newSubEl.innerHTML = '<option value="">— select —</option>' +
      subs.map(s => `<option value="${s}" ${s === selected ? 'selected' : ''}>${s}</option>`).join('');
  }

  function renderDetailByType(type, sub, data = {}) {
    const allow = UPGRADE_DETAIL_FIELD_NAMES[type] || [];
    const fields = filterDetailFields(DETAIL_FIELDS[type] || [], sub).filter(f => allow.includes(f.name));
    detailWrap.innerHTML = renderFields(fields, data);
    bindTagInputs(form);
  }

  function fillCommonFromIdentity(data) {
    const map = [
      'first_name', 'last_name', 'date_of_birth', 'place_of_birth',
      'nationality', 'gender', 'personal_email', 'phone_number'
    ];
    map.forEach(k => {
      const el = form.querySelector(`[name="${k}"]`);
      if (el && data[k] !== undefined && data[k] !== null) {
        el.value = String(data[k]);
      }
    });
  }

  function fillDetailFromIdentity(type, sub, data) {
    const allow = UPGRADE_DETAIL_FIELD_NAMES[type] || [];
    const visible = filterDetailFields(DETAIL_FIELDS[type] || [], sub).filter(f => allow.includes(f.name));
    visible.forEach(f => {
      const val = data[f.name];
      if (val === undefined || val === null) return;
      if (f.type === 'checkbox') {
        const cb = form.querySelector(`input[type="checkbox"][name="${f.name}"]`);
        if (cb) cb.checked = Boolean(val);
      } else if (f.type === 'tags') {
        const hidden = form.querySelector(`input[type="hidden"][name="${f.name}"]`);
        if (hidden) hidden.value = Array.isArray(val) ? val.join(',') : String(val);
      } else {
        const input = form.querySelector(`[name="${f.name}"]`);
        if (input) input.value = String(val);
      }
    });
    bindTagInputs(form);
  }

  let sourceIdentity = null;

  async function loadSource() {
    const id = sourceIdEl.value.trim().toUpperCase();
    if (!id) return;
    errEl.classList.remove('show');
    errEl.innerHTML = '';
    successEl.innerHTML = '';
    loadBtn.disabled = true;
    loadBtn.textContent = 'Loading…';
    try {
      const res = await api.getById(id);
      sourceIdentity = res.data;
      fillCommonFromIdentity(sourceIdentity);

      // Default to a different type if possible
      const fallbackType = IDENTITY_TYPES.find(t => t !== sourceIdentity.identity_type) || '';
      if (!newTypeEl.value || newTypeEl.value === sourceIdentity.identity_type) {
        newTypeEl.value = fallbackType;
      }
      setSubOptions(newTypeEl.value);
      if (newSubEl.options.length > 1 && !newSubEl.value) {
        newSubEl.selectedIndex = 1;
      }
      renderDetailByType(newTypeEl.value, newSubEl.value || '');
      fillDetailFromIdentity(newTypeEl.value, newSubEl.value || '', sourceIdentity);
      showToast(`Loaded ${id}`, 'success');
    } catch (e) {
      const msgs = e.errors || [e.message];
      const msg = e.status === 404 ? 'Identity not found' : msgs.join('\n');
      errEl.innerHTML = `<div>⚠ ${escHtml(msg)}</div>`;
      errEl.classList.add('show');
      sourceIdentity = null;
      resetDetailFields();
    } finally {
      loadBtn.disabled = false;
      loadBtn.textContent = 'Load';
    }
  }

  loadBtn.addEventListener('click', loadSource);
  sourceIdEl.addEventListener('keydown', e => { if (e.key === 'Enter') loadSource(); });

  newTypeEl.addEventListener('change', () => {
    const type = newTypeEl.value;
    setSubOptions(type);
    renderDetailByType(type, '');
    if (sourceIdentity) fillDetailFromIdentity(type, '', sourceIdentity);
  });

  newSubEl.addEventListener('change', () => {
    const type = newTypeEl.value;
    const sub = newSubEl.value;
    renderDetailByType(type, sub);
    if (sourceIdentity) fillDetailFromIdentity(type, sub, sourceIdentity);
  });

  form.addEventListener('input', () => clearFieldErrors(form));
  form.addEventListener('change', () => clearFieldErrors(form));

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!sourceIdentity || !sourceIdentity.identity_id) {
      errEl.innerHTML = '<div>⚠ Load a source identity first.</div>';
      errEl.classList.add('show');
      return;
    }

    clearFieldErrors(form);
    errEl.classList.remove('show');
    errEl.innerHTML = '';

    const raw = collectForm(form);
    const type = raw.new_type;
    const sub = raw.new_sub_category;
    const allow = UPGRADE_DETAIL_FIELD_NAMES[type] || [];
    const detailFields = filterDetailFields(DETAIL_FIELDS[type] || [], sub).filter(f => allow.includes(f.name));

    const body = {
      new_type: type,
      new_sub_category: sub,
      first_name: raw.first_name,
      last_name: raw.last_name,
      date_of_birth: raw.date_of_birth,
      place_of_birth: raw.place_of_birth,
      nationality: raw.nationality,
      gender: raw.gender,
      personal_email: raw.personal_email,
      phone_number: raw.phone_number,
      detail: {}
    };

    detailFields.forEach(f => {
      const val = raw[f.name];
      if (val !== '' && val !== undefined) body.detail[f.name] = val;
    });

    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Upgrading…';

    try {
      const res = await api.upgrade(sourceIdentity.identity_id, body);
      showUpgradeSuccess(res);
      showToast('✓ Identity upgraded', 'success');
    } catch (e) {
      const msgs = e.errors || [e.message];
      showFieldErrors(msgs, form, errEl);
      if (e.status === 404) {
        errEl.innerHTML = '<div>⚠ Identity not found</div>';
        errEl.classList.add('show');
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Upgrade Identity';
    }
  });

  function showUpgradeSuccess(res) {
    const oldId = res.data?.old_identity || {};
    const newId = res.data?.new_identity || {};
    successEl.innerHTML = `
      <div class="card" style="margin-bottom:14px">
        <div class="card-body">
          <div class="upgrade-success-banner">✓ ${escHtml(res.message || 'Identity upgraded successfully')}</div>
        </div>
      </div>

      <div class="upgrade-result-grid">
        <div class="card">
          <div class="card-header">
            <div class="card-title">Previous Identity</div>
            ${statusBadge('inactive')}
          </div>
          <div class="card-body">
            ${renderUpgradeProfile(oldId)}
          </div>
        </div>
        <div class="card">
          <div class="card-header">
            <div class="card-title">New Identity</div>
            ${statusBadge('pending')}
          </div>
          <div class="card-body">
            ${renderUpgradeProfile(newId)}
          </div>
        </div>
      </div>
    `;
  }
}

function renderUpgradeProfile(d) {
  const entries = Object.entries(d || {});
  if (!entries.length) return '<div class="empty-state"><p>No identity data</p></div>';

  const coreFirst = [
    'identity_id', 'identity_type', 'sub_category', 'status',
    'first_name', 'last_name', 'date_of_birth', 'place_of_birth',
    'nationality', 'gender', 'personal_email', 'phone_number', 'upgraded_from_id'
  ];

  entries.sort((a, b) => {
    const ai = coreFirst.indexOf(a[0]);
    const bi = coreFirst.indexOf(b[0]);
    const av = ai === -1 ? 999 : ai;
    const bv = bi === -1 ? 999 : bi;
    return av - bv || a[0].localeCompare(b[0]);
  });

  const rows = entries.map(([k, v]) => {
    let value = v;
    if (Array.isArray(v)) value = v.join(', ');
    if (typeof v === 'boolean') value = v ? 'Yes' : 'No';
    if (k.includes('date') && v) value = fmtDate(v);
    if (k.endsWith('_at') && v) value = fmtTS(v);
    return pf(k.replace(/_/g, ' '), String(value ?? '—'), k === 'identity_id' || k === 'phone_number');
  }).join('');

  return `<div class="profile-grid">${rows}</div>`;
}
