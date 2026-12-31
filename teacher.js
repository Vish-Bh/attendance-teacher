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
  v2Timetable: [],
  lectureRequests: [],
  assignments: [],
  today: { lectures: [] },
  disputes: [],
  leaveSuggestions: null,
  leavePreview: null,
  showWeekly: false,
  inboxTab: "PEER",
  attendanceTab: "PRESENT",
  backupPin: null,
  reviewSession: null,
  reviewRoster: [],
  selectedAnalytics: "",
  analytics: null,
  extraSlots: [],
  extraSelection: "",
  extraForm: null,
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
    const [timetable, requests, today, assignments, disputes] = await Promise.all([
      request(`/api/timetable/teacher/${encodeURIComponent(me.user.user_id || "")}`),
      request("/api/requests"),
      request("/api/teacher/today"),
      request("/api/teacher/assignments"),
      request("/api/teacher/disputes"),
    ]);
    state.v2Timetable = timetable.grid || [];
    state.lectureRequests = requests.requests || [];
    state.today = today;
    state.assignments = assignments.assignments || [];
    state.disputes = disputes.disputes || [];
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
      <div class="teacher-heading"><div><p class="eyebrow">TEACHER WORKSPACE</p><h1>Today's command center</h1><p>Lectures, attendance sessions, requests, and subject analytics.</p></div><div class="teacher-top-actions"><button class="button button-primary" id="open-extra-lecture">+ Add Extra Lecture</button><button class="button button-outline" id="teacher-refresh">Refresh</button></div></div>
      ${state.error ? `<div class="teacher-error" role="alert">${escapeHtml(state.error)}</div>` : ""}
      ${renderToday()}
      ${state.session ? renderActiveSession() : state.today.lectures?.length ? "" : renderStartSession(selectedClass)}
      ${state.reviewSession ? renderReviewAttendance() : ""}
      ${renderV2Timetable()}
      ${renderRequestInbox()}
      ${renderDefaulterTracker()}
      ${state.extraForm ? renderExtraLectureForm() : ""}
      <section class="teacher-card" style="margin-top:18px">
        <div class="teacher-card-head"><h2>Recent sessions</h2><span class="count-badge">${state.sessions.length}</span></div>
        <div class="teacher-history-list">${state.sessions.length ? state.sessions.map((session) => `
          <div class="teacher-history-item">
            <span><strong>${escapeHtml(session.subject)}</strong> · ${escapeHtml(session.className || "Class")} · ${escapeHtml(new Date(session.startedAt).toLocaleString())}</span>
            <span><span class="teacher-status ${session.status === "FINALIZED" ? "present" : ""}">${escapeHtml(session.status)}</span>
              ${["FINALIZED","CANCELLED"].includes(session.status) ? `<button class="button button-quiet button-small" data-review-session="${escapeHtml(session.id)}">Review attendance</button>` : ""}</span>
          </div>`).join("") : `<div class="teacher-empty">No sessions have been started yet.</div>`}</div>
      </section>
    </main>`;
  bindDashboard();
}

function renderToday() {
  const exception = state.today?.calendarException;
  const lectures = state.today?.lectures || [];
  return `<section class="teacher-card teacher-today">
    <div class="teacher-card-head"><h2>Today's lectures</h2><span class="count-badge">${escapeHtml(state.today?.date || "")}</span></div>
    ${exception ? `<div class="teacher-calendar-alert">${escapeHtml(exception.type)} · ${escapeHtml(exception.name)} — no lectures scheduled.</div>` :
      lectures.length ? `<div class="teacher-lecture-list">${lectures.map((lecture) => {
        const label = lecture.slotType === "SUBSTITUTE" && lecture.status === "LIVE NOW" ? "SUBSTITUTE · LIVE NOW"
          : lecture.slotType === "SUBSTITUTE" ? "SUBSTITUTE" : lecture.status;
        const canStart = !lecture.sessionId && lecture.status === "LIVE NOW";
        return `<article class="teacher-lecture-card">
          <div class="teacher-lecture-time">${escapeHtml(lecture.startTime)}<small>${escapeHtml(lecture.endTime)}</small></div>
          <div class="teacher-lecture-content"><span class="teacher-status ${lecture.status === "LIVE NOW" ? "present" : ""}">${escapeHtml(label)}</span>
            <h3>${escapeHtml(lecture.subjectCode)} · ${escapeHtml(lecture.subjectName)}</h3>
            <p>${escapeHtml(lecture.courseCode)} · ${escapeHtml(lecture.batchName)} · ${escapeHtml(lecture.roomName)} · ${escapeHtml(lecture.subjectType)}</p>
          </div>
          ${lecture.sessionId ? `<span class="teacher-status">${escapeHtml(lecture.sessionStatus || "SESSION STARTED")}</span>` :
            canStart ? `<form class="teacher-inline-start" data-start-slot="${escapeHtml(lecture.id)}">
              <select name="durationMinutes" aria-label="Attendance duration">${[5,10,15].map((minutes) => `<option value="${minutes}" ${minutes === 10 ? "selected" : ""}>${minutes} min</option>`).join("")}</select>
              <button class="button button-primary button-small" type="submit">Start Attendance</button>
            </form>` : ""}
        </article>`;
      }).join("")}</div>` : `<div class="teacher-empty">No timetable lectures for today. Use the extra-lecture flow if you need to schedule one.</div>`}
  </section>`;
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
  const present = state.roster.filter((student) => ["PRESENT","LATE","EXCUSED"].includes(student.status));
  const visible = state.attendanceTab === "PRESENT" ? present
    : state.roster.filter((student) => !["PRESENT","LATE","EXCUSED"].includes(student.status));
  const filtered = visible.filter((student) =>
    [student.name, student.rollNo].some((value) => String(value || "").toLowerCase().includes(query)));
  return `
    <section>
      <div class="teacher-session-banner">
        <div><span class="teacher-phase">${escapeHtml(phase)}</span><h2>${escapeHtml(state.session.subject)}</h2>
        <p>${escapeHtml(state.session.className || "Assigned class")} · Started ${escapeHtml(new Date(state.session.startedAt).toLocaleString())} · Ends ${escapeHtml(new Date(state.session.plannedEndAt).toLocaleTimeString())}</p></div>
        <div class="teacher-session-controls"><strong id="session-countdown">${escapeHtml(countdown(state.session.plannedEndAt))}</strong>
          <button class="button button-outline" id="extend-session" ${state.busy ? "disabled" : ""}>+2 min Extend</button>
          <button class="button button-stop" id="close-lecture" ${state.busy ? "disabled" : ""}>End Session Now</button></div>
      </div>
      <div class="teacher-metrics">
        <div class="teacher-metric"><strong>${state.counts.enrolled}</strong><span>Enrolled</span></div>
        <div class="teacher-metric"><strong>${present.length} / ${state.counts.enrolled}</strong><span>Marked present / enrolled</span></div>
        <div class="teacher-metric"><strong>${state.counts.startRecorded}</strong><span>START recorded</span></div>
        <div class="teacher-metric"><strong>${state.counts.endRecorded}</strong><span>END recorded</span></div>
      </div>
      <div class="teacher-live-tools">
        <div class="teacher-pin-box"><div><small>30-SECOND BACKUP PIN</small><strong>${escapeHtml(state.backupPin?.pin || "------")}</strong>
          <span>Refreshes automatically · expires ${escapeHtml(formatTime(state.backupPin?.expiresAt))}</span></div>
          ${state.backupPin?.pin ? `<img alt="Backup PIN QR code" width="92" height="92" src="${escapeHtml(`${window.location.origin}/api/qr?data=${encodeURIComponent(JSON.stringify({ sessionId: state.session.id, pin: state.backupPin.pin }))}`)}">` : ""}
        </div>
        <span class="teacher-update-note">Attendance refreshes every 4 seconds</span>
      </div>
      <section class="teacher-card"><div class="teacher-card-head"><h2>Attendance roster <span class="count-badge">${state.roster.length}</span></h2>
        <button class="button button-outline" id="export-teacher-csv">Export CSV</button></div>
        <div class="teacher-attendance-toolbar"><div><button class="button ${state.attendanceTab === "PRESENT" ? "button-primary" : "button-outline"} button-small" data-attendance-tab="PRESENT">Present (${present.length})</button>
          <button class="button ${state.attendanceTab === "PENDING" ? "button-primary" : "button-outline"} button-small" data-attendance-tab="PENDING">Pending / Absent (${state.roster.length - present.length})</button></div>
          <input id="teacher-search" type="search" aria-label="Search roster" placeholder="Search name or roll number" value="${escapeHtml(state.search)}" /></div>
        <div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>STUDENT</th><th>ROLL</th><th>DEVICE</th><th>MARKED AT</th><th>VERIFICATION</th><th>STATUS</th><th>ACTION</th></tr></thead>
        <tbody>${filtered.length ? filtered.map((student) => `<tr><td>${escapeHtml(student.name)}</td><td>${escapeHtml(student.rollNo)}</td>
          <td><span class="teacher-status ${student.deviceStatus === "APPROVED" ? "present" : ""}">${escapeHtml(student.deviceStatus)}</span></td>
          <td>${escapeHtml(formatTime(student.updatedAt || student.endAt || student.startAt))}</td>
          <td>${escapeHtml(student.verificationMethod || "DEVICE")}</td>
          <td title="${escapeHtml(student.overrideReason || "")}"><span class="teacher-status ${student.status === "PRESENT" ? "present" : "absent"}">${escapeHtml(student.status)}</span></td>
          <td><button class="button button-quiet button-small" data-override-student="${escapeHtml(student.studentId)}">Override</button></td></tr>`).join("") :
          `<tr><td colspan="7" class="teacher-empty">${state.roster.length ? "No students match this tab or search." : "No students enrolled in this class."}</td></tr>`}</tbody></table></div>
      </section>
    </section>`;
}

function renderV2Timetable() {
  const days = ["MON","TUE","WED","THU","FRI","SAT","SUN"];
  const maxSlot = Math.max(0, ...state.v2Timetable.map((slot) => Number(slot.slot_index)));
  const grid = state.showWeekly
    ? `<div class="teacher-week-grid" style="grid-template-columns:repeat(${maxSlot + 2},minmax(105px,1fr))"><div class="teacher-week-cell teacher-week-head">DAY</div>${Array.from({ length: maxSlot + 1 }, (_, index) => `<div class="teacher-week-cell teacher-week-head">SLOT ${index + 1}</div>`).join("")}
      ${days.map((day) => `<div class="teacher-week-cell teacher-week-day">${day}</div>${Array.from({ length: maxSlot + 1 }, (_, index) => {
        const slot = state.v2Timetable.find((entry) => entry.day_of_week === day && Number(entry.slot_index) === index);
        return `<div class="teacher-week-cell">${slot ? `<div class="teacher-week-lecture ${slot.slot_type || (slot.is_recurring ? "THEORY" : "EXTRA")}">
          <strong>${escapeHtml(slot.subject_code)}</strong><span>${escapeHtml(slot.start_time)}–${escapeHtml(slot.end_time)}</span><small>${escapeHtml(slot.batch_name)} · ${escapeHtml(slot.room_name)}</small>
        </div>` : `<span class="teacher-free-slot">—</span>`}</div>`;
      }).join("")}`).join("")}</div>`
    : `<div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>DAY</th><th>SLOT</th><th>SUBJECT</th><th>BATCH</th><th>ROOM</th><th>TYPE</th></tr></thead>
      <tbody>${state.v2Timetable.length ? state.v2Timetable.map((slot) => `<tr><td>${escapeHtml(slot.day_of_week)}</td><td>${Number(slot.slot_index) + 1}<br/><small>${escapeHtml(slot.start_time)}-${escapeHtml(slot.end_time)}</small></td><td>${escapeHtml(slot.subject_code)} · ${escapeHtml(slot.subject_name)}</td><td>${escapeHtml(slot.batch_name)}</td><td>${escapeHtml(slot.room_name)}</td><td><span class="teacher-status ${slot.is_recurring ? "" : "present"}">${escapeHtml(slot.slot_type || (slot.is_recurring ? "REGULAR" : "EXTRA"))}</span></td></tr>`).join("") :
        `<tr><td colspan="6" class="teacher-empty">No published timetable slots.</td></tr>`}</tbody></table></div>`;
  return `<section class="teacher-card" style="margin-top:18px"><div class="teacher-card-head"><h2>Weekly timetable</h2><div><span class="count-badge">${state.v2Timetable.length}</span>
    <button class="button button-outline button-small" id="toggle-weekly">${state.showWeekly ? "Table view" : "Days × slots"}</button></div></div>${grid}</section>`;
}

function renderRequestInbox() {
  const incoming = state.lectureRequests.filter((item) => item.target_teacher_id === state.user?.user_id && item.status === "PENDING");
  const outgoing = state.lectureRequests.filter((item) => item.requester_teacher_id === state.user?.user_id);
  const peerContent = incoming.length ? incoming.map((item) => `<div class="teacher-history-item"><span><strong>${escapeHtml(item.type)}</strong> · ${escapeHtml(item.requester_name)} · ${escapeHtml(item.reason || "No reason")}</span>
    <span><button class="button button-primary button-small" data-request-action="APPROVE" data-request-id="${escapeHtml(item.id)}">Approve</button>
    <button class="button button-outline button-small" data-request-action="REJECT" data-request-id="${escapeHtml(item.id)}">Reject</button></span></div>`).join("") : `<div class="teacher-empty">No incoming pending requests.</div>`;
  const disputeContent = state.disputes.filter((item) => item.status === "PENDING").map((item) => `<div class="teacher-history-item"><span><strong>${escapeHtml(item.roll_no)} · ${escapeHtml(item.student_name)}</strong> · ${escapeHtml(item.subject_code || item.subject)} · ${escapeHtml(item.reason)}</span>
    <span><button class="button button-primary button-small" data-dispute-action="APPROVE" data-dispute-id="${escapeHtml(item.id)}">Approve</button>
    <button class="button button-outline button-small" data-dispute-action="REJECT" data-dispute-id="${escapeHtml(item.id)}">Reject</button></span></div>`).join("") || `<div class="teacher-empty">No pending student disputes.</div>`;
  const outgoingContent = outgoing.length ? outgoing.map((item) => `<div class="teacher-history-item"><span><strong>${escapeHtml(item.type)}</strong> · ${escapeHtml(item.target_name || "Admin")}</span><span class="teacher-status">${escapeHtml(item.status)}</span></div>`).join("") : `<div class="teacher-empty">No outgoing requests.</div>`;
  return `<section class="teacher-card" style="margin-top:18px"><div class="teacher-card-head"><h2>Requests & disputes</h2></div>
    <div class="teacher-card-body"><nav class="teacher-tabs" aria-label="Requests inbox">
      ${[["PEER","Incoming peer requests"],["DISPUTES","Student disputes"],["OUTGOING","Outgoing & my leave"]].map(([key,label]) => `<button class="button ${state.inboxTab === key ? "button-primary" : "button-outline"} button-small" data-inbox-tab="${key}">${label}</button>`).join("")}
    </nav>
    ${state.inboxTab === "PEER" ? peerContent : state.inboxTab === "DISPUTES" ? disputeContent : `${outgoingContent}${renderFacultyLeaveForm()}`}
    </div></section>`;
}

function renderFacultyLeaveForm() {
  const suggestions = state.leavePreview?.suggestions || state.leaveSuggestions?.suggestions || [];
  return `<section class="teacher-leave-panel"><h3>Request leave for a date</h3><form id="faculty-leave-form" class="teacher-session-form">
      <label>Date<input name="date" type="date" required value="${escapeHtml(state.leavePreview?.date || localDateInputValue())}" /></label>
      <label>Reason<input name="reason" maxlength="500" /></label>
      <button class="button button-outline" type="submit">Preview affected lectures</button>
    </form>
    ${state.leavePreview ? `<div class="teacher-empty" style="margin-top:12px">${suggestions.length} lecture(s) will be affected on ${escapeHtml(state.leavePreview.date)}.</div>
      ${suggestions.map((slot) => `<div class="teacher-history-item"><span><strong>${escapeHtml(slot.batchName)} · ${escapeHtml(slot.subjectCode)}</strong> · ${escapeHtml(slot.startTime)}-${escapeHtml(slot.endTime)}</span>
        <span>${slot.candidates.length ? escapeHtml(slot.candidates.map((candidate) => candidate.name).join(", ")) : "No free eligible substitute"}</span></div>`).join("")}
      ${state.leaveSuggestions?.date === state.leavePreview.date ? `<div class="teacher-status present">Leave submitted</div>` :
        `<form id="confirm-faculty-leave" class="teacher-leave-confirm"><input type="hidden" name="date" value="${escapeHtml(state.leavePreview.date)}" />
          <input type="hidden" name="reason" value="${escapeHtml(state.leavePreview.reason || "")}" />
          <button class="button button-primary" type="submit">Submit leave request</button></form>`}` : ""}
    </section>`;
}

function renderReviewAttendance() {
  const rows = state.reviewRoster.map((student) => {
    const reviewedStatus = ["PRESENT","ABSENT","EXCUSED","LATE"].includes(student.status) ? student.status : "ABSENT";
    return `<tr><td>${escapeHtml(student.rollNo)}</td><td>${escapeHtml(student.name)}</td>
      <td>${escapeHtml(student.status)}</td><td><select data-review-status="${escapeHtml(student.studentId)}" data-original-status="${reviewedStatus}">
        ${["PRESENT","ABSENT","EXCUSED","LATE"].map((status) => `<option value="${status}" ${status === reviewedStatus ? "selected" : ""}>${status}</option>`).join("")}
      </select></td><td><input data-review-reason="${escapeHtml(student.studentId)}" maxlength="300" placeholder="Required when changing status" /></td></tr>`;
  }).join("");
  return `<section class="teacher-card teacher-review" id="attendance-review"><div class="teacher-card-head"><h2>Review attendance · ${escapeHtml(state.reviewSession.subject || "Session")}</h2>
    <button class="button button-quiet button-small" id="close-review">Close</button></div>
    <p class="teacher-review-note">Only changed statuses are saved. Enter a short reason for each change.</p>
    <div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>ROLL</th><th>STUDENT</th><th>RECORDED</th><th>REVIEW STATUS</th><th>REASON</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="5" class="teacher-empty">No enrolled students found for this session.</td></tr>`}</tbody></table></div>
    <div class="teacher-review-actions"><button class="button button-primary" id="save-review">Save review</button></div></section>`;
}

function renderDefaulterTracker() {
  const assignmentKey = (assignment) => `${assignment.batchId}::${assignment.subjectId}`;
  const selected = state.assignments.find((item) => assignmentKey(item) === state.selectedAnalytics);
  const analytics = state.analytics;
  return `<section class="teacher-card teacher-analytics" style="margin-top:18px"><div class="teacher-card-head"><h2>My subjects & defaulters</h2></div>
    <div class="teacher-card-body"><form id="analytics-form" class="teacher-inline-form">
      <label>Batch / subject<select name="assignment" required><option value="">Choose an assignment</option>${state.assignments.map((item) => `<option value="${escapeHtml(assignmentKey(item))}" ${assignmentKey(item) === state.selectedAnalytics ? "selected" : ""}>${escapeHtml(item.batchName)} · ${escapeHtml(item.subjectCode)} — ${escapeHtml(item.subjectName)}</option>`).join("")}</select></label>
      <button class="button button-primary" type="submit" ${state.assignments.length ? "" : "disabled"}>Load analytics</button>
    </form>
    ${analytics && selected ? `<div class="teacher-analytics-summary"><span><strong>${analytics.classAverage}%</strong> class average</span><span><strong>${analytics.totalConducted}</strong> lectures conducted</span>
      <span><strong>${analytics.defaulterCount}</strong> below 75%</span><button class="button button-outline button-small" id="download-defaulters">Download CSV</button></div>
      <div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>ROLL NO</th><th>NAME</th><th>ATTENDED</th><th>TOTAL</th><th>%</th><th>STATUS</th><th>MUST ATTEND NEXT</th></tr></thead>
        <tbody>${analytics.students.map((student) => `<tr class="${student.status === "DEFAULTER" ? "teacher-defaulter" : ""}"><td>${escapeHtml(student.rollNo)}</td><td>${escapeHtml(student.name)}</td>
          <td>${student.attended}</td><td>${student.total}</td><td>${student.percentage}%</td><td>${escapeHtml(student.status)}</td><td>${student.mustAttendNext}</td></tr>`).join("")}</tbody></table></div>` :
      `<div class="teacher-empty">Choose one of your assigned batch and subject combinations to see attendance excluding holidays and exams.</div>`}
    </div></section>`;
}

function renderExtraLectureForm() {
  const assignments = state.assignments;
  const selected = assignments.find((item) => `${item.batchId}::${item.subjectId}` === state.extraForm?.assignmentKey);
  return `<section class="teacher-card teacher-extra" style="margin-top:18px"><div class="teacher-card-head"><h2>Add an extra lecture</h2>
    <button class="button button-quiet button-small" id="close-extra-lecture">Close</button></div>
    <div class="teacher-card-body"><form id="extra-lecture-form" class="teacher-inline-form">
      <label>Date<input name="date" type="date" required value="${escapeHtml(state.extraForm?.date || localDateInputValue())}" /></label>
      <label>Batch / subject<select name="assignment" required><option value="">Choose an assignment</option>${assignments.map((item) => {
        const key = `${item.batchId}::${item.subjectId}`;
        return `<option value="${escapeHtml(key)}" ${key === state.extraForm?.assignmentKey ? "selected" : ""}>${escapeHtml(item.batchName)} · ${escapeHtml(item.subjectCode)} — ${escapeHtml(item.subjectName)}</option>`;
      }).join("")}</select></label>
      <button class="button button-outline" type="submit">Find free slots</button>
    </form>
    ${state.extraSlots.length ? `<form id="confirm-extra-lecture" class="teacher-inline-form teacher-extra-confirm">
      <label>Free slot & room<select name="option" required><option value="">Choose a slot</option>${state.extraSlots.map((slot) => `<option value="${slot.slotIndex}|${escapeHtml(slot.roomId)}">${escapeHtml(slot.startTime)}–${escapeHtml(slot.endTime)} · ${escapeHtml(slot.roomName)}</option>`).join("")}</select></label>
      <button class="button button-primary" type="submit">Add lecture</button></form>` :
      state.extraForm?.searched ? `<div class="teacher-empty">No collision-free slots are available for this date.</div>` : ""}
    ${selected ? `<p class="teacher-review-note">Only free batch, teacher, and room slots are offered; holidays and exams are automatically blocked.</p>` : ""}
    </div></section>`;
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
    document.querySelectorAll("[data-start-slot]").forEach((form) => {
      form.addEventListener("submit", startTimetableLecture);
    });
    document.querySelector("#close-lecture")?.addEventListener("click", closeLecture);
    document.querySelector("#extend-session")?.addEventListener("click", extendSession);
    document.querySelector("#export-teacher-csv")?.addEventListener("click", exportRoster);
    document.querySelector("#toggle-weekly")?.addEventListener("click", () => {
      state.showWeekly = !state.showWeekly;
      renderDashboard();
    });
    document.querySelectorAll("[data-attendance-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        state.attendanceTab = button.dataset.attendanceTab;
        renderDashboard();
      });
    });
    document.querySelectorAll("[data-override-student]").forEach((button) => {
      button.addEventListener("click", () => overrideAttendance(button.dataset.overrideStudent));
    });
    document.querySelectorAll("[data-review-session]").forEach((button) => {
      button.addEventListener("click", () => openReview(button.dataset.reviewSession));
    });
    document.querySelector("#close-review")?.addEventListener("click", () => {
      state.reviewSession = null;
      state.reviewRoster = [];
      renderDashboard();
    });
    document.querySelector("#save-review")?.addEventListener("click", saveReview);
    document.querySelector("#teacher-search")?.addEventListener("input", (event) => {
      state.search = event.target.value;
      renderDashboard();
      const input = document.querySelector("#teacher-search");
      input?.focus();
      input?.setSelectionRange(state.search.length, state.search.length);
    });
    document.querySelectorAll("[data-request-action]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          await request(`/api/requests/${encodeURIComponent(button.dataset.requestId)}/respond`, {
            method: "PATCH",
            body: JSON.stringify({ action: button.dataset.requestAction }),
          });
          await loadDashboard();
        } catch (error) {
          state.error = error.message;
          renderDashboard();
        }
      });
    });
    document.querySelectorAll("[data-dispute-action]").forEach((button) => {
      button.addEventListener("click", async () => {
        try {
          await request(`/api/teacher/disputes/${encodeURIComponent(button.dataset.disputeId)}/respond`, {
            method: "PATCH",
            body: JSON.stringify({ action: button.dataset.disputeAction }),
          });
          await loadDashboard();
        } catch (error) {
          state.error = error.message;
          renderDashboard();
        }
      });
    });
    document.querySelectorAll("[data-inbox-tab]").forEach((button) => {
      button.addEventListener("click", () => {
        state.inboxTab = button.dataset.inboxTab;
        renderDashboard();
      });
    });
    document.querySelector("#faculty-leave-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      try {
        const date = String(form.get("date"));
        const preview = await request(`/api/teacher/leave/preview?date=${encodeURIComponent(date)}`);
        state.leavePreview = { ...preview, reason: String(form.get("reason") || "") };
        renderDashboard();
      } catch (error) {
        state.error = error.message;
        renderDashboard();
      }
    });
    document.querySelector("#confirm-faculty-leave")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      try {
        state.leaveSuggestions = await request("/api/teacher/leave", {
          method: "POST",
          body: JSON.stringify({ date: form.get("date"), reason: form.get("reason") }),
        });
        await loadDashboard();
        state.leavePreview = { ...state.leaveSuggestions, reason: String(form.get("reason") || "") };
        renderDashboard();
      } catch (error) {
        state.error = error.message;
        renderDashboard();
      }
    });
    document.querySelector("#analytics-form")?.addEventListener("submit", loadAnalytics);
    document.querySelector("#download-defaulters")?.addEventListener("click", downloadDefaulters);
    document.querySelector("#open-extra-lecture")?.addEventListener("click", () => {
      state.extraForm = { date: localDateInputValue(), assignmentKey: "", searched: false };
      state.extraSlots = [];
      renderDashboard();
    });
    document.querySelector("#close-extra-lecture")?.addEventListener("click", () => {
      state.extraForm = null;
      state.extraSlots = [];
      renderDashboard();
    });
    document.querySelector("#extra-lecture-form")?.addEventListener("submit", findExtraSlots);
    document.querySelector("#confirm-extra-lecture")?.addEventListener("submit", addExtraLecture);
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
      state.backupPin = null;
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

async function startTimetableLecture(event) {
    event.preventDefault();
    const form = event.currentTarget;
    state.busy = true;
    state.error = "";
    renderDashboard();
    try {
      const result = await request(`/api/teacher/timetable-slots/${encodeURIComponent(form.dataset.startSlot)}/start`, {
        method: "POST",
        body: JSON.stringify({ durationMinutes: Number(new FormData(form).get("durationMinutes")) }),
      });
      state.backupPin = null;
      state.session = { ...result, className: result.batchName };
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
    const endedSession = state.session;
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
      await openReview(endedSession.id);
    } catch (error) {
      state.error = error.message;
      state.busy = false;
      renderDashboard();
    }
}

async function extendSession() {
    if (!state.session) return;
    try {
      await request(`/api/sessions/${encodeURIComponent(state.session.id)}/extend`, {
        method: "PATCH",
        body: JSON.stringify({ minutes: 2 }),
      });
      await refreshRoster();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

async function refreshRoster() {
    if (!state.session) return;
    try {
      const [summary, session] = await Promise.all([
        request(`/api/sessions/${encodeURIComponent(state.session.id)}/summary`),
        request(`/api/teacher/sessions/${encodeURIComponent(state.session.id)}`),
      ]);
      const classInfo = state.classes.find((item) => item.id === session.classId);
      state.session = { ...session, className: classInfo?.name || state.session.className };
      state.roster = summary.roster || [];
      state.counts = {
        enrolled: state.roster.length,
        startRecorded: state.roster.filter((student) => student.startAt).length,
        endRecorded: state.roster.filter((student) => student.endAt).length,
        present: state.roster.filter((student) => student.status === "PRESENT").length,
        waiting: state.roster.filter((student) => student.status === "PENDING").length,
      };
      if (state.backupPin?.sessionId !== state.session.id || !state.backupPin?.expiresAt ||
          Date.parse(state.backupPin.expiresAt) <= Date.now() + 2_000) {
        state.backupPin = await request(`/api/sessions/${encodeURIComponent(state.session.id)}/backup-pin`);
      }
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

async function openReview(sessionId) {
    try {
      const [summary, session] = await Promise.all([
        request(`/api/sessions/${encodeURIComponent(sessionId)}/summary`),
        request(`/api/teacher/sessions/${encodeURIComponent(sessionId)}`),
      ]);
      state.reviewSession = session;
      state.reviewRoster = summary.roster || [];
      renderDashboard();
      document.querySelector("#attendance-review")?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

async function saveReview() {
    const changes = [...document.querySelectorAll("[data-review-status]")].flatMap((select) => {
      if (select.value === select.dataset.originalStatus) return [];
      const reason = [...document.querySelectorAll("[data-review-reason]")]
        .find((input) => input.dataset.reviewReason === select.dataset.reviewStatus)?.value.trim();
      return [{ studentId: select.dataset.reviewStatus, status: select.value, reason }];
    });
    if (!changes.length) {
      state.error = "No attendance changes to save.";
      return renderDashboard();
    }
    if (changes.some((change) => !change.reason)) {
      state.error = "Add a short reason for every manual attendance change.";
      return renderDashboard();
    }
    try {
      await request(`/api/sessions/${encodeURIComponent(state.reviewSession.id)}/review`, {
        method: "PATCH",
        body: JSON.stringify({ changes }),
      });
      state.reviewSession = null;
      state.reviewRoster = [];
      await loadDashboard();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

async function loadAnalytics(event) {
    event.preventDefault();
    const assignmentKey = new FormData(event.currentTarget).get("assignment");
    const assignment = state.assignments.find((item) => `${item.batchId}::${item.subjectId}` === assignmentKey);
    if (!assignment) return;
    state.selectedAnalytics = assignmentKey;
    try {
      const query = new URLSearchParams({ batchId: assignment.batchId, subjectId: assignment.subjectId });
      state.analytics = await request(`/api/teacher/analytics/defaulters?${query}`);
      renderDashboard();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

function downloadDefaulters() {
    if (!state.analytics) return;
    const rows = [
      ["Roll No","Name","Attended","Total","%","Status","Must Attend Next"],
      ...state.analytics.students.map((student) => [
        student.rollNo, student.name, student.attended, student.total, student.percentage,
        student.status, student.mustAttendNext,
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = `defaulters-${state.analytics.subjectCode}-${state.analytics.batchName}.csv`.replace(/[^\w.-]+/g, "-");
    link.click();
    URL.revokeObjectURL(link.href);
}

async function findExtraSlots(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const assignmentKey = String(form.get("assignment") || "");
    const assignment = state.assignments.find((item) => `${item.batchId}::${item.subjectId}` === assignmentKey);
    if (!assignment) {
      state.error = "Choose one of your assigned batch and subjects.";
      return renderDashboard();
    }
    const date = String(form.get("date"));
    state.extraForm = { date, assignmentKey, searched: true };
    try {
      const query = new URLSearchParams({
        date,
        batchId: assignment.batchId,
        teacherId: state.user.user_id,
        roomType: assignment.subjectType === "LAB" ? "LAB" : "CLASSROOM",
      });
      const result = await request(`/api/timetable/free-slots?${query}`);
      state.extraSlots = result.slots || [];
      renderDashboard();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
}

async function addExtraLecture(event) {
    event.preventDefault();
    const assignment = state.assignments.find((item) => `${item.batchId}::${item.subjectId}` === state.extraForm?.assignmentKey);
    const [slotIndex, roomId] = String(new FormData(event.currentTarget).get("option") || "").split("|");
    if (!assignment || !roomId || !Number.isInteger(Number(slotIndex))) return;
    try {
      await request("/api/teacher/extra-lectures", {
        method: "POST",
        body: JSON.stringify({
          batchId: assignment.batchId,
          subjectId: assignment.subjectId,
          roomId,
          date: state.extraForm.date,
          slotIndex: Number(slotIndex),
        }),
      });
      state.extraForm = null;
      state.extraSlots = [];
      await loadDashboard();
    } catch (error) {
      state.error = error.message;
      renderDashboard();
    }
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

function countdown(value) {
    const remaining = Math.max(0, Date.parse(value || "") - Date.now());
    const totalSeconds = Math.floor(remaining / 1000);
    return `${String(Math.floor(totalSeconds / 60)).padStart(2, "0")}:${String(totalSeconds % 60).padStart(2, "0")} remaining`;
}

function localDateInputValue() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function csvCell(value) {
    let text = String(value ?? "");
    if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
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

window.setInterval(() => {
    const timer = document.querySelector("#session-countdown");
    if (timer && state.session) timer.textContent = countdown(state.session.plannedEndAt);
}, 1000);
