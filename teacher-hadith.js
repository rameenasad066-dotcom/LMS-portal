/* Hadith of the Week (teacher.html) — set which Monday Hadith 1 opens for the
   active cohort, move the schedule a week back or forward, and see who has
   learned this week's hadith (and how many of the 20 each student has done).
   Students' side: student-hadith.js. Tables: supabase/migrations/
   hadith-of-the-week.sql. Only students taking Islamiyat are listed. Runs as
   a module, chained off window.dataReadyPromise like the other teacher pages. */

import { supabase } from "./supabase-config.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const view = document.querySelector('section.view[data-view="hadith"]');
const PKT_MS = 5 * 3600 * 1000;
const WEEK_MS = 7 * 86400 * 1000;

let hadiths = [];
let startDate = null;
let students = [];
let progress = [];
let loadError = "";
let seq = 0;
let loadedFor = null;

const viewVisible = () => !view.hidden;
const pkToday = () => new Date(Date.now() + PKT_MS).toISOString().slice(0, 10);
const fmt = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const shift = (iso, days) => new Date(Date.parse(iso + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);

function weekNow() {
  if (!startDate) return 0;
  const diff = Date.parse(pkToday() + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z");
  if (diff < 0) return 0;
  return Math.min(hadiths.length || 20, Math.floor(diff / WEEK_MS) + 1);
}

async function load() {
  const mine = ++seq;
  const cohort = activeCohort;
  $("hwtArea").innerHTML = '<p class="empty-note">Loading…</p>';
  try {
    const [h, sched, stu] = await Promise.all([
      hadiths.length ? Promise.resolve(hadiths) : fetch("data/hadiths.json").then((r) => { if (!r.ok) throw new Error("hadiths.json " + r.status); return r.json(); }),
      supabase.from("hadith_schedule").select("start_date").eq("cohort_id", cohort).maybeSingle(),
      supabase.from("students").select("id, name, initials, subjects").eq("cohort_id", cohort).order("name"),
    ]);
    if (sched.error) throw sched.error;
    if (stu.error) throw stu.error;
    const list = stu.data.filter((s) => (s.subjects || []).includes("islamiyat"));
    let prog = [];
    if (list.length) {
      const p = await supabase.from("hadith_progress").select("*").in("student_id", list.map((s) => s.id));
      if (p.error) throw p.error;
      prog = p.data;
    }
    if (mine !== seq) return;
    hadiths = h;
    startDate = sched.data ? sched.data.start_date : null;
    students = list;
    progress = prog;
    loadError = "";
    loadedFor = cohort;
  } catch (err) {
    if (mine !== seq) return;
    console.error("[teacher-hadith] load failed", err);
    loadError = "Couldn't load the Hadith of the Week. Has supabase/migrations/hadith-of-the-week.sql been run?";
  }
  render();
}

function render() {
  const area = $("hwtArea");
  const cohortName = COHORT_DATA[activeCohort] ? COHORT_DATA[activeCohort].name : "";
  $("hwtHint").textContent = cohortName ? `${cohortName} · Islamiyat students` : "";
  if (loadError) { area.innerHTML = `<p class="empty-note">${esc(loadError)}</p>`; return; }

  const week = weekNow();
  const cur = week ? hadiths.find((h) => h.num === week) : null;
  const status = !startDate
    ? "Not scheduled yet. Students see \"Hadith of the Week starts soon\" until you pick a start date."
    : week
      ? `This week is <strong>week ${week} of ${hadiths.length}</strong>: Hadith ${week} · ${esc(cur.title)}.`
      : `Starts on ${esc(fmt(startDate))}. Students see a "starts on" message until then.`;

  const learnedBy = new Map();
  progress.forEach((p) => {
    if (!learnedBy.has(p.student_id)) learnedBy.set(p.student_id, []);
    learnedBy.get(p.student_id).push(p);
  });
  const doneThisWeek = week ? students.filter((s) => (learnedBy.get(s.id) || []).some((p) => p.hadith_num === week)).length : 0;

  const rows = students.map((s) => {
    const mineP = learnedBy.get(s.id) || [];
    const thisWk = week ? mineP.find((p) => p.hadith_num === week) : null;
    const extra = mineP.reduce((n, p) => n + (p.extra_looks || 0), 0);
    const practised = mineP.reduce((n, p) => n + (p.practice_count || 0), 0);
    const last = mineP.map((p) => p.last_practised_at || p.learned_at).sort().pop();
    return `<tr>
      <td data-label="Student"><div class="student-cell"><span class="avatar-initials sm">${esc(s.initials || "")}</span><span>${esc(s.name)}</span></div></td>
      <td data-label="This week">${!week ? "—" : thisWk ? '<span class="status-pill ontime">Learned</span>' : '<span class="status-pill muted">Not yet</span>'}</td>
      <td data-label="Learned">${mineP.length} of ${hadiths.length}</td>
      <td data-label="Extra looks">${extra}</td>
      <td data-label="Practised again">${practised}</td>
      <td data-label="Last active">${last ? esc(shortDate(last)) : "—"}</td>
    </tr>`;
  }).join("");

  area.innerHTML = `
    <div class="hwt-schedule">
      <p class="hwt-status">${status}</p>
      <div class="hwt-controls">
        <label for="hwtStart">Hadith 1 opens on (a Monday)</label>
        <input type="date" id="hwtStart" value="${esc(startDate || "")}">
        <button type="button" class="btn btn-primary btn-sm" id="hwtSave">${startDate ? "Save date" : "Start Hadith of the Week"}</button>
        ${startDate ? `<button type="button" class="btn btn-outline btn-sm" data-hwt-shift="-7">Move a week earlier</button><button type="button" class="btn btn-outline btn-sm" data-hwt-shift="7">Move a week later</button>` : ""}
      </div>
      <p class="hint" id="hwtMsg" aria-live="polite">Moving it a week later pauses it for a week (for example during exams). Weeks are counted in Pakistan time.</p>
    </div>
    ${week ? `<p class="hwt-summary"><strong>${doneThisWeek} of ${students.length}</strong> students have learned this week's hadith.</p>` : ""}
    ${students.length
      ? `<div class="table-wrap"><table class="sub-table"><thead><tr><th>Student</th><th>This week</th><th>Learned</th><th>Extra looks</th><th>Practised again</th><th>Last active</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<p class="empty-note">No Islamiyat students in this cohort yet.</p>'}`;
}

async function saveStart(date) {
  const msg = $("hwtMsg");
  if (!date) { msg.textContent = "Pick a date first."; return; }
  if (new Date(date + "T00:00:00Z").getUTCDay() !== 1) { msg.textContent = "Hadith 1 has to open on a Monday. Pick a Monday."; return; }
  const { error } = await supabase.from("hadith_schedule").upsert({ cohort_id: activeCohort, start_date: date, updated_at: new Date().toISOString() }, { onConflict: "cohort_id" });
  if (error) { msg.textContent = `Couldn't save: ${error.message}`; return; }
  startDate = date;
  render();
  if (window.showToast) window.showToast("Saved", "Hadith of the Week schedule updated.");
}

view.addEventListener("click", (e) => {
  if (e.target.closest("#hwtSave")) return saveStart($("hwtStart").value);
  const sh = e.target.closest("[data-hwt-shift]");
  if (sh && startDate) saveStart(shift(startDate, +sh.dataset.hwtShift));
});

document.addEventListener("swr-view", (e) => {
  if (e.detail === "hadith") load();
});

document.querySelectorAll(".pill").forEach((pill) =>
  pill.addEventListener("click", () => { if (viewVisible()) load(); })
);

window.dataReadyPromise.then(() => {
  if (viewVisible() && loadedFor !== activeCohort) load();
});
