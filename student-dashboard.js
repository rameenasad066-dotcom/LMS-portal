/* Student dashboard (redesigned 2026-12-02, layout 4 of
   mockups/dashboard-layout-ideas.html): the stat cards (rank, predicted
   grade, attendance) and the Weekly Test card. The greeting, fact and
   lectures-watched card are drawn by student.js (renderDashboard), the
   Sunday Letter card by student-letter.js.

   Ranks, grades and attendance are per course. A student taking both
   courses sees both values side by side in each card.

   Weekly tests are always on Saturday (her rule). The card says
   "Upcoming · Saturday <date>" during the week and "Today" on Saturday,
   decided in Pakistan time from the server's clock, so a wrong phone clock
   can't show the wrong day. */

import { supabase, COURSES, coursesForSubjects } from "./supabase-config.js";
import { gradeSummaries } from "./student-grades.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SHORT = { pakstudies: "Pak Studies", islamiyat: "Islamiyat" };
const PKT_MS = 5 * 3600 * 1000;
const DAY_MS = 86400 * 1000;

let clockOffsetMs = 0;
let clockSynced = false;
let testSeq = 0;

function myCourses() {
  const mine = coursesForSubjects(STUDENT.subjects);
  return COURSES.filter((c) => mine.includes(c.id));
}

// One value per course; two side by side when the student takes both.
function statHTML(items) {
  if (!items.length) return "<b>—</b>";
  if (items.length === 1) return `<b>${esc(items[0].value)}</b>`;
  return items.map((it) => `<span class="db-pair"><b>${esc(it.value)}</b><small>${esc(SHORT[it.id] || it.id)}</small></span>`).join("");
}

async function renderRank() {
  const el = $("dbRank");
  if (!el || !STUDENT.cohortId) return;
  const courses = myCourses();
  const results = await Promise.all(courses.map((c) =>
    supabase.rpc("get_scoreboard", { target_cohort: STUDENT.cohortId, target_month: null, target_course: c.id })
      .then(({ data, error }) => {
        if (error || !data) return { id: c.id, value: "—" };
        const me = (data.fullList || []).find((r) => r.id === STUDENT.id);
        return { id: c.id, value: me ? `#${me.rank}` : "—" };
      })
      .catch(() => ({ id: c.id, value: "—" }))));
  el.innerHTML = statHTML(results);
}

function renderGradeStats() {
  const gradeEl = $("dbGrade");
  const attEl = $("dbAttendance");
  const sums = gradeSummaries();
  if (!sums) return;
  if (gradeEl) gradeEl.innerHTML = statHTML(sums.map((s) => ({ id: s.id, value: s.grade || "—" })));
  if (attEl) attEl.innerHTML = statHTML(sums.map((s) => ({ id: s.id, value: s.attendance === null ? "—" : `${s.attendance}%` })));
}

async function syncClock() {
  if (clockSynced) return;
  const { data, error } = await supabase.rpc("get_server_time");
  if (!error && data) clockOffsetMs = new Date(data).getTime() - Date.now();
  clockSynced = true;
}

// Pakistan-time calendar helpers (Pakistan has no daylight saving).
const pk = (ms) => new Date(ms + PKT_MS);
const pkDay = (ms) => pk(ms).toISOString().slice(0, 10);
const pkLabel = (ms, opts) => pk(ms).toLocaleDateString("en-GB", { ...opts, timeZone: "UTC" });
const pkTime = (iso) => pk(new Date(iso).getTime()).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" });

function testRowHTML(t, sub, now) {
  const closed = new Date(t.closes_at).getTime() <= now;
  const status = sub
    ? `<span class="db-pill green">✓ Uploaded ${esc(pkTime(sub.submitted_at))}</span>`
    : closed
      ? `<span class="db-pill neutral">Uploads closed</span>`
      : `<span class="db-pill amber">Uploads close ${esc(pkTime(t.closes_at))}</span>`;
  return `<li><strong>${esc(t.title)}</strong>${status}</li>`;
}

async function renderTestCard() {
  const el = $("dbTest");
  if (!el || !STUDENT.cohortId) return;
  const seq = ++testSeq;
  await syncClock();
  const now = Date.now() + clockOffsetMs;

  const { data, error } = await supabase
    .from("weekly_tests")
    .select("id, title, closes_at, created_at, subjects")
    .eq("cohort_id", STUDENT.cohortId)
    .gte("closes_at", new Date(now - 2 * DAY_MS).toISOString())
    .order("closes_at", { ascending: true });
  if (seq !== testSeq) return;

  // RLS already limits a student to their own courses; repeated for preview.
  const mine = STUDENT.subjects || [];
  const tests = error ? [] : (data || []).filter((t) => !t.subjects || t.subjects.some((s) => mine.includes(s)));

  const todayKey = pkDay(now);
  const isSaturday = pk(now).getUTCDay() === 6;
  const daysToSat = (6 - pk(now).getUTCDay() + 7) % 7;
  const satMs = now + daysToSat * DAY_MS;

  const shown = isSaturday
    ? tests.filter((t) => pkDay(new Date(t.closes_at).getTime()) === todayKey || pkDay(new Date(t.created_at).getTime()) === todayKey)
    : tests.filter((t) => new Date(t.closes_at).getTime() > now);

  let subBy = {};
  if (shown.length && STUDENT.id) {
    const { data: subs } = await supabase
      .from("weekly_test_submissions")
      .select("weekly_test_id, submitted_at")
      .in("weekly_test_id", shown.map((t) => t.id))
      .eq("student_id", STUDENT.id);
    if (seq !== testSeq) return;
    (subs || []).forEach((s) => { subBy[s.weekly_test_id] = s; });
  }
  const waiting = shown.filter((t) => !subBy[t.id] && new Date(t.closes_at).getTime() > now);
  const list = shown.length ? `<ul class="db-test-list">${shown.map((t) => testRowHTML(t, subBy[t.id], now)).join("")}</ul>` : "";
  const openBtn = `<a class="btn btn-download" href="#weekly">Open ${isSaturday ? "today's " : ""}test →</a>`;
  const goBtn = `<a class="btn btn-outline" href="#weekly">Go to Weekly Test</a>`;

  if (isSaturday) {
    const allDone = shown.length > 0 && shown.every((t) => subBy[t.id]);
    el.className = `db-tile${waiting.length ? " today" : ""}`;
    el.innerHTML = `
      <span class="db-kick red">Weekly Test</span>
      <span class="db-pill ${allDone ? "green" : "red"}">${allDone ? "✓ Done for today" : "● Today"}</span>
      <h3>Today's weekly test</h3>
      ${shown.length ? list : "<p>The paper will appear here as soon as Miss Rameen posts it.</p>"}
      ${waiting.length ? openBtn : goBtn}`;
    return;
  }

  const satLabel = pkLabel(satMs, { weekday: "long", day: "numeric", month: "short" });
  const countdown = daysToSat === 1 ? "It's tomorrow!" : `${daysToSat} days to go.`;
  el.className = "db-tile";
  el.innerHTML = `
    <span class="db-kick">Weekly Test</span>
    <span class="db-pill neutral">Upcoming · ${esc(satLabel)}</span>
    <h3>This week's test is on Saturday</h3>
    <p>${countdown} The paper will appear here on the day.</p>
    ${waiting.length ? `<p class="db-open-now">Open now:</p>${list}` : ""}
    ${waiting.length ? openBtn : goBtn}`;
}

export async function initDashboard() {
  document.addEventListener("swr:grades", renderGradeStats);
  renderGradeStats();
  await Promise.all([renderRank(), renderTestCard()]);
}

// Back on the dashboard (e.g. after uploading on the Weekly Test page) or
// back in the tab after a while: refresh the test card.
window.addEventListener("hashchange", () => {
  if ((location.hash || "#dashboard") === "#dashboard") renderTestCard();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") renderTestCard();
});
