/* forms.js — field definitions and dynamic form rendering */

const IDENTITY_TYPES = ['student', 'faculty', 'staff', 'external'];

const SUB_CATEGORIES = {
  student:  ['undergraduate', 'continuing_education', 'phd', 'international_exchange'],
  faculty:  ['tenured', 'adjunct_part_time', 'visiting_researcher'],
  staff:    ['administrative', 'technical', 'temporary'],
  external: ['contractor_vendor', 'alumni'],
};

const STATUS_TRANSITIONS = {
  pending:   ['active'],
  active:    ['suspended', 'inactive'],
  suspended: ['active'],
  inactive:  ['archived'],
  archived:  [],
};

/* ── CORE CREATE fields ── */
const CORE_FIELDS = [
  { name:'identity_type', label:'Identity Type', type:'select', options: IDENTITY_TYPES, req: true },
  { name:'sub_category',  label:'Sub-category',  type:'select', options: [], req: true },
  { name:'first_name',    label:'First Name',    type:'text',   req: true },
  { name:'last_name',     label:'Last Name',     type:'text',   req: true },
  { name:'date_of_birth', label:'Date of Birth', type:'date',   req: true },
  { name:'place_of_birth',label:'Place of Birth',type:'text',   req: true },
  { name:'nationality',   label:'Nationality',   type:'text',   req: true },
  { name:'gender',        label:'Gender',        type:'select', options:['male','female'], req: true },
  { name:'personal_email',label:'Personal Email',type:'email',  req: true },
  { name:'phone_number',  label:'Phone Number',  type:'tel',    req: true, placeholder:'0XXXXXXXXX' },
];

/* ── CORE UPDATE fields ── */
const CORE_UPDATE_FIELDS = [
  { name:'first_name',    label:'First Name',    type:'text' },
  { name:'last_name',     label:'Last Name',     type:'text' },
  { name:'date_of_birth', label:'Date of Birth', type:'date' },
  { name:'place_of_birth',label:'Place of Birth',type:'text' },
  { name:'nationality',   label:'Nationality',   type:'text' },
  { name:'gender',        label:'Gender',        type:'select', options:['male','female'] },
  { name:'personal_email',label:'Personal Email',type:'email' },
  { name:'phone_number',  label:'Phone Number',  type:'tel', placeholder:'0XXXXXXXXX' },
];

/* ── DETAIL fields per type ── */
const DETAIL_FIELDS = {
  student: [
    /* Required */
    { name:'program',              label:'Program',              type:'text',   req:true },
    { name:'entry_year',           label:'Entry Year',           type:'number', req:true, placeholder:'e.g. 2024' },
    { name:'faculty_name',         label:'Faculty Name',         type:'text',   req:true },
    { name:'department',           label:'Department',           type:'text',   req:true },
    { name:'academic_status',      label:'Academic Status',      type:'select', options:['active','suspended','graduated','expelled'], req:true },
    /* Optional common */
    { name:'scholarship',          label:'Scholarship',          type:'checkbox' },
    { name:'group_name',           label:'Group / TD-TP',        type:'text',   placeholder:'e.g. G1' },
    { name:'national_id_number',   label:'National ID Number',   type:'text' },
    /* HS Diploma */
    { name:'hs_diploma_type',      label:'HS Diploma Type',      type:'text',   placeholder:'e.g. Sciences, Maths' },
    { name:'hs_diploma_year',      label:'HS Diploma Year',      type:'number', placeholder:'e.g. 2022' },
    { name:'hs_diploma_honors',    label:'HS Diploma Honors',    type:'select', options:['','NONE','FAIRLY_GOOD','GOOD','VERY_GOOD','EXCELLENT'] },
    /* PhD-only */
    { name:'supervisor_id',        label:'Supervisor ID',        type:'text',   phdOnly:true, placeholder:'FAC202400xxx' },
    { name:'phd_start_date',       label:'PhD Start Date',       type:'date',   phdOnly:true },
    { name:'phd_expected_end',     label:'PhD Expected End',     type:'date',   phdOnly:true },
  ],
  faculty: [
    /* Required */
    { name:'rank',                    label:'Rank',                    type:'select', options:['professor','associate_professor','assistant_professor','lecturer','researcher'], req:true },
    { name:'employment_category',     label:'Employment Category',     type:'select', options:['tenured','adjunct_part_time','visiting_researcher'], req:true },
    { name:'appointment_start_date',  label:'Appointment Start Date',  type:'date',   req:true },
    { name:'primary_department',      label:'Primary Department',      type:'text',   req:true },
    { name:'contract_type',           label:'Contract Type',           type:'select', options:['permanent','fixed_term','hourly','visiting'], req:true },
    { name:'contract_start_date',     label:'Contract Start Date',     type:'date',   req:true },
    /* Optional */
    { name:'secondary_departments',   label:'Secondary Departments',   type:'tags',   placeholder:'Add department, press Enter' },
    { name:'office_building',         label:'Office Building',         type:'text' },
    { name:'office_floor',            label:'Office Floor',            type:'number' },
    { name:'office_room',             label:'Office Room',             type:'text' },
    { name:'phd_institution',         label:'PhD Institution',         type:'text' },
    { name:'research_areas',          label:'Research Areas',          type:'tags',   placeholder:'Add area, press Enter' },
    { name:'habilitation',            label:'Habilitation',            type:'checkbox' },
    { name:'contract_end_date',       label:'Contract End Date',       type:'date' },
    { name:'teaching_hours_per_year', label:'Teaching Hours / Year',   type:'number', placeholder:'e.g. 180' },
  ],
  staff: [
    { name:'assigned_department', label:'Assigned Department', type:'text',   req:true },
    { name:'job_title',           label:'Job Title',           type:'text',   req:true },
    { name:'entry_date',          label:'Entry Date',          type:'date',   req:true },
    { name:'grade',               label:'Grade',               type:'text',   placeholder:'e.g. Grade 10' },
  ],
  external: [
    /* Contractor */
    { name:'company_name',          label:'Company Name',          type:'text' },
    { name:'access_purpose',        label:'Access Purpose',        type:'text' },
    { name:'access_start_date',     label:'Access Start Date',     type:'date' },
    { name:'access_end_date',       label:'Access End Date',       type:'date' },
    /* Alumni-only */
    { name:'graduation_year',       label:'Graduation Year',       type:'number', alumniOnly:true, placeholder:'e.g. 2015' },
    { name:'graduated_program',     label:'Graduated Program',     type:'text',   alumniOnly:true },
    { name:'alumni_network_opt_in', label:'Alumni Network Opt-In', type:'checkbox', alumniOnly:true },
  ],
};

/* ── Render a single field ── */
function renderField(f, val = '', readOnly = false) {
  const uid = 'f_' + Math.random().toString(36).slice(2,7) + '_' + f.name;
  const reqMark = f.req ? '<span class="req">*</span>' : '';
  let input = '';

  if (f.type === 'checkbox') {
    const checked = (val === true || val === 'true') ? 'checked' : '';
    return `<div class="form-group" data-field="${f.name}">
      <div class="checkbox-row">
        <input type="checkbox" id="${uid}" name="${f.name}" ${checked} ${readOnly?'disabled':''} />
        <label for="${uid}" class="cb-label">${f.label}</label>
      </div>
    </div>`;
  }

  if (f.type === 'select') {
    const opts = (f.options||[]).map(o =>
      `<option value="${o}" ${String(o) === String(val) ? 'selected' : ''}>${o ? o.replace(/_/g,' ') : '— select —'}</option>`
    ).join('');
    input = `<select id="${uid}" name="${f.name}" ${readOnly?'disabled':''}>${opts}</select>`;

  } else if (f.type === 'tags') {
    const tags = Array.isArray(val) ? val : (val ? String(val).split(',').map(s=>s.trim()).filter(Boolean) : []);
    const tagsHtml = tags.map(t =>
      `<span class="tag">${escHtml(t)}<span class="tag-rm">✕</span></span>`
    ).join('');
    input = `<div class="tag-input-wrapper" data-name="${f.name}">
      ${tagsHtml}
      <input type="text" class="tag-inner-input" placeholder="${f.placeholder||'Add, press Enter'}" ${readOnly?'disabled':''} />
    </div>
    <input type="hidden" name="${f.name}" value="${tags.join(',')}" />`;

  } else {
    const ph = f.placeholder ? `placeholder="${f.placeholder}"` : '';
    const v  = (val !== null && val !== undefined) ? String(val) : '';
    input = `<input type="${f.type}" id="${uid}" name="${f.name}" value="${escAttr(v)}" ${ph} ${readOnly?'readonly':''} />`;
  }

  return `<div class="form-group" data-field="${f.name}">
    <label for="${uid}">${f.label}${reqMark}</label>
    ${input}
  </div>`;
}

function renderFields(fields, data = {}, readOnly = false) {
  return fields.map(f => renderField(f, data[f.name] ?? '', readOnly)).join('');
}

/* ── Filter fields by sub_category ── */
function filterDetailFields(fields, sub) {
  return fields.filter(f => {
    if (f.phdOnly    && sub !== 'phd')    return false;
    if (f.alumniOnly && sub !== 'alumni') return false;
    return true;
  });
}

/* ── Bind tag input interactivity ── */
function bindTagInputs(container) {
  container.querySelectorAll('.tag-input-wrapper').forEach(wrapper => {
    const name   = wrapper.dataset.name;
    const hidden = container.querySelector(`input[type=hidden][name="${name}"]`);
    if (!hidden) return;

    function getTags() {
      return [...wrapper.querySelectorAll('.tag')].map(t => t.childNodes[0].textContent.trim());
    }
    function syncHidden() { hidden.value = getTags().join(','); }

    wrapper.addEventListener('click', e => {
      if (e.target.classList.contains('tag-rm')) {
        e.target.closest('.tag').remove();
        syncHidden();
      } else {
        wrapper.querySelector('.tag-inner-input').focus();
      }
    });

    wrapper.querySelector('.tag-inner-input').addEventListener('keydown', e => {
      const v = e.target.value.trim().replace(/,/g,'');
      if ((e.key === 'Enter' || e.key === ',') && v) {
        e.preventDefault();
        const tag = document.createElement('span');
        tag.className = 'tag';
        tag.innerHTML = `${escHtml(v)}<span class="tag-rm">✕</span>`;
        wrapper.insertBefore(tag, e.target);
        e.target.value = '';
        syncHidden();
      }
      if (e.key === 'Backspace' && !e.target.value) {
        const tags = wrapper.querySelectorAll('.tag');
        if (tags.length) { tags[tags.length-1].remove(); syncHidden(); }
      }
    });
  });
}

/* ── Collect all form values into a plain object ── */
function collectForm(form) {
  const fd   = new FormData(form);
  const data = {};
  const NUM  = ['entry_year','hs_diploma_year','office_floor','teaching_hours_per_year','graduation_year'];

  for (const [k, v] of fd.entries()) {
    data[k] = NUM.includes(k) && v !== '' ? Number(v) : v;
  }
  // checkboxes (unchecked won't appear in FormData)
  form.querySelectorAll('input[type=checkbox]').forEach(cb => {
    data[cb.name] = cb.checked;
  });
  // tag arrays (override the comma-string from hidden input)
  form.querySelectorAll('input[type=hidden][name]').forEach(h => {
    if (form.querySelector(`.tag-input-wrapper[data-name="${h.name}"]`)) {
      data[h.name] = h.value
        ? h.value.split(',').map(s=>s.trim()).filter(Boolean)
        : [];
    }
  });
  return data;
}

/* ── Field-level error display ────────────────────────────
 *
 * The API sends errors like:
 *   "first_name must be at least 2 characters"
 *   "detail.supervisor_id is required for PhD students"
 *   "sub_category \"undefined\" is not valid..."
 *   "detail is required for student"
 *
 * Strategy: the field name is always the first token before a space.
 * Strip the "detail." prefix so "detail.supervisor_id" → "supervisor_id".
 * Then find the [data-field="<name>"] element in the form and inject
 * a .field-error message under it. Unmatched errors go to the fallback box.
 * ─────────────────────────────────────────────────────── */
function showFieldErrors(errors, form, fallbackEl) {
  // Clear previous field errors and invalid states
  clearFieldErrors(form);
  if (fallbackEl) { fallbackEl.innerHTML = ''; fallbackEl.classList.remove('show'); }

  const unmatched = [];

  errors.forEach(msg => {
    // Extract leading field name: "detail.supervisor_id is..." → "supervisor_id"
    //                             "first_name must..."         → "first_name"
    //                             "sub_category \"x\"..."      → "sub_category"
    const raw   = msg.split(/\s+/)[0].replace(/^detail\./, '').replace(/['"]/g, '');
    const group = form.querySelector(`[data-field="${raw}"]`);

    if (group) {
      // Mark the input/select as invalid
      const control = group.querySelector('input, select, textarea, .tag-input-wrapper');
      if (control) control.classList.add('invalid');

      // Inject error message
      const errEl = document.createElement('div');
      errEl.className = 'field-error';
      errEl.textContent = msg;
      group.appendChild(errEl);
    } else {
      unmatched.push(msg);
    }
  });

  // Remaining errors that couldn't be matched to a field
  if (unmatched.length && fallbackEl) {
    fallbackEl.innerHTML = `<strong>Validation errors:</strong>` +
      unmatched.map(m => `<div>⚠ ${escHtml(m)}</div>`).join('');
    fallbackEl.classList.add('show');
  }

  // Scroll to the first error
  const first = form.querySelector('.field-error');
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function clearFieldErrors(form) {
  form.querySelectorAll('.field-error').forEach(el => el.remove());
  form.querySelectorAll('.invalid').forEach(el => el.classList.remove('invalid'));
}

/* ── Helpers ── */
function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function escAttr(s) {
  return String(s).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function statusBadge(s) {
  return `<span class="badge badge-${s}">${s}</span>`;
}
function typeBadge(t, sub) {
  const sub2 = sub ? sub.replace(/_/g,' ') : '';
  return `<span class="type-badge type-${t}">${t}${sub2 ? ' · '+sub2 : ''}</span>`;
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
}
function fmtTS(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' });
}