/* app.js — navigation, modal, toast, theme, health */
document.addEventListener('DOMContentLoaded', () => {

  initSearchPage();
  initCreatePage();
  initLookupPage();
  initUpgradePage();

  /* ── Navigation ── */
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      const page = item.dataset.page;
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'));
      document.getElementById(`page-${page}`).classList.remove('hidden');
    });
  });

  /* ── Sidebar toggle ── */
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  });

  /* ── Theme ── */
  const html       = document.documentElement;
  const themeBtn   = document.getElementById('themeToggle');
  const themeIcon  = themeBtn.querySelector('.theme-icon');
  const themeLabel = document.getElementById('theme-label');

  function applyTheme(t) {
    html.setAttribute('data-theme', t);
    themeIcon.textContent  = t === 'dark' ? '☽' : '☀';
    themeLabel.textContent = t === 'dark' ? 'Dark Mode' : 'Light Mode';
    localStorage.setItem('ims-theme', t);
  }
  applyTheme(localStorage.getItem('ims-theme') || 'dark');
  themeBtn.addEventListener('click', () =>
    applyTheme(html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark')
  );

  /* ── API Health ── */
  const apiStatusEl = document.getElementById('apiStatus');
  const apiLabel    = document.getElementById('api-label');
  async function checkHealth() {
    try {
      await api.health();
      apiStatusEl.className = 'api-status ok';
      apiLabel.textContent  = 'API Online';
    } catch {
      apiStatusEl.className = 'api-status err';
      apiLabel.textContent  = 'API Offline';
    }
  }
  checkHealth();
  setInterval(checkHealth, 30000);

  /* ── Modal ── */
  document.getElementById('modalClose').addEventListener('click', closeModal);
  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target === document.getElementById('modalOverlay')) closeModal();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
});

/* ── Global: open profile in modal ── */
async function openProfileModal(id) {
  const overlay = document.getElementById('modalOverlay');
  const content = document.getElementById('modal-content');
  content.innerHTML = `<div style="text-align:center;padding:40px"><div class="spinner"></div></div>`;
  overlay.classList.remove('hidden');
  try {
    const res = await api.getById(id);
    renderProfile(res.data, content);
  } catch(e) {
    content.innerHTML = `<div class="error-box show">⚠ ${e.message}</div>`;
  }
}

function closeModal() {
  document.getElementById('modalOverlay').classList.add('hidden');
  document.getElementById('modal-content').innerHTML = '';
}

/* ── Global: toast ── */
function showToast(msg, type = 'success') {
  const toast = document.createElement('div');
  toast.className = `toast${type === 'error' ? ' error' : type === 'warning' ? ' warning' : ''}`;
  toast.textContent = msg;
  document.getElementById('toastContainer').appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'opacity .3s, transform .3s';
    toast.style.opacity    = '0';
    toast.style.transform  = 'translateX(12px)';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}