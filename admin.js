const API_BASE_KEY = "attendance-api-base-url";
const TOKEN_KEY = "attendance-admin-token";
const app = document.querySelector("#app");

const state = {
  token: window.localStorage.getItem(TOKEN_KEY) || "",
  apiBase: window.localStorage.getItem(API_BASE_KEY) || "http://localhost:3000",
  tab: "teachers",
  teachers: [],
  rooms: [],
  academicRooms: [],
  holidays: [],
  facultyLeaves: [],
  timetableSnapshots: [],
  classes: [],
  students: [],
  devices: [],
  audit: [],
  courses: [],
  batches: [],
  subjects: [],
  rooms: [],
  timetablePreview: null,
  notice: "",
  busy: false,
  qr: null,
  editing: null,
};

async function api(path, options = {}) {
  const response = await fetch(`${state.apiBase.replace(/\/+$/, "")}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Server returned ${response.status}`);
  return payload;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function setNotice(message, type = "success") {
  state.notice = { message, type };
  if (document.querySelector("#admin-notice")) {
    document.querySelector("#admin-notice").innerHTML =
      `<div class="notice notice-${type}">${escapeHtml(message)}<button type="button" id="dismiss-admin-notice">×</button></div>`;
  }
}

function renderLogin() {
  app.innerHTML = `
    <main class="admin-login">
      <section class="login-card">
        <div class="admin-brand"><span class="admin-brand-mark">A</span><span><strong>Classroom</strong><small>ADMIN CONSOLE</small></span></div>
        <h1>Sign in</h1>
        <p>Use your institution administrator account.</p>
        <div id="login-message"></div>
        <form class="admin-form" id="login-form">
          <label class="field"><span>API server</span><input name="apiBase" type="url" value="${escapeHtml(state.apiBase)}" required /></label>
          <label class="field"><span>Email</span><input name="email" type="email" placeholder="admin@school.local" required /></label>
          <label class="field"><span>Password</span><input name="password" type="password" required /></label>
          <button class="button button-primary" type="submit">Sign in</button>
        </form>
      </section>
    </main>`;
  document.querySelector("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    state.apiBase = String(form.get("apiBase")).trim().replace(/\/+$/, "");
    window.localStorage.setItem(API_BASE_KEY, state.apiBase);
    const message = document.querySelector("#login-message");
    message.innerHTML = `<div class="notice notice-pending">Signing in…</div>`;
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email")).trim(),
          password: String(form.get("password")),
        }),
      });
      if (result.user.role !== "ADMIN") throw new Error("This account does not have administrator access.");
      state.token = result.token;
      window.localStorage.setItem(TOKEN_KEY, state.token);
      await verifyAndLoad();
    } catch (error) {
      message.innerHTML = `<div class="notice notice-error">${escapeHtml(error.message)}</div>`;
    }
  });
}

async function verifyAndLoad() {
  try {
    const me = await api("/api/auth/me");
    if (me.user.role !== "ADMIN") throw new Error("Administrator access required.");
    await refreshAll();
  } catch (error) {
    state.token = "";
    window.localStorage.removeItem(TOKEN_KEY);
    renderLogin();
  }
}

async function refreshAll() {
  if (!state.token) return renderLogin();
  state.busy = true;
  renderShell();
  try {
    const [teachers, rooms, classes, students, devices, audit] = await Promise.all([
      api("/api/admin/teachers"),
      api("/api/admin/rooms"),
      api("/api/admin/classes"),
      api("/api/admin/students"),
      api("/api/admin/devices"),
      api("/api/admin/audit-logs"),
    ]);
    state.teachers = teachers.teachers || [];
    state.rooms = rooms.rooms || [];
    state.classes = classes.classes || [];
    state.students = students.students || [];
    state.devices = devices.devices || [];
    state.audit = audit.logs || [];
    const [courses, batches, subjects, v2Rooms, holidays, leaves, snapshots] = await Promise.all([
      api("/api/admin/courses"),
      api("/api/admin/batches"),
      api("/api/admin/subjects"),
      api("/api/admin/academic-rooms"),
      api("/api/admin/holidays"),
      api("/api/admin/faculty-leaves"),
      api("/api/admin/timetable/history"),
    ]);
    state.courses = courses.courses || [];
    state.batches = batches.batches || [];
    state.subjects = subjects.subjects || [];
    state.academicRooms = v2Rooms.rooms || [];
    state.holidays = holidays.holidays || [];
    state.facultyLeaves = leaves.leaves || [];
    state.timetableSnapshots = snapshots.snapshots || [];
  } catch (error) {
    setNotice(error.message, "error");
  } finally {
    state.busy = false;
    renderShell();
  }
}

function renderShell() {
  app.innerHTML = `
    <main class="admin-shell">
      <header class="admin-topbar">
        <div class="admin-brand"><span class="admin-brand-mark">A</span><span><strong>Classroom</strong><small>ADMIN CONSOLE</small></span></div>
        <div class="admin-actions">
          <a class="button button-outline teacher-link" href="/">Teacher dashboard</a>
          <button class="button button-outline" id="refresh-admin" type="button">${state.busy ? "Loading…" : "Refresh"}</button>
          <button class="button button-quiet" id="logout-admin" type="button">Sign out</button>
        </div>
      </header>
      <div class="admin-layout">
        <div class="admin-heading"><div><p class="eyebrow">ADMINISTRATION</p><h1>Institution control</h1><p>Manage users, classrooms, classes, student devices, and audit activity.</p></div></div>
        <div id="admin-notice" class="admin-notice">${state.notice ? `<div class="notice notice-${state.notice.type}">${escapeHtml(state.notice.message)}</div>` : ""}</div>
        <nav class="admin-tabs" aria-label="Admin sections">
          ${tabButton("teachers", "Teachers")}
          ${tabButton("rooms", "Rooms")}
          ${tabButton("classes", "Classes")}
          ${tabButton("students", "Students")}
          ${tabButton("devices", "Devices")}
          ${tabButton("audit", "Audit")}
          ${tabButton("courses", "Courses")}
          ${tabButton("batches", "Batches")}
          ${tabButton("subjects", "Subjects")}
          ${tabButton("v2rooms", "Rooms v2")}
          ${tabButton("timetable", "Timetable")}
          ${tabButton("calendar", "Holiday / Exam Calendar")}
          ${tabButton("leaves", "Faculty Leave")}
          ${tabButton("history", "Timetable History")}
        </nav>
        ${renderActiveTab()}
      </div>
      ${state.qr ? renderQrModal() : ""}
      ${state.editing ? renderEditModal() : ""}
    </main>`;
  bindShellEvents();
}

function tabButton(tab, label) {
  return `<button class="admin-tab ${state.tab === tab ? "active" : ""}" type="button" data-tab="${tab}">${label}</button>`;
}

function renderActiveTab() {
  if (state.tab === "teachers") return renderTeachers();
  if (state.tab === "rooms") return renderRooms();
  if (state.tab === "classes") return renderClasses();
  if (state.tab === "students") return renderStudents();
  if (state.tab === "devices") return renderDevices();
  if (state.tab === "courses") return renderCourses();
  if (state.tab === "batches") return renderBatches();
  if (state.tab === "subjects") return renderSubjects();
  if (state.tab === "v2rooms") return renderV2Rooms();
  if (state.tab === "timetable") return renderTimetableBuilder();
  if (state.tab === "calendar") return renderCalendar();
  if (state.tab === "leaves") return renderFacultyLeaves();
  if (state.tab === "history") return renderTimetableHistory();
  return renderAudit();
}

function bindShellEvents() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      renderShell();
    });
  });
  document.querySelector("#refresh-admin")?.addEventListener("click", refreshAll);
  document.querySelector("#logout-admin")?.addEventListener("click", () => {
    state.token = "";
    window.localStorage.removeItem(TOKEN_KEY);
    renderLogin();
  });
  document.querySelector("#dismiss-admin-notice")?.addEventListener("click", () => {
    state.notice = "";
    renderShell();
  });
  document.querySelector("#close-qr")?.addEventListener("click", () => {
    state.qr = null;
    renderShell();
  });
  document.querySelector("#close-edit")?.addEventListener("click", () => {
    state.editing = null;
    renderShell();
  });
  document.querySelector("#cancel-edit")?.addEventListener("click", () => {
    state.editing = null;
    renderShell();
  });
  document.querySelectorAll(".edit-record").forEach((button) => {
    button.addEventListener("click", () => {
      state.editing = { kind: button.dataset.kind, id: button.dataset.id };
      renderShell();
    });
  });
  document.querySelector("#edit-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const kind = state.editing.kind;
    const body = { active: form.get("active") === "true" };
    if (kind === "teachers") {
      body.staffId = form.get("staffId");
      body.name = form.get("name");
      body.email = form.get("email");
      if (String(form.get("password")).trim()) body.password = form.get("password");
    } else if (kind === "rooms") {
      body.roomCode = form.get("roomCode");
      body.building = form.get("building");
      body.floor = form.get("floor");
      body.subnetCidr = form.get("subnetCidr");
      body.networkProfile = form.get("networkProfile");
      if (String(form.get("bleSecret")).trim()) body.bleSecret = form.get("bleSecret");
      if (form.get("clearBleSecret") === "on") body.clearBleSecret = true;
    } else if (kind === "classes") {
      body.name = form.get("name");
      body.subject = form.get("subject");
      body.teacherId = form.get("teacherId");
      body.roomId = form.get("roomId") || null;
    } else if (kind === "students") {
      body.rollNo = form.get("rollNo");
      body.name = form.get("name");
      body.classId = form.get("classId") || null;
    }
    try {
      await api(`/api/admin/${kind}/${encodeURIComponent(state.editing.id)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      state.editing = null;
      const labels = { teachers: "Teacher", rooms: "Classroom", classes: "Class", students: "Student" };
      setNotice(`${labels[kind]} updated.`);
      await refreshAll();
    } catch (error) {
      setNotice(error.message, "error");
      renderShell();
    }
  });

  document.querySelector("#teacher-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/teachers", {
        method: "POST",
        body: JSON.stringify({
          staffId: form.get("staffId"),
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
        }),
      });
      setNotice("Teacher created.");
      await refreshAll();
    } catch (error) {
      setNotice(error.message, "error");
      renderShell();
    }
  });
  document.querySelector("#room-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/rooms", {
        method: "POST",
        body: JSON.stringify({
          roomCode: form.get("roomCode"),
          building: form.get("building"),
          floor: form.get("floor"),
          subnetCidr: form.get("subnetCidr"),
          networkProfile: form.get("networkProfile"),
          bleSecret: form.get("bleSecret"),
        }),
      });
      setNotice("Room registered.");
      await refreshAll();
    } catch (error) {
      setNotice(error.message, "error");
      renderShell();
    }
  });
  document.querySelector("#class-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/classes", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"),
          subject: form.get("subject"),
          teacherId: form.get("teacherId"),
          roomId: form.get("roomId"),
        }),
      });
      setNotice("Class created.");
      await refreshAll();
    } catch (error) {
      setNotice(error.message, "error");
      renderShell();
    }
  });
  document.querySelector("#student-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/students", {
        method: "POST",
        body: JSON.stringify({
          rollNo: form.get("rollNo"),
          name: form.get("name"),
          classId: form.get("classId"),
        }),
      });
      setNotice("Student added.");
      await refreshAll();
    } catch (error) {
      setNotice(error.message, "error");
      renderShell();
    }
  });
  document.querySelectorAll(".teacher-status").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await api(`/api/admin/teachers/${encodeURIComponent(button.dataset.id)}`, {
          method: "PATCH",
          body: JSON.stringify({ active: button.dataset.active === "true" }),
        });
        setNotice("Teacher status updated.");
        await refreshAll();
      } catch (error) {
        setNotice(error.message, "error");
        renderShell();
      }
    });
  });
  document.querySelectorAll(".student-qr").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        const result = await api(`/api/admin/students/${encodeURIComponent(button.dataset.id)}/enroll-qr`, { method: "POST" });
        state.qr = {
          payload: result.qrPayload,
          expiresAt: result.expiresAt,
          rollNo: button.dataset.roll,
          name: button.dataset.name,
        };
        renderShell();
      } catch (error) {
        setNotice(error.message, "error");
        renderShell();
      }
    });
  });
  document.querySelectorAll(".device-action").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await api(`/api/admin/devices/${encodeURIComponent(button.dataset.id)}/${button.dataset.action}`, { method: "POST" });
        setNotice(`Device ${button.dataset.action === "approve" ? "approved" : "revoked"}.`);
        await refreshAll();
      } catch (error) {
        setNotice(error.message, "error");
        renderShell();
      }
    });
  });
  document.querySelector("#course-v2-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/courses", {
        method: "POST",
        body: JSON.stringify({
          code: form.get("code"), name: form.get("name"), semester: Number(form.get("semester")),
          workingDays: ["MON","TUE","WED","THU","FRI"], maxLecturesPerDay: 6,
          slotDurationMinutes: 60, dayStartTime: "09:00", breakSlots: [3],
        }),
      });
      setNotice("Course created.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#batch-v2-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/batches", {
        method: "POST",
        body: JSON.stringify({ courseId: form.get("courseId"), name: form.get("name"), strength: Number(form.get("strength")) }),
      });
      setNotice("Batch created.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#subject-v2-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/subjects", {
        method: "POST",
        body: JSON.stringify({
          courseId: form.get("courseId"), code: form.get("code"), name: form.get("name"),
          type: form.get("type"), requiresRoomType: form.get("requiresRoomType"),
          weeklyLecturesRequired: Number(form.get("weeklyLecturesRequired")),
          consecutiveSlots: Number(form.get("consecutiveSlots")),
        }),
      });
      setNotice("Subject created.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#room-v2-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/academic-rooms", {
        method: "POST",
        body: JSON.stringify({ name: form.get("name"), type: form.get("type"), capacity: Number(form.get("capacity")), networkProfile: form.get("networkProfile") || null }),
      });
      setNotice("V2 room created.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#generate-timetable")?.addEventListener("click", async () => {
    const courseId = document.querySelector("#timetable-course")?.value;
    const batchId = document.querySelector("#timetable-batch")?.value;
    try {
      const result = await api("/api/admin/timetable/generate", {
        method: "POST",
        body: JSON.stringify({ courseId, batchId }),
      });
      state.timetablePreview = result.preview;
      setNotice(state.timetablePreview?.ok ? "Conflict-free timetable preview generated." : state.timetablePreview?.conflict, state.timetablePreview?.ok ? "success" : "error");
      renderShell();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#publish-timetable")?.addEventListener("click", async () => {
    if (!state.timetablePreview?.ok) return;
    try {
      await api("/api/admin/timetable/publish", {
        method: "POST",
        body: JSON.stringify({ courseId: document.querySelector("#timetable-course")?.value, grid: state.timetablePreview.grid }),
      });
      setNotice("Timetable published.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelector("#holiday-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/admin/holidays", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"), startDate: form.get("startDate"),
          endDate: form.get("endDate"), type: form.get("type"),
        }),
      });
      setNotice("Calendar exception saved.");
      await refreshAll();
    } catch (error) { setNotice(error.message, "error"); renderShell(); }
  });
  document.querySelectorAll("[data-delete-holiday]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await api(`/api/admin/holidays/${encodeURIComponent(button.dataset.deleteHoliday)}`, { method: "DELETE" });
        setNotice("Calendar exception removed.");
        await refreshAll();
      } catch (error) { setNotice(error.message, "error"); renderShell(); }
    });
  });
  document.querySelectorAll("[data-reassign-leave]").forEach((button) => {
    button.addEventListener("click", async () => {
      const substituteTeacherId = document.querySelector(`[data-substitute="${CSS.escape(button.dataset.slotId)}"]`)?.value;
      if (!substituteTeacherId) return setNotice("Select an eligible substitute first.", "error");
      try {
        await api(`/api/admin/faculty-leaves/${encodeURIComponent(button.dataset.leaveId)}/reassign`, {
          method: "POST",
          body: JSON.stringify({ slotId: button.dataset.slotId, substituteTeacherId }),
        });
        setNotice("Lecture reassigned.");
        await refreshAll();
      } catch (error) { setNotice(error.message, "error"); renderShell(); }
    });
  });
  document.querySelectorAll("[data-rollback-snapshot]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm("Restore this timetable version? The current published timetable will also be saved as a snapshot.")) return;
      try {
        await api(`/api/admin/timetable/history/${encodeURIComponent(button.dataset.rollbackSnapshot)}/rollback`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        setNotice("Timetable restored from history.");
        await refreshAll();
      } catch (error) { setNotice(error.message, "error"); renderShell(); }
    });
  });
}

function renderTeachers() {
  return `
    <div class="admin-grid">
      <section class="admin-card">
        <div class="admin-card-head"><h2>Add teacher</h2></div>
        <div class="admin-card-body">
          <form class="admin-form" id="teacher-form">
            <label class="field"><span>Staff ID</span><input name="staffId" required maxlength="40" /></label>
            <label class="field"><span>Name</span><input name="name" required maxlength="100" /></label>
            <label class="field"><span>Email</span><input name="email" type="email" required /></label>
            <label class="field"><span>Temporary password</span><input name="password" type="password" required minlength="8" /></label>
            <button class="button button-primary" type="submit">Create teacher</button>
          </form>
        </div>
      </section>
      <section class="admin-card">
        <div class="admin-card-head"><h2>Teachers <span class="count-badge">${state.teachers.length}</span></h2></div>
        <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>STAFF</th><th>NAME</th><th>EMAIL</th><th>STATUS</th><th>ACTION</th></tr></thead>
        <tbody>${state.teachers.length ? state.teachers.map((teacher) => `
          <tr><td>${escapeHtml(teacher.staffId)}</td><td>${escapeHtml(teacher.name)}</td><td>${escapeHtml(teacher.email)}</td>
          <td><span class="status-pill ${teacher.active ? "approved" : "revoked"}">${teacher.active ? "Active" : "Disabled"}</span></td>
          <td><div class="admin-row-actions"><button class="button button-outline edit-record" data-kind="teachers" data-id="${escapeHtml(teacher.id)}">Edit</button><button class="button button-outline teacher-status" data-id="${escapeHtml(teacher.id)}" data-active="${!teacher.active}">${teacher.active ? "Disable" : "Enable"}</button></div></td></tr>`).join("") :
          `<tr><td colspan="5">No teachers created.</td></tr>`}</tbody></table></div>
      </section>
    </div>`;
}

function renderRooms() {
  return `
    <div class="admin-grid">
      <section class="admin-card"><div class="admin-card-head"><h2>Add classroom</h2></div><div class="admin-card-body">
        <form class="admin-form" id="room-form">
          <label class="field"><span>Room code</span><input name="roomCode" placeholder="Room 101" required /></label>
          <div class="form-row"><label class="field"><span>Building</span><input name="building" /></label><label class="field"><span>Floor</span><input name="floor" /></label></div>
          <label class="field"><span>Client subnet CIDR</span><input name="subnetCidr" placeholder="192.168.137.0/24" /></label>
          <label class="field"><span>Network profile label</span><input name="networkProfile" placeholder="ClassroomRouter" /></label>
          <label class="field"><span>Beacon secret (optional)</span><input name="bleSecret" type="password" /></label>
          <button class="button button-primary" type="submit">Register room</button>
        </form>
      </div></section>
      <section class="admin-card"><div class="admin-card-head"><h2>Rooms <span class="count-badge">${state.rooms.length}</span></h2></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>ROOM</th><th>BUILDING</th><th>FLOOR</th><th>SUBNET</th><th>NETWORK PROFILE</th><th>STATUS</th><th>ACTION</th></tr></thead>
      <tbody>${state.rooms.length ? state.rooms.map((room) => `<tr><td>${escapeHtml(room.roomCode)}</td><td>${escapeHtml(room.building || "—")}</td><td>${escapeHtml(room.floor || "—")}</td><td>${escapeHtml(room.subnetCidr || "—")}</td><td>${escapeHtml(room.networkProfile || "—")}</td><td><span class="status-pill ${room.active ? "approved" : "revoked"}">${room.active ? "Active" : "Disabled"}</span></td><td><button class="button button-outline edit-record" data-kind="rooms" data-id="${escapeHtml(room.id)}">Edit</button></td></tr>`).join("") : `<tr><td colspan="7">No rooms registered.</td></tr>`}</tbody></table></div></section>
    </div>`;
}

function renderClasses() {
  return `
    <div class="admin-grid">
      <section class="admin-card"><div class="admin-card-head"><h2>Add class</h2></div><div class="admin-card-body">
        <form class="admin-form" id="class-form">
          <label class="field"><span>Class name</span><input name="name" placeholder="TY BSc CS" required /></label>
          <label class="field"><span>Subject</span><input name="subject" placeholder="Internet of Things" required /></label>
          <label class="field"><span>Teacher</span><select name="teacherId" required>${state.teachers.map((teacher) => `<option value="${escapeHtml(teacher.id)}">${escapeHtml(teacher.name)}</option>`).join("")}</select></label>
          <label class="field"><span>Room</span><select name="roomId">${state.rooms.map((room) => `<option value="${escapeHtml(room.id)}">${escapeHtml(room.roomCode)}</option>`).join("")}</select></label>
          <button class="button button-primary" type="submit" ${state.teachers.length ? "" : "disabled"}>Create class</button>
        </form>
      </div></section>
      <section class="admin-card"><div class="admin-card-head"><h2>Classes <span class="count-badge">${state.classes.length}</span></h2></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CLASS</th><th>SUBJECT</th><th>TEACHER</th><th>ROOM</th><th>STATUS</th><th>ACTION</th></tr></thead>
      <tbody>${state.classes.length ? state.classes.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.subject)}</td><td>${escapeHtml(item.teacherName || "—")}</td><td>${escapeHtml(item.roomCode || "—")}</td><td><span class="status-pill ${item.active ? "approved" : "revoked"}">${item.active ? "Active" : "Disabled"}</span></td><td><button class="button button-outline edit-record" data-kind="classes" data-id="${escapeHtml(item.id)}">Edit</button></td></tr>`).join("") : `<tr><td colspan="6">No classes created.</td></tr>`}</tbody></table></div></section>
    </div>`;
}

function renderStudents() {
  return `
    <div class="admin-grid">
      <section class="admin-card"><div class="admin-card-head"><h2>Add student</h2></div><div class="admin-card-body">
        <form class="admin-form" id="student-form">
          <label class="field"><span>Roll number</span><input name="rollNo" required maxlength="40" /></label>
          <label class="field"><span>Student name</span><input name="name" required maxlength="100" /></label>
          <label class="field"><span>Class</span><select name="classId">${state.classes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} — ${escapeHtml(item.subject)}</option>`).join("")}</select></label>
          <button class="button button-primary" type="submit" ${state.classes.length ? "" : "disabled"}>Add student</button>
        </form>
      </div></section>
      <section class="admin-card"><div class="admin-card-head"><h2>Students <span class="count-badge">${state.students.length}</span></h2></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>ROLL</th><th>NAME</th><th>CLASS</th><th>STATUS</th><th>DEVICE</th><th>ACTION</th></tr></thead>
      <tbody>${state.students.length ? state.students.map((student) => `
        <tr><td>${escapeHtml(student.rollNo)}</td><td>${escapeHtml(student.name)}</td><td>${escapeHtml(student.className || "—")}</td>
        <td><span class="status-pill ${student.active ? "approved" : "revoked"}">${student.active ? "Active" : "Disabled"}</span></td>
        <td><span class="status-pill ${escapeHtml(String(student.deviceStatus || "pending").toLowerCase())}">${escapeHtml(student.deviceStatus || "Not linked")}</span></td>
        <td><div class="admin-row-actions"><button class="button button-outline edit-record" data-kind="students" data-id="${escapeHtml(student.id)}">Edit</button><button class="button button-outline student-qr" data-id="${escapeHtml(student.id)}" data-roll="${escapeHtml(student.rollNo)}" data-name="${escapeHtml(student.name)}">Generate QR</button></div></td></tr>`).join("") : `<tr><td colspan="6">No students added.</td></tr>`}</tbody></table></div></section>
    </div>`;
}

function renderEditModal() {
  const { kind, id } = state.editing;
  const record = state[kind]?.find((item) => item.id === id);
  if (!record) return "";
  const activeOptions = `<option value="true" ${record.active ? "selected" : ""}>Active</option><option value="false" ${record.active ? "" : "selected"}>Disabled</option>`;
  let title = "";
  let fields = "";
  if (kind === "teachers") {
    title = "Edit teacher";
    fields = `
      <label class="field"><span>Staff ID</span><input name="staffId" value="${escapeHtml(record.staffId)}" required maxlength="40" /></label>
      <label class="field"><span>Name</span><input name="name" value="${escapeHtml(record.name)}" required maxlength="100" /></label>
      <label class="field"><span>Email</span><input name="email" type="email" value="${escapeHtml(record.email)}" required /></label>
      <label class="field"><span>Reset password (leave blank to keep current)</span><input name="password" type="password" minlength="8" /></label>`;
  } else if (kind === "rooms") {
    title = "Edit classroom";
    fields = `
      <label class="field"><span>Room code</span><input name="roomCode" value="${escapeHtml(record.roomCode)}" required maxlength="40" /></label>
      <div class="form-row"><label class="field"><span>Building</span><input name="building" value="${escapeHtml(record.building || "")}" maxlength="100" /></label><label class="field"><span>Floor</span><input name="floor" value="${escapeHtml(record.floor || "")}" maxlength="40" /></label></div>
      <label class="field"><span>Client subnet CIDR</span><input name="subnetCidr" value="${escapeHtml(record.subnetCidr || "")}" placeholder="192.168.137.0/24" /></label>
      <label class="field"><span>Network profile label</span><input name="networkProfile" value="${escapeHtml(record.networkProfile || "")}" placeholder="ClassroomRouter" /></label>
      <label class="field"><span>Replace beacon secret (leave blank to keep current)</span><input name="bleSecret" type="password" minlength="32" /></label>
      <label class="check-field"><input name="clearBleSecret" type="checkbox" /><span>Clear the existing beacon secret</span></label>`;
  } else if (kind === "classes") {
    title = "Edit class";
    fields = `
      <label class="field"><span>Class name</span><input name="name" value="${escapeHtml(record.name)}" required maxlength="100" /></label>
      <label class="field"><span>Subject</span><input name="subject" value="${escapeHtml(record.subject)}" required maxlength="80" /></label>
      <label class="field"><span>Teacher</span><select name="teacherId" required>${state.teachers.map((teacher) => `<option value="${escapeHtml(teacher.id)}" ${teacher.id === record.teacherId ? "selected" : ""}>${escapeHtml(teacher.name)}${teacher.active ? "" : " (disabled)"}</option>`).join("")}</select></label>
      <label class="field"><span>Room</span><select name="roomId"><option value="">No room assigned</option>${state.rooms.map((room) => `<option value="${escapeHtml(room.id)}" ${room.id === record.roomId ? "selected" : ""}>${escapeHtml(room.roomCode)}${room.active ? "" : " (disabled)"}</option>`).join("")}</select></label>`;
  } else if (kind === "students") {
    title = "Edit student";
    fields = `
      <label class="field"><span>Roll number</span><input name="rollNo" value="${escapeHtml(record.rollNo)}" required maxlength="40" /></label>
      <label class="field"><span>Student name</span><input name="name" value="${escapeHtml(record.name)}" required maxlength="100" /></label>
      <label class="field"><span>Class</span><select name="classId"><option value="">No class assigned</option>${state.classes.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === record.classId ? "selected" : ""}>${escapeHtml(item.name)} — ${escapeHtml(item.subject)}${item.active ? "" : " (disabled)"}</option>`).join("")}</select></label>`;
  }
  return `
    <div class="edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
      <section class="edit-modal-card">
        <div class="admin-card-head"><h2 id="edit-title">${title}</h2><button class="button button-quiet" id="close-edit" type="button" aria-label="Close">×</button></div>
        <form class="admin-form edit-form" id="edit-form">
          ${fields}
          <label class="field"><span>Status</span><select name="active">${activeOptions}</select></label>
          <div class="admin-row-actions"><button class="button button-primary" type="submit">Save changes</button><button class="button button-outline" id="cancel-edit" type="button">Cancel</button></div>
        </form>
      </section>
    </div>`;
}

function renderDevices() {
  return `
    <section class="admin-card">
      <div class="admin-card-head"><h2>Student devices <span class="count-badge">${state.devices.length}</span></h2></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>STUDENT</th><th>MODEL</th><th>BINDING</th><th>STATUS</th><th>ACTION</th></tr></thead>
      <tbody>${state.devices.length ? state.devices.map((device) => `
        <tr><td>${escapeHtml(device.studentName)} · ${escapeHtml(device.rollNo)}</td><td>${escapeHtml(device.model || "Unknown")}</td>
        <td>${escapeHtml(device.bindingHash ? `${device.bindingHash.slice(0, 12)}…` : "—")}</td>
        <td><span class="status-pill ${escapeHtml(device.status.toLowerCase())}">${escapeHtml(device.status)}</span></td>
        <td>${device.status === "APPROVED"
          ? `<button class="button button-outline device-action" data-id="${escapeHtml(device.id)}" data-action="revoke">Revoke</button>`
          : `<button class="button button-primary device-action" data-id="${escapeHtml(device.id)}" data-action="approve">Approve</button>`}</td></tr>`).join("") :
        `<tr><td colspan="5">No devices enrolled.</td></tr>`}</tbody></table></div>
    </section>`;
}

function renderCourses() {
  return `<div class="admin-grid"><section class="admin-card"><div class="admin-card-head"><h2>Courses</h2></div><div class="admin-card-body">
    <form class="admin-form" id="course-v2-form">
      <label class="field"><span>Code</span><input name="code" required /></label>
      <label class="field"><span>Name</span><input name="name" required /></label>
      <label class="field"><span>Semester</span><input name="semester" type="number" min="1" required /></label>
      <button class="button button-primary" type="submit">Create course</button>
    </form></div></section><section class="admin-card"><div class="admin-card-head"><h2>Course rules</h2></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CODE</th><th>NAME</th><th>SEMESTER</th><th>DAYS</th><th>DAILY CAP</th></tr></thead>
    <tbody>${state.courses.map((course) => `<tr><td>${escapeHtml(course.code)}</td><td>${escapeHtml(course.name)}</td><td>${course.semester}</td><td>${escapeHtml((course.workingDays || []).join(", "))}</td><td>${course.maxLecturesPerDay}</td></tr>`).join("")}</tbody></table></div></section></div>`;
}

function renderBatches() {
  return `<div class="admin-grid"><section class="admin-card"><div class="admin-card-head"><h2>Add batch</h2></div><div class="admin-card-body">
    <form class="admin-form" id="batch-v2-form">
      <label class="field"><span>Course</span><select name="courseId" required>${state.courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(course.code)}</option>`).join("")}</select></label>
      <label class="field"><span>Batch name</span><input name="name" required /></label>
      <label class="field"><span>Strength</span><input name="strength" type="number" min="1" required /></label>
      <button class="button button-primary" type="submit">Create batch</button>
    </form></div></section><section class="admin-card"><div class="admin-card-head"><h2>Batches</h2></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>COURSE</th><th>BATCH</th><th>STRENGTH</th></tr></thead>
    <tbody>${state.batches.map((batch) => `<tr><td>${escapeHtml(batch.course_code)}</td><td>${escapeHtml(batch.name)}</td><td>${batch.strength}</td></tr>`).join("")}</tbody></table></div></section></div>`;
}

function renderSubjects() {
  return `<div class="admin-grid"><section class="admin-card"><div class="admin-card-head"><h2>Add subject</h2></div><div class="admin-card-body">
    <form class="admin-form" id="subject-v2-form">
      <label class="field"><span>Course</span><select name="courseId" required>${state.courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(course.code)}</option>`).join("")}</select></label>
      <label class="field"><span>Code</span><input name="code" required /></label>
      <label class="field"><span>Name</span><input name="name" required /></label>
      <label class="field"><span>Type</span><select name="type"><option>THEORY</option><option>LAB</option></select></label>
      <label class="field"><span>Room type</span><select name="requiresRoomType"><option>CLASSROOM</option><option>LAB</option></select></label>
      <label class="field"><span>Weekly quota</span><input name="weeklyLecturesRequired" type="number" min="1" required /></label>
      <label class="field"><span>Consecutive slots</span><input name="consecutiveSlots" type="number" min="1" value="1" required /></label>
      <button class="button button-primary" type="submit">Create subject</button>
    </form></div></section><section class="admin-card"><div class="admin-card-head"><h2>Subjects</h2></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CODE</th><th>NAME</th><th>TYPE</th><th>QUOTA</th><th>ROOM</th></tr></thead>
    <tbody>${state.subjects.map((subject) => `<tr><td>${escapeHtml(subject.code)}</td><td>${escapeHtml(subject.name)}</td><td>${subject.type}</td><td>${subject.weekly_lectures_required}</td><td>${subject.requires_room_type}</td></tr>`).join("")}</tbody></table></div></section></div>`;
}

function renderV2Rooms() {
  return `<div class="admin-grid"><section class="admin-card"><div class="admin-card-head"><h2>Add academic room</h2></div><div class="admin-card-body">
    <form class="admin-form" id="room-v2-form">
      <label class="field"><span>Name</span><input name="name" required /></label>
      <label class="field"><span>Type</span><select name="type"><option>CLASSROOM</option><option>LAB</option></select></label>
      <label class="field"><span>Capacity</span><input name="capacity" type="number" min="1" required /></label>
      <label class="field"><span>Network profile</span><input name="networkProfile" /></label>
      <button class="button button-primary" type="submit">Create room</button>
    </form></div></section><section class="admin-card"><div class="admin-card-head"><h2>Academic rooms</h2></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>NAME</th><th>TYPE</th><th>CAPACITY</th><th>NETWORK</th></tr></thead>
    <tbody>${state.academicRooms.map((room) => `<tr><td>${escapeHtml(room.name)}</td><td>${room.type}</td><td>${room.capacity}</td><td>${escapeHtml(room.network_profile || "—")}</td></tr>`).join("")}</tbody></table></div></section></div>`;
}

function renderTimetableBuilder() {
  const preview = state.timetablePreview;
  const gridRows = preview?.grid || [];
  const days = ["MON","TUE","WED","THU","FRI","SAT"];
  return `<section class="admin-card"><div class="admin-card-head"><h2>Smart timetable builder</h2></div><div class="admin-card-body">
    <div class="admin-grid" style="grid-template-columns:1fr 1fr">
      <label class="field"><span>Course</span><select id="timetable-course">${state.courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(course.code)}</option>`).join("")}</select></label>
      <label class="field"><span>Batch</span><select id="timetable-batch">${state.batches.map((batch) => `<option value="${escapeHtml(batch.id)}">${escapeHtml(batch.course_code)} · ${escapeHtml(batch.name)}</option>`).join("")}</select></label>
    </div>
    <button class="button button-primary" id="generate-timetable" type="button">Generate timetable</button>
    ${preview ? `<button class="button button-outline" id="publish-timetable" type="button" ${preview.ok ? "" : "disabled"}>Publish preview</button>` : ""}
    ${preview?.conflict ? `<div class="notice notice-error">${escapeHtml(preview.conflict)}</div>` : ""}
    ${preview?.ok ? `<div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>DAY</th><th>SLOT</th><th>SUBJECT</th><th>TEACHER</th><th>ROOM</th></tr></thead>
      <tbody>${days.map((day) => gridRows.filter((slot) => slot.dayOfWeek === day).sort((a,b) => a.slotIndex-b.slotIndex).map((slot) =>
        `<tr><td>${day}</td><td>${slot.slotIndex + 1}<br/><small>${escapeHtml(slot.startTime)}-${escapeHtml(slot.endTime)}</small></td><td>${escapeHtml(slot.subjectCode)} · ${escapeHtml(slot.subjectName)}</td><td>${escapeHtml(slot.teacherId)}</td><td>${escapeHtml(slot.roomName)}</td></tr>`).join("")).join("")}</tbody></table></div>` : ""}
  </div></section>`;
}

function renderCalendar() {
  return `<div class="admin-grid"><section class="admin-card"><div class="admin-card-head"><h2>Add holiday or exam dates</h2></div><div class="admin-card-body">
    <form class="admin-form" id="holiday-form">
      <label class="field"><span>Name</span><input name="name" required maxlength="100" placeholder="Winter break / Exam week" /></label>
      <div class="form-row"><label class="field"><span>Start date</span><input name="startDate" type="date" required /></label><label class="field"><span>End date</span><input name="endDate" type="date" required /></label></div>
      <label class="field"><span>Type</span><select name="type"><option value="HOLIDAY">Holiday / break</option><option value="EXAM">Exam week</option></select></label>
      <button class="button button-primary" type="submit">Save calendar exception</button>
    </form></div></section><section class="admin-card"><div class="admin-card-head"><h2>Calendar exceptions</h2></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>NAME</th><th>TYPE</th><th>FROM</th><th>TO</th><th>ACTION</th></tr></thead>
    <tbody>${state.holidays.length ? state.holidays.map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.start_date)}</td><td>${escapeHtml(item.end_date)}</td><td><button class="button button-outline" data-delete-holiday="${escapeHtml(item.id)}">Remove</button></td></tr>`).join("") : `<tr><td colspan="5">No holidays or exam weeks configured.</td></tr>`}</tbody></table></div></section></div>`;
}

function renderFacultyLeaves() {
  return `<section class="admin-card"><div class="admin-card-head"><h2>Faculty leave & substitute suggestions</h2><span class="count-badge">${state.facultyLeaves.length}</span></div>
    <div class="admin-card-body">${state.facultyLeaves.length ? state.facultyLeaves.map((leave) => `
      <article class="teacher-history-item"><span><strong>${escapeHtml(leave.teacher_name)}</strong> · ${escapeHtml(leave.leave_date)} · ${escapeHtml(leave.reason || "No reason")}</span></article>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CLASS</th><th>SUBJECT</th><th>TIME</th><th>ELIGIBLE FREE TEACHER</th><th>ACTION</th></tr></thead><tbody>
      ${leave.suggestions.map((slot) => `<tr><td>${escapeHtml(slot.batchName)}</td><td>${escapeHtml(slot.subjectCode)} · ${escapeHtml(slot.subjectName)}</td><td>${escapeHtml(slot.startTime)}-${escapeHtml(slot.endTime)}</td>
        <td>${slot.candidates.length ? `<select data-substitute="${escapeHtml(slot.slotId)}">${slot.candidates.map((candidate) => `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.name)}</option>`).join("")}</select>` : "No eligible free teacher found"}</td>
        <td>${slot.candidates.length ? `<button class="button button-primary button-small" data-reassign-leave="${escapeHtml(leave.id)}" data-slot-id="${escapeHtml(slot.slotId)}">Reassign</button>` : "—"}</td></tr>`).join("")}</tbody></table></div>
      `).join("") : `<div class="teacher-empty">No open faculty leave requests.</div>`}</div></section>`;
}

function renderTimetableHistory() {
  return `<section class="admin-card"><div class="admin-card-head"><h2>Published timetable versions</h2><span class="count-badge">${state.timetableSnapshots.length}</span></div>
    <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>CREATED</th><th>COURSES</th><th>SLOTS IN PREVIOUS VERSION</th><th>ACTION</th></tr></thead>
    <tbody>${state.timetableSnapshots.length ? state.timetableSnapshots.map((snapshot) => `<tr><td>${escapeHtml(new Date(snapshot.createdAt).toLocaleString())}</td><td>${escapeHtml(snapshot.courseIds.join(", "))}</td><td>${snapshot.slotCount}</td>
      <td><button class="button button-outline" data-rollback-snapshot="${escapeHtml(snapshot.id)}">Restore this version</button></td></tr>`).join("") :
      `<tr><td colspan="4">No timetable publish snapshots yet.</td></tr>`}</tbody></table></div></section>`;
}

function renderAudit() {
  return `
    <section class="admin-card">
      <div class="admin-card-head"><h2>Audit log <span class="count-badge">${state.audit.length}</span></h2></div>
      <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>TIME</th><th>ACTION</th><th>TYPE</th><th>TARGET</th><th>REASON</th></tr></thead>
      <tbody>${state.audit.length ? state.audit.map((log) => `
        <tr><td>${escapeHtml(log.created_at)}</td><td>${escapeHtml(log.action)}</td><td>${escapeHtml(log.target_type || "—")}</td><td>${escapeHtml(log.target_id || "—")}</td><td>${escapeHtml(log.reason || "—")}</td></tr>`).join("") :
        `<tr><td colspan="5">No audit events.</td></tr>`}</tbody></table></div>
    </section>`;
}

function renderQrModal() {
  const payload = JSON.stringify(state.qr.payload);
  return `
    <div class="qr-modal" role="dialog" aria-modal="true" aria-label="Student enrollment QR">
      <div class="qr-modal-card">
        <p class="eyebrow">ONE-TIME ENROLLMENT QR</p>
        <h2>${escapeHtml(state.qr.name)} · ${escapeHtml(state.qr.rollNo)}</h2>
        <img alt="Student enrollment QR code" src="/api/qr?data=${encodeURIComponent(payload)}" />
        <div class="qr-payload">${escapeHtml(payload)}</div>
        <p>Expires ${escapeHtml(new Date(state.qr.expiresAt).toLocaleString())}</p>
        <button class="button button-primary" id="close-qr" type="button">Close</button>
      </div>
    </div>`;
}

if (state.token) {
  verifyAndLoad();
} else {
  renderLogin();
}
