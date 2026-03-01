/* pages/search.js */
function initSearchPage() {
  const root = document.getElementById('search-root');
  let currentPage = 1;

  root.innerHTML = `
    <div class="page-header">
      <div class="page-title">Search <span>Identities</span></div>
      <div class="page-sub">Filter and browse all university identities — loads automatically</div>
    </div>

    <!-- STATS BAR -->
    <div class="stats-bar">
      <div class="stat-card" id="stat-total">
        <div class="stat-value">—</div>
        <div class="stat-label">Total Identities</div>
      </div>
      <div class="stat-card stat-active" id="stat-active">
        <div class="stat-value">—</div>
        <div class="stat-label">Active</div>
      </div>
      <div class="stat-card stat-pending" id="stat-pending">
        <div class="stat-value">—</div>
        <div class="stat-label">Pending</div>
      </div>
      <div class="stat-card stat-suspended" id="stat-suspended">
        <div class="stat-value">—</div>
        <div class="stat-label">Suspended</div>
      </div>
      <div class="stat-card stat-inactive" id="stat-inactive">
        <div class="stat-value">—</div>
        <div class="stat-label">Inactive / Archived</div>
      </div>
    </div>

    <!-- FILTERS CARD -->
    <div class="card" style="margin-bottom:16px">
      <div class="card-header" id="filters-header" style="cursor:pointer" title="Toggle filters">
        <div style="display:flex;align-items:center;gap:8px">
          <span id="filters-chevron" class="filters-chevron">▾</span>
          <span class="card-title">Filters</span>
        </div>
        <button class="btn btn-xs btn-secondary" id="s-reset-btn">Reset</button>
      </div>
      <div class="filters-body" id="filters-body">
        <div class="card-body">
          <div class="filters-grid">
            <div class="form-group">
              <label>Name</label>
              <input type="text" id="s-name" placeholder="First or last name…" />
            </div>
            <div class="form-group">
              <label>Email</label>
              <input type="email" id="s-email" placeholder="Partial email…" />
            </div>
            <div class="form-group">
              <label>Type</label>
              <select id="s-type">
                <option value="">All types</option>
                ${IDENTITY_TYPES.map(t=>`<option value="${t}">${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Sub-category</label>
              <select id="s-sub">
                <option value="">All sub-categories</option>
              </select>
            </div>
          </div>
          <div class="filters-row2">
            <div class="form-group">
              <label>Status</label>
              <select id="s-status">
                <option value="">All statuses</option>
                ${['pending','active','suspended','inactive','archived'].map(s=>`<option value="${s}">${s.charAt(0).toUpperCase()+s.slice(1)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Department</label>
              <input type="text" id="s-dept" placeholder="Partial match…" />
            </div>
            <div class="form-group">
              <label>Year</label>
              <input type="number" id="s-year" placeholder="e.g. 2024" min="2000" max="2100" />
            </div>
            <div class="form-group">
              <label>Per page</label>
              <select id="s-limit">
                <option value="20">20</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </div>
            <div class="form-group" style="align-self:flex-end">
              <button class="btn btn-primary" id="s-search-btn">Search</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- RESULTS CARD -->
    <div class="card">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Type</th>
              <th>Sub-category</th>
              <th>Status</th>
              <th>Email</th>
              <th>Phone</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="s-tbody">
            <tr><td colspan="8" class="loading-cell"><div class="spinner"></div></td></tr>
          </tbody>
        </table>
      </div>
      <div class="pagination" id="s-pagination"></div>
    </div>`;

  // ── Toggle filters ──
  let filtersOpen = true;
  const filtersBody    = root.querySelector('#filters-body');
  const filtersChevron = root.querySelector('#filters-chevron');
  const filtersHeader  = root.querySelector('#filters-header');

  filtersHeader.addEventListener('click', e => {
    // Don't toggle when clicking the Reset button
    if (e.target.closest('#s-reset-btn')) return;
    filtersOpen = !filtersOpen;
    filtersBody.classList.toggle('filters-body--collapsed', !filtersOpen);
    filtersChevron.style.transform = filtersOpen ? 'rotate(0deg)' : 'rotate(-90deg)';
  });

  // ── Load stats ──
  loadStats();

  // ── Sub-category on type change ──
  const typeEl = root.querySelector('#s-type');
  const subEl  = root.querySelector('#s-sub');
  typeEl.addEventListener('change', () => {
    const subs = SUB_CATEGORIES[typeEl.value] || [];
    subEl.innerHTML = '<option value="">All sub-categories</option>' +
      subs.map(s => `<option value="${s}">${s.replace(/_/g,' ')}</option>`).join('');
    doSearch(1);
  });

  // ── Debounced auto-search on text input ──
  let debounceTimer;
  function debounceSearch() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => doSearch(1), 400);
  }
  ['#s-name','#s-email','#s-dept','#s-year'].forEach(sel => {
    root.querySelector(sel).addEventListener('input', debounceSearch);
  });
  ['#s-sub','#s-status','#s-limit'].forEach(sel => {
    root.querySelector(sel).addEventListener('change', () => doSearch(1));
  });
  root.querySelector('#s-search-btn').addEventListener('click', () => doSearch(1));

  // ── Reset ──
  root.querySelector('#s-reset-btn').addEventListener('click', () => {
    root.querySelectorAll('input').forEach(i => i.value = '');
    root.querySelectorAll('select').forEach(s => s.selectedIndex = 0);
    subEl.innerHTML = '<option value="">All sub-categories</option>';
    doSearch(1);
  });

  // ── Enter key ──
  root.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(1); });
  });

  // ── Table click: copy or view ──
  root.querySelector('#s-tbody').addEventListener('click', e => {
    const copyId = e.target.dataset.copy;
    if (copyId) {
      navigator.clipboard.writeText(copyId).then(() => {
        e.target.textContent = '✓';
        setTimeout(() => { e.target.textContent = '⎘'; }, 1400);
      });
      return;
    }
    const id = e.target.dataset.id || e.target.dataset.open;
    if (id) openProfileModal(id);
  });

  // ── Stat card clicks ──
  root.querySelector('#stat-total').addEventListener('click', () => {
    root.querySelector('#s-status').value = '';
    doSearch(1);
  });
  root.querySelector('#stat-active').addEventListener('click', () => {
    root.querySelector('#s-status').value = 'active';
    doSearch(1);
  });
  root.querySelector('#stat-pending').addEventListener('click', () => {
    root.querySelector('#s-status').value = 'pending';
    doSearch(1);
  });
  root.querySelector('#stat-suspended').addEventListener('click', () => {
    root.querySelector('#s-status').value = 'suspended';
    doSearch(1);
  });
  root.querySelector('#stat-inactive').addEventListener('click', () => {
    root.querySelector('#s-status').value = 'inactive';
    doSearch(1);
  });

  // ── Auto-fetch on load ──
  doSearch(1);

  // ── Stats loader ──
  async function loadStats() {
    try {
      const [total, active, pending, suspended, inactive, archived] = await Promise.all([
        api.search({ limit:1, page:1 }),
        api.search({ status:'active',    limit:1, page:1 }),
        api.search({ status:'pending',   limit:1, page:1 }),
        api.search({ status:'suspended', limit:1, page:1 }),
        api.search({ status:'inactive',  limit:1, page:1 }),
        api.search({ status:'archived',  limit:1, page:1 }),
      ]);
      const inactiveTotal = (inactive.meta?.total||0) + (archived.meta?.total||0);
      setStatValue('stat-total',     total.meta?.total     ?? '—');
      setStatValue('stat-active',    active.meta?.total    ?? '—');
      setStatValue('stat-pending',   pending.meta?.total   ?? '—');
      setStatValue('stat-suspended', suspended.meta?.total ?? '—');
      setStatValue('stat-inactive',  inactiveTotal);
    } catch { /* non-critical */ }
  }

  function setStatValue(id, val) {
    const el = root.querySelector(`#${id} .stat-value`);
    if (el) el.textContent = val;
  }

  // ── Search ──
  async function doSearch(page = 1) {
    const params = {};
    const name   = root.querySelector('#s-name').value.trim();
    const email  = root.querySelector('#s-email').value.trim();
    const type   = typeEl.value;
    const sub    = subEl.value;
    const status = root.querySelector('#s-status').value;
    const dept   = root.querySelector('#s-dept').value.trim();
    const year   = root.querySelector('#s-year').value.trim();
    const limit  = root.querySelector('#s-limit').value;

    if (name)   params.name = name;
    if (email)  params.email = email;
    if (type)   params.type = type;
    if (sub)    params.sub_category = sub;
    if (status) params.status = status;
    if (dept)   params.department = dept;
    if (year)   params.year = year;
    params.page  = page;
    params.limit = limit;
    currentPage  = page;

    const tbody = root.querySelector('#s-tbody');
    tbody.innerHTML = `<tr><td colspan="8" class="loading-cell"><div class="spinner"></div></td></tr>`;

    try {
      const res = await api.search(params);
      renderRows(res.data, tbody);
      renderPagination(res.meta);
    } catch(e) {
      tbody.innerHTML = `<tr><td colspan="8" style="padding:0">
        <div class="error-box show" style="margin:16px;border-radius:8px">
          <strong>Search failed</strong><br/>
          ${(e.errors||[e.message]).map(m=>`<div>⚠ ${escHtml(m)}</div>`).join('')}
        </div></td></tr>`;
    }
  }

  function renderRows(rows, tbody) {
    if (!rows || !rows.length) {
      tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><div class="empty-icon">⊡</div><p>No identities found</p></div></td></tr>`;
      return;
    }
    tbody.innerHTML = rows.map(r => `<tr>
      <td>
        <div style="display:flex;align-items:center;gap:5px">
          <span class="id-chip chip-${r.identity_type}" data-id="${r.identity_id}">${r.identity_id}</span>
          <button class="copy-id-btn" data-copy="${r.identity_id}" title="Copy ID">⎘</button>
        </div>
      </td>
      <td style="font-weight:500">${escHtml(r.first_name)} ${escHtml(r.last_name)}</td>
      <td><span class="type-badge type-${r.identity_type}">${r.identity_type}</span></td>
      <td style="color:var(--text2);font-size:12px">${r.sub_category ? r.sub_category.replace(/_/g,' ') : '—'}</td>
      <td>${statusBadge(r.status)}</td>
      <td style="color:var(--text2);font-size:12px">${escHtml(r.personal_email)}</td>
      <td style="color:var(--text2);font-size:12px;font-family:var(--mono)">${r.phone_number || '—'}</td>
      <td><button class="btn btn-ghost btn-xs" data-open="${r.identity_id}">View →</button></td>
    </tr>`).join('');
  }

  function renderPagination(meta) {
    if (!meta) return;
    const pg = root.querySelector('#s-pagination');
    if (meta.pages <= 1) {
      pg.innerHTML = `<span class="page-info">${meta.total} result${meta.total!==1?'s':''}</span>`;
      return;
    }
    pg.innerHTML = `
      <span class="page-info">${meta.total} result${meta.total!==1?'s':''} · Page ${meta.page}/${meta.pages}</span>
      <button class="btn btn-secondary btn-sm" id="pg-prev" ${meta.page<=1?'disabled':''}>‹ Prev</button>
      <button class="btn btn-secondary btn-sm" id="pg-next" ${meta.page>=meta.pages?'disabled':''}>Next ›</button>`;
    pg.querySelector('#pg-prev').addEventListener('click', () => doSearch(currentPage - 1));
    pg.querySelector('#pg-next').addEventListener('click', () => doSearch(currentPage + 1));
  }
}