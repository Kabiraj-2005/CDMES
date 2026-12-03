// CDEMS frontend: a small single-page app in plain JavaScript (no framework).
// The part of the URL after "#" decides which page is shown, e.g. #report or #track.

const page = document.getElementById('page');
let user = JSON.parse(sessionStorage.getItem('user') || 'null');
let token = sessionStorage.getItem('token') || '';

const INCIDENT_TYPES = ['FIRE', 'FLOOD', 'EARTHQUAKE', 'ROAD_ACCIDENT', 'MEDICAL', 'OTHER'];
const STATUSES = ['QUEUED', 'VERIFIED', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'];

// ---------- helpers ----------

// Escapes text before putting it in HTML, so a report can't inject a <script>.
function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function tag(value) {
  return `<span class="tag ${escapeHtml(value)}">${escapeHtml(value.replace('_', ' '))}</span>`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString();
}

// Every call to our REST API goes through this function.
async function api(path, options = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  // FormData (file upload) sets its own Content-Type; normal objects are sent as JSON.
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch('/api' + path, { method: options.method || 'GET', headers, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function saveLogin(data) {
  token = data.token;
  user = data.user;
  sessionStorage.setItem('token', token);
  sessionStorage.setItem('user', JSON.stringify(user));
}

function logout() {
  token = '';
  user = null;
  sessionStorage.clear();
  location.hash = 'home';
}

// ---------- navigation ----------

function showNav(current) {
  const links = [['home', 'Home'], ['report', 'Report'], ['track', 'Track']];
  if (user) links.push(['dashboard', user.role === 'authority' ? 'All incidents' : 'My reports']);
  else links.push(['login', 'Login'], ['register', 'Register']);

  let html = links
    .map(([hash, label]) => `<a href="#${hash}" class="${hash === current ? 'active' : ''}">${label}</a>`)
    .join('');
  if (user) html += `<a href="#" id="logout-link">Logout (${escapeHtml(user.name)})</a>`;
  document.getElementById('nav').innerHTML = html;

  const logoutLink = document.getElementById('logout-link');
  if (logoutLink) logoutLink.onclick = (e) => { e.preventDefault(); logout(); };
}

// ---------- pages ----------

function homePage() {
  page.innerHTML = `
    <section class="hero">
      <p class="hero-label">Disaster and Emergency Management</p>
      <h1>Report an emergency.<br>Track the response.</h1>
      <p class="hero-text">Send a report with photos in under a minute, get a tracking code,
         and follow every step until it is resolved. No account needed.</p>
      <div class="hero-buttons">
        <a class="button red big" href="#report">Report an emergency</a>
        <a class="button white big" href="#track">Track a report</a>
      </div>
    </section>

    <section class="numbers">
      <div><b>112</b><span>All emergencies</span></div>
      <div><b>101</b><span>Fire</span></div>
      <div><b>108</b><span>Ambulance</span></div>
      <div><b>100</b><span>Police</span></div>
    </section>

    <h2 class="section-title">How it works</h2>
    <section class="steps">
      <div class="step">
        <span class="step-number">1</span>
        <h3>You report</h3>
        <p>Describe what happened, where, and add photos. They are stored in <b>S3</b> and <b>DynamoDB</b>.</p>
      </div>
      <div class="step">
        <span class="step-number">2</span>
        <h3>It gets queued</h3>
        <p>A job goes onto an <b>SQS</b> queue, so you get your tracking code straight away.</p>
      </div>
      <div class="step">
        <span class="step-number">3</span>
        <h3>Priority is set</h3>
        <p>A worker on <b>EC2</b> checks the report, sets a priority and sends an <b>SNS</b> alert.</p>
      </div>
      <div class="step">
        <span class="step-number">4</span>
        <h3>Authority responds</h3>
        <p>The control room reviews it and updates the status until it is resolved.</p>
      </div>
    </section>

    <h2 class="section-title">Who it is for</h2>
    <section class="roles">
      <div class="card">
        <h3>Citizens</h3>
        <p>Report incidents, track them with a code, or register to see all your reports in one place.</p>
        <a href="#register">Create an account</a>
      </div>
      <div class="card">
        <h3>Authorities</h3>
        <p>See every report sorted by time, check the automatic priority, view photos and update the status.</p>
        <a href="#login">Authority login</a>
      </div>
    </section>`;
}

function reportPage() {
  const options = INCIDENT_TYPES.map((t) => `<option value="${t}">${t.replace('_', ' ')}</option>`).join('');
  page.innerHTML = `
    <div class="card">
      <h1>Report an emergency</h1>
      <form id="report-form">
        <label>Type of emergency <select name="type">${options}</select></label>
        <label>Short title (optional) <input name="title" maxlength="100"></label>
        <label>What happened? <textarea name="description" required maxlength="2000"></textarea></label>
        <label>Location / address <input name="address" required maxlength="300"></label>
        <label>Your name (optional) <input name="reporterName" value="${escapeHtml(user ? user.name : '')}"></label>
        <label>Phone (optional) <input name="reporterPhone" type="tel"></label>
        <label>Photos or PDF (optional, up to 3)
          <input name="files" type="file" multiple accept="image/*,application/pdf">
        </label>
        <button type="submit">Submit report</button>
        <div id="report-error" class="error"></div>
      </form>
    </div>`;

  document.getElementById('report-form').onsubmit = async (event) => {
    event.preventDefault();
    try {
      const result = await api('/incidents', { method: 'POST', body: new FormData(event.target) });
      sessionStorage.setItem('lastCode', result.trackingCode);
      page.innerHTML = `
        <div class="card success">
          <h1>Report received</h1>
          <p>Save this tracking code to follow your report:</p>
          <p class="tracking-code">${escapeHtml(result.trackingCode)}</p>
          <a class="button" href="#track">Track it now</a>
        </div>`;
    } catch (err) {
      document.getElementById('report-error').textContent = err.message;
    }
  };
}

function trackPage() {
  page.innerHTML = `
    <div class="card">
      <h1>Track a report</h1>
      <form id="track-form">
        <label>Tracking code <input name="code" required placeholder="INC-XXXXXXXX"
          value="${escapeHtml(sessionStorage.getItem('lastCode') || '')}"></label>
        <button type="submit">Find</button>
      </form>
      <div id="track-result"></div>
    </div>`;

  document.getElementById('track-form').onsubmit = async (event) => {
    event.preventDefault();
    const result = document.getElementById('track-result');
    try {
      const code = event.target.code.value.trim();
      const incident = await api('/incidents/track/' + encodeURIComponent(code));
      result.innerHTML = `
        <h2>${escapeHtml(incident.title)}</h2>
        <p>Status: ${tag(incident.status)} &nbsp; Priority: ${tag(incident.priority)}</p>
        <p>Location: ${escapeHtml(incident.address)}</p>
        <h3>History</h3>
        ${historyList(incident.history)}`;
    } catch (err) {
      result.innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
    }
  };
}

function historyList(history) {
  const items = [...history].reverse().map((h) =>
    `<li>${tag(h.status)} ${escapeHtml(h.note)} <small>(${escapeHtml(h.by)}, ${formatDate(h.at)})</small></li>`);
  return `<ul class="history">${items.join('')}</ul>`;
}

function loginPage(isRegister) {
  page.innerHTML = `
    <div class="card">
      <h1>${isRegister ? 'Create a citizen account' : 'Login'}</h1>
      <form id="auth-form">
        ${isRegister ? '<label>Full name <input name="name" required></label>' : ''}
        <label>Email <input name="email" type="email" required></label>
        <label>Password <input name="password" type="password" required minlength="${isRegister ? 8 : 1}"></label>
        <button type="submit">${isRegister ? 'Register' : 'Login'}</button>
        <div id="auth-error" class="error"></div>
      </form>
    </div>`;

  document.getElementById('auth-form').onsubmit = async (event) => {
    event.preventDefault();
    const formData = Object.fromEntries(new FormData(event.target));
    try {
      saveLogin(await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body: formData }));
      location.hash = 'dashboard';
    } catch (err) {
      document.getElementById('auth-error').textContent = err.message;
    }
  };
}

async function dashboardPage() {
  if (!user) {
    location.hash = 'login';
    return;
  }
  const isAuthority = user.role === 'authority';
  page.innerHTML = `<div class="card"><h1>${isAuthority ? 'All incidents' : 'My reports'}</h1>
    <div id="list">Loading...</div></div><div id="detail"></div>`;

  try {
    const incidents = await api(isAuthority ? '/incidents' : '/incidents/mine');
    if (incidents.length === 0) {
      document.getElementById('list').innerHTML = '<p>No reports yet.</p>';
      return;
    }
    const rows = incidents.map((i) => `
      <tr>
        <td><b>${escapeHtml(i.title)}</b><br><small>${escapeHtml(i.trackingCode)}</small></td>
        <td>${escapeHtml(i.type.replace('_', ' '))}</td>
        <td>${tag(i.priority)}</td>
        <td>${tag(i.status)}</td>
        <td>${escapeHtml(i.address)}</td>
        <td>${formatDate(i.createdAt)}</td>
        ${isAuthority ? `<td><button class="small" data-id="${i.id}">Open</button></td>` : ''}
      </tr>`).join('');

    document.getElementById('list').innerHTML = `
      <table>
        <tr><th>Report</th><th>Type</th><th>Priority</th><th>Status</th><th>Location</th><th>Submitted</th>
        ${isAuthority ? '<th></th>' : ''}</tr>
        ${rows}
      </table>`;

    document.querySelectorAll('[data-id]').forEach((button) => {
      button.onclick = () => showIncident(button.dataset.id);
    });
  } catch (err) {
    document.getElementById('list').innerHTML = `<p class="error">${escapeHtml(err.message)}</p>`;
  }
}

// Authority view of one incident: details, attachments and a status update form.
async function showIncident(id) {
  const detail = document.getElementById('detail');
  const incident = await api('/incidents/' + id);
  const statusOptions = STATUSES
    .map((s) => `<option ${s === incident.status ? 'selected' : ''}>${s}</option>`).join('');
  const files = incident.attachments
    .map((f, index) => `<li><a href="#" data-file="${index}">${escapeHtml(f.name)}</a></li>`).join('');

  detail.innerHTML = `
    <div class="card">
      <h2>${escapeHtml(incident.title)} ${tag(incident.priority)} ${tag(incident.status)}</h2>
      <p>${escapeHtml(incident.description)}</p>
      <p><b>Location:</b> ${escapeHtml(incident.address)}</p>
      <p><b>Reported by:</b> ${escapeHtml(incident.reporter.name)} ${escapeHtml(incident.reporter.phone)}</p>
      <p><b>Attachments:</b></p>
      <ul>${files || '<li>None</li>'}</ul>
      <h3>Update status</h3>
      <form id="status-form">
        <label>New status <select name="status">${statusOptions}</select></label>
        <label>Note <input name="note" placeholder="e.g. Fire brigade informed"></label>
        <button type="submit">Save</button>
        <div id="status-error" class="error"></div>
      </form>
      <h3>History</h3>
      ${historyList(incident.history)}
    </div>`;
  detail.scrollIntoView();

  // Files need the login token, so we fetch them and open the result in a new tab.
  detail.querySelectorAll('[data-file]').forEach((link) => {
    link.onclick = async (event) => {
      event.preventDefault();
      const response = await fetch(`/api/incidents/${id}/files/${link.dataset.file}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      window.open(URL.createObjectURL(await response.blob()));
    };
  });

  document.getElementById('status-form').onsubmit = async (event) => {
    event.preventDefault();
    const formData = Object.fromEntries(new FormData(event.target));
    try {
      await api(`/incidents/${id}/status`, { method: 'PATCH', body: formData });
      await dashboardPage();
      await showIncident(id);
    } catch (err) {
      document.getElementById('status-error').textContent = err.message;
    }
  };
}

// ---------- router ----------

const pages = {
  home: homePage,
  report: reportPage,
  track: trackPage,
  login: () => loginPage(false),
  register: () => loginPage(true),
  dashboard: dashboardPage,
};

function showPage() {
  const name = location.hash.slice(1) || 'home';
  showNav(name);
  (pages[name] || homePage)();
}

window.addEventListener('hashchange', showPage);
showPage();

// Show whether the server is running locally or on AWS.
api('/health')
  .then((h) => { document.getElementById('mode-badge').textContent = h.cloudMode === 'aws' ? 'AWS mode' : 'Local mode'; })
  .catch(() => { document.getElementById('mode-badge').textContent = 'Offline'; });
