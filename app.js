const STORAGE_KEY = "arab-pure-weekly-audits";
const SUPABASE_URL = "https://wxrinnmqxfxysrxbqybg.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_FJeJKE2LKxFdgVzq6m6kEQ_JR4xdr3P";
const supabaseClient = globalThis.supabase?.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const roles = {
  support: {
    label: "Support Manager",
    primary: [
      { key: "monitoring", label: "مراقبات" },
      { key: "verbalWarning", label: "تنبيه شفهي" },
      { key: "supportAccountability", label: "طلب محاسبة السبورت" },
      { key: "summons", label: "الاستدعاءات" }
    ],
    control: [{ key: "waiting", label: "توثيق الانتظار" }]
  },
  admin: {
    label: "Admin Manager",
    primary: [
      { key: "monitoring", label: "مراقبات" },
      { key: "warningReasons", label: "سبب تحذيرات" },
      { key: "summons", label: "الاستدعاءات" }
    ],
    control: [
      { key: "waiting", label: "توثيق الانتظار" },
      { key: "supportAcceptance", label: "قبول طلبات السبورت" },
      { key: "tickets", label: "التكتات" }
    ]
  },
  supervisor: {
    label: "المشرفين",
    primary: [
      { key: "monitoring", label: "مراقبات" },
      { key: "warningReasons", label: "سبب تحذيرات" },
      { key: "summons", label: "الاستدعاءات" }
    ],
    control: [
      { key: "waiting", label: "توثيق الانتظار" },
      { key: "supportAcceptance", label: "قبول طلبات السبورت" },
      { key: "tickets", label: "التكتات" }
    ]
  }
};

const weeklyCriteria = [
  { min: 80, max: 100, grade: "ممتاز جدًا", messages: 7, hours: 20 },
  { min: 60, max: 79.999, grade: "ممتاز", messages: 5, hours: 15 },
  { min: 40, max: 59.999, grade: "جيد جدًا", messages: 4, hours: 10 },
  { min: 30, max: 39.999, grade: "جيد", messages: 3, hours: 5 },
  { min: 0, max: 29.999, grade: "سيء", messages: 2, hours: 0 }
];

const supervisorPrimaryMinimums = [50, 40, 30, 20, 0];

const gradePoints = {
  "سيء": 15,
  "جيد": 35,
  "جيد جدًا": 50,
  "ممتاز": 70,
  "ممتاز جدًا": 90
};

const supervisorGradePoints = {
  "سيء": 10,
  "جيد": 25,
  "جيد جدًا": 35,
  "ممتاز": 45,
  "ممتاز جدًا": 50
};

const form = document.getElementById("audit-form");
const roleSelect = document.getElementById("role-select");
const formMessage = document.getElementById("form-message");
const fieldIds = {
  name: document.getElementById("manager-name"),
  id: document.getElementById("manager-id"),
  messages: document.getElementById("daily-messages"),
  hours: document.getElementById("prep-hours"),
  vacationCount: document.getElementById("vacation-count"),
  notes: document.getElementById("manager-notes"),
  messageRating: document.getElementById("message-rating")
};
let editingId = null;

function readAudits() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.error("Could not read saved audits.", error);
    return [];
  }
}

function writeAudits(audits) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(audits));
    syncAuditsToCloud(audits);
    return true;
  } catch (error) {
    console.error("Could not save audits.", error);
    formMessage.textContent = "تعذر الحفظ في هذا المتصفح.";
    formMessage.classList.add("error");
    return false;
  }
}

async function syncAuditsToCloud(audits) {
  if (!supabaseClient) return;
  const rows = audits.map((audit) => ({
    id: audit.id,
    payload: audit,
    updated_at: audit.updatedAt || new Date().toISOString()
  }));

  const { error: upsertError } = await supabaseClient.from("audits").upsert(rows, { onConflict: "id" });
  if (upsertError) {
    console.error("Could not sync audits.", upsertError);
    formMessage.textContent = "تم الحفظ على هذا الجهاز، وتعذر مزامنته للسحابة.";
    formMessage.classList.add("error");
    return;
  }

  const { data: existingRows } = await supabaseClient.from("audits").select("id");
  if (Array.isArray(existingRows)) {
    const keepIds = new Set(audits.map((audit) => audit.id));
    const removeIds = existingRows.map((row) => row.id).filter((id) => !keepIds.has(id));
    if (removeIds.length) await supabaseClient.from("audits").delete().in("id", removeIds);
  }
}

async function loadCloudAudits() {
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.from("audits").select("payload").order("updated_at", { ascending: false });
  if (error) {
    console.error("Could not load cloud audits.", error);
    return;
  }
  if (Array.isArray(data)) {
    const audits = data.map((row) => row.payload).filter(Boolean);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(audits));
    renderAudits();
  }
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function ratingFor(score, roleKey) {
  if (roleKey === "supervisor") {
    if (score > 48) return "ممتاز جدًا";
    return criteriaFor(score, roleKey).grade;
  }
  return weeklyCriteria.find((item) => score >= item.min && score <= item.max)?.grade || "سيء";
}

function criteriaFor(score, roleKey) {
  let criteria;
  if (roleKey === "supervisor") {
    const index = supervisorPrimaryMinimums.findIndex((minimum, position) =>
      score >= minimum && (position === 0 || score < supervisorPrimaryMinimums[position - 1])
    );
    criteria = weeklyCriteria[index >= 0 ? index : weeklyCriteria.length - 1];
  } else {
    criteria = weeklyCriteria.find((item) => score >= item.min && score <= item.max)
      || weeklyCriteria[weeklyCriteria.length - 1];
  }
  return criteria;
}

function primaryRatingFor(score, roleKey) {
  return criteriaFor(score, roleKey).grade;
}

function gradeForAudit(audit) {
  if (audit.messageRating && audit.messageRating !== "automatic") return audit.messageRating;
  if (Number.isFinite(audit.average)) return ratingFor(audit.average, audit.role);
  return audit.grade || "بانتظار التقييم";
}

function pointsForGrade(grade, roleKey) {
  return roleKey === "supervisor" ? supervisorGradePoints[grade] : gradePoints[grade];
}

function metricRating(type, value, roleKey) {
  if (!Number.isFinite(value) || value < 0) return "";
  if (type === "hours") {
    if (roleKey === "supervisor") {
      if (value > 15) return "ممتاز جدًا";
      if (value > 10) return "ممتاز";
      if (value > 7) return "جيد جدًا";
      if (value > 4) return "جيد";
      if (value > 0) return "سيء";
      return "سيء";
    }
    if (value < 5) return "سيء";
    if (value < 10) return "جيد";
    if (value < 15) return "جيد جدًا";
    if (value < 20) return "ممتاز";
    return "ممتاز جدًا";
  }
  if (value <= 2) return "سيء";
  if (value === 3) return "جيد";
  if (value === 4) return "جيد جدًا";
  if (value <= 6) return "ممتاز";
  return "ممتاز جدًا";
}

function scoreInput(field, primary, scoreLimit = 100) {
  const attributes = `data-score="${escapeHtml(field.key)}" data-primary="${primary}" data-control="${!primary}"`;
  if (!primary) {
    const options = Object.entries(gradePoints).map(([grade, points]) =>
      `<option value="${points}">${escapeHtml(grade)}</option>`
    ).join("");
    return `<label class="field score-field control-score-field">
      <span>${escapeHtml(field.label)} · التقييم</span>
      <span class="control-score-row">
        <select ${attributes}>
          <option value="">اختر التقييم</option>
          ${options}
        </select>
        <input type="number" min="0" max="150" step="1" inputmode="numeric" data-control-count="${escapeHtml(field.key)}" aria-label="العدد الدقيق لـ${escapeHtml(field.label)}">
      </span>
    </label>`;
  }
  return `<label class="field score-field">
    <span>${escapeHtml(field.label)}</span>
    <input type="number" min="0" max="${scoreLimit}" step="1" inputmode="decimal" ${attributes} placeholder="0 - ${scoreLimit}">
    <span class="score-suffix">/ ${scoreLimit}</span>
  </label>`;
}

function renderRoleFields() {
  const roleKey = roleSelect.value;
  const role = roles[roleKey];
  const primaryMinimums = roleKey === "supervisor"
    ? supervisorPrimaryMinimums
    : weeklyCriteria.map((criterion) => criterion.min);
  const scoreLimit = roleKey === "supervisor" ? 50 : 100;
  document.querySelectorAll(".rubric-list div span:nth-child(2)").forEach((range, index) => {
    const minimum = primaryMinimums[index];
    const maximum = index === 0 ? scoreLimit : primaryMinimums[index - 1] - 1;
    range.textContent = roleKey === "supervisor" && index === 0 ? String(minimum) : `${minimum} – ${maximum}`;
  });
  document.getElementById("result-score-limit").textContent = `/ ${scoreLimit}`;
  document.getElementById("result-role").textContent = role.label;
  document.getElementById("primary-fields").innerHTML = role.primary.map((field) => scoreInput(field, true, scoreLimit)).join("");
  document.getElementById("control-fields").innerHTML = role.control.map((field) => scoreInput(field, false)).join("");
  document.getElementById("weekly-fields").innerHTML = `
    <label class="field metric-field">
      <span>توثيق الرسائل اليومية <small>(عدد الرسائل)</small></span>
      <span class="metric-input-row">
        <input id="daily-messages" type="number" min="0" step="1" inputmode="numeric" placeholder="أدخل العدد">
        <b class="metric-grade" data-metric-grade="messages" aria-live="polite">—</b>
      </span>
    </label>
    <label class="field metric-field">
      <span>آلية التحضير <small>(ساعات)</small></span>
      <span class="metric-input-row">
        <input id="prep-hours" type="number" min="0" step="0.5" inputmode="decimal" placeholder="أدخل عدد الساعات">
        <b class="metric-grade" data-metric-grade="hours" aria-live="polite">—</b>
      </span>
    </label>
  `;
  fieldIds.messages = document.getElementById("daily-messages");
  fieldIds.hours = document.getElementById("prep-hours");
  fieldIds.vacationCount = document.getElementById("vacation-count");
  const isAdmin = roleSelect.value === "admin";
  document.getElementById("vacation-section").classList.toggle("hidden", !isAdmin);
  fieldIds.vacationCount.required = isAdmin;
  syncScoreRequirements();
  form.querySelectorAll("[data-score], [data-control-count], #daily-messages, #prep-hours").forEach((input) => {
    input.addEventListener("input", updateResult);
    input.addEventListener("change", updateResult);
  });
  updateResult();
}

function syncScoreRequirements() {
  const requireScores = fieldIds.messageRating.value === "automatic";
  form.querySelectorAll("[data-score]").forEach((input) => {
    input.required = requireScores;
  });
  fieldIds.messages.required = requireScores;
  fieldIds.hours.required = requireScores;
}

function readScores(selector) {
  const inputs = [...form.querySelectorAll(selector)];
  const scores = inputs.map((input) => input.value === "" ? null : Number(input.value));
  const limits = inputs.map((input) => Number(input.max) || 100);
  const invalid = scores.some((score, index) => score !== null
    && (!Number.isFinite(score) || score < 0 || score > limits[index]));
  return {
    inputs,
    scores,
    invalid,
    complete: scores.length > 0 && scores.every((score, index) => score !== null && score >= 0 && score <= limits[index])
  };
}

function updateResult() {
  const roleKey = roleSelect.value;
  const primary = readScores('[data-primary="true"]');
  const control = readScores('[data-control="true"]');
  const averageEl = document.getElementById("result-score");
  const gradeEl = document.getElementById("result-grade");
  const guidance = document.getElementById("weekly-guidance");
  const breakdown = document.getElementById("average-breakdown");
  const autoNote = document.getElementById("auto-note");
  const messages = fieldIds.messages.value === "" ? null : Number(fieldIds.messages.value);
  const hours = fieldIds.hours.value === "" ? null : Number(fieldIds.hours.value);
  const messageGrade = metricRating("messages", messages);
  const hoursGrade = metricRating("hours", hours, roleKey);
  document.querySelector('[data-metric-grade="messages"]').textContent = messageGrade || "—";
  document.querySelector('[data-metric-grade="hours"]').textContent = hoursGrade || "—";
  const secondaryValid = messages !== null && Number.isInteger(messages) && messages >= 0
    && hours !== null && Number.isFinite(hours) && hours >= 0;
  const scoresReady = primary.complete && !primary.invalid && control.complete && !control.invalid && secondaryValid;

  if (!scoresReady) {
    averageEl.textContent = "—";
    gradeEl.textContent = "بانتظار اكتمال التقييم";
    gradeEl.className = "grade-badge grade-empty";
    breakdown.innerHTML = '<p class="empty-breakdown">أدخل درجات كل الرومات الأساسية ورومات الكنترول، ثم أعداد الرسائل والساعات لعرض النتيجة.</p>';
    const primaryAverage = primary.complete && !primary.invalid
      ? primary.scores.reduce((sum, score) => sum + score, 0) / primary.scores.length
      : null;
    guidance.textContent = primaryAverage === null
      ? "أدخل درجات الرومات الأساسية لعرض متطلبات الأسبوع."
      : weeklyGuidance(criteriaFor(primaryAverage, roleKey), messages, hours);
    autoNote.textContent = "ستظهر نقاط التحسين بعد إدخال الدرجات المطلوبة.";
    return;
  }

  const components = [
    ...primary.scores.map((score) => score),
    ...control.scores.map((score) => pointsForGrade(ratingFor(score), roleKey)),
    pointsForGrade(messageGrade, roleKey),
    pointsForGrade(hoursGrade, roleKey)
  ];
  const average = components.reduce((sum, score) => sum + score, 0) / components.length;
  const rounded = Math.round(average * 10) / 10;
  const grade = ratingFor(average, roleKey);
  const role = roles[roleKey];
  averageEl.textContent = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  gradeEl.textContent = grade;
  gradeEl.className = "grade-badge";
  const scoreLimit = roleKey === "supervisor" ? 50 : 100;
  breakdown.innerHTML = [
    ...role.primary.map((item, index) => breakdownItem(`${item.label} · ${primaryRatingFor(primary.scores[index], roleKey)}`, primary.scores[index], scoreLimit)),
    ...role.control.map((item, index) => {
      const score = pointsForGrade(ratingFor(control.scores[index]), roleKey);
      const countInput = form.querySelector(`[data-control-count="${item.key}"]`);
      const exactCount = countInput?.value !== "" ? countInput?.value : null;
      const label = exactCount === null
        ? `${item.label} · الكنترول · ${ratingFor(control.scores[index])}`
        : `${item.label} · ${exactCount} · الكنترول · ${ratingFor(control.scores[index])}`;
      return breakdownItem(label, score, scoreLimit);
    }),
    breakdownItem(`توثيق الرسائل اليومية · ${messages} رسالة · ${messageGrade}`, pointsForGrade(messageGrade, roleKey), scoreLimit),
    breakdownItem(`آلية التحضير · ${hours} ساعة · ${hoursGrade}`, pointsForGrade(hoursGrade, roleKey), scoreLimit)
  ].join("");

  const primaryAverage = primary.scores.reduce((sum, score) => sum + score, 0) / primary.scores.length;
  const criteria = criteriaFor(primaryAverage, roleKey);
  guidance.textContent = weeklyGuidance(criteria, messages, hours);
  autoNote.textContent = buildAutoNote(role, primary.scores, criteria, roleKey);
}

function breakdownItem(label, score, scoreLimit = 100) {
  return `<div class="breakdown-item"><span>${escapeHtml(label)}</span><strong>${score} / ${scoreLimit}</strong></div>`;
}

function weeklyGuidance(criteria, messages, hours) {
  const messageStatus = messages === null ? "لم يُدخل العدد" : Number(messages) >= criteria.messages ? "تم تحقيق المطلوب" : "لم يتحقق المطلوب";
  const hoursStatus = hours === null ? "لم يُدخل العدد" : Number(hours) >= criteria.hours ? "تم تحقيق المطلوب" : "لم يتحقق المطلوب";
  return `وفق تقييم الرومات الأساسية (${criteria.grade}) المطلوب ${criteria.messages} رسائل و${criteria.hours} ساعة. الرسائل: ${messageStatus}؛ الساعات: ${hoursStatus}.`;
}

function buildAutoNote(role, primaryScores, criteria, roleKey) {
  if (!primaryScores.length) return "";
  const lowest = Math.min(...primaryScores);
  const weakest = role.primary.filter((field, index) => primaryScores[index] === lowest).map((field) => field.label);
  const scoreLimit = roleKey === "supervisor" ? 50 : 100;
  const notes = [`شدّ على ${weakest.join(" و")}؛ فهي الأقل في التقييم (${lowest}/${scoreLimit}).`];
  const messages = fieldIds.messages?.value;
  const hours = fieldIds.hours?.value;
  if (criteria && messages !== undefined && messages !== "" && Number(messages) < criteria.messages) {
    notes.push(`ارفع توثيق الرسائل اليومية إلى ${criteria.messages} (الحالي ${messages}).`);
  }
  if (criteria && hours !== undefined && hours !== "" && Number(hours) < criteria.hours) {
    notes.push(`استكمل آلية التحضير إلى ${criteria.hours} ساعة (الحالي ${hours}).`);
  }
  const control = readScores('[data-control="true"]');
  control.inputs.forEach((input) => {
    const followUpThreshold = roleKey === "supervisor" ? 30 : 60;
    if (input.value !== "" && Number(input.value) < followUpThreshold) {
      const label = input.closest(".field")?.querySelector("span")?.textContent.replace(" · التقييم", "").trim();
      if (label) notes.push(`تابع ${label} (${ratingFor(Number(input.value))}) مع الكنترول.`);
    }
  });
  return notes.join(" ");
}

function collectAudit() {
  const roleKey = roleSelect.value;
  const role = roles[roleKey];
  const scoreObject = {};
  const primary = {};
  const control = {};
  const controlCounts = {};
  form.querySelectorAll("[data-score]").forEach((input) => {
    if (input.value === "") return;
    scoreObject[input.dataset.score] = Number(input.value);
  });
  role.primary.forEach((field) => {
    primary[field.key] = scoreObject[field.key];
  });
  role.control.forEach((field) => {
    control[field.key] = scoreObject[field.key] ?? null;
    const countInput = form.querySelector(`[data-control-count="${field.key}"]`);
    controlCounts[field.key] = countInput?.value === "" || countInput?.value === undefined
      ? null
      : Number(countInput.value);
  });
  const values = Object.values(primary).filter(Number.isFinite);
  const controlValues = Object.values(control).filter(Number.isFinite);
  const messages = fieldIds.messages.value === "" ? null : Number(fieldIds.messages.value);
  const hours = fieldIds.hours.value === "" ? null : Number(fieldIds.hours.value);
  const evaluationComplete = values.length === role.primary.length
    && controlValues.length === role.control.length
    && Number.isInteger(messages) && messages >= 0
    && Number.isFinite(hours) && hours >= 0;
  const messageGrade = metricRating("messages", messages);
  const hoursGrade = metricRating("hours", hours, roleKey);
  const components = evaluationComplete
    ? [
      ...values,
      ...controlValues.map((value) => pointsForGrade(ratingFor(value), roleKey)),
      pointsForGrade(messageGrade, roleKey),
      pointsForGrade(hoursGrade, roleKey)
    ]
    : [];
  const average = components.length ? components.reduce((sum, value) => sum + value, 0) / components.length : null;
  const primaryAverage = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  return {
    id: editingId || (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`),
    role: roleKey,
    name: fieldIds.name.value.trim(),
    managerId: fieldIds.id.value.trim(),
    dailyMessages: fieldIds.messages.value === "" ? null : Number(fieldIds.messages.value),
    prepHours: fieldIds.hours.value === "" ? null : Number(fieldIds.hours.value),
    vacationCount: roleKey === "admin" && fieldIds.vacationCount.value !== "" ? Number(fieldIds.vacationCount.value) : null,
    messageRating: fieldIds.messageRating.value,
    primary,
    control,
    controlCounts,
    average: average === null ? null : Math.round(average * 10) / 10,
    primaryAverage: primaryAverage === null ? null : Math.round(primaryAverage * 10) / 10,
    grade: average === null ? "بانتظار التقييم" : ratingFor(average, roleKey),
    notes: fieldIds.notes.value.trim(),
    autoNote: primaryAverage === null ? "" : buildAutoNote(role, values, criteriaFor(primaryAverage, roleKey), roleKey),
    updatedAt: new Date().toISOString()
  };
}

function dateLabel(dateString) {
  return new Intl.DateTimeFormat("ar-SA", { day: "numeric", month: "short", year: "numeric" }).format(new Date(dateString));
}

function dateKey(dateValue) {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function renderAudits() {
  const audits = readAudits().sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const search = document.getElementById("search-audits").value.trim().toLocaleLowerCase();
  const filtered = audits.filter((audit) => `${audit.name} ${audit.managerId}`.toLocaleLowerCase().includes(search));
  const list = document.getElementById("saved-audits");
  const recent = document.getElementById("home-recent");
  const row = (audit, compact = false) => {
    const displayedGrade = gradeForAudit(audit);
    const displayedScore = Number.isFinite(audit.average)
      ? `${audit.average} / ${audit.role === "supervisor" ? 50 : 100}`
      : "—";
    const controlCounts = roles[audit.role]?.control
      ?.map((field) => {
        const count = audit.controlCounts?.[field.key];
        return count !== null && count !== undefined ? `${field.label}: ${count}` : null;
      })
      .filter(Boolean)
      .join(" · ");
    const vacationCount = audit.role === "admin" && Number.isFinite(audit.vacationCount)
      ? `<span>عدد الإجازات المقبولة للإدارة الصغرى: ${audit.vacationCount}</span>`
      : "";
    const exactCounts = controlCounts ? `<span>${escapeHtml(controlCounts)}</span>` : "";
    return `
    <article class="audit-row">
      <div class="audit-main">
        <span class="audit-avatar">${audit.role === "support" ? "S" : audit.role === "supervisor" ? "م" : "A"}</span>
        <div class="audit-title">
          <strong>${escapeHtml(audit.name || audit.managerId)}</strong>
          <span>${escapeHtml(audit.managerId)} · ${roles[audit.role]?.label || "مسؤول"} · ${dateLabel(audit.updatedAt)}</span>
          ${exactCounts}
          ${vacationCount}
        </div>
      </div>
      <div class="audit-trailing">
        <span class="audit-grade"><b>${escapeHtml(displayedScore)}</b> · ${escapeHtml(displayedGrade)}</span>
        ${compact ? "" : `<div class="audit-actions">
          <button class="small-action" type="button" data-edit="${escapeHtml(audit.id)}">تعديل</button>
          <button class="small-action delete" type="button" data-delete="${escapeHtml(audit.id)}">حذف</button>
        </div>`}
      </div>
    </article>`;
  };
  list.innerHTML = filtered.length ? filtered.map((audit) => row(audit)).join("") : '<div class="empty-list">لا توجد جرود محفوظة تطابق البحث.</div>';
  recent.innerHTML = audits.length ? audits.slice(0, 3).map((audit) => row(audit, true)).join("") : '<div class="empty-list">لا توجد جرود محفوظة حتى الآن. ابدأ بإضافة أول جرد.</div>';
  document.getElementById("stat-total").textContent = audits.length;
  document.getElementById("stat-excellent").textContent = audits
    .filter((audit) => Number.isFinite(audit.average) && ratingFor(audit.average, audit.role) === "ممتاز جدًا").length;
  document.getElementById("stat-recent").textContent = audits.length ? dateLabel(audits[0].updatedAt) : "—";
}

function clearForm() {
  const selectedRole = roleSelect.value;
  form.reset();
  roleSelect.value = selectedRole;
  syncScoreRequirements();
  editingId = null;
  document.getElementById("new-audit-button").textContent = "＋ جرد جديد";
  formMessage.textContent = "";
  formMessage.classList.remove("error");
  updateResult();
}

function loadAudit(id) {
  const audit = readAudits().find((item) => item.id === id);
  if (!audit) return;
  roleSelect.value = audit.role;
  renderRoleFields();
  editingId = audit.id;
  fieldIds.name.value = audit.name || "";
  fieldIds.id.value = audit.managerId || "";
  fieldIds.messages.value = audit.dailyMessages ?? "";
  fieldIds.hours.value = audit.prepHours ?? "";
  fieldIds.vacationCount.value = audit.vacationCount ?? "";
  fieldIds.notes.value = audit.notes || "";
  fieldIds.messageRating.value = audit.messageRating || "automatic";
  syncScoreRequirements();
  Object.entries({ ...audit.primary, ...audit.control }).forEach(([key, value]) => {
    const input = form.querySelector(`[data-score="${key}"]`);
    if (!input || value === null || value === undefined) return;
    input.value = input.dataset.control === "true" && input.tagName === "SELECT"
      ? String(gradePoints[ratingFor(Number(value))])
      : value;
  });
  Object.entries(audit.controlCounts || {}).forEach(([key, value]) => {
    const input = form.querySelector(`[data-control-count="${key}"]`);
    if (input && value !== null && value !== undefined) input.value = value;
  });
  document.getElementById("new-audit-button").textContent = "جرد جديد";
  formMessage.textContent = "تم تحميل الجرد للتعديل.";
  formMessage.classList.remove("error");
  updateResult();
  document.querySelector(".form-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function openPage(page) {
  const inventory = page === "inventory";
  document.getElementById("home-page").classList.toggle("hidden", inventory);
  document.getElementById("inventory-page").classList.toggle("hidden", !inventory);
  document.getElementById("page-title").textContent = inventory ? "جرود المسؤولين" : "الرئيسية";
  document.querySelectorAll(".nav-link").forEach((button) => {
    button.classList.toggle("active", button.dataset.page === page);
  });
}

roleSelect.addEventListener("change", () => {
  clearForm();
  renderRoleFields();
});
form.addEventListener("submit", (event) => {
  event.preventDefault();
  formMessage.classList.remove("error");
  formMessage.textContent = "";
  if (!form.reportValidity()) return;
  const primary = readScores('[data-primary="true"]');
  const control = readScores('[data-control="true"]');
  const statusOnly = fieldIds.messageRating.value !== "automatic";
  const hasAnyAssessment = [...form.querySelectorAll("[data-score]")].some((input) => input.value !== "")
    || fieldIds.messages.value !== "" || fieldIds.hours.value !== "";
  const messages = fieldIds.messages.value === "" ? null : Number(fieldIds.messages.value);
  const hours = fieldIds.hours.value === "" ? null : Number(fieldIds.hours.value);
  if ((!statusOnly || hasAnyAssessment) && (
    !primary.complete || primary.invalid || !control.complete || control.invalid
    || !Number.isInteger(messages) || messages < 0
    || !Number.isFinite(hours) || hours < 0
  )) {
    formMessage.textContent = "أكمل درجات الرومات الأساسية والكنترول، وأدخل عدد الرسائل والساعات.";
    formMessage.classList.add("error");
    return;
  }
  if ([...form.querySelectorAll("[data-score]")].some((input) => {
    const maximum = Number(input.max) || 100;
    return input.value !== "" && (Number(input.value) < 0 || Number(input.value) > maximum);
  })) {
    formMessage.textContent = roleSelect.value === "supervisor"
      ? "يجب ألا تتجاوز درجات الرومات الأساسية 50."
      : "يجب أن تكون جميع الدرجات بين 0 و100.";
    formMessage.classList.add("error");
    return;
  }
  if ([...form.querySelectorAll("[data-control-count]")].some((input) => {
    return input.value !== "" && (
      !Number.isInteger(Number(input.value))
      || Number(input.value) < 0
      || Number(input.value) > 150
    );
  })) {
    formMessage.textContent = "يجب أن تكون الأعداد الدقيقة أعدادًا صحيحة من 0 إلى 150.";
    formMessage.classList.add("error");
    return;
  }
  const audit = collectAudit();
  const audits = readAudits();
  const index = audits.findIndex((item) => item.id === audit.id);
  if (index >= 0) audits[index] = audit;
  else audits.unshift(audit);
  if (!writeAudits(audits)) return;
  formMessage.textContent = "تم حفظ الجرد بنجاح.";
  renderAudits();
});
document.getElementById("reset-form-button").addEventListener("click", clearForm);
document.getElementById("new-audit-button").addEventListener("click", () => {
  clearForm();
  document.querySelector(".form-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.getElementById("search-audits").addEventListener("input", renderAudits);
document.getElementById("saved-audits").addEventListener("click", (event) => {
  const edit = event.target.closest("[data-edit]");
  const remove = event.target.closest("[data-delete]");
  if (edit) loadAudit(edit.dataset.edit);
  if (remove) {
    const audit = readAudits().find((item) => item.id === remove.dataset.delete);
    if (!audit || !confirm(`هل تريد حذف جرد ${audit.name || audit.managerId}؟`)) return;
    if (writeAudits(readAudits().filter((item) => item.id !== audit.id))) renderAudits();
  }
});
fieldIds.messageRating.addEventListener("change", () => {
  syncScoreRequirements();
  updateResult();
});
function messageDateRangeError() {
  const startDate = document.getElementById("message-audit-date-from").value;
  const endDate = document.getElementById("message-audit-date-to").value;
  if (!startDate || !endDate) return "حدد تاريخ البداية والنهاية.";
  if (startDate > endDate) return "تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مطابقًا لها.";
  return "";
}

function buildRoleMessage(roleKey) {
  if (messageDateRangeError()) return "";
  const startDate = document.getElementById("message-audit-date-from").value;
  const endDate = document.getElementById("message-audit-date-to").value;
  const audits = readAudits()
    .filter((audit) => {
      const auditDate = dateKey(audit.updatedAt);
      const matchesRole = audit.role === roleKey || (roleKey === "admin" && audit.role === "supervisor");
      return matchesRole && auditDate >= startDate && auditDate <= endDate;
    })
    .sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));
  if (!audits.length) return "";

  const title = roleKey === "support" ? "ملاحظات السبورت منيجر" : "ملاحظات الادمن منيجر";
  const divider = "`----------------------------------------`";
  const entries = audits.map((audit) => {
    const grade = gradeForAudit(audit);
    const notes = audit.notes || audit.autoNote || "---";
    const exactCounts = (roles[audit.role]?.control || [])
      .map((field) => {
        const count = audit.controlCounts?.[field.key];
        return count !== null && count !== undefined ? `${field.label}: ${count}` : null;
      })
      .filter(Boolean)
      .join(" | ");
    const countLine = exactCounts ? `العدد الدقيق : ${exactCounts}\n` : "";
    return `<@${audit.managerId}>\nالتقييم : ${grade}\n${countLine}\`الملاحظات : ${notes}\``;
  });
  return `\`${title}\`\n\n${divider}\n${entries.join(`\n${divider}\n`)}\n${divider}\n\n||@everyone @here||`;
}

async function copyGeneratedMessage(roleKey) {
  const textareaId = roleKey === "support" ? "support-message" : "admin-message";
  const statusId = roleKey === "support" ? "support-message-status" : "admin-message-status";
  const textarea = document.getElementById(textareaId);
  const status = document.getElementById(statusId);
  const rangeError = messageDateRangeError();
  if (rangeError) {
    textarea.value = "";
    status.textContent = rangeError;
    return;
  }
  const message = buildRoleMessage(roleKey);
  if (!message) {
    textarea.value = "";
    status.textContent = "لا توجد جرود محفوظة لهذه الفئة في الفترة المحددة.";
    return;
  }

  textarea.value = message;
  try {
    await navigator.clipboard.writeText(message);
    status.textContent = "تم تجهيز الرسالة ونسخها. الصقها في ديسكورد.";
  } catch (clipboardError) {
    console.warn("Clipboard API unavailable; trying the selection fallback.", clipboardError);
    textarea.focus();
    textarea.select();
    try {
      const copied = document.execCommand("copy");
      status.textContent = copied
        ? "تم تجهيز الرسالة ونسخها. الصقها في ديسكورد."
        : "الرسالة جاهزة؛ انسخ النص المحدد يدويًا.";
    } catch (copyError) {
      console.error("Could not copy the generated message.", copyError);
      status.textContent = "الرسالة جاهزة، لكن تعذر نسخها تلقائيًا. انسخها يدويًا.";
    }
  }
}

document.querySelectorAll("[data-generate]").forEach((button) => {
  button.addEventListener("click", () => copyGeneratedMessage(button.dataset.generate));
});
const messageAuditDateFrom = document.getElementById("message-audit-date-from");
const messageAuditDateTo = document.getElementById("message-audit-date-to");
messageAuditDateFrom.value = dateKey(new Date());
messageAuditDateTo.value = dateKey(new Date());
[messageAuditDateFrom, messageAuditDateTo].forEach((input) => input.addEventListener("change", () => {
  ["support-message", "admin-message"].forEach((id) => {
    document.getElementById(id).value = "";
  });
  ["support-message-status", "admin-message-status"].forEach((id) => {
    document.getElementById(id).textContent = "";
  });
}));
document.querySelectorAll("[data-open-inventory]").forEach((button) => {
  button.addEventListener("click", () => openPage("inventory"));
});
document.querySelectorAll(".nav-link").forEach((button) => {
  button.addEventListener("click", () => openPage(button.dataset.page));
});

document.getElementById("today-date").textContent = new Intl.DateTimeFormat("ar-SA", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
renderRoleFields();
renderAudits();
loadCloudAudits();

if (supabaseClient) {
  supabaseClient
    .channel("shared-audits")
    .on("postgres_changes", { event: "*", schema: "public", table: "audits" }, () => {
      loadCloudAudits();
    })
    .subscribe();
}
