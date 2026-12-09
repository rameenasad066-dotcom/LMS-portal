/* Hadith of the Week (student.html) — one hadith a week for Islamiyat
   students, 20 in total (approved flow: mockups/hadith-of-the-week-merged.html).

   The hadiths come from data/hadiths.json (her PDF, word for word, plus the
   card titles / key words / recall gaps she approved 2026-12-02). Which
   hadith is "this week's" comes from hadith_schedule (the Monday Hadith 1
   opened for this cohort), counted in Pakistan time, so it moves on by
   itself every Monday. Progress is saved to hadith_progress when a student
   finishes all the steps. See supabase/migrations/hadith-of-the-week.sql.

   Steps: read (no timer) → write it in your own words twice (must contain
   the key words; if not, the hadith shows again) → theme & importance flip
   cards (all must be read) → fill-in-the-gap recall → done. Earlier
   hadiths can be revised (cards, nothing marked) or practised again.
   Only shown to students enrolled in Islamiyat. Preview mode never writes. */

import { supabase } from "./supabase-config.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PKT_MS = 5 * 3600 * 1000;
const WEEK_MS = 7 * 86400 * 1000;
const STEPS = 5;

let HADITHS = [];
let startDate = null;
let thisWeek = 0;
const progress = new Map();
let loaded = false;
let loadError = "";

let H = null;
let attempt = 1;
let extraLooks = 0;
let side = "t";
const opened = new Set();
let screen = "home";

const takesIslamiyat = () => (STUDENT.subjects || []).includes("islamiyat");
const byNum = (n) => HADITHS.find((h) => h.num === n);

// Monday-based week count in Pakistan time (no daylight saving there).
function currentWeek(start, nowMs) {
  if (!start) return 0;
  const today = new Date(nowMs + PKT_MS).toISOString().slice(0, 10);
  const diff = Date.parse(today + "T00:00:00Z") - Date.parse(start + "T00:00:00Z");
  if (diff < 0) return 0;
  return Math.min(HADITHS.length || 20, Math.floor(diff / WEEK_MS) + 1);
}

async function serverNow() {
  const { data, error } = await supabase.rpc("get_server_time");
  return !error && data ? new Date(data).getTime() : Date.now();
}

/* ---------- answer checking ---------- */

const words = (s) => s.toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9'-]+/g) || [];
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Small spelling slips are allowed on longer words only.
const close = (t, w) => t === w || (w.length >= 5 && lev(t, w) <= (w.length >= 8 ? 2 : 1));

function checkHadith(answer) {
  const ws = words(answer);
  const found = [];
  const missing = [];
  H.keys.forEach((k) => (ws.some((t) => k.some((w) => close(t, w))) ? found : missing).push(k[0]));
  return { ok: missing.length === 0, found, missing };
}

/* ---------- rendering helpers ---------- */

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const chips = (arr, cls) => arr.map((w) => `<span class="hw-chip ${cls}">${esc(cap(w))}</span>`).join("");
const bar = (n) => `<div class="hw-steps" role="img" aria-label="Step ${Math.min(n, STEPS)} of ${STEPS}">${Array.from({ length: STEPS }, (_, i) => `<i class="${i + 1 < n ? "done" : i + 1 === n ? "now" : ""}"></i>`).join("")}</div>`;
const backBtn = `<button type="button" class="hw-back" data-hw-home>← Hadith of the Week</button>`;

function show(html) {
  const area = $("hadithArea");
  if (!area) return;
  area.innerHTML = html;
  const top = area.closest(".panel") || area;
  if (top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: "start" });
}

function cardsHTML(list, kind, prefix) {
  return `<div class="hw-cards">${list.map((c, i) => {
    const k = kind + i;
    const isOpen = opened.has(prefix + k);
    return `<button type="button" class="hw-card${kind === "a" ? " act" : ""}${isOpen ? " open" : ""}" data-hw-card="${k}" aria-pressed="${isOpen}" aria-label="${esc(c.title)}${isOpen ? "" : ", tap to read"}">
      <span class="hw-card-in">
        <span class="hw-card-f"><span class="hw-card-ic" aria-hidden="true">${c.icon}</span><strong>${esc(c.title)}</strong><small>Tap to read</small></span>
        <span class="hw-card-b">${esc(c.full)}<span class="hw-seen">✓ Read</span></span>
      </span></button>`;
  }).join("")}</div>`;
}

/* ---------- screens ---------- */

function home() {
  screen = "home";
  if (!loaded) return show('<p class="empty-note">Loading…</p>');
  if (loadError) return show(`<p class="empty-note">${esc(loadError)}</p>`);
  if (!thisWeek) {
    const when = startDate ? ` on ${new Date(startDate + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}` : " soon";
    return show(`<div class="hw-empty"><span class="hw-seal" aria-hidden="true">1</span><h3>Hadith of the Week starts${esc(when)}</h3><p>Each week you'll learn one of the 20 ahadith for Paper 2, with its theme and how to act on it today.</p></div>`);
  }
  const cur = byNum(thisWeek);
  const done = progress.has(thisWeek);
  const prev = HADITHS.filter((h) => h.num < thisWeek).sort((a, b) => b.num - a.num);
  const later = HADITHS.filter((h) => h.num > thisWeek);
  show(`
    <div class="hw-hero">
      <span class="hw-eyebrow">Week ${thisWeek} of ${HADITHS.length}</span>
      <span class="hw-status ${done ? "got" : "todo"}">${done ? "✓ Learned" : "Not learned yet"}</span>
      <h3>Hadith ${cur.num} · ${esc(cur.title)}</h3>
      <p class="hw-quote">“${esc(cur.text)}”</p>
      <button type="button" class="btn ${done ? "btn-outline" : "btn-download"}" data-hw-start="${cur.num}">${done ? "Practise it again" : "Learn this week's hadith →"}</button>
    </div>
    <div class="hw-prog"><span>${progress.size} of ${HADITHS.length} learned</span><div class="hw-track"><b style="width:${(progress.size / HADITHS.length) * 100}%"></b></div></div>
    ${prev.length ? `<div class="hw-sec"><h3>Earlier ahadith</h3><small>Tap one to revise it</small></div>
      <div class="hw-prev-list">${prev.map((h) => `
        <button type="button" class="hw-prev" data-hw-revise="${h.num}">
          <span class="hw-prev-num${progress.has(h.num) ? "" : " no"}">${h.num}</span>
          <span class="hw-prev-txt"><strong>${esc(h.title)}</strong><small>${progress.has(h.num) ? "✓ Learned" : "Not learned yet"} · Week ${h.num}</small></span>
          <span class="hw-prev-go" aria-hidden="true">›</span>
        </button>`).join("")}</div>` : ""}
    ${later.length ? `<div class="hw-sec"><h3>Coming up</h3><small>A new one opens every Monday</small></div>
      <div class="hw-locked">${later.map((h) => `<span title="Hadith ${h.num} opens in week ${h.num}">${h.num}</span>`).join("")}</div>` : ""}`);
}

function revise(n) {
  H = byNum(n);
  screen = "revise";
  show(`${backBtn}
    <span class="hw-eyebrow green">Revise · Hadith ${H.num}</span>
    <h3 class="hw-title">${esc(H.title)}</h3>
    <div class="hw-box"><p class="hw-text">${esc(H.text)}</p></div>
    <div class="hw-seg" role="group" aria-label="Show"><button type="button" aria-pressed="${side === "t"}" data-hw-side="t">Theme · (a)</button><button type="button" aria-pressed="${side === "a"}" data-hw-side="a">Importance · (b)</button></div>
    ${cardsHTML(side === "t" ? H.teach : H.act, side, "r")}
    <p class="hw-hint">Tap any card to flip it. Nothing is marked here, it's just for revising.</p>
    <button type="button" class="btn btn-primary" data-hw-start="${H.num}">Practise it again →</button>`);
}

function start(n) {
  H = byNum(n);
  attempt = 1;
  extraLooks = 0;
  side = "t";
  opened.clear();
  readScreen(false);
}

function readScreen(again) {
  screen = "read";
  const step = again ? 1 + attempt : 1;
  show(`${backBtn}${bar(step)}
    ${again ? `<span class="hw-eyebrow">Read it again carefully</span><p class="hw-q">Here's the correct hadith</p>` : `<span class="hw-eyebrow">Step 1 · Read</span><p class="hw-q">Read this hadith carefully</p>`}
    <div class="hw-box"><p class="hw-text">${esc(H.text)}</p><p class="hw-src">Hadith ${H.num} · ${esc(H.title)}</p></div>
    <p class="hw-hint">Take as long as you need. When you're ready, hide it and write it from memory.</p>
    <button type="button" class="btn btn-primary" data-hw-hide>${again ? "Hide it and write again →" : "I've read it, hide it →"}</button>`);
}

function writeScreen() {
  screen = "write";
  const label = attempt === 1 ? "1st time" : "2nd time";
  show(`${backBtn}${bar(1 + attempt)}
    <span class="hw-eyebrow">Step ${1 + attempt} · Write it · ${label}</span>
    <p class="hw-q">Write the hadith in your own words</p>
    <textarea id="hwAnswer" class="hw-answer" rows="5" aria-label="Your hadith, ${label}" placeholder="${esc(H.text.split(" ").slice(0, 2).join(" "))}…"></textarea>
    <div id="hwRes" aria-live="polite"></div>
    <button type="button" class="btn btn-primary" id="hwCheck">Check</button>`);
  $("hwAnswer").focus({ preventScroll: true });
}

function onCheck() {
  const btn = $("hwCheck");
  const res = $("hwRes");
  const r = checkHadith($("hwAnswer").value);
  if (r.ok) {
    res.innerHTML = `<div class="hw-result ok"><strong>✓ Well done, you've got it</strong>All the key words are there.<div class="hw-chips">${chips(r.found, "ok")}</div></div>`;
    btn.textContent = attempt === 1 ? "Write it the 2nd time →" : "Next: theme & importance →";
    btn.className = "btn btn-download";
    btn.id = "hwNextWrite";
  } else {
    extraLooks++;
    res.innerHTML = `<div class="hw-result bad"><strong>Not quite yet</strong>${r.found.length ? `You got: <div class="hw-chips">${chips(r.found, "ok")}</div>` : ""}<div class="hw-miss-label">Missing:</div><div class="hw-chips">${chips(r.missing, "miss")}</div></div>`;
    btn.textContent = "Show me the hadith again";
    btn.id = "hwReread";
  }
}

function cardsScreen() {
  screen = "cards";
  const total = H.teach.length + H.act.length;
  const cnt = (p) => [...opened].filter((k) => k[0] === p).length;
  const n = (p) => (p === "t" ? H.teach : H.act).length;
  const sideDone = cnt(side) === n(side);
  show(`${backBtn}${bar(4)}
    <span class="hw-eyebrow">Step 4 · Theme &amp; importance</span>
    <p class="hw-q">Tap each card to read the point</p>
    <div class="hw-seg" role="group" aria-label="Show">
      <button type="button" aria-pressed="${side === "t"}" data-hw-side="t">Theme · (a) <span class="hw-n${cnt("t") === n("t") ? " full" : ""}">${cnt("t")}/${n("t")}</span></button>
      <button type="button" aria-pressed="${side === "a"}" data-hw-side="a">Importance · (b) <span class="hw-n${cnt("a") === n("a") ? " full" : ""}">${cnt("a")}/${n("a")}</span></button>
    </div>
    ${cardsHTML(side === "t" ? H.teach : H.act, side, "")}
    <p class="hw-hint">${side === "t" ? "Pink cards: what this hadith teaches." : "Green cards: how Muslims act on it today."} ${opened.size} of ${total} read.</p>
    ${sideDone && opened.size < total
      ? `<button type="button" class="btn btn-primary" data-hw-other>Now the ${side === "t" ? "Importance" : "Theme"} cards →</button>`
      : `<button type="button" class="btn ${opened.size === total ? "btn-download" : "btn-outline"}" data-hw-recall ${opened.size === total ? "" : "disabled"}>${opened.size === total ? "Next: quick recall →" : `Read all ${total} cards to continue`}</button>`}`);
}

function recallScreen() {
  screen = "recall";
  const line = (r) => esc(r.text).replace("{" + r.gap + "}", `<input class="hw-blank" data-hw-gap="${H.recall.indexOf(r)}" aria-label="Missing word" autocomplete="off" autocapitalize="off" spellcheck="false">`);
  const part = (p) => H.recall.filter((r) => r.side === p).map((r) => `<li>${line(r)}</li>`).join("");
  const t = part("t");
  const a = part("a");
  show(`${backBtn}${bar(5)}
    <span class="hw-eyebrow">Step 5 · Quick recall</span>
    <p class="hw-q">Fill in the missing words</p>
    <ul class="hw-fill">
      ${t ? `<li class="hw-fill-h red">Theme · (a)</li>${t}` : ""}
      ${a ? `<li class="hw-fill-h green">Importance · (b)</li>${a}` : ""}
    </ul>
    <div id="hwRes" aria-live="polite"></div>
    <button type="button" class="btn btn-primary" id="hwRecallCheck">Check</button>`);
  const first = document.querySelector(".hw-blank");
  if (first) first.focus({ preventScroll: true });
}

function onRecallCheck() {
  const all = [...document.querySelectorAll(".hw-blank")];
  let right = 0;
  all.forEach((inp) => {
    const v = inp.value.trim().toLowerCase();
    const ok = H.recall[+inp.dataset.hwGap].answers.some((w) => close(v, w.toLowerCase()));
    inp.classList.toggle("ok", ok);
    inp.classList.toggle("no", !ok);
    if (ok) right++;
  });
  const btn = $("hwRecallCheck");
  if (right === all.length) {
    $("hwRes").innerHTML = `<div class="hw-result ok"><strong>✓ All ${right} correct</strong>You know the theme and its importance.</div>`;
    btn.textContent = "Finish ✓";
    btn.className = "btn btn-download";
    btn.id = "hwFinish";
  } else {
    $("hwRes").innerHTML = `<div class="hw-result bad"><strong>${right} of ${all.length} correct</strong>Fix the red gaps and check again, or <button type="button" class="hw-link" data-hw-cards>look at the cards again</button>.</div>`;
  }
}

async function finish() {
  const first = !progress.has(H.num);
  const now = new Date().toISOString();
  const prevRow = progress.get(H.num);
  const row = first
    ? { student_id: STUDENT.id, hadith_num: H.num, learned_at: now, extra_looks: extraLooks, practice_count: 0, last_practised_at: null }
    : { ...prevRow, practice_count: (prevRow.practice_count || 0) + 1, last_practised_at: now };
  progress.set(H.num, row);
  doneScreen(first);
  renderDashboardBits();

  if (STUDENT.isPreview) return;
  const q = first
    ? supabase.from("hadith_progress").insert(row)
    : supabase.from("hadith_progress").update({ practice_count: row.practice_count, last_practised_at: now }).eq("student_id", STUDENT.id).eq("hadith_num", H.num);
  const { error } = await q;
  if (error) {
    if (first) progress.delete(H.num); else progress.set(H.num, prevRow);
    renderDashboardBits();
    if (window.showToast) window.showToast("Couldn't save", "Your progress wasn't saved. Check your connection and try again.");
    console.warn("[hadith] save failed", error.message);
  }
}

function doneScreen(first) {
  screen = "done";
  show(`${bar(STEPS + 1)}
    <div class="hw-done">
      <div class="hw-tick" aria-hidden="true">✓</div>
      <h3>Hadith ${H.num} ${first ? "learned!" : "practised again!"}</h3>
      <p class="hw-hint">${esc(H.title)}</p>
      <div class="hw-grid20" aria-label="${progress.size} of ${HADITHS.length} learned">${HADITHS.map((h) => `<span class="${progress.has(h.num) ? "got" : ""}">${h.num}</span>`).join("")}</div>
      <p><strong>${progress.size} of ${HADITHS.length} learned</strong></p>
      <p class="hw-hint">${extraLooks ? `You needed ${extraLooks} extra ${extraLooks === 1 ? "look" : "looks"}.` : "Perfect, no extra looks needed!"}${H.num === thisWeek ? " Next week's hadith opens on Monday." : ""}</p>
      ${STUDENT.isPreview ? '<p class="hw-hint">(Preview: nothing was saved.)</p>' : ""}
      <button type="button" class="btn btn-primary" data-hw-home>Back to Hadith of the Week</button>
    </div>`);
}

/* ---------- dashboard card, stat and sidebar badge ---------- */

function renderDashboardBits() {
  const tile = $("dbHadith");
  const stat = $("dbHadithStat");
  const lectures = $("dbLecturesStat");
  const nav = document.querySelector('.snav-item[data-view="hadith"]');
  const show = takesIslamiyat() && loaded && !loadError;
  if (nav) {
    nav.hidden = !takesIslamiyat();
    const badge = nav.querySelector(".snav-new");
    if (badge) badge.hidden = !(show && thisWeek && !progress.has(thisWeek));
  }
  if (stat && lectures) {
    stat.hidden = !show || !thisWeek;
    lectures.hidden = !stat.hidden;
    const v = $("dbHadithCount");
    if (v) v.innerHTML = `<b>${progress.size}<small>/${HADITHS.length}</small></b>`;
  }
  if (!tile) return;
  tile.hidden = !show || !thisWeek;
  if (tile.hidden) return;
  const cur = byNum(thisWeek);
  const done = progress.has(thisWeek);
  tile.innerHTML = `
    <span class="db-kick green">Hadith of the Week · ${cur.num} of ${HADITHS.length}</span>
    <span class="db-pill ${done ? "green" : "red"}">${done ? "✓ Learned" : "New this week"}</span>
    <h3>${esc(cur.title)}</h3>
    <p class="hw-quote clamp">“${esc(cur.text)}”</p>
    <a class="btn ${done ? "btn-outline" : "btn-download"}" href="#hadith">${done ? "Revise it" : "Learn it →"}</a>`;
}

/* ---------- events ---------- */

document.addEventListener("click", (e) => {
  if (!e.target.closest("#hadithArea")) return;
  const t = e.target;
  if (t.closest("[data-hw-home]")) return home();
  const startBtn = t.closest("[data-hw-start]");
  if (startBtn) return start(+startBtn.dataset.hwStart);
  const rev = t.closest("[data-hw-revise]");
  if (rev) { side = "t"; opened.clear(); return revise(+rev.dataset.hwRevise); }
  if (t.closest("[data-hw-hide]")) return writeScreen();
  if (t.closest("#hwCheck")) return onCheck();
  if (t.closest("#hwReread")) return readScreen(true);
  if (t.closest("#hwNextWrite")) {
    if (attempt === 1) { attempt = 2; return writeScreen(); }
    return cardsScreen();
  }
  const sideBtn = t.closest("[data-hw-side]");
  if (sideBtn) { side = sideBtn.dataset.hwSide; return screen === "revise" ? revise(H.num) : cardsScreen(); }
  const card = t.closest("[data-hw-card]");
  if (card) {
    const prefix = screen === "revise" ? "r" : "";
    const key = prefix + card.dataset.hwCard;
    card.classList.toggle("open");
    card.setAttribute("aria-pressed", String(card.classList.contains("open")));
    if (screen === "revise") { if (opened.has(key)) opened.delete(key); else opened.add(key); return; }
    if (!opened.has(key)) {
      opened.add(key);
      // Let the flip play before the counter/button re-render.
      setTimeout(() => { if (screen === "cards") cardsScreen(); }, 650);
    }
    return;
  }
  if (t.closest("[data-hw-other]")) { side = side === "t" ? "a" : "t"; return cardsScreen(); }
  if (t.closest("[data-hw-recall]")) return recallScreen();
  if (t.closest("#hwRecallCheck")) return onRecallCheck();
  if (t.closest("[data-hw-cards]")) return cardsScreen();
  if (t.closest("#hwFinish")) return finish();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  if (e.target.classList && e.target.classList.contains("hw-blank")) {
    e.preventDefault();
    const btn = $("hwRecallCheck");
    if (btn) btn.click();
  }
});

/* ---------- load ---------- */

export async function initHadith() {
  const nav = document.querySelector('.snav-item[data-view="hadith"]');
  if (nav) nav.hidden = !takesIslamiyat();
  if (!takesIslamiyat()) { renderDashboardBits(); return; }

  try {
    const [res, sched, prog, nowMs] = await Promise.all([
      fetch("data/hadiths.json").then((r) => { if (!r.ok) throw new Error("hadiths.json " + r.status); return r.json(); }),
      supabase.from("hadith_schedule").select("start_date").eq("cohort_id", STUDENT.cohortId).maybeSingle(),
      supabase.from("hadith_progress").select("*").eq("student_id", STUDENT.id),
      serverNow(),
    ]);
    if (sched.error || prog.error) throw sched.error || prog.error;
    HADITHS = res;
    startDate = sched.data ? sched.data.start_date : null;
    thisWeek = currentWeek(startDate, nowMs);
    progress.clear();
    (prog.data || []).forEach((r) => progress.set(r.hadith_num, r));
  } catch (err) {
    console.warn("[hadith] couldn't load", err);
    loadError = "Couldn't load the Hadith of the Week right now. Try refreshing the page.";
  }
  loaded = true;
  home();
  renderDashboardBits();
}
