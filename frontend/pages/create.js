/* pages/create.js */
function initCreatePage() {
  const root = document.getElementById('create-root');

  root.innerHTML = `
    <div class="page-header">
      <div class="page-title">Create <span>Identity</span></div>
      <div class="page-sub">Register a new student, faculty, staff, or external identity</div>
    </div>
    <div class="card">
      <div class="card-header"><span class="card-title">Identity Form</span></div>
      <div class="card-body">
        <form id="create-form" autocomplete="off">

          <div class="form-section">
            <div class="form-section-title">Core Information</div>
            <div class="form-grid" id="core-fields-grid"></div>
          </div>

          <div id="detail-section" class="hidden">
            <div class="form-section" style="margin-top:8px">
              <div class="form-section-title" id="detail-section-title">Type Details</div>
              <div class="form-grid" id="detail-fields-grid"></div>
            </div>
          </div>

          <div class="btn-row">
            <button type="submit" class="btn btn-primary" id="create-submit-btn">
              <span>Create Identity</span>
            </button>
            <button type="button" class="btn btn-secondary" id="create-reset-btn">Reset</button>
          </div>
          <div class="error-box" id="create-errors"></div>
        </form>
      </div>
    </div>`;

  const form        = root.querySelector('#create-form');
  const coreGrid    = root.querySelector('#core-fields-grid');
  const detailGrid  = root.querySelector('#detail-fields-grid');
  const detailSec   = root.querySelector('#detail-section');
  const detailTitle = root.querySelector('#detail-section-title');
  const errBox      = root.querySelector('#create-errors');
  const submitBtn   = root.querySelector('#create-submit-btn');

  /* Render core fields */
  coreGrid.innerHTML = renderFields(CORE_FIELDS, {});
  bindTagInputs(coreGrid);

  /* Wire up type → sub-category and detail fields */
  function getTypeEl()  { return form.querySelector('[name=identity_type]'); }
  function getSubEl()   { return form.querySelector('[name=sub_category]'); }

  function onTypeChange() {
    const type = getTypeEl()?.value;
    const subEl = getSubEl();
    if (!subEl) return;
    const subs = SUB_CATEGORIES[type] || [];
    subEl.innerHTML = `<option value="">— select —</option>` +
      subs.map(s => `<option value="${s}">${s.replace(/_/g,' ')}</option>`).join('');
    renderDetail(type, '');
  }

  function onSubChange() {
    const type = getTypeEl()?.value;
    const sub  = getSubEl()?.value;
    renderDetail(type, sub);
  }

  function renderDetail(type, sub) {
    if (!type) { detailSec.classList.add('hidden'); return; }
    const typeLabels = { student:'Student', faculty:'Faculty', staff:'Staff', external:'External' };
    detailTitle.textContent = (typeLabels[type] || type) + ' Details';
    detailSec.classList.remove('hidden');
    const fields = filterDetailFields(DETAIL_FIELDS[type] || [], sub);
    detailGrid.innerHTML = renderFields(fields, {});
    bindTagInputs(detailGrid);
  }

  getTypeEl()?.addEventListener('change', onTypeChange);
  form.addEventListener('change', e => {
    clearFieldErrors(form);
    if (e.target.name === 'identity_type') onTypeChange();
    if (e.target.name === 'sub_category')  onSubChange();
  });
  form.addEventListener('input', () => clearFieldErrors(form));

  /* Submit */
  form.addEventListener('submit', async e => {
    e.preventDefault();
    clearFieldErrors(form);
    errBox.classList.remove('show');
    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Creating…';

    const raw  = collectForm(form);
    const type = raw.identity_type;
    const sub  = raw.sub_category;

    const body = {};
    CORE_FIELDS.map(f => f.name).forEach(k => {
      if (raw[k] !== '' && raw[k] !== undefined) body[k] = raw[k];
    });

    const detailKeys = filterDetailFields(DETAIL_FIELDS[type] || [], sub).map(f => f.name);
    const detail = {};
    detailKeys.forEach(k => {
      if (raw[k] !== '' && raw[k] !== undefined) detail[k] = raw[k];
    });
    if (Object.keys(detail).length) body.detail = detail;

    try {
      const res = await api.create(body);
      showToast(`✓ Created: ${res.data.identity_id}`, 'success');
      form.reset();
      detailSec.classList.add('hidden');
      getSubEl().innerHTML = '<option value="">— select —</option>';
      openProfileModal(res.data.identity_id);
    } catch(err) {
      const msgs = err.errors || [err.message];
      showFieldErrors(msgs, form, errBox);
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = 'Create Identity';
    }
  });

  root.querySelector('#create-reset-btn').addEventListener('click', () => {
    form.reset();
    clearFieldErrors(form);
    detailSec.classList.add('hidden');
    detailGrid.innerHTML = '';
    errBox.classList.remove('show');
    const subEl = getSubEl();
    if (subEl) subEl.innerHTML = '<option value="">— select —</option>';
  });
}