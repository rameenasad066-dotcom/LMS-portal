/* Exam countdown on the student dashboard (#dbExams): one card per course the
   student takes, counting down to that course's next Cambridge paper. Dates
   live in data/exams.json, per cohort, written in Pakistan time.

   Shows the four largest units that still matter (months, weeks, days, hours;
   minutes join in once the months run out) with the rest ticking underneath.
   Paper 1 ends -> counts to Paper 2 -> "All papers done", which clears a week
   later. Runs on the server's clock, so a wrong phone clock can't skew it. */

import { supabase, COURSES, coursesForSubjects } from "./supabase-config.js";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const PKT = 5 * HOUR;
const KEEP_DONE_MS = 7 * DAY;

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let papers = [];
let clockOffsetMs = 0;
let lastHTML = null;
let timer = null;

const now = () => Date.now() + clockOffsetMs;
const label = (ms, opts) => new Date(ms).toLocaleString("en-GB", { ...opts, timeZone: "Asia/Karachi" });
const timeLabel = (ms) => label(ms, { hour: "numeric", minute: "2-digit", hour12: true });
const dayKey = (ms) => Math.floor((ms + PKT) / DAY);

// Calendar months in Pakistan time, clamped so 31 Jan + 1 month = 28 Feb.
function addMonths(ms, n) {
  const d = new Date(ms + PKT);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime() - PKT;
}

function split(from, to) {
  let months = 0;
  while (addMonths(from, months + 1) <= to) months++;
  let rest = to - addMonths(from, months);
  const take = (size) => {
    const n = Math.floor(rest / size);
    rest -= n * size;
    return n;
  };
  const all = [
    ["month", months], ["week", take(7 * DAY)], ["day", take(DAY)],
    ["hour", take(HOUR)], ["minute", take(MIN)], ["second", take(1000)],
  ];
  const first = all.findIndex(([, n]) => n > 0);
  const start = first < 0 ? 4 : Math.min(first, 4);
  const end = Math.min(start + 4, 5);
  return { big: all.slice(start, end), small: all.slice(end) };
}

const plural = (unit, n) => (n === 1 ? unit : `${unit}s`);
const digit = (unit, place) =>
  `<span data-unit="${unit}" data-place="${place}">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<i>${d}</i>`).join("")}</span>`;
const roll = (unit) => `<span class="ex-roll" aria-hidden="true">${digit(unit, 0)}${digit(unit, 1)}</span>`;

function cardHTML(course, t) {
  const mine = papers.filter((p) => p.course === course.id);
  if (!mine.length) return "";
  const next = mine.find((p) => p.end > t);
  if (!next) {
    if (t > mine[mine.length - 1].end + KEEP_DONE_MS) return "";
    return `<div class="ex-card ${course.id}"><h3>${esc(course.name)}</h3><p class="ex-msg">All papers done. Well done!</p></div>`;
  }

  const title = `${course.name} Paper ${next.paper}${next.topic ? ` (${next.topic})` : ""}`;
  const today = dayKey(next.start) === dayKey(t);
  const when = `${today ? "Today" : label(next.start, { weekday: "long", day: "numeric", month: "long" })}, ${timeLabel(next.start)}`;
  const head = `<h3>${esc(title)}</h3><p>${esc(when)}</p>`;
  if (next.start <= t) {
    return `<div class="ex-card ${course.id}">${head}<p class="ex-msg">Your paper is on now. Good luck!</p></div>`;
  }

  const { big, small } = split(t, next.start);
  const spoken = big.filter(([u]) => u !== "minute").map(([u, n]) => `${n} ${plural(u, n)}`).join(", ") || "Less than an hour";
  return `
    <div class="ex-card ${course.id}" data-start="${next.start}">
      ${head}
      <div role="timer" aria-label="${spoken} left">
        <div class="ex-boxes" aria-hidden="true">${big.map(([u, n]) => `<div class="ex-box">${roll(u)}<small>${plural(u, n)}</small></div>`).join("")}</div>
        <div class="ex-tail" aria-hidden="true">${small.map(([u, n]) => `${roll(u)} ${u === "second" ? "seconds" : plural(u, n)}`).join(" ")}</div>
      </div>
    </div>`;
}

// The markup only changes when a label or the paper does; the digits are
// moved in place every second so they roll instead of being redrawn.
function draw() {
  const el = document.getElementById("dbExams");
  if (!el) return;
  const t = now();
  const mine = coursesForSubjects(STUDENT.subjects);
  const html = COURSES.filter((c) => mine.includes(c.id)).map((c) => cardHTML(c, t)).join("");
  if (html !== lastHTML) {
    el.innerHTML = html;
    el.hidden = !html;
    lastHTML = html;
  }
  el.querySelectorAll("[data-start]").forEach((card) => {
    const { big, small } = split(t, Number(card.dataset.start));
    const values = Object.fromEntries([...big, ...small]);
    card.querySelectorAll("[data-unit]").forEach((d) => {
      d.style.setProperty("--v", String(values[d.dataset.unit]).padStart(2, "0")[d.dataset.place]);
    });
  });
  if (!html) stop();
}

function stop() {
  clearInterval(timer);
  timer = null;
}

function tick() {
  if (document.hidden || (location.hash || "#dashboard") !== "#dashboard") return;
  draw();
}

export async function initExams() {
  const [res, clock] = await Promise.all([
    fetch("data/exams.json"),
    supabase.rpc("get_server_time").then((r) => r, () => ({})),
  ]);
  if (!res.ok) throw new Error(`exams.json: ${res.status}`);
  if (clock.data) clockOffsetMs = new Date(clock.data).getTime() - Date.now();
  const all = await res.json();
  papers = (all[STUDENT.cohortId] || [])
    .map((p) => {
      const start = Date.parse(`${p.start}:00+05:00`);
      return { ...p, start, end: start + p.minutes * MIN };
    })
    .sort((a, b) => a.start - b.start);
  stop();
  draw();
  if (lastHTML) timer = setInterval(tick, 1000);
}

window.addEventListener("hashchange", () => { if (timer) tick(); });
document.addEventListener("visibilitychange", () => { if (timer) tick(); });
