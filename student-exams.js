/* CAIE countdown on the student dashboard (#dbExams) and the full timetable
   page it links to (#timetable). Dates live in data/exams.json, per cohort,
   written in Pakistan time.

   The countdown is one for the whole class, to the session's first paper
   (her choice: every student gets the same start date, whichever courses they
   take here). Once that paper starts it moves to the student's next paper,
   then to "All papers done", which clears a week later. Runs on the server's
   clock, so a wrong phone clock can't skew it.

   O Level / IGCSE and First / Second Language Urdu decide which papers and
   codes are listed. The portal doesn't store either about a student, so they
   pick it on the page and it's remembered on that device (data.js). */

import { supabase } from "./supabase-config.js";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const PKT = 5 * HOUR;
const KEEP_DONE_MS = 7 * DAY;

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let timetable = null;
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

// A paper is listed for a level when it has a code there, and for one Urdu
// only when it names that Urdu.
function myPapers() {
  const { level, urdu } = getExamChoice();
  return papers.filter((p) => p[level] && (level === "igcse" || !p.urdu || p.urdu === urdu));
}

const seeAll = '<a class="btn btn-primary" href="#timetable">See the complete timetable</a>';
const dateLabel = (ms) => label(ms, { weekday: "long", day: "numeric", month: "long" });

function cardHTML(t) {
  const mine = myPapers();
  if (!mine.length) return "";
  const next = mine.find((p) => p.end > t);
  if (!next) {
    if (t > mine[mine.length - 1].end + KEEP_DONE_MS) return "";
    return `<div class="ex-card"><div class="ex-text"><h2>All papers done. Well done!</h2>${seeAll}</div></div>`;
  }
  if (next.start <= t) {
    return `<div class="ex-card"><div class="ex-text"><h2>${esc(next.title)} is on now</h2><p>Good luck!</p>${seeAll}</div></div>`;
  }

  const first = next === mine[0];
  const heading = first ? "Countdown until your first CAIE" : "Countdown until your next CAIE";
  const today = dayKey(next.start) === dayKey(t);
  const line = first
    ? `Your CAIEs start ${today ? `<strong>today at ${timeLabel(next.start)}</strong>` : `on <strong>${dateLabel(next.start)}</strong>`}`
    : `<strong>${esc(next.title)}</strong>, ${today ? "today" : dateLabel(next.start)} at ${timeLabel(next.start)}`;
  const { big, small } = split(t, next.start);
  const spoken = big.filter(([u]) => u !== "minute").map(([u, n]) => `${n} ${plural(u, n)}`).join(", ") || "Less than an hour";
  return `
    <div class="ex-card" data-start="${next.start}">
      <div class="ex-text"><h2>${heading}</h2><p>${line}</p>${seeAll}</div>
      <div class="ex-clock" role="timer" aria-label="${spoken} left">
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
  const html = cardHTML(t);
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

/* ---------- Timetable page ---------- */

const duration = (m) => {
  const h = Math.floor(m / 60);
  return [h && `${h} ${plural("hour", h)}`, m % 60 && `${m % 60} minutes`].filter(Boolean).join(" ");
};
const mondayOf = (ms) => dayKey(ms) - ((dayKey(ms) + 3) % 7);

function pickerHTML(key, title, options, current) {
  return `
    <div class="tt-pick" role="group" aria-label="${title}">
      <span aria-hidden="true">${title}</span>
      <div class="tt-seg">${options.map(([v, name]) => `<button type="button" data-tt-${key}="${v}" aria-pressed="${v === current}">${name}</button>`).join("")}</div>
    </div>`;
}

function rowHTML(p, level, t, isNext) {
  const status = p.end <= t ? '<span class="tt-tag">Done</span>'
    : p.start <= t ? '<span class="tt-tag now">On now</span>'
    : isNext ? '<span class="tt-tag now">Next</span>' : "";
  const from = timeLabel(p.start);
  return `
    <li class="tt-row ${esc(p.subject)}${p.end <= t ? " done" : ""}">
      <div class="tt-date">${label(p.start, { weekday: "short" })}<b>${label(p.start, { day: "numeric" })}</b>${label(p.start, { month: "short" })}</div>
      <div class="tt-name"><h3>${esc(p.title)}${status}</h3><p>${esc([p.detail, p[level]].filter(Boolean).join(", "))}</p></div>
      <div class="tt-time"><span class="tt-ampm">${from.slice(-2).toUpperCase()}</span> ${from} to ${timeLabel(p.end)}<small>${duration(p.minutes)}</small></div>
    </li>`;
}

function renderTimetable() {
  const el = document.getElementById("timetableArea");
  if (!el) return;
  if (!timetable) {
    el.innerHTML = '<p class="empty-note">There is no exam timetable for your cohort yet.</p>';
    return;
  }
  const { level, urdu } = getExamChoice();
  const t = now();
  const mine = myPapers();
  const next = mine.find((p) => p.end > t);

  const weeks = [];
  mine.forEach((p, i) => {
    const monday = mondayOf(p.start);
    if (weeks.at(-1)?.monday !== monday) weeks.push({ monday, rows: [] });
    const gap = i ? dayKey(p.start) - dayKey(mine[i - 1].start) - 1 : 0;
    const gapHTML = gap > 0 ? `<li class="tt-gap">${gap}-day gap before ${esc(p.title)}</li>` : "";
    weeks.at(-1).rows.push(gapHTML + rowHTML(p, level, t, p === next && p !== mine[0]));
  });

  el.innerHTML = `
    <div class="tt-top">
      <p>${esc(timetable.session)}. All times are Pakistan time.</p>
      <div class="tt-picks">
        ${pickerHTML("level", "My exams are", [["olevel", "O Level"], ["igcse", "IGCSE"]], level)}
        ${level === "olevel" ? pickerHTML("urdu", "My Urdu is", [["first", "First Language"], ["second", "Second Language"]], urdu) : ""}
      </div>
    </div>
    ${level === "igcse" && timetable.igcseNote ? `<p class="tt-note">${esc(timetable.igcseNote)}</p>` : ""}
    ${weeks.map((w) => `<h2 class="tt-week">Week of ${label(w.monday * DAY - PKT, { day: "numeric", month: "long" })}</h2><ul class="tt-list">${w.rows.join("")}</ul>`).join("")}
    <p class="tt-foot">Always check the date and time on your own statement of entry too.</p>`;
}

document.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-tt-level], [data-tt-urdu]");
  if (!btn) return;
  const attr = btn.dataset.ttLevel ? "level" : "urdu";
  setExamChoice({ ...getExamChoice(), [attr]: btn.dataset.ttLevel || btn.dataset.ttUrdu });
  renderTimetable();
  draw();
  document.querySelector(`#timetableArea [data-tt-${attr}][aria-pressed="true"]`)?.focus();
});

export async function initExams() {
  const [res, clock] = await Promise.all([
    fetch("data/exams.json"),
    supabase.rpc("get_server_time").then((r) => r, () => ({})),
  ]);
  if (!res.ok) throw new Error(`exams.json: ${res.status}`);
  if (clock.data) clockOffsetMs = new Date(clock.data).getTime() - Date.now();
  const all = await res.json();
  timetable = all[STUDENT.cohortId] || null;
  papers = (timetable?.papers || [])
    .map((p) => {
      const start = Date.parse(`${p.start}:00+05:00`);
      return { ...p, start, end: start + p.minutes * MIN };
    })
    .sort((a, b) => a.start - b.start);
  stop();
  draw();
  renderTimetable();
  if (lastHTML) timer = setInterval(tick, 1000);
}

window.addEventListener("hashchange", () => {
  if (timer) tick();
  if (location.hash === "#timetable") {
    renderTimetable();
    window.scrollTo(0, 0);
  }
});
document.addEventListener("visibilitychange", () => { if (timer) tick(); });
