const API_BASE_KEY = "attendance-api-base-url";
const TOKEN_KEY = "attendance-teacher-token";
const app = document.querySelector("#app");

const state = {
  apiBase: window.localStorage.getItem(API_BASE_KEY) || "http://localhost:3000",
  token: window.localStorage.getItem(TOKEN_KEY) || "",
  user: null,
  classes: [],
  sessions: [],
  session: null,
  roster: [],
  counts: { enrolled: 0, startRecorded: 0, endRecorded: 0, present: 0, waiting: 0 },
  busy: false,
  error: "",
  selectedClassId: "",
  duration: "45",
  search: "",
};

async function request(path, options = {}) {
  const response = await fetch(`${state.apiBase.replace(/\/+$/, "")}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || `Server returned ${response.status}`);
  return body;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function renderLogin(message = "") {
  app.innerHTML = `
    <main class="teacher-login">
      <section class="teacher-login-card">
        <div class="teacher-brand"><span class="teacher-brand-mark">C</span><span><strong>Classroom</strong><small>TEACHER WORKSPACE</small></span></div>
        <h1>Teacher sign in</h1><p>Sign in with the account issued by your administrator.</p>
        ${message ? `<div class="teacher-error" role="alert">${escapeHtml(message)}</div>` : ""}
        <form id="teacher-login-form" class="teacher-form">
          <label>API server<input name="apiBase" type="url" required value="${escapeHtml(state.apiBase)}" /></label>
          <label>Email or staff email<input name="email" type="email" required autocomplete="username" /></label>
          <label>Password<input name="password" type="password" required autocomplete="current-password" /></label>
          <button class="button button-primary" type="submit">Sign in</button>
        </form>
      </section>
    </main>`;
  document.querySelector("#teacher-login-form").addEventListener("submit", login);
}

async function login(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  state.apiBase = String(form.get("apiBase")).trim().replace(/\/+$/, "");
  window.localStorage.setItem(API_BASE_KEY, state.apiBase);
  try {
    const result = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
    });
    if (result.user.role !== "TEACHER") throw new Error("This account does not have teacher access.");
    state.token = result.token;
    state.user = result.user;
    window.localStorage.setItem(TOKEN_KEY, state.token);
    await loadDashboard();
  } catch (error) {
    renderLogin(error.message);
  }
}

async function loadDashboard() {
  try {
    const [me, classResult, sessionResult] = await Promise.all([
      request("/api/auth/me"),
      request("/api/teacher/classes"),
      request("/api/teacher/sessions"),
    ]);
    if (me.user.role !== "TEACHER") throw new Error("Teacher access required.");
    state.user = me.user;
    state.classes = classResult.classes || [];
    state.sessions = sessionResult.sessions || [];
    const active = state.sessions.find((session) =>
      ["ACTIVE_START_WINDOW", "ACTIVE_LECTURE", "ACTIVE_END_WINDOW", "REVIEW_PENDING"].includes(session.status),
    );
    state.session = active || null;
    state.selectedClassId = state.selectedClassId || state.classes[0]?.id || "";
    if (state.session) await refreshRoster();
    else renderDashboard();
  } catch (error) {
    state.token = "";
    window.localStorage.removeItem(TOKEN_KEY);
    renderLogin(error.message);
  }
}

function renderDashboard() {
  if (!state.token) return renderLogin();
  const selectedClass = state.classes.find((item) => item.id === state.selectedClassId);
  app.innerHTML = `
    <header class="topbar">
      <a class="brand" href="/" aria-label="Teacher workspace"><span class="brand-mark">C</span><span class="brand-copy"><strong>Classroom</strong><small>TEACHER WORKSPACE</small></span></a>
      <div class="topbar-right">
        <span class="connection"><span class="status-dot status-online"></span>${escapeHtml(state.user?.name || "Teacher")}</span>
        <a class="button button-quiet button-small admin-link" href="/admin">Admin console</a>
        <input id="teacher-api-base" class="teacher-api-url" aria-label="API server address" value="${escapeHtml(state.apiBase)}" />
        <button class="button button-quiet button-small" id="save-api-base" type="button">Save API</button>
        <button class="button button-quiet" id="teacher-logout" type="button">Sign out</button>
      </div>
    </header>
    <main class="teacher-workspace">
      <div class="teacher-heading"><div><p class="eyebrow">TEACHER WORKSPACE</p><h1>My classes</h1><p>Start and monitor sessions for your assigned classes.</p></div><button class="button button-outline" id="teacher-refresh">Refresh</button></div>
      ${state.error ? `<div class="teacher-error" role="alert">${escapeHtml(state.error)}</div>` : ""}
      ${state.session ? renderActiveSession() : renderStartSession(selectedClass)}
      <section class="teacher-card" style="margin-top:18px">
        <div class="teacher-card-head"><h2>Recent sessions</h2><span class="count-badge">${state.sessions.length}</span></div>
        <div class="teacher-history-list">${state.sessions.length ? state.sessions.map((session) => `
          <div class="teacher-history-item">
            <span><strong>${escapeHtml(session.subject)}</strong> · ${escapeHtml(session.className || "Class")} · ${escapeHtml(new Date(session.startedAt).toLocaleString())}</span>
            <span class="teacher-status ${session.status === "FINALIZED" ? "present" : ""}">${escapeHtml(session.status)}</span>
          </div>`).join("") : `<div class="teacher-empty">No sessions have been started yet.</div>`}</div>
      </section>
    </main>`;
  bindDashboard();
}

function renderStartSession(selectedClass) {
  return `
    <div class="teacher-grid">
      <section class="teacher-card"><div class="teacher-card-head"><h2>Start lecture</h2></div>
        <div class="teacher-card-body">
          ${state.classes.length ? `<form id="start-lecture-form" class="teacher-session-form">
            <label>Class<select name="classId" required>${state.classes.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === selectedClass?.id ? "selected" : ""}>${escapeHtml(item.name)} — ${escapeHtml(item.subject)}${item.room_code ? ` · ${escapeHtml(item.room_code)}` : ""}</option>`).join("")}</select></label>
            <label>Duration<select name="durationMinutes">${[15,30,45,60,90,120].map((minutes) => `<option value="${minutes}" ${String(minutes) === state.duration ? "selected" : ""}>${minutes} minutes</option>`).join("")}</select></label>
            <button class="button button-primary" type="submit" ${state.busy ? "disabled" : ""}>${state.busy ? "Starting…" : "Start attendance session"}</button>
          </form>` : `<div class="teacher-empty">No classes are assigned to your account. Ask an administrator to assign one.</div>`}
        </div>
      </section>
      <section class="teacher-card"><div class="teacher-card-head"><h2>Assigned class</h2></div><div class="teacher-card-body">
        ${selectedClass ? `<h2>${escapeHtml(selectedClass.name)}</h2><p>${escapeHtml(selectedClass.subject)} · ${escapeHtml(selectedClass.room_code || "Room not assigned")}</p>` : `<div class="teacher-empty">Class details appear after assignment.</div>`}
      </div></section>
    </div>`;
}

function renderActiveSession() {
  const phase = phaseLabel(state.session);
  const query = state.search.toLowerCase();
  const filtered = state.roster.filter((student) =>
    [student.name, student.rollNo].some((value) => String(value || "").toLowerCase().includes(query)),
  );
  return `
    <section>
      <div class="teacher-session-banner">
        <div><span class="teacher-phase">${escapeHtml(phase)}</span><h2>${escapeHtml(state.session.subject)}</h2>
        <p>${escapeHtml(state.session.className || "Assigned class")} · Started ${escapeHtml(new Date(state.session.startedAt).toLocaleString())} · Ends ${escapeHtml(new Date(state.session.plannedEndAt).toLocaleTimeString())}</p></div>
        <button class="button button-stop" id="close-lecture" ${state.busy ? "disabled" : ""}>Finalize session</button>
      </div>
      <div class="teacher-metrics">
        <div class="teacher-metric"><strong>${state.counts.enrolled}</strong><span>Enrolled</span></div>
        <div class="teacher-metric"><strong>${state.counts.startRecorded}</strong><span>START recorded</span></div>
        <div class="teacher-metric"><strong>${state.counts.endRecorded}</strong><span>END recorded</span></div>
        <div class="teacher-metric"><strong>${state.counts.present}</strong><span>Present</span></div>
      </div>
      <section class="teacher-card"><div class="teacher-card-head"><h2>Attendance roster <span class="count-badge">${state.roster.length}</span></h2>
        <button class="button button-outline" id="export-teacher-csv">Export CSV</button></div>
        <div class="table-toolbar"><label class="search-box"><span>⌕</span><input id="teacher-search" type="search" placeholder="Search name or roll number" value="${escapeHtml(state.search)}" /></label><span class="update-label">Auto-refreshes every 4 seconds</span></div>
        <div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>STUDENT</th><th>ROLL</th><th>DEVICE</th><th>START</th><th>END</th><th>STATUS</th><th>ACTION</th></tr></thead>
        <tbody>${filtered.length ? filtered.map((student) => `<tr><td>${escapeHtml(student.name)}</td><td>${escapeHtml(student.rollNo)}</td>
          <td><span class="teacher-status ${student.deviceStatus === "APPROVED" ? "present" : ""}">${escapeHtml(student.deviceStatus)}</span></td>
          <td>${escapeHtml(formatTime(student.startAt))}</td><td>${escapeHtml(formatTime(student.endAt))}</td>
          <td title="${escapeHtml(student.overrideReason || "")}"><span class="teacher-status ${student.status === "PRESENT" ? "present" : "absent"}">${escapeHtml(student.status)}</span></td>
          <td><button class="button button-quiet button-small" data-override-student="${escapeHtml(student.studentId)}">Override</button></td></tr>`).join("") :
          `<tr><td colspan="7" class="teacher-empty">${state.roster.length ? "No students match this search." : "No students enrolled in this class."}</td></tr>`}</tbody></table></div>
      </section>
    </section>`;
}

function bindDashboard() {
    document.querySelector("#teacher-logout")?.addEventListener("click", () => {
      state.token = "";
      state.user = null;
      window.localStorage.removeItem(TOKEN_KEY);
      renderLogin();
    });
    document.querySelector("#teacher-refresh")?.addEventListener("click", async () => {
      state.error = "";
      await loadDashboard();
    });
    document.querySelector("#save-api-base")?.addEventListener("click", async () => {
      const input = document.querySelector("#teacher-api-base");
      const value = input.value.trim().replace(/\/+$/, "");
      if (!/^https?:\/\/.+/i.test(value)) {
        state.error = "Enter an API address beginning with http:// or https://.";
        renderDashboard();
        return;
      }
      state.apiBase = value;
      window.localStorage.setItem(API_BASE_KEY, state.apiBase);
      await loadDashboard();
    });
    document.querySelector("#start-lecture-form")?.addEventListener("change", (event) => {
      if (event.target.name === "classId") state.selectedClassId = event.target.value;
      if (event.target.name === "durationMinutes") state.duration = event.target.value;
    });
    document.querySelector("#start-lecture-form")?.addEventListener("submit", startLecture);
    document.querySelector("#close-lecture")?.addEventListener("click", closeLecture);
    document.querySelector("#export-teacher-csv")?.addEventListener("click", exportRoster);
    document.querySelectorAll("[data-override-student]").forEach((button) => {
      button.addEventListener("click", () => overrideAttendance(button.dataset.overrideStudent));
    });
    document.querySelector("#teacher-search")?.addEventListener("input", (event) => {
      state.search = event.target.value;
      renderDashboard();
      const input = document.querySelector("#teacher-search");
      input?.focus();
      input?.setSelectionRange(state.search.length, state.search.length);
    });
}

async function startLecture(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.busy = true;
    state.error = "";
    renderDashboard();
    try {
      const result = await request("/api/teacher/sessions", {
        method: "POST",
        body: JSON.stringify({
          classId: form.get("classId"),
          durationMinutes: Number(form.get("durationMinutes")),
        }),
      });
      const classInfo = state.classes.find((item) => item.id === result.classId);
      state.session = { ...result, className: classInfo?.name };
      state.sessions = [state.session, ...state.sessions];
      await refreshRoster();
    } catch (error) {
      state.error = error.message;
      state.busy = false;
      renderDashboard();
    }
}

async function closeLecture() {
    if (!state.session) return;
    if (!window.confirm("Finalize this attendance session?")) return;
    state.busy = true;
    renderDashboard();
    try {
      await request(`/api/teacher/sessions/${encodeURIComponent(state.session.id)}/close`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      state.session = null;
      state.busy = false;
      await loadDashboard();
    } catch (error) {
      state.error = error.message;
      state.busy = false;
      renderDashboard();
    }
}

async function refreshRoster() {
    if (!state.session) return;
    try {
      const [attendance, session] = await Promise.all([
        request(`/api/teacher/sessions/${encodeURIComponent(state.session.id)}/attendance`),
        request(`/api/teacher/sessions/${encodeURIComponent(state.session.id)}`),
      ]);
      const classInfo = state.classes.find((item) => item.id === session.classId);
      state.session = { ...session, className: classInfo?.name || state.session.className };
      state.roster = attendance.roster || [];
      state.counts = attendance.counts || state.counts;
      const existing = state.sessions.findIndex((item) => item.id === state.session.id);
      if (existing >= 0) state.sessions[existing] = state.session;
      else state.sessions.unshift(state.session);
      state.error = "";
    } catch (error) {
      state.error = error.message;
    }
    state.busy = false;
    renderDashboard();
}

function phaseLabel(session) {
    const now = Date.now();
    const startEnd = Date.parse(session.startWindowEnd || "");
    const endStart = Date.parse(session.endWindowStart || "");
    const plannedEnd = Date.parse(session.plannedEndAt || "");
    if (session.status === "FINALIZED") return "FINALIZED";
    if (Number.isFinite(endStart) && now >= endStart) return "END WINDOW";
    if (Number.isFinite(startEnd) && now <= startEnd) return "START WINDOW";
    if (Number.isFinite(plannedEnd) && now >= plannedEnd) return "REVIEW PENDING";
    return "IN PROGRESS";
}

function formatTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

async function overrideAttendance(studentId) {
    const status = window.prompt("Override status: PRESENT, START_ONLY, END_ONLY, ABSENT, or TECHNICAL_FAILURE");
    if (status === null) return;
    const normalizedStatus = status.trim().toUpperCase();
    const allowedStatuses = ["PRESENT", "START_ONLY", "END_ONLY", "ABSENT", "TECHNICAL_FAILURE"];
    if (!allowedStatuses.includes(normalizedStatus)) {
      state.error = "Choose one of the listed attendance statuses.";
      return renderDashboard();
    }
    const reason = window.prompt("A reason is required for every attendance override:")?.trim();
    if (!reason) {
      state.error = "Attendance override cancelled: a non-empty reason is required.";
      return renderDashboard();
    }
    try {
      await request(`/api/sessions/${encodeURIComponent(state.session.id)}/override`, {
        method: "POST",
        body: JSON.stringify({ studentId, status: normalizedStatus, reason }),
      });
      await refreshRoster();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

async function exportRoster() {
    if (!state.session) return;
    try {
      const response = await fetch(
        `${state.apiBase.replace(/\/+$/, "")}/api/sessions/${encodeURIComponent(state.session.id)}/export`,
        { headers: { Authorization: `Bearer ${state.token}` } },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || `Server returned ${response.status}`);
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = `attendance-${state.session.id}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

if (state.token) loadDashboard();
else renderLogin();

window.setInterval(() => {
    if (state.session && !state.busy) refreshRoster();
}, 4000);
