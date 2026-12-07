// TaskerBay app: screens, interactions and animations.
import { S, api, initBackend, onChange, onError, emit, insert, upsert, update, remove, uuid, localUpsert, isNetErr, loadOutbox, flushOutbox, outboxCount, saveSnapshot, restoreSnapshot } from "./store.js";
import * as E from "./engine.js";
import * as SP from "./spell.js";
import * as TP from "./templates.js";
import * as CAL from "./calendar.js";
import * as L from "./i18n.js";
import * as HL from "./health.js";
import { ENABLE_GOOGLE, ENABLE_AI, CURRENCY, VAPID_PUBLIC_KEY } from "./config.js";

const { dkey, parseKey, addDays } = E;
/* ================= Helpers ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const money = n => `${CURRENCY} ${nf.format(Math.round(n || 0))}`;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DOW_S = ["S", "M", "T", "W", "T", "F", "S"];
let AI_ON = false;
const timeAgo = iso => { const s = (Date.now() - new Date(iso)) / 1000; if (s < 60) return "just now"; if (s < 3600) return `${Math.floor(s / 60)}m ago`; if (s < 86400) return `${Math.floor(s / 3600)}h ago`; if (s < 604800) return `${Math.floor(s / 86400)}d ago`; return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };
const fmtTime = t => t ? t.slice(0, 5) : "";

const CATS = {
  Food: ["🍽️", "#E07A1F"], Transport: ["🚕", "#3B6FD4"], Rent: ["🏠", "#8B5CF6"], Bills: ["🧾", "#64748B"],
  Loans: ["🏦", "#D2453F"], Family: ["💞", "#E2557A"], Shopping: ["🛍️", "#D946A8"], Health: ["💊", "#C99A06"],
  Travel: ["✈️", "#0E9AA7"], Wedding: ["💍", "#A855F7"], Salary: ["💼", "#2E9B5B"], Other: ["✨", "#7C8691"]
};
const AREAS = ["Work", "Personal", "Projects"];
const AREA_C = { Work: "var(--blue)", Personal: "var(--green)", Projects: "var(--gold)" };
const PRI_C = { High: "var(--red)", Medium: "var(--gold)", Low: "var(--line)" };
const MOODS = [["😫", "Rough"], ["😕", "Meh"], ["🙂", "Okay"], ["😄", "Good"], ["🤩", "Great"]];
const AV_COLORS = ["#0E7A74", "#3B6FD4", "#8B5CF6", "#E07A1F", "#D2453F", "#2E9B5B", "#D946A8", "#0E9AA7"];

const U = { view: "today", taskMode: "list", taskFilter: "open", areaFilter: "All", boardWf: null, planDay: dkey(), planWeek: 0, month: dkey().slice(0, 7), sheet: null, plan: null, planState: "idle", monthAI: null, monthAIState: "idle", expanded: new Set() };

const me = () => S.user?.id;
const profile = id => S.db.profiles.find(p => p.id === id);
const nameOf = id => profile(id)?.full_name || "Someone";
const initials = id => (nameOf(id).replace(/\(.*\)/, "").trim().split(/\s+/).map(w => w[0]).slice(0, 2).join("") || "?").toUpperCase();
const avColor = id => AV_COLORS[[...String(id || "x")].reduce((a, c) => a + c.charCodeAt(0), 0) % AV_COLORS.length];
const avatar = (id, lg) => id ? `<span class="av ${lg ? "lg" : ""}" style="--c:${avColor(id)}" title="${esc(nameOf(id))}">${esc(initials(id))}</span>` : "";
const ws = () => S.db.workspaces.find(w => w.id === S.wsId);
const myRole = () => S.db.workspace_members.find(m => m.user_id === me())?.role || "member";
const isTeam = () => S.db.workspace_members.length > 1;
const task = id => S.db.tasks.find(t => t.id === id);

function dueLabel(t) {
  if (!t.due_date) return "";
  const d = Math.round((parseKey(t.due_date) - parseKey(dkey())) / 864e5);
  let s = d === 0 ? "Today" : d === 1 ? "Tomorrow" : d === -1 ? "Yesterday" : d < 0 ? `${-d}d late` : d < 7 ? parseKey(t.due_date).toLocaleDateString("en-GB", { weekday: "short" }) : parseKey(t.due_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (t.due_time) s += " " + fmtTime(t.due_time);
  return s;
}
function sortTasks(a, b) {
  const ad = a.due_date || "9999-99-99", bd = b.due_date || "9999-99-99";
  if (ad !== bd) return ad < bd ? -1 : 1;
  if ((a.due_time || "99") !== (b.due_time || "99")) return (a.due_time || "99") < (b.due_time || "99") ? -1 : 1;
  const pr = { High: 0, Medium: 1, Low: 2 };
  if (pr[a.priority] !== pr[b.priority]) return pr[a.priority] - pr[b.priority];
  return a.position - b.position;
}

/* Spelling: fix obvious typos (never names), unless the person chose to keep their spelling */
function spellFix(text, keepKey) {
  if (!text || U.spellOff || (keepKey && U.keepSpell === keepKey)) return { text, changes: [] };
  return SP.fix(text);
}
function refreshKnownWords() {
  const w = new Set();
  S.db.profiles.forEach(p => String(p.full_name || "").split(/\s+/).forEach(x => x && w.add(x)));
  S.db.tasks.forEach(t => String(t.title || "").split(/[^A-Za-z']+/).forEach(x => x.length > 3 && w.add(x)));
  SP.setKnown([...w]);
}
const spellNote = ch => ch.length ? `<span class="chip spell-chip" title="Spelling fixed">✏️ ${ch.slice(0, 3).map(c => `${esc(c.from)}→<b>${esc(c.to)}</b>`).join(", ")}${ch.length > 3 ? "…" : ""}</span>` : "";

/* Quick add: "Send payslips tomorrow 3pm #work !high @sara *"
   Also understands plain sentences: "call bank on 25 nov at 3 pm", "in 2 days", "next week", "noon". */
const FILLER = new Set(["on", "at", "by", "due", "for", "to", "until", "till", "before", "from", "this", "next", "the", "of"]);
const MONTH_N = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
const monthIdx = w => MONTH_N[w] ?? -1;
function dateFromDM(dd, mm, today) { if (dd < 1 || dd > 31 || mm < 0 || mm > 11) return null; let d = new Date(today.getFullYear(), mm, dd); if (d < parseKey(dkey(today))) d = new Date(today.getFullYear() + 1, mm, dd); return dkey(d); }
function parseQuick(text0) {
  const rr = E.extractRepeat(text0), text = rr && rr.rest ? rr.rest : text0;
  const out = { title: "", area: S.db.workspace_members.length > 1 ? "Work" : "Personal", priority: "Medium", due_date: null, due_time: null, starred: false, repeat: rr?.rule || "", assignee_id: me() };
  const words = text.trim().split(/\s+/).filter(Boolean); const used = new Set(); const today = new Date();
  // "remind me at 10.45 pm regarding payroll", "reminder: ...", "set a reminder ..." -> pop up exactly at that time
  if (/^\s*(please\s+|pls\s+|kindly\s+)?(remind(er)?s?\b|set\s+(a\s+)?reminder|alert\s+me)/i.test(text)) out.remind_before = 0;
  const lws = words.map(w => w.toLowerCase().replace(/[,.;!?]+$/, ""));
  let autoDay = false;
  const withYear = (d, y, k) => { if (/^20\d{2}$/.test(y || "")) { used.add(k); return `${y}${d.slice(4)}`; } return d; };
  const setTime = (h, m) => { if (h < 24 && m < 60) { out.due_time = `${pad(h)}:${pad(m)}`; if (!out.due_date) { out.due_date = dkey(today); autoDay = true; } return true; } return false; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i], lw = lws[i], nx = lws[i + 1] || "";
    const take = (...idx) => idx.forEach(k => used.add(k));
    if (/^#w(ork)?$/.test(lw)) { out.area = "Work"; take(i); continue; }
    if (/^#p(ersonal)?$/.test(lw)) { out.area = "Personal"; take(i); continue; }
    if (/^#proj(ect|ects)?$/.test(lw)) { out.area = "Projects"; take(i); continue; }
    if (/^!(h|high|1)$/.test(lw) || lw === "urgent" || lw === "asap") { out.priority = "High"; take(i); continue; }
    if (/^(high|low|medium|normal)$/.test(lw) && /^(priority|prio|pri)$/.test(nx)) { out.priority = { high: "High", low: "Low", medium: "Medium", normal: "Medium" }[lw]; take(i, i + 1); continue; }
    if (/^(priority|prio|pri)$/.test(lw) && /^(high|low|medium|normal)$/.test(nx)) { out.priority = { high: "High", low: "Low", medium: "Medium", normal: "Medium" }[nx]; take(i, i + 1); continue; }
    if (/^(high|low)$/.test(lw) && i === words.length - 1 && i > 1) { out.priority = lw === "high" ? "High" : "Low"; take(i); continue; }
    if (/^!(m|med|medium|2)$/.test(lw)) { out.priority = "Medium"; take(i); continue; }
    if (/^!(l|low|3)$/.test(lw)) { out.priority = "Low"; take(i); continue; }
    if (lw === "*" || lw === "⭐") { out.starred = true; take(i); continue; }
    if (lw.startsWith("@") && lw.length > 1) { const p = S.db.profiles.find(p => p.full_name.toLowerCase().startsWith(lw.slice(1))); if (p) { out.assignee_id = p.id; take(i); continue; } }
    if (/^(every|each)$/.test(lw) && /^(day|weekday|week|month)$/.test(nx)) { out.repeat = { day: "daily", weekday: "weekdays", week: "weekly", month: "monthly" }[nx]; take(i, i + 1); continue; }
    if (lw === "daily") { out.repeat = "daily"; take(i); continue; }
    if (lw === "today" || lw === "tod" || lw === "tonight") { autoDay = false; out.due_date = dkey(today); if (lw === "tonight" && !out.due_time) out.due_time = "20:00"; take(i); continue; }
    if (lw === "tomorrow" || lw === "tmr" || lw === "tmrw") { out.due_date = dkey(addDays(today, 1)); take(i); continue; }
    if (lw === "day" && nx === "after" && lws[i + 2] === "tomorrow") { out.due_date = dkey(addDays(today, 2)); take(i, i + 1, i + 2); i += 2; continue; }
    if (/^(eod|cob|eob)$/.test(lw) || (/^(end|close)$/.test(lw) && nx === "of" && /^(day|business|today)$/.test(lws[i + 2] || ""))) { if (!out.due_date) out.due_date = dkey(today); if (!out.due_time) out.due_time = "17:00"; if (lw === "end" || lw === "close") { take(i, i + 1, i + 2); i += 2; } else take(i); continue; }
    if (lw === "eow" || (lw === "end" && nx === "of" && /^(the|this)?$/.test(lws[i + 2] === "week" ? "" : lws[i + 2]) && (lws[i + 2] === "week" || lws[i + 3] === "week"))) { let n = (5 - today.getDay() + 7) % 7; out.due_date = dkey(addDays(today, n)); if (!out.due_time) out.due_time = "17:00"; const k = lw === "eow" ? 1 : lws[i + 2] === "week" ? 3 : 4; for (let j = 0; j < k; j++) take(i + j); i += k - 1; continue; }
    if (lw === "eom" || (lw === "end" && nx === "of" && (lws[i + 2] === "month" || lws[i + 3] === "month"))) { out.due_date = dkey(new Date(today.getFullYear(), today.getMonth() + 1, 0)); const k = lw === "eom" ? 1 : lws[i + 2] === "month" ? 3 : 4; for (let j = 0; j < k; j++) take(i + j); i += k - 1; continue; }
    if (lw === "next" && nx === "month") { const d = new Date(today.getFullYear(), today.getMonth() + 1, 1); d.setDate(Math.min(today.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); out.due_date = dkey(d); take(i, i + 1); i++; continue; }
    if (lw === "nextweek" || (lw === "next" && nx === "week")) { out.due_date = dkey(addDays(today, 7)); take(i); if (lw === "next") take(i + 1); continue; }
    // how long it takes: "for 1 hour", "for 30 mins", "for 1.5 hours" (blocks that much time in Free time)
    if (lw === "for" && !out.estimate_min) {
      const mm = (nx || "").match(/^(\d{1,3}(?:\.\d)?)(mins?|minutes?|m|hrs?|hours?|h)$/), un = lws[i + 2] || "";
      let n = null, u = null, span = 0;
      if (mm) { n = +mm[1]; u = /^h/.test(mm[2]) ? 60 : 1; span = 2; }
      else if (/^(\d{1,3}(\.\d)?|an?|one|two|half)$/.test(nx) && /^(mins?|minutes?|hrs?|hours?)$/.test(un)) { n = { a: 1, an: 1, one: 1, two: 2, half: .5 }[nx] ?? +nx; u = /^h/.test(un) ? 60 : 1; span = 3; }
      else if (nx === "half" && un === "an" && lws[i + 3] === "hour") { n = 30; u = 1; span = 4; }
      if (n && u) { out.estimate_min = Math.round(n * u); for (let k = 0; k < span; k++) take(i + k); i += span - 1; continue; }
    }
    if (lw === "quick" && !out.estimate_min) out.estimate_min = 15;
    // relative: "after 2 minutes", "in 30 mins", "within 1 hour", "in 2 days", "after a week", "in half an hour", "2 hours later"
    {
      const UNIT = { min: 1, mins: 1, minute: 1, minutes: 1, m: 1, hr: 60, hrs: 60, hour: 60, hours: 60, h: 60, day: 1440, days: 1440, week: 10080, weeks: 10080 };
      const num = x => /^\d{1,4}$/.test(x) ? +x : { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30 }[x];
      let n = null, u = null, span = 0;
      if (/^(in|after|within)$/.test(lw)) {
        const o = nx === "the" && lws[i + 2] === "next" ? 2 : nx === "next" && /^\d|^(an?|one|two|three|five|ten)$/.test(lws[i + 2] || "") ? 1 : 0;
        if (o) { lws.splice(i + 1, o); words.splice(i + 1, o); }
        const nx2 = lws[i + 1] || "";
        if (nx2 === "half" && /^(an?|hour)$/.test(lws[i + 2] || "")) { n = 30; u = 1; span = lws[i + 2] === "hour" ? 3 : 4; }
        else { const mm = (nx2 || "").match(/^(\d{1,4})(mins?|minutes?|m|hrs?|hours?|h|days?|weeks?)$/); if (mm) { n = +mm[1]; u = UNIT[mm[2]]; span = 2; } else if (num(nx2) != null && UNIT[lws[i + 2]]) { n = num(nx2); u = UNIT[lws[i + 2]]; span = 3; } }
      } else if (num(lw) != null && UNIT[nx] && /^(later|from)$/.test(lws[i + 2] || "")) { n = num(lw); u = UNIT[nx]; span = lws[i + 2] === "from" && lws[i + 3] === "now" ? 4 : 3; }
      if (n != null && u) {
        const at = new Date(Date.now() + n * u * 60e3);
        out.due_date = dkey(at); if (u < 1440) out.due_time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
        for (let k = 0; k < span; k++) take(i + k); i += span - 1; continue;
      }
    }
    if (lw === "noon" || lw === "midday") { setTime(12, 0); take(i); continue; }
    if (/^lunch(time)?$/.test(lw) && (out.due_date || /^(before|by|at|after|until|around)$/.test(lws[i - 1] || "")) && !out.due_time) { setTime(12, 0); take(i); continue; }
    if (lw === "first" && nx === "thing" && !out.due_time) { setTime(9, 0); take(i); take(i + 1); i++; continue; }
    const part = { morning: 9, afternoon: 14, evening: 18 }[lw];
    if (part && (out.due_date || i > 0 && used.has(i - 1)) && !out.due_time) { setTime(part, 0); take(i); continue; }
    // times: 3pm, 3:30pm, 15:00, "3 pm"
    let tm = lw.match(/^(\d{1,2})(?:[:.](\d{2}))?(am|pm)$/);
    if (!tm && /^\d{1,2}([:.]\d{2})?$/.test(lw) && /^(am|pm|a\.m\.?|p\.m\.?)$/.test(nx)) { const [h, m] = lw.split(/[:.]/); tm = [lw, h, m, nx.startsWith("p") ? "pm" : "am"]; take(i + 1); }
    if (!tm) tm = lw.match(/^(\d{1,2}):(\d{2})$/) || (lws[i - 1] === "at" && lw.match(/^(\d{1,2})\.(\d{2})$/));
    if (!tm && /^\d{1,2}$/.test(lw) && +lw >= 1 && +lw <= 12 && (lws[i - 1] === "at" || (i > 0 && used.has(i - 1) && out.due_date && !out.due_time)) && monthIdx(nx) < 0 && !/^(min|mins|minutes?|hrs?|hours?|days?|weeks?|st|nd|rd|th)$/.test(nx)) { const h = +lw; tm = [lw, h <= 7 ? h + 12 : h, 0, ""]; }
    if (tm) { let h = +tm[1], m = +(tm[2] || 0); if (tm[3] === "pm" && h < 12) h += 12; if (tm[3] === "am" && h === 12) h = 0; if (setTime(h, m)) { take(i); continue; } }
    // weekdays: fri, friday, next friday
    const di = DOW.findIndex(d => lw === d || lw === d + "day" || (d === "tue" && (lw === "tuesday" || lw === "tues")) || (d === "wed" && lw === "wednesday") || (d === "thu" && (lw === "thursday" || lw === "thurs")) || (d === "sat" && lw === "saturday"));
    if (di >= 0) { let n = (di - today.getDay() + 7) % 7; if (n === 0) n = 7; out.due_date = dkey(addDays(today, n)); take(i); continue; }
    // dates: 25/11, 25-11, 25 nov, nov 25, 25th november
    let fy = lw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/); const iso = lw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/); if (iso) fy = [lw, iso[3], iso[2], iso[1]];
    if (fy) { const y = +fy[3] < 100 ? 2000 + +fy[3] : +fy[3], d = new Date(y, +fy[2] - 1, +fy[1]); if (d.getMonth() === +fy[2] - 1) { out.due_date = dkey(d); take(i); continue; } }
    const m = lw.match(/^(\d{1,2})[\/\-.](\d{1,2})$/);
    if (m) { const d = dateFromDM(+m[1], +m[2] - 1, today); if (d) { out.due_date = d; take(i); continue; } }
    const dn = lw.match(/^(\d{1,2})(st|nd|rd|th)?$/);
    if (dn && monthIdx(nx) >= 0) { const d = dateFromDM(+dn[1], monthIdx(nx), today); if (d) { out.due_date = withYear(d, lws[i + 2], i + 2); take(i, i + 1); continue; } }
    if (dn && (dn[2] || lws[i - 1] === "on") && +dn[1] >= 1 && +dn[1] <= 31 && !out.due_date) { let d = new Date(today.getFullYear(), today.getMonth(), +dn[1]); if (d.getDate() !== +dn[1] || d < parseKey(dkey(today))) { d = new Date(today.getFullYear(), today.getMonth() + 1, +dn[1]); } if (d.getDate() === +dn[1]) { out.due_date = dkey(d); take(i); continue; } }
    if (monthIdx(lw) >= 0) { const d2 = nx.match(/^(\d{1,2})(st|nd|rd|th)?$/); if (d2) { const d = dateFromDM(+d2[1], monthIdx(lw), today); if (d) { out.due_date = withYear(d, lws[i + 2], i + 2); take(i, i + 1); continue; } } }
  }
  // a deadline ("before noon", "by 3pm", "by EOD") gets a heads-up an hour early, unless a reminder was asked for explicitly
  if (out.due_time && out.remind_before == null && /\b(before|by|until|till|no later than)\s+(noon|midday|lunch\w*|eod|cob|eob|end of|close of|tonight|\d{1,2}([:.]\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?\b)/i.test(text)) out.remind_before = 60;
  // a time with no day that has already passed today ("at 9" said at 11 pm) means tomorrow
  if (autoDay && out.due_date === dkey(today) && out.due_time) { const [h, m] = out.due_time.split(":").map(Number); if (h * 60 + m <= today.getHours() * 60 + today.getMinutes()) out.due_date = dkey(addDays(today, 1)); }
  // a repeat tied to a day with no date given: start on its next occurrence ("rent every month on 25th")
  if (out.repeat && (!out.due_date || autoDay) && /^(monthly:|weekly:|weekdays)/.test(out.repeat)) { const d0 = E.nextRepeat(out.repeat, today, true); if (autoDay && dkey(d0) === dkey(today) && out.due_time) { const [h, m] = out.due_time.split(":").map(Number); if (h * 60 + m <= today.getHours() * 60 + today.getMinutes()) { out.due_date = dkey(E.nextRepeat(out.repeat, today)); } else out.due_date = dkey(d0); } else out.due_date = dkey(d0); autoDay = false; }
  // drop little linking words that only introduced a date or time ("on", "at", "by"...)
  const keep = words.filter((w, i) => { if (used.has(i)) return false; if (FILLER.has(lws[i])) { let j = i + 1; while (j < words.length && FILLER.has(lws[j]) && !used.has(j)) j++; if (j >= words.length || used.has(j)) return false; } return true; });
  // tidy the title: drop "remind me ... regarding", "about", leftover "priority", and similar wrappers
  const LEAD = /^(please|pls|kindly|remind|reminder|reminders|reminder:|me|to|about|abt|for|of|re|re:|reg|set|a|an|alert|the|at|on|that|i|need|have|has)$/i;
  const REG = /^r[ae]{1,2}g\w{0,6}d(ing|in|ng|g)?:?$/i;  // regarding, regardin, ragerdin, regrading…
  let tw = keep.slice();
  if (out.remind_before === 0 || REG.test(tw[0] || "")) { while (tw.length && (LEAD.test(tw[0]) || REG.test(tw[0]))) tw.shift(); if (!tw.length) tw = ["Reminder"]; }
  tw = tw.filter((w, i) => !(/^(priority|prio)$/i.test(w)));
  out.title = tw.join(" ").replace(/^[\s,;:-]+|[\s,;:-]+$/g, "");
  if (out.title) out.title = out.title.charAt(0).toUpperCase() + out.title.slice(1);
  return out;
}

/* Smart reader: decides whether a sentence is a NEW task or an UPDATE to an existing one.
   "mark payroll report done", "salary sheet waiting for approval from finance",
   "move visa renewal to thursday 3pm", "payroll: sent to bank, follow up tomorrow" */
const STOP = new Set(["the", "a", "an", "and", "or", "to", "for", "of", "on", "at", "by", "in", "with", "my", "is", "it", "its", "this", "that", "task", "please", "now", "be", "has", "have", "was", "are", "from", "as"]);
const STATUS_RX = [
  ["done", /\b(mark(ed)? (as )?done|done|completed?|finished|closed|resolved|sorted|submitted|delivered|paid|approved)\b/],
  ["wait", /\b(waiting|on hold|pending|blocked|awaiting|stuck|hold)\b/],
  ["active", /\b(in progress|started|starting|working on|ongoing|underway|doing)\b/],
  ["todo", /\b(reopen(ed)?|not started|back to (to ?do|todo))\b/]
];
const UPDATE_VERB = /^(mark|set|move|update|change|reschedule|postpone|push|shift|complete|finish|close|start|reopen|status)\b/;
const words3 = s => s.toLowerCase().replace(/[^a-z0-9؀-ۿ\s]/g, " ").split(/\s+/).filter(w => w.length > 1 && !STOP.has(w));
function stageFor(t, kind) {
  const st = E.stagesOf(t);
  if (kind === "done") return E.doneStage(E.workflowOf(t));
  if (kind === "todo") return st[0].key;
  if (kind === "wait") return (st.find(s => /wait|hold|block|pend|review|approv/i.test(s.name) && s.type !== "done") || st.find(s => s.type === "active") || st[0]).key;
  return (st.find(s => s.type === "active") || st[0]).key;
}
function parseIntent(text) {
  const raw = text.trim(); if (!raw || raw.startsWith("+")) return null;
  const low = raw.toLowerCase();
  const vm = low.match(UPDATE_VERB), verb = !!vm;
  const kind = STATUS_RX.find(([, rx]) => rx.test(low))?.[0] || ({ complete: "done", finish: "done", close: "done", start: "active", reopen: "todo" }[vm?.[1]]) || null;
  const q = parseQuick(raw);
  const moving = verb && (q.due_date || q.due_time);
  if (!kind && !verb && !/[:–—]| - /.test(raw)) return null;
  // find the existing task the sentence talks about
  const sw = new Set(words3(raw));
  let best = null;
  for (const t of S.db.tasks) {
    const tw = [...new Set(words3(t.title))]; if (!tw.length) continue;
    const hit = tw.filter(w => sw.has(w) || [...sw].some(x => x.length > 4 && (x.startsWith(w) || w.startsWith(x)))).length;
    if (!hit) continue;
    const score = hit / tw.length + (E.isDone(t) ? -0.2 : 0) + (t.parent_id ? -0.05 : 0);
    if ((score >= 0.6 || hit >= 2) && (!best || score > best.score || (score === best.score && (hit > best.hit || (hit === best.hit && (t.updated_at || t.created_at || "") > (best.t.updated_at || best.t.created_at || "")))))) best = { t, score, hit };
  }
  if (!best) return null;
  if (!kind && !moving && !/[:–—]| - /.test(raw)) return null;
  const t = best.t;
  // the note: after ":" / " - ", or from the status phrase on (for waiting / in-progress updates)
  let note = "";
  const sep = raw.match(/[:–—]\s*(.+)$|\s-\s(.+)$/);
  if (sep) note = (sep[1] || sep[2]).trim();
  else if (kind === "wait" || kind === "active") { const m = low.match(STATUS_RX.find(([k]) => k === kind)[1]); if (m) note = raw.slice(m.index); }
  if (note) { const nq = parseQuick(note); if (nq.title) note = nq.title; note = note.charAt(0).toUpperCase() + note.slice(1); }
  const stage = kind ? stageFor(t, kind) : undefined;
  return { type: "update", task: t, stage, note, due_date: q.due_date || undefined, due_time: q.due_time || undefined };
}

/* Smart status update: "collect docs done, next is send to HR, remind me thursday 10am"
   -> ticks the matching step, adds/sets the next step, moves the task's date/time and sets the popup. */
const DONE_RX = /\b(done|completed?|finished|over|submitted|sent|received|collected|signed|approved|cleared|paid|uploaded|closed|ok)\b/i;
function analyzeUpdate(t, text) {
  const res = { note: "", spell: [], doneSteps: [], next: null, due_date: null, due_time: null };
  if (!text.trim()) return res;
  const sp = spellFix(text); res.spell = sp.changes; const fixed = sp.text; res.note = fixed.trim(); res.note = res.note.charAt(0).toUpperCase() + res.note.slice(1);
  const q = parseQuick(fixed); if (q.due_date) res.due_date = q.due_date; if (q.due_time) res.due_time = q.due_time;
  const steps = E.descendants(t.id).filter(x => !E.isDone(x));
  const bestStep = phrase => { const pw = new Set(words3(phrase)); let best = null; for (const st of steps) { const tw = [...new Set(words3(st.title))]; if (!tw.length) continue; const hit = tw.filter(w => pw.has(w) || [...pw].some(x => x.length > 4 && (x.startsWith(w) || w.startsWith(x)))).length; const sc = hit / tw.length; if (hit && (sc >= 0.5 || hit >= 2) && (!best || sc > best.sc)) best = { st, sc }; } return best?.st || null; };
  // split "A done, next is B, remind me ..." into parts
  const nextM = fixed.match(/\bnext(?:\s+step)?\s*(?:is|will be|would be|to|:|-|–|=)?\s+(.+)$/i);
  const before = nextM ? fixed.slice(0, nextM.index) : fixed;
  before.split(/[,.;]|\band\b|\bthen\b/i).forEach(seg => { if (!DONE_RX.test(seg)) return; const st = bestStep(seg); if (st && !res.doneSteps.includes(st)) res.doneSteps.push(st); });
  if (nextM) {
    let phrase = nextM[1].split(/\b(remind(er)?|alert|follow ?up on|(?:in|after|within) (?=\d|an? |half|one|two|three|five|ten)|\d+ ?(?:mins?|minutes?|hrs?|hours?) later|on (?=\d|mon|tue|wed|thu|fri|sat|sun|tomorrow|today|next))\b/i)[0];
    phrase = parseQuick(phrase).title.replace(/^(to|is|the|step)\s+/i, "").replace(/[\s,;:.-]+$/, "");
    if (phrase && phrase.length > 1) { const st = bestStep(phrase); res.next = st ? { step: st } : { title: phrase.charAt(0).toUpperCase() + phrase.slice(1) }; }
  }
  return res;
}
function updatePreview(t) {
  const host = $("#upd-preview"), ta = $("#upd-text"); if (!host || !ta) return;
  const a = analyzeUpdate(t, ta.value);
  // fill the date/time boxes from the sentence, unless the person set them by hand
  const dEl = $("#upd-date"), tEl = $("#upd-time");
  if (a.due_date && dEl && !dEl.dataset.manual) dEl.value = a.due_date;
  if (a.due_time && tEl && !tEl.dataset.manual) tEl.value = a.due_time;
  const bits = [];
  a.doneSteps.forEach(st => bits.push(`<span class="chip done-chip">✓ ${esc(st.title)}</span>`));
  if (a.next) bits.push(`<span class="chip next-chip">➜ Next: ${esc(a.next.step ? a.next.step.title : a.next.title)}${a.next.step ? "" : " (new step)"}</span>`);
  if (a.due_date || a.due_time) bits.push(`<span class="chip today">🔔 ${esc(dueLabel({ due_date: a.due_date || dEl?.value || dkey(), due_time: a.due_time || tEl?.value || null }))}</span>`);
  if (a.spell.length) bits.push(spellNote(a.spell));
  host.innerHTML = bits.length ? `<span class="muted" style="font-size:12px;font-weight:700">Will do:</span>${bits.join("")}` : "";
}

/* ================= Feedback: toast, confetti, ripple, count-up ================= */
let toastTimer, undoFn = null;
function toast(msg, undo) {
  if (!msg) return;
  $("#toast-msg").textContent = msg; undoFn = undo || null;
  $("#toast-undo").style.display = undo ? "" : "none";
  $("#toast").classList.add("on"); clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("on"), 4200);
}
$("#toast-undo").addEventListener("click", () => { undoFn && undoFn(); undoFn = null; $("#toast").classList.remove("on"); });
onError(e => toast(e?.message?.includes("Failed to fetch") ? "You're offline. That change wasn't saved." : `Couldn't save: ${e?.message || "unknown error"}`));

const cv = $("#confetti"), cx = cv.getContext("2d"); let parts = [], raf = null;
function burst(x, y, n = 26) {
  if (reduced) return;
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; cx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  const cols = ["#0E7A74", "#E39B2D", "#2E9B5B", "#3B6FD4", "#E2557A"];
  for (let i = 0; i < n; i++) parts.push({ x, y, vx: (Math.random() - .5) * 9, vy: -Math.random() * 8 - 2, r: Math.random() * 4 + 3, c: cols[i % 5], a: 1, rot: Math.random() * 6 });
  if (!raf) raf = requestAnimationFrame(tick);
}
function tick() {
  cx.clearRect(0, 0, innerWidth, innerHeight);
  parts.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .32; p.a -= .018; p.rot += .2; cx.save(); cx.globalAlpha = Math.max(0, p.a); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.fillStyle = p.c; cx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 1.6); cx.restore(); });
  parts = parts.filter(p => p.a > 0);
  raf = parts.length ? requestAnimationFrame(tick) : (cx.clearRect(0, 0, innerWidth, innerHeight), null);
}
document.addEventListener("pointerdown", e => {
  const b = e.target.closest(".btn,.fab,.ai-btn"); if (!b || reduced) return;
  const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height); const sp = document.createElement("span");
  sp.className = "ripple"; sp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
  b.appendChild(sp); setTimeout(() => sp.remove(), 650);
});
function countUp(el, to, fmt, animate) {
  fmt = fmt || (v => nf.format(v));
  if (!animate || reduced) { el.textContent = fmt(to); return; }
  const start = performance.now();
  const step = now => { const p = Math.min(1, (now - start) / 900); el.textContent = fmt(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

/* Theme */
const THEMES = ["auto", "light", "dark"];
let theme = "auto"; try { theme = localStorage.getItem("tb.theme") || "auto"; } catch (e) {}
const applyTheme = t => { if (t === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", t); };
applyTheme(theme);
function cycleTheme() { theme = THEMES[(THEMES.indexOf(theme) + 1) % 3]; applyTheme(theme); try { localStorage.setItem("tb.theme", theme); } catch (e) {} lookChanged(); toast(`Theme: ${theme === "auto" ? "matches your device" : theme}`); }

/* ================= Icons ================= */
const ic = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const I = {
  today: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  plan: ic('<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M7.5 13h3M7.5 17h6"/>'),
  tasks: ic('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>'),
  routine: ic('<path d="M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z"/><path d="M12 7v5l3 2"/>'),
  money: ic('<rect x="2" y="6" width="20" height="13" rx="3"/><path d="M2 10h20M6 15h3"/>'),
  focus: ic('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>'),
  team: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 0 1 5.5 5"/>'),
  flow: ic('<rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="15" y="15" width="6" height="6" rx="1.5"/><path d="M6 9v4a3 3 0 0 0 3 3h6"/>'),
  bolt: ic('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  send: ic('<path d="M4 12 20 4l-6 16-3-7z"/><path d="m11 13 9-9"/>'),
  chat: ic('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/>'),
  bell: ic('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  gear: ic('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  more: ic('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  search: ic('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'),
  moon: ic('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'),
  check: `<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.3L12 17.1 6.3 20.2l1.2-6.3L2.8 9.5l6.4-.8z"/></svg>`,
  chev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>`,
  left: ic('<path d="M15 18l-6-6 6-6"/>'), right: ic('<path d="M9 18l6-6-6-6"/>'),
  repeat: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>`
};

/* ================= Shell ================= */
const NAV = [
  ["today", "Today", I.today], ["plan", "Planner", I.plan], ["tasks", "Tasks", I.tasks], ["routine", "Routine", I.routine],
  ["money", "Money", I.money], ["focus", "Focus", I.focus], ["team", "Team & updates", I.team], ["chat", "Team chat", I.chat], ["workflows", "Workflows", I.flow],
  ["automations", "Automations", I.bolt], ["inbox", "Notifications", I.bell], ["more", "More", I.more], ["settings", "Settings", I.gear]
];
/* customisable menu: every section can go in the side menu; the phone bar has 3 slots + More */
const SECTIONS = { guide: ["📘", "Guide"], dates: ["🎂", "Important dates"], review: ["🧭", "Weekly review"], meeting: ["📝", "Meeting notes"], trip: ["✈️", "Trip planner"], travel: ["🕰️", "Time travel"], wall: ["📺", "Wall display"],
  funds: ["🤝", "Funds"], lists: ["🛒", "Lists"], approvals: ["✅", "Approvals"], report: ["📈", "Weekly report"], timeline: ["📅", "Timeline"], insights: ["📊", "Insights"], mynotes: ["🗒️", "Notes"], notes: ["🔐", "Private notes"],
  health: ["💧", "Health"], bills: ["🧾", "Bills"], goals: ["🎯", "Savings goals"], split: ["➗", "Split costs"], activity: ["🧾", "Activity log"], admin: ["🛡️", "Admin"] };
const SECTION_IC = {health: ic('<path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>'), guide: ic('<path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M8 7h8"/>'), dates: ic('<path d="M4 21h16M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7"/><path d="M5 16.5c2.3 1.5 4.7 1.5 7 0s4.7-1.5 7 0M12 12V8"/><path d="M12 5.2c.8-.9.8-1.8 0-2.7-.8.9-.8 1.8 0 2.7z"/>'), review: ic('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'), meeting: ic('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 11h6M9 15h6"/>'), trip: ic('<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>'), travel: ic('<path d="M3 12a9 9 0 1 0 2.6-6.4L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'), wall: ic('<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>'), funds: ic('<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5"/><circle cx="16.5" cy="14" r="1.2"/>'), lists: ic('<circle cx="9" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/><path d="M2 3h3l2.6 12.2a1.5 1.5 0 0 0 1.5 1.2h8.8a1.5 1.5 0 0 0 1.5-1.1L21 8H6"/>'), approvals: ic('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>'), report: ic('<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>'), timeline: ic('<path d="M4 6h9M8 12h12M6 18h8"/><path d="M3 3v18"/>'), insights: ic('<path d="M3 21h18M6 17v-6M11 17V5M16 17v-9M21 17v-3"/>'), mynotes: ic('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>'), notes: ic('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'), bills: ic('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>'), goals: ic('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'), split: ic('<circle cx="12" cy="5.5" r="1.4"/><circle cx="12" cy="18.5" r="1.4"/><path d="M5 12h14"/>'), activity: ic('<path d="M3 12h4l3-8 4 16 3-8h4"/>'), admin: ic('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M12 8v4M12 15.5v.01"/>')};
const NAV_DEF = ["today", "plan", "tasks", "routine", "health", "money", "focus", "_team", "team", "chat", "workflows", "automations", "inbox", "more", "settings"], TABS_DEF = ["today", "plan", "tasks"];
const navItem = k => { const n = NAV.find(x => x[0] === k); if (n) return { k, label: n[1], icon: n[2] }; const x = SECTIONS[k]; return x ? { k, label: x[1], icon: SECTION_IC[k] || `<span class="nav-emo">${x[0]}</span>` } : null; };
const navList = () => { const L0 = look(); let a = Array.isArray(L0.nav) && L0.nav.length ? L0.nav.filter(k => k === "_team" || navItem(k)) : NAV_DEF.slice(); if (!U.isAdmin) a = a.filter(k => k !== "admin"); for (const k of ["more", "settings"]) if (!a.includes(k)) a.push(k); return a; };
const tabList = () => { const t = look().tabs; return Array.isArray(t) && t.length === 3 && t.every(k => navItem(k) && k !== "more") ? t : TABS_DEF; };
const shortLabel = { plan: "Plan", team: "Team", chat: "Chat", automations: "Rules", workflows: "Flows", mynotes: "Notes", notes: "Private", approvals: "Approve", insights: "Insights", timeline: "Timeline", activity: "Activity", settings: "Settings", trip: "Trips", dates: "Dates", review: "Review", meeting: "Meeting", travel: "Travel", wall: "Wall", report: "Report", goals: "Goals", split: "Split" };
function menuCard() {
  const nav = navList(), tabs = tabList(), all = ["today", "plan", "tasks", "routine", "money", "focus", "team", "chat", "workflows", "automations", "inbox", ...Object.keys(SECTIONS).filter(k => k !== "admin" || U.isAdmin)];
  const opts = sel => all.filter(k => k !== "settings").map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(navItem(k).label)}</option>`).join("");
  return `<div class="card" id="menu-card"><div class="card-h"><h2>🧭 Menu</h2><button class="link" data-action="x-nav-reset">Reset</button></div>
    <p class="muted" style="margin:-4px 0 10px;font-size:13.5px">Choose what shows in the side menu (computer and tablet) and in the bottom bar (phone). Everything else stays under More.</p>
    <span class="lab">Side menu</span>
    <div class="nav-ed">${nav.map((k, i) => { if (k === "_team") return `<div class="nav-row sep"><span>— Team section —</span><span class="grow"></span><button class="ib" data-action="x-nav-mv" data-v="${i}" data-d="-1" aria-label="Move up">↑</button><button class="ib" data-action="x-nav-mv" data-v="${i}" data-d="1" aria-label="Move down">↓</button><button class="ib" data-action="x-nav-rm" data-v="${i}" aria-label="Remove divider">✕</button></div>`;
      const it = navItem(k), fixed = k === "more" || k === "settings"; return `<div class="nav-row"><span class="nav-ic">${it.icon}</span><span class="grow">${esc(it.label)}</span><button class="ib" data-action="x-nav-mv" data-v="${i}" data-d="-1" aria-label="Move ${esc(it.label)} up">↑</button><button class="ib" data-action="x-nav-mv" data-v="${i}" data-d="1" aria-label="Move ${esc(it.label)} down">↓</button>${fixed ? `<span class="ib" title="Always shown">🔒</span>` : `<button class="ib" data-action="x-nav-rm" data-v="${i}" aria-label="Remove ${esc(it.label)}">✕</button>`}</div>`; }).join("")}</div>
    ${all.some(k => !nav.includes(k)) ? `<span class="lab" style="margin-top:12px;display:block">Add to side menu</span><div class="nav-add">${all.filter(k => !nav.includes(k)).map(k => { const it = navItem(k); return `<button class="chip" data-action="x-nav-add" data-v="${k}">+ ${esc(it.label)}</button>`; }).join("")}${nav.includes("_team") ? "" : `<button class="chip" data-action="x-nav-add" data-v="_team">+ Divider</button>`}</div>` : ""}
    <span class="lab" style="margin-top:14px;display:block">Phone bottom bar</span>
    <div class="tab-slots"><select class="inp" data-tabslot="0" aria-label="First button">${opts(tabs[0])}</select><select class="inp" data-tabslot="1" aria-label="Second button">${opts(tabs[1])}</select><span class="tab-fab">＋</span><select class="inp" data-tabslot="2" aria-label="Third button">${opts(tabs[2])}</select><span class="tab-more">More</span></div>
  </div>`;
}
function navChanged(patch) { lsSet("tb.look", { ...look(), ...patch }); lookChanged(); shell(); renderChrome(); render(); setTimeout(() => $("#menu-card")?.scrollIntoView({ block: "nearest" }), 30); }
document.addEventListener("change", e => { const sl = e.target?.dataset?.tabslot; if (sl == null) return; const t = tabList().slice(); t[+sl] = e.target.value; navChanged({ tabs: t }); });
const unread = () => S.db.notifications.filter(n => !n.read && (!n.workspace_id || S.db.workspaces.some(w => w.id === n.workspace_id))).length;

function shell() {
  $("#root").innerHTML = `
  <div class="app">
    <nav class="rail" aria-label="Sections">
      <div class="brand"><img src="icons/logo-mark.png" alt="" class="brand-img" width="34" height="34"><span class="lbl">Tasker<b>Bay</b></span></div>
      <button class="fab-wide" data-action="add">${I.plus}<span class="lbl">New</span></button>
      ${navList().map(k => { if (k === "_team") return `<div class="sec">Team</div>`; const it = navItem(k); return `<button class="tab" data-go="${k}" title="${esc(it.label)}">${it.icon}<span class="lbl">${esc(it.label)}</span>${k === "inbox" ? `<span class="badge" id="rail-badge" hidden></span>` : k === "chat" ? `<span class="badge" id="chat-badge" hidden></span>` : ""}</button>`; }).join("")}
      <button class="nav-edit" data-action="x-nav-edit">✎ Customise menu</button>

    </nav>
    <main>
      <div class="topbar">
        <button class="ws-btn" data-action="ws-switch" aria-label="Switch workspace"><span class="ic" id="ws-ic"></span><span class="n" id="ws-name"></span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M6 9l6 6 6-6"/></svg></button>
        <nav class="toptabs" aria-label="Sections"><img src="icons/logo-mark.png" alt="" class="tt-logo" width="30" height="30">${navList().filter(k => k !== "_team").map(k => { const it = navItem(k); return `<button class="tab" data-go="${k}">${esc(shortLabel[k] || it.label)}</button>`; }).join("")}</nav><button class="tt-new" data-action="add" aria-label="New task">${I.plus}</button>
        <div class="top-actions">
          ${S.mode === "claude" ? `<div class="sync" id="sync"><i></i><span>Synced</span></div>` : S.mode === "demo" ? `<span class="demo-tag" title="Data stays in this browser">${api.isClean?.() ? "This device" : "Demo"}</span>` : `<div class="sync" id="sync"><i></i><span>Synced</span></div>`}
          <button class="icon-btn ask-top" data-action="x-ask" aria-label="Ask KAI" title="Ask KAI, your assistant">🎙️</button>
          <button class="icon-btn" data-action="palette" aria-label="Search and commands">${I.search}</button>
          <button class="icon-btn bell" data-go="inbox" aria-label="Inbox">${I.bell}<span class="dot" id="bell-dot" hidden></span></button>
          <button class="icon-btn" data-action="theme" aria-label="Switch theme">${I.moon}</button>
        </div>
      </div>
      <div id="banner"></div>
      <section class="view on" id="view" aria-live="polite"></section>
    </main>
  </div>
  <nav class="tabbar" aria-label="Sections">
    ${tabList().slice(0, 2).map(k => { const it = navItem(k); return `<button class="tab" data-go="${k}">${it.icon}${esc(shortLabel[k] || it.label)}</button>`; }).join("")}
    <button class="fab" data-action="add" aria-label="Add">${I.plus}</button>
    ${tabList().slice(2).map(k => { const it = navItem(k); return `<button class="tab" data-go="${k}">${it.icon}${esc(shortLabel[k] || it.label)}</button>`; }).join("")}
    <button class="tab" data-go="more">${I.more}More<span class="badge" id="more-badge" hidden></span></button>
  </nav>`;
}
function ttEdges(nav) { nav = nav || $(".toptabs"); if (!nav) return; const ov = nav.scrollWidth > nav.clientWidth + 4; nav.classList.toggle("fl", ov && nav.scrollLeft > 4); nav.classList.toggle("fr", ov && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4); }
document.addEventListener("scroll", e => { if (e.target?.classList?.contains("toptabs")) ttEdges(e.target); }, true);
function ttIndicator() {
  const nav = $(".toptabs"); if (!nav || !nav.offsetParent) return; let ind = $(".tt-ind", nav); if (!ind) { ind = document.createElement("i"); ind.className = "tt-ind"; nav.prepend(ind); }
  const on = $(".tab.on", nav); if (!on) { ind.style.opacity = 0; return; }
  ind.style.opacity = 1; ind.style.width = on.offsetWidth + "px"; ind.style.transform = `translateX(${on.offsetLeft}px)`;
  if (nav.scrollWidth > nav.clientWidth + 4) { const l = on.offsetLeft, r = l + on.offsetWidth; if (l < nav.scrollLeft + 40 || r > nav.scrollLeft + nav.clientWidth - 40) nav.scrollTo({ left: l - nav.clientWidth / 2 + on.offsetWidth / 2, behavior: "smooth" }); }
  ttEdges(nav);
  if (!ttIndicator.done) { ttIndicator.done = true; ind.style.transition = "none"; requestAnimationFrame(() => { ind.style.transition = ""; }); }
}
addEventListener("resize", () => { clearTimeout(ttIndicator.t); ttIndicator.t = setTimeout(ttIndicator, 120); });
const motionOk = () => look().fx !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
function premiumMotion(v) {
  if (!motionOk()) return;
  $$(".card, .ap-hello, .ap-qc, .ap-tile, .ws-day, .note-card, .h-meal", v).forEach((c, i) => { c.style.setProperty("--i", Math.min(i, 14)); c.classList.add("pm-in"); setTimeout(() => c.classList.remove("pm-in"), 1400); });
  $$(".num, .h-ringtxt b, .h-tiles b", v).forEach(el => { if (el.children.length) return; const txt = el.textContent, m = txt.match(/^(\D*)([\d,]*\.?\d+)(.*)$/); if (!m) return; const end = parseFloat(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] || "").length, comma = m[2].includes(","); if (!(end > 0)) return; const t0 = performance.now(), d = 700;
    const step = t => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3), val = end * e; el.textContent = m[1] + (comma ? Math.round(val).toLocaleString() : val.toFixed(dec)) + m[3]; if (k < 1) requestAnimationFrame(step); else el.textContent = txt; }; requestAnimationFrame(step); });
  $$("svg circle[stroke-dashoffset]", v).forEach(c => { const off = c.getAttribute("stroke-dashoffset"), arr = c.getAttribute("stroke-dasharray"); if (!arr) return; c.style.transition = "none"; c.style.strokeDashoffset = arr; requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transition = "stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)"; c.style.strokeDashoffset = off; })); });
  $$(".ar-bar i, .sd-bar em, .ap-day i", v).forEach(b => { const w = b.style.width; b.style.transition = "none"; b.style.width = "0"; requestAnimationFrame(() => requestAnimationFrame(() => { b.style.transition = "width .9s cubic-bezier(.2,.8,.2,1)"; b.style.width = w; })); });
}
function renderChrome() {
  const w = ws();
  $("#ws-ic").textContent = w?.icon || "🏠"; $("#ws-name").textContent = w?.name || "Workspace";
  const n = unread();
  ["#rail-badge", "#more-badge"].forEach(s => { const b = $(s); if (b) { b.hidden = !n; b.textContent = n; } });
  const d = $("#bell-dot"); if (d) d.hidden = !n && !alertCount();
  { const c = chatUnreadAll(), b = $("#chat-badge"); if (b) { b.hidden = !c; b.textContent = c; } try { const t = n + c; if (navigator.setAppBadge) t ? navigator.setAppBadge(t) : navigator.clearAppBadge(); } catch (e) {} }
  const sy = $("#sync"); if (sy) { sy.className = "sync " + (S.online ? "cloud" : "local"); $("span", sy).textContent = S.online ? "Synced" : "Reconnecting"; }
  const moreViews = ["more", "mynotes", "trip", "guide", "travel", "bills", "goals", "split", "dates", "review", "meeting", "lists", "approvals", "report", "timeline", "insights", "notes", "activity", "admin", "routine", "money", "funds", "focus", "team", "chat", "workflows", "automations", "inbox", "settings"];
  $$("[data-go]").forEach(b => { if (!b.classList.contains("tab")) return; const k = b.dataset.go; b.classList.toggle("on", k === U.view || (k === "more" && moreViews.includes(U.view) && b.closest(".tabbar"))); });
  ttIndicator();
  $("#banner").innerHTML = S.mode !== "demo" ? "" : api.isClean?.() ? (U.view === "settings" ? `<div class="banner"><span>💾</span><span><b>Saved on this device only.</b> Sync between phone and computer switches on once your TaskerBay account server is connected. Use <b>Copy all my data</b> below as a backup.</span></div>` : "") : `<div class="banner"><span>🧪</span><span><b>Demo mode</b> with sample data. To start your own planner, go to Settings → <b>Start my own planner</b>.</span></div>`;
}

/* ================= Routing & render ================= */
const VIEWS = { health: vHealth, mynotes: vMyNotes, trip: vTrip, travel: vTravel, wall: vWall, bills: vBills, goals: vGoals, split: vSplit, dates: vDates, review: vReview, meeting: vMeeting, guide: vGuide, chat: vChat, today: vToday, plan: vPlan, tasks: vTasks, routine: vRoutine, money: vMoney, funds: vFunds, lists: vLists, approvals: vApprovals, timeline: vTimeline, insights: vInsights, notes: vNotesView, report: vReport, activity: vActivity, admin: vAdmin, focus: vFocus, team: vTeam, workflows: vWorkflows, automations: vAutomations, inbox: vInbox, settings: vSettings, more: vMore };
const SIDE = { tasks: tasksSide, mynotes: notesSide };
function sideRing(done, tot, lab) { const R = 46, C = 2 * Math.PI * R, pc = tot ? done / tot : 0; return `<div class="sd-ring"><svg viewBox="0 0 110 110" width="110" height="110"><circle cx="55" cy="55" r="${R}" fill="none" stroke="currentColor" stroke-opacity=".1" stroke-width="9"/><circle class="rg" cx="55" cy="55" r="${R}" fill="none" stroke="url(#sdg)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pc)}" transform="rotate(-90 55 55)"/><defs><linearGradient id="sdg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2B45A"/><stop offset="1" stop-color="#E8833A"/></linearGradient></defs></svg><div><b class="num">${Math.round(pc * 100)}%</b><small>${esc(lab)}</small></div></div>`; }
function tasksSide() {
  const mine = t => !t.assignee_id || t.assignee_id === me(), tk = dkey(), top = S.db.tasks.filter(t => !t.parent_id && mine(t));
  const open = top.filter(t => !E.isDone(t)), today = top.filter(t => t.due_date === tk || (t.completed_at && dkey(new Date(t.completed_at)) === tk)), od = open.filter(t => E.dueStatus(t) === "overdue");
  const wk = addDays(new Date(), -6); wk.setHours(0, 0, 0, 0); const doneWk = top.filter(t => t.completed_at && new Date(t.completed_at) >= wk).length;
  const areas = {}; for (const t of open) areas[t.area || "Other"] = (areas[t.area || "Other"] || 0) + 1; const amax = Math.max(1, ...Object.values(areas));
  const cols = ["#E8833A", "#7E9C6A", "#D9708C", "#4C7BD9", "#8B6FD6"];
  const next = open.filter(t => t.due_date && t.due_date > tk).sort((a, b) => (a.due_date + (a.due_time || "")).localeCompare(b.due_date + (b.due_time || ""))).slice(0, 5);
  return `<section class="card sd-card"><div class="card-h"><h2>Today</h2><span class="sub">${esc(new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" }))}</span></div>
    ${sideRing(today.filter(E.isDone).length, today.length, `${today.filter(E.isDone).length} of ${today.length} done`)}
    <div class="sd-stats"><div><b class="num">${open.length}</b><small>Open</small></div><div class="${od.length ? "warn" : ""}"><b class="num">${od.length}</b><small>Overdue</small></div><div><b class="num">${doneWk}</b><small>Done this week</small></div></div></section>
  <section class="card sd-card"><div class="card-h"><h2>By area</h2><span class="sub">open</span></div>${Object.keys(areas).length ? Object.entries(areas).sort((a, b) => b[1] - a[1]).map(([a, n], i) => `<button class="sd-bar" data-action="area" data-v="${esc(a)}"><span>${esc(a)}</span><b class="num">${n}</b><i><em style="width:${Math.round(n / amax * 100)}%;background:${cols[i % cols.length]}"></em></i></button>`).join("") : `<p class="muted" style="margin:0">Nothing open. 🎉</p>`}</section>
  <section class="card sd-card"><div class="card-h"><h2>Coming next</h2></div>${next.length ? next.map(t => `<button class="sd-next" data-action="open-task" data-id="${t.id}"><span class="dd"><small>${esc(parseKey(t.due_date).toLocaleDateString("en-GB", { month: "short" }).toUpperCase())}</small><b>${parseKey(t.due_date).getDate()}</b></span><span><b>${esc(t.title)}</b><small>${t.due_time ? esc(fmtTime(t.due_time)) + " · " : ""}${esc(t.area || "")}</small></span></button>`).join("") : `<p class="muted" style="margin:0">No upcoming deadlines.</p>`}</section>
  ${miniCalCard()}`;
}
function notesSide() {
  const ns = (S.db.notes || []).filter(n => !n.archived), tags = {}; for (const n of ns) for (const t of n.tags || []) tags[t] = (tags[t] || 0) + 1;
  let ck = 0, dn = 0; for (const n of ns) { const m = n.body.match(/^\s*[-*]\s\[( |x|X)\]/gm) || []; ck += m.length; dn += m.filter(x => /\[(x|X)\]/.test(x)).length; }
  const recent = ns.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5);
  return `<section class="card sd-card"><div class="card-h"><h2>Quick note</h2></div><form data-form="x-qnote" class="sd-qn"><textarea id="qn-in" rows="4" placeholder="Jot something down… Use “- [ ]” for a checklist."></textarea><button class="btn sm" type="submit">${I.plus}Save note</button></form></section>
  <section class="card sd-card"><div class="card-h"><h2>Overview</h2></div><div class="sd-stats"><div><b class="num">${ns.length}</b><small>Notes</small></div><div><b class="num">${ns.filter(n => n.pinned).length}</b><small>Pinned</small></div><div><b class="num">${dn}/${ck}</b><small>Ticked</small></div></div></section>
  ${Object.keys(tags).length ? `<section class="card sd-card"><div class="card-h"><h2>Tags</h2></div><div class="sd-tags">${Object.entries(tags).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<button class="chip ${U.noteTag === t ? "on" : ""}" data-action="x-note-tag" data-v="${esc(t)}">#${esc(t)} <small>${n}</small></button>`).join("")}</div></section>` : ""}
  ${recent.length ? `<section class="card sd-card"><div class="card-h"><h2>Recently edited</h2></div>${recent.map(n => `<button class="sd-next" data-action="x-note-open" data-id="${n.id}"><span class="dd nd">📝</span><span><b>${esc(n.title || n.body.split("\n")[0].slice(0, 60) || "Untitled")}</b><small>${esc(timeAgo(n.updated_at))}</small></span></button>`).join("")}</section>` : ""}`;
}
function render(animate = false) {
  document.body.dataset.view = U.view;
  if (!S.ready) return;
  renderChrome();
  const v = $("#view");
  const ae = document.activeElement, aeId = ae && v.contains(ae) ? ae.id : null, val = aeId ? ae.value : null, sel = aeId && ae.selectionStart != null ? [ae.selectionStart, ae.selectionEnd] : null;
  { const html = VIEWS[U.view](animate), sd = SIDE[U.view]?.(); v.innerHTML = sd ? `<div class="wv"><div class="wv-main">${html}</div><aside class="wv-side">${sd}</aside></div>` : html; }
  if (aeId) { const n = $("#" + aeId); if (n) { if (val != null) n.value = val; n.focus(); if (sel) try { n.setSelectionRange(...sel); } catch (e) {} } }
  afterRender(animate);
  { let tp = document.getElementById("timer-pill-wrap"); if (!tp) { tp = document.createElement("div"); tp.id = "timer-pill-wrap"; document.body.appendChild(tp); } tp.innerHTML = timerPill(); }
  { let np = document.getElementById("net-pill"); if (!np) { np = document.createElement("div"); np.id = "net-pill"; document.body.appendChild(np); } const n = outboxCount(); np.innerHTML = S.offline || n ? `<span>${navigator.onLine === false ? "📴 Offline" : "⏳ Syncing"}${n ? ` · ${n} change${n === 1 ? "" : "s"} waiting` : " · showing your saved copy"}</span>` : ""; }
  if (animate) { v.classList.remove("enter"); void v.offsetWidth; v.classList.add("enter"); setTimeout(() => v.classList.remove("enter"), 900); premiumMotion(v); }
  if (U.sheet?.type === "task") refreshTaskSheet();
}
function go(view, opts = {}) {
  if (!VIEWS[view]) view = "today";
  if (view !== "wall" && document.body.classList.contains("wall-mode")) wallOff();
  if (view === "settings") { U.access = null; U.cal = undefined; U.mfa = undefined; U.inbox = undefined; }
  if (view === "activity") U.act = null;
  if (view === "admin") U.adm = U.trend = U.inv = U.fb = U.flags = undefined; // always show fresh access requests and calendar status
  U.view = view; Object.assign(U, opts);
  if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
  render(true); scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
}
addEventListener("hashchange", () => { if (S.ready && location.hash.startsWith("#tag=")) { const spec = location.hash.slice(5); history.replaceState(null, "", "#" + U.view); runTag(spec).catch(e => toast(e.message)); return; } if (S.ready && openFromHash()) return; const v = location.hash.slice(1); if (v && v !== U.view && VIEWS[v]) go(v); });
let afterFns = [];
const after = fn => afterFns.push(fn);
function afterRender(animate) {
  $$("[data-count]").forEach(n => countUp(n, +n.dataset.count, n.dataset.fmt === "money" ? v => money(v) : n.dataset.fmt === "sign" ? v => (v > 0 ? "+" : "") + nf.format(v) : null, animate));
  if (animate) requestAnimationFrame(() => requestAnimationFrame(() => {
    $$("[data-dash]").forEach(c => c.style.strokeDashoffset = c.dataset.dash);
    $$("[data-h]").forEach(c => c.style.height = c.dataset.h + "%");
    $$("[data-w]").forEach(c => c.style.width = c.dataset.w + "%");
    $$("[data-len]").forEach(c => c.setAttribute("stroke-dasharray", c.dataset.len));
  }));
  const fns = afterFns; afterFns = []; fns.forEach(f => f());
}

/* ================= Shared components ================= */
const thinking = label => `<div class="thinking"><i></i><i></i><i></i>${esc(label)}</div>`;
const emptyBox = (title, sub, icon = I.tasks) => `<div class="empty"><div class="art">${icon}</div><b>${title}</b>${sub}</div>`;
function stageChip(t) { const s = E.stageOf(t); return `<span class="stage-chip" style="--c:${s.color}">${esc(s.name)}</span>`; }
function taskRow(t, opts = {}) {
  const ds = E.dueStatus(t), done = E.isDone(t), pg = E.progressOf(t.id);
  const chips = [];
  if (t.due_date) chips.push(`<span class="chip ${ds}">${esc(dueLabel(t))}</span>`);
  if (!done) chips.push(stageChip(t));
  if (pg) chips.push(`<span class="chip subbar">${pg.done}/${pg.total}<span><i style="width:${pg.pct * 100}%"></i></span></span>`);
  chips.push(`<span class="chip dot" style="--c:${AREA_C[t.area] || "var(--muted)"}">${esc(t.area)}</span>`);
  if (t.repeat) chips.push(`<span class="chip">${I.repeat} ${esc(E.repeatLabel(t.repeat))}</span>`);
  chips.push(...cfChips(t));
  if (t.energy && !done) chips.push(`<span class="chip">${ENERGY[t.energy][0]} ${ENERGY[t.energy][1]}</span>`);
  if (t.place && !done) { const pl = myPlaces().find(x => x.id === t.place.id); if (pl) chips.push(`<span class="chip">📍 ${t.place.when === "leave" ? "leaving" : "at"} ${esc(pl.name)}</span>`); }
  if (!done) { const w = waitingOn(t); if (w.length) chips.push(`<span class="chip warn" title="Waiting on: ${esc(w.map(x => x.title).join(", "))}">🔒 Waiting on ${w.length}</span>`); }
  { const tm = trackedMin(t.id); if (tm) chips.push(`<span class="chip">⏱ ${durTxt(tm)}</span>`); if (runningEntry()?.task_id === t.id) chips.push(`<span class="chip ok">● Timer on</span>`); }
  { const cu = chatUnread(t.id); if (cu) chips.push(`<span class="chip chat-chip">💬 ${cu}</span>`); }
  if (t.parent_id && opts.showParent) { const p = task(t.parent_id); if (p) chips.push(`<span class="chip">↳ ${esc(p.title).slice(0, 24)}</span>`); }
  return `<div class="row ${done ? "done" : ""}" style="--p:${PRI_C[t.priority]}" data-id="${t.id}" data-swipe="1">
    <button class="check" data-action="toggle" data-id="${t.id}" aria-label="${done ? "Reopen" : "Complete"}: ${esc(t.title)}">${I.check}</button>
    <div class="main" data-action="open-task" data-id="${t.id}" role="button" tabindex="0"><div class="t">${esc(t.title)}</div>${t.status_note && !done ? `<div class="st-note" title="Latest status">💬 ${esc(t.status_note)}${t.status_at ? ` <small>· ${timeAgo(t.status_at)}</small>` : ""}</div>` : ""}<div class="meta">${chips.join("")}</div></div>
    ${isTeam() && t.assignee_id ? avatar(t.assignee_id) : ""}
    <button class="star ${t.starred ? "on" : ""}" data-action="star" data-id="${t.id}" aria-label="${t.starred ? "Unstar" : "Star for today"}">${I.star}</button>
  </div>`;
}
function quickAdd(id, placeholder) {
  return `<form class="qa" data-form="quick" autocomplete="off"><label for="${id}" class="sr">New task</label><input id="${id}" data-quick="1" placeholder="${placeholder}" enterkeyhint="done">${SPEECH ? `<button class="qa-mic" type="button" data-action="voice" data-for="${id}" title="Say the task" aria-label="Say the task">🎤</button>` : ""}<button class="btn" type="submit">${I.plus}<span>Add</span></button><button class="btn ghost qa-bulk" type="button" data-action="bulk" title="Paste a list of tasks">☰<span>Bulk</span></button></form>
  <div class="qa-hint" data-hint-for="${id}">${hintFor("")}</div>`;
}
function hintFor(raw) {
  const sp = spellFix(raw, raw), v = sp.text;
  const keepBtn = sp.changes.length ? `${spellNote(sp.changes)}<button type="button" class="link" data-action="keep-spell" style="font-size:12px">Keep my spelling</button>` : "";
  return hintCore(v, raw) + keepBtn;
}
function hintCore(v, raw) {
  if (!v.trim()) return `<span>Shortcuts:</span><code>today</code><code>fri</code><code>3pm</code><code>#work</code><code>!high</code>${isTeam() ? "<code>@name</code>" : ""}<code>*</code><code>every month on 25th</code><span>· or update one:</span><code>report done</code><code>move dentist to thu 3pm</code>`;
  const it = parseIntent(v);
  if (it) {
    const st = it.stage ? E.stagesOf(it.task).find(s => s.key === it.stage) : null, fake = { ...it.task, due_date: it.due_date ?? it.task.due_date, due_time: it.due_time ?? it.task.due_time };
    return `<span>Will update:</span><span class="chip upd-chip">${esc(it.task.title.slice(0, 40))}</span>${st ? `<span class="chip" style="color:${st.color}">→ ${esc(st.name)}</span>` : ""}${it.due_date || it.due_time ? `<span class="chip ${E.dueStatus({ ...fake, stage: "todo" })}">${esc(dueLabel(fake))}</span>` : ""}${it.note ? `<span class="chip">💬 ${esc(it.note.slice(0, 40))}</span>` : ""}<span class="muted" style="font-size:11.5px">Start with <b>+</b> to add as a new task instead</span>`;
  }
  const p = parseQuick(v.replace(/^\+\s*/, "")), fake = { ...p, stage: "todo" };
  return `<span>Will add:</span>${p.due_date ? `<span class="chip ${E.dueStatus(fake)}">${esc(dueLabel(fake))}</span>` : `<span class="chip">No date</span>`}<span class="chip dot" style="--c:${AREA_C[p.area]}">${p.area}</span><span class="chip" style="color:${PRI_C[p.priority]}">${p.priority}</span>${p.assignee_id !== me() ? `<span class="chip">→ ${esc(nameOf(p.assignee_id))}</span>` : ""}${p.starred ? `<span class="chip today">⭐</span>` : ""}${p.repeat ? `<span class="chip">${I.repeat} ${esc(E.repeatLabel(p.repeat))}</span>` : ""}`;
}
function ring(pct, size = 118, stroke = 11, id = "") {
  const r = (size - stroke) / 2 - 4, C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 ${size} ${size}"><circle class="trk" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/><circle class="val" ${id ? `id="${id}"` : ""} cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-dash="${C * (1 - pct)}" style="stroke-dashoffset:${C * (1 - pct)}"/></svg>`;
}

/* ================= Routine helpers ================= */
const routineToday = (day = new Date()) => S.db.routine_items.filter(r => !r.archived && (r.days || []).includes(day.getDay())).sort((a, b) => (a.time_of_day || "99").localeCompare(b.time_of_day || "99") || a.position - b.position);
const logged = (item, k = dkey()) => S.db.routine_logs.some(l => l.item_id === item.id && l.day === k);
function streak(item) {
  let n = 0, d = new Date();
  if (!logged(item, dkey(d))) d = addDays(d, -1);
  for (let i = 0; i < 400; i++) { if (!(item.days || []).includes(d.getDay())) { d = addDays(d, -1); continue; } if (logged(item, dkey(d))) { n++; d = addDays(d, -1); } else break; }
  return n;
}
// longest run ever of scheduled days done
function bestStreak(item) {
  const days = S.db.routine_logs.filter(l => l.item_id === item.id).map(l => l.day).sort(); if (!days.length) return 0;
  const set = new Set(days); let best = 0, cur = 0, d = parseKey(days[0]); const end = new Date();
  for (let i = 0; d <= end && i < 1500; i++, d = addDays(d, 1)) { if (!(item.days || []).includes(d.getDay())) continue; if (set.has(dkey(d))) { cur++; best = Math.max(best, cur); } else if (dkey(d) !== dkey()) cur = 0; }
  return best;
}
function habitMonth() {
  const off = U.hmOff || 0, base = new Date(), m0 = new Date(base.getFullYear(), base.getMonth() - off, 1), days = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate();
  const items = S.db.routine_items.filter(r => !r.archived), tk = dkey();
  const lead = (m0.getDay() + 6) % 7, cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<i class="hm-x"></i>`);
  let tot = 0, got = 0;
  for (let d = 1; d <= days; d++) {
    const dt = new Date(m0.getFullYear(), m0.getMonth(), d), k = dkey(dt), sched = items.filter(r => (r.days || []).includes(dt.getDay()) && (!r.created_at || dkey(new Date(r.created_at)) <= k));
    const done = sched.filter(r => logged(r, k)).length, fut = k > tk, p = sched.length ? done / sched.length : 0;
    if (!fut && sched.length) { tot += sched.length; got += done; }
    cells.push(`<i class="hm ${fut ? "fut" : ""} ${k === tk ? "today" : ""}" style="--p:${fut ? 0 : p}" title="${dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}: ${done}/${sched.length}"><b>${d}</b></i>`);
  }
  return `<div class="card mt"><div class="card-h"><h2>🔥 ${m0.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2><span class="sub"><button class="link" data-action="hm-off" data-v="${off + 1}">‹</button> ${tot ? Math.round(got / tot * 100) + "% done" : ""} ${off ? `<button class="link" data-action="hm-off" data-v="${off - 1}">›</button>` : ""}</span></div>
    <div class="hm-grid">${["M", "T", "W", "T", "F", "S", "S"].map(x => `<small>${x}</small>`).join("")}${cells.join("")}</div>
    <p class="muted" style="font-size:12.5px;margin:8px 0 0">Darker = more of that day's habits done.</p></div>`;
}
async function toggleRoutine(item, el) {
  const k = dkey();
  if (logged(item, k)) await remove("routine_logs", { item_id: item.id, day: k });
  else { if (el) { const r = el.getBoundingClientRect(); burst(r.left + 30, r.top + r.height / 2, 18); } buzz(15); await insert("routine_logs", { item_id: item.id, user_id: me(), day: k }); }
}

/* ================= TODAY ================= */
function greeting() { const h = new Date().getHours(); return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }
function dayScore() {
  const tk = dkey();
  const doneToday = S.db.tasks.filter(t => t.completed_at && dkey(new Date(t.completed_at)) === tk && (t.assignee_id === me() || !t.assignee_id)).length;
  const sessions = S.db.focus_sessions.filter(f => f.day === tk).length;
  const rt = routineToday(); const rDone = rt.filter(r => logged(r)).length;
  const overdue = S.db.tasks.filter(t => E.dueStatus(t) === "overdue" && t.assignee_id === me()).length;
  const p = { tasks: Math.min(40, doneToday * 10), focus: Math.min(30, sessions * 10), routine: rt.length ? Math.round(rDone / rt.length * 30) : 0, penalty: Math.min(20, overdue * 4) };
  return { score: Math.max(0, Math.min(100, p.tasks + p.focus + p.routine - p.penalty)), p };
}
function vToday(animate) {
  const tk = dkey(), mine = t => !t.assignee_id || t.assignee_id === me();
  const open = S.db.tasks.filter(t => !E.isDone(t) && mine(t));
  const dueToday = S.db.tasks.filter(t => t.due_date === tk && mine(t));
  const doneToday = S.db.tasks.filter(t => t.completed_at && dkey(new Date(t.completed_at)) === tk && mine(t));
  const ids = new Set([...dueToday, ...doneToday].map(t => t.id));
  const doneIds = new Set([...dueToday.filter(E.isDone), ...doneToday].map(t => t.id));
  const pct = ids.size ? doneIds.size / ids.size : 0;
  const overdue = open.filter(t => E.dueStatus(t) === "overdue");
  const focus = open.filter(t => t.starred || ["overdue", "today"].includes(E.dueStatus(t))).sort((a, b) => (b.starred - a.starred) || sortTasks(a, b));
  const rt = routineToday(); const rDone = rt.filter(r => logged(r)).length;
  const nowT = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
  const nextRt = rt.filter(r => !logged(r));
  const mk = tk.slice(0, 7);
  const spent = S.db.expenses.filter(x => x.flow !== "in" && x.date.startsWith(mk)).reduce((s, x) => s + +x.amount, 0);
  const weekAgo = addDays(new Date(), -6); weekAgo.setHours(0, 0, 0, 0);
  const doneWeek = S.db.tasks.filter(t => t.completed_at && new Date(t.completed_at) >= weekAgo && mine(t)).length;
  const review = S.db.tasks.filter(t => !E.isDone(t) && E.stageOf(t).key === "review");
  const waiting = S.db.tasks.filter(t => !E.isDone(t) && t.created_by === me() && t.assignee_id && t.assignee_id !== me());
  const sc = dayScore(), SC = 2 * Math.PI * 34;
  const j = S.db.journal.find(x => x.day === tk && x.user_id === me()) || {};
  const first = (profile(me())?.full_name || "").split(" ")[0];
  const msg = !ids.size ? "Nothing due today. Star a task to make today count." : pct === 1 ? "Everything due today is done. Brilliant work." : `${ids.size - doneIds.size} left for today. You've got this.`;
  const nextUp = (() => { const nm = new Date().getHours() * 60 + new Date().getMinutes(); const m = meetingsOn(tk).find(x => !x.allDay && x.sm > nm); const t = open.filter(x => x.due_date === tk && x.due_time && fmtTime(x.due_time) > nowT).sort((a, b) => fmtTime(a.due_time).localeCompare(fmtTime(b.due_time)))[0];
    const mt = m ? { n: m.title || "Meeting", t: hm(m.sm), at: m.sm } : null, tt = t ? { n: t.title, t: fmtTime(t.due_time), at: +fmtTime(t.due_time).slice(0, 2) * 60 + +fmtTime(t.due_time).slice(3), id: t.id } : null; const r = mt && tt ? (mt.at <= tt.at ? mt : tt) : mt || tt; if (r) { const d = r.at - nm; r.in = d >= 60 ? `${Math.floor(d / 60)} h ${d % 60} m` : `${d} m`; } return r; })();
  const focusMin = S.db.focus_sessions.filter(f => f.day === tk).reduce((s, f) => s + f.minutes, 0);
  const name = first && first !== "You" ? esc(first) : "there";
  return `${(queueMicrotask(maybeWhatsNew), "")}${(queueMicrotask(maybeTour), "")}
  <div class="ap-top">
    <div class="ap-hello tod-${new Date().getHours() < 12 ? "am" : new Date().getHours() < 17 ? "pm" : "ev"}">
      <span class="ap-kick"><b class="ap-clock" data-clock>${esc(hm(new Date().getHours() * 60 + new Date().getMinutes()))}</b> · ${esc(new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }))}</span>
      <h1>Hello, ${name}!<br><span>${new Date().getHours() < 12 ? "Let's make it count." : new Date().getHours() < 17 ? "Keep the momentum." : "Let's wrap up well."}</span></h1>
      <p>${esc(msg)}</p>
      ${waterPill()}<div class="ap-day" title="How much of your day (6 am to 11 pm) has passed"><i style="width:${Math.max(0, Math.min(100, Math.round(((new Date().getHours() * 60 + new Date().getMinutes()) - 360) / 1020 * 100)))}%"></i></div>
    </div>
    <form class="ap-qc" data-form="x-qc"><label for="qc-in">Quick capture</label><textarea id="qc-in" rows="3" placeholder="Type or tap 🎤… “call the bank tomorrow 10am”"></textarea><div class="ap-qc-b">${SPEECH ? `<button class="btn ghost sm qa-mic" type="button" data-action="voice" data-for="qc-in" title="Say the task" aria-label="Say the task">🎤</button>` : ""}<button class="btn sm" type="submit">${I.plus}Add</button></div></form>
    <button class="ap-tile ap-next" ${nextUp?.id ? `data-action="open-task" data-id="${nextUp.id}"` : `data-go="plan"`}><span class="ap-lab">Next up</span>${nextUp ? `<b>${esc(nextUp.n)}</b><span class="ap-cd">${esc(nextUp.t)}${nextUp.in ? ` · in ${esc(nextUp.in)}` : ""}</span>` : `<b>Nothing timed</b><span class="ap-cd">Your day is flexible</span>`}</button>
    <button class="ap-tile ap-streak" data-go="routine"><span class="ap-lab">Streak</span><b><span class="num">${streakDays()}</span> day${streakDays() === 1 ? "" : "s"}</b><span class="ap-dots">${weekDots()}</span></button>
    <button class="ap-tile ap-kaiT" data-action="x-ask"><span class="ap-mic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span><b>Ask KAI</b><span class="ap-cd">“What's pending?”</span></button>
  </div>
  <div class="apx">
    <div class="x-week xw">${weekStripCard()}</div>
    ${areaCards(dueToday, doneToday)}
    <div class="x-tasks">
    <section class="card">
      <div class="card-h"><h2>Today's tasks</h2><span class="sub">${doneIds.size} of ${ids.size} done</span></div>
      <div class="list">${focus.length ? focus.slice(0, 6).map(t => taskRow(t, { showParent: true })).join("") : emptyBox("Clear runway", "Tap ＋ to add a task, or star one to focus on it today.")}</div>
      ${focus.length > 6 ? `<button class="link" data-go="tasks" style="margin-top:8px">+${focus.length - 6} more</button>` : ""}
    </section>
    </div>
    <div class="x-sched xw">${scheduleCard()}</div>
    <div class="x-cal">${miniCalCard()}</div>
    <div class="x-habit xw">${habitGridCard()}</div>
    <div class="x-check xw">${checkinCard()}</div>
    <div class="x-notes">${updatesCard()}</div>
    <div class="x-upc">${upcomingCard()}</div>
    <div class="x-cu xw">${comingUpCard()}</div>
    <div class="x-chart">${doneChartCard()}</div>
  </div>`;
}
function weekStripCard() {
  const mon = addDays(new Date(), -((new Date().getDay() + 6) % 7)), tk = dkey(), mine = t => !t.assignee_id || t.assignee_id === me();
  const rts = (S.db.routine_items || []).filter(r => !r.archived && r.user_id === me()), R = 15, C = 2 * Math.PI * R;
  const days = [...Array(7)].map((_, i) => { const d = addDays(mon, i), k = dkey(d);
    const ts = S.db.tasks.filter(t => mine(t) && !t.parent_id && (t.due_date === k || (t.completed_at && dkey(new Date(t.completed_at)) === k)));
    let due = ts.length, got = ts.filter(E.isDone).length;
    if (k <= tk) for (const r of rts) if (!r.days || r.days.includes(d.getDay())) { due++; if (logged(r, k)) got++; }
    return { d, k, due, got, pc: due ? got / due : 0 }; });
  const sun = addDays(mon, 6), rng = `${mon.toLocaleDateString("en-GB", { month: "short", day: "numeric" })} – ${sun.toLocaleDateString("en-GB", { month: "short", day: "numeric" })}`;
  return `<section class="card ws-card"><div class="ws-h"><b>${esc(rng)}</b><button class="link" data-go="plan">Planner</button></div><div class="ws-days">${days.map(x => `<button class="ws-day ${x.k === tk ? "on" : ""} ${x.k < tk ? "past" : ""}" data-action="x-cal-day" data-v="${x.k}" title="${x.due ? `${x.got} of ${x.due} done` : "Nothing planned"}"><small>${x.d.toLocaleDateString("en-GB", { weekday: "short" })}</small><svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="${R}" fill="none" stroke="currentColor" stroke-opacity=".16" stroke-width="3"/>${x.pc ? `<circle cx="20" cy="20" r="${R}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - x.pc)}" transform="rotate(-90 20 20)"/>` : ""}<text x="20" y="24.5" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">${x.d.getDate()}</text></svg><em>${x.due ? `${Math.round(x.pc * 100)}%` : "–"}</em></button>`).join("")}</div></section>`;
}
function areaCards(dueToday, doneToday) {
  const seen = new Set(), all = [...dueToday, ...doneToday].filter(t => !t.parent_id && !seen.has(t.id) && seen.add(t.id));
  const by = {}; for (const t of all) (by[t.area || "Other"] ||= []).push(t);
  const cols = ["#E8833A", "#7E9C6A", "#D9708C", "#4C7BD9", "#8B6FD6"];
  const cards = Object.entries(by).sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([a, ts]) => ({ n: a, done: ts.filter(E.isDone).length, tot: ts.length, items: ts.sort((x, y) => E.isDone(x) - E.isDone(y)).slice(0, 3).map(t => ({ t: t.title, d: E.isDone(t), id: t.id })), go: "tasks" }));
  if (!cards.length) return "";
  return cards.map((c, i) => { const pc = Math.round(c.done / c.tot * 100); return `<div class="x-ar xw"><section class="card ar-card"><div class="ar-h"><b>${esc(c.n)}</b><span class="num">${pc}%</span></div><div class="ar-bar"><i style="width:${pc}%;background:${cols[i % cols.length]}"></i></div><small class="ar-sub">${c.done} of ${c.tot} done</small><ul>${c.items.map(x => `<li class="${x.d ? "dn" : ""}" ${x.id ? `data-action="open-task" data-id="${x.id}"` : ""}><i style="background:${cols[i % cols.length]}"></i>${esc(x.t)}</li>`).join("")}</ul><button class="link" data-go="${c.go}">Open →</button></section></div>`; }).join("");
}
function checkinCard() {
  const j = S.db.journal.find(x => x.day === dkey() && x.user_id === me()) || {}, h = myHealth();
  let water = `<button class="ci-setup" data-go="health">💧 Set up water reminders in Health →</button>`;
  if (h?.weight_kg) { const t = HL.needs(h).water, v = todayWater(), g = Math.round(t / 8 / 10) * 10, on = Math.min(8, Math.floor(v / g));
    water = `<div class="ci-lab"><span>Water</span><small>${(v / 1000).toFixed(1)} of ${(t / 1000).toFixed(1)} L</small></div><div class="ci-drops">${[...Array(8)].map((_, i) => `<button class="${i < on ? "on" : ""}" data-action="x-water" data-v="${g}" aria-label="Add ${g} ml"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z" fill="currentColor"/></svg></button>`).join("")}</div>`; }
  return `<section class="card ci-card"><div class="card-h"><h2>Check-in</h2><span class="sub">${j.mood != null ? esc(MOODS[j.mood][1]) : "How's today?"}</span></div>
    <div class="ci-lab"><span>Mood</span></div><div class="ci-moods">${MOODS.map((m, i) => `<button class="${j.mood === i ? "on" : ""}" data-action="mood" data-v="${i}" aria-pressed="${j.mood === i}">${m[0]} <span>${m[1]}</span></button>`).join("")}</div>
    ${water}</section>`;
}
function weekDots() {
  const days = new Set(), mine = t => t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  for (const t of S.db.tasks) if (t.completed_at && mine(t)) days.add(dkey(new Date(t.completed_at)));
  for (const l of S.db.routine_logs || []) if (!l.user_id || l.user_id === me()) days.add(l.day);
  return [...Array(7)].map((_, i) => { const d = addDays(new Date(), i - 6); return `<i class="${days.has(dkey(d)) ? "on" : ""} ${i === 6 ? "td" : ""}" title="${d.toLocaleDateString("en-GB", { weekday: "short" })}"></i>`; }).join("");
}
setInterval(() => { const c = $("[data-clock]"); if (c) c.textContent = hm(new Date().getHours() * 60 + new Date().getMinutes()); }, 20e3);
function upcomingCard() {
  const tk = dkey(), nm = new Date().getHours() * 60 + new Date().getMinutes(), mine = t => !t.assignee_id || t.assignee_id === me();
  const toMin = x => { const [h, m] = String(x).split(":").map(Number); return h * 60 + (m || 0); };
  const items = [...meetingsOn(tk).filter(m => !m.allDay && m.busy !== "FREE" && m.em > nm).map(m => ({ a: m.sm, b: m.em, n: m.title || "Meeting", s: m.location || "Meeting", ic: "meet" })),
    ...S.db.tasks.filter(t => t.due_date === tk && t.due_time && mine(t) && !E.isDone(t) && toMin(fmtTime(t.due_time)) >= nm - 15).map(t => ({ a: toMin(fmtTime(t.due_time)), n: t.title, s: t.area || "Task", ic: "task", id: t.id }))].sort((x, y) => x.a - y.a).slice(0, 3);
  const ico = k => k === "meet" ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7"/></svg>' : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>';
  return `<section class="card"><div class="card-h"><h2>Coming up today</h2><button class="icon-btn sm" data-go="plan" aria-label="Open planner">${I.plan}</button></div>
    ${items.length ? items.map(x => `<div class="ap-up"><div class="ap-tl"><span>${esc(hm(x.a))}${x.b ? ` – ${esc(hm(x.b))}` : ""}</span><i></i></div><${x.id ? `button data-action="open-task" data-id="${x.id}"` : "div"} class="ap-ev"><span class="ap-evi ${x.ic}">${ico(x.ic)}</span><span><b>${esc(x.n)}</b><small>${esc(x.s)}</small></span></${x.id ? "button" : "div"}></div>`).join("") : emptyBox("Nothing else today", "Timed tasks and meetings show here.")}</section>`;
}
function miniCalCard() {
  const base = new Date(); base.setDate(1); const y = base.getFullYear(), m = base.getMonth(), first = (base.getDay() + 6) % 7, dim = new Date(y, m + 1, 0).getDate(), tk = dkey();
  const has = new Set(S.db.tasks.filter(t => t.due_date && !E.isDone(t) && (!t.assignee_id || t.assignee_id === me())).map(t => t.due_date));
  const cells = []; for (let i = 0; i < first; i++) cells.push('<span></span>');
  for (let d = 1; d <= dim; d++) { const k = dkey(new Date(y, m, d)); cells.push(`<button class="${k === tk ? "td" : has.has(k) ? "has" : ""}" data-action="x-cal-day" data-v="${k}" aria-label="${new Date(y, m, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}">${d}</button>`); }
  return `<section class="card"><div class="card-h"><h2>${base.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</h2><button class="link" data-go="plan">Planner</button></div>
    <div class="ap-cal">${["M", "T", "W", "T", "F", "S", "S"].map(d => `<small>${d}</small>`).join("")}${cells.join("")}</div></section>`;
}

function scoreCardHTML() {
  const sc = dayScore(), SC = 2 * Math.PI * 34, animate = false;
  return `<div class="card">
        <div class="card-h"><h2>Productivity score</h2><span class="sub">${sc.score >= 80 ? "On fire" : sc.score >= 55 ? "Strong day" : sc.score >= 25 ? "Building" : "Warming up"}</span></div>
        <div class="score"><div class="gauge"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" fill="none" stroke="var(--surface-2)" stroke-width="9"/><circle class="val" cx="40" cy="40" r="34" fill="none" stroke="${sc.score >= 55 ? "var(--green)" : sc.score >= 25 ? "var(--gold)" : "var(--red)"}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${SC}" style="stroke-dashoffset:${animate ? SC : SC * (1 - sc.score / 100)}" data-dash="${SC * (1 - sc.score / 100)}"/></svg><b class="num" data-count="${sc.score}">0</b></div>
        <div class="bd"><div>Tasks done <b>+${sc.p.tasks}</b></div><div>Focus <b>+${sc.p.focus}</b></div><div>Routine <b>+${sc.p.routine}</b></div><div>Overdue <b style="color:${sc.p.penalty ? "var(--red)" : "inherit"}">−${sc.p.penalty}</b></div></div></div>
      </div>`;
}
function journalCardHTML() {
  const tk = dkey(), j = S.db.journal.find(x => x.day === tk && x.user_id === me()) || {};
  return `<div class="card">
        <div class="card-h"><h2>Journal</h2><span class="sub">${j.mood != null ? MOODS[j.mood][1] : "How's today?"}</span></div>
        <div class="moods">${MOODS.map((m, i) => `<button class="mood ${j.mood === i ? "on" : ""}" data-action="mood" data-v="${i}" aria-label="${m[1]}" aria-pressed="${j.mood === i}">${m[0]}</button>`).join("")}</div>${energyTips(j.mood)}
        <div class="field" style="margin:12px 0 0"><label for="j-win">Win of the day</label><input class="inp" id="j-win" data-journal="win" value="${esc(j.win || "")}" placeholder="One thing that went well…"></div>
      </div>`;
}
function aiPlanCard() {
  if (!AI_ON) return "";
  let body;
  if (U.planState === "loading") body = thinking("KAI is planning your day…");
  else if (U.planState === "error") body = `<p class="muted" style="margin:0 0 10px">${esc(U.planErr)}</p><button class="ai-btn" data-action="ai-plan"><span class="spark">✨</span>Try again</button>`;
  else if (U.plan) {
    const p = U.plan, tops = (p.top3 || []).map(task).filter(Boolean);
    body = `<div class="plan-h">${esc(p.headline)}</div>${(p.plan || []).length ? `<div class="timeline">${p.plan.slice(0, 8).map(b => `<div><b>${esc(b.time)}</b><span>${esc(b.what)}</span></div>`).join("")}</div>` : ""}${p.tip ? `<div class="tip">💡 ${esc(p.tip)}</div>` : ""}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">${tops.length ? `<button class="btn" data-action="ai-plan-star">⭐ Star top ${tops.length}</button>` : ""}<button class="btn ghost" data-action="ai-plan">Re-plan</button></div>`;
  } else body = `<p class="muted" style="margin:0 0 12px">KAI reads your tasks, routine and deadlines, then builds a realistic schedule for the rest of today.</p><button class="ai-btn" data-action="ai-plan"><span class="spark">✨</span>Plan my day</button>`;
  return `<div class="card ai-card"><div class="card-h"><h2>✨ AI day planner</h2><span class="sub">KAI</span></div>${body}</div>`;
}

/* ================= PLANNER ================= */
function vPlan() {
  const base = addDays(new Date(), U.planWeek * 7);
  const start = addDays(base, -((base.getDay() + 6) % 7)); // Monday
  const days = [...Array(7)].map((_, i) => addDays(start, i));
  const sel = U.planDay, selDate = parseKey(sel), tk = dkey();
  const dayTasks = k => S.db.tasks.filter(t => t.due_date === k && !t.parent_id || (t.due_date === k && t.parent_id && t.due_time)).sort(sortTasks);
  const timed = dayTasks(sel).filter(t => t.due_time);
  const allday = dayTasks(sel).filter(t => !t.due_time);
  const rt = routineToday(selDate);
  const mtgs = meetingsOn(sel);
  const items = [...timed.map(t => ({ time: fmtTime(t.due_time), t })), ...rt.filter(r => r.time_of_day).map(r => ({ time: fmtTime(r.time_of_day), r })), ...mtgs.filter(m => !m.allDay).map(m => ({ time: hm(m.sm), m }))].sort((a, b) => a.time.localeCompare(b.time));
  const nowT = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
  let nowPlaced = sel !== tk;
  const unscheduled = S.db.tasks.filter(t => !t.due_date && !t.parent_id && !E.isDone(t)).sort(sortTasks);
  const tl = items.map(it => {
    let line = "";
    if (!nowPlaced && it.time > nowT) { nowPlaced = true; line = `<div class="tl now"><div class="tm">${nowT}</div><div class="now-line"></div></div>`; }
    const body = it.m ? meetRow(it.m) : it.t ? taskRow(it.t) : `<button class="rt ${logged(it.r, sel) ? "on" : ""}" data-action="routine" data-id="${it.r.id}" ${sel !== tk ? "disabled" : ""}><span class="ic">${esc(it.r.icon)}</span><span class="t">${esc(it.r.name)}</span><span class="st">Routine</span></button>`;
    return line + `<div class="tl"><div class="tm">${it.time}</div><div>${body}</div></div>`;
  }).join("") + (!nowPlaced ? `<div class="tl now"><div class="tm">${nowT}</div><div class="now-line"></div></div>` : "");
  return `
  <div class="view-h"><div><h1>Planner</h1><p>${selDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}${E.holidayOn(dkey(selDate)) ? ` · 🎉 ${esc(E.holidayOn(dkey(selDate)).name)}` : !E.isWorkday(selDate) ? " · day off" : ""}</p></div><button class="btn ghost" data-action="plan-week">✨ Plan my week</button>
    <div class="month-nav"><button class="icon-btn" data-action="week" data-v="-1" aria-label="Previous week">${I.left}</button><button class="btn ghost" data-action="week" data-v="0" style="padding:8px 12px">This week</button><button class="icon-btn" data-action="week" data-v="1" aria-label="Next week">${I.right}</button></div></div>
  <div class="card"><div class="weekstrip">${days.map(d => { const k = dkey(d); const ts = S.db.tasks.filter(t => t.due_date === k && !E.isDone(t) && !t.parent_id); const od = ts.some(t => E.dueStatus(t) === "overdue"); return `<button class="day ${k === tk ? "today" : ""} ${sel === k ? "on" : ""} ${E.isWorkday(d) ? "" : "off"} ${E.holidayOn(k) ? "hol" : ""}" data-action="plan-day" data-v="${k}" ${E.holidayOn(k) ? `title="${esc(E.holidayOn(k).name)}"` : ""}><small>${d.toLocaleDateString("en-GB", { weekday: "short" })}</small><b class="num">${d.getDate()}</b><span class="dots">${ts.slice(0, 4).map(() => `<i class="${od ? "r" : ""}"></i>`).join("")}</span></button>`; }).join("")}</div></div>
  <div class="pl-cols">${days.map(d => { const k = dkey(d); const ts = S.db.tasks.filter(t => t.due_date === k && !t.parent_id).sort(sortTasks); return `<div class="pl-day ${k === tk ? "today" : ""}" data-drop-day="${k}"><h4>${d.toLocaleDateString("en-GB", { weekday: "short" })}<b>${d.getDate()}</b></h4>${E.holidayOn(k) ? `<div class="pl-hol">🎉 ${esc(E.holidayOn(k).name)}</div>` : ""}${meetingsOn(k).filter(m => !m.allDay).map(m => `<div class="pl-item pl-meet" data-action="plan-day" data-v="${k}"><small>${hm(m.sm)}</small>${esc(m.title)}</div>`).join("")}${ts.map(t => `<div class="pl-item ${E.isDone(t) ? "done" : ""}" draggable="true" data-drag-task="${t.id}" data-action="open-task" data-id="${t.id}" style="--p:${PRI_C[t.priority]}">${t.due_time ? `<small>${fmtTime(t.due_time)}</small>` : ""}${esc(t.title)}</div>`).join("")}<button class="add-card" style="color:var(--muted);font-weight:700;font-size:12px;padding:6px;text-align:left" data-action="new-task" data-due="${k}">＋ Add</button></div>`; }).join("")}</div>
  <div class="grid g-2 mt">
    <div class="card"><div class="card-h"><h2>⏰ Timeline</h2><button class="link" data-action="new-task" data-due="${sel}">＋ Add</button></div>
      ${items.length ? `<div class="timeline2">${tl}</div>` : emptyBox("Nothing scheduled", "Give tasks a time (e.g. <b style='display:inline'>3pm</b>) and add routine times to see them here." + ((S.db.calendar_events || []).length ? "" : " Connect your Outlook calendar in Settings to see meetings too."), I.plan)}
    </div>
    <div class="grid" style="gap:14px;align-content:start">
      <div class="card"><div class="card-h"><h2>📌 All day</h2><span class="sub">${allday.length + mtgs.filter(m => m.allDay).length}</span></div><div class="list">${mtgs.filter(m => m.allDay).map(meetRow).join("")}${allday.length ? allday.map(t => taskRow(t)).join("") : mtgs.some(m => m.allDay) ? "" : `<p class="muted" style="margin:0">No all-day tasks.</p>`}</div></div>
      ${aiPlanCard()}
      <div class="card"><div class="card-h"><h2>🗂️ Not scheduled</h2><span class="sub">${unscheduled.length}</span></div>
        <div class="list">${unscheduled.slice(0, 8).map(t => `<div class="li"><div class="grow" data-action="open-task" data-id="${t.id}" style="cursor:pointer"><b>${esc(t.title)}</b><small>${esc(t.area)} · ${esc(E.stageOf(t).name)}</small></div><button class="btn ghost" data-action="schedule" data-id="${t.id}" data-v="${sel}" style="padding:7px 10px">→ ${sel === tk ? "Today" : parseKey(sel).toLocaleDateString("en-GB", { weekday: "short" })}</button></div>`).join("") || `<p class="muted" style="margin:0">Everything has a date. 👏</p>`}</div></div>
    </div>
  </div>`;
}

/* ================= TASKS ================= */
function vTasks() {
  const area = t => U.areaFilter === "All" || t.area === U.areaFilter;
  const top = S.db.tasks.filter(t => !t.parent_id && area(t));
  const F = {
    open: ["Open", t => !E.isDone(t)],
    mine: ["Mine", t => !E.isDone(t) && t.assignee_id === me()],
    today: ["Today", t => !E.isDone(t) && (["today", "overdue"].includes(E.dueStatus(t)) || t.starred)],
    overdue: ["Overdue", t => E.dueStatus(t) === "overdue"],
    upcoming: ["Upcoming", t => !E.isDone(t) && ["week", "later"].includes(E.dueStatus(t))],
    done: ["Done", t => E.isDone(t)]
  };
  if (!F[U.taskFilter]) U.taskFilter = "open";
  const list = top.filter(F[U.taskFilter][1]).sort(U.taskFilter === "done" ? (a, b) => (b.completed_at || "").localeCompare(a.completed_at || "") : sortTasks);
  const wfs = E.workflows();
  if (!U.boardWf || !wfs.some(w => w.id === U.boardWf)) U.boardWf = E.defaultWorkflow()?.id;
  let body;
  if (U.taskMode === "board") {
    const wf = wfs.find(w => w.id === U.boardWf);
    const inWf = top.filter(t => (t.workflow_id || E.defaultWorkflow()?.id) === U.boardWf && (!E.isDone(t) || (t.completed_at && Date.now() - new Date(t.completed_at) < 14 * 864e5)));
    body = `<div class="filters">${wfs.map(w => `<button class="fchip ${w.id === U.boardWf ? "on" : ""}" data-action="board-wf" data-v="${w.id}">${esc(w.icon)} ${esc(w.name)}</button>`).join("")}</div>
    <div class="board">${(wf?.stages || []).map(s => { const cards = inWf.filter(t => (E.stagesOf(t).some(x => x.key === t.stage) ? t.stage : E.stagesOf(t)[0].key) === s.key).sort(sortTasks); return `<div class="col" data-drop-stage="${esc(s.key)}"><div class="col-h"><i style="--c:${s.color}"></i>${esc(s.name)}<b class="num">${cards.length}</b></div>
      ${cards.map(t => { const pg = E.progressOf(t.id); return `<div class="card-t" draggable="true" data-drag-task="${t.id}" data-action="open-task" data-id="${t.id}" style="--p:${PRI_C[t.priority]}"><div class="t">${t.starred ? "⭐ " : ""}${esc(t.title)}</div>${t.status_note && !E.isDone(t) ? `<div class="st-note">💬 ${esc(t.status_note)}</div>` : ""}<div class="meta">${t.due_date ? `<span class="chip ${E.dueStatus(t)}">${esc(dueLabel(t))}</span>` : ""}${pg ? `<span class="chip subbar">${pg.done}/${pg.total}<span><i style="width:${pg.pct * 100}%"></i></span></span>` : ""}${isTeam() && t.assignee_id ? avatar(t.assignee_id) : ""}</div></div>`; }).join("")}
      <button class="add-card" data-action="new-task" data-wf="${wf.id}" data-stage="${esc(s.key)}">＋ Add card</button></div>`; }).join("")}</div>
    <p class="swipe-hint">Drag cards between columns on a computer. On a phone, open a card and tap a stage.</p>`;
  } else if (!list.length) {
    body = S.db.tasks.length ? emptyBox("Nothing here", "Try another filter, or add something above.") : (emptyBox("Your list is empty", "Type a task above, e.g. <b style='display:inline'>Send payslips tomorrow 3pm #work !high</b>") + starters("task", ["Call the bank tomorrow 10am", "Pay rent on the 1st every month", "Book dentist next week"]));
  } else if (U.taskFilter === "open" || U.taskFilter === "mine") {
    const G = [["overdue", "Overdue", "var(--red)"], ["today", "Today", "var(--orange)"], ["week", "Next 7 days", "var(--yellow)"], ["later", "Later", "var(--accent)"], ["none", "No date", "var(--muted)"]];
    body = G.map(([k, l, c]) => { const items = list.filter(t => E.dueStatus(t) === k); return items.length ? `<div class="group-h"><i style="--c:${c}"></i>${l}<b class="num">${items.length}</b></div><div class="list">${items.map(t => taskRow(t)).join("")}</div>` : ""; }).join("");
  } else body = `<div class="list" style="margin-top:10px">${list.map(t => taskRow(t)).join("")}</div>`;
  if (U.taskMode === "list" && U.taskFilter === "done" && S.mode === "cloud") body += U.oldDone === S.wsId ? `<p class="muted" style="text-align:center;font-size:12.5px;margin:14px 0 0">Showing every finished task in this workspace.</p>` : `<div style="text-align:center;margin-top:14px"><button class="btn ghost" data-action="old-done">Show finished tasks older than 4 months</button></div>`;
  const counts = Object.fromEntries(Object.entries(F).map(([k, [, f]]) => [k, top.filter(f).length]));
  return `
  <div class="view-h"><div><h1>Tasks</h1><p>${counts.open} open · ${counts.done} done${isTeam() ? ` · ${S.db.workspace_members.length} people` : ""}</p></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><div class="seg" role="group" aria-label="View"><button class="${U.taskMode === "list" ? "on" : ""}" data-action="task-mode" data-v="list">List</button><button class="${U.taskMode === "board" ? "on" : ""}" data-action="task-mode" data-v="board">Board</button></div>
    <div class="seg" role="group" aria-label="Area">${["All", ...AREAS].map(a => `<button class="${U.areaFilter === a ? "on" : ""}" data-action="area" data-v="${a}">${a}</button>`).join("")}</div></div></div>
  ${quickAdd("qa-tasks", "Add a task… e.g. Send payslips tomorrow 3pm #work !high")}
  ${AI_ON ? `<div style="margin-top:8px"><button class="ai-btn" data-action="capture"><span class="spark">✨</span>Say it in your own words</button></div>` : ""}
  ${U.taskMode === "list" ? `<div class="filters">${Object.entries(F).map(([k, [l]]) => `<button class="fchip ${U.taskFilter === k ? "on" : ""}" data-action="filter" data-v="${k}">${l}<b class="num">${counts[k]}</b></button>`).join("")}</div>` : ""}
  <div class="mt">${body}</div>
  ${U.taskMode === "list" && list.length ? `<div class="swipe-hint">Swipe right to finish · left to delete · tap to open steps & updates</div>` : ""}`;
}

/* ================= TASK DETAIL SHEET ================= */
function openSheet(html, cls = "") {
  const sh = $("#sheet"); sh.className = "sheet " + cls; sh.innerHTML = `<div class="grab"></div>` + html;
  $("#backdrop").classList.add("on"); requestAnimationFrame(() => sh.classList.add("on"));
  setTimeout(() => { const f = $("#sheet [autofocus]"); if (f && matchMedia("(min-width:820px)").matches) f.focus(); }, 380);
}
function closeSheet() {
  if (U.sheet?.save) { const f = U.sheet.save; U.sheet.save = null; f().catch(() => {}); }
  if (U.sheet?.type === "summary") { stopSpeaking(); U.sum = null; }
  if (U.sheet?.type === "ask" && U.ask) { try { U.ask.rec?.abort(); } catch {} stopSpeaking(); U.ask.listening = false; setTimeout(wakeStart, 800); }
  if (U.brief && U.sheet?.type === "brief") { U.brief.stopped = true; U.brief.token++; try { speechSynthesis.cancel(); U.brief.rec?.abort?.(); } catch {} U.brief = null; }
  if (U.sheetAbort) { U.sheetAbort.abort(); U.sheetAbort = null; }
  $("#backdrop").classList.remove("on"); $("#sheet").classList.remove("on"); U.sheet = null;
}
$("#backdrop").addEventListener("click", closeSheet);
const picks = (name, opts, val, cls = {}) => `<div class="picks" data-pick="${name}">${opts.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<button type="button" class="pick ${val === v ? "on" : ""} ${cls[v] || ""}" data-v="${esc(v)}">${l}</button>`; }).join("")}</div>`;
const pickVal = n => $(`#sheet [data-pick="${n}"] .pick.on`)?.dataset.v ?? "";

function openTask(id) {
  const t = task(id); if (!t) return;
  U.sheet = { type: "task", id };
  openSheet(`<div id="ts"></div>`, "tall wide");
  refreshTaskSheet(true);
}
function stepTree(parentId, depth = 0) {
  return childrenOf(parentId).map(s => {
    const kids = E.childrenOf(s.id), open = U.expanded.has(s.id), done = E.isDone(s), pg = E.progressOf(s.id);
    return `<div class="node"><div class="srow ${done ? "done" : ""}">
      <button class="tw ${open ? "open" : ""}" data-action="expand" data-id="${s.id}" aria-label="${open ? "Collapse" : "Expand"}" style="${kids.length || open ? "" : "visibility:hidden"}">${I.chev}</button>
      <button class="check ${done ? "on" : ""}" data-action="toggle" data-id="${s.id}" aria-label="${done ? "Reopen" : "Complete"} step">${I.check}</button>
      <span class="t" data-action="open-task" data-id="${s.id}">${esc(s.title)}</span>
      ${pg ? `<span class="mini">${pg.done}/${pg.total}</span>` : ""}
      ${s.due_date ? `<span class="chip ${E.dueStatus(s)}">${esc(dueLabel(s))}</span>` : ""}
      ${isTeam() && s.assignee_id && s.assignee_id !== task(parentId)?.assignee_id ? avatar(s.assignee_id) : ""}
      ${depth < 4 ? `<button class="iconbtn-s" data-action="add-sub" data-id="${s.id}" aria-label="Add a sub-step">＋</button>` : ""}
    </div>
    ${open ? `<div class="kids">${stepTree(s.id, depth + 1)}<div class="inline-add"><input data-sub-input="${s.id}" placeholder="Add a sub-step and press Enter" aria-label="New sub-step"></div></div>` : ""}</div>`;
  }).join("");
}
const childrenOf = E.childrenOf;
function refreshTaskSheet(first) {
  const t = task(U.sheet?.id); const host = $("#ts");
  if (!host) return;
  if (!t) { closeSheet(); return; }
  const keep = {}; ["tf-title", "tf-notes", "upd-text", "step-new", "chat-in-task"].forEach(id => { const n = $("#" + id); if (n) keep[id] = n.value; });
  const chatEl = $("#chat-list-" + t.id), chatAtEnd = !chatEl || chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 120, chatTop = chatEl?.scrollTop;
  // keep the status form's date/time/stage only if the person changed them, so they never go stale
  ["upd-date", "upd-time"].forEach(id => { const n = $("#" + id); if (n && n.value !== n.defaultValue) keep[id] = n.value; });
  ["upd-stage", "upd-rem"].forEach(id => { const n = $("#" + id); if (n && !n.options[n.selectedIndex]?.defaultSelected) keep[id] = n.value; });
  const manual = { d: $("#upd-date")?.dataset.manual, t: $("#upd-time")?.dataset.manual };
  const sub = {}; $$("[data-sub-input]").forEach(n => { if (n.value) sub[n.dataset.subInput] = n.value; });
  const aeId = document.activeElement?.id || (document.activeElement?.dataset?.subInput ? "sub:" + document.activeElement.dataset.subInput : null);
  const path = E.pathOf(t), wf = E.workflowOf(t), pg = E.progressOf(t.id);
  const ups = S.db.task_updates.filter(u => u.task_id === t.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const members = S.db.workspace_members.map(m => m.user_id);
  host.innerHTML = `
    ${path.length ? `<div class="crumbs">${path.map(p => `<button data-action="open-task" data-id="${p.id}">${esc(p.title)}</button><span>›</span>`).join("")}<span>this step</span></div>` : ""}
    <div style="display:flex;gap:10px;align-items:flex-start">
      <button class="check ${E.isDone(t) ? "on" : ""}" style="margin-top:8px" data-action="toggle" data-id="${t.id}" aria-label="${E.isDone(t) ? "Reopen" : "Complete"} task">${I.check}</button>
      <label for="tf-title" class="sr">Title</label><input class="title-inp" id="tf-title" data-tfield="title" value="${esc(t.title)}">
      <button class="star ${t.starred ? "on" : ""}" data-action="star" data-id="${t.id}" aria-label="Star">${I.star}</button>
    </div>
    <div class="field" style="margin-top:12px"><span class="lab">Stage · ${esc(wf?.icon || "")} ${esc(wf?.name || "")}</span><div class="stages">${E.stagesOf(t).map(s => `<button class="stage-chip ${s.key === E.stageOf(t).key ? "on" : ""}" style="--c:${s.color}" data-action="set-stage" data-v="${esc(s.key)}">${esc(s.name)}</button>`).join("")}</div></div>
    <div class="fgrid">
      <div class="field"><label for="tf-due">Due date</label><input class="inp" type="date" id="tf-due" data-tfield="due_date" value="${t.due_date || ""}"></div>
      <div class="field"><label for="tf-time">Time</label><input class="inp" type="time" id="tf-time" data-tfield="due_time" value="${fmtTime(t.due_time)}"></div>
      <div class="field"><label for="tf-rem">Reminder ${t.due_time ? "" : `<small class="muted">(set a time)</small>`}</label>${remindSelect("tf-rem", t.remind_before, `data-tfield="remind_before"`)}</div>
      <div class="field"><label for="tf-pri">Priority</label><select class="inp" id="tf-pri" data-tfield="priority">${["High", "Medium", "Low"].map(p => `<option ${t.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></div>
      <div class="field"><label for="tf-area">Area</label><select class="inp" id="tf-area" data-tfield="area">${AREAS.map(a => `<option ${t.area === a ? "selected" : ""}>${a}</option>`).join("")}</select></div>
      <div class="field"><label for="tf-wf">Workflow</label><select class="inp" id="tf-wf" data-tfield="workflow_id">${E.workflows().map(w => `<option value="${w.id}" ${w.id === wf?.id ? "selected" : ""}>${esc(w.icon)} ${esc(w.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="tf-rep">Repeat</label><select class="inp" id="tf-rep" data-tfield="repeat">${(() => { const base = [["", "Never"], ["daily", "Every day"], ["weekdays", "Every working day"], ["weekly", "Every week"], ["every:2w", "Every other week"], ["monthly", "Every month"], ["monthly:lastwd", "Last working day of the month"], ["monthly:firstwd", "First working day of the month"], ["monthly:last", "Last day of the month"], ["yearly", "Every year"]]; if (t.due_date) { const d = parseKey(t.due_date); base.splice(6, 0, [`monthly:${d.getDate()}`, `Monthly on the ${E.repeatLabel("monthly:" + d.getDate()).replace("monthly on the ", "")}`], [`weekly:${d.getDay()}`, `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d.getDay()]}`]); } if (t.repeat && !base.some(b => b[0] === t.repeat)) base.push([t.repeat, E.repeatLabel(t.repeat)]); return base.filter((b, i, a) => a.findIndex(x => x[0] === b[0]) === i).map(([v, l]) => `<option value="${v}" ${t.repeat === v ? "selected" : ""}>${esc(l[0].toUpperCase() + l.slice(1))}</option>`).join(""); })()}</select></div>
      ${members.length > 1 ? `<div class="field"><label for="tf-as">Assigned to</label><select class="inp" id="tf-as" data-tfield="assignee_id"><option value="">Nobody</option>${members.map(u => `<option value="${u}" ${t.assignee_id === u ? "selected" : ""}>${esc(nameOf(u))}${u === me() ? " (me)" : ""}</option>`).join("")}</select></div>` : ""}
      <div class="field"><label for="tf-est">Takes (minutes)</label><input class="inp" type="number" min="0" step="5" id="tf-est" data-tfield="estimate_min" value="${t.estimate_min ?? ""}" inputmode="numeric"></div>
    </div>
    ${energyField(t)}
    ${placeField(t)}
    ${customInputs(t)}
    ${depsField(t)}
    ${timeField(t)}
    <div class="field"><label for="tf-notes">Notes</label><textarea class="inp" id="tf-notes" data-tfield="notes" placeholder="Details, links, decisions…">${esc(t.notes)}</textarea></div>
    <div class="card" style="padding:14px;box-shadow:none">
      <div class="card-h" style="margin-bottom:8px"><h2>Steps ${pg ? `<span class="sub">${pg.done}/${pg.total} · ${Math.round(pg.pct * 100)}%</span>` : ""}</h2>${AI_ON ? `<button class="ai-btn" data-action="ai-breakdown" style="padding:6px 11px;font-size:12.5px"><span class="spark">✨</span>Break it down</button>` : ""}</div>
      ${pg ? `<div class="budget" style="padding:0 0 10px"><div class="track"><i style="width:${pg.pct * 100}%"></i></div></div>` : ""}
      <div class="tree">${stepTree(t.id)}</div>
      <div id="steps-status"></div>
      <div class="inline-add" style="margin-top:8px"><input id="step-new" placeholder="Add a step and press Enter" aria-label="New step"></div>
      <p class="muted" style="font-size:12px;margin:8px 2px 0">Steps can have their own steps, as many levels deep as you need. Tap a step to give it a date, owner or notes.</p>
    </div>
    <div class="card" style="padding:14px;box-shadow:none;margin-top:12px">
      <div class="card-h" style="margin-bottom:4px"><h2>Status & timeline</h2><span class="sub">${ups.length}</span></div>
      ${t.status_note ? `<div class="status-now"><span class="lab">Current status</span><p>${esc(t.status_note)}</p><small>${t.status_at ? timeAgo(t.status_at) : ""}${t.due_date ? ` · next: ${esc(dueLabel(t))}` : ""}</small></div>` : ""}
      <div class="activity">${ups.length ? ups.map(u => u.kind === "comment" ? `<div class="upd">${avatar(u.author_id, true)}<div class="bubble"><b>${esc(nameOf(u.author_id))}</b><small>${timeAgo(u.created_at)}</small><p>${esc(u.body)}</p>${u.new_due_date || u.new_due_time ? `<em class="next">→ Next: ${esc(dueLabel({ due_date: u.new_due_date || t.due_date, due_time: u.new_due_time || (u.new_due_date ? null : t.due_time) }))}</em>` : ""}</div></div>` : `<div class="upd sys"><i style="--c:${u.to_stage ? (E.stagesOf(t).find(s => s.key === u.to_stage)?.color || "var(--muted)") : "var(--muted)"}"></i><span>${esc(u.body)} · ${timeAgo(u.created_at)}</span></div>`).join("") : `<p class="muted" style="margin:0;font-size:13px">No updates yet. Add the latest status below. You can move the date and time at the same time, and every update stays here as a timeline.</p>`}</div>
      <div class="post status-form">
        <label for="upd-text" class="sr">Status update</label><textarea class="inp" id="upd-text" placeholder="What's the latest? e.g. Draft done, next is send for review, remind me Thursday 10am"></textarea>
        <div id="upd-preview" class="upd-preview"></div>
        <div class="fgrid upd-grid">
          <div class="field"><label for="upd-date">Next date</label><input class="inp" type="date" id="upd-date" value="${t.due_date || ""}"></div>
          <div class="field"><label for="upd-time">Time</label><input class="inp" type="time" id="upd-time" value="${fmtTime(t.due_time)}"></div>
          <div class="field"><label for="upd-rem">Reminder</label>${remindSelect("upd-rem", t.remind_before ?? 0)}</div>
          <div class="field"><label for="upd-stage">Stage</label><select class="inp" id="upd-stage">${E.stagesOf(t).map(s => `<option value="${esc(s.key)}" ${s.key === E.stageOf(t).key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
        </div>
        <button class="btn" data-action="post-update">Save update</button>
      </div>
    </div>
    ${isTeam() ? `<div class="card" style="padding:14px;box-shadow:none;margin-top:12px"><div class="card-h" style="margin-bottom:6px"><h2>💬 Chat</h2><span class="sub">${S.db.workspace_members.length} people in ${esc(ws()?.name || "this workspace")}</span></div>${chatPanel(t.id, "chat-in-task")}</div>` : ""}
    <div class="sheet-actions" style="margin-top:14px"><button class="btn danger" data-action="delete-task" data-id="${t.id}">Delete</button>${!E.isDone(t) ? `<button class="btn ghost" data-action="focus-task" data-id="${t.id}">⏱ Focus</button>` : ""}${E.childrenOf(t.id).length ? `<button class="btn ghost" data-action="tpl-save" data-id="${t.id}">📋 Save as template</button>` : ""}${!E.isDone(t) && isTeam() ? `<button class="btn ghost" data-action="ap-new" data-task="${t.id}">✅ Ask for approval</button>` : ""}${!E.isDone(t) && t.assignee_id && t.assignee_id !== me() && S.mode === "cloud" ? `<button class="btn ghost" data-action="nudge" data-id="${t.id}">⏰ Remind ${esc(nameOf(t.assignee_id).split(" ")[0])}</button>` : ""}<button class="btn" data-action="close-sheet">Done</button></div>
    <p class="muted" style="font-size:11.5px;text-align:center;margin:10px 0 0">Created ${timeAgo(t.created_at)} by ${esc(nameOf(t.created_by))}${t.completed_at ? ` · finished ${timeAgo(t.completed_at)}` : ""}</p>`;
  Object.entries(keep).forEach(([id, v]) => { const n = $("#" + id); if (n && v !== undefined && document.activeElement !== n) n.value = v; });
  Object.entries(sub).forEach(([id, v]) => { const n = $(`[data-sub-input="${id}"]`); if (n) n.value = v; });
  if (aeId) { const n = aeId.startsWith("sub:") ? $(`[data-sub-input="${aeId.slice(4)}"]`) : $("#" + aeId); if (n && !first) n.focus(); }
  if (manual.d && $("#upd-date")) $("#upd-date").dataset.manual = "1"; if (manual.t && $("#upd-time")) $("#upd-time").dataset.manual = "1";
  updatePreview(t);
  if (isTeam()) { const el = $("#chat-list-" + t.id); if (el) { if (chatAtEnd) el.scrollTop = el.scrollHeight; else el.scrollTop = chatTop; } if (chatUnread(t.id)) markRead(t.id); }
}
async function saveTaskField(el) {
  const t = task(U.sheet?.id); if (!t) return;
  const f = el.dataset.tfield; let v = el.value;
  if (f === "title") { v = v.trim(); if (!v) { el.value = t.title; return; } }
  if (f === "due_date" || f === "due_time" || f === "assignee_id" || f === "workflow_id") v = v || null;
  if (f === "estimate_min") v = v === "" ? null : Math.max(0, parseInt(v, 10) || 0);
  if (f === "remind_before") { v = parseInt(v, 10); if ((t.remind_before ?? 0) === v) return; }
  if ((t[f] ?? null) === v || (f === "due_time" && fmtTime(t[f]) === (v || ""))) return;
  await E.changeTask(t, { [f]: v });
}

/* ================= ROUTINE ================= */
function vRoutine() {
  const items = S.db.routine_items.filter(r => !r.archived).sort((a, b) => (a.time_of_day || "99").localeCompare(b.time_of_day || "99") || a.position - b.position);
  const today = routineToday(); const done = today.filter(r => logged(r)).length;
  const last30 = [...Array(30)].map((_, i) => addDays(new Date(), i - 29));
  const pct = today.length ? done / today.length : 0;
  const best = items.map(r => [r, streak(r)]).sort((a, b) => b[1] - a[1])[0];
  return `
  <div class="view-h"><div><h1>Daily routine</h1><p>Your habits and fixed times, tracked every day</p></div><button class="btn" data-action="routine-new">${I.plus}New item</button></div>
  <div class="grid g-2" style="margin-bottom:16px">${journalCardHTML()}${scoreCardHTML()}</div>
  <div class="grid g-hero">
    <div class="card hero"><div class="ring">${ring(pct)}<div class="lbl"><div><b class="num">${done}/${today.length}</b><small>done today</small></div></div></div>
      <div class="hero-copy"><h2>${pct === 1 ? "Routine complete 🎉" : "Keep the chain going"}</h2><p>${best && best[1] ? `Longest streak: ${esc(best[0].icon)} ${esc(best[0].name)}, ${best[1]} days.` : "Tick items as you do them. Streaks build from day one."}</p></div></div>
    <div class="card"><div class="card-h"><h2>Today</h2><span class="sub">${new Date().toLocaleDateString("en-GB", { weekday: "long" })}</span></div>
      <div class="list">${today.map(r => { const on = logged(r); return `<button class="rt ${on ? "on" : ""}" data-action="routine" data-id="${r.id}" aria-pressed="${on}"><span class="ic">${esc(r.icon)}</span><span class="t">${esc(r.name)}</span>${r.time_of_day ? `<span class="chip">${fmtTime(r.time_of_day)}</span>` : ""}<span class="check ${on ? "on" : ""}">${I.check}</span></button>`; }).join("") || `<p class="muted" style="margin:0">Nothing scheduled for today.</p>`}</div></div>
  </div>
  <div class="card mt"><div class="card-h"><h2>All items · last 30 days</h2><span class="sub">Tap an item to edit</span></div>
    <div class="list">${items.map(r => { const st = streak(r), bs = bestStreak(r); const n = last30.filter(d => logged(r, dkey(d))).length; const sched = last30.filter(d => r.days.includes(d.getDay())).length; return `<div class="li" style="display:block"><div style="display:flex;align-items:center;gap:12px"><span style="font-size:24px">${esc(r.icon)}</span><div class="grow" data-action="routine-edit" data-id="${r.id}" style="cursor:pointer"><b>${esc(r.name)}</b><small>${r.time_of_day ? fmtTime(r.time_of_day) + " · " : ""}${r.days.length === 7 ? "Every day" : r.days.map(d => DOW_S[d]).join(" ")} · ${st ? `🔥 ${st}-day streak · ` : ""}${bs > st ? `best ${bs} · ` : ""}${sched ? Math.round(n / sched * 100) : 0}% in 30 days</small></div></div>
      <div class="heat">${last30.map(d => `<i class="${logged(r, dkey(d)) ? "y" : ""} ${r.days.includes(d.getDay()) ? "" : "off"}" title="${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}"></i>`).join("")}</div></div>`; }).join("") || (emptyBox("No routine items", "Add habits like Workout, Reading or Prayer times.", I.routine) + starters("routine", ["Drink water", "Workout", "Read 10 pages", "Walk 8,000 steps", "Sleep by 11pm"]))}</div></div>${habitMonth()}${challengesCard()}`;
}
function routineSheet(r) {
  const isNew = !r; r = r || { id: uuid(), name: "", icon: "✅", time_of_day: null, days: [0, 1, 2, 3, 4, 5, 6], position: S.db.routine_items.length };
  U.sheet = { type: "routine" };
  openSheet(`<h2 id="sheet-title">${isNew ? "New routine item" : "Edit routine item"}</h2>
  <form data-form="routine" data-id="${r.id}" data-new="${isNew ? 1 : ""}">
    <div class="two"><div class="field" style="grid-column:span 1"><label for="rf-name">Name</label><input class="inp" id="rf-name" value="${esc(r.name)}" required autofocus placeholder="e.g. Workout"></div>
    <div class="field"><label for="rf-icon">Icon (emoji)</label><input class="inp" id="rf-icon" value="${esc(r.icon)}" maxlength="4"></div></div>
    <div class="field"><label for="rf-time">Time (optional)</label><input class="inp" type="time" id="rf-time" value="${fmtTime(r.time_of_day)}"></div>
    <div class="field"><span class="lab">Days</span><div class="daysel">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" class="${r.days.includes(d) ? "on" : ""}" data-day="${d}">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d].slice(0, 2)}</button>`).join("")}</div></div>
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="routine-del" data-id="${r.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Add" : "Save"}</button></div>
  </form>`);
}


/* ================= FREE TIME (home screen) =================
   Your working hours minus tasks that have a time (each takes its "Takes" minutes, 30 by default,
   15 for quick ones) and timed routines. Pick any of the next 7 days, then copy/share or book a slot. */
const FREE = (() => { const d = { start: "09:00", end: "18:00", min: 30 }; try { return { ...d, ...JSON.parse(localStorage.getItem("tb.free") || "{}") }; } catch (e) { return d; } })();
const saveFree = () => { try { localStorage.setItem("tb.free", JSON.stringify(FREE)); } catch (e) {} };
const toMin = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };
const minT = n => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const fmt12 = n => { let h = Math.floor(n / 60) % 24; const m = n % 60, ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${h}:${pad(m)} ${ap}`; };
const durTxt = n => n >= 60 ? `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ""}` : `${n}m`;
const taskMins = t => +t.estimate_min > 0 ? +t.estimate_min : /\bquick\b/i.test(t.title || "") ? 15 : 30;
function dayBusy(k) {
  const mine = t => !t.assignee_id || t.assignee_id === me();
  const items = S.db.tasks.filter(t => t.due_date === k && t.due_time && !E.isDone(t) && mine(t))
    .map(t => { const s = toMin(fmtTime(t.due_time)), d = taskMins(t); return { s, e: s + d, d, label: t.title, id: t.id, quick: d <= 15 }; });
  routineToday(parseKey(k)).filter(r => r.time_of_day).forEach(r => { const s = toMin(fmtTime(r.time_of_day)); items.push({ s, e: s + 15, d: 15, label: `${r.icon} ${r.name}`, quick: true }); });
  meetingsOn(k).filter(m => m.busy !== "FREE" && (!m.allDay || m.busy === "OOF" || m.busy === "BUSY")).forEach(m => items.push(m.allDay ? { s: 0, e: 1440, d: 1440, label: `📅 ${m.title} (all day)`, meet: true } : { s: m.sm, e: m.em, d: m.em - m.sm, label: `📅 ${m.title}`, meet: true }));
  return items.sort((a, b) => a.s - b.s);
}
/* Outlook / Microsoft 365 meetings (read-only copy from the connected calendar) */
function meetingsOn(k) {
  const d0 = parseKey(k).getTime(), d1 = addDays(parseKey(k), 1).getTime(), out = [];
  for (const e of S.db.calendar_events || []) {
    if (e.all_day) { const sd = String(e.start_at).slice(0, 10), ed = String(e.end_at).slice(0, 10); if (sd <= k && k < (ed > sd ? ed : sd + "~")) out.push({ ...e, allDay: true }); continue; }
    const s = new Date(e.start_at).getTime(), en = new Date(e.end_at).getTime();
    if (en <= d0 || s >= d1 || (en === s && (s < d0 || s >= d1))) continue;
    out.push({ ...e, sm: Math.max(0, Math.round((s - d0) / 6e4)), em: Math.min(1440, Math.max(Math.round((en - d0) / 6e4), Math.round((s - d0) / 6e4) + 1)) });
  }
  return out.sort((a, b) => (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || (a.sm ?? 0) - (b.sm ?? 0));
}
const hm = n => fmtTime(minT(Math.min(n, 1439)));
const meetRow = m => { const now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), live = !m.allDay && m.start_at.slice(0, 10) <= dkey() && new Date(m.start_at) <= now && now < new Date(m.end_at);
  return `<div class="mtg ${m.busy === "FREE" ? "free" : ""} ${live ? "live" : ""}"><div class="mt-t">${m.allDay ? "All day" : `${hm(m.sm)}<small>${hm(m.em)}</small>`}</div><div class="mt-b"><b>${esc(m.title)}</b><small>${[m.location, m.busy === "TENTATIVE" ? "Tentative" : m.busy === "OOF" ? "Out of office" : m.busy === "FREE" ? "Free" : "", m.recurring ? "Repeats" : ""].filter(Boolean).map(esc).join(" · ")}</small></div>${live ? `<span class="chip ok">Now</span>` : ""}</div>`; };
function meetingsCard() {
  if (!(S.db.calendar_events || []).length) return "";
  const k = dkey(), list = meetingsOn(k), now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
  const left = list.filter(m => m.allDay || m.em > nm), next = list.find(m => !m.allDay && m.sm > nm);
  return `<div class="card"><div class="card-h"><h2>📅 Today's meetings</h2><span class="sub">${list.length ? (next ? `Next at ${hm(next.sm)}` : left.length ? "" : "All done") : "None"}</span></div>
    ${list.length ? `<div class="mtgs">${list.map(meetRow).join("")}</div>` : `<p class="muted" style="margin:0">No meetings in your Outlook calendar today.</p>`}
    <p class="muted" style="font-size:12px;margin:8px 0 0">From your Outlook calendar · read only</p></div>`;
}
function freeSlots(k) {
  const S0 = toMin(FREE.start), S1 = Math.max(toMin(FREE.end), S0 + 30);
  if (!E.isWorkday(parseKey(k))) return { busy: dayBusy(k), gaps: [], slots: [], S0, S1, from: S1, off: E.holidayOn(k)?.name || "Day off" };
  let from = S0;
  if (k === dkey()) { const n = new Date(); from = Math.max(S0, Math.ceil((n.getHours() * 60 + n.getMinutes()) / 5) * 5); }
  const busy = dayBusy(k), gaps = []; let cur = from;
  for (const b of busy) { if (b.e <= cur) continue; if (b.s >= S1) break; if (b.s > cur) gaps.push([cur, Math.min(b.s, S1)]); cur = Math.max(cur, b.e); }
  if (cur < S1) gaps.push([cur, S1]);
  return { busy, gaps, slots: gaps.filter(([a, b]) => b - a >= FREE.min), S0, S1, from };
}
const dayName = k => parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
function freeText(keys) {
  const lines = [];
  for (const k of keys) { const { slots } = freeSlots(k); lines.push(`${dayName(k)}: ${slots.length ? slots.map(([a, b]) => `${fmt12(a)} – ${fmt12(b)}`).join(", ") : "no free time"}`); }
  return `My free times${keys.length === 1 ? "" : " (next 7 days)"}:\n${lines.join("\n")}`;
}
async function shareText(text, title) {
  if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ title, text }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(text); toast("Copied. Paste it in WhatsApp, email or Teams."); } catch (e) { toast("Couldn't copy here."); }
}
function freeCard() {
  const tk = dkey(); if (!U.freeDay || U.freeDay < tk) U.freeDay = tk;
  const k = U.freeDay, { busy, gaps, slots, S0, S1, from } = freeSlots(k), span = S1 - S0;
  const pct = n => Math.max(0, Math.min(100, (n - S0) / span * 100));
  const total = slots.reduce((s, [a, b]) => s + b - a, 0), dow = parseKey(k).getDay();
  const bar = `<div class="fbar" role="img" aria-label="Free and busy times">
    ${from > S0 ? `<i class="past" style="left:0;width:${pct(from)}%"></i>` : ""}
    ${gaps.map(([a, b]) => `<i class="${b - a >= FREE.min ? "free" : "gap"}" style="left:${pct(a)}%;width:${pct(b) - pct(a)}%" title="Free ${fmt12(a)} – ${fmt12(b)}"></i>`).join("")}
    ${busy.filter(b => b.e > S0 && b.s < S1).map(b => `<i class="busy ${b.meet ? "meet" : b.quick ? "quick" : ""}" style="left:${pct(b.s)}%;width:${Math.max(.8, pct(b.e) - pct(b.s))}%" title="${esc(b.label)} ${fmt12(b.s)}"></i>`).join("")}
  </div><div class="fticks"><span>${fmt12(S0)}</span><span>${fmt12(S0 + Math.round(span / 2 / 30) * 30)}</span><span>${fmt12(S1)}</span></div>`;
  return `<div class="card free-card">
    <div class="card-h"><h2>🕒 Free time</h2><span class="sub">${total ? `${durTxt(total)} free` : "Fully booked"}</span></div>
    <div class="fdays">${[...Array(7)].map((_, i) => { const d = addDays(new Date(), i), dk = dkey(d), f = freeSlots(dk).slots.reduce((s, [a, b]) => s + b - a, 0); const offD = !E.isWorkday(d), hol = E.holidayOn(dk); return `<button class="${dk === k ? "on" : ""} ${offD ? "wkend" : ""}" data-action="free-day" data-v="${dk}" ${hol ? `title="${esc(hol.name)}"` : ""}><small>${i === 0 ? "Today" : d.toLocaleDateString("en-GB", { weekday: "short" })}</small><b class="num">${d.getDate()}</b><em>${hol ? "Holiday" : offD ? "Off" : f ? durTxt(f) : "full"}</em></button>`; }).join("")}</div>
    ${bar}
    <div class="flegend"><span><i class="free"></i>Free</span><span><i class="busy"></i>Busy</span><span><i class="busy quick"></i>Quick task</span>${busy.some(b => b.meet) ? `<span><i class="busy meet"></i>Meeting</span>` : ""}${E.holidayOn(k) ? `<span class="chip">🎉 ${esc(E.holidayOn(k).name)}</span>` : !E.isWorkday(parseKey(k)) ? `<span class="chip">Day off</span>` : ""}</div>
    <div class="slots">${slots.length ? slots.map(([a, b]) => `<div class="slot"><div><b>${fmt12(a)} – ${fmt12(b)}</b><small>${durTxt(b - a)} free</small></div><button class="btn ghost" data-action="free-book" data-d="${k}" data-t="${minT(a)}">Book</button></div>`).join("")
      : !E.isWorkday(parseKey(k)) ? `<p class="muted" style="margin:4px 0">${E.holidayOn(k) ? `${esc(E.holidayOn(k).name)}: a public holiday` : "Not a working day"}${E.CAL.country ? ` in ${esc(CAL.countryName(E.CAL.country))}` : ""}. Change your working days in Settings → Region.</p>`
      : `<p class="muted" style="margin:4px 0">No free slot of ${durTxt(FREE.min)} or more ${k === tk ? "left today" : `on ${dayName(k)}`} between ${fmt12(S0)} and ${fmt12(S1)}.</p>`}</div>
    ${busy.length ? `<details class="fbusy"><summary>Busy: ${busy.length} item${busy.length > 1 ? "s" : ""}</summary>${busy.map(b => `<div ${b.id ? `data-action="open-task" data-id="${b.id}" role="button" tabindex="0"` : ""}><b>${fmt12(b.s)}</b><span>${esc(b.label)}</span><small>${durTxt(b.d)}</small></div>`).join("")}</details>` : ""}
    <div class="fact"><button class="btn" data-action="free-share" data-v="day">Share ${k === tk ? "today" : dayName(k)}</button><button class="btn ghost" data-action="free-share" data-v="week">Share next 7 days</button></div>
    <details class="fset"><summary>Working hours &amp; slot length</summary><div class="fgrid" style="margin-top:8px"><div class="field"><label for="free-start">From</label><input class="inp" type="time" id="free-start" value="${FREE.start}"></div><div class="field"><label for="free-end">To</label><input class="inp" type="time" id="free-end" value="${FREE.end}"></div></div>
      <div class="seg" role="group" aria-label="Shortest slot">${[15, 30, 60, 120].map(m => `<button class="${FREE.min === m ? "on" : ""}" data-action="free-min" data-v="${m}">${durTxt(m)}+</button>`).join("")}</div>
      <p class="muted" style="font-size:12.5px;margin:8px 0 0">Tasks block their “Takes” time (30 min if not set, 15 min for quick ones). Write “for 1 hour” or “quick” when adding a task.${(S.db.calendar_events || []).length ? " Outlook meetings marked Busy, Tentative or Away also count." : " Connect your Outlook calendar in Settings so meetings count too."}</p></details>
  </div>`;
}

/* ================= FUNDS (shared event / project money) ================= */
const F_CATS = ["General", "Food", "Transport", "Venue", "Decor", "Gifts", "Printing", "Supplies", "Contribution", "Donation", "Sponsorship", "Other"];
const fundOf = id => S.db.fund_projects.find(f => f.id === id);
const isFundOwner = f => f?.owner_id === me();
const fundRoleOf = f => !f ? null : f.owner_id === me() ? "owner" : S.db.fund_members.some(m => m.project_id === f.id && m.user_id === me() && m.role === "approver") ? "approver" : S.db.fund_members.some(m => m.project_id === f.id && m.user_id === me()) ? "member" : null;
const canReview = (f, x) => fundRoleOf(f) === "owner" || (fundRoleOf(f) === "approver" && x.created_by !== me());
const refOf = (f, x) => x.ref_no ? `${f?.ref_prefix || "FND"}-${String(x.ref_no).padStart(4, "0")}` : "";
const fMembers = f => S.db.fund_members.filter(m => m.project_id === f.id).sort((a, b) => (b.user_id === f.owner_id) - (a.user_id === f.owner_id) || a.name.localeCompare(b.name));
const fEntries = f => S.db.fund_entries.filter(x => x.project_id === f.id);
const myFundMember = f => S.db.fund_members.find(m => m.project_id === f.id && m.user_id === me());
const fmoney = (f, n) => `${f.currency} ${famt(n)}`;
const famt = n => { const v = Math.round((+n || 0) * 100) / 100; return v % 1 ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : nf.format(v); };
function fundStats(f) {
  const es = fEntries(f), ok = es.filter(x => x.status === "approved"), pend = es.filter(x => x.status === "pending");
  const sum = (arr, k) => arr.filter(x => x.kind === k).reduce((s, x) => s + +x.amount, 0);
  const people = fMembers(f).map(m => {
    const a = ok.filter(x => x.member_id === m.id), p = pend.filter(x => x.member_id === m.id), lim = m.limit_amount == null ? null : +m.limit_amount;
    const inn = sum(a, "in"), out = sum(a, "out"), pOut = sum(p, "out"), pIn = sum(p, "in");
    return { m, inn, out, pIn, pOut, pend: p.length, hand: inn - out, lim, left: lim == null ? null : lim - out, over: lim != null && out > lim, warn: lim != null && out + pOut > lim };
  });
  const byCat = {}; ok.forEach(x => { const c = byCat[x.category] = byCat[x.category] || { in: 0, out: 0 }; c[x.kind] += +x.amount; });
  const collected = sum(ok, "in"), spent = sum(ok, "out"), budget = +f.total_budget || 0;
  return { es, ok, pend, people, byCat, collected, spent, hand: collected - spent, budget, left: budget - spent, allocated: people.reduce((s, p) => s + (p.lim || 0), 0), pendIn: sum(pend, "in"), pendOut: sum(pend, "out"), overBudget: budget > 0 && spent > budget };
}
const fundsWaiting = () => S.db.fund_entries.filter(x => x.status === "pending" && canReview(fundOf(x.project_id), x)).length;
const stChip = s => s === "approved" ? `<span class="chip ok">Approved</span>` : s === "rejected" ? `<span class="chip bad">Rejected</span>` : `<span class="chip wait">Waiting</span>`;

function vFunds() {
  const f = U.fundId && fundOf(U.fundId);
  if (f) return vFundDetail(f);
  const list = [...S.db.fund_projects].sort((a, b) => (a.status === "closed") - (b.status === "closed") || b.created_at.localeCompare(a.created_at));
  return `<div class="view-h"><div><h1>Funds</h1><p>Budgets for events and projects, shared with the people who collect and spend</p></div>${moneyTabs("funds")}</div>
  <div style="display:flex;justify-content:flex-end;margin-bottom:12px"><button class="btn" data-action="fd-new">${I.plus}New fund</button></div>
  ${list.length ? `<div class="fund-grid">${list.map(x => { const st = fundStats(x), own = isFundOwner(x), p = st.budget ? Math.min(100, st.spent / st.budget * 100) : 0, waiting = own ? st.pend.length : st.pend.filter(e => e.created_by === me()).length, flags = st.people.filter(q => q.over).length;
    return `<button class="card fund-card hov ${x.status === "closed" ? "closed" : ""}" data-action="fd-open" data-id="${x.id}">
      <div class="fc-h"><b>${esc(x.name)}</b><span class="chip ${own ? "ok" : ""}">${own ? "Admin" : "Member"}</span>${x.status === "closed" ? `<span class="chip">Closed</span>` : ""}</div>
      ${x.description ? `<p class="muted fc-d">${esc(x.description)}</p>` : ""}
      <div class="fc-n"><div><small>Collected</small><b class="amt-in">${fmoney(x, st.collected)}</b></div><div><small>Spent</small><b class="amt-out">${fmoney(x, st.spent)}</b></div><div><small>In hand</small><b>${fmoney(x, st.hand)}</b></div></div>
      ${st.budget ? `<div class="budget ${st.overBudget ? "over" : p > 80 ? "warn" : ""}" style="padding:0"><div class="bh">Budget ${fmoney(x, st.budget)}<span class="num">${Math.round(st.spent / st.budget * 100)}% used</span></div><div class="track"><i style="width:${p}%"></i></div></div>` : ""}
      <div class="fc-f">${waiting ? `<span class="chip wait">⏳ ${waiting} waiting</span>` : ""}${flags ? `<span class="chip bad">⚠️ ${flags} over limit</span>` : ""}<span class="muted">${st.people.length} ${st.people.length === 1 ? "person" : "people"} · ${st.es.length} entries</span></div>
    </button>`; }).join("")}</div>`
    : `<div class="card">${emptyBox("No funds yet", "Create one for an event, trip, party or project. Set the total budget, add the people who collect or spend money, and give each a limit. You approve what they add, and you can download a PDF report any time.", I.money)}<div style="text-align:center;margin-top:12px"><button class="btn" data-action="fd-new">${I.plus}Create your first fund</button></div></div>`}`;
}

function vFundDetail(f) {
  const st = fundStats(f), own = isFundOwner(f), mm = myFundMember(f), cur = f.currency;
  const filt = U.fundFilter || "all", who = U.fundWho || "";
  let rows = [...st.es].filter(x => x.status !== "rejected" || filt === "rejected" || filt === "all");
  if (filt === "in" || filt === "out") rows = rows.filter(x => x.kind === filt && x.status !== "rejected");
  if (filt === "pending") rows = rows.filter(x => x.status === "pending");
  if (filt === "rejected") rows = rows.filter(x => x.status === "rejected");
  if (who) rows = rows.filter(x => x.member_id === who);
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed person";
  const rev = ["owner", "approver"].includes(fundRoleOf(f));
  const waiting = rev ? st.pend : st.pend.filter(x => x.created_by === me());
  if (U.fundTab === "reports") return fundHeader(f) + vFundReports(f);
  if (U.fundTab === "ledger") return fundHeader(f) + vFundLedger(f);
  const pb = st.budget ? Math.min(100, st.spent / st.budget * 100) : 0;
  const entryRow = x => { const canEdit = own || (x.created_by === me() && x.status === "pending"); return `<div class="row fe-row ${x.status}" style="--c:${x.kind === "in" ? "var(--green)" : "var(--red)"}">
      <div class="main" ${canEdit ? `data-action="fd-entry" data-id="${x.id}" role="button" tabindex="0"` : ""}><div class="t">${esc(x.title || x.category)}</div>
      <div class="meta"><span class="chip">${esc(mName(x.member_id))}</span><span class="chip">${esc(x.category)}</span><span class="chip">${parseKey(x.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>${stChip(x.status)}${x.ref_no ? `<span class="chip ref">${refOf(f, x)}</span>` : ""}${fcOf(x.id).length ? `<span class="chip">💬 ${fcOf(x.id).length}</span>` : ""}${x.note ? `<span class="chip">📝 ${esc(x.note.slice(0, 30))}</span>` : ""}${x.status === "rejected" && x.review_note ? `<span class="chip bad">${esc(x.review_note.slice(0, 40))}</span>` : ""}</div></div>
      <span class="${x.kind === "in" ? "amt-in" : "amt-out"}">${x.kind === "in" ? "+" : "−"}${famt(x.amount)}</span></div>`; };
  return `<div class="view-h"><div><button class="link" data-action="fd-back" style="margin-bottom:6px;font-weight:700">‹ All funds</button><h1>${esc(f.name)}</h1><p>${own ? "You're the admin" : "Admin: " + esc(fMembers(f).find(m => m.user_id === f.owner_id)?.name || "the creator")} · ${cur}${f.status === "closed" ? " · Closed" : ""}</p></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${f.status === "active" && (own || mm) ? `<button class="btn" data-action="fd-entry">${I.plus}Add entry</button>` : ""}<button class="btn ghost" data-action="fd-pdf" data-id="${f.id}">📄 PDF report</button>${own ? `<button class="btn ghost" data-action="fd-edit" data-id="${f.id}">Edit</button>` : ""}</div></div>
  ${f.description ? `<p class="muted" style="margin:-4px 0 14px">${esc(f.description)}</p>` : ""}
  ${fundTabs(f)}
  <div class="grid g-stats fund-stats">
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>Budget</div><div class="v num">${famt(st.budget)}</div><div class="d">${st.allocated ? `${famt(st.allocated)} given as limits` : cur}</div></div>
    <div class="card stat" style="--c:var(--green)"><div class="k"><i></i>Collected</div><div class="v num">${famt(st.collected)}</div><div class="d">${st.pendIn ? `+${famt(st.pendIn)} waiting` : "Approved"}</div></div>
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>Spent</div><div class="v num">${famt(st.spent)}</div><div class="d">${st.pendOut ? `+${famt(st.pendOut)} waiting` : "Approved"}</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>Cash in hand</div><div class="v num">${famt(st.hand)}</div><div class="d">Collected − spent</div></div>
    <div class="card stat" style="--c:${st.left < 0 ? "var(--red)" : "var(--blue)"}"><div class="k"><i></i>Budget left</div><div class="v num" style="${st.left < 0 ? "color:var(--red)" : ""}">${famt(st.left)}</div><div class="d">${st.budget ? (st.overBudget ? "⚠️ Over budget" : `${Math.round(pb)}% used`) : "No total budget set"}</div></div>
  </div>
  ${st.budget ? `<div class="card mt"><div class="budget ${st.overBudget ? "over" : pb > 80 ? "warn" : ""}" style="padding:0"><div class="bh">Budget used<span class="num">${famt(st.spent)} / ${famt(st.budget)}</span></div><div class="track"><i style="width:${pb}%"></i></div></div></div>` : ""}
  ${waiting.length ? `<div class="card mt fund-wait"><div class="card-h"><h2>⏳ ${rev ? "Waiting for approval" : "Your entries waiting for approval"}</h2>${rev && waiting.filter(x => canReview(f, x)).length > 1 ? `<button class="btn ghost" data-action="fd-approve-all" data-id="${f.id}" style="padding:7px 12px">Approve all ${waiting.length}</button>` : `<span class="sub">${waiting.length}</span>`}</div>
    <div class="list">${waiting.map(x => { const p = st.people.find(q => q.m.id === x.member_id), willOver = x.kind === "out" && p && p.lim != null && p.out + +x.amount > p.lim;
      return `<div class="li fw-row"><div class="grow" ${own ? `data-action="fd-entry" data-id="${x.id}" role="button" tabindex="0"` : ""}><b>${x.kind === "in" ? "Collected" : "Spent"} ${fmoney(f, x.amount)} · ${esc(x.title || x.category)}</b><small>${esc(mName(x.member_id))} · ${esc(x.category)} · ${parseKey(x.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${x.note ? " · " + esc(x.note) : ""}</small>${willOver ? `<small class="flag">⚠️ Takes ${esc(p.m.name)} over their limit: ${famt(p.out + +x.amount)} of ${famt(p.lim)}</small>` : ""}</div>
      ${canReview(f, x) ? `<div class="fw-btns"><button class="btn" data-action="fd-approve" data-id="${x.id}" style="padding:7px 12px">Approve</button><button class="btn ghost" data-action="fd-reject" data-id="${x.id}" style="padding:7px 12px">Reject</button></div>` : `<button class="btn ghost" data-action="fd-entry" data-id="${x.id}" style="padding:7px 12px">Edit</button>`}</div>`; }).join("")}</div></div>` : ""}
  <div class="card mt"><div class="card-h"><h2>👥 People</h2>${own ? `<button class="btn ghost" data-action="fd-person" style="padding:7px 12px">${I.plus}Add person</button>` : ""}</div>
    <div class="ftable-wrap"><table class="ftable"><thead><tr><th>Person</th><th>Limit</th><th>Collected</th><th>Spent</th><th>In hand</th><th>Limit left</th></tr></thead><tbody>
    ${st.people.map(p => `<tr class="${p.over ? "over" : p.warn ? "warn" : ""}" ${own ? `data-action="fd-person" data-id="${p.m.id}" role="button" tabindex="0"` : ""}>
      <td><b>${esc(p.m.name)}</b>${p.m.user_id === f.owner_id ? ` <span class="chip ok">Admin</span>` : p.m.user_id ? "" : ` <span class="chip">No app</span>`}${p.pend ? ` <span class="chip wait">${p.pend} waiting</span>` : ""}</td>
      <td>${p.lim == null ? "—" : famt(p.lim)}</td><td class="amt-in">${famt(p.inn)}</td><td class="amt-out">${famt(p.out)}</td><td>${famt(p.hand)}</td>
      <td>${p.lim == null ? "—" : `${p.over ? "⚠️ " : ""}${famt(p.left)}`}</td></tr>`).join("")}
    </tbody><tfoot><tr><td>Total</td><td>${st.allocated ? famt(st.allocated) : "—"}</td><td>${famt(st.collected)}</td><td>${famt(st.spent)}</td><td>${famt(st.hand)}</td><td></td></tr></tfoot></table></div>
    ${st.budget && st.allocated > st.budget ? `<p class="flag" style="margin:10px 0 0">⚠️ Limits given (${famt(st.allocated)}) are more than the total budget (${famt(st.budget)}).</p>` : ""}
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">In hand = what they collected minus what they spent. A minus means the fund owes them. Only approved entries count; waiting ones are shown separately.</p></div>
  ${Object.keys(st.byCat).length ? `<div class="card mt"><div class="card-h"><h2>🗂️ By category</h2></div><div class="list">${Object.entries(st.byCat).sort((a, b) => (b[1].out + b[1].in) - (a[1].out + a[1].in)).map(([c, v]) => `<div class="li"><div class="grow"><b>${esc(c)}</b></div>${v.in ? `<span class="amt-in">+${famt(v.in)}</span>` : ""}${v.out ? `<span class="amt-out" style="margin-left:10px">−${famt(v.out)}</span>` : ""}</div>`).join("")}</div></div>` : ""}
  <div class="card mt"><div class="card-h"><h2>Entries</h2><span class="sub">${rows.length}</span></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><div class="seg fund-filter" role="group" aria-label="Show">${[["all", "All"], ["in", "Collected"], ["out", "Spent"], ["pending", "Waiting"], ["rejected", "Rejected"]].map(([v, l]) => `<button class="${filt === v ? "on" : ""}" data-action="fd-filter" data-v="${v}">${l}</button>`).join("")}</div>
      <select class="inp" id="fd-who" style="width:auto;padding:7px 10px" aria-label="Person"><option value="">Everyone</option>${fMembers(f).map(m => `<option value="${m.id}" ${who === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select></div>
    <div class="list money-list">${rows.length ? rows.map(entryRow).join("") : `<p class="muted" style="margin:0">Nothing here yet.${f.status === "active" && (own || mm) ? " Tap “Add entry” to record money collected or spent." : ""}</p>`}</div></div>`;
}

function fundSheet(f) {
  const isNew = !f; f = f || { id: uuid(), name: "", description: "", total_budget: "", currency: CURRENCY || "AED", status: "active" };
  U.sheet = { type: "fund" };
  openSheet(`<h2 id="sheet-title">${isNew ? "New fund" : "Edit fund"}</h2>
  <form data-form="fd-fund" data-id="${f.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><label for="fd-name">Name</label><input class="inp" id="fd-name" required maxlength="120" value="${esc(f.name)}" placeholder="e.g. Annual staff party, Family Eid trip, Office renovation"></div>
    <div class="field"><label for="fd-desc">Description (optional)</label><textarea class="inp" id="fd-desc" maxlength="500" placeholder="What the money is for">${esc(f.description)}</textarea></div>
    <div class="fgrid"><div class="field"><label for="fd-budget">Total budget</label><input class="inp num" id="fd-budget" inputmode="decimal" value="${f.total_budget === "" ? "" : esc(f.total_budget)}" placeholder="0"></div>
    <div class="field"><label for="fd-cur">Currency</label><input class="inp" id="fd-cur" maxlength="8" value="${esc(f.currency)}"></div></div>
    <div class="field"><label for="fd-cats">Category budgets <span class="muted">(optional, one per line)</span></label><textarea class="inp" id="fd-cats" rows="3" placeholder="Food: 2000&#10;Transport: 500&#10;Decor: 800">${esc(Object.entries(f.cat_budgets || {}).map(([k, v]) => `${k}: ${v}`).join("\n"))}</textarea></div>
    <div class="field"><label for="fd-ref">Reference prefix</label><input class="inp" id="fd-ref" maxlength="6" value="${esc(f.ref_prefix || "FND")}" style="text-transform:uppercase;max-width:140px"><small class="muted" style="display:block;margin-top:4px">Approved entries are posted with numbers like ${esc(f.ref_prefix || "FND")}-0001.</small></div>
    ${isNew ? `<p class="muted" style="font-size:13px;margin:0 0 10px">You'll be the admin: you add people, set their limits and approve what they add.</p>` : `<div class="field"><span class="lab">Status</span>${picks("fdst", [["active", "Active"], ["closed", "Closed (no new entries)"]], f.status)}</div>`}
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="fd-delete" data-id="${f.id}">Delete fund</button>`}<button class="btn" type="submit">${isNew ? "Create fund" : "Save"}</button></div>
  </form>`);
}

function personSheet(f, m) {
  const isNew = !m; m = m || { id: uuid(), name: "", user_id: null, limit_amount: null };
  const inFund = new Set(fMembers(f).map(x => x.user_id).filter(Boolean));
  const known = S.db.profiles.filter(p => p.id !== me() && (!inFund.has(p.id) || p.id === m.user_id));
  const isOwnerRow = m.user_id === f.owner_id;
  U.sheet = { type: "fund-person", fund: f.id, linked: m.user_id ? { id: m.user_id, name: m.name } : null };
  openSheet(`<h2 id="sheet-title">${isNew ? "Add person" : esc(m.name)}</h2>
  <form data-form="fd-person" data-id="${m.id}" data-new="${isNew ? 1 : ""}">
    ${isOwnerRow ? "" : `<div class="field"><label for="fp-link">Uses TaskerBay?</label><select class="inp" id="fp-link"><option value="">No, just track them by name</option>${known.map(p => `<option value="${p.id}" ${m.user_id === p.id ? "selected" : ""}>${esc(p.full_name || p.email)}</option>`).join("")}${m.user_id && !known.some(p => p.id === m.user_id) ? `<option value="${m.user_id}" selected>${esc(m.name)} (TaskerBay)</option>` : ""}<option value="email">Someone else, find by email…</option></select></div>
    <div class="field" id="fp-email-f" style="display:none"><label for="fp-email">Their TaskerBay email</label><div style="display:flex;gap:8px"><input class="inp" id="fp-email" type="email" placeholder="name@example.com"><button type="button" class="btn ghost" data-action="fd-find">Find</button></div><small class="muted" id="fp-found"></small></div>`}
    <div class="field"><label for="fp-name">Name</label><input class="inp" id="fp-name" required maxlength="80" value="${esc(m.name)}" placeholder="e.g. Ahmed"></div>
    ${isOwnerRow ? "" : `<div class="field"><span class="lab">Role</span><div class="seg" id="fp-role"><button type="button" class="${m.role !== "approver" ? "on" : ""}" data-action="fp-role" data-v="member">Member</button><button type="button" class="${m.role === "approver" ? "on" : ""}" data-action="fp-role" data-v="approver">Approver</button></div>
      <small class="muted" style="display:block;margin-top:4px">Approvers can approve or reject other people's entries, like you. Their own entries still need someone else's approval. They need TaskerBay.</small></div>`}
    <div class="field"><label for="fp-limit">Spending limit (${esc(f.currency)}, optional)</label><input class="inp num" id="fp-limit" inputmode="decimal" value="${m.limit_amount == null ? "" : esc(m.limit_amount)}" placeholder="No limit"></div>
    <p class="muted" style="font-size:13px;margin:0 0 10px">${isOwnerRow ? "This is you, the admin." : "People who use TaskerBay can add their own entries; you approve them. For people without the app, you add entries for them."} If their approved spending goes over the limit, they're flagged in red.</p>
    <div class="sheet-actions">${isNew || isOwnerRow ? "" : `<button type="button" class="btn danger" data-action="fd-person-del" data-id="${m.id}">Remove</button>`}<button class="btn" type="submit">${isNew ? "Add person" : "Save"}</button></div>
  </form>`);
}

function fundEntrySheet(f, x) {
  const own = isFundOwner(f), mm = myFundMember(f), isNew = !x;
  x = x || { id: uuid(), kind: "out", amount: "", member_id: own ? (U.fundWho || mm?.id) : mm?.id, title: "", category: "General", date: dkey(), note: "", status: own ? "approved" : "pending" };
  const cats = [...new Set([...F_CATS, ...fEntries(f).map(e => e.category)])];
  U.sheet = { type: "fund-entry", fund: f.id };
  openSheet(`<h2 id="sheet-title">${isNew ? "Add entry" : "Entry"}</h2>
  <form data-form="fd-entry" data-id="${x.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><span class="lab">Type</span>${picks("fekind", [["out", "💸 Spent"], ["in", "💰 Collected / received"]], x.kind)}</div>
    <div class="fgrid"><div class="field"><label for="fe-amt">Amount (${esc(f.currency)})</label><input class="inp num" id="fe-amt" inputmode="decimal" required value="${esc(x.amount)}" placeholder="0.00" ${isNew ? "autofocus" : ""}></div>
    <div class="field"><label for="fe-date">Date</label><input class="inp" type="date" id="fe-date" value="${x.date}"></div></div>
    <div class="field"><label for="fe-who">Person</label>${own ? `<select class="inp" id="fe-who">${fMembers(f).map(m => `<option value="${m.id}" ${m.id === x.member_id ? "selected" : ""}>${esc(m.name)}${m.user_id === me() ? " (me)" : ""}</option>`).join("")}</select>` : `<input class="inp" disabled value="${esc(mm?.name || "Me")}"><input type="hidden" id="fe-who" value="${mm?.id || ""}">`}</div>
    <div class="field"><label for="fe-title">What for</label><input class="inp" id="fe-title" maxlength="140" value="${esc(x.title)}" placeholder="e.g. Cake from bakery, Contribution from Ali"></div>
    <div class="field"><label for="fe-cat">Category</label><input class="inp" id="fe-cat" list="fe-cats" maxlength="40" value="${esc(x.category)}"><datalist id="fe-cats">${cats.map(c => `<option value="${esc(c)}">`).join("")}</datalist></div>
    <div class="field"><label for="fe-note">Note (optional)</label><input class="inp" id="fe-note" maxlength="300" value="${esc(x.note)}" placeholder="Receipt no., paid by card, etc."></div>
    <p class="muted" id="fe-warn" style="font-size:13px;margin:0 0 10px">${own ? "Entries you add are approved straight away." : "The admin will review this. You can edit or delete it until it's approved."}</p>
    ${!isNew && x.status !== "pending" ? `<p style="margin:0 0 10px">${stChip(x.status)}${x.review_note ? ` <span class="muted">${esc(x.review_note)}</span>` : ""}</p>` : ""}
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="fd-entry-del" data-id="${x.id}">Delete</button>`}
      ${!own && !isNew && x.status === "pending" && canReview(f, x) ? `<button type="button" class="btn ghost" data-action="fd-reject" data-id="${x.id}">Reject</button><button type="button" class="btn" data-action="fd-approve" data-id="${x.id}">Approve</button>` : own && !isNew && x.status === "pending" ? `<button type="button" class="btn ghost" data-action="fd-reject" data-id="${x.id}">Reject</button><button class="btn" type="submit" data-approve="1">Save &amp; approve</button>` : `<button class="btn" type="submit">${isNew ? (own ? "Add" : "Send for approval") : "Save"}</button>`}</div>
  </form>${isNew ? "" : fundThread(f, x)}`);
  warnLimit();
}
function warnLimit() {
  const f = fundOf(U.sheet?.fund), w = $("#fe-warn"); if (!f || !w) return;
  const amt = parseFloat(($("#fe-amt")?.value || "").replace(/,/g, "")) || 0, kind = pickVal("fekind"), mid = $("#fe-who")?.value;
  const p = fundStats(f).people.find(q => q.m.id === mid), id = $("#sheet form")?.dataset.id, cur = S.db.fund_entries.find(e => e.id === id);
  const base = p ? p.out - (cur && cur.status === "approved" && cur.kind === "out" ? +cur.amount : 0) : 0;
  if (kind === "out" && p && p.lim != null && base + amt > p.lim) { w.className = "flag"; w.textContent = `⚠️ This takes ${p.m.name} over their limit: ${famt(base + amt)} of ${famt(p.lim)}. It will be flagged.`; }
  else { w.className = "muted"; w.textContent = isFundOwner(f) ? "Entries you add are approved straight away." : "The admin will review this. You can edit or delete it until it's approved."; }
}
function rejectSheet(x) {
  U.sheet = { type: "fund-reject", fund: x.project_id };
  openSheet(`<h2 id="sheet-title">Reject entry</h2><form data-form="fd-reject" data-id="${x.id}">
    <p class="muted" style="margin:-4px 0 12px">${x.kind === "in" ? "Collected" : "Spent"} ${fmoney(fundOf(x.project_id), x.amount)} · ${esc(x.title || x.category)}</p>
    <div class="field"><label for="fr-why">Reason (they'll see this)</label><input class="inp" id="fr-why" maxlength="200" placeholder="e.g. No receipt, not part of this budget" autofocus></div>
    <div class="sheet-actions"><button class="btn danger" type="submit">Reject</button></div></form>`);
}

/* PDF report: built in the browser, nothing is uploaded */
async function fundPdf(f) {
  const { Report } = await import("./pdf.js");
  const st = fundStats(f), cur = f.currency, mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed";
  const r = new Report({ title: f.name, subtitle: `Fund report · ${cur} · ${f.status === "closed" ? "Closed · " : ""}Admin: ${fMembers(f).find(m => m.user_id === f.owner_id)?.name || ""} · Generated ${new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`, footer: `TaskerBay · ${f.name} · Approved entries only unless marked Waiting` });
  if (f.description) r.note(f.description, [70, 80, 92]);
  r.heading("Summary");
  const red = [200, 40, 40], green = [22, 140, 80];
  r.boxes([["Total budget", `${cur} ${famt(st.budget)}`], ["Collected", `${cur} ${famt(st.collected)}`, green], ["Spent", `${cur} ${famt(st.spent)}`, red], ["Cash in hand", `${cur} ${famt(st.hand)}`], ["Budget left", `${cur} ${famt(st.left)}`, st.left < 0 ? red : null], ["Waiting approval", st.pend.length ? `${st.pend.length} · +${famt(st.pendIn)} / -${famt(st.pendOut)}` : "None"]]);
  if (st.overBudget) r.note(`Over budget by ${cur} ${famt(st.spent - st.budget)}.`, red);
  r.heading("People");
  r.table([{ h: "Person", w: .27, bold: true }, { h: "Limit", w: .13, align: "right" }, { h: "Collected", w: .15, align: "right" }, { h: "Spent", w: .15, align: "right" }, { h: "In hand", w: .14, align: "right" }, { h: "Limit left", w: .16, align: "right" }],
    st.people.map(p => [p.m.name + (p.m.user_id === f.owner_id ? " (admin)" : ""), p.lim == null ? "-" : famt(p.lim), famt(p.inn), famt(p.out), famt(p.hand), p.lim == null ? "-" : (p.over ? "OVER " : "") + famt(p.left)]),
    { rowColor: (row, i) => st.people[i]?.over ? red : null, total: ["Total", st.allocated ? famt(st.allocated) : "-", famt(st.collected), famt(st.spent), famt(st.hand), ""] });
  const flagged = st.people.filter(p => p.over);
  if (flagged.length) r.note(`Over their limit: ${flagged.map(p => `${p.m.name} (${famt(p.out)} of ${famt(p.lim)})`).join(", ")}.`, red);
  if (Object.keys(st.byCat).length) {
    r.heading("By category");
    const cats = Object.entries(st.byCat).sort((a, b) => b[1].out - a[1].out);
    r.table([{ h: "Category", w: .5, bold: true }, { h: "Collected", w: .25, align: "right" }, { h: "Spent", w: .25, align: "right" }], cats.map(([c, v]) => [c, v.in ? famt(v.in) : "-", v.out ? famt(v.out) : "-"]), { total: ["Total", famt(st.collected), famt(st.spent)] });
  }
  r.heading("All entries");
  const es = st.es.filter(x => x.status !== "rejected").sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
  if (es.length) r.table([{ h: "Date", w: .12 }, { h: "Person", w: .17 }, { h: "Type", w: .11 }, { h: "Category", w: .13 }, { h: "Description", w: .25 }, { h: "Amount", w: .12, align: "right" }, { h: "Status", w: .10 }],
    es.map(x => [parseKey(x.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }), mName(x.member_id), x.kind === "in" ? "Collected" : "Spent", x.category, x.title + (x.note ? ` (${x.note})` : ""), (x.kind === "in" ? "+" : "-") + famt(x.amount), x.status === "approved" ? "Approved" : "Waiting"]),
    { rowColor: (row, i) => es[i].status === "pending" ? [150, 110, 0] : null });
  else r.note("No entries yet.");
  const rej = st.es.filter(x => x.status === "rejected");
  if (rej.length) { r.heading("Rejected (not counted)"); r.table([{ h: "Date", w: .12 }, { h: "Person", w: .18 }, { h: "Description", w: .35 }, { h: "Amount", w: .13, align: "right" }, { h: "Reason", w: .22 }], rej.map(x => [parseKey(x.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }), mName(x.member_id), x.title || x.category, (x.kind === "in" ? "+" : "-") + famt(x.amount), x.review_note || ""])); }
  const blob = r.blob(), name = `${f.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "fund"}-report-${dkey()}.pdf`;
  const file = new File([blob], name, { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ files: [file], title: `${f.name} report` }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast("PDF report downloaded.");
}

async function fundAction(act, a, id) {
  switch (act) {
    case "free-day": U.freeDay = a.dataset.v; render(); return true;
    case "free-min": FREE.min = +a.dataset.v; saveFree(); render(); return true;
    case "free-book": closeSheet(); setTimeout(() => newTaskSheet({ due_date: a.dataset.d, due_time: a.dataset.t }), 10); return true;
    case "free-share": { const k = U.freeDay || dkey(); await shareText(freeText(a.dataset.v === "week" ? [...Array(7)].map((_, i) => dkey(addDays(new Date(), i))) : [k]), "My free time"); return true; }
    case "fd-new": fundSheet(); return true;
    case "fd-open": U.fundId = id; U.fundFilter = "all"; U.fundWho = ""; U.fundTab = "overview"; U.fundRepWho = ""; U.fundRepCat = ""; history.replaceState(null, "", "#funds"); render(true); scrollTo({ top: 0 }); return true;
    case "fd-back": U.fundId = null; render(true); return true;
    case "fd-edit": fundSheet(fundOf(id)); return true;
    case "fd-filter": U.fundFilter = a.dataset.v; render(); return true;
    case "fd-tab": U.fundTab = a.dataset.v; render(); scrollTo({ top: 0 }); return true;
    case "fd-per": U.fundPer = a.dataset.v; render(); return true;
    case "fr-csv": { const f = fundOf(U.fundId); if (f) fundCsv(f); return true; }
    case "fr-pdf": { const f = fundOf(U.fundId); if (!f) return true; a.disabled = true; try { await fundReportPdf(f); } catch (e) { toast("Couldn't make the PDF: " + (e.message || e)); } a.disabled = false; return true; }
    case "fp-role": a.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === a)); return true;
    case "fd-pdf": { const f = fundOf(id); if (!f) return true; a.disabled = true; try { await fundPdf(f); } catch (e) { toast("Couldn't make the PDF: " + (e.message || e)); } a.disabled = false; return true; }
    case "fd-person": { const f = fundOf(U.fundId); if (f && isFundOwner(f)) personSheet(f, id ? S.db.fund_members.find(m => m.id === id) : null); return true; }
    case "fd-entry": { const f = fundOf(U.fundId); if (!f) return true; const x = id ? S.db.fund_entries.find(e => e.id === id) : null; if (!x && f.status === "closed") { toast("This fund is closed."); return true; } if (!x && !isFundOwner(f) && !myFundMember(f)) return true; fundEntrySheet(f, x); return true; }
    case "fd-approve": { const x = S.db.fund_entries.find(e => e.id === id); if (!x) return true; await update("fund_entries", x, { status: "approved", review_note: "", reviewed_by: me(), reviewed_at: new Date().toISOString() }); buzz(15); toast("Approved."); return true; }
    case "fd-approve-all": { const xs = S.db.fund_entries.filter(e => e.project_id === id && e.status === "pending" && canReview(fundOf(id), e)); for (const x of xs) await update("fund_entries", x, { status: "approved", review_note: "", reviewed_by: me(), reviewed_at: new Date().toISOString() }); toast(`Approved ${xs.length} entries.`); return true; }
    case "fd-reject": { const x = S.db.fund_entries.find(e => e.id === id); if (x) rejectSheet(x); return true; }
    case "fd-find": {
      const addr = $("#fp-email")?.value.trim(), out = $("#fp-found"); if (!addr) return true;
      try { const r = await api.rpc("fund_find_user", { addr }); const u = Array.isArray(r) ? r[0] : r;
        if (u?.id) { U.sheet.linked = { id: u.id, name: u.full_name }; out.textContent = `✓ Found ${u.full_name}. They'll get a notice when you save.`; if (!$("#fp-name").value.trim()) $("#fp-name").value = u.full_name; }
        else { U.sheet.linked = null; out.textContent = "No approved TaskerBay account uses that email. You can still add them by name only."; } }
      catch (e) { out.textContent = "Couldn't search right now."; }
      return true;
    }
    case "fd-person-del": {
      const m = S.db.fund_members.find(x => x.id === id); if (!m) return true;
      const n = S.db.fund_entries.filter(e => e.member_id === m.id).length;
      if (n && a.dataset.sure !== "1") { a.dataset.sure = "1"; a.textContent = `Remove + delete ${n} entries?`; return true; }
      closeSheet(); await remove("fund_members", m); S.db.fund_entries = S.db.fund_entries.filter(e => e.member_id !== m.id); render(); toast(`${m.name} removed.`); return true;
    }
    case "fd-entry-del": { const x = S.db.fund_entries.find(e => e.id === id); if (!x) return true; if (a.dataset.sure !== "1") { a.dataset.sure = "1"; a.textContent = "Tap again to delete"; return true; } closeSheet(); await remove("fund_entries", x); toast("Entry deleted."); return true; }
    case "fd-delete": {
      const f = fundOf(id); if (!f) return true;
      if (a.dataset.sure !== "1") { a.dataset.sure = "1"; a.textContent = "Delete everything? Tap again"; return true; }
      closeSheet(); U.fundId = null; await remove("fund_projects", f);
      S.db.fund_members = S.db.fund_members.filter(m => m.project_id !== f.id); S.db.fund_entries = S.db.fund_entries.filter(x => x.project_id !== f.id);
      render(true); toast(`“${f.name}” deleted.`); return true;
    }
  }
  return false;
}

async function fundSubmit(kind, f, e) {
  const num = v => { const n = parseFloat(String(v || "").replace(/,/g, "")); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
  if (kind === "fd-fund") {
    const old = fundOf(f.dataset.id), name = $("#fd-name").value.trim(); if (!name) return;
    const budget = num($("#fd-budget").value) ?? 0; if (budget < 0) { toast("Budget can't be negative."); return; }
    const row = { id: f.dataset.id, name, description: $("#fd-desc").value.trim(), total_budget: budget, currency: ($("#fd-cur").value.trim() || "AED").toUpperCase().slice(0, 8), status: old ? (pickVal("fdst") || old.status) : "active",
      ref_prefix: ($("#fd-ref").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "FND").slice(0, 6),
      cat_budgets: Object.fromEntries($("#fd-cats").value.split("\n").map(l => l.match(/^\s*(.+?)\s*[:=-]\s*([\d,.]+)\s*$/)).filter(Boolean).map(m => [m[1].slice(0, 40), num(m[2])]).filter(x => x[1] > 0).slice(0, 30)) };
    closeSheet();
    if (old) { await update("fund_projects", old, { ...row, updated_at: new Date().toISOString() }); toast("Saved."); }
    else {
      const now = new Date().toISOString();
      await insert("fund_projects", { ...row, owner_id: me(), created_at: now, updated_at: now });
      if (api.reloadFunds) await api.reloadFunds().catch(() => {}); // the server adds you as the first person
      U.fundId = row.id; render(true); toast("Fund created. Add the people next."); setTimeout(() => personSheet(fundOf(row.id)), 350);
    }
    return;
  }
  if (kind === "fd-person") {
    const fund = fundOf(U.sheet.fund), old = S.db.fund_members.find(m => m.id === f.dataset.id); if (!fund) return;
    const name = $("#fp-name").value.trim(); if (!name) return;
    const lim = $("#fp-limit").value.trim() === "" ? null : num($("#fp-limit").value); if (lim != null && lim < 0) { toast("Limit can't be negative."); return; }
    let user_id = old?.user_id || null; const sel = $("#fp-link");
    if (sel) { if (sel.value === "email") user_id = U.sheet.linked?.id || null; else user_id = sel.value || null; }
    if (user_id && fMembers(fund).some(m => m.user_id === user_id && m.id !== f.dataset.id)) { toast("That person is already in this fund."); return; }
    closeSheet();
    const role = user_id && $("#fp-role .on")?.dataset.v === "approver" ? "approver" : "member";
    const row = { id: f.dataset.id, project_id: fund.id, user_id, name, limit_amount: lim, role };
    if (old) await update("fund_members", old, row); else await insert("fund_members", { ...row, created_at: new Date().toISOString() });
    toast(old ? "Saved." : `${name} added${user_id ? ". They'll get a notice." : "."}`);
    return;
  }
  if (kind === "fd-entry") {
    const fund = fundOf(U.sheet.fund); if (!fund) return;
    const amount = num($("#fe-amt").value); if (!(amount > 0)) { $("#fe-amt").focus(); toast("Enter an amount above zero."); return; }
    const own = isFundOwner(fund), old = S.db.fund_entries.find(x => x.id === f.dataset.id), member_id = $("#fe-who").value;
    if (!member_id) { toast("You're not part of this fund."); return; }
    const approve = e?.submitter?.dataset.approve === "1";
    const row = { id: f.dataset.id, project_id: fund.id, member_id, kind: pickVal("fekind") || "out", amount, title: $("#fe-title").value.trim(), category: $("#fe-cat").value.trim() || "General", date: $("#fe-date").value || dkey(), note: $("#fe-note").value.trim() };
    const p = fundStats(fund).people.find(q => q.m.id === member_id), base = p ? p.out - (old && old.status === "approved" && old.kind === "out" ? +old.amount : 0) : 0;
    const over = row.kind === "out" && p && p.lim != null && base + amount > p.lim;
    closeSheet(); buzz(15);
    if (old) await update("fund_entries", old, { ...row, ...(approve ? { status: "approved", review_note: "", reviewed_by: me(), reviewed_at: new Date().toISOString() } : {}), updated_at: new Date().toISOString() });
    else { const now = new Date().toISOString(); await insert("fund_entries", { ...row, status: own ? "approved" : "pending", review_note: "", created_by: me(), reviewed_by: own ? me() : null, reviewed_at: own ? now : null, created_at: now, updated_at: now }); }
    toast(over ? `⚠️ Saved, but ${p.m.name} is now over their limit (${famt(base + amount)} of ${famt(p.lim)}).` : old ? (approve ? "Saved and approved." : "Saved.") : own ? "Entry added." : "Sent to the admin for approval.");
    return;
  }
  if (kind === "fd-reject") {
    const x = S.db.fund_entries.find(y => y.id === f.dataset.id); if (!x) return;
    closeSheet(); await update("fund_entries", x, { status: "rejected", review_note: $("#fr-why").value.trim(), reviewed_by: me(), reviewed_at: new Date().toISOString() }); toast("Rejected. They'll see your reason.");
  }
}

/* ================= MONEY ================= */
function monthData(mk) {
  const inMonth = S.db.expenses.filter(x => x.date.startsWith(mk));
  const spent = inMonth.filter(x => x.flow !== "in").reduce((s, x) => s + +x.amount, 0);
  const income = inMonth.filter(x => x.flow === "in").reduce((s, x) => s + +x.amount, 0);
  const byCat = {}; inMonth.filter(x => x.flow !== "in").forEach(x => byCat[x.category] = (byCat[x.category] || 0) + +x.amount);
  return { inMonth, spent, income, byCat };
}
function vMoney(animate) {
  const mk = U.month, [yy, mm] = mk.split("-").map(Number);
  const monthName = new Date(yy, mm - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const { inMonth, spent, income, byCat } = monthData(mk);
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const isCur = mk === dkey().slice(0, 7), dim = new Date(yy, mm, 0).getDate(), elapsed = isCur ? new Date().getDate() : dim;
  const perDay = spent / elapsed, forecast = isCur ? perDay * dim : spent;
  const budgets = Object.fromEntries(S.db.budgets.map(b => [b.category, +b.amount])), totalB = Object.values(budgets).reduce((a, b) => a + b, 0);
  const R = 56, C = 2 * Math.PI * R; let acc = 0;
  const segs = cats.map(([k, v]) => { const len = spent ? v / spent * C : 0; const s = `<circle class="seg" cx="70" cy="70" r="${R}" stroke="${CATS[k]?.[1] || "#7C8691"}" stroke-dasharray="${animate ? `0 ${C}` : `${Math.max(0, len - 2)} ${C}`}" data-len="${Math.max(0, len - 2)} ${C}" stroke-dashoffset="${-acc}"><title>${esc(k)}: ${money(v)}</title></circle>`; acc += len; return s; }).join("");
  const months = [...Array(6)].map((_, i) => { const d = new Date(yy, mm - 1 - (5 - i), 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; });
  const mT = months.map(m => monthData(m).spent), maxM = Math.max(1, ...mT);
  const sorted = [...inMonth].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  const groups = {}; sorted.forEach(x => (groups[x.date] = groups[x.date] || []).push(x));
  const budRows = Object.entries(budgets).sort((a, b) => (byCat[b[0]] || 0) / b[1] - (byCat[a[0]] || 0) / a[1]);
  let aiBody = "";
  if (AI_ON) {
    if (U.monthAIState === "loading") aiBody = thinking("KAI is reading your month…");
    else if (U.monthAIState === "error") aiBody = `<p class="muted" style="margin:0 0 10px">${esc(U.monthAIErr)}</p><button class="ai-btn" data-action="ai-month"><span class="spark">✨</span>Try again</button>`;
    else if (U.monthAI && U.monthAIFor === mk) aiBody = `<div class="ai-out">${esc(U.monthAI)}</div><div style="margin-top:10px"><button class="btn ghost" data-action="ai-month">Refresh</button></div>`;
    else aiBody = `<p class="muted" style="margin:0 0 12px">A plain-English read on ${esc(monthName.split(" ")[0])}: where the money went, what's unusual, one thing to try.</p><button class="ai-btn" data-action="ai-month" ${inMonth.length ? "" : "disabled"}><span class="spark">✨</span>Explain my month</button>`;
  }
  return `
  <div class="view-h"><div><h1>Money</h1><p>Private to you, even in shared workspaces</p><div style="margin-top:10px">${moneyTabs("money")}</div></div>
    <div class="month-nav"><button class="icon-btn" data-action="month" data-v="-1" aria-label="Previous month">${I.left}</button><b style="min-width:130px;text-align:center">${monthName}</b><button class="icon-btn" data-action="month" data-v="1" aria-label="Next month">${I.right}</button></div></div>
  <div class="grid g-stats">
    <div class="card stat hov" style="--c:var(--red)"><div class="k"><i></i>Spent</div><div class="v num" data-count="${Math.round(spent)}">0</div><div class="d">${CURRENCY}${totalB ? ` · ${Math.round(spent / totalB * 100)}% of budget` : ""}</div></div>
    <div class="card stat hov" style="--c:var(--green)"><div class="k"><i></i>Received</div><div class="v num" data-count="${Math.round(income)}">0</div><div class="d">${CURRENCY}</div></div>
    <div class="card stat hov" style="--c:${income - spent >= 0 ? "var(--accent)" : "var(--red)"}"><div class="k"><i></i>Net</div><div class="v num" data-count="${Math.round(income - spent)}" data-fmt="sign">0</div><div class="d">${CURRENCY}</div></div>
    <div class="card stat hov" style="--c:var(--gold)"><div class="k"><i></i>${isCur ? "Month-end forecast" : "Daily average"}</div><div class="v num" data-count="${Math.round(isCur ? forecast : perDay)}">0</div><div class="d">${isCur ? `at ${money(perDay)}/day${totalB ? (forecast > totalB ? " · ⚠️ over budget" : " · within budget") : ""}` : `${CURRENCY} per day`}</div></div>
  </div>
  <div class="grid g-2 mt">
    <div class="card"><div class="card-h"><h2>Where it went</h2><span class="sub">${cats.length} categories</span></div>
      ${cats.length ? `<div class="donut-wrap"><div class="donut"><svg viewBox="0 0 140 140"><circle cx="70" cy="70" r="${R}" stroke="var(--surface-2)" style="stroke-width:18"/>${segs}</svg><div class="c"><div><b class="num">${nf.format(Math.round(spent))}</b><small>${CURRENCY} spent</small></div></div></div>
      <div class="legend">${cats.slice(0, 6).map(([k, v]) => `<div><i style="--c:${CATS[k]?.[1] || "#7C8691"}"></i><span>${CATS[k]?.[0] || "✨"} ${esc(k)}</span><b>${Math.round(v / spent * 100)}%</b></div>`).join("")}</div></div>` : emptyBox(`No spending in ${monthName.split(" ")[0]}`, "Tap ＋ and choose Expense.", I.money)}</div>
    <div class="card"><div class="card-h"><h2>Budgets</h2><button class="link" data-action="budgets">${budRows.length ? "Edit" : "Set budgets"}</button></div>
      ${budRows.length ? budRows.map(([k, b]) => { const s = byCat[k] || 0, p = s / b; return `<div class="budget ${p > 1 ? "over" : p > .8 ? "warn" : ""}"><div class="bh">${CATS[k]?.[0] || ""} ${esc(k)}<span class="num">${nf.format(Math.round(s))} / ${nf.format(b)}${p > 1 ? " · over!" : ""}</span></div><div class="track"><i style="width:${animate ? 0 : Math.min(100, p * 100)}%" data-w="${Math.min(100, p * 100)}"></i></div></div>`; }).join("") : `<p class="muted" style="margin:0 0 12px">Set a monthly limit per category. Bars turn amber at 80% and red when you go over.</p><button class="btn" data-action="budgets">Set budgets</button>`}</div>
    <div class="card"><div class="card-h"><h2>6-month trend</h2><span class="sub">${CURRENCY} spent</span></div>
      <div class="bars" style="height:150px">${months.map((m, i) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1, 1), h = Math.max(3, mT[i] / maxM * 100); return `<div class="bar"><div class="col ${i === 5 ? "hi" : ""}" style="height:${animate ? 3 : h}%" data-h="${h}"><span class="num">${nf.format(mT[i])}</span></div><small>${d.toLocaleDateString("en-GB", { month: "short" })}</small></div>`; }).join("")}</div></div>
    ${AI_ON ? `<div class="card ai-card"><div class="card-h"><h2>✨ Money insights</h2><span class="sub">KAI</span></div>${aiBody}</div>` : ""}
  </div>
  <div class="card mt"><div class="card-h"><h2>Entries</h2><div style="display:flex;gap:8px">${inMonth.length ? `<button class="btn ghost" data-action="csv" style="padding:8px 12px">Copy CSV</button>` : ""}<button class="btn" data-action="new-expense" style="padding:8px 12px">${I.plus}Add</button></div></div>
    ${sorted.length ? Object.entries(groups).map(([d, xs]) => `<div class="group-h"><i style="--c:var(--accent)"></i>${parseKey(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}<b class="num">${money(xs.filter(x => x.flow !== "in").reduce((s, x) => s + +x.amount, 0))}</b></div><div class="list money-list">${xs.map(x => { const c = CATS[x.category] || CATS.Other; return `<div class="row" style="--c:${c[1]}"><span class="cat-ic" style="--c:${c[1]}">${c[0]}</span><div class="main" data-action="edit-expense" data-id="${x.id}" role="button" tabindex="0"><div class="t">${esc(x.title)}</div><div class="meta"><span class="chip">${esc(x.category)}</span><span class="chip">${esc(x.paid_by)}</span>${x.note ? `<span class="chip">📝 ${esc(x.note.slice(0, 30))}</span>` : ""}</div></div><span class="${x.flow === "in" ? "amt-in" : "amt-out"}">${x.flow === "in" ? "+" : "−"}${nf2.format(+x.amount)}</span></div>`; }).join("")}</div>`).join("") : `<p class="muted" style="margin:0">No entries in ${monthName}.</p>`}</div>
  ${crystalCard()}`;
}
function expenseSheet(x) {
  const isNew = !x; x = x || { id: uuid(), title: "", amount: "", flow: "out", category: "Food", paid_by: "Card", date: dkey(), note: "" };
  U.sheet = { type: "expense" };
  openSheet(`<h2 id="sheet-title">${isNew ? "New entry" : "Edit entry"}</h2>
  <form data-form="expense" data-id="${x.id}" data-new="${isNew ? 1 : ""}">
    <div class="field">${picks("flow", [["out", "💸 Spent"], ["in", "💵 Received"]], x.flow, { out: "red", in: "green" })}</div>
    <div class="field"><label for="ef-amt">Amount (${CURRENCY})</label><input class="inp amt num" id="ef-amt" inputmode="decimal" value="${esc(x.amount)}" placeholder="0" required autofocus></div>
    <div class="field"><label for="ef-title">What for</label><input class="inp" id="ef-title" value="${esc(x.title)}" placeholder="e.g. Groceries at Carrefour"></div>
    <div class="field"><span class="lab">Category</span>${picks("cat", Object.keys(CATS).map(k => [k, `${CATS[k][0]} ${k}`]), x.category)}</div>
    <div class="two"><div class="field"><label for="ef-date">Date</label><input class="inp" type="date" id="ef-date" value="${x.date}"></div>
    <div class="field"><label for="ef-paid">Paid by</label><select class="inp" id="ef-paid">${["Card", "Cash", "Bank transfer", "Me", "Someone else"].map(v => `<option ${x.paid_by === v ? "selected" : ""}>${v}</option>`).join("")}</select></div></div>
    <div class="field"><label for="ef-note">Note</label><input class="inp" id="ef-note" value="${esc(x.note)}" placeholder="Who holds the cash, split details…"></div>
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="del-expense" data-id="${x.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Add entry" : "Save"}</button></div>
  </form>`);
}
function budgetSheet() {
  const b = Object.fromEntries(S.db.budgets.map(x => [x.category, +x.amount]));
  const avg = k => { const ms = [1, 2, 3].map(i => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }); return Math.round(ms.reduce((s, m) => s + (monthData(m).byCat[k] || 0), 0) / 3); };
  U.sheet = { type: "budgets" };
  openSheet(`<h2 id="sheet-title">Monthly budgets</h2><p class="muted" style="margin:-6px 0 14px;font-size:13.5px">${CURRENCY} per month. Leave empty for no limit. Grey shows your 3-month average.</p>
  <form data-form="budgets"><div class="bud-grid">${Object.keys(CATS).filter(k => k !== "Salary").map(k => { const a = avg(k); return `<label for="bud-${k}">${CATS[k][0]} ${k}${a ? ` <span style="font-weight:600">· avg ${nf.format(a)}</span>` : ""}<input class="inp num" id="bud-${k}" data-cat="${k}" inputmode="numeric" value="${b[k] || ""}" placeholder="No limit"></label>`; }).join("")}</div>
  <div class="sheet-actions" style="margin-top:16px"><button class="btn" type="submit">Save budgets</button></div></form>`);
}

/* ================= FOCUS ================= */
const FT = { mode: "focus", len: 1500, left: 1500, running: false, timer: null, endAt: 0, taskId: "" };
function vFocus() {
  const tk = dkey(), today = S.db.focus_sessions.filter(f => f.day === tk);
  const wk = [...Array(7)].map((_, i) => { const d = addDays(new Date(), i - 6); return { d, n: S.db.focus_sessions.filter(f => f.day === dkey(d)).reduce((s, f) => s + f.minutes, 0) }; });
  const maxW = Math.max(1, ...wk.map(x => x.n)), C = 2 * Math.PI * 52;
  const open = S.db.tasks.filter(t => !E.isDone(t) && (!t.assignee_id || t.assignee_id === me())).sort((a, b) => (b.starred - a.starred) || sortTasks(a, b));
  const ft = task(FT.taskId);
  return `
  <div class="view-h"><div><h1>Focus</h1><p>25 minutes on one thing, then a short break</p></div></div>
  <div class="grid g-2">
    <div class="card focus-card">
      <div class="seg"><button class="${FT.mode === "focus" ? "on" : ""}" data-action="ft-mode" data-v="focus">Focus 25</button><button class="${FT.mode === "short" ? "on" : ""}" data-action="ft-mode" data-v="short">Break 5</button><button class="${FT.mode === "long" ? "on" : ""}" data-action="ft-mode" data-v="long">Long 15</button></div>
      <div class="fring ${FT.mode !== "focus" ? "brk" : ""} ${FT.running ? "run" : ""}"><svg viewBox="0 0 120 120"><circle class="trk" cx="60" cy="60" r="52" fill="none" stroke-width="7"/><circle class="val" id="fval" cx="60" cy="60" r="52" fill="none" stroke-width="7" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - FT.left / FT.len)}"/></svg>
        <div class="c"><div><b id="ftime">${fmtT(FT.left)}</b><small>${FT.mode === "focus" ? esc(ft ? ft.title.slice(0, 26) : "Focus") : "Break"}</small></div></div></div>
      <div class="field" style="max-width:340px;margin:0 auto;text-align:left"><label for="ft-task">Working on</label><select class="inp" id="ft-task"><option value="">Choose a task (optional)</option>${open.map(t => `<option value="${t.id}" ${FT.taskId === t.id ? "selected" : ""}>${t.starred ? "⭐ " : ""}${esc(t.title)}</option>`).join("")}</select></div>
      <div class="controls"><button class="btn" data-action="ft-toggle" style="min-width:130px">${FT.running ? "Pause" : FT.left < FT.len ? "Resume" : "Start"}</button><button class="btn ghost" data-action="ft-reset">Reset</button>${ft && FT.mode === "focus" ? `<button class="btn ghost" data-action="ft-finish">✓ Task done</button>` : ""}</div>
      <button class="guard-tg ${guardOn() ? "on" : ""}" data-action="x-guard">🛡️ Focus guard: <b>${guardOn() ? "on" : "off"}</b><small>${guardOn() ? "Pauses if you leave TaskerBay for 20+ seconds. Turn off if you lock your phone while focusing." : "Leaving TaskerBay won't pause the timer."}${FT.distractions ? ` · ${FT.distractions} interruption${FT.distractions === 1 ? "" : "s"} this session` : ""}</small></button>
    </div>
    <div class="grid" style="gap:14px;align-content:start">
      <div class="grid g-stats" style="grid-template-columns:1fr 1fr">
        <div class="card stat hov" style="--c:var(--accent)"><div class="k"><i></i>Today</div><div class="v num">${today.length}<small>· ${today.reduce((s, f) => s + f.minutes, 0)} min</small></div><div class="d">Four is a strong day</div></div>
        <div class="card stat hov" style="--c:var(--gold)"><div class="k"><i></i>This week</div><div class="v num">${Math.round(wk.reduce((s, x) => s + x.n, 0) / 6) / 10}<small>h</small></div><div class="d">Last 7 days</div></div>
      </div>
      <div class="card"><div class="card-h"><h2>Focus minutes</h2><span class="sub">Last 7 days</span></div><div class="bars">${wk.map((x, i) => `<div class="bar"><div class="col ${i === 6 ? "hi" : ""}" style="height:${Math.max(4, x.n / maxW * 100)}%"><span class="num">${x.n}</span></div><small>${x.d.toLocaleDateString("en-GB", { weekday: "narrow" })}</small></div>`).join("")}</div></div>
    </div>
  </div>`;
}
const fmtT = s => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
function ftTick() {
  FT.left = Math.max(0, Math.round((FT.endAt - Date.now()) / 1000));
  const t = $("#ftime"), v = $("#fval"); if (t) t.textContent = fmtT(FT.left); if (v) v.style.strokeDashoffset = 2 * Math.PI * 52 * (1 - FT.left / FT.len);
  document.title = FT.running ? `${fmtT(FT.left)} · TaskerBay` : "TaskerBay";
  if (FT.left <= 0) ftDone();
}
function setMode(m) { FT.mode = m; FT.len = { focus: 25, short: 5, long: 15 }[m] * 60; FT.left = FT.len; }
let actx;
function beep() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); [0, .18, .36].forEach((t, i) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = [660, 880, 990][i]; g.gain.setValueAtTime(.0001, actx.currentTime + t); g.gain.exponentialRampToValueAtTime(.25, actx.currentTime + t + .02); g.gain.exponentialRampToValueAtTime(.0001, actx.currentTime + t + .16); o.connect(g).connect(actx.destination); o.start(actx.currentTime + t); o.stop(actx.currentTime + t + .18); }); } catch (e) {} }
async function ftDone() {
  clearInterval(FT.timer); FT.running = false; document.title = "TaskerBay"; beep(); buzz([120, 80, 120]);
  if (FT.mode === "focus") {
    await insert("focus_sessions", { id: uuid(), user_id: me(), task_id: FT.taskId || null, minutes: 25, day: dkey(), created_at: new Date().toISOString() });
    burst(innerWidth / 2, innerHeight / 2.5, 40); toast("Session complete. Take a 5-minute break."); setMode("short");
  } else { toast("Break over. Ready for another?"); setMode("focus"); }
  if (U.view === "focus") render();
}

/* ================= TEAM & UPDATES ================= */
function vTeam() {
  const w = ws(), admin = ["owner", "admin"].includes(myRole());
  const feed = [...S.db.task_updates].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 40);
  const byPerson = S.db.workspace_members.map(m => { const ts = S.db.tasks.filter(t => t.assignee_id === m.user_id && !E.isDone(t)); return { m, open: ts.length, overdue: ts.filter(t => E.dueStatus(t) === "overdue").length, done: S.db.tasks.filter(t => t.assignee_id === m.user_id && t.completed_at && Date.now() - new Date(t.completed_at) < 7 * 864e5).length }; });
  return `
  <div class="view-h"><div><h1>${esc(w?.icon || "")} ${esc(w?.name || "Workspace")}</h1><p>${S.db.workspace_members.length} member${S.db.workspace_members.length === 1 ? "" : "s"} · you are ${myRole()}</p></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${admin ? `<button class="btn ghost" data-action="ws-edit">Rename</button>` : ""}<button class="btn" data-action="ws-new">${I.plus}New workspace</button></div></div>
  ${pulseCard()}
  <div class="grid g-2">
    <div class="card"><div class="card-h"><h2>People & workload</h2>${admin ? `<button class="link" data-action="invite">＋ Invite</button>` : ""}</div>
      <div class="list">${byPerson.map(({ m, open, overdue, done }) => `<div class="li">${avatar(m.user_id, true)}<div class="grow"><b>${esc(nameOf(m.user_id))}${m.user_id === me() ? " (you)" : ""}</b><small>${m.role} · ${open} open${overdue ? ` · <span style="color:var(--red)">${overdue} overdue</span>` : ""} · ${done} done this week</small></div>${admin && m.user_id !== me() && m.role !== "owner" ? `<select class="inp" style="width:auto;padding:7px" data-role-for="${m.user_id}" aria-label="Role"><option ${m.role === "member" ? "selected" : ""}>member</option><option ${m.role === "admin" ? "selected" : ""}>admin</option></select><button class="iconbtn-s" data-action="member-remove" data-id="${m.user_id}" aria-label="Remove">×</button>` : ""}</div>`).join("")}
      ${S.db.workspace_invites.map(i => `<div class="li" style="opacity:.75"><span class="av lg" style="--c:#7C8691">✉️</span><div class="grow"><b>${esc(i.email)}</b><small>Invited as ${i.role}. They join automatically when they sign up or sign in with this email.</small></div>${admin ? `<button class="iconbtn-s" data-action="invite-cancel" data-id="${i.id}" aria-label="Cancel invite">×</button>` : ""}</div>`).join("")}</div>
      ${S.db.workspace_members.length === 1 ? `<p class="muted" style="font-size:13px;margin:12px 2px 0">Invite family or colleagues to share tasks, assign work and post status updates. Your Money, Routine and Journal always stay private.</p>` : ""}
    </div>
    <div class="card"><div class="card-h"><h2>Latest updates</h2><span class="sub">Across this workspace</span></div>
      <div class="activity feed">${feed.length ? feed.map(u => { const t = task(u.task_id); return u.kind === "comment" ? `<div class="upd">${avatar(u.author_id, true)}<div class="bubble"><b>${esc(nameOf(u.author_id))}</b><small>${timeAgo(u.created_at)}</small><p>${esc(u.body)}</p>${t ? `<span class="on-task" data-action="open-task" data-id="${t.id}">on “${esc(t.title)}” →</span>` : ""}</div></div>` : `<div class="upd sys" ${t ? `data-action="open-task" data-id="${t.id}" style="cursor:pointer"` : ""}><i></i><span>${esc(u.body)}${t ? ` · <b style="color:var(--ink)">${esc(t.title)}</b>` : ""} · ${timeAgo(u.created_at)}</span></div>`; }).join("") : `<p class="muted" style="margin:0">No updates yet. Status changes and posts appear here.</p>`}</div></div>
  </div>
  <div class="card mt"><div class="card-h"><h2>Your workspaces</h2></div><div class="list">${S.db.workspaces.map(x => `<button class="li" data-action="ws-go" data-id="${x.id}" style="text-align:left;width:100%"><span style="font-size:24px">${esc(x.icon)}</span><div class="grow"><b>${esc(x.name)}</b><small>${x.id === S.wsId ? "Current workspace" : "Tap to switch"}</small></div>${x.id === S.wsId ? `<span class="chip today">Active</span>` : ""}</button>`).join("")}</div></div>`;
}

/* ================= WORKFLOWS ================= */
function vWorkflows() {
  const admin = ["owner", "admin"].includes(myRole());
  return `
  <div class="view-h"><div><h1>Workflows</h1><p>The stages a task moves through. Each task can use a different one.</p></div>${admin ? `<button class="btn" data-action="wf-new">${I.plus}New workflow</button>` : ""}</div>
  <div class="list">${E.workflows().map(w => { const used = S.db.tasks.filter(t => t.workflow_id === w.id && !E.isDone(t)).length; return `<div class="card hov" style="cursor:pointer" data-action="wf-edit" data-id="${w.id}"><div class="card-h"><h2>${esc(w.icon)} ${esc(w.name)} ${w.is_default ? `<span class="chip today" style="margin-left:6px">Default</span>` : ""}</h2><span class="sub">${used} active task${used === 1 ? "" : "s"}</span></div>
    <div class="stages">${w.stages.map((s, i) => `<span class="stage-chip" style="--c:${s.color}">${esc(s.name)}</span>${i < w.stages.length - 1 ? `<span class="muted">→</span>` : ""}`).join("")}</div></div>`; }).join("")}</div>
  <p class="muted mt" style="font-size:13px">Tip: build a workflow for any process you repeat (a monthly report, a client project, a payroll run). Combine it with <b>Repeat: every month</b> and steps, and next month's run is created for you when this one is done.</p>`;
}
function wfSheet(w) {
  const isNew = !w; w = w ? JSON.parse(JSON.stringify(w)) : { id: uuid(), name: "", icon: "🔀", is_default: false, position: S.db.workflows.length, stages: [{ key: "todo", name: "To do", color: "#64748B", type: "todo" }, { key: "doing", name: "In progress", color: "#3B6FD4", type: "active" }, { key: "done", name: "Done", color: "#2E9B5B", type: "done" }] };
  U.sheet = { type: "workflow", wf: w, isNew };
  const row = (s, i) => `<div class="stage-edit" data-si="${i}"><input type="color" value="${esc(s.color)}" aria-label="Colour"><input class="inp" value="${esc(s.name)}" aria-label="Stage name" placeholder="Stage name"><select class="inp" aria-label="Stage type"><option value="todo" ${s.type === "todo" ? "selected" : ""}>Not started</option><option value="active" ${s.type === "active" ? "selected" : ""}>Active</option><option value="done" ${s.type === "done" ? "selected" : ""}>Done</option></select><button type="button" class="iconbtn-s" data-action="st-up" aria-label="Move up">↑</button><button type="button" class="iconbtn-s" data-action="st-down" aria-label="Move down">↓</button><button type="button" class="iconbtn-s" data-action="st-del" aria-label="Remove">×</button></div>`;
  openSheet(`<h2 id="sheet-title">${isNew ? "New workflow" : "Edit workflow"}</h2>
  <form data-form="workflow">
    <div class="two"><div class="field"><label for="wf-name">Name</label><input class="inp" id="wf-name" value="${esc(w.name)}" required autofocus placeholder="e.g. Hiring"></div><div class="field"><label for="wf-icon">Icon</label><input class="inp" id="wf-icon" value="${esc(w.icon)}" maxlength="4"></div></div>
    <div class="field"><span class="lab">Stages, in order</span><div id="wf-stages">${w.stages.map(row).join("")}</div><button type="button" class="btn ghost" data-action="st-add" style="margin-top:4px">＋ Add stage</button>
    <p class="muted" style="font-size:12px;margin:6px 0 0">Mark at least one stage as <b>Done</b>: tasks there count as finished, trigger repeats and roll up to their parent.</p></div>
    <label class="switch-row"><span><b>Default workflow</b><br><small class="muted">New tasks use this unless you choose another</small></span><input type="checkbox" id="wf-def" ${w.is_default ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)"></label>
    <div class="sheet-actions">${!isNew ? `<button type="button" class="btn danger" data-action="wf-del">Delete</button>` : ""}<button class="btn" type="submit">${isNew ? "Create" : "Save"}</button></div>
  </form>`);
  U.stageRow = row;
}
function readStages() {
  return $$("#wf-stages .stage-edit").map((r, i) => { const [color, name] = $$("input", r); const type = $("select", r).value; const nm = name.value.trim(); return nm ? { key: (U.sheet.wf.stages[+r.dataset.si]?.key) || (nm.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "s" + i), name: nm, color: color.value, type } : null; }).filter(Boolean);
}

/* ================= AUTOMATIONS ================= */
function describeRule(a) {
  const c = a.conditions || {}, wfStageName = k => { for (const w of S.db.workflows) { const s = w.stages.find(s => s.key === k); if (s) return s.name; } return k; };
  let when = E.TRIGGERS[a.trigger] || a.trigger;
  if (a.trigger === "stage_changed" && c.to_stage) when = `A task moves to <b>${esc(wfStageName(c.to_stage))}</b>`;
  const ifs = [c.area && `area is <b>${esc(c.area)}</b>`, c.priority && `priority is <b>${esc(c.priority)}</b>`, c.workflow_id && `workflow is <b>${esc(S.db.workflows.find(w => w.id === c.workflow_id)?.name || "?")}</b>`].filter(Boolean);
  const then = (a.actions || []).map(x => { const v = x.value; switch (x.type) { case "set_stage": return `move it to <b>${v === "next" ? "the next stage" : v === "done" ? "Done" : esc(wfStageName(v))}</b>`; case "set_priority": return `set priority <b>${esc(v)}</b>`; case "assign": return `assign to <b>${v === "creator" ? "the creator" : v === "me" ? "me" : esc(nameOf(v))}</b>`; case "set_due_in_days": return `due in <b>${esc(v)} day${v == 1 ? "" : "s"}</b>`; case "star": return "<b>star it</b>"; case "add_steps": return `add <b>${(Array.isArray(v) ? v : String(v).split("\n")).filter(Boolean).length} steps</b>`; case "comment": return `post “${esc(String(v).slice(0, 40))}”`; case "notify": return `notify <b>${v === "workspace" ? "everyone" : v === "assignee" ? "the assignee" : v === "creator" ? "the creator" : esc(nameOf(v))}</b>`; case "set_workflow": return `switch to <b>${esc(S.db.workflows.find(w => w.id === v)?.name || "?")}</b>`; case "advance_parent": return "<b>move the parent forward</b>"; } return x.type; });
  return `When ${when.charAt(0).toLowerCase() + when.slice(1)}${ifs.length ? ` and ${ifs.join(" and ")}` : ""}, then ${then.join(", ") || "do nothing"}.`;
}
function vAutomations() {
  return `
  <div class="view-h"><div><h1>Automations</h1><p>Rules that run by themselves when tasks change</p></div><button class="btn" data-action="auto-new">${I.plus}New rule</button></div>
  <div class="list">${S.db.automations.map(a => `<div class="li"><span style="font-size:22px">⚡</span><div class="grow" data-action="auto-edit" data-id="${a.id}" style="cursor:pointer"><b>${esc(a.name)}</b><div class="rule">${describeRule(a)}</div><small>Ran ${a.run_count || 0} time${a.run_count === 1 ? "" : "s"}</small></div><button class="toggle ${a.enabled ? "on" : ""}" data-action="auto-toggle" data-id="${a.id}" role="switch" aria-checked="${a.enabled}" aria-label="Enable ${esc(a.name)}"></button></div>`).join("") || emptyBox("No rules yet", "Create one to automate your workflow.", I.bolt)}</div>
  <div class="card mt"><div class="card-h"><h2>Always on</h2><span class="sub">Built in</span></div><ul class="muted" style="margin:0;padding-left:18px;display:grid;gap:6px;font-size:14px">
    <li>Every stage change is logged as a status update on the task.</li><li>Finishing a repeating task creates the next one, with all its steps reset.</li><li>When every step of a task is done, its "all steps done" rules run.</li><li>Assigning a task, or moving one someone else owns, sends them a notification.</li><li>Completing a parent task completes all its open steps.</li></ul></div>`;
}
function autoSheet(a, forceNew) {
  const isNew = forceNew ?? !a; a = a ? JSON.parse(JSON.stringify(a)) : { id: uuid(), name: "", enabled: true, trigger: "stage_changed", conditions: {}, actions: [{ type: "notify", value: "workspace", message: "was updated" }] };
  U.sheet = { type: "automation", a, isNew };
  const allStages = []; S.db.workflows.forEach(w => w.stages.forEach(s => { if (!allStages.some(x => x.key === s.key)) allStages.push(s); }));
  const members = S.db.workspace_members.map(m => m.user_id);
  const valueCtl = (x, i) => {
    switch (x.type) {
      case "set_stage": return `<select class="inp" data-av="${i}"><option value="next" ${x.value === "next" ? "selected" : ""}>Next stage</option><option value="done" ${x.value === "done" ? "selected" : ""}>Done</option>${allStages.map(s => `<option value="${esc(s.key)}" ${x.value === s.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select>`;
      case "set_priority": return `<select class="inp" data-av="${i}">${["High", "Medium", "Low"].map(p => `<option ${x.value === p ? "selected" : ""}>${p}</option>`).join("")}</select>`;
      case "assign": return `<select class="inp" data-av="${i}"><option value="creator" ${x.value === "creator" ? "selected" : ""}>The creator</option><option value="me" ${x.value === "me" ? "selected" : ""}>Whoever triggers it</option>${members.map(u => `<option value="${u}" ${x.value === u ? "selected" : ""}>${esc(nameOf(u))}</option>`).join("")}</select>`;
      case "set_due_in_days": return `<input class="inp" type="number" min="0" data-av="${i}" value="${esc(x.value ?? 1)}">`;
      case "star": case "advance_parent": return `<span class="muted" style="font-size:13px">No setting needed</span>`;
      case "add_steps": return `<textarea class="inp" data-av="${i}" placeholder="One step per line">${esc(Array.isArray(x.value) ? x.value.join("\n") : x.value || "")}</textarea>`;
      case "comment": return `<input class="inp" data-av="${i}" value="${esc(x.value || "")}" placeholder="Update text">`;
      case "notify": return `<select class="inp" data-av="${i}"><option value="workspace" ${x.value === "workspace" ? "selected" : ""}>Everyone</option><option value="assignee" ${x.value === "assignee" ? "selected" : ""}>The assignee</option><option value="creator" ${x.value === "creator" ? "selected" : ""}>The creator</option>${members.map(u => `<option value="${u}" ${x.value === u ? "selected" : ""}>${esc(nameOf(u))}</option>`).join("")}</select>`;
      case "set_workflow": return `<select class="inp" data-av="${i}">${S.db.workflows.map(w => `<option value="${w.id}" ${x.value === w.id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select>`;
    }
    return "";
  };
  const c = a.conditions || {};
  openSheet(`<h2 id="sheet-title">${isNew ? "New automation" : "Edit automation"}</h2>
  <form data-form="automation">
    <div class="field"><label for="au-name">Name</label><input class="inp" id="au-name" value="${esc(a.name)}" placeholder="e.g. Ask Sara to review the report" required autofocus></div>
    <div class="field"><label for="au-trigger">When</label><select class="inp" id="au-trigger">${Object.entries(E.TRIGGERS).map(([k, l]) => `<option value="${k}" ${a.trigger === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="fgrid" style="margin-top:0">
      <div class="field" id="au-stage-f" style="${a.trigger === "stage_changed" ? "" : "display:none"}"><label for="au-stage">Stage</label><select class="inp" id="au-stage"><option value="">Any stage</option>${allStages.map(s => `<option value="${esc(s.key)}" ${c.to_stage === s.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="au-area">Only if area is</label><select class="inp" id="au-area"><option value="">Any</option>${AREAS.map(x => `<option ${c.area === x ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      <div class="field"><label for="au-pri">Only if priority is</label><select class="inp" id="au-pri"><option value="">Any</option>${["High", "Medium", "Low"].map(x => `<option ${c.priority === x ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      <div class="field"><label for="au-wf">Only in workflow</label><select class="inp" id="au-wf"><option value="">Any</option>${S.db.workflows.map(w => `<option value="${w.id}" ${c.workflow_id === w.id ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select></div>
    </div>
    <div class="field"><span class="lab">Then</span><div id="au-actions">${a.actions.map((x, i) => `<div class="act-row" data-ai="${i}"><select class="inp" data-at="${i}">${Object.entries(E.ACTIONS).map(([k, l]) => `<option value="${k}" ${x.type === k ? "selected" : ""}>${l}</option>`).join("")}</select><div>${valueCtl(x, i)}${x.type === "notify" ? `<input class="inp" data-am="${i}" style="margin-top:6px" value="${esc(x.message || "")}" placeholder="Message, e.g. needs your review">` : ""}</div><button type="button" class="iconbtn-s" data-action="au-del" data-i="${i}" aria-label="Remove">×</button></div>`).join("")}</div>
      <button type="button" class="btn ghost" data-action="au-add">＋ Add action</button></div>
    <div class="sheet-actions">${!isNew ? `<button type="button" class="btn danger" data-action="auto-del">Delete</button>` : ""}<button class="btn" type="submit">${isNew ? "Create rule" : "Save"}</button></div>
  </form>`);
}
function readAutoForm() {
  const a = U.sheet.a;
  a.name = $("#au-name").value.trim(); a.trigger = $("#au-trigger").value;
  a.conditions = Object.fromEntries([["to_stage", a.trigger === "stage_changed" ? $("#au-stage").value : ""], ["area", $("#au-area").value], ["priority", $("#au-pri").value], ["workflow_id", $("#au-wf").value]].filter(([, v]) => v));
  a.actions = $$("#au-actions .act-row").map(r => { const i = r.dataset.ai; const type = $(`[data-at="${i}"]`, r).value; const vEl = $(`[data-av="${i}"]`, r); let value = vEl ? vEl.value : true; if (type === "add_steps") value = value.split("\n").map(s => s.trim()).filter(Boolean); if (type === "set_due_in_days") value = +value || 0; const o = { type, value }; const m = $(`[data-am="${i}"]`, r); if (m) o.message = m.value.trim(); return o; });
  return a;
}

/* ================= INBOX, MORE, SETTINGS ================= */
function alertCount() {
  let n = 0; try { n += budgetAlerts().length; const ov = S.db.tasks.some(t => !E.isDone(t) && (!t.assignee_id || t.assignee_id === me()) && E.dueStatus(t) === "overdue"); if (ov) n++; const te = trialEnd?.(); if (te && te - Date.now() < 7 * 864e5) n++; } catch {}
  return n;
}
function alertsHTML() {
  const tk = dkey(), mine = t => !t.assignee_id || t.assignee_id === me();
  const ov = S.db.tasks.filter(t => !E.isDone(t) && mine(t) && E.dueStatus(t) === "overdue");
  const dow = new Date().getDay(), wr = !reviewedThisWeek() && (dow === 0 || dow === 1);
  const parts = [pushBanner(), trialBanner(), ov.length ? `<div class="alert-row"><span>⚠️</span><p><b>${ov.length} overdue task${ov.length === 1 ? "" : "s"}</b> · ${esc(ov.slice(0, 2).map(t => t.title).join(", "))}${ov.length > 2 ? "…" : ""}</p><button class="btn sm ghost" data-go="tasks" data-tf="overdue">Review</button></div>` : "",
    spendBanner(), dayPhaseCard(), wr ? `<div class="alert-row"><span>🧭</span><p><b>Weekly review</b> · close last week and pick your top 3.</p><button class="btn sm ghost" data-go="review">Start</button></div>` : "", guideBanner()].filter(Boolean);
  return parts.length ? `<div class="alerts"><h3>Needs attention</h3>${parts.join("")}</div>` : "";
}
function vInbox() {
  const list = [...S.db.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return `<div class="view-h"><div><h1>Notifications</h1><p>${unread()} unread</p></div>${list.some(n => !n.read) ? `<button class="btn ghost" data-action="read-all">Mark all read</button>` : ""}</div>
  ${alertsHTML()}
  <div class="list">${list.map(n => `<div class="notif ${n.read ? "" : "unread"}" data-action="notif" data-id="${n.id}">${avatar(n.actor_id, true)}<div><p>${esc(n.body)}</p><small>${timeAgo(n.created_at)}${n.workspace_id && n.workspace_id !== S.wsId ? ` · ${esc(S.db.workspaces.find(w => w.id === n.workspace_id)?.name || "")}` : ""}</small></div></div>`).join("") || emptyBox("All quiet", "Assignments, status changes and updates from your team appear here.", I.bell)}</div>`;
}
function vMore() {
  const H = [["guide", "📘", "Guide", "What every section does"], ["dates", "🎂", "Important dates", "Birthdays, renewals, warranties"], ["review", "🧭", "Weekly review", reviewedThisWeek() ? "Done this week ✓" : "Close the week, pick your top 3"], ["meeting", "📝", "Meeting notes", "Turn notes or a photo into tasks"], ["trip", "✈️", "Trip planner", "Packing list, prep tasks & budget"], ["travel", "🕰️", "Time travel", "See any day in the past 90 days"], ["wall", "📺", "Wall display", "Full screen for a TV or tablet"], ["routine", "🔁", "Routine", "Daily habits & streaks"], ["health", "💧", "Health", "Water reminders, calories & a 30-day meal plan"], ["money", "💰", "Money", "Spending, bills, goals, split & funds"], ["funds", "🤝", "Funds", fundsWaiting() ? `${fundsWaiting()} waiting for you` : "Event & project budgets"], ["lists", "🛒", "Lists", "Shopping & household lists, shared live"], ["approvals", "✅", "Approvals", apprWaiting() ? `${apprWaiting()} waiting for you` : "Ask, approve, keep a record"], ["report", "📈", "Weekly report", "What got done, what slipped · PDF"], ["timeline", "📅", "Timeline", "Tasks laid out by day, with dependencies"], ["insights", "📊", "Insights", "Trends, on-time rate, where time goes"], ["mynotes", "📝", "Notes", "Ideas, checklists, anything"], ["notes", "🔐", "Private notes", "Encrypted with your own passphrase"], ["focus", "⏱", "Focus", "25-minute sessions"], ["team", "👥", "Team & updates", "People, invites, feed"], ["chat", "💬", "Team chat", isTeam() ? (chatUnreadAll() ? `${chatUnreadAll()} unread` : "Talk with your workspace") : "For shared workspaces"], ["workflows", "🔀", "Workflows", "Stages tasks move through"], ["automations", "⚡", "Automations", "Rules that run themselves"], ["inbox", "🔔", "Notifications", `${unread()} unread`], ["activity", "🧾", "Activity log", "Who changed what, and when"], ["settings", "⚙️", "Settings", "Profile, theme, install"], ...(U.isAdmin ? [["admin", "🛡️", "Admin", "Users, sign-ins, trials"]] : [])];
  return `<div class="view-h"><div><h1>More</h1><p>Everything else in TaskerBay</p></div></div><div class="hub">${H.map(([k, i, l, s]) => `<button data-go="${k}"><span class="ic">${i}</span><b>${l}</b><small>${s}</small></button>`).join("")}</div>`;
}
function vSettings() {
  const p = profile(me()) || {};
  return `<div class="view-h"><div><h1>Settings</h1><p>${esc(S.user?.email || "")}</p></div><div style="display:flex;gap:6px"><button class="btn ghost sm" data-action="x-tour">▶ Tour</button><button class="btn ghost sm" data-go="guide">📘 Guide</button></div></div>
  <div class="grid g-2">
    <div class="card"><div class="card-h"><h2>Profile</h2></div>
      <form data-form="profile"><div class="field"><label for="pf-name">Your name</label><input class="inp" id="pf-name" value="${esc(p.full_name || "")}"></div><button class="btn" type="submit">Save</button></form></div>
    ${yourAccessCard()}
    ${lookCard()}
    ${menuCard()}
    ${S.mode === "cloud" && !U.isAdmin ? feedbackCard() : ""}
    ${summaryCard()}
    ${wakeCard()}
    ${calendarCard()}
    ${regionCard()}
    ${placesCard()}
    ${tagsCard()}
    ${escCard()}
    ${fieldsCard()}
    ${digestCard()}
    ${inboxCard()}
    ${packsCard()}
    ${mfaCard()}
    ${pushCard()}
    ${backupCard()}
    <div class="card"><div class="card-h"><h2>🌐 Language</h2></div><div class="seg"><button class="${L.lang() === "en" ? "on" : ""}" data-action="set-lang" data-v="en">English</button><button class="${L.lang() === "ar" ? "on" : ""}" data-action="set-lang" data-v="ar" lang="ar">العربية</button></div>
      <p class="muted" style="font-size:12.5px;margin:8px 0 0" data-no-tr>Arabic shows TaskerBay's screens right-to-left in Arabic. Your own tasks stay as you wrote them. When adding tasks, dates and times are still understood in English (e.g. “tomorrow 3pm”).</p></div>
    <div class="card"><div class="card-h"><h2>Appearance</h2></div><div class="seg">${THEMES.map(t => `<button class="${theme === t ? "on" : ""}" data-action="set-theme" data-v="${t}">${t === "auto" ? "Auto" : t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div></div>
    <div class="card"><div class="card-h"><h2>Install on your phone</h2></div><ol class="muted" style="margin:0;padding-left:18px;display:grid;gap:6px;font-size:14px">
      <li><b>iPhone:</b> open this page in Safari → Share → <b>Add to Home Screen</b>.</li><li><b>Android:</b> open in Chrome → ⋮ menu → <b>Install app</b>.</li><li>Sign in with the same account on every device. Everything syncs live.</li></ol>
      ${deferredInstall ? `<button class="btn mt" data-action="install">Install TaskerBay</button>` : ""}</div>
    <div class="card"><div class="card-h"><h2>Your data</h2></div><p class="muted" style="margin:0 0 12px;font-size:14px">${S.mode === "demo" ? "Demo mode: data is stored in this browser only." : S.mode === "claude" ? "Saved privately in your Claude account and synced across every device where you open TaskerBay while signed in to Claude." : "Stored securely in your TaskerBay database. Only you and your workspace members can see shared tasks. Money, routine and journal are private to you."}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-action="export">Copy all my data (JSON)</button>${S.mode === "demo" ? `<button class="btn danger" data-action="demo-fresh">${api.isClean?.() ? "Erase & start over" : "Start my own planner"}</button>` : ""}${S.mode === "claude" ? "" : `<button class="btn danger" data-action="sign-out">Sign out</button>`}</div></div>
  </div>
  <p class="muted mt" style="font-size:12px;text-align:center">TaskerBay · ${S.mode === "demo" ? "demo mode" : S.mode === "claude" ? "synced with your Claude account" : "connected"} · keyboard: <b>N</b> new task, <b>/</b> or <b>Ctrl+K</b> search</p>`;
}

/* ================= Add chooser, capture, palette ================= */
function chooser() {
  U.sheet = { type: "chooser" };
  openSheet(`<h2 id="sheet-title">Add to ${esc(ws()?.name || "TaskerBay")}</h2>
  <div class="choose"><button data-action="new-task"><span class="ic">${I.tasks}</span><b>Task</b><small>With steps, stage & owner</small></button>
  <button data-action="new-expense"><span class="ic g">${I.money}</span><b>Expense</b><small>Money in or out</small></button>
  <button data-action="routine-new"><span class="ic">${I.routine}</span><b>Routine item</b><small>A daily habit</small></button>
  <button data-action="auto-new"><span class="ic g">${I.bolt}</span><b>Automation</b><small>A rule that runs itself</small></button>
  <button data-action="bulk-import"><span class="ic">📄</span><b>From Excel / list</b><small>Import a file or paste many</small></button>
  <button data-action="tpl-open"><span class="ic g">📋</span><b>From a template</b><small>Projects, trips, events, bills…</small></button></div>
  ${AI_ON ? `<button class="ai-btn" data-action="capture" style="width:100%;justify-content:center;padding:14px;margin-top:4px"><span class="spark">✨</span>Just say it, KAI sorts it out</button>` : ""}`);
}
/* ================= Bulk add: paste many lines, each becomes a task ================= */
const WORK_RX = /\b(payroll|payslips?|salar(y|ies)|wps|hr|invoices?|clients?|meetings?|reports?|visa|labou?r|mohre|employees?|staff|leaves?|gratuity|offer letters?|contracts?|audit|vat|finance|office|manager|boss|team|project|onboarding|recruit\w*|interview\w*|attendance|overtime|eosb|insur\w*|emirates id|approval|fines?|signatures?|d?docs?|documents?|process\w*|procee+d\w*|check with|follow up with|medical|passport|resignation|termination|settlement|allowances?|deductions?|bonus|appraisal)\b/i;
const URGENT_RX = /\b(urgent|asap|immediately|important|critical|today itself)\b/i;
function nextWorkday(from = new Date()) { let d = addDays(from, 1); while (!E.isWorkday(d)) d = addDays(d, 1); return dkey(d); } // the person's own working week and holidays
function splitBulk(text) {
  let lines = text.replace(/\r/g, "").split(/\n+/);
  if (lines.filter(l => l.trim()).length === 1) { const one = lines.join(" "); lines = one.includes(";") ? one.split(";") : one.split(/(?<=[.!?])\s+(?=[A-Z0-9])/); }
  return lines.map(l => l.replace(/^\s*(?:[-–—•*▪◦·>]+|\d+[.)\]]|\[\s?[xX ]?\s?\]|☐|☑|✅|✔️?)\s*/, "").replace(/\s+/g, " ").trim()).filter(l => l.length > 1);
}
function bulkParse(text) {
  const def = U.bulk.def;
  const rows = splitBulk(text).map(original => { const sp = U.bulk.fixSpell === false ? { text: original, changes: [] } : SP.fix(original); const line = sp.text; const spell = sp.changes;
    const it = U.bulk.allowUpdates ? parseIntent(line) : null;
    if (it) return { on: true, kind: "update", line, spell, task: it.task, stage: it.stage, note: it.note, due_date: it.due_date ?? it.task.due_date, due_time: it.due_time ?? (it.task.due_time ? fmtTime(it.task.due_time) : "") };
    const q = parseQuick(line.replace(/^\+\s*/, ""));
    const explicitDate = !!q.due_date, explicitTime = !!q.due_time;
    return {
      on: true, kind: "new", line, spell, title: q.title || line, estimate_min: q.estimate_min || null,
      area: /#(w|work|p|personal|proj)/i.test(line) ? q.area : WORK_RX.test(line) ? "Work" : (isTeam() ? "Work" : "Personal"),
      priority: /![hml123]/i.test(line) ? q.priority : URGENT_RX.test(line) ? "High" : q.priority,
      due_date: explicitDate ? q.due_date : def.date, due_time: explicitTime ? q.due_time : def.time,
      auto: !explicitDate || !explicitTime, assignee_id: q.assignee_id, repeat: q.repeat, starred: q.starred,
      guessed: !/#(w|work|p|personal|proj)/i.test(line) && !WORK_RX.test(line)
    };
  }).map(r => r.kind === "new" ? { ...r, title: r.title.charAt(0).toUpperCase() + r.title.slice(1) } : r);
  // a list that is mostly work items is treated as all work (and the same for personal)
  const news = rows.filter(r => r.kind === "new"), work = news.filter(r => !r.guessed && r.area === "Work").length;
  if (news.length > 2 && work >= news.length / 2) news.forEach(r => { if (r.guessed) r.area = "Work"; });
  return rows;
}

/* ================= Import tasks from an Excel / CSV file (read on the device, never uploaded) ================= */
const COLS = {
  title: /^(tasks?|title|subject|descriptions?|activit(y|ies)|items?|actions?( items?)?|to ?dos?|work|particulars|issues?|requirements?|what|task name|task details|job)$|task|description|activity|action item|particular/i,
  date: /^(due|dates?|deadlines?|target|by when|due on|when|day)$|due ?date|deadline|target date|end date|follow ?up date|reminder date|due by|completion date|date/i,
  time: /^(time|hours?|at|due time|reminder time|start time)$|time/i,
  priority: /priority|urgen|importance|severity/i,
  area: /^(area|category|type|department|dept|section|group)$/i,
  owner: /^(owner|assigned( to)?|assignee|responsible( person)?|pic|done by|handled by|action by|person in charge)$/i,
  who: /^(employee|employee name|staff|staff name|name|candidate|client|customer|person|emp|emp name|full name|vendor|company)$/i,
  status: /^(status|progress|state|current status|done\??|completed\??)$/i,
  notes: /notes?|remarks?|comments?|details|update|info|description of work/i,
};
const DONE_CELL = /^(done|completed?|closed|finished|resolved|yes|✓|✔|complete)$/i;
const cellText = c => c == null ? "" : c.t === "bool" ? (c.v ? "Yes" : "No") : c.t === "num" ? String(Math.round(c.v * 1e6) / 1e6) : String(c.v);
function guessHeader(rows) {
  const letters = n => { let s = ""; n++; while (n) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; };
  const filled = rows.map((r, i) => [i, r]).filter(([, r]) => r && r.some(c => c && cellText(c).trim()));
  if (!filled.length) return { headerRow: -1, headers: [] };
  const width = Math.max(...filled.slice(0, 60).map(([, r]) => r.length), 0);
  // the header is the row (near the top) with the most cells that look like column names; titles above it are skipped
  let best = null;
  for (const [i, r] of filled.slice(0, 20)) {
    const cells = r.filter(Boolean); if (cells.length < 2 && width > 1) continue;
    if (!cells.every(c => c.t === "text")) continue;
    const score = cells.filter(c => Object.values(COLS).some(rx => rx.test(cellText(c).trim()))).length;
    if (score && (!best || score > best.score)) best = { i, score };
  }
  if (!best) { // no recognised names: treat the first row as names only if it's all text and the rows below are not
    const [i, r] = filled.find(([, r]) => r.filter(Boolean).length >= Math.min(2, width)) || filled[0];
    const below = filled.filter(([k]) => k > i).slice(0, 10);
    if (r.every(c => !c || c.t === "text") && below.some(([, x]) => x.some(c => c && c.t !== "text"))) best = { i };
  }
  if (!best) return { headerRow: filled[0][0] - 1, headers: [...Array(width)].map((_, k) => `Column ${letters(k)}`) };
  const r = rows[best.i];
  return { headerRow: best.i, headers: [...Array(width)].map((_, k) => r[k] && cellText(r[k]).trim() ? cellText(r[k]).trim() : `Column ${letters(k)}`) };
}
function guessMap(headers, body) {
  const used = new Set(), pick = (key, test) => { const k = headers.findIndex((h, i) => !used.has(i) && test(h, i)); if (k >= 0) used.add(k); return k; };
  const kindOf = i => { const cs = body.map(r => r[i]).filter(Boolean).slice(0, 40); const cnt = t => cs.filter(c => c.t === t).length; return { n: cs.length, date: cnt("date") + cnt("datetime"), time: cnt("time"), text: cnt("text"), avg: cs.filter(c => c.t === "text").reduce((s, c) => s + cellText(c).length, 0) / Math.max(1, cnt("text")) }; };
  const m = {};
  m.title = pick("title", h => COLS.title.test(h) && !COLS.date.test(h));
  m.date = pick("date", (h, i) => COLS.date.test(h) && !/time/i.test(h)); if (m.date < 0) m.date = pick("date", (h, i) => { const k = kindOf(i); return k.n && (k.date) / k.n > .6; });
  m.time = pick("time", (h, i) => COLS.time.test(h) || (kindOf(i).n && kindOf(i).time / kindOf(i).n > .6));
  m.priority = pick("priority", h => COLS.priority.test(h));
  m.area = pick("area", h => COLS.area.test(h));
  m.owner = pick("owner", h => COLS.owner.test(h));
  m.who = pick("who", h => COLS.who.test(h));
  m.status = pick("status", h => COLS.status.test(h));
  m.notes = pick("notes", h => COLS.notes.test(h));
  if (m.title < 0) { // no "Task" column: use the column with the longest text
    let best = -1, bl = 0; headers.forEach((h, i) => { if (used.has(i)) return; const k = kindOf(i); if (k.text && k.avg > bl) { bl = k.avg; best = i; } });
    if (best >= 0) { m.title = best; used.add(best); } else if (m.who >= 0) { m.title = m.who; m.who = -1; }
  }
  return m;
}
function fileRows() {
  const F = U.bulk.file, def = U.bulk.def, sh = F.sheets[F.sheet], m = F.map;
  const body = sh.rows.slice(F.headerRow + 1);
  const open = new Set(S.db.tasks.filter(t => !E.isDone(t)).map(t => t.title.trim().toLowerCase()));
  const person = name => { const n = String(name || "").trim().toLowerCase(); if (!n) return null; return S.db.profiles.find(p => { const f = (p.full_name || "").toLowerCase(); return f && (f === n || f.split(" ")[0] === n.split(" ")[0]); }) || null; };
  const out = [];
  for (const r of body) {
    if (!r || !r.some(c => c && cellText(c).trim())) continue;
    const get = i => i >= 0 ? r[i] : null, txt = i => cellText(get(i)).replace(/\s+/g, " ").trim();
    let title = txt(m.title); const who = txt(m.who);
    if (!title && !who) continue;
    if (who && title && !title.toLowerCase().includes(who.toLowerCase())) title = `${who} – ${title}`; else if (!title) title = who;
    if (U.bulk.fixSpell !== false) title = SP.fix(title).text;
    // date and time from their cells (real Excel dates, or text such as "25/11", "tomorrow 3pm")
    let due_date = "", due_time = "";
    const dc = get(m.date), tc = get(m.time);
    if (dc) { if (dc.t === "date") due_date = dc.v; else if (dc.t === "datetime") { due_date = dc.v.slice(0, 10); due_time = dc.v.slice(11, 16); } else if (dc.t === "text") { const q = parseQuick(cellText(dc)); due_date = q.due_date || ""; due_time = q.due_time || due_time; } }
    if (tc) { if (tc.t === "time") due_time = tc.v; else if (tc.t === "datetime") due_time = tc.v.slice(11, 16); else if (tc.t === "num" && tc.v >= 0 && tc.v < 1) { const mins = Math.round(tc.v * 1440); due_time = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`; } else { const q = parseQuick("at " + cellText(tc)); due_time = q.due_time || due_time; } }
    const q = parseQuick(title); // a date written inside the task text itself
    if (!due_date && q.due_date) { due_date = q.due_date; if (!due_time && q.due_time) due_time = q.due_time; title = q.title || title; }
    const pr = txt(m.priority).toLowerCase(), ar = txt(m.area), notesTxt = txt(m.notes), stTxt = txt(m.status), ow = txt(m.owner), op = person(ow);
    const priority = /high|urgent|critical|^1$|^h$|top|asap/.test(pr) ? "High" : /low|^3$|^l$|minor/.test(pr) ? "Low" : URGENT_RX.test(title) ? "High" : "Medium";
    const area = AREAS.find(a => a.toLowerCase() === ar.toLowerCase()) || (/work|office|hr|payroll|admin|finance/i.test(ar) ? "Work" : /personal|home|family/i.test(ar) ? "Personal" : WORK_RX.test(title) || isTeam() ? "Work" : "Personal");
    const doneInFile = DONE_CELL.test(stTxt) || (m.status < 0 && DONE_CELL.test(notesTxt));
    const exists = open.has(title.trim().toLowerCase());
    const extra = [notesTxt && !DONE_CELL.test(notesTxt) ? notesTxt : "", stTxt && !doneInFile && !/^(open|new|pending|not started|to ?do|-)$/i.test(stTxt) ? `Status: ${stTxt}` : "", ow && !op ? `Owner: ${ow}` : ""].filter(Boolean).join("\n");
    out.push({ on: !doneInFile && !exists, kind: "new", line: title, spell: [], title: title.charAt(0).toUpperCase() + title.slice(1), area, priority,
      due_date: due_date || def.date, due_time: due_time || def.time, auto: !due_date || !due_time, assignee_id: op?.id || null, notes: extra,
      flag: doneInFile ? "Done in file" : exists ? "Already in TaskerBay" : "" });
    if (out.length >= 500) break;
  }
  return out;
}
async function bulkFile(file) {
  const host = $("#bk-file-info"); if (host) host.innerHTML = `<p class="muted" style="margin:6px 0">Reading ${esc(file.name)}…</p>`;
  try {
    const { readSheetFile } = await import("./sheetread.js");
    const { sheets } = await readSheetFile(file);
    const usable = sheets.filter(s => s.rows.some(r => r && r.some(Boolean)));
    if (!usable.length) throw new Error("No data found in that file.");
    const sheet = 0, g = guessHeader(usable[0].rows);
    U.bulk.file = { name: file.name, sheets: usable, sheet, headerRow: g.headerRow, headers: g.headers };
    U.bulk.file.map = guessMap(g.headers, usable[0].rows.slice(g.headerRow + 1));
    if (U.bulk.file.map.title < 0) throw new Error("Couldn't find a column with task text in that file.");
    U.bulk.allowUpdates = false;
    bulkFilePanel(); bulkRefresh(true);
  } catch (e) { U.bulk.file = null; if (host) host.innerHTML = `<p class="flag" style="margin:6px 0">${esc(e.message || "Couldn't read that file.")}</p>`; }
}
function bulkFilePanel() {
  const F = U.bulk.file, host = $("#bk-file-info"); if (!host) return;
  $("#bk-text-f")?.classList.toggle("hidden", !!F); $("#bk-upd-l")?.classList.toggle("hidden", !!F);
  if (!F) { host.innerHTML = ""; return; }
  const opts = sel => `<option value="-1">—</option>` + F.headers.map((h, i) => `<option value="${i}" ${sel === i ? "selected" : ""}>${esc(h)}</option>`).join("");
  const f = (key, label) => `<label class="bk-map"><span>${label}</span><select class="inp" data-bkmap="${key}">${opts(F.map[key])}</select></label>`;
  host.innerHTML = `<div class="bk-file"><div class="bk-file-h"><b>📄 ${esc(F.name)}</b><button type="button" class="link" data-action="bk-file-clear">Use pasted text instead</button></div>
    ${F.sheets.length > 1 ? `<label class="bk-map"><span>Sheet</span><select class="inp" id="bk-sheet">${F.sheets.map((s, i) => `<option value="${i}" ${i === F.sheet ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>` : ""}
    <details class="bk-cols"><summary>Columns: ${["title", "who", "date", "time", "priority", "notes"].filter(k => F.map[k] >= 0).map(k => esc(F.headers[F.map[k]])).join(", ") || "none found"} · <u>change</u></summary>
    <p class="muted" style="margin:6px 0 8px;font-size:12.5px">Pick which column is which. Rows below update straight away.</p>
    <div class="bk-maps">${f("title", "Task")}${f("who", "Add name from")}${f("date", "Due date")}${f("time", "Time")}${f("priority", "Priority")}${f("area", "Area")}${f("owner", "Assigned to")}${f("status", "Status")}${f("notes", "Notes")}</div>
    <label class="bk-chk" style="margin-top:6px"><input type="checkbox" id="bk-hdr" ${F.headers.some(h => !/^Column [A-Z]+$/.test(h)) ? "checked" : ""}> First row is column names</label></details></div>`;
}
function bulkSheet(prefill = "") {
  U.bulk = { def: { date: nextWorkday(), time: "09:00" }, rows: [], allowUpdates: true };
  U.sheet = { type: "bulk" };
  openSheet(`<h2 id="sheet-title">Bulk add</h2>
    <p class="muted" style="margin:-4px 0 12px;font-size:13.5px">Paste a list (one task per line) or import an Excel / CSV file. Dates and times are picked up; rows without a date get the default reminder below, and you can change any row before saving.</p>
    <div class="bk-import"><label class="btn ghost" for="bk-file">📄 Import Excel / CSV file</label><input type="file" id="bk-file" accept=".xlsx,.xlsm,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden><span class="muted">Read on your device, never uploaded</span></div>
    <div id="bk-file-info"></div>
    <div class="field" id="bk-text-f"><label for="bk-text">Your list</label><textarea class="inp" id="bk-text" rows="6" placeholder="Send monthly report by 28/11\nCall bank about loan settlement tomorrow 11am\nRenew Emirates ID - urgent\nBook car service sat">${esc(prefill)}</textarea></div>
    <div class="bk-def"><span class="lab">Default reminder for lines without a date</span>
      <div class="bk-def-row"><input class="inp" type="date" id="bk-date" value="${U.bulk.def.date}" aria-label="Default date"><input class="inp" type="time" id="bk-time" value="${U.bulk.def.time}" aria-label="Default time">${remindSelect("bk-rem", 0, 'aria-label="Reminder for all"')}<button type="button" class="pick" data-action="bk-def" data-v="next">Next working day 9 AM</button></div>
      <label class="bk-chk" id="bk-upd-l"><input type="checkbox" id="bk-upd" checked> Lines about existing tasks update them (e.g. “report done”)</label>
      <label class="bk-chk"><input type="checkbox" id="bk-spell" checked> Fix spelling mistakes (names are never changed)</label></div>
    <div id="bk-preview"></div>
    <div class="sheet-actions"><button class="btn ghost" data-action="close-sheet">Cancel</button><button class="btn" data-action="bk-save" id="bk-save" disabled>Add tasks</button></div>`, "tall wide");
  bulkRefresh(true);
}
function bulkRefresh(reparse) {
  if (!U.bulk) return;
  if (reparse) U.bulk.rows = U.bulk.file ? fileRows() : bulkParse($("#bk-text")?.value || "");
  const rows = U.bulk.rows, host = $("#bk-preview"); if (!host) return;
  const n = rows.filter(r => r.on && r.kind === "new").length, u = rows.filter(r => r.on && r.kind === "update").length;
  host.innerHTML = rows.length ? `<div class="bk-head"><b>${rows.length} ${U.bulk.file ? "row" : "line"}${rows.length > 1 ? "s" : ""} found</b><span>${n} new${u ? ` · ${u} update${u > 1 ? "s" : ""}` : ""}</span></div>
    <div class="bk-list">${rows.map((r, i) => r.kind === "update" ? `
      <div class="bk-row upd ${r.on ? "" : "off"}"><label class="bk-on"><input type="checkbox" data-bk="on" data-i="${i}" ${r.on ? "checked" : ""} aria-label="Include"></label>
        <div class="bk-main"><span class="bk-tag">Update</span><b>${esc(r.task.title)}</b><small>${r.stage ? `→ ${esc(E.stagesOf(r.task).find(s => s.key === r.stage)?.name || "")} ` : ""}${r.note ? `· 💬 ${esc(r.note)}` : ""}</small></div>
        <div class="bk-when"><input class="inp" type="date" data-bk="due_date" data-i="${i}" value="${r.due_date || ""}" aria-label="Date"><input class="inp" type="time" data-bk="due_time" data-i="${i}" value="${r.due_time || ""}" aria-label="Time"></div></div>` : `
      <div class="bk-row ${r.on ? "" : "off"}"><label class="bk-on"><input type="checkbox" data-bk="on" data-i="${i}" ${r.on ? "checked" : ""} aria-label="Include"></label>
        <div class="bk-main"><input class="inp bk-title" data-bk="title" data-i="${i}" value="${esc(r.title)}" aria-label="Task title">
          <div class="bk-meta"><select class="inp" data-bk="area" data-i="${i}" aria-label="Area">${AREAS.map(a => `<option ${r.area === a ? "selected" : ""}>${a}</option>`).join("")}</select><select class="inp" data-bk="priority" data-i="${i}" aria-label="Priority">${["High", "Medium", "Low"].map(p => `<option ${r.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select>${r.auto ? `<span class="bk-auto" title="Uses the default reminder">auto</span>` : ""}${r.flag ? `<span class="bk-auto warn">${esc(r.flag)}</span>` : ""}${r.notes ? `<span class="bk-note" title="${esc(r.notes)}">📝 ${esc(r.notes.split("\n")[0].slice(0, 40))}</span>` : ""}${spellNote(r.spell || [])}</div></div>
        <div class="bk-when"><input class="inp" type="date" data-bk="due_date" data-i="${i}" value="${r.due_date || ""}" aria-label="Date"><input class="inp" type="time" data-bk="due_time" data-i="${i}" value="${r.due_time || ""}" aria-label="Time"></div></div>`).join("")}</div>` : `<p class="muted" style="font-size:13px;margin:8px 2px">Your tasks will appear here as you paste or type.</p>`;
  const b = $("#bk-save"); if (b) { b.disabled = !(n + u); b.textContent = n + u ? `Add ${n ? `${n} task${n > 1 ? "s" : ""}` : ""}${n && u ? " & " : ""}${u ? `${u} update${u > 1 ? "s" : ""}` : ""}` : "Add tasks"; }
}
async function bulkSave() {
  const rows = U.bulk.rows.filter(r => r.on); if (!rows.length) return;
  const b = $("#bk-save"); if (b) { b.disabled = true; b.textContent = "Adding…"; }
  let added = 0, updated = 0;
  for (const r of rows) {
    try {
      if (r.kind === "update") { if (await E.statusUpdate(r.task, { note: r.note, due_date: r.due_date || null, due_time: r.due_time || null, stage: r.stage })) updated++; }
      else { await E.createTask({ title: r.title.trim() || r.line, remind_before: parseInt($("#bk-rem")?.value ?? "0", 10), area: r.area, priority: r.priority, due_date: r.due_date || null, due_time: r.due_time || null, assignee_id: r.assignee_id || me(), repeat: r.repeat || "", starred: !!r.starred, estimate_min: r.estimate_min || null, ...(r.notes ? { notes: r.notes } : {}) }); added++; }
    } catch (e) { console.error(e); }
  }
  closeSheet(); U.bulk = null; buzz(20);
  toast(`${added ? `Added ${added} task${added > 1 ? "s" : ""}` : ""}${added && updated ? " · " : ""}${updated ? `updated ${updated}` : ""}.`);
  if (U.view !== "tasks" && U.view !== "today") go("tasks");
}

const REMIND_OPTS = [[0, "At the due time"], [5, "5 min before + at time"], [15, "15 min before + at time"], [30, "30 min before + at time"], [60, "1 hour before + at time"], [120, "2 hours before + at time"], [1440, "1 day before + at time"], [-1, "No reminder"]];
const remindSelect = (id, val, attrs = "") => `<select class="inp" id="${id}" ${attrs}>${REMIND_OPTS.map(([v, l]) => `<option value="${v}" ${(val ?? 0) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
function newTaskSheet(preset = {}) {
  U.sheet = { type: "newtask", preset };
  const tk = dkey(), tm = dkey(addDays(new Date(), 1));
  openSheet(`<h2 id="sheet-title">New task</h2>
  <form data-form="newtask">
    <div class="field"><label for="nt-title">Task</label><input class="inp" id="nt-title" required autofocus placeholder="What needs doing? Try: Review proposal fri 3pm !high"></div>
    <div class="field"><span class="lab">Due</span><div class="picks" data-quickdue><button type="button" class="pick ${preset.due_date === tk ? "on" : ""}" data-v="${tk}">Today</button><button type="button" class="pick ${preset.due_date === tm ? "on" : ""}" data-v="${tm}">Tomorrow</button><button type="button" class="pick ${!preset.due_date ? "on" : ""}" data-v="">No date</button></div><input class="inp" type="date" id="nt-due" value="${preset.due_date || ""}" aria-label="Due date" style="margin-top:6px"></div>
    <div id="nt-sim"></div>
    <div class="fgrid" style="margin:0 0 4px"><div class="field"><label for="nt-time">Time (optional)</label><input class="inp" type="time" id="nt-time" value="${preset.due_time || ""}"></div><div class="field"><label for="nt-rem">Reminder</label>${remindSelect("nt-rem", 0)}</div></div>
    <div class="fgrid" style="margin-top:0">
      <div class="field"><label for="nt-wf">Workflow</label><select class="inp" id="nt-wf">${E.workflows().map(w => `<option value="${w.id}" ${(preset.workflow_id || E.defaultWorkflow()?.id) === w.id ? "selected" : ""}>${esc(w.icon)} ${esc(w.name)}</option>`).join("")}</select></div>
      <div class="field"><label for="nt-area">Area</label><select class="inp" id="nt-area">${AREAS.map(a => `<option ${(preset.area || (isTeam() ? "Work" : "Personal")) === a ? "selected" : ""}>${a}</option>`).join("")}</select></div>
      <div class="field"><label for="nt-pri">Priority</label><select class="inp" id="nt-pri">${["High", "Medium", "Low"].map(p => `<option ${p === "Medium" ? "selected" : ""}>${p}</option>`).join("")}</select></div>
      ${isTeam() ? `<div class="field"><label for="nt-as">Assign to</label><select class="inp" id="nt-as">${S.db.workspace_members.map(m => `<option value="${m.user_id}" ${m.user_id === me() ? "selected" : ""}>${esc(nameOf(m.user_id))}</option>`).join("")}</select></div>` : ""}
    </div>
    <div class="field"><label for="nt-steps">Steps (optional, one per line)</label><textarea class="inp" id="nt-steps" placeholder="Collect inputs\nValidate\nSend for approval"></textarea></div>
    <div class="sheet-actions"><button class="btn" type="submit">Create task</button></div>
  </form>`);
}
function captureSheet() {
  U.sheet = { type: "capture" };
  openSheet(`<h2 id="sheet-title">✨ Just say it</h2><p class="muted" style="margin:-6px 0 12px;font-size:13.5px">Write everything on your mind. KAI turns it into tasks (with steps) and expenses for you to check.</p>
  <div class="field"><label for="cap-text" class="sr">What's on your mind</label><textarea class="inp" id="cap-text" style="min-height:120px" autofocus placeholder="e.g. Paid 45 for a taxi. The proposal needs sign-off from Sara by Thursday, urgent: check numbers, send summary, book the venue. Call the bank about the loan tomorrow."></textarea>
  <div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="ai-btn" data-action="capture-run"><span class="spark">✨</span>Sort it out</button></div></div><div id="cap-out"></div>`);
}
let palItems = [], palSel = 0;
function openPalette() { $("#palette-wrap").classList.add("on"); const i = $("#pal-input"); i.value = ""; renderPalette(""); setTimeout(() => i.focus(), 30); }
function closePalette() { $("#palette-wrap").classList.remove("on"); }
function renderPalette(q) {
  q = q.trim().toLowerCase();
  const acts = [["✅", "New task", "add create", () => newTaskSheet()], ["💸", "New expense", "money spend", () => expenseSheet()], ["🔁", "New routine item", "habit", () => routineSheet()], ["⚡", "New automation", "rule", () => autoSheet()], ["🔀", "New workflow", "stages", () => wfSheet()],
    AI_ON && ["✨", "Just say it (AI)", "capture ai", () => captureSheet()], AI_ON && ["🗓️", "Plan my day (AI)", "ai schedule", () => { go("today"); aiPlan(); }],
    ...NAV.map(([k, l]) => ["→", `Go to ${l}`, k, () => go(k)]), ["🌓", "Switch theme", "dark light", cycleTheme], ["👥", "Invite someone", "team member", () => { go("team"); inviteSheet(); }]]
    .filter(Boolean).map(([ico, l, k, run]) => ({ ico, l, k, run })).filter(a => !q || (a.l + " " + a.k).toLowerCase().includes(q));
  const sq = q ? smartQuery(q) : null;
  const ts = q ? S.db.tasks.filter(t => smartMatch(t, sq)).slice(0, 25).map(t => ({ ico: E.isDone(t) ? "☑️" : waitingOn(t).length ? "🔒" : "⬜", l: t.title, sub: (t.parent_id ? "step · " : "") + (E.isDone(t) && t.completed_at ? "done " + timeAgo(t.completed_at) : t.due_date ? dueLabel(t) : E.stageOf(t).name) + (isTeam() && (t.assignee_id || t.created_by) ? " · " + nameOf(t.assignee_id || t.created_by).split(" ")[0] : ""), run: () => openTask(t.id) })) : [];
  const xs = q ? S.db.expenses.filter(x => (x.title + " " + x.category + " " + x.note).toLowerCase().includes(q)).slice(0, 5).map(x => ({ ico: CATS[x.category]?.[0] || "💸", l: x.title, sub: `${x.flow === "in" ? "+" : "−"}${nf2.format(x.amount)} · ${x.date}`, run: () => expenseSheet(x) })) : [];
  const cm = q ? cmdItems(q) : [], ev = searchMore(q);
  palItems = [...cm, ...ts, ...xs, ...ev, ...acts]; palSel = 0;
  const sec = (t, arr, off) => arr.length ? `<div class="pal-sec">${t}</div>` + arr.map((a, i) => `<button class="pal-item ${off + i === 0 ? "sel" : ""}" data-pi="${off + i}"><span class="ico">${a.ico}</span><span>${esc(a.l)}</span>${a.sub ? `<small>${esc(a.sub)}</small>` : ""}</button>`).join("") : "";
  $("#pal-list").innerHTML = (sq && sq.tags.length > 1 || (sq && sq.tags.length && !sq.words.length) ? `<div class="pal-understood">Showing: ${esc(sq.tags.join(" · "))}</div>` : "") + (sec("Command", cm, 0) + sec(`Tasks${ts.length ? ` (${ts.length}${ts.length === 25 ? "+" : ""})` : ""}`, ts, cm.length) + sec("Money", xs, cm.length + ts.length) + sec("Everything else", ev, cm.length + ts.length + xs.length) + sec("Actions", acts, cm.length + ts.length + xs.length + ev.length)) || `<div class="pal-sec">No matches</div>`;
}
$("#pal-input").addEventListener("input", e => renderPalette(e.target.value));
$("#pal-input").addEventListener("keydown", e => {
  const items = $$("#pal-list .pal-item");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!items.length) return; palSel = (palSel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; items.forEach((b, i) => b.classList.toggle("sel", i === palSel)); items[palSel].scrollIntoView({ block: "nearest" }); }
  if (e.key === "Enter") { e.preventDefault(); const it = palItems[palSel]; closePalette(); it && setTimeout(it.run, 60); }
});
$("#palette-wrap").addEventListener("click", e => { if (e.target.id === "palette-wrap") closePalette(); const b = e.target.closest(".pal-item"); if (b) { const it = palItems[+b.dataset.pi]; closePalette(); it && setTimeout(it.run, 60); } });

function inviteSheet() {
  U.sheet = { type: "invite" };
  openSheet(`<h2 id="sheet-title">Invite to ${esc(ws()?.name)}</h2><p class="muted" style="margin:-6px 0 12px;font-size:13.5px">They join this workspace automatically the moment they sign up or sign in to TaskerBay with this email. Send them the link to your TaskerBay.</p>
  <form data-form="invite"><div class="field"><label for="iv-email">Email</label><input class="inp" type="email" id="iv-email" required autofocus placeholder="name@example.com"></div>
  <div class="field"><span class="lab">Role</span>${picks("role", [["member", "Member"], ["admin", "Admin"]], "member")}</div>
  <div class="sheet-actions"><button class="btn" type="submit">Send invite</button></div></form>`);
}
function wsSheet(edit) {
  U.sheet = { type: "ws", edit };
  const w = edit ? ws() : { name: "", icon: "👥" };
  openSheet(`<h2 id="sheet-title">${edit ? "Rename workspace" : "New workspace"}</h2>${edit ? "" : `<p class="muted" style="margin:-6px 0 12px;font-size:13.5px">A separate space with its own tasks, workflows and members, e.g. "Family" or "Sales team".</p>`}
  <form data-form="ws"><div class="two"><div class="field"><label for="ws-name">Name</label><input class="inp" id="ws-name" value="${esc(w.name)}" required autofocus></div><div class="field"><label for="ws-icon">Icon</label><input class="inp" id="ws-icon" value="${esc(w.icon)}" maxlength="4"></div></div>
  <div class="sheet-actions"><button class="btn" type="submit">${edit ? "Save" : "Create"}</button></div></form>`);
}
function wsSwitchSheet() {
  U.sheet = { type: "wsswitch" };
  openSheet(`<h2 id="sheet-title">Workspaces</h2><div class="list">${S.db.workspaces.map(x => `<button class="li" data-action="ws-go" data-id="${x.id}" style="width:100%;text-align:left"><span style="font-size:24px">${esc(x.icon)}</span><div class="grow"><b>${esc(x.name)}</b><small>${x.id === S.wsId ? "Current" : "Switch"}</small></div>${x.id === S.wsId ? `<span class="check on">${I.check}</span>` : ""}</button>`).join("")}</div>
  <div class="sheet-actions mt"><button class="btn ghost" data-action="ws-new">${I.plus}New workspace</button></div>`);
}
async function switchWs(id) {
  if (id === S.wsId) { closeSheet(); return; }
  closeSheet(); S.wsId = id; try { localStorage.setItem("tb.ws", id); } catch (e) {}
  $("#view").innerHTML = `<div class="skel" style="height:150px"></div><div class="skel mt"></div>`;
  await api.loadWorkspace(id); U.plan = null; U.planState = "idle"; U.boardWf = null;
  render(true); E.runOverdue();
  toast(`Switched to ${ws()?.name}`);
}

/* ================= AI ================= */
const aiTasks = () => S.db.tasks.filter(t => !E.isDone(t) && (!t.assignee_id || t.assignee_id === me())).slice(0, 60).map(t => ({ id: t.id, title: t.title, due: t.due_date, time: t.due_time, priority: t.priority, area: t.area, stage: E.stageOf(t).name, starred: t.starred, steps_open: E.descendants(t.id).filter(x => !E.isDone(x)).length, is_step: !!t.parent_id }));
const aiErr = e => `KAI couldn't answer: ${e?.message || "unknown error"}`;
async function aiPlan() {
  if (U.planState === "loading") return;
  U.planState = "loading"; render();
  try {
    const r = await api.ai("plan_day", { work_days: ((profile(me()) || {}).work_days || [1, 2, 3, 4, 5]).map(i => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i]).join(", "), now: new Date().toString(), today: dkey(), tasks: aiTasks(), routine: routineToday().map(r => ({ name: r.name, time: fmtTime(r.time_of_day), done: logged(r) })), focus_minutes: S.db.focus_sessions.filter(f => f.day === dkey()).reduce((s, f) => s + f.minutes, 0) });
    U.plan = { headline: String(r?.headline || "Here's your plan"), top3: Array.isArray(r?.top3) ? r.top3.map(String) : [], plan: Array.isArray(r?.plan) ? r.plan.map(b => ({ time: String(b.time || ""), what: String(b.what || "") })) : [], tip: String(r?.tip || "") };
    U.planState = "done";
  } catch (e) { U.planState = "error"; U.planErr = aiErr(e); }
  render();
}
async function aiBreakdown() {
  const t = task(U.sheet?.id); if (!t) return;
  const st = $("#steps-status"); st.innerHTML = thinking("Breaking it down…");
  try {
    const arr = await api.ai("breakdown", { title: t.title, notes: t.notes.slice(0, 800), existing: E.childrenOf(t.id).map(c => c.title), path: E.pathOf(t).map(p => p.title) });
    if (!Array.isArray(arr)) throw new Error("unexpected answer");
    for (const s of arr.slice(0, 10)) await E.createTask({ title: String(s.title || s), parent_id: t.id, area: t.area, assignee_id: t.assignee_id, workflow_id: E.defaultWorkflow()?.id }, 1);
    if ($("#steps-status")) $("#steps-status").innerHTML = ""; buzz(20);
  } catch (e) { if ($("#steps-status")) $("#steps-status").innerHTML = `<p class="muted" style="font-size:13px">${esc(aiErr(e))}</p>`; }
}
let capItems = [];
async function aiCapture() {
  const text = $("#cap-text")?.value.trim(); if (!text) { toast("Write something first."); return; }
  const out = $("#cap-out"); out.innerHTML = thinking("KAI is sorting it out…");
  try {
    const arr = await api.ai("capture", { text: text.slice(0, 4000), today: dkey(), weekday: new Date().toLocaleDateString("en-GB", { weekday: "long" }), people: S.db.workspace_members.map(m => nameOf(m.user_id)), categories: Object.keys(CATS) });
    if (!Array.isArray(arr)) throw new Error("unexpected answer");
    capItems = arr.slice(0, 20).map(x => x.type === "expense"
      ? { type: "expense", title: String(x.title || "Expense"), amount: Math.abs(+x.amount || 0), flow: x.flow === "in" ? "in" : "out", category: CATS[x.category] ? x.category : "Other", date: /^\d{4}-\d{2}-\d{2}$/.test(x.date || "") ? x.date : dkey() }
      : { type: "task", title: String(x.title || "Task"), due_date: /^\d{4}-\d{2}-\d{2}$/.test(x.due || "") ? x.due : null, area: AREAS.includes(x.area) ? x.area : "Personal", priority: ["High", "Medium", "Low"].includes(x.priority) ? x.priority : "Medium", steps: Array.isArray(x.steps) ? x.steps.map(String).slice(0, 10) : [], assignee: x.assignee ? S.db.profiles.find(p => p.full_name.toLowerCase().startsWith(String(x.assignee).toLowerCase()))?.id : null })
      .filter(x => x.type === "task" || x.amount > 0);
    if (!capItems.length) { out.innerHTML = `<p class="muted">Nothing to add found. Try more detail.</p>`; return; }
    out.innerHTML = `<div class="cap-list">${capItems.map((x, i) => `<label class="cap-item" style="animation-delay:${i * 50}ms"><input type="checkbox" checked data-ci="${i}"><span style="font-size:18px">${x.type === "task" ? "✅" : CATS[x.category][0]}</span><span class="t">${esc(x.title)}${x.steps?.length ? `<br><small class="muted">${x.steps.length} steps</small>` : ""}</span>${x.type === "task" ? `${x.due_date ? `<span class="chip">${esc(dueLabel(x))}</span>` : ""}${x.assignee ? avatar(x.assignee) : ""}` : `<span class="${x.flow === "in" ? "amt-in" : "amt-out"}">${x.flow === "in" ? "+" : "−"}${nf2.format(x.amount)}</span>`}</label>`).join("")}</div><div class="sheet-actions"><button class="btn" data-action="capture-save">Add ${capItems.length} item${capItems.length > 1 ? "s" : ""}</button></div>`;
  } catch (e) { out.innerHTML = `<p class="muted">${esc(aiErr(e))}</p>`; }
}
async function aiMonth() {
  const mk = U.month, d = monthData(mk), [y, m] = mk.split("-").map(Number), pv = new Date(y, m - 2, 1);
  U.monthAIState = "loading"; U.monthAIFor = mk; render();
  try {
    U.monthAI = await api.ai("month_insights", { month: mk, currency: CURRENCY, spent: Math.round(d.spent), income: Math.round(d.income), by_category: d.byCat, budgets: Object.fromEntries(S.db.budgets.map(b => [b.category, +b.amount])), previous: monthData(`${pv.getFullYear()}-${pad(pv.getMonth() + 1)}`).byCat, largest: d.inMonth.filter(x => x.flow !== "in").sort((a, b) => b.amount - a.amount).slice(0, 8).map(x => ({ t: x.title, a: +x.amount, c: x.category, d: x.date })) });
    U.monthAIState = "done";
  } catch (e) { U.monthAIState = "error"; U.monthAIErr = aiErr(e); }
  render();
}

/* ================= Swipe & drag ================= */
let sw = null, swipedAt = 0;
document.addEventListener("pointerdown", e => {
  const row = e.target.closest(".row[data-swipe]");
  if (!row || e.target.closest("button") || e.pointerType === "mouse") return;
  sw = { row, x: e.clientX, y: e.clientY, dx: 0, active: false, id: e.pointerId };
});
document.addEventListener("pointermove", e => {
  if (!sw || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.active) { if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) { sw.active = true; sw.row.classList.add("swiping"); } else if (Math.abs(dy) > 12) { sw = null; return; } else return; }
  sw.dx = dx; const a = Math.min(1, Math.abs(dx) / 110);
  sw.row.style.transform = `translateX(${dx}px)`;
  sw.row.style.background = `color-mix(in srgb, ${dx > 0 ? "var(--green)" : "var(--red)"} ${a * 30}%, var(--surface))`;
  if (Math.abs(dx) > 100 && !sw.buzzed) { buzz(12); sw.buzzed = true; }
});
function endSwipe() {
  if (!sw) return; const { row, dx, active } = sw; sw = null; if (!active) return;
  swipedAt = Date.now(); row.classList.remove("swiping");
  const t = task(row.dataset.id);
  if (t && Math.abs(dx) > 100) {
    row.style.transition = "transform .25s ease, opacity .25s"; row.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`; row.style.opacity = "0";
    setTimeout(() => dx > 0 ? toggleDone(t) : deleteWithUndo(t), 220);
  } else { row.style.transform = ""; row.style.background = ""; }
}
document.addEventListener("pointerup", endSwipe); document.addEventListener("pointercancel", endSwipe);
document.addEventListener("dragstart", e => { const c = e.target.closest("[data-drag-task]"); if (!c) return; e.dataTransfer.setData("text/plain", c.dataset.dragTask); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
document.addEventListener("dragend", e => { e.target.closest?.("[data-drag-task]")?.classList.remove("dragging"); $$(".over").forEach(x => x.classList.remove("over")); });
document.addEventListener("dragover", e => { const z = e.target.closest("[data-drop-stage],[data-drop-day]"); if (!z) return; e.preventDefault(); $$(".over").forEach(x => x !== z && x.classList.remove("over")); z.classList.add("over"); });
document.addEventListener("drop", async e => {
  const z = e.target.closest("[data-drop-stage],[data-drop-day]"); if (!z) return; e.preventDefault(); z.classList.remove("over");
  const t = task(e.dataTransfer.getData("text/plain")); if (!t) return;
  if (z.dataset.dropStage) { if (t.stage !== z.dataset.dropStage) { await E.changeTask(t, { stage: z.dataset.dropStage }); if (E.isDone(task(t.id))) { const r = z.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + 60); } } }
  else if (t.due_date !== z.dataset.dropDay) { const was = t.due_date; await E.changeTask(t, { due_date: z.dataset.dropDay }); toast(`Moved to ${parseKey(z.dataset.dropDay).toLocaleDateString("en-GB", { weekday: "long" })}`, async () => { const tt = task(t.id); if (tt) await E.changeTask(tt, { due_date: was }); }); }
});

/* ================= Actions ================= */
async function toggleDone(t, el) {
  if (E.isDone(t)) { await E.reopenTask(t); toast("Reopened."); return; }
  const r = el?.getBoundingClientRect(); burst(r ? r.left + 20 : innerWidth / 2, r ? r.top + r.height / 2 : innerHeight / 2); buzz(25);
  const before = { ...t };
  await E.completeTask(t);
  toast(t.repeat ? "Done. The next one is scheduled." : "Nice. Task done.", async () => { await E.changeTask(task(t.id) || before, { stage: before.stage }); });
}
async function deleteWithUndo(t) {
  const removed = await remove("tasks", t);
  closeSheetIfTask(t.id);
  toast(`Deleted “${t.title.slice(0, 30)}”${removed.length > 1 ? ` and ${removed.length - 1} step${removed.length > 2 ? "s" : ""}` : ""}.`, async () => {
    const sorted = [...removed].sort((a, b) => E.pathOf(a).length - E.pathOf(b).length);
    for (const r of sorted) await insert("tasks", r);
  });
}
function closeSheetIfTask(id) { if (U.sheet?.type === "task" && (U.sheet.id === id || !task(U.sheet.id))) closeSheet(); }

document.addEventListener("click", async e => {
  if (Date.now() - swipedAt < 350 && e.target.closest(".row")) { e.preventDefault(); return; }
  const g = e.target.closest("[data-go]");
  if (g) { closeSheet(); go(g.dataset.go, g.dataset.tf ? { taskFilter: g.dataset.tf, taskMode: "list" } : {}); return; }
  const p = e.target.closest("#sheet .pick");
  if (p && !e.target.closest("[data-action]")) {
    const wrap = p.parentElement; $$(".pick", wrap).forEach(x => x.classList.toggle("on", x === p));
    if (wrap.hasAttribute("data-quickdue")) { const d = $("#nt-due"); if (d) d.value = p.dataset.v; ntSim(); }
    if (wrap.dataset.pick === "cat" && U.sheet) U.sheet.catTouched = true;
    if (U.sheet?.type === "fund-entry") warnLimit();
    return;
  }
  const dayBtn = e.target.closest("#sheet .daysel button"); if (dayBtn) { dayBtn.classList.toggle("on"); return; }
  const a = e.target.closest("[data-action]"); if (!a) return;
  const id = a.dataset.id, act = a.dataset.action, t = id ? task(id) : null;
  if (act.startsWith("x-") && await xAction(act, a, id)) return;
  if ((act.startsWith("fd-") || act.startsWith("free-") || act.startsWith("fr-") || act === "fp-role") && await fundAction(act, a, id)) return;
  if (act.startsWith("cal-")) { await calendarAction(act, a); return; }
  if (act.startsWith("dg-")) { await digestAction(act, a); return; }
  if (act === "voice") { voiceStart(a); return; }
  if (act === "ib-copy") { try { await navigator.clipboard.writeText(U.inbox.address); toast("Address copied."); } catch (e) { toast(U.inbox.address); } return; }

  if (act === "set-lang") { L.applyLang(a.dataset.v); render(); toast(a.dataset.v === "ar" ? "تم التبديل إلى العربية" : "Switched to English"); return; }
  if (act.startsWith("rg-")) { try { await regionAction(act, a); } catch (e) { toast(e.message); } return; }
  if (act.startsWith("mfa-")) { await mfaAction(act, a); return; }
  if (act.startsWith("ap-")) { await apAction(act, a); return; }
  if (act === "nudge") { a.disabled = true; try { const r = await api.mail("nudge", a.dataset.id); toast(r?.sent ? `Reminder emailed to ${r.email}.` : "They can't be emailed right now."); } catch (e) { toast(e.message); } a.disabled = false; return; }
  if (act === "rep-off") { U.repOff = +a.dataset.v; render(); return; }
  if (act === "dep-del") { const t = task(a.dataset.id); if (t) await depSet(t, (t.blocked_by || []).filter(x => x !== a.dataset.v)); return; }
  if (act === "tm-start") { try { await tmStart(a.dataset.id); } catch (e) { toast(e.message); } return; }
  if (act === "tm-stop") { try { await tmStop(); } catch (e) { toast(e.message); } return; }
  if (act === "tm-del") { const e0 = (S.db.time_entries || []).find(x => x.id === a.dataset.v); if (e0) { try { await remove("time_entries", e0); } catch (e) { toast(e.message); } } return; }
  if (act === "tl-span") { U.tlSpan = +a.dataset.v; render(); return; }
  if (act.startsWith("ls-")) { await listAction(act, a); return; }
  if (act === "tf-energy") { const t = task(a.dataset.id); if (t) { a.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === a)); await E.changeTask(t, { energy: a.dataset.v || null }); } return; }
  if (act === "ndg-hide") { let h = {}; try { h = JSON.parse(localStorage.getItem("tb.nudges") || "{}"); h[a.dataset.id] = Date.now(); localStorage.setItem("tb.nudges", JSON.stringify(h)); } catch (e) {} render(); return; }
  if (act === "ndg-go") { const v = a.dataset.v; if (v === "open-task") openTask(a.dataset.id); else if (v === "plan-week") { go("plan"); setTimeout(planSheet, 300); } else if (v === "go-tasks") go("tasks"); else if (v === "go-routine") go("routine"); return; }
  if (act === "rp-open") { replayOpen(); return; }
  if (act === "guide-hide") { try { localStorage.setItem("tb.guideSeen", "1"); } catch {} a.closest(".guide-banner")?.remove(); return; }
  if (act === "rp-next") { U.rp?.next(); return; }
  if (act === "rp-close") { clearTimeout(U.rp?.t); document.getElementById("replay")?.classList.remove("on"); return; }
  if (act === "rp-share") { try { await replayShare(); } catch (e) { toast("Couldn't make the image."); } return; }
  if (act === "pl-del") { await savePlacesRow({ places: myPlaces().filter(p => p.id !== a.dataset.id) }); return; }
  if (act === "tg-del") { if (!confirmTap(a, "Tap again")) return; await savePlacesRow({ tags: myTags().filter(x => x.id !== a.dataset.id) }); return; }
  if (act === "tg-show") { const tg = myTags().find(x => x.id === a.dataset.id); if (tg) tagShow(tg); return; }
  if (act === "tg-copy") { try { await navigator.clipboard.writeText(a.dataset.v); toast("Link copied."); } catch (e) { toast(a.dataset.v); } return; }
  if (act === "tg-print") { const img = $("#qr-box img"); if (!img) return; const w = window.open("", "_blank"); if (w) { w.document.write(`<title>TaskerBay tag</title><div style="font-family:sans-serif;text-align:center;padding:40px"><img src="${img.src}" style="width:60mm;height:60mm"><p style="font-size:14pt">${esc($("#sheet-title").textContent)}</p></div>`); w.document.close(); setTimeout(() => w.print(), 300); } return; }
  if (act === "tg-nfc") { try { const nd = new NDEFReader(); toast("Hold the sticker to the back of your phone…"); await nd.write({ records: [{ recordType: "url", data: a.dataset.v }] }); toast("Written! Tap the sticker to try it."); } catch (e) { toast("Couldn't write the sticker: " + (e.message || e)); } return; }
  if (act === "hm-off") { U.hmOff = Math.max(0, +a.dataset.v); render(); return; }
  if (act === "ins-all") { U.insAll = a.dataset.v === "1"; render(); return; }
  if (act === "v-lock") { VK = null; for (const k in vNotes) delete vNotes[k]; U.vOpen = undefined; render(); return; }
  if (act === "v-new") { U.vOpen = "new"; render(); setTimeout(() => $("#v-title")?.focus(), 50); return; }
  if (act === "v-openn") { U.vOpen = a.dataset.id; render(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (act === "v-close") { U.vOpen = undefined; render(); return; }
  if (act === "v-del") { const n = (S.db.private_notes || []).find(x => x.id === a.dataset.id); if (n && confirmTap(a, "Tap again to delete")) { await remove("private_notes", n); U.vOpen = undefined; toast("Note deleted."); render(); } return; }
  if (act === "cf-del" || act === "cf-chip") { const f = (S.db.custom_fields || []).find(x => x.id === a.dataset.id); if (!f) return; if (act === "cf-del" && !confirmTap(a, "Tap again to delete")) return; try { act === "cf-del" ? await remove("custom_fields", f) : await update("custom_fields", f, { show_chip: !f.show_chip }); } catch (e) { toast(e.message); } render(); return; }
  if (act === "plan-week") { planSheet(); return; }
  if (act === "esc-toggle" || act === "esc-del") { const r = (S.db.escalation_rules || []).find(x => x.id === a.dataset.id); if (!r) return; try { act === "esc-del" ? await remove("escalation_rules", r) : await update("escalation_rules", r, { active: !r.active }); } catch (e) { toast(e.message); } render(); return; }
  if (act === "rep-pdf") { a.disabled = true; try { await reportPdf(); } catch (e) { toast("Couldn't make the PDF: " + (e.message || e)); } a.disabled = false; return; }
  if (act === "act-kind") { U.actKind = a.dataset.v; render(); return; }
  if (act === "act-more") { a.disabled = true; try { await actMore(); } catch (e) { toast(e.message); a.disabled = false; } return; }
  if (act === "adm-refresh") { U.adm = U.trend = U.inv = U.fb = U.flags = undefined; U.newInv = null; render(); return; }
  if (act === "tpl-open") { closeSheet(); setTimeout(() => templateSheet(), 10); return; }
  if (act === "tpl-pick") { templateSheet(a.dataset.k); return; }
  if (act === "tpl-save") { await tplSave(a.dataset.id); return; }
  if (act === "tpl-del") { const r = (S.db.task_templates || []).find(x => x.id === a.dataset.id); if (r) { await remove("task_templates", r); toast("Template deleted.", () => insert("task_templates", r)); templateSheet(); } return; }
  switch (act) {
    case "add": chooser(); break;
    case "close-sheet": closeSheet(); break;
    case "new-task": closeSheet(); setTimeout(() => newTaskSheet({ due_date: a.dataset.due || (U.view === "plan" ? U.planDay : null), workflow_id: a.dataset.wf, stage: a.dataset.stage }), 10); break;
    case "open-task": openTask(id); break;
    case "toggle": if (t) await toggleDone(t, a.closest(".row,.srow") || a); break;
    case "star": if (t) { await E.changeTask(t, { starred: !t.starred }); buzz(10); if (!t.starred) toast("Starred for today ⭐"); } break;
    case "filter": U.taskFilter = a.dataset.v; render(); break;
    case "area": U.areaFilter = a.dataset.v; render(); break;
    case "task-mode": U.taskMode = a.dataset.v; render(true); break;
    case "board-wf": U.boardWf = a.dataset.v; render(); break;
    case "set-stage": { const tt = task(U.sheet?.id); if (tt && tt.stage !== a.dataset.v) { await E.changeTask(tt, { stage: a.dataset.v }); if (E.isDone(task(tt.id))) { const r = a.getBoundingClientRect(); burst(r.left + r.width / 2, r.top); } buzz(10); } break; }
    case "expand": U.expanded.has(id) ? U.expanded.delete(id) : U.expanded.add(id); refreshTaskSheet(); if (U.expanded.has(id)) setTimeout(() => $(`[data-sub-input="${id}"]`)?.focus(), 30); break;
    case "add-sub": U.expanded.add(id); refreshTaskSheet(); setTimeout(() => $(`[data-sub-input="${id}"]`)?.focus(), 30); break;
    case "post-update": {
      const tt = task(U.sheet?.id); if (!tt) break;
      const an = analyzeUpdate(tt, $("#upd-text").value);
      const note = an.note, d = $("#upd-date").value || null, tm = $("#upd-time").value || null, st = $("#upd-stage").value, rem = parseInt($("#upd-rem")?.value ?? "0", 10);
      for (const s0 of an.doneSteps) { const cur = task(s0.id); if (cur && !E.isDone(cur)) await E.completeTask(cur); }
      if (an.next) {
        if (an.next.step) { const cur = task(an.next.step.id); if (cur) await E.changeTask(cur, { due_date: d, due_time: tm, remind_before: -1, starred: true }); }
        else await E.createTask({ title: an.next.title, parent_id: tt.id, area: tt.area, assignee_id: tt.assignee_id, due_date: d, due_time: tm, remind_before: -1, workflow_id: tt.workflow_id }, 1);
      }
      if ((tt.remind_before ?? 0) !== rem) await E.changeTask(task(tt.id), { remind_before: rem });
      const res = await E.statusUpdate(task(tt.id), { note, due_date: d, due_time: tm, stage: E.isDone(task(tt.id)) ? undefined : st });
      if (!res && !an.doneSteps.length && !an.next) { toast("Type a status or change the date, time or stage first."); break; }
      $("#upd-text").value = ""; ["upd-date", "upd-time"].forEach(id => { const n = $("#" + id); if (n) { n.defaultValue = n.value; delete n.dataset.manual; } });
      const fin = task(tt.id) || res; buzz(10);
      toast([an.doneSteps.length ? `✓ ${an.doneSteps.length} step${an.doneSteps.length > 1 ? "s" : ""} done` : "", an.next ? `next: ${an.next.step ? an.next.step.title : an.next.title}` : "", fin?.due_date ? `🔔 ${dueLabel(fin)}` : ""].filter(Boolean).join(" · ") || "Update saved."); break;
    }
    case "delete-task": if (t) { closeSheet(); await deleteWithUndo(t); } break;
    case "focus-task": closeSheet(); FT.taskId = id; if (!FT.running) setMode("focus"); go("focus"); break;
    case "schedule": if (t) { await E.changeTask(t, { due_date: a.dataset.v }); toast("Scheduled."); } break;
    case "week": U.planWeek = +a.dataset.v === 0 ? 0 : U.planWeek + +a.dataset.v; if (+a.dataset.v === 0) U.planDay = dkey(); else { const b = addDays(new Date(), U.planWeek * 7); U.planDay = dkey(addDays(b, -((b.getDay() + 6) % 7))); } render(); break;
    case "plan-day": U.planDay = a.dataset.v; render(); break;
    case "routine": { const r = S.db.routine_items.find(x => x.id === id); if (r) await toggleRoutine(r, a); break; }
    case "routine-new": closeSheet(); setTimeout(() => routineSheet(), 10); break;
    case "routine-edit": routineSheet(S.db.routine_items.find(x => x.id === id)); break;
    case "routine-del": { const r = S.db.routine_items.find(x => x.id === id); closeSheet(); await remove("routine_items", r); toast("Routine item deleted.", () => insert("routine_items", r)); break; }
    case "mood": { const v = +a.dataset.v, j = S.db.journal.find(x => x.day === dkey() && x.user_id === me()) || {}; await upsert("journal", { user_id: me(), day: dkey(), mood: j.mood === v ? null : v, win: j.win || "", note: j.note || "" }); buzz(10); break; }
    case "month": { const [y, m] = U.month.split("-").map(Number), d = new Date(y, m - 1 + +a.dataset.v, 1); U.month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; render(true); break; }
    case "new-expense": closeSheet(); setTimeout(() => expenseSheet(), 10); break;
    case "edit-expense": expenseSheet(S.db.expenses.find(x => x.id === id)); break;
    case "del-expense": { const x = S.db.expenses.find(y => y.id === id); closeSheet(); await remove("expenses", x); toast("Entry deleted.", () => insert("expenses", x)); break; }
    case "budgets": budgetSheet(); break;
    case "csv": { const { inMonth } = monthData(U.month); const csv = ["Date,Title,Flow,Category,Amount,Paid by,Note", ...inMonth.sort((a, b) => a.date.localeCompare(b.date)).map(x => [x.date, x.title, x.flow === "in" ? "Income" : "Expense", x.category, x.amount, x.paid_by, x.note].map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))].join("\n"); navigator.clipboard?.writeText(csv).then(() => toast(`Copied ${inMonth.length} rows. Paste into Excel or Sheets.`), () => toast("Couldn't copy here.")); break; }
    case "ft-mode": if (!FT.running) { setMode(a.dataset.v); render(); } else toast("Pause first to switch."); break;
    case "ft-toggle": if (FT.running) { clearInterval(FT.timer); FT.running = false; document.title = "TaskerBay"; } else { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume?.(); } catch (e) {} FT.running = true; FT.endAt = Date.now() + FT.left * 1000; FT.timer = setInterval(ftTick, 250); } render(); break;
    case "ft-reset": clearInterval(FT.timer); FT.running = false; FT.left = FT.len; document.title = "TaskerBay"; render(); break;
    case "ft-finish": { const ft = task(FT.taskId); if (ft) { await toggleDone(ft); FT.taskId = ""; render(); } break; }
    case "ws-switch": wsSwitchSheet(); break;
    case "ws-go": switchWs(id); break;
    case "ws-new": closeSheet(); setTimeout(() => wsSheet(false), 10); break;
    case "ws-edit": wsSheet(true); break;
    case "invite": inviteSheet(); break;
    case "invite-cancel": { const i = S.db.workspace_invites.find(x => x.id === id); if (i) await remove("workspace_invites", i); break; }
    case "member-remove": { const m = S.db.workspace_members.find(x => x.user_id === id); if (m) { await remove("workspace_members", m); toast(`${nameOf(id)} removed from the workspace.`); } break; }
    case "wf-new": wfSheet(); break;
    case "wf-edit": if (["owner", "admin"].includes(myRole())) wfSheet(S.db.workflows.find(w => w.id === id)); else toast("Only admins can edit workflows."); break;
    case "st-add": { const n = $$("#wf-stages .stage-edit").length; U.sheet.wf.stages.push({ key: "", name: "", color: "#64748B", type: "active" }); $("#wf-stages").insertAdjacentHTML("beforeend", U.stageRow({ key: "", name: "", color: "#64748B", type: "active" }, n)); $$("#wf-stages .stage-edit input.inp").pop().focus(); break; }
    case "st-del": a.closest(".stage-edit").remove(); break;
    case "st-up": { const r = a.closest(".stage-edit"); r.previousElementSibling?.before(r); break; }
    case "st-down": { const r = a.closest(".stage-edit"); r.nextElementSibling?.after(r); break; }
    case "wf-del": { const w = U.sheet.wf; if (S.db.workflows.length < 2) { toast("Keep at least one workflow."); break; } const used = S.db.tasks.filter(t => t.workflow_id === w.id).length; closeSheet(); const orig = S.db.workflows.find(x => x.id === w.id); await remove("workflows", orig); toast(`Workflow deleted${used ? `. ${used} task${used > 1 ? "s" : ""} now use the default` : ""}.`); break; }
    case "auto-new": closeSheet(); setTimeout(() => autoSheet(), 10); break;
    case "auto-edit": autoSheet(S.db.automations.find(x => x.id === id)); break;
    case "auto-toggle": { const r = S.db.automations.find(x => x.id === id); await update("automations", r, { enabled: !r.enabled }); toast(r.enabled ? "Rule paused." : "Rule on."); break; }
    case "auto-del": { const r = S.db.automations.find(x => x.id === U.sheet.a.id); closeSheet(); if (r) { await remove("automations", r); toast("Rule deleted.", () => insert("automations", r)); } break; }
    case "au-add": readAutoForm(); U.sheet.a.actions.push({ type: "set_priority", value: "High" }); reopenAuto(); break;
    case "au-del": readAutoForm(); U.sheet.a.actions.splice(+a.dataset.i, 1); reopenAuto(); break;
    case "notif": { const n = S.db.notifications.find(x => x.id === id); if (n && !n.read) update("notifications", n, { read: true }); if (n?.workspace_id && n.workspace_id !== S.wsId) await switchWs(n.workspace_id); if (n?.task_id && task(n.task_id)) openTask(n.task_id); else if (/^New sign-up request/.test(n?.body || "")) go("settings"); else if (/^💬/.test(n?.body || "")) go("chat"); else if (/^💰/.test(n?.body || "")) { U.fundId = null; go("funds"); } else if (/^📝/.test(n?.body || "")) go("approvals"); break; }
    case "read-all": for (const n of S.db.notifications.filter(n => !n.read)) update("notifications", n, { read: true }); break;
    case "palette": openPalette(); break;
    case "theme": cycleTheme(); render(); break;
    case "set-theme": theme = a.dataset.v; applyTheme(theme); try { localStorage.setItem("tb.theme", theme); } catch (e) {} lookChanged(); render(); break;
    case "install": deferredInstall?.prompt(); break;
    case "export": { const data = JSON.stringify({ exported: new Date().toISOString(), workspace: ws(), ...S.db }, null, 2); navigator.clipboard?.writeText(data).then(() => toast("All your data is copied as JSON."), () => toast("Couldn't copy here.")); break; }
    case "demo-reset": localStorage.removeItem("taskerbay.demo.v1"); location.reload(); break;
    case "demo-fresh": { const ok = U.confirmFresh === true; if (!ok) { U.confirmFresh = true; toast("Tap again to erase everything on this device and start fresh."); setTimeout(() => U.confirmFresh = false, 4000); break; } await api.startFresh(profile(me())?.full_name !== "You" ? profile(me())?.full_name : "", true); break; }
    case "sign-out": { try { const reg = await navigator.serviceWorker?.ready; const sub = await reg?.pushManager?.getSubscription(); if (sub) { await api.removePush(sub.endpoint); await sub.unsubscribe(); } } catch (e) {} await api.signOut(); break; }
    case "chat-del": { const m = S.db.chat_messages.find(x => x.id === id); if (m && m.author_id === me()) { if (U.confirmDel !== id) { U.confirmDel = id; toast("Tap ✕ again to delete this message."); setTimeout(() => { if (U.confirmDel === id) U.confirmDel = null; }, 3000); break; } U.confirmDel = null; await remove("chat_messages", m); } break; }
    case "bulk": bulkSheet(); setTimeout(() => $("#bk-text")?.focus(), 60); break;
    case "bk-save": await bulkSave(); break;
    case "bulk-import": { closeSheet(); setTimeout(() => bulkSheet(), 10); break; }
    case "bk-file-clear": { U.bulk.file = null; U.bulk.allowUpdates = !!$("#bk-upd")?.checked; const fi = $("#bk-file"); if (fi) fi.value = ""; bulkFilePanel(); bulkRefresh(true); break; }
    case "bk-def": { U.bulk.def = { date: nextWorkday(), time: "09:00" }; $("#bk-date").value = U.bulk.def.date; $("#bk-time").value = U.bulk.def.time; bulkRefresh(true); break; }
    case "backup-dl": case "backup-now": {
      a.disabled = true; const label = a.textContent; a.textContent = "Preparing…";
      try { const { blob, name } = await api.downloadBackup(act === "backup-now"); const url = URL.createObjectURL(blob); const l = document.createElement("a"); l.href = url; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000); toast(`Downloaded ${name}. Keep it somewhere private.`); }
      catch (e) { toast(e.message); }
      a.disabled = false; a.textContent = label; break;
    }
    case "old-done": { a.disabled = true; a.textContent = "Loading…"; try { const n = await api.loadOldDone(S.wsId); U.oldDone = S.wsId; toast(n ? `Loaded ${n} older finished task${n > 1 ? "s" : ""}.` : "No older finished tasks."); } catch (e) { toast(e.message); } render(); break; }
    case "keep-spell": { const inp = a.closest(".qa-hint")?.previousElementSibling?.querySelector?.("input") || $("[data-quick]"); const v = inp?.value || ""; const sp = SP.fix(v); SP.learn(sp.changes.map(c => c.from)); U.keepSpell = v; const h = $(`[data-hint-for="${inp?.id}"]`); if (h) h.innerHTML = hintFor(v); toast("OK, I'll keep your spelling for those words from now on."); break; }
    case "push-on": await enablePush(); break;
    case "acc-mfa": { a.disabled = true; try { await api.rpc("admin_mfa_reset", { target: a.dataset.id }); toast("Done. They can sign in with just their password and set up 2-step again."); } catch (e) { toast(e.message); } a.disabled = false; break; }
    case "acc-email": {
      const x = (U.access || []).find(r => r.id === id); if (!x) break;
      U.sheet = { type: "acc-email" };
      openSheet(`<h2 id="sheet-title">Change email</h2><form data-form="acc-email" data-id="${x.id}">
        <p class="muted" style="margin:-4px 0 12px">${esc(x.full_name || "This person")} signs in with <b>${esc(x.email || "")}</b>. After the change they use the new email with their same password. Their tasks and access stay the same.</p>
        <div class="field"><label for="ae-mail">New email</label><input class="inp" id="ae-mail" type="email" required autocomplete="off" value="${esc(x.email || "")}"></div>
        <div class="sheet-actions"><button class="btn" type="submit">Save new email</button></div></form>`);
      setTimeout(() => { const i = $("#ae-mail"); i?.focus(); i?.select(); }, 50);
      break;
    }
    case "acc-grant": { U.adm = undefined;
      const x = (U.access || []).find(r => r.id === id), days = a.dataset.days ? +a.dataset.days : null; a.disabled = true;
      try {
        await api.setAccess(id, true, days);
        let note = days ? (x?.approved && x?.access_until ? `Added ${days === 30 ? "1 month" : days + " days"} to ${x?.full_name || "their"} trial. They've been emailed.` : `${x?.full_name || "They"} can use TaskerBay for ${days} days.`) : `${x?.full_name || "They"} now have permanent access.${x?.approved ? " They've been emailed." : ""}`;
        if (x && !x.activated_at && api.mail) { try { const r = await api.mail("activation", id); if (r.sent) note += ` Activation email sent to ${r.email}.`; } catch (e) { note += ` (Activation email failed: ${e.message})`; } }
        toast(note);
      } catch (e) { toast(e.message); }
      U.access = null; render(); break;
    }
    case "acc-activate": { a.disabled = true; try { const r = await api.mail("activation", id); toast(r.sent ? `Activation email sent to ${r.email}.` : "They've already activated."); } catch (e) { toast(e.message); } U.access = null; render(); break; }
    case "acc-approve": { const x = (U.access || []).find(r => r.id === id); try { await api.setAccess(id, true); toast(`${x?.full_name || "They"} can now use TaskerBay.`); } catch (e) { toast(e.message); } U.access = null; render(); break; }
    case "acc-remove": { const x = (U.access || []).find(r => r.id === id); if (U.confirmRm !== id) { U.confirmRm = id; toast(`Tap again to remove ${x?.full_name || "this account"} and all their data.`); setTimeout(() => { if (U.confirmRm === id) U.confirmRm = null; }, 4000); break; } U.confirmRm = null; try { await api.setAccess(id, false); toast("Account removed."); } catch (e) { toast(e.message); } U.access = null; render(); break; }
    case "push-test": { const r = await api.testPush().catch(e => ({ error: e.message })); toast(r?.sent ? `Test popup sent to ${r.sent} device${r.sent > 1 ? "s" : ""}.` : r?.error ? `Couldn't send: ${r.error}` : "No device is set up for popups yet."); break; }
    case "push-off": { try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub) { await api.removePush(sub.endpoint); await sub.unsubscribe(); } } catch (e) {} U.pushOn = false; try { localStorage.setItem("tb.pushOff", "1"); } catch (e) {} toast("Popups turned off on this device."); render(); break; }
    case "push-banner-x": { try { localStorage.setItem("tb.pushBanner", "no"); } catch (e) {} render(); break; }
    case "ai-plan": aiPlan(); break;
    case "ai-plan-star": { const ids = (U.plan?.top3 || []).filter(task); for (const i of ids) { const tt = task(i); if (!tt.starred) await E.changeTask(tt, { starred: true }); } toast(`Starred ${ids.length} for today ⭐`); break; }
    case "ai-breakdown": aiBreakdown(); break;
    case "ai-month": aiMonth(); break;
    case "capture": closeSheet(); setTimeout(captureSheet, 10); break;
    case "capture-run": aiCapture(); break;
    case "capture-save": {
      const chosen = $$("#cap-out input[data-ci]").filter(c => c.checked).map(c => capItems[+c.dataset.ci]); closeSheet(); let nt = 0, ne = 0;
      for (const x of chosen) {
        if (x.type === "task") { const nt_ = await E.createTask({ title: x.title, due_date: x.due_date, area: x.area, priority: x.priority, assignee_id: x.assignee || me() }); for (const s of x.steps) await E.createTask({ title: s, parent_id: nt_.id, area: x.area }, 1); nt++; }
        else { await insert("expenses", { id: uuid(), user_id: me(), title: x.title, amount: x.amount, flow: x.flow, category: x.category, date: x.date, paid_by: "Card", note: "", created_at: new Date().toISOString() }); ne++; }
      }
      burst(innerWidth / 2, innerHeight / 2, 30); toast(`Added ${[nt && `${nt} task${nt > 1 ? "s" : ""}`, ne && `${ne} expense${ne > 1 ? "s" : ""}`].filter(Boolean).join(" and ") || "nothing"}.`); break;
    }
  }
});
function reopenAuto() { const s = U.sheet; autoSheet(s.a, s.isNew); }

document.addEventListener("change", async e => {
  if (e.target.id === "sum-on") { await saveSummary({ summary_on: e.target.checked }); render(); return; }
  if (e.target.id === "sum-time") { const [h, m2] = e.target.value.split(":").map(Number); if (Number.isFinite(h)) await saveSummary({ summary_min: h * 60 + (m2 || 0) }); return; }
  if (e.target.id === "wake-tg") { lsSet("tb.wake", e.target.checked); if (e.target.checked) { wakeStart(); toast("Say “Hey KAI” any time TaskerBay is open."); } else wakeStop(); return; }
  if (e.target.id === "ask-ai") { lsSet("tb.askAI", e.target.checked); return; }
  if (e.target.id === "ask-readall") { U.ask.readAll = e.target.checked; lsSet("tb.askReadAll", U.ask.readAll); return; }
  if (e.target.id === "tt-range") { U.travel = 90 - +e.target.value; render(); return; }
  if (e.target.dataset.mt != null) { const r = U.mtRows?.[+e.target.dataset.mt]; if (r) { r.on = e.target.checked; render(); } return; }
  if (e.target.dataset.mtWho != null) { const r = U.mtRows?.[+e.target.dataset.mtWho]; if (r) r.assignee = e.target.value; return; }
  if (["fr-who", "fr-cat", "fr-from", "fr-to"].includes(e.target.id)) { const v = e.target.value; if (e.target.id === "fr-who") U.fundRepWho = v; else if (e.target.id === "fr-cat") U.fundRepCat = v; else if (e.target.id === "fr-from") U.fundFrom = v; else U.fundTo = v; render(); return; }
  if (e.target.id === "tg-kind") { ["habit", "timer", "list", "add"].forEach(k => { const el = $("#tg-ref-" + k); if (el) el.style.display = k === e.target.value ? "" : "none"; }); return; }
  if (e.target.id === "geo-on") { try { localStorage.setItem("tb.geo", e.target.checked ? "1" : "0"); } catch (err) {} placeWatch(); toast(e.target.checked ? "Place reminders are on for this device." : "Place reminders are off on this device."); return; }
  if (e.target.id === "tf-place" || e.target.id === "tf-place-when") { const t = task(e.target.dataset.id); if (!t) return; const id = $("#tf-place").value; await E.changeTask(t, { place: id ? { id, when: $("#tf-place-when").value } : null }); if (id) { try { localStorage.setItem("tb.geo", "1"); } catch (err) {} placeWatch(); } return; }
  if (e.target.id === "cf-type") { const o = $("#cf-opts"); if (o) o.style.display = e.target.value === "select" ? "" : "none"; return; }
  if (e.target.dataset?.cf) { const t = task(e.target.dataset.task), f = (S.db.custom_fields || []).find(x => x.id === e.target.dataset.cf); if (!t || !f) return; let v = e.target.value.trim();
    if (f.type === "number" && v) { const n = parseFloat(v.replace(/,/g, "")); if (isNaN(n)) return toast("That's not a number."); v = n; }
    const c = { ...(t.custom || {}) }; if (v === "") delete c[f.id]; else c[f.id] = v; try { await E.changeTask(t, { custom: c }); } catch (err) { toast(err.message); } return; }
  if (e.target.id === "dep-add" && e.target.value) { const t = task(e.target.dataset.id); if (t) await depSet(t, [...(t.blocked_by || []), e.target.value]); return; }
  if (e.target.id === "rg-c") { const c = e.target.value; try { await saveRegion({ region: c, work_days: CAL.defaultWorkDays(c) }); toast(`Using ${CAL.countryName(c)}'s weekend and holidays.`); } catch (err) { toast(err.message); } return; }
  if (e.target.dataset?.hol) { const d = e.target.dataset.hol, p = { off: [], add: [], ...holPrefs() }; const set = new Set(p.off); e.target.checked ? set.delete(d) : set.add(d); p.off = [...set]; try { await saveRegion({ holiday_prefs: p }); } catch (err) { toast(err.message); } return; }
  if (e.target.dataset?.pack) { const k = e.target.dataset.pack, cur = new Set(myPacks()); e.target.checked ? cur.add(k) : cur.delete(k); const v = [...cur], pr = profile(me());
    try { localStorage.setItem("tb.packs", JSON.stringify(v)); } catch (err) {}
    if (pr) localUpsert("profiles", { ...pr, template_packs: v });
    if (S.mode === "cloud") { try { await api.updateProfile({ template_packs: v }); } catch (err) { toast(err.message); return; } }
    toast(e.target.checked ? "Pack added to your templates." : "Pack removed."); return; }
  if (e.target.id === "tp-date") { tplPreview(); return; }
  if (e.target.id === "dg-hour") { const h = +e.target.value, pr = profile(me()); try { await api.updateProfile({ email_digest_hour: h }); if (pr) localUpsert("profiles", { ...pr, email_digest_hour: h }); toast("Saved."); } catch (err) { toast(err.message); } return; }
  if (U.bulk && e.target.dataset?.bk === "on") { const r = U.bulk.rows[+e.target.dataset.i]; if (r) { r.on = e.target.checked; bulkRefresh(false); } return; }
  if (U.bulk && e.target.id === "bk-upd") { U.bulk.allowUpdates = e.target.checked; bulkRefresh(true); return; }
  if (U.bulk && e.target.id === "bk-spell") { U.bulk.fixSpell = e.target.checked; bulkRefresh(true); return; }
  if (U.bulk && e.target.id === "bk-file") { const f = e.target.files?.[0]; if (f) bulkFile(f); return; }
  if (U.bulk?.file && e.target.dataset?.bkmap) { U.bulk.file.map[e.target.dataset.bkmap] = +e.target.value; bulkRefresh(true); return; }
  if (U.bulk?.file && e.target.id === "bk-sheet") { const F = U.bulk.file; F.sheet = +e.target.value; const g = guessHeader(F.sheets[F.sheet].rows); Object.assign(F, { headerRow: g.headerRow, headers: g.headers, map: guessMap(g.headers, F.sheets[F.sheet].rows.slice(g.headerRow + 1)) }); bulkFilePanel(); bulkRefresh(true); return; }
  if (U.bulk?.file && e.target.id === "bk-hdr") { const F = U.bulk.file, rows = F.sheets[F.sheet].rows, first = rows.findIndex(r => r && r.some(Boolean)); const width = F.headers.length;
    if (e.target.checked) { const g = guessHeader(rows); const hr = /^Column [A-Z]+$/.test(g.headers[0] || "") && g.headers.every(h => /^Column [A-Z]+$/.test(h)) ? first : g.headerRow; F.headerRow = hr; F.headers = [...Array(width)].map((_, k) => rows[hr]?.[k] ? cellText(rows[hr][k]) : `Column ${String.fromCharCode(65 + k)}`); } else { F.headerRow = first - 1; F.headers = [...Array(width)].map((_, k) => `Column ${String.fromCharCode(65 + k)}`); }
    F.map = guessMap(F.headers, rows.slice(F.headerRow + 1)); bulkFilePanel(); bulkRefresh(true); return; }
  const el = e.target;
  if (el.dataset.tfield) { await saveTaskField(el); return; }
  if (el.id === "ft-task") { FT.taskId = el.value; render(); }
  if (el.id === "fd-who") { U.fundWho = el.value; render(); return; }
  if (el.id === "fe-who") { warnLimit(); return; }
  if (el.id === "fp-link") { const fe = $("#fp-email-f"); if (fe) fe.style.display = el.value === "email" ? "" : "none"; const o = el.selectedOptions[0]; if (el.value && el.value !== "email" && !$("#fp-name").value.trim()) $("#fp-name").value = o.textContent.replace(/ \(TaskerBay\)$/, ""); return; }
  if (el.id === "free-start" || el.id === "free-end") { if (el.value) { FREE[el.id === "free-start" ? "start" : "end"] = el.value; saveFree(); render(); } return; }
  if (el.id === "nt-due") $$("#sheet [data-quickdue] .pick").forEach(x => x.classList.toggle("on", x.dataset.v === el.value));
  if (el.id === "nt-due" || el.id === "nt-title") ntSim();
  if (el.id === "ef-title" && !U.sheet?.catTouched && $("#sheet form")?.dataset.new === "1") { const c = guessCat(el.value); if (c) $$('#sheet [data-pick="cat"] .pick').forEach(b => b.classList.toggle("on", b.dataset.v === c)); }
  if (el.id === "au-trigger") $("#au-stage-f").style.display = el.value === "stage_changed" ? "" : "none";
  if (el.dataset.at !== undefined) { readAutoForm(); reopenAuto(); }
  if (el.dataset.roleFor) { const m = S.db.workspace_members.find(x => x.user_id === el.dataset.roleFor); if (m) { await update("workspace_members", m, { role: el.value }); toast("Role updated."); } }
});
let journalTimer;
document.addEventListener("input", e => {
  if (e.target.id === "nt-title") { clearTimeout(U.simT); U.simT = setTimeout(ntSim, 250); }
  if (e.target.id === "ef-title" && !U.sheet?.catTouched && $("#sheet form")?.dataset.new === "1") { const c = guessCat(e.target.value); if (c) $$('#sheet [data-pick="cat"] .pick').forEach(b => b.classList.toggle("on", b.dataset.v === c)); }
  if (e.target.id === "tt-range") { const b = 90 - +e.target.value, el = $(".tt-date"); if (el) el.firstChild.textContent = b === 0 ? "Today" : parseKey(dkey(addDays(new Date(), -b))).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }); return; }
  if (e.target.id === "guide-q") { const q = e.target.value.trim().toLowerCase(); let n = 0; document.querySelectorAll(".guide-card").forEach(c => { const on = !q || q.split(/\s+/).every(w => c.dataset.text.includes(w)); c.hidden = !on; if (on) n++; }); document.querySelectorAll(".guide-grp").forEach(g => g.hidden = !g.querySelector(".guide-card:not([hidden])")); const none = document.querySelector(".guide-none"); if (none) none.hidden = !!n; return; }
  if (U.sheet?.type === "fund-entry" && e.target.id === "fe-amt") warnLimit();
  if (U.sheet?.type === "task" && ["upd-text", "upd-date", "upd-time"].includes(e.target.id)) { if (e.target.id !== "upd-text") e.target.dataset.manual = "1"; clearTimeout(U.updT); U.updT = setTimeout(() => { const t = task(U.sheet?.id); if (t) updatePreview(t); }, 200); }
  if (U.bulk && e.target.closest?.("#sheet")) {
    const el = e.target;
    if (el.id === "bk-text") { clearTimeout(U.bulkT); U.bulkT = setTimeout(() => bulkRefresh(true), 250); return; }
    if (el.id === "bk-date" || el.id === "bk-time") { U.bulk.def = { date: $("#bk-date").value || nextWorkday(), time: $("#bk-time").value || "09:00" }; bulkRefresh(true); return; }
    if (el.dataset.bk && el.dataset.bk !== "on") { const r = U.bulk.rows[+el.dataset.i]; if (r) { r[el.dataset.bk] = el.value; if (el.dataset.bk === "due_date" || el.dataset.bk === "due_time") r.auto = false; } return; }
  }
  if (e.target.closest?.('[data-form="chat"]')) { const t = e.target; t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 140) + "px"; }
  const el = e.target;
  if (el.dataset.quick) { const h = $(`[data-hint-for="${el.id}"]`); if (h) h.innerHTML = hintFor(el.value); }
  if (el.dataset.journal) { clearTimeout(journalTimer); const v = el.value; journalTimer = setTimeout(() => { const j = S.db.journal.find(x => x.day === dkey() && x.user_id === me()) || {}; upsert("journal", { user_id: me(), day: dkey(), mood: j.mood ?? null, win: v.trim(), note: j.note || "" }); }, 900); }
});
document.addEventListener("keydown", async e => {
  const el = e.target;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#palette-wrap").classList.contains("on") ? closePalette() : openPalette(); return; }
  if (e.key === "Escape") { if ($("#palette-wrap").classList.contains("on")) closePalette(); else closeSheet(); return; }
  const typing = el.matches?.("input,textarea,select");
  if (!typing && S.ready && e.key === "/") { e.preventDefault(); openPalette(); return; }
  if (!typing && S.ready && e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey && !U.sheet) { e.preventDefault(); newTaskSheet(); return; }
  if ((e.key === "Enter" || e.key === " ") && el.matches?.(".main[role=button]")) { e.preventDefault(); el.click(); return; }
  if (e.key === "Enter" && el.id === "tf-title") { e.preventDefault(); el.blur(); return; }
  if (e.key === "Enter" && (el.id === "step-new" || el.dataset?.subInput)) {
    e.preventDefault(); const v = el.value.trim(); if (!v) return;
    const parent = el.id === "step-new" ? U.sheet.id : el.dataset.subInput, pt = task(parent);
    el.value = ""; await E.createTask({ title: v, parent_id: parent, area: pt?.area || "Personal", assignee_id: pt?.assignee_id || me(), workflow_id: E.defaultWorkflow()?.id }, 1);
    U.expanded.add(parent); buzz(8);
    setTimeout(() => (el.id === "step-new" ? $("#step-new") : $(`[data-sub-input="${parent}"]`))?.focus(), 40);
  }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && el.closest?.('[data-form="chat"]')) { e.preventDefault(); el.closest("form").requestSubmit(); return; }
  if (e.key === "Enter" && el.id === "upd-text" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('[data-action="post-update"]').click(); }
});

document.addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target, kind = f.dataset.form;
  if (kind?.startsWith("fd-")) { await fundSubmit(kind, f, e); return; }
  if (kind?.startsWith("x-")) { try { await xSubmit(kind, f); } catch (err) { toast(err.message || "Couldn't save."); } return; }
  if (kind === "tpl") { await tplCreate(f); return; }
  if (kind === "pl-add") { const name = $("#pl-name").value.trim(); if (!name) return; if (!navigator.geolocation) return toast("This device can't share its location.");
    toast("Finding where you are…"); navigator.geolocation.getCurrentPosition(async pos => { const p = { id: uuid().slice(0, 8), name, lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5), radius: Math.max(100, Math.min(400, Math.round(pos.coords.accuracy * 2) || 150)) }; try { localStorage.setItem("tb.geo", "1"); } catch (e) {} await savePlacesRow({ places: [...myPlaces().filter(x => x.name.toLowerCase() !== name.toLowerCase()), p].slice(0, 12) }); toast(`Saved “${name}”.`); }, err => toast(err.code === 1 ? "Allow location for taskerbay.com to save places." : "Couldn't get your location. Try again outside or near a window."), { enableHighAccuracy: true, timeout: 20000 }); return; }
  if (kind === "tg-add") { const kindV = $("#tg-kind").value, ref = (kindV === "add" ? $("#tg-ref-add").value.trim() : $("#tg-ref-" + kindV).value); if (!ref) return toast("Pick what the tag should do.");
    const name = kindV === "habit" ? S.db.routine_items.find(r => r.id === ref)?.name : kindV === "timer" ? task(ref)?.title : kindV === "list" ? (S.db.shared_lists || []).find(l => l.id === ref)?.name : ref;
    const tg = { id: uuid().slice(0, 8), kind: kindV, ref, name: `${TAG_KINDS[kindV]}: ${(name || "").slice(0, 50)}` }; await savePlacesRow({ tags: [...myTags(), tg].slice(0, 40) }); tagShow(tg); return; }
  if (kind?.startsWith("ls-")) { try { await listSubmit(kind, f); } catch (err) { toast(err.message); } return; }
  if (kind === "ib-name") { const v = $("#ib-name").value.trim().toLowerCase(); if (v === U.inbox?.username) return; try { await api.rpc("set_username", { new_name: v }); U.inbox = undefined; toast(`Your address is now ${v}@taskerbay.com. The old one stops working.`); render(); } catch (err) { toast(err.message); } return; }
  if (kind?.startsWith("v-")) { try { await vaultSubmit(kind, f); } catch (err) { toast(err.message || "Something went wrong."); } return; }
  if (kind === "cf-add") { const name = $("#cf-name").value.trim(), type = $("#cf-type").value, options = type === "select" ? $("#cf-opts").value.split(",").map(x => x.trim()).filter(Boolean).slice(0, 30) : [];
    if (type === "select" && !options.length) return toast("Add the choices, separated by commas.");
    try { await insert("custom_fields", { id: uuid(), workspace_id: S.wsId, name, type, options, show_chip: true, position: cFields().length, created_at: new Date().toISOString() }); toast(`Added “${name}”.`); render(); } catch (err) { toast(err.message); } return; }
  if (kind === "tm-add") { const m = parseInt($("#tm-min").value, 10); if (!(m > 0 && m <= 1440)) return toast("Enter minutes, 1 to 1440."); const t = task(f.dataset.id); try { await insert("time_entries", { id: uuid(), user_id: me(), workspace_id: t?.workspace_id || S.wsId, task_id: f.dataset.id, started_at: new Date(Date.now() - m * 6e4).toISOString(), ended_at: new Date().toISOString(), minutes: m, note: "", created_at: new Date().toISOString() }); toast(`Added ${durTxt(m)}.`); render(); } catch (err) { toast(err.message); } return; }
  if (kind === "plan2") { const picks = [...f.querySelectorAll("input[data-i]:checked")].map(x => U.plan2[+x.dataset.i]); const b = f.querySelector("[type=submit]"); b.disabled = true;
    try { for (const p of picks) await E.changeTask(p.t, { due_date: p.k, due_time: minT(p.s) + ":00", estimate_min: p.t.estimate_min || p.need }); closeSheet(); toast(`Scheduled ${picks.length} task${picks.length === 1 ? "" : "s"}.`); } catch (err) { b.disabled = false; toast(err.message); } return; }
  if (kind === "esc-add") { const n = parseInt($("#esc-n").value, 10), u = +$("#esc-u").value, w = $("#esc-who").value; if (!(n > 0)) return toast("Enter how long."); const hours = Math.min(2160, n * u);
    try { await insert("escalation_rules", { id: uuid(), workspace_id: S.wsId, kind: $("#esc-kind").value, hours, notify: w.startsWith("p:") ? "person" : w, person_id: w.startsWith("p:") ? w.slice(2) : null, high_only: $("#esc-high").checked, active: true, created_by: me(), created_at: new Date().toISOString() }); toast("Rule added. Matching items are checked every 15 minutes."); render(); } catch (err) { toast(err.message); } return; }
  if (kind === "rg-add") { const d = $("#rg-date").value; if (!d) return; const p = { off: [], add: [], ...holPrefs() }; p.add = [...p.add.filter(h => h.date !== d), { date: d, name: $("#rg-name").value.trim() || "Day off" }].sort((a, b) => a.date.localeCompare(b.date)).slice(-200); try { await saveRegion({ holiday_prefs: p }); toast("Day off added."); } catch (err) { toast(err.message); } return; }
  if (kind === "ap-new") { await apSubmit(f); return; }
  if (kind === "ap-decide") { const row = (S.db.approvals || []).find(x => x.id === f.dataset.id); if (!row) return; const ok = f.dataset.ok === "1", b = f.querySelector("[type=submit]"); b.disabled = true;
    try { await update("approvals", row, { status: ok ? "approved" : "rejected", decision_note: $("#ap-note").value.trim() }); closeSheet(); toast(ok ? "Approved." : "Rejected."); } catch (err) { b.disabled = false; toast(err.message); } return; }
  if (kind === "mfa-verify") { const b = f.querySelector("[type=submit]"); b.disabled = true; try { await api.mfaVerify(U.mfaEnroll.id, $("#mfa-new").value); U.mfaEnroll = null; U.mfa = undefined; toast("2-step sign-in is on. You'll need a code next time you sign in."); render(); } catch (err) { b.disabled = false; toast(err.message); } return; }
  if (kind === "acc-email") {
    const mail = $("#ae-mail").value.trim(), btn = f.querySelector("[type=submit]"); btn.disabled = true;
    try { await api.setEmail(f.dataset.id, mail); closeSheet(); toast(`Email changed to ${mail.toLowerCase()}. They'll sign in with it from now on.`); U.access = null; render(); }
    catch (err) { btn.disabled = false; toast(err.message || "Couldn't change the email."); }
    return;
  }
  if (kind === "chat") { await sendChat(f.dataset.task || null, $("textarea", f)); return; }
  if (kind === "quick") {
    const inp = $("input", f), typed = inp.value, h = $(`[data-hint-for="${inp.id}"]`);
    const sp = spellFix(typed, typed), raw = sp.text; U.keepSpell = null;
    const it = parseIntent(raw);
    if (it) {
      inp.value = ""; if (h) h.innerHTML = hintFor("");
      const res = await E.statusUpdate(it.task, { note: it.note, due_date: it.due_date, due_time: it.due_time, stage: it.stage });
      buzz(15);
      if (!res) toast(`“${it.task.title}” already looks like that.`);
      else toast(`Updated “${it.task.title}”${E.isDone(res) ? " · done ✅" : ` · ${E.stageOf(res).name}`}${it.due_date || it.due_time ? ` · next: ${dueLabel(res)}` : ""}`, null);
      if (res && E.isDone(res)) { const r = inp.getBoundingClientRect(); burst(r.left + r.width / 2, r.top); }
      inp.focus(); return;
    }
    const p = parseQuick(raw.replace(/^\+\s*/, "")); if (!p.title) { toast("Type what needs doing first."); return; }
    inp.value = ""; if (h) h.innerHTML = hintFor("");
    const nt = await E.createTask({ title: p.title, area: p.area, priority: p.priority, due_date: p.due_date, due_time: p.due_time, starred: p.starred, repeat: p.repeat, assignee_id: p.assignee_id, remind_before: p.remind_before ?? 0, estimate_min: p.estimate_min || null });
    inp.focus(); buzz(15);
    if (sp.changes.length) toast(`Task added · spelling fixed: ${sp.changes.map(c => c.from + " → " + c.to).join(", ")}`, async () => { const orig = parseQuick(typed.replace(/^\+\s*/, "")).title; SP.learn(sp.changes.map(c => c.from)); if (task(nt.id) && orig) await E.changeTask(task(nt.id), { title: orig }); });
    else toast("Task added.");
  }
  if (kind === "newtask") {
    const typedNt = $("#nt-title").value.trim(); if (!typedNt) return;
    const spNt = spellFix(typedNt), raw = spNt.text;
    const p = parseQuick(raw), wfId = $("#nt-wf").value, wf = S.db.workflows.find(w => w.id === wfId);
    const preset = U.sheet.preset || {};
    const ntTime = $("#nt-time")?.value || p.due_time || null, ntRem = p.remind_before ?? parseInt($("#nt-rem")?.value ?? "0", 10);
    const nt = await E.createTask({ title: p.title || raw, due_date: $("#nt-due").value || p.due_date || (ntTime ? dkey() : null), due_time: ntTime, remind_before: ntRem, area: $("#nt-area").value, priority: raw.includes("!") ? p.priority : $("#nt-pri").value, workflow_id: wfId, stage: preset.stage && wf?.stages.some(s => s.key === preset.stage) ? preset.stage : E.firstStage(wf), assignee_id: $("#nt-as")?.value || p.assignee_id || me(), starred: p.starred, repeat: p.repeat, estimate_min: p.estimate_min || null });
    for (const s of $("#nt-steps").value.split("\n").map(x => x.trim()).filter(Boolean)) await E.createTask({ title: s, parent_id: nt.id, area: nt.area, assignee_id: nt.assignee_id }, 1);
    closeSheet(); buzz(15);
    if (spNt.changes.length) toast(`Task created · spelling fixed: ${spNt.changes.map(c => c.from + " → " + c.to).join(", ")}`, async () => { SP.learn(spNt.changes.map(c => c.from)); const orig = parseQuick(typedNt).title || typedNt; if (task(nt.id)) await E.changeTask(task(nt.id), { title: orig }); });
    else toast("Task created.");
  }
  if (kind === "expense") {
    const amount = parseFloat(($("#ef-amt").value || "").replace(/,/g, "")); if (!(amount > 0)) { $("#ef-amt").focus(); toast("Enter an amount above zero."); return; }
    const flow = pickVal("flow") || "out", cat = pickVal("cat") || "Other";
    const old = S.db.expenses.find(x => x.id === f.dataset.id);
    const x = { id: f.dataset.id, user_id: me(), amount, flow, category: cat, title: $("#ef-title").value.trim() || cat, date: $("#ef-date").value || dkey(), paid_by: $("#ef-paid").value, note: $("#ef-note").value.trim(), created_at: old?.created_at || new Date().toISOString() };
    closeSheet(); await upsert("expenses", x); buzz(15);
    const b = S.db.budgets.find(y => y.category === cat);
    if (flow === "out" && b) { const used = monthData(x.date.slice(0, 7)).byCat[cat] || 0; if (used > b.amount) return toast(`⚠️ ${cat} is over budget: ${money(used)} of ${money(b.amount)}.`); if (used > b.amount * .8) return toast(`Heads up: ${cat} is at ${Math.round(used / b.amount * 100)}% of budget.`); }
    toast(f.dataset.new ? `${flow === "in" ? "Income" : "Expense"} of ${money(amount)} added.` : "Saved.");
  }
  if (kind === "budgets") {
    const want = {}; $$("[data-cat]", f).forEach(i => { const v = parseFloat((i.value || "").replace(/,/g, "")); if (v > 0) want[i.dataset.cat] = Math.round(v); });
    closeSheet();
    for (const b of [...S.db.budgets]) if (!want[b.category]) await remove("budgets", b);
    for (const [category, amount] of Object.entries(want)) await upsert("budgets", { user_id: me(), category, amount });
    toast("Budgets saved.");
  }
  if (kind === "routine") {
    const days = $$("#sheet .daysel button.on").map(b => +b.dataset.day).sort();
    if (!days.length) { toast("Pick at least one day."); return; }
    const old = S.db.routine_items.find(x => x.id === f.dataset.id);
    const r = { id: f.dataset.id, user_id: me(), name: $("#rf-name").value.trim(), icon: $("#rf-icon").value.trim() || "✅", time_of_day: $("#rf-time").value || null, days, position: old?.position ?? S.db.routine_items.length, archived: false, created_at: old?.created_at || new Date().toISOString() };
    closeSheet(); await upsert("routine_items", r); toast(f.dataset.new ? "Added to your routine." : "Saved.");
  }
  if (kind === "workflow") {
    const s = U.sheet, stages = readStages();
    if (stages.length < 2) { toast("A workflow needs at least two stages."); return; }
    if (!stages.some(x => x.type === "done")) { toast("Mark one stage as Done."); return; }
    const keys = new Set(); stages.forEach((x, i) => { while (keys.has(x.key)) x.key += "_" + i; keys.add(x.key); });
    const w = { ...s.wf, workspace_id: S.wsId, name: $("#wf-name").value.trim(), icon: $("#wf-icon").value.trim() || "🔀", stages, is_default: $("#wf-def").checked };
    closeSheet();
    if (w.is_default) for (const o of S.db.workflows.filter(x => x.is_default && x.id !== w.id)) await update("workflows", o, { is_default: false });
    if (s.isNew) await insert("workflows", { ...w, created_at: new Date().toISOString() }); else await update("workflows", S.db.workflows.find(x => x.id === w.id), { name: w.name, icon: w.icon, stages: w.stages, is_default: w.is_default });
    toast(s.isNew ? "Workflow created." : "Workflow saved.");
  }
  if (kind === "automation") {
    const a = readAutoForm(); if (!a.name) { toast("Give the rule a name."); return; }
    if (!a.actions.length) { toast("Add at least one action."); return; }
    const isNew = U.sheet.isNew; closeSheet();
    if (isNew) await insert("automations", { ...a, workspace_id: S.wsId, run_count: 0, created_by: me(), created_at: new Date().toISOString() });
    else await update("automations", S.db.automations.find(x => x.id === a.id), { name: a.name, trigger: a.trigger, conditions: a.conditions, actions: a.actions });
    toast(isNew ? "Automation created ⚡" : "Automation saved.");
  }
  if (kind === "invite") {
    const email = $("#iv-email").value.trim().toLowerCase(); if (!email) return;
    if (S.db.workspace_invites.some(i => i.email === email)) { toast("Already invited."); return; }
    closeSheet(); await insert("workspace_invites", { id: uuid(), workspace_id: S.wsId, email, role: pickVal("role") || "member", invited_by: me(), created_at: new Date().toISOString() });
    toast(`Invited ${email}. Ask them to sign up at your TaskerBay link with this email.`);
  }
  if (kind === "ws") {
    const name = $("#ws-name").value.trim(), icon = $("#ws-icon").value.trim() || "👥"; if (!name) return;
    if (U.sheet.edit) { closeSheet(); await update("workspaces", ws(), { name, icon }); toast("Workspace renamed."); }
    else { closeSheet(); const id = await api.rpc("create_workspace", { ws_name: name, ws_icon: icon }); await api.loadAll(); await switchWs(id); }
  }
  if (kind === "profile") { const n = $("#pf-name").value.trim(); if (n) { await api.updateProfile({ full_name: n }); localUpsert("profiles", { ...profile(me()), full_name: n }); emit(); toast("Saved."); } }
});

/* ================= Auth screen ================= */
function authScreen(mode = "in", msg = null) {
  const demo = S.mode === "demo";
  { const m = location.hash.match(/^#invite=(INV-[A-Z0-9]+)/i); if (m) { lsSet("tb.invite", m[1].toUpperCase()); history.replaceState(null, "", location.pathname); if (mode === "in" && !msg) mode = "up"; } }
  const inviteCode = lsGet("tb.invite");
  $("#root").innerHTML = `<div class="auth"><div class="auth-card">
    <div class="brand"><img src="icons/logo-full.png" alt="TaskerBay" class="brand-full" width="190" height="63"></div>
    <h1>${mode === "up" ? "Create your account" : mode === "magic" ? "Email me a link" : mode === "reset" ? "Reset password" : "Welcome back"}</h1>
    <p class="lead">Private workspace. Sign in to continue.</p>
    ${msg ? `<div class="msg ${msg.ok ? "ok" : "err"}">${esc(msg.text)}</div>` : ""}
    ${demo ? `<form id="fresh-form"><div class="field"><label for="fr-name">Your name</label><input class="inp" id="fr-name" autocomplete="given-name" placeholder="e.g. Munawar" required></div><button class="btn" type="submit">Start my planner</button></form>
    <p class="muted" style="font-size:12.5px;margin:10px 2px 0">Your data is saved on this device. Sign-in and sync across devices switch on once the account server is connected.</p>
    <div class="alt">or</div><button class="btn ghost" data-auth="demo">Explore with sample data</button>` : `
    ${mode === "in" || mode === "up" ? `<div class="seg"><button class="${mode === "in" ? "on" : ""}" data-auth-mode="in">Sign in</button><button class="${mode === "up" ? "on" : ""}" data-auth-mode="up">Create account</button></div>` : ""}
    <form id="auth-form">
      ${mode === "up" ? `${inviteCode ? `<input type="hidden" id="au-c" value="${esc(inviteCode)}"><div class="msg ok">🔗 You were invited, so your account opens straight away. Check your email to activate it.</div>` : `<input type="hidden" id="au-c" value=""><p class="muted" style="font-size:13px;margin:-4px 0 12px">The owner approves each new account. You'll get an email as soon as yours is approved.</p>`}<div class="field"><label for="au-n">Your name</label><input class="inp" id="au-n" autocomplete="name" required></div>` : ""}
      <div class="field"><label for="au-e">Email</label><input class="inp" type="email" id="au-e" autocomplete="email" required></div>
      ${mode === "in" || mode === "up" ? `<div class="field"><label for="au-p">Password</label><input class="inp" type="password" id="au-p" autocomplete="${mode === "up" ? "new-password" : "current-password"}" minlength="8" required></div>` : ""}
      <button class="btn" type="submit">${mode === "up" ? "Create account" : mode === "magic" ? "Send sign-in link" : mode === "reset" ? "Send reset link" : "Sign in"}</button>
    </form>
    <div class="alt">or</div>
    ${ENABLE_GOOGLE ? `<button class="btn ghost" data-auth="google" style="margin-bottom:8px">Continue with Google</button>` : ""}
    ${mode !== "magic" ? `<button class="btn ghost" data-auth-mode="magic">Email me a sign-in link</button>` : `<button class="btn ghost" data-auth-mode="in">Use a password instead</button>`}
    ${mode === "in" ? `<p style="text-align:center;margin:14px 0 0"><button class="link" data-auth-mode="reset">Forgot password?</button></p>` : ""}`}
    ${demo ? `<div class="feature-pills"><span>🔁 Routine</span><span>🗓️ Planner</span><span>✅ Tasks & steps</span><span>🔀 Workflows</span><span>⚡ Automations</span><span>👥 Teams</span><span>💰 Money</span></div>` : ""}
  </div></div>`;
  $$("[data-auth-mode]").forEach(b => b.onclick = () => authScreen(b.dataset.authMode));
  $("[data-auth=demo]")?.addEventListener("click", () => api.signIn());
  $("#fresh-form")?.addEventListener("submit", e => { e.preventDefault(); e.stopPropagation(); api.startFresh($("#fr-name").value.trim()); }, true);
  $("[data-auth=google]")?.addEventListener("click", () => api.google().catch(err => authScreen(mode, { text: err.message })));
  $("#auth-form")?.addEventListener("submit", async e => {
    e.preventDefault(); e.stopPropagation();
    const btn = $("#auth-form .btn"); btn.disabled = true; btn.textContent = "Please wait…";
    const email = $("#au-e").value.trim(), pw = $("#au-p")?.value;
    try {
      if (mode === "in") { await api.signIn(email, pw); location.reload(); }
      else if (mode === "up") { const live = await api.signUp($("#au-n").value.trim(), email, pw, $("#au-c").value.trim().toUpperCase()); try { localStorage.removeItem("tb.invite"); } catch (e) {} if (live) location.reload(); else authScreen("in", { ok: true, text: "Account created. Sign in with your email and password." }); }
      else if (mode === "magic") { await api.magic(email); authScreen("magic", { ok: true, text: `We sent a sign-in link to ${email}. Open it on this device.` }); }
      else if (mode === "reset") { await api.reset(email); authScreen("in", { ok: true, text: "If that email has an account, a reset link is on its way." }); }
    } catch (err) {
      const m = String(err.message || "");
      const text = mode === "up" && (/INVALID_INVITE|INVALID_ACCESS_CODE/i.test(m) || (/database error/i.test(m) && $("#au-c")?.value)) ? "That invite link has expired or was already used. Ask the owner for a new one, or remove the code and sign up normally."
        : mode === "magic" && /signups not allowed|not found|otp_disabled/i.test(m) ? "No account uses that email. Tap “Create account” first."
        : m || "Something went wrong.";
      authScreen(mode, { text });
    }
  }, true);
}

/* ================= PWA install ================= */
let deferredInstall = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; });
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});


/* ================= Voice add ================= */
const SPEECH = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);
let REC = null;
function voiceStart(btn) {
  const inp = $("#" + btn.dataset.for); if (!inp || !SPEECH) return;
  if (REC) { REC.stop(); return; }
  wakeStop();
  const r = new SPEECH(); REC = r;
  r.lang = navigator.language?.startsWith("en") ? navigator.language : "en-GB"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  const before = inp.value ? inp.value.trim() + " " : "";
  const ph = inp.placeholder; btn.classList.add("on"); btn.textContent = "⏺"; inp.placeholder = "Listening… say the task, day and time";
  r.onresult = e => { let txt = ""; for (const x of e.results) txt += x[0].transcript; inp.value = before + txt.trim(); inp.dispatchEvent(new Event("input", { bubbles: true })); };
  r.onerror = e => { if (e.error !== "aborted") voiceErr(e.error); };
  r.onend = () => { REC = null; btn.classList.remove("on"); btn.textContent = "🎤"; inp.placeholder = ph; inp.focus(); setTimeout(wakeStart, 800); };
  try { r.start(); } catch (e) { REC = null; btn.classList.remove("on"); btn.textContent = "🎤"; }
}

// Pasting several lines into a quick-add box opens Bulk add with them
document.addEventListener("paste", e => {
  const el = e.target; if (!el.matches?.("[data-quick]")) return;
  const txt = e.clipboardData?.getData("text") || "";
  if (splitBulk(txt).length > 1 && /\n/.test(txt.trim())) { e.preventDefault(); bulkSheet(txt.trim()); }
});

/* ================= Popup notifications (Web Push) ================= */
const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
function pushState() {
  if (S.mode !== "cloud" || !VAPID_PUBLIC_KEY) return "na";
  if (!pushSupported()) return IS_IOS && !STANDALONE ? "ios-install" : "unsupported";
  return Notification.permission === "granted" ? (U.pushOn ? "on" : "granted") : Notification.permission; // default | denied
}
const b64u = s => { const p = "=".repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function syncPush(quiet) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  await api.savePush({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_agent: navigator.userAgent.slice(0, 200) });
  U.pushOn = true; if (!quiet) render();
}
async function enablePush() {
  const st = pushState();
  if (st === "ios-install") { toast("On iPhone, first add TaskerBay to your Home Screen (Share → Add to Home Screen), then open it from there."); return; }
  if (st === "unsupported") { toast("This browser can't show popups. Try Chrome, Edge, Safari or Firefox."); return; }
  if (st === "denied") { toast("Popups are blocked for taskerbay.com. Allow notifications in your browser's site settings, then try again."); return; }
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("No problem. You can turn popups on any time in Settings."); render(); return; }
    await syncPush(true); try { localStorage.removeItem("tb.pushOff"); } catch (e) {}
    const r = await api.testPush().catch(() => null);
    toast(r?.sent ? "Popups are on. A test popup is on its way." : "Popups are on.");
    render();
  } catch (e) { console.error(e); toast(`Couldn't turn on popups: ${e.message || e}`); }
}
/* Outlook / Microsoft 365 calendar (one way: Outlook -> TaskerBay) */
function calendarCard() {
  if (!api.calendarStatus) return "";
  if (U.cal === undefined) { U.cal = null; api.calendarStatus().then(x => { U.cal = x || false; render(); }, () => { U.cal = "na"; render(); }); }
  if (U.cal === "na") return ""; // not available on this server yet
  const c = U.cal, n = (S.db.calendar_events || []).length;
  const ago = t => { if (!t) return "not yet"; const m = Math.round((Date.now() - new Date(t)) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  const howTo = `<details class="cal-how" ${c ? "" : "open"}><summary>How to get your Outlook calendar link</summary><ol>
      <li>On a computer, open <b>outlook.office.com</b> (Outlook on the web) and sign in with your work account.</li>
      <li>Click ⚙ <b>Settings</b> → <b>Calendar</b> → <b>Shared calendars</b>.</li>
      <li>Under <b>Publish a calendar</b>, pick <b>Calendar</b> and choose <b>Can view all details</b> (meeting titles) or <b>Can view when I'm busy</b> (times only, more private). Click <b>Publish</b>.</li>
      <li>Click the <b>ICS</b> link, choose <b>Copy link</b>, and paste it below.</li></ol>
      <p>If “Publish a calendar” isn't shown, your company has switched it off; ask IT to allow calendar publishing.</p></details>`;
  const form = `<div class="field" style="margin-top:10px"><label for="cal-url">Outlook ICS link</label><input class="inp" id="cal-url" type="url" inputmode="url" autocomplete="off" placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="cal-connect">Connect calendar</button>${c ? `<button class="btn ghost" data-action="cal-cancel">Cancel</button>` : ""}</div>`;
  let body;
  if (c === null) body = `<p class="muted" style="margin:0">Checking…</p>`;
  else if (!c || U.calEdit) body = `<p class="muted" style="margin:0 0 6px;font-size:14px">Show your Outlook / Microsoft 365 meetings in TaskerBay: on Today, in the Planner timeline, and as busy time in Free time. <b>One way only</b>: TaskerBay never changes your Outlook calendar.</p>${howTo}${form}`;
  else body = `<p style="margin:0 0 4px;font-size:14px">✅ Connected to <b>${esc(c.host || "Outlook")}</b></p>
    <p class="muted" style="margin:0 0 10px;font-size:13.5px">${n} meeting${n === 1 ? "" : "s"} from last week to 2 months ahead · checked ${ago(c.last_synced_at)} · updates every 10 minutes</p>
    ${c.last_error ? `<p class="flag" style="margin:0 0 10px">⚠️ Last check failed: ${esc(c.last_error)}</p>` : ""}
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-action="cal-sync">Sync now</button><button class="btn ghost" data-action="cal-edit">Change link</button><button class="btn ghost danger-t" data-action="cal-clear">Disconnect</button></div>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">Only you can see these meetings. The link is stored privately on the server and never shown again. To stop sharing completely, also click <b>Unpublish</b> in Outlook.</p>`;
  return `<div class="card"><div class="card-h"><h2>📅 Outlook calendar</h2>${c ? `<span class="chip ok">On</span>` : ""}</div>${body}</div>`;
}
async function calendarAction(act, a) {
  switch (act) {
    case "cal-connect": {
      const url = ($("#cal-url")?.value || "").trim();
      if (!url) { $("#cal-url")?.focus(); toast("Paste the ICS link from Outlook first."); return; }
      a.disabled = true; a.textContent = "Connecting…";
      try { await api.calendarSet(url); U.calEdit = false; const r = await api.calendarSync(); toast(`Connected. ${r?.n ?? (S.db.calendar_events || []).length} meetings loaded.`); }
      catch (e) { toast(e.message || "Couldn't connect."); }
      U.cal = undefined; render(); return;
    }
    case "cal-sync": { a.disabled = true; a.textContent = "Syncing…"; try { const r = await api.calendarSync(); toast(`Up to date. ${r?.n ?? 0} meetings.`); } catch (e) { toast(e.message); } U.cal = undefined; render(); return; }
    case "cal-edit": U.calEdit = true; render(); return;
    case "cal-cancel": U.calEdit = false; render(); return;
    case "cal-clear": {
      if (a.dataset.sure !== "1") { a.dataset.sure = "1"; a.textContent = "Tap again to disconnect"; return; }
      try { await api.calendarClear(); toast("Outlook calendar disconnected. Meetings removed from TaskerBay."); } catch (e) { toast(e.message); }
      U.cal = undefined; U.calEdit = false; render(); return;
    }
  }
}
function pushCard() {
  const st = pushState(); if (st === "na") return "";
  const body = {
    on: `<p class="muted" style="margin:0 0 12px;font-size:14px">✅ On for this device. You'll get a <b>9 AM summary</b> (your local time), a popup <b>at each task's time</b> (or earlier if you choose), routine reminders, and team updates.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-action="push-test">Send a test popup</button><button class="btn ghost" data-action="push-off">Turn off on this device</button></div>`,
    granted: `<p class="muted" style="margin:0 0 12px;font-size:14px">Popups are off on this device.</p><button class="btn" data-action="push-on">🔔 Turn on popups</button>`,
    default: `<p class="muted" style="margin:0 0 12px;font-size:14px">Get a <b>9 AM summary</b> of your day, reminders before tasks are due, and team updates, even when TaskerBay is closed. Turn it on once on each device you use.</p><button class="btn" data-action="push-on">🔔 Turn on popups</button>`,
    denied: `<p class="muted" style="margin:0;font-size:14px">Popups are blocked for this site. Open your browser's site settings for taskerbay.com, allow <b>Notifications</b>, then reload.</p>`,
    "ios-install": `<p class="muted" style="margin:0;font-size:14px">On iPhone, popups work once TaskerBay is on your Home Screen: Safari → Share → <b>Add to Home Screen</b>, open it from there, then come back here.</p>`,
    unsupported: `<p class="muted" style="margin:0;font-size:14px">This browser can't show popups. Chrome, Edge, Safari (iOS 16.4+) and Firefox all can.</p>`
  }[st];
  return `<div class="card"><div class="card-h"><h2>🔔 Popup notifications</h2></div>${body}</div>`;
}
function pushBanner() {
  const st = pushState(); let hid = false; try { hid = localStorage.getItem("tb.pushBanner") === "no"; } catch (e) {}
  if (hid || !["default", "ios-install"].includes(st)) return "";
  return `<div class="push-banner"><span class="ic">🔔</span><div><b>Get your 9 AM summary and reminders</b><small>${st === "ios-install" ? "Add TaskerBay to your Home Screen first, then turn on popups." : "Popups arrive even when TaskerBay is closed."}</small></div>${st === "default" ? `<button class="btn" data-action="push-on">Turn on</button>` : ""}<button class="x" data-action="push-banner-x" aria-label="Dismiss">✕</button></div>`;
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data?.type === "open" && e.data.url) { const h = new URL(e.data.url).hash; if (h) { if (location.hash === h) openFromHash(); else location.hash = h; } } });
// Links from popups: "#task=<id>&ws=<workspace>", "#chat&ws=<workspace>", "#inbox&ws=..."
function openFromHash() {
  const h = location.hash.slice(1); if (!h) return false;
  const parts = h.split("&"), head = parts[0], q = Object.fromEntries(parts.slice(1).map(x => x.split("=")));
  const isTask = head.startsWith("task="), view = isTask ? null : head;
  if (!isTask && !q.ws) return false;
  (async () => {
    let wsId = q.ws;
    if (isTask && !wsId && !task(head.slice(5))) { try { wsId = await api.taskWorkspace?.(head.slice(5)); } catch (e) {} }
    if (wsId && wsId !== S.wsId && S.db.workspaces.some(w => w.id === wsId)) await switchWs(wsId);
    if (isTask) {
      history.replaceState(null, "", "#" + U.view); const id = head.slice(5), t = task(id);
      if (!t) { toast("That task was deleted or you no longer have access to it."); return; }
      // buttons on the system notification: "Done" and "Snooze"
      if (q.do === "done") { if (!E.isDone(t)) await E.completeTask(t); markAlert(alertKey(t, "due")); toast(`Done: ${t.title}`); return; }
      if (q.do === "snooze") { const m = lastSnooze(), d = new Date(Date.now() + m * 60e3); await E.changeTask(t, { due_date: dkey(d), due_time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }); toast(`Snoozed ${snzLabel(m)}: ${t.title}`); return; }
      openTask(id);
    }
    else if (VIEWS[view]) go(view);
  })();
  return true;
}

/* ================= Chat (task chats + team chat) ================= */
const roomKey = taskId => taskId || "team";
const domRoom = r => roomKey(r).replace(/[^\w-]/g, "-");
const isDM = r => typeof r === "string" && r.startsWith("dm:");
const msgRoom = m => m.to_user ? "dm:" + (m.author_id === me() ? m.to_user : m.author_id) : (m.task_id || null);
const roomMsgs = taskId => S.db.chat_messages.filter(m => msgRoom(m) === (taskId || null)).sort((a, b) => a.created_at.localeCompare(b.created_at));
const lastRead = taskId => S.db.chat_reads.find(r => r.workspace_id === S.wsId && r.room === roomKey(taskId))?.last_read_at || "";
const chatUnread = taskId => roomMsgs(taskId).filter(m => m.author_id !== me() && m.created_at > lastRead(taskId)).length;
const chatUnreadAll = () => S.db.chat_messages.filter(m => m.author_id !== me() && m.created_at > lastRead(msgRoom(m))).length;
const markTimers = {};
function markRead(taskId) {
  if (!chatUnread(taskId)) return;
  const k = roomKey(taskId); clearTimeout(markTimers[k]);
  markTimers[k] = setTimeout(() => {
    const latest = roomMsgs(taskId).slice(-1)[0]?.created_at || new Date().toISOString();
    upsert("chat_reads", { user_id: me(), workspace_id: S.wsId, room: k, last_read_at: latest > new Date().toISOString() ? latest : new Date().toISOString() }).catch(() => {});
    // the matching Inbox alert is read too
    S.db.notifications.filter(n => !n.read && n.workspace_id === S.wsId && (isDM(taskId) ? /^✉️/.test(n.body) && n.actor_id === taskId.slice(3) : /^💬/.test(n.body) && (n.task_id || null) === (taskId || null))).forEach(n => update("notifications", n, { read: true }).catch(() => {}));
  }, 400);
}
function chatTime(iso) { const d = new Date(iso); return dkey(d) === dkey() ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
function chatPanel(taskId, inputId) {
  const msgs = roomMsgs(taskId), lr = lastRead(taskId); let prev = null, shownNew = false;
  const body = msgs.map(m => {
    const mine = m.author_id === me(), grouped = prev && prev.author_id === m.author_id && (new Date(m.created_at) - new Date(prev.created_at)) < 5 * 60e3;
    let sep = ""; if (!shownNew && !mine && lr && m.created_at > lr) { sep = `<div class="chat-new"><span>New</span></div>`; shownNew = true; }
    const day = !prev || dkey(new Date(prev.created_at)) !== dkey(new Date(m.created_at)) ? `<div class="chat-day">${dkey(new Date(m.created_at)) === dkey() ? "Today" : new Date(m.created_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</div>` : "";
    prev = m;
    return `${day}${sep}<div class="msg-row ${mine ? "me" : ""} ${grouped && !day && !sep ? "grouped" : ""}">${!mine ? (grouped && !day && !sep ? `<span class="av-sp"></span>` : avatar(m.author_id)) : ""}<div class="msg">${!mine && !(grouped && !day && !sep) ? `<b>${esc(nameOf(m.author_id))}</b>` : ""}${m.poll ? pollHtml(m) : `<p>${esc(U.tr?.[m.id] || m.body)}</p>`}<small>${chatTime(m.created_at)}${CAN_TR && !m.poll && m.body.length > 1 ? ` <button class="msg-tr" data-action="x-tr" data-id="${m.id}">${U.tr?.[m.id] ? "original" : "translate"}</button>` : ""}${mine ? ` <button class="msg-del" data-action="chat-del" data-id="${m.id}" aria-label="Delete message">✕</button>` : ""}</small></div></div>`;
  }).join("");
  return `<div class="chat-box" data-chat-room="${roomKey(taskId)}"><div class="chat-list" id="chat-list-${domRoom(taskId)}">${body || `<p class="muted chat-empty">${isDM(taskId) ? `Private chat with ${esc(nameOf(taskId.slice(3)).split(" ")[0])}. Only the two of you see it.` : taskId ? "No messages yet. Ask a question or share an update about this task." : "Say hello to your team 👋"}</p>`}</div>
    <form class="chat-send" data-form="chat" data-task="${taskId || ""}" autocomplete="off"><label for="${inputId}" class="sr">Message</label><textarea id="${inputId}" class="inp" rows="1" placeholder="Message${isDM(taskId) ? " " + esc(nameOf(taskId.slice(3)).split(" ")[0]) : taskId ? "" : " the team"}…" enterkeyhint="send"></textarea>${isDM(taskId) ? "" : `<button class="btn ghost chat-poll" type="button" data-action="x-poll" data-room="${taskId || ""}" title="Poll" aria-label="Create a poll">📊</button>`}<button class="btn" type="submit" aria-label="Send">${I.send || "➤"}</button></form></div>`;
}
function scrollChat(taskId, force) {
  const el = $("#chat-list-" + domRoom(taskId)); if (!el) return;
  const near = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  if (force || near || !el.dataset.seen) { el.scrollTop = el.scrollHeight; el.dataset.seen = "1"; }
}
function vChat() {
  const w = ws();
  if (!isTeam()) return `<div class="view-h"><div><h1>💬 Team chat</h1><p>${esc(w?.name || "")}</p></div></div>${emptyBox("Chat is for shared workspaces", "Create a shared workspace in Team & updates and invite people. Then you can chat here and inside every shared task.", I.chat)}<div style="text-align:center;margin-top:12px"><button class="btn" data-go="team">Go to Team</button></div>`;
  const others = S.db.workspace_members.filter(m => m.user_id !== me());
  const room = U.chatRoom && U.chatRoom !== "team" && others.some(m => "dm:" + m.user_id === U.chatRoom) ? U.chatRoom : null;
  setTimeout(() => { scrollChat(room); markRead(room); }, 0);
  const tab = (r, label, extra = "") => { const n = chatUnread(r); return `<button class="chat-room ${(room || null) === r ? "on" : ""}" data-action="x-room" data-v="${r || "team"}">${extra}<span>${label}</span>${n ? `<span class="badge">${n}</span>` : ""}</button>`; };
  return `<div class="view-h"><div><h1>💬 Team chat</h1><p>${esc(w?.icon || "")} ${esc(w?.name || "")} · ${S.db.workspace_members.map(m => esc(nameOf(m.user_id).split(" ")[0])).join(", ")}</p></div></div>
  <div class="chat-rooms">${tab(null, "# Everyone")}${others.map(m => tab("dm:" + m.user_id, esc(nameOf(m.user_id).split(" ")[0]), avatar(m.user_id))).join("")}</div>
  <div class="card chat-card">${chatPanel(room, "chat-in-team")}</div>`;
}
async function sendChat(taskId, input) {
  const body = input.value.trim(); if (!body) return;
  input.value = ""; input.style.height = "";
  const dm = isDM(taskId), row = { id: uuid(), workspace_id: S.wsId, task_id: dm ? null : taskId || null, to_user: dm ? taskId.slice(3) : null, author_id: me(), body: body.slice(0, 4000), created_at: new Date().toISOString() };
  try { await insert("chat_messages", row); upsert("chat_reads", { user_id: me(), workspace_id: S.wsId, room: roomKey(taskId), last_read_at: row.created_at }).catch(() => {}); buzz(8); }
  catch (e) { input.value = body; }
  setTimeout(() => scrollChat(taskId, true), 30);
}

/* ================= On-screen due alerts (while TaskerBay is open, on every device) ================= */
const myTask = t => (t.assignee_id || t.created_by) === me();
function dueAt(t) { if (!t.due_date || !t.due_time) return null; const [y, m, d] = t.due_date.split("-").map(Number), [h, mi] = fmtTime(t.due_time).split(":").map(Number); return new Date(y, m - 1, d, h, mi).getTime(); }
const alertKey = (t, kind) => `tb.al.${t.id}.${t.due_date}${fmtTime(t.due_time)}.${t.remind_before ?? 0}.${kind}`;
const seenAlert = k => { try { return !!localStorage.getItem(k); } catch (e) { return false; } };
const markAlert = k => { try { localStorage.setItem(k, "1"); } catch (e) {} };
function checkDueAlerts() {
  if (!S.ready || U.dueAlert) return;
  const now = Date.now();
  for (const t of S.db.tasks) {
    if (E.isDone(t) || !myTask(t) || (t.remind_before ?? 0) < 0) continue;
    const at = dueAt(t); if (!at) continue;
    const rb = t.remind_before ?? 0;
    if (now >= at && now - at < 60 * 60e3 && !seenAlert(alertKey(t, "due"))) return showDueAlert(t, "due");
    if (rb > 0 && now >= at - rb * 60e3 && now < at && !seenAlert(alertKey(t, "early"))) return showDueAlert(t, "early");
  }
}
function alertBeep() {
  try { const C = window.AudioContext || window.webkitAudioContext; const c = new C(); [0, .22, .44].forEach(o => { const g = c.createGain(), osc = c.createOscillator(); osc.type = "sine"; osc.frequency.value = 880; g.gain.setValueAtTime(0.0001, c.currentTime + o); g.gain.exponentialRampToValueAtTime(0.25, c.currentTime + o + .02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + o + .18); osc.connect(g).connect(c.destination); osc.start(c.currentTime + o); osc.stop(c.currentTime + o + .2); }); } catch (e) {}
  try { navigator.vibrate?.([200, 100, 200]); } catch (e) {}
}
const SNOOZE = [5, 10, 15, 30, 60, 120, 240];
const snzLabel = m => m >= 60 ? `${m / 60} h` : `${m} min`;
const lastSnooze = () => { try { const v = +localStorage.getItem("tb.snooze"); return SNOOZE.includes(v) ? v : 10; } catch (e) { return 10; } };
const saveSnooze = m => { try { localStorage.setItem("tb.snooze", String(m)); } catch (e) {} };
function showDueAlert(t, kind) {
  markAlert(alertKey(t, kind)); U.dueAlert = t.id;
  const left = Math.round((dueAt(t) - Date.now()) / 60e3);
  const head = kind === "due" ? "⏰ Due now" : left >= 60 * 20 ? "Due tomorrow" : left >= 60 ? `Due in ${Math.round(left / 60)} h` : `Due in ${Math.max(1, left)} min`;
  let host = $("#due-alert"); if (!host) { host = document.createElement("div"); host.id = "due-alert"; document.body.appendChild(host); }
  host.innerHTML = `<div class="da-card ${kind}" role="alertdialog" aria-labelledby="da-t" style="--p:${PRI_C[t.priority]}">
    <div class="da-head">${head}<span>${esc(dueLabel(t))}</span></div>
    <div class="da-t" id="da-t">${esc(t.title)}</div>
    ${t.status_note ? `<div class="da-note">💬 ${esc(t.status_note)}</div>` : ""}
    <div class="da-meta"><span class="chip" style="color:${PRI_C[t.priority]}">${esc(t.priority)}</span><span class="chip">${esc(t.area)}</span></div>
    <div class="da-actions"><button class="btn" data-da="done">✓ Done</button><button class="btn ghost" data-da="snz" data-m="${lastSnooze()}">Snooze ${snzLabel(lastSnooze())}</button><button class="btn ghost" data-da="snz-more" aria-expanded="false">More…</button><button class="btn ghost" data-da="open">Open</button></div>
    <div class="da-snooze" hidden><div class="da-snz-h">Snooze for</div>
      <div class="da-snz-grid">${SNOOZE.map(m => `<button class="pick ${m === lastSnooze() ? "on" : ""}" data-da="snz" data-m="${m}">${snzLabel(m)}</button>`).join("")}<button class="pick" data-da="snz" data-m="tomorrow">Tomorrow 9 AM</button><button class="pick" data-da="snz" data-m="nextwd">Next working day 9 AM</button></div>
      <div class="da-snz-custom"><input class="inp" type="datetime-local" id="da-when" aria-label="Pick a date and time"><button class="btn ghost" data-da="snz-custom">Set</button></div></div>
    <button class="da-x" data-da="close" aria-label="Dismiss">✕</button></div>`;
  host.classList.add("on"); alertBeep();
  const when = $("#da-when"); if (when) { const d = new Date(Date.now() + 60 * 60e3); when.value = `${dkey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; when.min = `${dkey()}T00:00`; }
  host.onclick = async e => {
    const b = e.target.closest("[data-da]"); if (!b) return;
    const act = b.dataset.da, cur = task(t.id);
    if (act === "snz-more") { const p = host.querySelector(".da-snooze"); p.hidden = !p.hidden; b.setAttribute("aria-expanded", String(!p.hidden)); b.textContent = p.hidden ? "More…" : "Hide"; return; }
    let target = null;
    if (act === "snz") { const m = b.dataset.m; target = m === "tomorrow" ? (() => { const d = addDays(new Date(), 1); d.setHours(9, 0, 0, 0); return d; })() : m === "nextwd" ? (() => { const d = parseKey(nextWorkday()); d.setHours(9, 0, 0, 0); return d; })() : new Date(Date.now() + +m * 60e3); if (/^\d+$/.test(m)) saveSnooze(+m); }
    if (act === "snz-custom") { const v = $("#da-when")?.value; const d = v ? new Date(v) : null; if (!d || isNaN(d) || d <= new Date()) { toast("Pick a time in the future."); return; } target = d; }
    host.classList.remove("on"); U.dueAlert = null;
    if (act === "done" && cur) { await E.completeTask(cur); toast(`Done: ${cur.title}`); }
    if (target && cur) { await E.changeTask(cur, { due_date: dkey(target), due_time: `${pad(target.getHours())}:${pad(target.getMinutes())}` }); toast(`Snoozed to ${target.toDateString() === new Date().toDateString() ? "" : target.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " "}${fmtTime(`${pad(target.getHours())}:${pad(target.getMinutes())}`)}`); }
    if (act === "open" && cur) openTask(cur.id);
    setTimeout(checkDueAlerts, 600);
  };
}
setInterval(checkDueAlerts, 15e3);
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkDueAlerts, 800); });

/* ================= Templates ================= */
// optional packs (HR & people) only show for people who switch them on in Settings
const myPacks = () => profile(me())?.template_packs || (() => { try { return JSON.parse(localStorage.getItem("tb.packs") || "[]"); } catch (e) { return []; } })();
const allTemplates = () => [...TP.BUILT_IN.filter(t => !t.pack || myPacks().includes(t.pack)), ...(S.db.task_templates || []).map(r => ({ ...r.data, id: r.id, key: "u:" + r.id, name: r.name, mine: true }))];
function templateSheet(key) {
  const list = allTemplates();
  U.sheet = { type: "tpl" };
  if (!key) {
    openSheet(`<h2 id="sheet-title">Start from a template</h2><p class="muted" style="margin:-4px 0 12px;font-size:14px">Creates the main task and every step with its own date. Change anything afterwards.</p>
    ${(() => { const card = t => `<button class="tpl-card" data-action="tpl-pick" data-k="${esc(t.key)}"><span class="ic">${esc(t.icon || "📋")}</span><span><b>${esc(t.name)}</b><small>${esc(t.blurb || `${t.steps.length} steps`)}</small></span><em>${t.steps.length} steps</em></button>`;
      const groups = [["Mine", list.filter(t => t.mine)], ...TP.CATS.map(c => [c, list.filter(t => !t.mine && t.cat === c)])].filter(g => g[1].length);
      return groups.map(([c, ts], i) => `<div class="tp-h" style="margin:${i ? 14 : 0}px 0 6px">${esc(c === "Mine" ? "My templates" : c)}</div><div class="tpl-list">${ts.map(card).join("")}</div>`).join(""); })()}
    <p class="muted" style="font-size:12.5px;margin:12px 0 0">Tip: open any task with steps and tap <b>📋 Save as template</b> to add your own here.</p>`, "wide");
    return;
  }
  const t = list.find(x => x.key === key); if (!t) return;
  const members = S.db.workspace_members.map(m => m.user_id);
  let anchor = TP.defaultAnchor(t); if (t.rule && TP.planSteps(t, anchor).some(x => x.due < dkey())) anchor = dkey(E.nextRepeat(t.rule, parseKey(anchor))); // this cycle already started: plan the next one
  const needsName = /\{name\}/.test(t.title || "");
  const who = (id, sel) => `<select class="inp" id="${id}">${(members.length ? members : [me()]).map(u => `<option value="${u}" ${u === sel ? "selected" : ""}>${esc(nameOf(u))}${u === me() ? " (me)" : ""}</option>`).join("")}</select>`;
  openSheet(`<h2 id="sheet-title">${esc(t.icon || "📋")} ${esc(t.name)}</h2>
  <form data-form="tpl" data-k="${esc(t.key)}" autocomplete="off">
    ${needsName ? `<div class="field"><label for="tp-name">${esc(t.nameLabel || "Name")}</label><input class="inp" id="tp-name" required></div>` : ""}
    <div class="grid g-2" style="gap:10px"><div class="field"><label for="tp-date">${esc(t.anchor || "Due date")}</label><input class="inp" type="date" id="tp-date" value="${anchor}" required></div>
    ${members.length > 1 ? `<div class="field"><label for="tp-who">Steps assigned to</label>${who("tp-who", me())}</div>` : ""}</div>
    ${members.length > 1 && t.steps.some(s => s[2] === "approval") ? `<div class="field"><label for="tp-appr">Approval by</label>${who("tp-appr", me())}</div>` : ""}
    ${t.repeat ? `<label class="tog" style="margin:4px 0 10px"><input type="checkbox" id="tp-rep" checked> Repeat ${esc(E.repeatLabel(t.rule))}. The next cycle and all its steps are created when this one is done.</label>` : ""}
    <div class="tpl-prev" id="tp-prev"></div>
    <div class="sheet-actions">${t.mine ? `<button type="button" class="btn danger" data-action="tpl-del" data-id="${t.id}">Delete template</button>` : `<button type="button" class="btn ghost" data-action="tpl-open">Back</button>`}<button class="btn" type="submit">Create ${t.steps.length + 1} tasks</button></div>
  </form>`, "wide");
  tplPreview();
}
function tplPreview() {
  const f = $('[data-form="tpl"]'), box = $("#tp-prev"); if (!f || !box) return;
  const t = allTemplates().find(x => x.key === f.dataset.k), a = $("#tp-date").value; if (!t || !a) return;
  const today = dkey();
  const plan = TP.planSteps(t, a), at = plan.filter(s => s.offset <= 0).length;
  const dl = k => parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const row = s => `<div class="tp-row ${s.due < today ? "past" : ""}"><span class="tp-d">${dl(s.due)}</span><span>${s.approval ? "✅ " : ""}${esc(s.title)}</span></div>`;
  box.innerHTML = `<div class="tp-h">Plan</div>` + plan.slice(0, at).map(row).join("") + `<div class="tp-row key"><span class="tp-d">${dl(a)}</span><b>${esc(t.anchor || "Due")}</b></div>` + plan.slice(at).map(row).join("");
  if (TP.planSteps(t, a).some(s => s.due < today)) box.insertAdjacentHTML("beforeend", `<p class="muted" style="font-size:12.5px;margin:8px 0 0">Steps in grey are already in the past. They'll show as overdue.</p>`);
}
async function tplCreate(f) {
  const t = allTemplates().find(x => x.key === f.dataset.k); if (!t) return;
  const a = $("#tp-date").value, name = $("#tp-name")?.value.trim() || "";
  if (!a) return toast("Pick the date first.");
  const owner = $("#tp-who")?.value || me(), appr = $("#tp-appr")?.value || owner;
  const wfs = E.workflows(), payWf = t.key === "payroll" ? wfs.find(w => w.name === "Payroll cycle") : null, apprWf = wfs.find(w => w.name === "Approval");
  const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Creating…";
  try {
    const parent = await E.createTask({ title: TP.fillTitle(t, a, name) || t.name, due_date: a, priority: t.priority || "Medium", area: "Work", assignee_id: owner, repeat: t.repeat && $("#tp-rep")?.checked ? t.rule : "", ...(payWf ? { workflow_id: payWf.id, stage: E.firstStage(payWf) } : {}) });
    let pos = Date.now();
    for (const s of TP.planSteps(t, a)) await E.createTask({ parent_id: parent.id, title: s.title, due_date: s.due, area: "Work", priority: s.approval ? "High" : "Medium", assignee_id: s.approval ? appr : owner, position: pos++, ...(s.approval && apprWf ? { workflow_id: apprWf.id, stage: E.firstStage(apprWf) } : {}) });
    closeSheet(); toast(`Created “${parent.title}” with ${t.steps.length} steps.`); setTimeout(() => openTask(parent.id), 250);
  } catch (e) { btn.disabled = false; btn.textContent = "Create"; toast(e.message); }
}
async function tplSave(id) {
  const t = task(id); if (!t) return;
  const data = TP.fromTask(t, E.childrenOf(t.id));
  const row = { id: uuid(), user_id: me(), name: (t.title || "My template").slice(0, 200), data, created_at: new Date().toISOString() };
  try { await insert("task_templates", row); toast(`Saved “${row.name}” as a template.`); } catch (e) { toast(e.message); }
}

/* ================= 2-step sign-in ================= */
function mfaScreen(factor) {
  $("#root").innerHTML = `<div class="auth"><div class="auth-card">
    <div class="brand"><img src="icons/logo-full.png" alt="TaskerBay" class="brand-full" width="190" height="63"></div>
    <h1>Enter your code</h1><p class="lead">Open your authenticator app and type the 6-digit code for TaskerBay.</p>
    <form id="mfa-f"><div class="field"><label for="mfa-c">6-digit code</label><input class="inp" id="mfa-c" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus style="letter-spacing:.3em;font-size:20px;text-align:center"></div>
    <button class="btn" type="submit" style="width:100%">Continue</button><p class="muted" id="mfa-msg" style="margin:10px 0 0;font-size:13.5px"></p></form>
    <div class="alt">or</div><button class="btn ghost" id="mfa-out">Sign out</button>
    <p class="muted" style="font-size:12.5px;margin-top:14px">Lost your phone? Ask the TaskerBay admin to switch 2-step sign-in off for your account.</p></div></div>`;
  $("#mfa-out").onclick = () => api.signOut();
  $("#mfa-c").focus();
  $("#mfa-f").onsubmit = async e => {
    e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true;
    try { await api.mfaVerify(factor.id, $("#mfa-c").value); location.reload(); }
    catch (err) { b.disabled = false; $("#mfa-msg").textContent = err.message; $("#mfa-c").select(); }
  };
}
function mfaCard() {
  if (S.mode !== "cloud") return "";
  if (U.mfa === undefined) { U.mfa = null; api.mfaState().then(x => { U.mfa = x; render(); }, () => { U.mfa = { err: true }; render(); }); }
  const m = U.mfa, en = U.mfaEnroll;
  let body;
  if (!m) body = `<p class="muted" style="margin:0">Checking…</p>`;
  else if (m.err) body = `<p class="muted" style="margin:0">2-step sign-in isn't available right now.</p>`;
  else if (m.factor) body = `<p style="margin:0 0 10px;font-size:14px"><span class="chip ok">On</span> Signing in needs your password <b>and</b> a code from your authenticator app.</p><button class="btn ghost danger-t" data-action="mfa-off">Turn off 2-step sign-in</button>`;
  else if (en) body = `<ol class="muted" style="margin:0 0 10px;padding-left:18px;font-size:14px;display:grid;gap:4px"><li>Open an authenticator app (Microsoft Authenticator, Google Authenticator…).</li><li>Scan this code, or type the key below.</li><li>Enter the 6-digit code it shows.</li></ol>
    <div class="mfa-qr"><img alt="QR code for your authenticator app" src="${en.qr.startsWith("data:") ? en.qr : "data:image/svg+xml;utf8," + encodeURIComponent(en.qr)}"></div>
    <p style="font-size:12.5px;text-align:center;margin:6px 0 12px;word-break:break-all"><span class="muted">Key:</span> <code>${esc(en.secret)}</code></p>
    <form data-form="mfa-verify"><div class="field"><label for="mfa-new">6-digit code</label><input class="inp" id="mfa-new" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required style="letter-spacing:.3em;text-align:center"></div>
    <div class="sheet-actions" style="margin:0"><button type="button" class="btn ghost" data-action="mfa-cancel">Cancel</button><button class="btn" type="submit">Turn on</button></div></form>`;
  else body = `<p class="muted" style="margin:0 0 10px;font-size:14px">Add a second lock: after your password, TaskerBay asks for a 6-digit code from an app on your phone. Strongly recommended for the admin account.</p><button class="btn" data-action="mfa-on">Set up 2-step sign-in</button>`;
  return `<div class="card"><div class="card-h"><h2>🔐 2-step sign-in</h2></div>${body}</div>`;
}
async function mfaAction(act, a) {
  if (act === "mfa-on") { a.disabled = true; try { U.mfaEnroll = await api.mfaEnroll(); } catch (e) { toast(e.message); } render(); return; }
  if (act === "mfa-cancel") { U.mfaEnroll = null; U.mfa = undefined; render(); return; }
  if (act === "mfa-off") { if (!U.mfa?.factor) return; a.disabled = true; try { await api.mfaOff(U.mfa.factor.id); toast("2-step sign-in is off."); } catch (e) { toast(e.message); } U.mfa = undefined; render(); }
}

function packsCard() {
  const on = myPacks();
  return `<div class="card"><div class="card-h"><h2>📋 Template packs</h2></div><p class="muted" style="margin:0 0 10px;font-size:14px">Extra ready-made templates for specific kinds of work. Only you see the packs you switch on.</p>
    ${TP.PACKS.map(pk => `<label class="tog" style="margin:6px 0"><input type="checkbox" data-pack="${pk.key}" ${on.includes(pk.key) ? "checked" : ""}> <span><b>${esc(pk.name)}</b><br><span class="muted">${esc(pk.blurb)}</span></span></label>`).join("")}</div>`;
}
/* ================= Approvals ================= */
const KINDS = [["Sign-off", "✍️"], ["Leave", "🌴"], ["Expense", "💳"], ["Purchase", "🛒"], ["Document", "📄"], ["Other", "📌"]];
const kindIc = k => (KINDS.find(x => x[0] === k) || KINDS[5])[1];
const apprWaiting = () => (S.db.approvals || []).filter(a => a.approver_id === me() && a.status === "pending").length;
function apRow(a) {
  const mine = a.requested_by === me(), forMe = a.approver_id === me() && a.status === "pending";
  const st = { pending: ["Waiting", "warn"], approved: ["Approved", "ok"], rejected: ["Rejected", "bad"], cancelled: ["Cancelled", ""] }[a.status];
  const other = mine ? `to ${esc(nameOf(a.approver_id))}` : `from ${esc(nameOf(a.requested_by))}`;
  return `<div class="ap-card ${a.status}">
    <div class="ap-top"><span class="ap-ic">${kindIc(a.kind)}</span><div class="ap-main"><b>${esc(a.title)}</b><small>${esc(a.kind)} · ${other} · ${timeAgo(a.created_at)}${a.needed_by ? ` · needed by ${esc(dueLabel({ due_date: a.needed_by }))}` : ""}${a.amount != null ? ` · ${esc(String(a.amount))}` : ""}</small></div><span class="chip ${st[1]}">${st[0]}</span></div>
    ${a.details ? `<p class="ap-det">${esc(a.details)}</p>` : ""}
    ${a.task_id && task(a.task_id) ? `<button class="link" data-action="open-task" data-id="${a.task_id}">↳ ${esc(task(a.task_id).title)}</button>` : ""}
    ${a.decided_at ? `<p class="ap-dec">${a.status === "approved" ? "✅" : "❌"} ${esc(nameOf(a.approver_id))}, ${esc(fmtWhen(a.decided_at))}${a.decision_note ? `: “${esc(a.decision_note)}”` : ""}</p>` : ""}
    ${forMe ? `<div class="ap-btns"><button class="btn ghost danger-t" data-action="ap-reject" data-id="${a.id}">Reject</button><button class="btn" data-action="ap-approve" data-id="${a.id}">Approve</button></div>` : ""}
    ${mine && a.status === "pending" ? `<div class="ap-btns"><button class="btn ghost" data-action="ap-cancel" data-id="${a.id}">Cancel request</button></div>` : ""}
  </div>`;
}
function vApprovals() {
  const all = S.db.approvals || [], tab = U.apTab || (apprWaiting() ? "me" : "mine");
  const lists = { me: all.filter(a => a.approver_id === me() && a.status === "pending"), mine: all.filter(a => a.requested_by === me() && a.status === "pending"), done: all.filter(a => a.status !== "pending") };
  const L = lists[tab] || [];
  return `<div class="view-h"><div><h1>Approvals</h1><p>Ask for a yes, give one, and keep a record of who decided what.</p></div><button class="btn" data-action="ap-new">＋ New request</button></div>
  <div class="seg" style="margin-bottom:14px">${[["me", `Waiting for me${lists.me.length ? ` (${lists.me.length})` : ""}`], ["mine", `My requests${lists.mine.length ? ` (${lists.mine.length})` : ""}`], ["done", "History"]].map(([k, l]) => `<button class="${tab === k ? "on" : ""}" data-action="ap-tab" data-v="${k}">${l}</button>`).join("")}</div>
  ${L.length ? `<div class="ap-list">${L.map(apRow).join("")}</div>` : emptyBox(tab === "me" ? "Nothing to approve" : tab === "mine" ? "No open requests" : "No history yet", tab === "done" ? "Decided requests are kept here." : isTeam() ? "Tap ＋ New request to ask someone in this workspace." : "Approvals work in a shared workspace. Invite someone from Team & updates first.")}${apSchedules()}`;
}
function apSchedules() {
  const sc = (S.db.approval_schedules || []).filter(x => x.workspace_id === S.wsId); if (!sc.length) return "";
  return `<div class="card mt"><div class="card-h"><h2>🔁 Repeating requests</h2></div><div class="esc-list">${sc.map(x => `<div class="esc ${x.active ? "" : "off"}"><span>${kindIc(x.kind)} <b>${esc(x.title)}</b><br><small class="muted">${esc(E.repeatLabel(x.rule))} · ${x.requested_by === me() ? `to ${esc(nameOf(x.approver_id))}` : `from ${esc(nameOf(x.requested_by))}`} · next ${esc(dueLabel({ due_date: x.next_on }))}</small></span>${x.requested_by === me() ? `<span class="esc-b"><button class="link" data-action="ap-sc-toggle" data-id="${x.id}">${x.active ? "Pause" : "Resume"}</button><button class="link danger-t" data-action="ap-sc-del" data-id="${x.id}">Stop</button></span>` : ""}</div>`).join("")}</div></div>`;
}
function apSheet(taskId) {
  const t = taskId ? task(taskId) : null;
  const people = S.db.workspace_members.map(m => m.user_id).filter(u => u !== me());
  if (!people.length) { toast("Invite someone to this workspace first. Approvals go to another person."); return; }
  openSheet(`<h2 id="sheet-title">Ask for approval</h2>
  <form data-form="ap-new" autocomplete="off" data-task="${t ? t.id : ""}">
    <div class="field"><span class="lab">Type</span><div class="seg wrap" id="ap-kind">${KINDS.map(([k, i], n) => `<button type="button" class="${n === 0 ? "on" : ""}" data-action="ap-kind" data-v="${k}">${i} ${k}</button>`).join("")}</div></div>
    <div class="field"><label for="ap-title">What needs approval</label><input class="inp" id="ap-title" required maxlength="300" value="${t ? esc(t.title) : ""}" placeholder="e.g. Annual leave 3–5 Dec"></div>
    <div class="field"><label for="ap-det">Details <span class="muted">(optional)</span></label><textarea class="inp" id="ap-det" rows="3" maxlength="4000"></textarea></div>
    <div class="grid g-2" style="gap:10px"><div class="field"><label for="ap-who">Approver</label><select class="inp" id="ap-who">${people.map(u => `<option value="${u}">${esc(nameOf(u))}</option>`).join("")}</select></div>
    <div class="field"><label for="ap-by">Needed by <span class="muted">(optional)</span></label><input class="inp" type="date" id="ap-by" value="${t?.due_date || ""}"></div></div>
    <div class="grid g-2" style="gap:10px"><div class="field"><label for="ap-amt">Amount <span class="muted">(optional)</span></label><input class="inp" id="ap-amt" inputmode="decimal" placeholder="e.g. 1250"></div>
    <div class="field"><label for="ap-rep">Repeat</label><select class="inp" id="ap-rep"><option value="">Just once</option><option value="weekly:${new Date().getDay()}">Every ${new Date().toLocaleDateString("en-GB", { weekday: "long" })}</option><option value="every:2w">Every 2 weeks</option><option value="monthly:${new Date().getDate()}">Monthly on the ${new Date().getDate()}${["th", "st", "nd", "rd"][(new Date().getDate() % 10 > 3 || [11, 12, 13].includes(new Date().getDate())) ? 0 : new Date().getDate() % 10]}</option><option value="monthly:firstwd">First working day of each month</option><option value="monthly:lastwd">Last working day of each month</option></select></div></div>
    <p class="muted" style="font-size:12.5px;margin:-4px 0 10px">Repeating requests are sent automatically on each date, so the approver gets them without you asking again.</p>
    <div class="sheet-actions"><button type="button" class="btn ghost" data-action="close-sheet">Cancel</button><button class="btn" type="submit">Send request</button></div>
  </form>`);
}
async function apSubmit(f) {
  const title = $("#ap-title").value.trim(); if (!title) return;
  const amt = $("#ap-amt").value.replace(/[^\d.]/g, "");
  const row = { id: uuid(), workspace_id: S.wsId, task_id: f.dataset.task || null, kind: $("#ap-kind .on")?.dataset.v || "Sign-off", title, details: $("#ap-det").value.trim(), amount: amt ? +amt : null, needed_by: $("#ap-by").value || null, requested_by: me(), approver_id: $("#ap-who").value, status: "pending", decision_note: "", created_at: new Date().toISOString() };
  const b = f.querySelector("[type=submit]"); b.disabled = true;
  const rule = $("#ap-rep")?.value;
  if (rule) { const after = row.needed_by ? parseKey(row.needed_by) : new Date(); row.schedule_id = uuid();
    await insert("approval_schedules", { id: row.schedule_id, workspace_id: S.wsId, requested_by: me(), approver_id: row.approver_id, kind: row.kind, title: row.title, details: row.details, amount: row.amount, rule, lead_days: 0, next_on: dkey(E.nextRepeat(rule, after)), active: true, created_at: new Date().toISOString() }); }
  try { await insert("approvals", row); if (row.task_id && task(row.task_id)) await E.postUpdate?.(task(row.task_id), `Asked ${nameOf(row.approver_id)} for approval.`, "system"); closeSheet(); U.apTab = "mine"; toast(`Sent to ${nameOf(row.approver_id)}.`); if (U.view !== "approvals") go("approvals"); else render(); }
  catch (e) { b.disabled = false; toast(e.message); }
}
function apDecideSheet(id, ok) {
  const a = (S.db.approvals || []).find(x => x.id === id); if (!a) return;
  openSheet(`<h2 id="sheet-title">${ok ? "Approve" : "Reject"}: ${esc(a.title)}</h2>
  <form data-form="ap-decide" data-id="${id}" data-ok="${ok ? 1 : 0}"><div class="field"><label for="ap-note">${ok ? "Note (optional)" : "Reason"}</label><textarea class="inp" id="ap-note" rows="3" maxlength="1000" ${ok ? "" : "required"} placeholder="${ok ? "e.g. Approved, enjoy the break" : "e.g. Please add the quotation"}"></textarea></div>
  <div class="sheet-actions"><button type="button" class="btn ghost" data-action="close-sheet">Back</button><button class="btn ${ok ? "" : "danger"}" type="submit">${ok ? "Approve" : "Reject"}</button></div></form>`);
}
async function apAction(act, a) {
  const row = (S.db.approvals || []).find(x => x.id === a.dataset.id);
  switch (act) {
    case "ap-tab": U.apTab = a.dataset.v; render(); return;
    case "ap-new": closeSheet(); setTimeout(() => apSheet(a.dataset.task), 10); return;
    case "ap-kind": a.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === a)); return;
    case "ap-approve": apDecideSheet(a.dataset.id, true); return;
    case "ap-reject": apDecideSheet(a.dataset.id, false); return;
    case "ap-sc-toggle": case "ap-sc-del": { const x = (S.db.approval_schedules || []).find(y => y.id === a.dataset.id); if (!x) return; if (act === "ap-sc-del" && !confirmTap(a, "Tap again to stop")) return; try { act === "ap-sc-del" ? await remove("approval_schedules", x) : await update("approval_schedules", x, { active: !x.active }); } catch (e) { toast(e.message); } render(); return; }
    case "ap-cancel": if (row) { try { await update("approvals", row, { status: "cancelled" }); toast("Request cancelled."); } catch (e) { toast(e.message); } } return;
  }
}

/* ================= Weekly report ================= */
function weekData(offset = 0) {
  const end = addDays(new Date(), -7 * offset), start = addDays(end, -6), sk = dkey(start), ek = dkey(end), nk = dkey(addDays(end, 7));
  const inWs = S.db.tasks;
  const doneIn = inWs.filter(t => t.completed_at && dkey(new Date(t.completed_at)) >= sk && dkey(new Date(t.completed_at)) <= ek);
  const mineOnly = t => !isTeam() || t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  const overdue = inWs.filter(t => !E.isDone(t) && t.due_date && t.due_date < dkey());
  const late = doneIn.filter(t => t.due_date && dkey(new Date(t.completed_at)) > t.due_date);
  const next = inWs.filter(t => !E.isDone(t) && t.due_date && t.due_date > ek && t.due_date <= nk).sort((a, b) => (a.due_date + (a.due_time || "")).localeCompare(b.due_date + (b.due_time || "")));
  const focusMin = S.db.focus_sessions.filter(f => f.day >= sk && f.day <= ek).reduce((x, f) => x + (f.minutes || 0), 0);
  const byArea = {}; doneIn.forEach(t => { byArea[t.area || "Other"] = (byArea[t.area || "Other"] || 0) + 1; });
  const byPerson = {}; if (isTeam()) doneIn.forEach(t => { const u = t.assignee_id || t.created_by; byPerson[u] = (byPerson[u] || 0) + 1; });
  const onTime = doneIn.filter(t => t.due_date).length ? Math.round(100 * (1 - late.length / doneIn.filter(t => t.due_date).length)) : null;
  const tEnt = (S.db.time_entries || []).filter(e => e.ended_at && dkey(new Date(e.started_at)) >= sk && dkey(new Date(e.started_at)) <= ek);
  const tracked = tEnt.reduce((x, e) => x + (e.minutes || 0), 0), byTask = {};
  tEnt.forEach(e => { const k = e.task_id || "-"; byTask[k] = (byTask[k] || 0) + (e.minutes || 0); });
  return { start, end, sk, ek, doneIn, overdue, late, next, focusMin, byArea, byPerson, onTime, mineOnly, tracked, byTask };
}
function vReport() {
  const off = U.repOff || 0, d = weekData(off), f = x => x.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const list = (ts, empty, showDue) => ts.length ? `<div class="list">${ts.slice(0, 12).map(t => `<div class="rep-row" data-action="open-task" data-id="${t.id}"><span>${esc(t.title)}</span><small>${showDue ? esc(dueLabel(t)) : t.completed_at ? esc(new Date(t.completed_at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })) : ""}${isTeam() ? ` · ${esc(nameOf(t.assignee_id || t.created_by).split(" ")[0])}` : ""}</small></div>`).join("")}${ts.length > 12 ? `<p class="muted" style="font-size:13px;margin:6px 2px 0">…and ${ts.length - 12} more in the PDF</p>` : ""}</div>` : `<p class="muted" style="margin:0">${empty}</p>`;
  return `<div class="view-h"><div><h1>Weekly report</h1><p>${f(d.start)} – ${f(d.end)} · ${esc(ws()?.name || "")}</p></div><button class="btn" data-action="rep-pdf">⬇ PDF</button></div>
  <div class="seg" style="margin-bottom:14px">${[[0, "Last 7 days"], [1, "Week before"], [2, "2 weeks before"]].map(([k, l]) => `<button class="${off === k ? "on" : ""}" data-action="rep-off" data-v="${k}">${l}</button>`).join("")}</div>
  <div class="grid g-stats" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:14px">
    <div class="card stat" style="--c:var(--green)"><div class="k"><i></i>Done</div><div class="v num">${d.doneIn.length}</div><div class="s">${d.onTime == null ? "tasks finished" : `${d.onTime}% on time`}</div></div>
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>Overdue now</div><div class="v num">${d.overdue.length}</div><div class="s">still open</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>Finished late</div><div class="v num">${d.late.length}</div><div class="s">after the due date</div></div>
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>Time tracked</div><div class="v num">${Math.floor((d.tracked + d.focusMin) / 60)}h ${(d.tracked + d.focusMin) % 60}m</div><div class="s">timers ${durTxt(d.tracked) || "0m"} · focus ${durTxt(d.focusMin) || "0m"}</div></div>
  </div>
  <div class="grid g-2">
    <div class="card"><div class="card-h"><h2>✅ Done</h2></div>${list(d.doneIn.sort((a, b) => a.completed_at.localeCompare(b.completed_at)), "Nothing finished in this week.")}</div>
    <div class="grid" style="gap:14px;align-content:start">
      <div class="card"><div class="card-h"><h2>⚠️ Overdue</h2></div>${list(d.overdue.sort((a, b) => a.due_date.localeCompare(b.due_date)), "Nothing overdue. 👏", true)}</div>
      <div class="card"><div class="card-h"><h2>➡️ Coming up next week</h2></div>${list(d.next, "Nothing scheduled yet.", true)}</div>
      ${Object.keys(d.byTask).length ? `<div class="card"><div class="card-h"><h2>⏱ Time by task</h2></div>${Object.entries(d.byTask).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, m]) => `<div class="rep-row" ${task(id) ? `data-action="open-task" data-id="${id}"` : ""}><span>${esc(task(id)?.title || "Other")}</span><b>${durTxt(m)}</b></div>`).join("")}</div>` : ""}
      ${Object.keys(d.byPerson).length ? `<div class="card"><div class="card-h"><h2>👥 Done by person</h2></div>${Object.entries(d.byPerson).sort((a, b) => b[1] - a[1]).map(([u, n]) => `<div class="rep-row"><span>${esc(nameOf(u))}</span><b>${n}</b></div>`).join("")}</div>` : ""}
    </div>
  </div>`;
}
async function savePdf(r, name, title) {
  const blob = r.blob(), file = new File([blob], name, { type: "application/pdf" });
  if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast("PDF downloaded.");
}
async function reportPdf() {
  const { Report } = await import("./pdf.js");
  const d = weekData(U.repOff || 0), f = x => x.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }), who = t => nameOf(t.assignee_id || t.created_by);
  const r = new Report({ title: "Weekly report", subtitle: `${f(d.start)} – ${f(d.end)} · ${ws()?.name || ""} · ${nameOf(me())}`, footer: "TaskerBay · taskerbay.com" });
  r.heading("Summary");
  r.boxes([["Done", String(d.doneIn.length), [22, 140, 80]], ["On time", d.onTime == null ? "-" : d.onTime + "%"], ["Finished late", String(d.late.length), [170, 120, 0]], ["Overdue now", String(d.overdue.length), [200, 40, 40]], ["Due next week", String(d.next.length)], ["Time tracked", `${Math.floor((d.tracked + d.focusMin) / 60)}h ${(d.tracked + d.focusMin) % 60}m`]]);
  const dt = k => k ? parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "-";
  const cols = isTeam() ? [{ h: "Task", w: .5, bold: true }, { h: "Person", w: .2 }, { h: "Due", w: .15 }, { h: "Done", w: .15 }] : [{ h: "Task", w: .64, bold: true }, { h: "Due", w: .18 }, { h: "Done", w: .18 }];
  const rowOf = t => isTeam() ? [t.title, who(t), dt(t.due_date), t.completed_at ? dt(dkey(new Date(t.completed_at))) : ""] : [t.title, dt(t.due_date), t.completed_at ? dt(dkey(new Date(t.completed_at))) : ""];
  r.heading("Done this week");
  if (d.doneIn.length) r.table(cols, d.doneIn.map(rowOf), { rowColor: (row, i) => d.late.includes(d.doneIn[i]) ? [170, 120, 0] : null }); else r.note("Nothing finished in this week.");
  if (d.late.length) r.note("Rows in amber were finished after their due date.");
  r.heading("Overdue (still open)");
  if (d.overdue.length) r.table(cols, d.overdue.map(rowOf), { rowColor: () => [200, 40, 40] }); else r.note("Nothing overdue.");
  r.heading("Coming up next week");
  if (d.next.length) r.table(cols, d.next.map(rowOf)); else r.note("Nothing scheduled yet.");
  if (Object.keys(d.byArea).length) { r.heading("Done by area"); r.table([{ h: "Area", w: .7, bold: true }, { h: "Tasks", w: .3, align: "right" }], Object.entries(d.byArea).sort((a, b) => b[1] - a[1]).map(([a, n]) => [a, String(n)])); }
  if (Object.keys(d.byTask).length) { r.heading("Time by task"); r.table([{ h: "Task", w: .75, bold: true }, { h: "Time", w: .25, align: "right" }], Object.entries(d.byTask).sort((a, b) => b[1] - a[1]).map(([id, m]) => [task(id)?.title || "Other", durTxt(m)])); }
  if (Object.keys(d.byPerson).length) { r.heading("Done by person"); r.table([{ h: "Person", w: .7, bold: true }, { h: "Tasks", w: .3, align: "right" }], Object.entries(d.byPerson).sort((a, b) => b[1] - a[1]).map(([u, n]) => [nameOf(u), String(n)])); }
  await savePdf(r, `weekly-report-${d.ek}.pdf`, "Weekly report");
}

/* ================= Activity log ================= */
const ACT_KINDS = [["", "All"], ["task", "Tasks"], ["approval", "Approvals"], ["fund", "Money"], ["member", "Team"], ["account", "Accounts"]];
function vActivity() {
  if (S.mode !== "cloud") return `<div class="view-h"><div><h1>Activity log</h1><p>Who changed what, and when</p></div></div>${emptyBox("Recorded on the live site", "Every change to tasks, approvals, money and accounts is logged automatically once you use your own account.")}`;
  const k = U.actKind || "";
  if (!U.act || U.act.kind !== k) { U.act = { kind: k, rows: null, more: true }; api.auditLog({ kind: k || null }).then(rows => { if (U.act?.kind === k) { U.act.rows = rows; U.act.more = rows.length === 100; render(); } }, e => { U.act.rows = []; U.act.err = e.message; render(); }); }
  const rows = U.act.rows, ic = { task: "✅", approval: "📝", fund: "💰", member: "👥", account: "🔑" };
  let last = "";
  return `<div class="view-h"><div><h1>Activity log</h1><p>Who changed what, and when. Kept for a year.</p></div></div>
  <div class="seg wrap" style="margin-bottom:14px">${ACT_KINDS.map(([v, l]) => `<button class="${k === v ? "on" : ""}" data-action="act-kind" data-v="${v}">${l}</button>`).join("")}</div>
  <div class="card">${!rows ? `<p class="muted" style="margin:0">Loading…</p>` : U.act.err ? `<p class="muted" style="margin:0">${esc(U.act.err)}</p>` : !rows.length ? `<p class="muted" style="margin:0">Nothing recorded yet.</p>` :
    rows.map(r => { const day = new Date(r.at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); const h = day !== last ? `<div class="act-day">${day}</div>` : ""; last = day;
      return `${h}<div class="act-row"><span class="act-ic">${ic[r.kind] || "•"}</span><div><p>${esc(r.summary)}</p><small>${esc(r.actor_id ? nameOf(r.actor_id) : "TaskerBay")} · ${new Date(r.at).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit" })}</small></div></div>`; }).join("")}
  ${rows && U.act.more ? `<button class="btn ghost" data-action="act-more" style="margin-top:10px;width:100%">Show older</button>` : ""}</div>`;
}
async function actMore() {
  const rows = U.act?.rows; if (!rows?.length) return;
  const more = await api.auditLog({ kind: U.act.kind || null, before: rows[rows.length - 1].at }); U.act.rows = rows.concat(more); U.act.more = more.length === 100; render();
}

/* ================= Admin dashboard ================= */
const usageOf = u => { if (!u || u.period_days == null) return null; const pct = Math.min(100, Math.round(Math.min(u.active_days, u.period_days) / Math.max(1, u.period_days) * 100)); return { pct, cls: pct >= 60 ? "hi" : pct >= 30 ? "mid" : "lo", label: pct >= 60 ? "Regular" : pct >= 30 ? "Some use" : u.active_days ? "Rarely" : "Not using" }; };
const usageBar = u => { const g = usageOf(u); if (!g) return ""; return `<div class="use ${g.cls}" title="Active on ${Math.min(u.active_days, u.period_days)} of the last ${u.period_days} days · ${u.actions_14d} actions"><i style="width:${Math.max(3, g.pct)}%"></i><span>${g.pct}% · ${g.label}</span></div>`; };
const loadAdm = () => { if (U.adm === undefined) { U.adm = null; api.rpc("admin_overview").then(r => { U.adm = r || []; render(); }, e => { U.adm = { err: e.message }; render(); }); } };
function vAdmin() {
  if (!U.isAdmin) return emptyBox("Admins only", "");
  loadAdm(); loadOnce("trend", () => api.rpc("admin_usage_trend"));
  const A = U.adm;
  if (!A) return `<div class="view-h"><div><h1>Admin</h1></div></div><p class="muted">Loading…</p>`;
  if (A.err) return `<div class="view-h"><div><h1>Admin</h1></div></div><p class="muted">${esc(A.err)}</p>`;
  const now = Date.now(), week = now - 7 * 864e5, soon = now + 3 * 864e5;
  const active = A.filter(u => u.last_active && new Date(u.last_active) > week).length;
  const trials = A.filter(u => u.access_until && new Date(u.access_until) > now);
  const ending = trials.filter(u => new Date(u.access_until) < soon);
  const waiting = A.filter(u => !u.approved);
  const ago = t => t ? timeAgo(t) : "never";
  return `<div class="view-h"><div><h1>Admin</h1><p>Everyone with a TaskerBay account</p></div><button class="btn ghost" data-action="adm-refresh">↻ Refresh</button></div>
  <div style="margin-bottom:16px">${accessCard()}</div>
  <div class="grid g-stats" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:14px">
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>People</div><div class="v num">${A.filter(u => u.approved).length}</div><div class="s">${waiting.length} waiting for approval</div></div>
    <div class="card stat" style="--c:var(--green)"><div class="k"><i></i>Active this week</div><div class="v num">${active}</div><div class="s">signed in or made changes</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>On trial</div><div class="v num">${trials.length}</div><div class="s">${ending.length} ending in 3 days</div></div>
    <div class="card stat" style="--c:var(--blue)"><div class="k"><i></i>Average usage</div><div class="v num">${(() => { const us = A.filter(u => u.approved && !u.is_admin).map(usageOf).filter(Boolean); return us.length ? Math.round(us.reduce((n, g) => n + g.pct, 0) / us.length) + "%" : "–"; })()}</div><div class="s">days active, last 14 days</div></div>
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>2-step sign-in</div><div class="v num">${A.filter(u => u.mfa).length}/${A.filter(u => u.approved).length}</div><div class="s">accounts protected</div></div>
  </div>
  <div class="card"><div class="card-h"><h2>People</h2><button class="link" data-go="settings">Manage access</button></div>
  <div class="adm-list">${A.map(u => `<div class="adm-row">
    <div class="adm-who"><b>${esc(u.full_name || u.email)}</b>${u.approved ? sparkOf(u.id) : ""}${u.is_admin ? ` <span class="chip">Admin</span>` : ""}<small>${esc(u.email || "")}</small></div>
    <div class="adm-tags">${!u.approved ? `<span class="chip warn">Waiting</span>` : !u.is_admin && !u.activated_at ? `<span class="chip warn">Not activated</span>` : u.access_until ? (new Date(u.access_until) > now ? `<span class="chip ${new Date(u.access_until) < soon ? "warn" : ""}">Trial to ${esc(fmtWhen(u.access_until))}</span>` : `<span class="chip bad">Trial ended</span>`) : `<span class="chip ok">Permanent</span>`}${u.mfa ? `<span class="chip ok">🔐 2-step</span>` : ""}${u.email_digest && u.email_digest !== "off" ? `<span class="chip">☀️ Email</span>` : ""}</div>
    ${u.approved ? usageBar(u) : ""}
    <div class="adm-nums"><span><b>${u.open_tasks}</b> open</span><span><b>${u.done_7d}</b> done 7d</span><span class="${u.overdue ? "red" : ""}"><b>${u.overdue}</b> overdue</span><span>Last seen ${esc(ago(u.last_active))}</span>${u.period_days ? `<span><b>${Math.min(u.active_days, u.period_days)}/${u.period_days}</b> days active · <b>${u.actions_14d}</b> actions</span>` : ""}</div>
  </div>`).join("")}</div></div>${adminExtras()}`;
}

/* ================= Region: working week + public holidays ================= */
const holPrefs = () => profile(me())?.holiday_prefs || (() => { try { return JSON.parse(localStorage.getItem("tb.holprefs") || "{}"); } catch (e) { return {}; } })();
function myRegion() {
  const p = profile(me()) || {}; let c = p.region; try { c = c || localStorage.getItem("tb.region"); } catch (e) {}
  c = c || CAL.guessCountry();
  const work = p.work_days?.length ? p.work_days : (() => { try { return JSON.parse(localStorage.getItem("tb.workdays") || "null"); } catch (e) { return null; } })() || CAL.defaultWorkDays(c);
  return { c, work };
}
const holBase = {}; // "AE:2026" -> [{date,name,expected}]
async function baseHolidays(c, y) {
  const k = `${c}:${y}`; if (holBase[k]) return holBase[k];
  const built = CAL.builtInHolidays(c, y); if (built) return (holBase[k] = built);
  try { const c0 = JSON.parse(localStorage.getItem("tb.hol." + k) || "null"); if (c0 && Date.now() - c0.t < 7 * 864e5) return (holBase[k] = c0.list); } catch (e) {}
  if (S.mode !== "cloud") return (holBase[k] = []);
  try { const r = await api.holidays(c, y); holBase[k] = r.holidays || []; holBase[k].available = r.available; try { localStorage.setItem("tb.hol." + k, JSON.stringify({ t: Date.now(), list: holBase[k] })); } catch (e) {} }
  catch (e) { holBase[k] = []; }
  return holBase[k];
}
async function loadCalendar() {
  const { c, work } = myRegion(), y = new Date().getFullYear();
  E.CAL.country = c; E.CAL.work = new Set(work);
  const base = [...await baseHolidays(c, y), ...await baseHolidays(c, y + 1)];
  E.CAL.off = CAL.mergeHolidays(base, holPrefs());
}
async function saveRegion(patch) {
  const pr = profile(me());
  if (patch.region) try { localStorage.setItem("tb.region", patch.region); } catch (e) {}
  if (patch.work_days) try { localStorage.setItem("tb.workdays", JSON.stringify(patch.work_days)); } catch (e) {}
  if (patch.holiday_prefs) try { localStorage.setItem("tb.holprefs", JSON.stringify(patch.holiday_prefs)); } catch (e) {}
  if (pr) localUpsert("profiles", { ...pr, ...patch });
  if (S.mode === "cloud") await api.updateProfile(patch);
  await loadCalendar(); render();
}
function regionCard() {
  const { c, work } = myRegion(), y = U.holYear || new Date().getFullYear(), prefs = holPrefs(), off = new Set(prefs.off || []);
  const base = holBase[`${c}:${y}`];
  if (!base) baseHolidays(c, y).then(() => render());
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], order = [1, 2, 3, 4, 5, 6, 0];
  const mine = (prefs.add || []).filter(h => h.date.startsWith(String(y)));
  const fd = k => parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return `<div class="card"><div class="card-h"><h2>🌍 Region &amp; working days</h2></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Your country's weekend and public holidays are skipped by working-day repeats, templates, “next working day” and Free time.</p>
    <div class="field"><label for="rg-c">Country</label><select class="inp" id="rg-c">${CAL.COUNTRIES.map(([k, n]) => `<option value="${k}" ${k === c ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
    <div class="field"><span class="lab">Working days</span><div class="seg wrap">${order.map(d => `<button class="${work.includes(d) ? "on" : ""}" data-action="rg-day" data-v="${d}">${days[d]}</button>`).join("")}</div></div>
    <div class="hol-h"><b>Public holidays ${y}</b><span><button class="link" data-action="rg-year" data-v="${y - 1}">‹ ${y - 1}</button> <button class="link" data-action="rg-year" data-v="${y + 1}">${y + 1} ›</button></span></div>
    ${!base ? `<p class="muted">Loading…</p>` : !base.length && !mine.length ? `<p class="muted" style="font-size:13.5px">${base.available === false ? `We don't have a public holiday list for ${esc(CAL.countryName(c))} yet. Add your days off below.` : "No public holidays found."}</p>` :
      `<div class="hol-list">${base.map(h => `<label class="hol ${off.has(h.date) ? "off" : ""}"><input type="checkbox" data-hol="${h.date}" ${off.has(h.date) ? "" : "checked"}><span class="d">${fd(h.date)}</span><span>${esc(h.name)}${h.expected ? ` <small class="muted">expected</small>` : ""}</span></label>`).join("")}
       ${mine.map(h => `<div class="hol mine"><span class="d">${fd(h.date)}</span><span>${esc(h.name)} <small class="muted">your day off</small></span><button class="link danger-t" data-action="rg-del" data-v="${h.date}">Remove</button></div>`).join("")}</div>`}
    ${base?.some(h => h.expected) ? `<p class="muted" style="font-size:12.5px;margin:8px 0 0">“Expected” dates follow the moon sighting and can move by a day. Untick a day that isn't off, or add the official one below.</p>` : ""}
    ${CAL.countryNote(c) ? `<p class="muted" style="font-size:12.5px;margin:8px 0 0">${esc(CAL.countryNote(c))}</p>` : ""}
    <form data-form="rg-add" class="hol-add"><input class="inp" type="date" id="rg-date" required aria-label="Date"><input class="inp" id="rg-name" placeholder="e.g. Company holiday" maxlength="60" aria-label="Name"><button class="btn ghost" type="submit">Add day off</button></form>
  </div>`;
}
async function regionAction(act, a) {
  const { work } = myRegion(), prefs = { off: [], add: [], ...holPrefs() };
  if (act === "rg-day") { const d = +a.dataset.v, set = new Set(work); set.has(d) ? set.delete(d) : set.add(d); if (!set.size) return toast("Keep at least one working day."); await saveRegion({ work_days: [...set].sort() }); return; }
  if (act === "rg-year") { U.holYear = +a.dataset.v; render(); return; }
  if (act === "rg-del") { prefs.add = prefs.add.filter(h => h.date !== a.dataset.v); await saveRegion({ holiday_prefs: prefs }); toast("Removed."); }
}

/* ================= Dependencies ================= */
const waitingOn = t => (t.blocked_by || []).map(id => task(id)).filter(x => x && !E.isDone(x));
const blocksOthers = t => S.db.tasks.filter(x => (x.blocked_by || []).includes(t.id) && !E.isDone(x));
function depsField(t) {
  const w = (t.blocked_by || []).map(id => task(id)).filter(Boolean), after = blocksOthers(t);
  const cand = S.db.tasks.filter(x => x.id !== t.id && !E.isDone(x) && !(t.blocked_by || []).includes(x.id) && !(x.blocked_by || []).includes(t.id) && x.parent_id !== t.id).sort((a, b) => (a.due_date || "9").localeCompare(b.due_date || "9")).slice(0, 200);
  return `<div class="field deps"><span class="lab">Waiting on</span>
    ${w.length ? `<div class="dep-list">${w.map(x => `<span class="dep ${E.isDone(x) ? "ok" : ""}"><button class="link" data-action="open-task" data-id="${x.id}">${E.isDone(x) ? "✅" : "🔒"} ${esc(x.title)}</button>${x.due_date && t.due_date && x.due_date > t.due_date && !E.isDone(x) ? ` <small class="red">due after this one</small>` : ""}<button class="x" data-action="dep-del" data-id="${t.id}" data-v="${x.id}" aria-label="Remove">×</button></span>`).join("")}</div>` : ""}
    ${cand.length ? `<select class="inp" id="dep-add" data-id="${t.id}"><option value="">${w.length ? "Add another task it waits on…" : "Can't start until another task is done? Pick it…"}</option>${cand.map(x => `<option value="${x.id}">${esc(x.title.slice(0, 70))}${x.due_date ? ` · ${esc(dueLabel(x))}` : ""}</option>`).join("")}</select>` : ""}
    ${after.length ? `<p class="muted" style="font-size:12.5px;margin:6px 0 0">Holding up: ${after.map(x => `<button class="link" data-action="open-task" data-id="${x.id}">${esc(x.title)}</button>`).join(", ")}</p>` : ""}</div>`;
}
async function depSet(t, list) { try { await E.changeTask(t, { blocked_by: list }); } catch (e) { toast(e.message); } }

/* ================= Time tracking ================= */
const runningEntry = () => (S.db.time_entries || []).find(e => e.user_id === me() && !e.ended_at) || null;
const trackedMin = id => (S.db.time_entries || []).filter(e => e.task_id === id).reduce((s, e) => s + (e.ended_at ? e.minutes || 0 : Math.round((Date.now() - new Date(e.started_at)) / 6e4)), 0);
function timeField(t) {
  const run = runningEntry(), mine = run?.task_id === t.id, tot = trackedMin(t.id);
  const ents = (S.db.time_entries || []).filter(e => e.task_id === t.id && e.ended_at).slice(0, 5);
  return `<div class="field time-f"><span class="lab">Time spent${tot ? ` · ${durTxt(tot)}` : ""}</span>
    <div class="time-btns">${mine ? `<button class="btn danger" data-action="tm-stop">⏹ Stop timer</button>` : `<button class="btn ghost" data-action="tm-start" data-id="${t.id}">▶ Start timer</button>`}
    <form data-form="tm-add" data-id="${t.id}" class="tm-add"><input class="inp" id="tm-min" inputmode="numeric" placeholder="min" aria-label="Minutes" maxlength="4"><button class="btn ghost" type="submit">Add time</button></form></div>
    ${ents.length ? `<div class="tm-list">${ents.map(e => `<span>${esc(new Date(e.started_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }))} · ${durTxt(e.minutes || 0)}${e.user_id !== me() ? ` · ${esc(nameOf(e.user_id).split(" ")[0])}` : ""}${e.user_id === me() ? `<button class="x" data-action="tm-del" data-v="${e.id}" aria-label="Delete">×</button>` : ""}</span>`).join("")}</div>` : ""}</div>`;
}
async function tmStart(taskId) {
  const run = runningEntry(); if (run) await tmStop(true);
  const t = task(taskId);
  await insert("time_entries", { id: uuid(), user_id: me(), workspace_id: t?.workspace_id || S.wsId, task_id: taskId, started_at: new Date().toISOString(), ended_at: null, minutes: null, note: "", created_at: new Date().toISOString() });
  toast("Timer started."); render();
}
async function tmStop(quiet) {
  const run = runningEntry(); if (!run) return;
  const min = Math.max(1, Math.min(1440, Math.round((Date.now() - new Date(run.started_at)) / 6e4)));
  await update("time_entries", run, { ended_at: new Date().toISOString(), minutes: min });
  if (!quiet) toast(`Logged ${durTxt(min)}${run.task_id && task(run.task_id) ? ` on “${task(run.task_id).title}”` : ""}.`); render();
}
function timerPill() {
  const r = runningEntry(); if (!r) return "";
  const t = r.task_id ? task(r.task_id) : null, sec = Math.max(0, Math.floor((Date.now() - new Date(r.started_at)) / 1000));
  const hh = String(Math.floor(sec / 3600)).padStart(2, "0"), mm = String(Math.floor(sec / 60) % 60).padStart(2, "0"), ss = String(sec % 60).padStart(2, "0");
  return `<div class="timer-pill"><button class="tp-main" ${t ? `data-action="open-task" data-id="${t.id}"` : ""}><span class="dot"></span><b class="num" id="tp-clock">${hh}:${mm}:${ss}</b><span class="tp-t">${esc(t?.title || "Timer")}</span></button><button class="tp-stop" data-action="tm-stop" aria-label="Stop timer">⏹</button></div>`;
}
setInterval(() => { const el = document.getElementById("tp-clock"), r = runningEntry(); if (!el || !r) return; const sec = Math.max(0, Math.floor((Date.now() - new Date(r.started_at)) / 1000)); el.textContent = `${String(Math.floor(sec / 3600)).padStart(2, "0")}:${String(Math.floor(sec / 60) % 60).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`; }, 1000);

/* ================= Timeline ================= */
function vTimeline() {
  const span = U.tlSpan || 28, start = addDays(parseKey(dkey()), -(U.tlBack ?? 3)), days = [...Array(span)].map((_, i) => addDays(start, i)), sk = dkey(days[0]), ek = dkey(days[span - 1]);
  const ts = S.db.tasks.filter(t => !E.isDone(t) && (t.due_date || t.start_date) && ((t.start_date || t.due_date) <= ek) && ((t.due_date || t.start_date) >= sk))
    .sort((a, b) => ((a.start_date || a.due_date) + (a.due_time || "")).localeCompare((b.start_date || b.due_date) + (b.due_time || "")));
  const W = 34, idx = k => Math.round((parseKey(k) - days[0]) / 864e5);
  const head = days.map(d => { const k = dkey(d), off = !E.isWorkday(d), hol = E.holidayOn(k); return `<div class="tl-d ${k === dkey() ? "today" : ""} ${off ? "off" : ""}" title="${hol ? esc(hol.name) : ""}"><small>${d.toLocaleDateString("en-GB", { weekday: "narrow" })}</small><b>${d.getDate()}</b>${hol ? "<i>🎉</i>" : ""}</div>`; }).join("");
  const rows = ts.map(t => {
    const a = Math.max(0, idx(t.start_date && t.start_date < (t.due_date || t.start_date) ? t.start_date : (t.due_date || t.start_date))), b = Math.min(span - 1, idx(t.due_date || t.start_date));
    const w = waitingOn(t), late = w.some(x => x.due_date && t.start_date ? x.due_date > t.start_date : x.due_date && t.due_date && x.due_date > t.due_date);
    return `<div class="tl-row"><button class="tl-name" data-action="open-task" data-id="${t.id}">${w.length ? "🔒 " : ""}${esc(t.title)}<small>${isTeam() ? esc(nameOf(t.assignee_id || t.created_by).split(" ")[0]) + " · " : ""}${esc(dueLabel(t))}</small></button>
      <div class="tl-track" style="width:${span * W}px">${days.map((d, i) => !E.isWorkday(d) ? `<i class="tl-off" style="left:${i * W}px;width:${W}px"></i>` : "").join("")}
      <span class="tl-bar ${E.dueStatus(t)} ${late ? "clash" : ""}" style="left:${a * W + 3}px;width:${Math.max(1, b - a + 1) * W - 6}px;--p:${PRI_C[t.priority]}" title="${esc(t.title)}${w.length ? ` · waiting on ${esc(w.map(x => x.title).join(", "))}` : ""}"></span></div></div>`;
  }).join("");
  return `<div class="view-h"><div><h1>Timeline</h1><p>Open tasks with dates, laid out by day. 🔒 = waiting on another task; red outline = it waits on something due later.</p></div></div>
  <div class="seg" style="margin-bottom:12px">${[[14, "2 weeks"], [28, "4 weeks"], [56, "8 weeks"]].map(([v, l]) => `<button class="${span === v ? "on" : ""}" data-action="tl-span" data-v="${v}">${l}</button>`).join("")}</div>
  ${ts.length ? `<div class="card tl-card"><div class="tl-scroll"><div class="tl-grid" style="--w:${W}px"><div class="tl-row tl-head"><div class="tl-name"></div><div class="tl-track" style="width:${span * W}px;display:flex">${head}</div></div>${rows}</div></div>
  <p class="muted" style="font-size:12.5px;margin:10px 0 0">Give a task a <b>start date</b> (in the task) to show it as a bar across several days.</p></div>` : emptyBox("Nothing to show", "Tasks with a due or start date in this period appear here.")}`;
}

/* ================= Auto-schedule ================= */
function planWeek() {
  const today = dkey(), cand = S.db.tasks.filter(t => !E.isDone(t) && (t.assignee_id === me() || (!t.assignee_id && t.created_by === me())) && !E.childrenOf(t.id).some(k => !E.isDone(k)) && !waitingOn(t).length && (!t.due_time) && (!t.due_date || t.due_date <= dkey(addDays(new Date(), 6))));
  const pr = { High: 0, Medium: 1, Low: 2 };
  cand.sort((a, b) => (a.due_date && a.due_date < today ? 0 : 1) - (b.due_date && b.due_date < today ? 0 : 1) || (b.starred ? 1 : 0) - (a.starred ? 1 : 0) || pr[a.priority] - pr[b.priority] || (a.due_date || "9").localeCompare(b.due_date || "9"));
  const days = []; for (let i = 0; days.length < 5 && i < 21; i++) { const d = addDays(new Date(), i); if (E.isWorkday(d)) days.push(dkey(d)); }
  const gaps = Object.fromEntries(days.map(k => [k, freeSlots(k).gaps.map(g => [...g]).filter(([a, b]) => b - a >= 15)]));
  const PEAK = peakWindow();
  const out = [];
  for (const t of cand) {
    const need = Math.max(10, t.estimate_min || 30), latest = t.due_date && t.due_date >= today ? t.due_date : null;
    let placed = null;
    for (const k of days) {
      const fits = gaps[k].filter(([a, b]) => b - a >= need);
      // deep work: a gap inside your sharpest hours first; quick tasks: the smallest gap that fits; others: the earliest
      let g = t.energy === "deep" ? fits.find(([a, b]) => Math.min(b, PEAK[1]) - Math.max(a, PEAK[0]) >= need) : t.energy === "quick" ? fits.slice().sort((x, y) => (x[1] - x[0]) - (y[1] - y[0]))[0] : fits[0];
      if (g && t.energy === "deep" && g[0] < PEAK[0] && g[1] - PEAK[0] >= need) { placed = { k, s: PEAK[0] }; const [a, b] = g; gaps[k].splice(gaps[k].indexOf(g), 1, [a, PEAK[0]], [PEAK[0] + need + 5, b]); break; }
      if (!g && t.energy === "deep" && k === days[days.length - 1]) g = fits[0];
      if (g) { placed = { k, s: g[0] }; g[0] += need + 5; break; }
    }
    if (placed) out.push({ t, k: placed.k, s: placed.s, need, late: latest && placed.k > latest });
  }
  return { out, skipped: cand.length - out.length, days };
}
function planSheet() {
  const { out, skipped, days } = planWeek();
  if (!out.length) { toast(skipped ? "No free slots left in your next working days." : "Nothing to schedule: tasks already have times, or none are due soon."); return; }
  U.plan2 = out;
  openSheet(`<h2 id="sheet-title">✨ Plan my week</h2><p class="muted" style="margin:-4px 0 10px;font-size:14px">${out.length} task${out.length > 1 ? "s" : ""} fitted into your free time over the next ${days.length} working days, most urgent first. Untick any you don't want.</p>
  <form data-form="plan2"><div class="plan2">${out.map((p, i) => `<label class="p2 ${p.late ? "late" : ""}"><input type="checkbox" checked data-i="${i}"><span class="d">${esc(parseKey(p.k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }))}<br><b>${fmt12(p.s)}</b></span><span>${esc(p.t.title)}<small>${durTxt(p.need)}${p.t.due_date ? ` · was due ${esc(dueLabel(p.t))}` : ""}${p.late ? " · after its due date" : ""}</small></span></label>`).join("")}</div>
  ${skipped ? `<p class="muted" style="font-size:12.5px">${skipped} more didn't fit. Free up time or plan again tomorrow.</p>` : ""}
  <p class="muted" style="font-size:12.5px">🧠 Deep tasks go into your sharpest hours (${fmt12(peakWindow()[0])}–${fmt12(peakWindow()[1])}), ⚡ quick ones into short gaps. Tasks without a “Takes” time count as 30 minutes. Tasks waiting on others are skipped.</p>
  <div class="sheet-actions"><button type="button" class="btn ghost" data-action="close-sheet">Cancel</button><button class="btn" type="submit">Schedule them</button></div></form>`, "wide");
}

/* ================= Escalation rules ================= */
const ESC_KIND = { task_overdue: "a task is overdue", task_no_update: "a task has no update", approval_waiting: "an approval is still waiting" };
function escCard() {
  if (!isTeam()) return "";
  const admin = E.canAdmin?.() ?? (ws()?.owner_id === me() || S.db.workspace_members.some(m => m.user_id === me() && /owner|admin/.test(m.role)));
  const rules = S.db.escalation_rules || [], people = S.db.workspace_members.map(m => m.user_id);
  const who = r => r.notify === "owner" ? (r.kind === "approval_waiting" ? "the approver" : "the owner") : r.notify === "creator" ? (r.kind === "approval_waiting" ? "the person who asked" : "whoever created it") : nameOf(r.person_id);
  const hrs = h => h % 24 === 0 ? `${h / 24} day${h / 24 > 1 ? "s" : ""}` : `${h} hour${h > 1 ? "s" : ""}`;
  return `<div class="card"><div class="card-h"><h2>🚨 Escalation rules</h2><span class="sub">${esc(ws()?.name || "")}</span></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Alert someone when work stalls. Each item is escalated once per rule, with a popup and an inbox note.</p>
    ${rules.length ? `<div class="esc-list">${rules.map(r => `<div class="esc ${r.active ? "" : "off"}"><span>If ${ESC_KIND[r.kind]}${r.high_only ? " (high priority)" : ""} for more than <b>${hrs(r.hours)}</b> → alert <b>${esc(who(r))}</b></span>${admin ? `<span class="esc-b"><button class="link" data-action="esc-toggle" data-id="${r.id}">${r.active ? "Pause" : "Resume"}</button><button class="link danger-t" data-action="esc-del" data-id="${r.id}">Delete</button></span>` : ""}</div>`).join("")}</div>` : `<p class="muted" style="font-size:13.5px">No rules yet.</p>`}
    ${admin ? `<form data-form="esc-add" class="esc-form"><span>If</span><select class="inp" id="esc-kind">${Object.entries(ESC_KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select><span>for more than</span>
      <input class="inp" id="esc-n" inputmode="numeric" value="1" style="width:64px" aria-label="How long"><select class="inp" id="esc-u" style="width:auto"><option value="24">days</option><option value="1">hours</option></select>
      <span>alert</span><select class="inp" id="esc-who"><option value="owner">the owner / approver</option><option value="creator">the creator / requester</option>${people.map(u => `<option value="p:${u}">${esc(nameOf(u))}</option>`).join("")}</select>
      <label class="tog"><input type="checkbox" id="esc-high"> High priority only</label><button class="btn" type="submit">Add rule</button></form>` : `<p class="muted" style="font-size:12.5px">Only workspace admins can change rules.</p>`}
  </div>`;
}

/* ================= Smart search ================= */
// understands plain questions: "overdue tasks for Sara", "what did I finish last month", "high priority this week", "waiting tasks", "payroll in november"
function smartQuery(q0) {
  let q = " " + q0.toLowerCase().replace(/[?!.,]/g, " ").replace(/\s+/g, " ") + " ";
  const f = { tags: [] }, take = (re, fn) => { const m = q.match(re); if (m) { q = q.replace(m[0], " "); fn(m); return true; } return false; };
  const today = parseKey(dkey()), mon = d => addDays(d, -((d.getDay() + 6) % 7));
  const range = (a, b, l) => { f.from = dkey(a); f.to = dkey(b); f.tags.push(l); };
  take(/ (what did i |things i |tasks i )?(finish|finished|complete|completed|done|did) /, () => { f.done = true; f.tags.push("finished"); });
  take(/ (overdue|late|missed) /, () => { f.overdue = true; f.tags.push("overdue"); });
  take(/ (open|pending|not done|unfinished|to do|todo) /, () => { f.open = true; f.tags.push("open"); });
  take(/ (blocked|waiting|waiting on others|stuck) /, () => { f.blocked = true; f.tags.push("waiting on another task"); });
  take(/ (high priority|urgent|important|high) /, () => { f.pri = "High"; f.tags.push("high priority"); });
  take(/ (starred|favourite|favorite) /, () => { f.star = true; f.tags.push("starred"); });
  take(/ (today) /, () => range(today, today, "today")) || take(/ (tomorrow) /, () => range(addDays(today, 1), addDays(today, 1), "tomorrow")) || take(/ (yesterday) /, () => range(addDays(today, -1), addDays(today, -1), "yesterday"))
    || take(/ (this week) /, () => range(mon(today), addDays(mon(today), 6), "this week")) || take(/ (next week) /, () => range(addDays(mon(today), 7), addDays(mon(today), 13), "next week"))
    || take(/ (last week) /, () => range(addDays(mon(today), -7), addDays(mon(today), -1), "last week"))
    || take(/ (this month) /, () => range(new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 0), "this month"))
    || take(/ (last month) /, () => range(new Date(today.getFullYear(), today.getMonth() - 1, 1), new Date(today.getFullYear(), today.getMonth(), 0), "last month"))
    || take(/ (next month) /, () => range(new Date(today.getFullYear(), today.getMonth() + 1, 1), new Date(today.getFullYear(), today.getMonth() + 2, 0), "next month"))
    || take(/ (?:in )?(january|february|march|april|may|june|july|august|september|october|november|december) /, m => { const mi = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"].indexOf(m[1]); let y = today.getFullYear(); if (mi > today.getMonth() + 1) y--; range(new Date(y, mi, 1), new Date(y, mi + 1, 0), m[1][0].toUpperCase() + m[1].slice(1)); });
  take(/ (mine|my tasks|assigned to me|for me|by me|i ) /, () => { f.who = me(); f.tags.push("you"); });
  for (const m of S.db.workspace_members) { if (m.user_id === me()) continue; const first = nameOf(m.user_id).split(" ")[0].toLowerCase(); if (first.length < 2) continue;
    if (take(new RegExp(` (?:for |with |by |assigned to |waiting on |from )?${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:'s)? `), () => {})) { f.who = m.user_id; f.tags.push(nameOf(m.user_id)); break; } }
  for (const a of AREAS) take(new RegExp(` (?:in )?${a.toLowerCase()} `), () => { f.area = a; f.tags.push(a); });
  const words = q.replace(/ (show|me|find|all|the|tasks?|items?|things|what|which|are|is|was|were|did|do|i|my|for|in|on|of|with|to|a|an|and|any|from|that|have|has|by) /g, " ").replace(/ (show|me|find|all|the|tasks?|items?|things|what|which|are|is|was|were|did|do|i|my|for|in|on|of|with|to|a|an|and|any|from|that|have|has|by) /g, " ").trim().split(/\s+/).filter(w => w.length > 1);
  f.words = words; if (words.length) f.tags.push(`“${words.join(" ")}”`);
  return f;
}
function smartMatch(t, f) {
  const done = E.isDone(t);
  if (f.done && !done) return false; if ((f.open || f.overdue || f.blocked) && done) return false;
  if (f.overdue && E.dueStatus(t) !== "overdue") return false;
  if (f.blocked && !waitingOn(t).length) return false;
  if (f.pri && t.priority !== f.pri) return false; if (f.star && !t.starred) return false; if (f.area && t.area !== f.area) return false;
  if (f.who && !(t.assignee_id === f.who || (!t.assignee_id && t.created_by === f.who))) return false;
  if (f.from) { const k = f.done && t.completed_at ? dkey(new Date(t.completed_at)) : t.due_date; if (!k || k < f.from || k > f.to) return false; }
  if (f.words?.length) { const hay = (t.title + " " + (t.notes || "") + " " + (t.status_note || "") + " " + S.db.task_updates.filter(u => u.task_id === t.id).map(u => u.body || "").join(" ") + " " + Object.values(t.custom || {}).join(" ")).toLowerCase(); if (!f.words.every(w => hay.includes(w))) return false; }
  return true;
}

/* ================= Insights ================= */
function vInsights() {
  const weeks = 8, today = parseKey(dkey()), mon = addDays(today, -((today.getDay() + 6) % 7));
  const W = [...Array(weeks)].map((_, i) => { const a = addDays(mon, -7 * (weeks - 1 - i)), b = addDays(a, 6); return { a, b, ak: dkey(a), bk: dkey(b) }; });
  const mine = t => !isTeam() || U.insAll || t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  const ts = S.db.tasks.filter(mine);
  const per = W.map(w => { const d = ts.filter(t => t.completed_at && dkey(new Date(t.completed_at)) >= w.ak && dkey(new Date(t.completed_at)) <= w.bk); const dated = d.filter(t => t.due_date); const ontime = dated.filter(t => dkey(new Date(t.completed_at)) <= t.due_date).length;
    const created = ts.filter(t => t.created_at && dkey(new Date(t.created_at)) >= w.ak && dkey(new Date(t.created_at)) <= w.bk).length; return { ...w, done: d.length, created, rate: dated.length ? Math.round(ontime / dated.length * 100) : null }; });
  const dowN = [0, 0, 0, 0, 0, 0, 0], hourN = Array(24).fill(0);
  ts.filter(t => t.completed_at && new Date(t.completed_at) > addDays(today, -56)).forEach(t => { const d = new Date(t.completed_at); dowN[d.getDay()]++; hourN[d.getHours()]++; });
  const areaMin = {}; (S.db.time_entries || []).filter(e => e.ended_at && new Date(e.started_at) > addDays(today, -28) && (U.insAll || e.user_id === me())).forEach(e => { const a = task(e.task_id)?.area || "Other"; areaMin[a] = (areaMin[a] || 0) + (e.minutes || 0); });
  const open = ts.filter(t => !E.isDone(t)), overdue = open.filter(t => E.dueStatus(t) === "overdue"), noDate = open.filter(t => !t.due_date && !t.parent_id);
  const age = open.length ? Math.round(open.reduce((s, t) => s + (Date.now() - new Date(t.created_at || Date.now())) / 864e5, 0) / open.length) : 0;
  const lastRate = per.filter(p => p.rate != null).slice(-4), avgRate = lastRate.length ? Math.round(lastRate.reduce((s, p) => s + p.rate, 0) / lastRate.length) : null;
  const maxDone = Math.max(1, ...per.map(p => Math.max(p.done, p.created)));
  const bars = per.map(p => `<div class="ib"><div class="ib-bars"><i class="c" style="height:${p.created / maxDone * 100}%" title="${p.created} added"></i><i class="d" style="height:${p.done / maxDone * 100}%" title="${p.done} done"></i></div><small>${p.a.getDate()}/${p.a.getMonth() + 1}</small></div>`).join("");
  const rateLine = (() => { const pts = per.map((p, i) => p.rate == null ? null : [i * (300 / (weeks - 1)), 100 - p.rate]).filter(Boolean); return pts.length > 1 ? `<svg viewBox="-6 -6 312 112" class="ins-line" preserveAspectRatio="none"><polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="var(--accent)" stroke-width="3" vector-effect="non-scaling-stroke"/>${pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--accent)"/>`).join("")}</svg>` : `<p class="muted" style="font-size:13px">Needs a few weeks of tasks with due dates.</p>`; })();
  const maxDow = Math.max(1, ...dowN), dn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const peakH = hourN.indexOf(Math.max(...hourN)), totalArea = Object.values(areaMin).reduce((a, b) => a + b, 0);
  const tips = [];
  if (overdue.length >= 3) tips.push(`${overdue.length} tasks are overdue. Try ✨ Plan my week in the Planner to give them slots.`);
  if (noDate.length >= 5) tips.push(`${noDate.length} open tasks have no date. Undated tasks are the ones that slip.`);
  if (avgRate != null && avgRate < 70) tips.push(`On-time rate is ${avgRate}% over the last 4 weeks. Smaller steps with their own dates usually help.`);
  if (per.slice(-4).reduce((s, p) => s + p.created - p.done, 0) > 6) tips.push("You're adding tasks faster than you finish them. Worth a weekly review.");
  if (Math.max(...hourN) > 2) tips.push(`You finish the most around ${fmt12(peakH * 60)}. Protect that time for important work.`);
  return `<div class="view-h"><div><h1>Insights</h1><p>The last 8 weeks${isTeam() ? (U.insAll ? " · whole workspace" : " · your tasks") : ""}</p></div>${isTeam() ? `<div class="seg"><button class="${U.insAll ? "" : "on"}" data-action="ins-all" data-v="0">Mine</button><button class="${U.insAll ? "on" : ""}" data-action="ins-all" data-v="1">Everyone</button></div>` : ""}</div>
  ${insightsExtra()}
  <div class="grid g-stats" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:14px">
    <div class="card stat" style="--c:var(--green)"><div class="k"><i></i>On time</div><div class="v num">${avgRate == null ? "–" : avgRate + "%"}</div><div class="s">last 4 weeks</div></div>
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>Overdue</div><div class="v num">${overdue.length}</div><div class="s">of ${open.length} open</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>No date</div><div class="v num">${noDate.length}</div><div class="s">open, undated</div></div>
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>Average age</div><div class="v num">${age}d</div><div class="s">of open tasks</div></div>
  </div>
  ${tips.length ? `<div class="card ins-tips"><div class="card-h"><h2>💡 Worth knowing</h2></div><ul>${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul></div>` : ""}
  <div class="grid g-2">
    <div class="card"><div class="card-h"><h2>Added vs done</h2><span class="sub"><i class="lg c"></i>added <i class="lg d"></i>done</span></div><div class="ins-bars">${bars}</div></div>
    <div class="card"><div class="card-h"><h2>On-time rate</h2><span class="sub">per week</span></div>${rateLine}</div>
    <div class="card"><div class="card-h"><h2>Busiest days</h2><span class="sub">tasks finished</span></div><div class="ins-dow">${[1, 2, 3, 4, 5, 6, 0].map(d => `<div><span>${dn[d]}</span><i style="width:${dowN[d] / maxDow * 100}%"></i><b>${dowN[d]}</b></div>`).join("")}</div></div>
    <div class="card"><div class="card-h"><h2>Where time went</h2><span class="sub">last 4 weeks</span></div>${totalArea ? `<div class="ins-dow">${Object.entries(areaMin).sort((a, b) => b[1] - a[1]).map(([a, m]) => `<div><span>${esc(a)}</span><i style="width:${m / totalArea * 100}%;background:${AREA_C[a] || "var(--accent)"}"></i><b>${durTxt(m)}</b></div>`).join("")}</div>` : `<p class="muted" style="font-size:13px">Start a timer on a task (▶ in the task) to see this.</p>`}</div>
  </div>`;
}

// two-tap confirm without browser dialogs
function confirmTap(btn, label) { if (btn.dataset.armed) return true; const old = btn.textContent; btn.dataset.armed = "1"; btn.textContent = label; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000); return false; }
/* ================= Private notes (encrypted on this device) ================= */
// AES-256-GCM with a key from the person's passphrase (PBKDF2-SHA256, 310k rounds). The key never leaves the device;
// TaskerBay's server and database only see scrambled text. A forgotten passphrase cannot be recovered.
const b64 = u8 => btoa(String.fromCharCode(...new Uint8Array(u8))), unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function vaultKey(pass, saltB64) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: unb64(saltB64), iterations: 310000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function vEnc(key, obj) { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj))); return { iv: b64(iv), cipher: b64(c) }; }
async function vDec(key, iv, cipher) { const p = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(cipher)); return JSON.parse(new TextDecoder().decode(p)); }
const vaultMeta = () => profile(me())?.vault || (() => { try { return JSON.parse(localStorage.getItem("tb.vault") || "null"); } catch (e) { return null; } })();
let VK = null, VLOCK = null; const vNotes = {};
function vTouch() { clearTimeout(VLOCK); VLOCK = setTimeout(() => { VK = null; for (const k in vNotes) delete vNotes[k]; if (U.view === "notes") render(); }, 10 * 60e3); }
async function vDecryptAll() { for (const n of S.db.private_notes || []) { if (vNotes[n.id]?.u === n.updated_at) continue; try { vNotes[n.id] = { ...(await vDec(VK, n.iv, n.cipher)), u: n.updated_at }; } catch (e) { vNotes[n.id] = { title: "⚠️ Can't open this note", body: "", u: n.updated_at, bad: true }; } } }
function vNotesView() {
  const meta = vaultMeta();
  if (!window.crypto?.subtle) return `<div class="view-h"><div><h1>Private notes</h1></div></div>${emptyBox("Not supported here", "This browser can't encrypt. Open TaskerBay in an up-to-date Safari or Chrome.")}`;
  if (!VK) return `<div class="view-h"><div><h1>🔐 Private notes</h1><p>Locked with your own passphrase. Not even TaskerBay can read them.</p></div></div>
    <div class="card vault-lock"><form data-form="${meta ? "v-open" : "v-new"}" autocomplete="off">
      ${meta ? `<div class="field"><label for="v-pass">Passphrase</label><input class="inp" type="password" id="v-pass" required autocomplete="current-password" autofocus></div><button class="btn" type="submit" style="width:100%">Unlock</button>`
        : `<p style="margin:0 0 10px;font-size:14px">Choose a passphrase for your private notes. It's separate from your sign-in password.</p>
        <div class="field"><label for="v-pass">New passphrase <span class="muted">(at least 10 characters)</span></label><input class="inp" type="password" id="v-pass" required minlength="10" autocomplete="new-password"></div>
        <div class="field"><label for="v-pass2">Type it again</label><input class="inp" type="password" id="v-pass2" required minlength="10" autocomplete="new-password"></div>
        <p class="warn-box">⚠️ If you forget it, these notes can't be opened by anyone, including the admin. Write it down somewhere safe.</p>
        <button class="btn" type="submit" style="width:100%">Create my private notes</button>`}
      <p class="muted" id="v-msg" style="font-size:13px;margin:8px 0 0"></p></form></div>`;
  vTouch();
  const list = (S.db.private_notes || []).map(n => ({ n, d: vNotes[n.id] })).filter(x => x.d).sort((a, b) => b.n.updated_at.localeCompare(a.n.updated_at));
  const open = U.vOpen && (S.db.private_notes || []).find(n => n.id === U.vOpen);
  return `<div class="view-h"><div><h1>🔐 Private notes</h1><p>${list.length} note${list.length === 1 ? "" : "s"} · locks itself after 10 minutes</p></div><div style="display:flex;gap:8px"><button class="btn ghost" data-action="v-lock">Lock</button><button class="btn" data-action="v-new">＋ Note</button></div></div>
  ${U.vOpen !== undefined && (open || U.vOpen === "new") ? `<div class="card"><form data-form="v-save" data-id="${open ? open.id : ""}"><input class="title-inp" id="v-title" placeholder="Title" maxlength="200" value="${esc(open ? vNotes[open.id]?.title || "" : "")}"><textarea class="inp" id="v-body" rows="12" placeholder="Write anything. It's encrypted before it leaves this device.">${esc(open ? vNotes[open.id]?.body || "" : "")}</textarea>
    <div class="sheet-actions">${open ? `<button type="button" class="btn ghost danger-t" data-action="v-del" data-id="${open.id}">Delete</button>` : ""}<button type="button" class="btn ghost" data-action="v-close">Close</button><button class="btn" type="submit">Save</button></div></form></div>` : ""}
  ${list.length ? `<div class="list">${list.map(({ n, d }) => `<button class="vnote" data-action="v-openn" data-id="${n.id}"><b>${esc(d.title || "Untitled")}</b><small>${esc((d.body || "").slice(0, 90))}</small><em>${timeAgo(n.updated_at)}</em></button>`).join("")}</div>` : U.vOpen === undefined ? emptyBox("No private notes yet", "Tap ＋ Note. Good for passwords hints, salary details, personal matters.") : ""}`;
}
async function vaultSubmit(kind, f) {
  const msg = $("#v-msg"), b = f.querySelector("[type=submit]");
  if (kind === "v-new") {
    const p1 = $("#v-pass").value, p2 = $("#v-pass2").value;
    if (p1.length < 10) return (msg.textContent = "Use at least 10 characters."); if (p1 !== p2) return (msg.textContent = "The two passphrases don't match.");
    b.disabled = true; b.textContent = "Setting up…";
    const salt = b64(crypto.getRandomValues(new Uint8Array(16))), key = await vaultKey(p1, salt), check = await vEnc(key, { ok: "taskerbay" });
    const meta = { v: 1, salt, check }; try { localStorage.setItem("tb.vault", JSON.stringify(meta)); } catch (e) {}
    const pr = profile(me()); if (pr) localUpsert("profiles", { ...pr, vault: meta });
    if (S.mode === "cloud") await api.updateProfile({ vault: meta });
    VK = key; render(); return;
  }
  if (kind === "v-open") {
    b.disabled = true; b.textContent = "Unlocking…"; const meta = vaultMeta();
    try { const key = await vaultKey($("#v-pass").value, meta.salt); const c = await vDec(key, meta.check.iv, meta.check.cipher); if (c.ok !== "taskerbay") throw 0; VK = key; await vDecryptAll(); render(); }
    catch (e) { b.disabled = false; b.textContent = "Unlock"; msg.textContent = "That passphrase isn't right."; $("#v-pass").select(); }
    return;
  }
  if (kind === "v-save") {
    if (!VK) return render(); const id = f.dataset.id, now = new Date().toISOString();
    const enc = await vEnc(VK, { title: $("#v-title").value.trim(), body: $("#v-body").value });
    if (id) { const n = S.db.private_notes.find(x => x.id === id); await update("private_notes", n, { ...enc, updated_at: now }); }
    else { const row = { id: uuid(), user_id: me(), ...enc, created_at: now, updated_at: now }; await insert("private_notes", row); U.vOpen = row.id; }
    await vDecryptAll(); toast("Saved, encrypted."); render();
  }
}

/* ================= Custom fields ================= */
const cFields = () => (S.db.custom_fields || []).slice().sort((a, b) => a.position - b.position);
function customInputs(t) {
  const fs = cFields(); if (!fs.length) return "";
  const v = t.custom || {};
  return `<div class="cf-grid">${fs.map(f => { const val = v[f.id] ?? "", id = `cf-${f.id}`;
    const inp = f.type === "select" ? `<select class="inp" id="${id}" data-cf="${f.id}" data-task="${t.id}"><option value="">-</option>${f.options.map(o => `<option ${o === val ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
      : `<input class="inp" id="${id}" data-cf="${f.id}" data-task="${t.id}" type="${f.type === "number" ? "text" : f.type === "date" ? "date" : "text"}" ${f.type === "number" ? 'inputmode="decimal"' : ""} value="${esc(String(val))}" maxlength="200">`;
    return `<div class="field"><label for="${id}">${esc(f.name)}</label>${inp}</div>`; }).join("")}</div>`;
}
const cfChips = t => cFields().filter(f => f.show_chip && t.custom?.[f.id] !== undefined && t.custom[f.id] !== "").slice(0, 3).map(f => `<span class="chip">${esc(f.name)}: ${esc(f.type === "date" ? dueLabel({ due_date: t.custom[f.id] }) : String(t.custom[f.id]))}</span>`);
function fieldsCard() {
  const admin = ws()?.owner_id === me() || S.db.workspace_members.some(m => m.user_id === me() && /owner|admin/.test(m.role));
  const fs = cFields();
  return `<div class="card"><div class="card-h"><h2>🧩 Custom fields</h2><span class="sub">${esc(ws()?.name || "")}</span></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Extra details on every task in this workspace, e.g. Client, Cost centre, Invoice no., Budget. They show on tasks and work in search.</p>
    ${fs.length ? `<div class="esc-list">${fs.map(f => `<div class="esc"><span><b>${esc(f.name)}</b> <small class="muted">${{ text: "text", number: "number", date: "date", select: "choice: " + f.options.join(", ") }[f.type]}</small></span>${admin ? `<span class="esc-b"><button class="link" data-action="cf-chip" data-id="${f.id}">${f.show_chip ? "Hide on cards" : "Show on cards"}</button><button class="link danger-t" data-action="cf-del" data-id="${f.id}">Delete</button></span>` : ""}</div>`).join("")}</div>` : ""}
    ${admin ? `<form data-form="cf-add" class="esc-form"><input class="inp" id="cf-name" placeholder="Field name, e.g. Client" maxlength="40" required style="flex:1 1 160px"><select class="inp" id="cf-type"><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="select">Choice list</option></select>
      <input class="inp" id="cf-opts" placeholder="Choices, comma separated" style="flex:1 1 200px;display:none"><button class="btn" type="submit">Add field</button></form>` : `<p class="muted" style="font-size:12.5px">Only workspace admins can add fields.</p>`}</div>`;
}

/* ================= Email to TaskerBay ================= */
function inboxCard() {
  if (S.mode !== "cloud") return "";
  if (U.inbox === undefined) { U.inbox = null; api.rpc("my_inbox").then(r => { U.inbox = (Array.isArray(r) ? r[0] : r) || { enabled: false }; render(); }, () => { U.inbox = { enabled: false }; render(); }); }
  const x = U.inbox; if (!x?.enabled) return "";
  return `<div class="card"><div class="card-h"><h2>📧 Email to TaskerBay</h2></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Forward or send an email to your TaskerBay address and it becomes a task. The subject is the title, and a date, time or priority in it is picked up: <i>“Budget review Thursday 3pm”</i>, <i>“Contract by 12/12 urgent”</i>. Attachments and the email text aren't copied.</p>
    <div class="inbox-addr"><code>${esc(x.address)}</code><button class="btn ghost" data-action="ib-copy">Copy</button></div>
    <p class="muted" style="font-size:12.5px;margin:8px 0 10px">Only mail sent from <b>${esc(S.user?.email || "your account email")}</b> becomes a task; anything else sent to this address is ignored. Tip: when forwarding, add the day to the subject, e.g. “Fwd: Supplier quote — fri !high”.</p>
    <form data-form="ib-name" class="hol-add"><input class="inp" id="ib-name" value="${esc(x.username || "")}" maxlength="30" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="Your TaskerBay name"><span class="muted" style="align-self:center">@taskerbay.com</span><button class="btn ghost" type="submit">Change</button></form></div>`;
}

/* ================= Shared lists ================= */
const LIST_ICONS = ["🛒", "🏠", "🧳", "🎁", "💊", "🧹", "📚", "🍽️", "🛠️", "📝"];
function vLists() {
  const lists = (S.db.shared_lists || []).slice().sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
  const cur = lists.find(l => l.id === U.listId) || lists[0];
  if (!cur) return `<div class="view-h"><div><h1>Lists</h1><p>Shopping, household, packing… shared live with everyone in ${esc(ws()?.name || "this workspace")}</p></div><button class="btn" data-action="ls-new">＋ New list</button></div>${emptyBox("No lists yet", "Start one like “Groceries”. Everyone in this workspace sees ticks as they happen.")}`;
  const items = (S.db.list_items || []).filter(i => i.list_id === cur.id), open = items.filter(i => !i.done).sort((a, b) => a.position - b.position), done = items.filter(i => i.done).sort((a, b) => (b.done_at || "").localeCompare(a.done_at || ""));
  return `<div class="view-h"><div><h1>Lists</h1><p>Shared live with everyone in ${esc(ws()?.name || "this workspace")}</p></div><button class="btn" data-action="ls-new">＋ New list</button></div>
  <div class="ls-tabs">${lists.map(l => { const n = (S.db.list_items || []).filter(i => i.list_id === l.id && !i.done).length; return `<button class="${l.id === cur.id ? "on" : ""}" data-action="ls-pick" data-id="${l.id}">${esc(l.icon)} ${esc(l.name)}${n ? ` <em>${n}</em>` : ""}</button>`; }).join("")}</div>
  <div class="card">
    <form data-form="ls-add" data-id="${cur.id}" class="ls-add" autocomplete="off"><input class="inp" id="ls-text" placeholder="Add item, e.g. Milk x2" maxlength="200" enterkeyhint="done">${CAN_SCAN ? `<button class="btn ghost" type="button" data-action="x-scan" data-id="${cur.id}" title="Scan a barcode" aria-label="Scan a barcode">📷</button>` : ""}<button class="btn" type="submit">Add</button></form>
    <div class="ls-items">${open.map(i => `<button class="ls-it" data-action="ls-tick" data-id="${i.id}"><span class="box"></span><span class="tx">${esc(i.text)}${i.qty ? ` <em>${esc(i.qty)}</em>` : ""}</span>${isTeam() && i.created_by && i.created_by !== me() ? `<small>${esc(nameOf(i.created_by).split(" ")[0])}</small>` : ""}</button>`).join("") || `<p class="muted" style="margin:10px 2px">All done ✨</p>`}</div>
    ${done.length ? `<details class="ls-done"><summary>${done.length} ticked</summary>${done.map(i => `<button class="ls-it on" data-action="ls-tick" data-id="${i.id}"><span class="box">✓</span><span class="tx">${esc(i.text)}${i.qty ? ` <em>${esc(i.qty)}</em>` : ""}</span>${i.done_by && isTeam() ? `<small>${esc(nameOf(i.done_by).split(" ")[0])}</small>` : ""}</button>`).join("")}<button class="btn ghost" data-action="ls-clear" data-id="${cur.id}" style="margin-top:8px">Clear ticked items</button></details>` : ""}
    <div class="ls-foot"><button class="link" data-action="ls-rename" data-id="${cur.id}">Rename</button><button class="link danger-t" data-action="ls-del" data-id="${cur.id}">Delete list</button></div>
  </div>`;
}
function listSheet(l) {
  openSheet(`<h2 id="sheet-title">${l ? "Rename list" : "New list"}</h2><form data-form="ls-save" data-id="${l ? l.id : ""}" autocomplete="off">
    <div class="field"><label for="ls-name">Name</label><input class="inp" id="ls-name" required maxlength="80" value="${esc(l?.name || "")}" placeholder="e.g. Groceries"></div>
    <div class="field"><span class="lab">Icon</span><div class="seg wrap" id="ls-icons">${LIST_ICONS.map(x => `<button type="button" class="${(l?.icon || "🛒") === x ? "on" : ""}" data-action="ls-icon" data-v="${x}">${x}</button>`).join("")}</div></div>
    <div class="sheet-actions"><button type="button" class="btn ghost" data-action="close-sheet">Cancel</button><button class="btn" type="submit">${l ? "Save" : "Create list"}</button></div></form>`);
  setTimeout(() => $("#ls-name")?.focus(), 50);
}
async function listAction(act, a) {
  const L = id => (S.db.shared_lists || []).find(x => x.id === id), It = id => (S.db.list_items || []).find(x => x.id === id);
  try {
    switch (act) {
      case "ls-new": listSheet(null); return;
      case "ls-pick": U.listId = a.dataset.id; render(); return;
      case "ls-icon": a.parentElement.querySelectorAll("button").forEach(b => b.classList.toggle("on", b === a)); return;
      case "ls-rename": listSheet(L(a.dataset.id)); return;
      case "ls-tick": { const i = It(a.dataset.id); if (i) { buzz(10); await update("list_items", i, i.done ? { done: false, done_by: null, done_at: null } : { done: true, done_by: me(), done_at: new Date().toISOString() }); } return; }
      case "ls-clear": { if (!confirmTap(a, "Tap again to clear")) return; for (const i of (S.db.list_items || []).filter(x => x.list_id === a.dataset.id && x.done)) await remove("list_items", i); return; }
      case "ls-del": { const l = L(a.dataset.id); if (!l || !confirmTap(a, "Tap again: delete the list and its items")) return; await remove("shared_lists", l); S.db.list_items = (S.db.list_items || []).filter(i => i.list_id !== l.id); U.listId = null; toast("List deleted."); render(); return; }
    }
  } catch (e) { toast(e.message); }
}
async function listSubmit(kind, f) {
  if (kind === "ls-add") {
    let v = $("#ls-text").value.trim(); if (!v) return; let qty = "";
    const mx = v.match(/^(.+?)\s*(?:x\s*(\d+)|(\d+)\s*x)$/i), mq = v.match(/^(\d+(?:\.\d+)?\s*(?:kg|g|l|ml|pcs|pack|packs|box|boxes|dozen)?)\s+(.+)$/i);
    if (mx) { v = mx[1].trim(); qty = "×" + (mx[2] || mx[3]); } else if (mq) { qty = mq[1].trim(); v = mq[2].trim(); }
    $("#ls-text").value = ""; $("#ls-text").focus();
    await insert("list_items", { id: uuid(), list_id: f.dataset.id, workspace_id: S.wsId, text: v.slice(0, 200), qty: qty.slice(0, 30), done: false, done_by: null, done_at: null, position: Date.now(), created_by: me(), created_at: new Date().toISOString() });
    return;
  }
  if (kind === "ls-save") {
    const name = $("#ls-name").value.trim(), icon = $("#ls-icons .on")?.dataset.v || "🛒"; if (!name) return;
    const l = (S.db.shared_lists || []).find(x => x.id === f.dataset.id);
    if (l) await update("shared_lists", l, { name, icon });
    else { const row = { id: uuid(), workspace_id: S.wsId, name, icon, position: (S.db.shared_lists || []).length, created_by: me(), created_at: new Date().toISOString() }; await insert("shared_lists", row); U.listId = row.id; }
    closeSheet(); if (U.view !== "lists") go("lists"); else render();
  }
}

/* ================= Energy-aware planning ================= */
const ENERGY = { deep: ["🧠", "Deep"], light: ["☕", "Light"], quick: ["⚡", "Quick"] };
function energyField(t) {
  return `<div class="field"><span class="lab">Energy</span><div class="seg wrap">${[["", "Any"], ...Object.entries(ENERGY).map(([k, v]) => [k, v[0] + " " + v[1]])].map(([k, l]) => `<button type="button" class="${(t.energy || "") === k ? "on" : ""}" data-action="tf-energy" data-id="${t.id}" data-v="${k}">${l}</button>`).join("")}</div>
    <small class="muted" style="display:block;margin-top:4px">Plan my week puts deep work in your sharpest hours and quick tasks in short gaps.</small></div>`;
}
// your sharpest 3 hours, from when you usually finish things (falls back to 9–12)
function peakWindow() {
  const h = Array(24).fill(0); S.db.tasks.filter(t => t.completed_at && (t.assignee_id === me() || t.created_by === me()) && new Date(t.completed_at) > addDays(new Date(), -60)).forEach(t => h[new Date(t.completed_at).getHours()]++);
  let best = 9, bs = -1; for (let i = 6; i <= 18; i++) { const v = h[i] + h[i + 1] + h[i + 2]; if (v > bs) { bs = v; best = i; } }
  return bs >= 5 ? [best * 60, (best + 3) * 60] : [9 * 60, 12 * 60];
}

/* ================= Smart nudges ================= */
let MOVES = null;
function loadMoves() {
  if (MOVES !== null || S.mode !== "cloud") return; MOVES = {};
  api.auditLog({ kind: "task" }).then(rows => { const m = {}; rows.filter(r => / due /.test(" " + r.summary) && new Date(r.at) > addDays(new Date(), -30)).forEach(r => { m[r.row_id] = (m[r.row_id] || 0) + 1; }); MOVES = m; render(); }).catch(() => {});
}
function nudges() {
  const out = [], today = dkey(), mine = t => t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  const open = S.db.tasks.filter(t => !E.isDone(t) && mine(t));
  loadMoves();
  for (const [id, n] of Object.entries(MOVES || {})) { const t = task(id); if (t && !E.isDone(t) && n >= 3) { out.push({ id: "mv-" + id, ic: "🔁", text: `You've moved “${t.title}” ${n} times this month. Break it into smaller steps, hand it over, or drop it?`, act: "open-task", arg: id }); break; } }
  const days = []; for (let i = 0; days.length < 5 && i < 14; i++) { const d = addDays(new Date(), i); if (E.isWorkday(d)) days.push(dkey(d)); }
  for (const k of days) { const load = open.filter(t => t.due_date === k).reduce((x, t) => x + (t.estimate_min || 30), 0), free = freeSlots(k).gaps.reduce((x, [a, b]) => x + (b - a), 0) + (k === today ? 0 : 0);
    if (load > 120 && load > free + 30) { out.push({ id: "ld-" + k, ic: "⚖️", text: `${dueLabel({ due_date: k })} has about ${durTxt(load)} of tasks but only ${durTxt(free) || "no"} free time. Spread them out?`, act: "plan-week" }); break; } }
  const done = S.db.tasks.filter(t => mine(t) && t.completed_at && t.due_date && new Date(t.completed_at) > addDays(new Date(), -60));
  if (done.length >= 12) { const by = {}; done.forEach(t => { const d = parseKey(t.due_date).getDay(); by[d] = by[d] || [0, 0]; by[d][0]++; if (dkey(new Date(t.completed_at)) > t.due_date) by[d][1]++; });
    const all = done.filter(t => dkey(new Date(t.completed_at)) > t.due_date).length / done.length;
    const worst = Object.entries(by).filter(([, v]) => v[0] >= 4).map(([d, v]) => [+d, v[1] / v[0]]).sort((a, b) => b[1] - a[1])[0];
    if (worst && worst[1] >= .5 && worst[1] > all + .15) out.push({ id: "wd-" + worst[0], ic: "📆", text: `Tasks due on ${["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"][worst[0]]} finish late ${Math.round(worst[1] * 100)}% of the time, more than other days. Plan fewer for that day.` }); }
  const stale = open.filter(t => !t.parent_id && new Date(t.updated_at || t.created_at) < addDays(new Date(), -14));
  if (stale.length >= 3) out.push({ id: "st-" + stale.length, ic: "🕸️", text: `${stale.length} tasks haven't moved in two weeks. A 5-minute review: do, date, delegate or delete.`, act: "go-tasks" });
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  for (const r of routineToday()) { const st = streak(r); if (st >= 3 && !logged(r) && (!r.time_of_day || toMin(r.time_of_day.slice(0, 5)) < nowM)) { out.push({ id: "rs-" + r.id + today, ic: "🔥", text: `Keep your ${st}-day ${r.name} streak alive today.`, act: "go-routine" }); break; } }
  const peak = peakWindow(); if (open.some(t => t.energy === "deep" && !t.due_time)) out.push({ id: "pk-" + today, ic: "🧠", text: `Your sharpest time looks like ${fmt12(peak[0])}–${fmt12(peak[1])}. Deep-work tasks go there when you tap Plan my week.`, act: "plan-week" });
  let hid = {}; try { hid = JSON.parse(localStorage.getItem("tb.nudges") || "{}"); } catch (e) {}
  return out.filter(n => !hid[n.id] || Date.now() - hid[n.id] > 7 * 864e5).slice(0, 3);
}
function replayCta() {
  const n = S.db.tasks.filter(t => t.completed_at && dkey(new Date(t.completed_at)) === dkey() && (!isTeam() || t.assignee_id === me() || t.created_by === me())).length;
  if (new Date().getHours() < 16 && n < 3) return "";
  return `<button class="card replay-cta" data-action="rp-open"><span>🎬</span><span><b>Replay my day</b><small>${n} done today · a 20-second recap you can share</small></span><em>▶</em></button>`;
}
function nudgeCard() {
  const ns = nudges(); if (!ns.length) return "";
  return `<div class="card nudges"><div class="card-h"><h2>💡 Smart nudges</h2><span class="sub">from your own patterns</span></div>${ns.map(n => `<div class="ndg"><span class="ic">${n.ic}</span><p>${esc(n.text)}</p><span class="ndg-b">${n.act ? `<button class="link" data-action="ndg-go" data-v="${n.act}" data-id="${n.arg || ""}">Do it</button>` : ""}<button class="link muted" data-action="ndg-hide" data-id="${n.id}">Hide</button></span></div>`).join("")}</div>`;
}

/* ================= Team pulse ================= */
function pulseCard() {
  if (!isTeam()) return "";
  const here = S.here || new Set(), week = dkey(addDays(new Date(), 6)), runs = (S.db.time_entries || []).filter(e => !e.ended_at);
  const rows = S.db.workspace_members.map(m => {
    const u = m.user_id, ts = S.db.tasks.filter(t => !E.isDone(t) && (t.assignee_id === u || (!t.assignee_id && t.created_by === u)));
    const load = ts.filter(t => t.due_date && t.due_date <= week).reduce((x, t) => x + (t.estimate_min || 30), 0), od = ts.filter(t => E.dueStatus(t) === "overdue").length;
    const run = runs.find(e => e.user_id === u), on = here.has(u) || u === me();
    const state = run ? ["focus", `⏱ Working on “${task(run.task_id)?.title || "a task"}” · ${durTxt(Math.round((Date.now() - new Date(run.started_at)) / 6e4)) || "just now"}`] : on ? ["on", "🟢 Online now"] : ["off", "⚪ Away"];
    const cap = 5 * 8 * 60, pct = Math.min(100, Math.round(load / cap * 100));
    return `<div class="pl-row"><div class="pl-who">${avatar(u, true)}<span class="pl-dot ${state[0]}"></span></div><div class="pl-main"><b>${esc(nameOf(u))}${u === me() ? " (you)" : ""}</b><small>${esc(state[1])}</small>
      <div class="pl-bar" title="${durTxt(load)} due in the next 7 days"><i style="width:${pct}%;background:${pct > 85 ? "var(--red)" : pct > 60 ? "var(--gold)" : "var(--green)"}"></i></div>
      <small>${load ? durTxt(load) : "Nothing"} due this week${od ? ` · <span class="red">${od} overdue</span>` : ""}${pct > 85 ? " · overloaded" : ""}</small></div></div>`;
  }).join("");
  return `<div class="card mt-0" style="margin-bottom:14px"><div class="card-h"><h2>📡 Team pulse</h2><span class="sub">live</span></div><div class="pulse">${rows}</div>
    <p class="muted" style="font-size:12px;margin:8px 0 0">Load counts each open task's “Takes” time (30 min if not set) against a 40-hour week.</p></div>`;
}

/* ================= Day replay ================= */
function replayData() {
  const tk = dkey(), mine = t => !isTeam() || t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  const done = S.db.tasks.filter(t => mine(t) && t.completed_at && dkey(new Date(t.completed_at)) === tk);
  const focus = S.db.focus_sessions.filter(f => f.day === tk).reduce((x, f) => x + (f.minutes || 0), 0) + (S.db.time_entries || []).filter(e => e.user_id === me() && e.ended_at && dkey(new Date(e.started_at)) === tk).reduce((x, e) => x + (e.minutes || 0), 0);
  const rt = routineToday(), rDone = rt.filter(r => logged(r)).length, best = rt.map(r => [r, streak(r)]).sort((a, b) => b[1] - a[1])[0];
  const left = S.db.tasks.filter(t => mine(t) && !E.isDone(t) && t.due_date === tk).length;
  return { done, focus, rt, rDone, best, left, date: new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) };
}
function replayOpen() {
  const d = replayData(), first = (profile(me())?.full_name || "").split(" ")[0];
  const slides = [
    `<div class="rp-big">🎬</div><h2>${esc(first && first.toLowerCase() !== "you" ? first + "'s" : "Your")} day</h2><p>${esc(d.date)}</p>`,
    `<div class="rp-big num">${d.done.length}</div><h2>task${d.done.length === 1 ? "" : "s"} done</h2><ul>${d.done.slice(0, 4).map(t => `<li>✓ ${esc(t.title)}</li>`).join("")}</ul>`,
    `<div class="rp-big num">${durTxt(d.focus) || "0m"}</div><h2>of focused work</h2><p>${d.focus >= 120 ? "Deep day. Well protected." : d.focus ? "Every focused minute counts." : "Try a timer tomorrow."}</p>`,
    `<div class="rp-big num">${d.rDone}/${d.rt.length}</div><h2>habits kept</h2><p>${d.best && d.best[1] ? `${esc(d.best[0].icon)} ${esc(d.best[0].name)}: ${d.best[1]}-day streak` : "Streaks start today."}</p>`,
    `<div class="rp-big">${d.done.length >= 5 ? "🏆" : d.done.length ? "🌙" : "🌱"}</div><h2>${d.left ? `${d.left} left for tomorrow` : "All clear for today"}</h2><button class="btn" data-action="rp-share">Share as image</button><button class="btn ghost" data-action="rp-close" style="margin-top:8px">Close</button>`
  ];
  let i = 0, el = document.getElementById("replay"); if (!el) { el = document.createElement("div"); el.id = "replay"; document.body.appendChild(el); }
  const show = () => { el.innerHTML = `<div class="rp-bars">${slides.map((_, j) => `<i class="${j < i ? "done" : j === i ? "now" : ""}"></i>`).join("")}</div><div class="rp-slide" data-action="${i < slides.length - 1 ? "rp-next" : ""}">${slides[i]}</div>`; };
  U.rp = { next: () => { if (i < slides.length - 1) { i++; show(); clearTimeout(U.rp.t); if (i < slides.length - 1) U.rp.t = setTimeout(U.rp.next, 3500); } }, data: d };
  el.className = "on"; show(); U.rp.t = setTimeout(U.rp.next, 3500);
}
async function replayShare() {
  const d = U.rp?.data || replayData(), c = document.createElement("canvas"); c.width = 1080; c.height = 1350; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 1080, 1350); g.addColorStop(0, "#0E7A74"); g.addColorStop(1, "#14324A"); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
  x.fillStyle = "#fff"; x.textBaseline = "top"; const F = (w, sz) => `${w} ${sz}px system-ui,-apple-system,Segoe UI,sans-serif`;
  x.font = F(600, 40); x.globalAlpha = .8; x.fillText(d.date, 90, 100); x.globalAlpha = 1; x.font = F(800, 76); x.fillText("My day on TaskerBay", 90, 160);
  const stat = (y, big, lab) => { x.font = F(800, 150); x.fillText(big, 90, y); x.font = F(600, 46); x.globalAlpha = .85; x.fillText(lab, 90, y + 160); x.globalAlpha = 1; };
  stat(330, String(d.done.length), `task${d.done.length === 1 ? "" : "s"} done`); stat(600, durTxt(d.focus) || "0m", "focused work"); stat(870, `${d.rDone}/${d.rt.length}`, "habits kept");
  x.font = F(500, 34); x.globalAlpha = .7; x.fillText("taskerbay.com", 90, 1240);
  const blob = await new Promise(r => c.toBlob(r, "image/png")), file = new File([blob], "my-day.png", { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: "My day" }); return; } catch (e) { if (e?.name === "AbortError") return; } }
  const a = document.createElement("a"), url = URL.createObjectURL(blob); a.href = url; a.download = "my-day.png"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); toast("Image saved.");
}

/* ================= Places (location reminders) ================= */
const myPlaces = () => (S.db.user_places || []).find(r => r.user_id === me())?.places || [];
const myTags = () => (S.db.user_places || []).find(r => r.user_id === me())?.tags || [];
async function savePlacesRow(patch) {
  const cur = (S.db.user_places || []).find(r => r.user_id === me());
  const row = { user_id: me(), places: cur?.places || [], tags: cur?.tags || [], updated_at: new Date().toISOString(), ...patch };
  await upsert("user_places", row); render(); placeWatch();
}
function placeField(t) {
  const pls = myPlaces(); if (!pls.length) return `<div class="field"><span class="lab">📍 Remind me at a place</span><small class="muted">Save places like Home or Office in Settings → Places first.</small></div>`;
  const cur = t.place || {};
  return `<div class="field"><label for="tf-place">📍 Remind me at a place</label><div style="display:flex;gap:8px"><select class="inp" id="tf-place" data-id="${t.id}"><option value="">No place</option>${pls.map(p => `<option value="${p.id}" ${cur.id === p.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
    <select class="inp" id="tf-place-when" data-id="${t.id}" style="width:auto"><option value="arrive" ${cur.when !== "leave" ? "selected" : ""}>when I arrive</option><option value="leave" ${cur.when === "leave" ? "selected" : ""}>when I leave</option></select></div>
    <small class="muted" style="display:block;margin-top:4px">Works while TaskerBay is open on your phone (web apps can't track location in the background). Your location never leaves this device.</small></div>`;
}
let WATCH = null; const INSIDE = {};
const distM = (a, b) => { const R = 6371e3, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
function placeWatch() {
  const pls = myPlaces(), want = pls.length && S.db.tasks.some(t => t.place && !E.isDone(t) && (t.assignee_id === me() || t.created_by === me()));
  let on = false; try { on = localStorage.getItem("tb.geo") === "1"; } catch (e) {}
  if (!want || !on || !navigator.geolocation) { if (WATCH != null) { navigator.geolocation.clearWatch(WATCH); WATCH = null; } return; }
  if (WATCH != null) return;
  WATCH = navigator.geolocation.watchPosition(pos => {
    const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    for (const p of myPlaces()) {
      const inside = distM(here, p) <= (p.radius || 150), was = INSIDE[p.id]; INSIDE[p.id] = inside;
      if (was === undefined || was === inside) continue;
      const when = inside ? "arrive" : "leave";
      for (const t of S.db.tasks.filter(t => t.place?.id === p.id && t.place.when === when && !E.isDone(t))) {
        const k = `tb.pl.${t.id}.${dkey()}`; try { if (localStorage.getItem(k)) continue; localStorage.setItem(k, "1"); } catch (e) {}
        const msg = `📍 ${inside ? "You're at" : "Leaving"} ${p.name}: ${t.title}`;
        toast(msg); buzz([60, 40, 60]);
        if (Notification?.permission === "granted") navigator.serviceWorker?.ready.then(r => r.showNotification("TaskerBay", { body: msg, tag: "place-" + t.id, icon: "icons/icon-192.png", data: { url: location.origin + "/#task=" + t.id } })).catch(() => {});
      }
    }
  }, () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 30000 });
}
function placesCard() {
  const pls = myPlaces(); let on = false; try { on = localStorage.getItem("tb.geo") === "1"; } catch (e) {}
  return `<div class="card"><div class="card-h"><h2>📍 Places</h2></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Save places, then any task can remind you when you arrive or leave. Places are private to you.</p>
    ${pls.length ? `<div class="esc-list">${pls.map(p => `<div class="esc"><span><b>${esc(p.name)}</b> <small class="muted">within ${p.radius || 150} m</small></span><span class="esc-b"><button class="link danger-t" data-action="pl-del" data-id="${p.id}">Remove</button></span></div>`).join("")}</div>` : ""}
    <form data-form="pl-add" class="hol-add"><input class="inp" id="pl-name" placeholder="Name, e.g. Office" maxlength="30" required><button class="btn ghost" type="submit">📍 Save where I am now</button></form>
    <label class="tog" style="margin-top:10px"><input type="checkbox" id="geo-on" ${on ? "checked" : ""}> Use my location on this device for place reminders</label></div>`;
}

/* ================= Tap tags (NFC / QR) ================= */
const TAG_KINDS = { habit: "Tick a habit", timer: "Start a timer on a task", list: "Open a list", add: "Add a task" };
function tagUrl(tg) { return `https://taskerbay.com/#tag=${tg.kind}:${encodeURIComponent(tg.ref)}`; }
function tagsCard() {
  const tags = myTags(), habits = S.db.routine_items.filter(r => !r.archived), lists = S.db.shared_lists || [], open = S.db.tasks.filter(t => !E.isDone(t)).slice(0, 80);
  return `<div class="card"><div class="card-h"><h2>🏷️ Tap tags</h2></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">Stick an NFC sticker or a printed QR code on your desk, gym bag or fridge. Tapping or scanning it does one thing instantly.</p>
    ${tags.length ? `<div class="esc-list">${tags.map(tg => `<div class="esc"><span><b>${esc(tg.name)}</b><br><small class="muted">${esc(TAG_KINDS[tg.kind])}</small></span><span class="esc-b"><button class="link" data-action="tg-show" data-id="${tg.id}">QR / NFC</button><button class="link danger-t" data-action="tg-del" data-id="${tg.id}">Remove</button></span></div>`).join("")}</div>` : ""}
    <form data-form="tg-add" class="esc-form"><select class="inp" id="tg-kind">${Object.entries(TAG_KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>
      <select class="inp" id="tg-ref-habit">${habits.map(r => `<option value="${r.id}">${esc(r.icon)} ${esc(r.name)}</option>`).join("") || `<option value="">No habits yet</option>`}</select>
      <select class="inp" id="tg-ref-timer" style="display:none">${open.map(t => `<option value="${t.id}">${esc(t.title.slice(0, 60))}</option>`).join("") || `<option value="">No open tasks</option>`}</select>
      <select class="inp" id="tg-ref-list" style="display:none">${lists.map(l => `<option value="${l.id}">${esc(l.icon)} ${esc(l.name)}</option>`).join("") || `<option value="">No lists yet</option>`}</select>
      <input class="inp" id="tg-ref-add" style="display:none" placeholder="Task text, e.g. Water the plants" maxlength="120">
      <button class="btn" type="submit">Create tag</button></form></div>`;
}
async function tagShow(tg) {
  const url = tagUrl(tg);
  openSheet(`<h2 id="sheet-title">🏷️ ${esc(tg.name)}</h2><p class="muted" style="margin:-4px 0 10px;font-size:14px">${esc(TAG_KINDS[tg.kind])}. Works for you when you're signed in on that phone.</p>
    <div class="qr-box" id="qr-box"><p class="muted">Making the QR code…</p></div>
    <div class="inbox-addr" style="margin-top:10px"><code>${esc(url)}</code><button class="btn ghost" data-action="tg-copy" data-v="${esc(url)}">Copy</button></div>
    ${"NDEFReader" in window ? `<button class="btn" data-action="tg-nfc" data-v="${esc(url)}" style="margin-top:10px;width:100%">📲 Write to an NFC sticker</button>` : `<p class="muted" style="font-size:12.5px">To use an NFC sticker on iPhone, write this link to it with a free app like “NFC Tools”. On Android Chrome you can write it from here.</p>`}
    <div class="sheet-actions"><button class="btn ghost" data-action="tg-print">Print</button><button class="btn" data-action="close-sheet">Done</button></div>`);
  try { const svg = await api.qr(url); $("#qr-box").innerHTML = `<img alt="QR code" src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}">`; }
  catch (e) { $("#qr-box").innerHTML = `<p class="muted">${S.mode === "cloud" ? "Couldn't make the QR code right now." : "QR codes are made on the live site."}</p>`; }
}
async function runTag(spec) {
  const [kind, ...rest] = spec.split(":"), ref = decodeURIComponent(rest.join(":"));
  if (kind === "habit") { const r = S.db.routine_items.find(x => x.id === ref); if (!r) return toast("That habit no longer exists."); if (logged(r)) return toast(`${r.icon} ${r.name} is already ticked today.`); await toggleRoutine(r); toast(`${r.icon} ${r.name} ✓ · ${streak(r)}-day streak`); go("routine"); return; }
  if (kind === "timer") { const t = task(ref); if (!t) return toast("That task isn't in this workspace."); if (runningEntry()?.task_id === t.id) { await tmStop(); } else await tmStart(t.id); return; }
  if (kind === "list") { U.listId = ref; go("lists"); return; }
  if (kind === "add") { newTaskSheet({ title: ref }); return; }
}

/* ================= Guide ================= */
const GUIDE = [
  ["Start here", [
    ["today", "☀️", "Today", "Your home screen: what needs doing today, what's overdue and what's coming up.", ["Type a task in the box at the top, e.g. “Call the bank tomorrow 10am”. Dates and times are picked up for you.", "Swipe a task right to finish it, left to delete it, or tap it to open the details.", "Tap “My day” to replay your day as slides and share it as a picture."]],
    ["tasks", "☑️", "Tasks", "Every task in one place, with filters and search.", ["Press N (on a computer) or the + button to add a task.", "Open a task to set priority, steps, a repeat rule, reminders, energy level or a place reminder.", "Use a template for jobs you do often, so the steps are already filled in."]],
    ["plan", "🗓️", "Planner", "Your week and month on a calendar, with public holidays for your region.", ["Drag tasks to another day to move them.", "Set your region and working week in Settings so holidays and weekends are right for you.", "Connect your Outlook calendar in Settings to see meetings next to your tasks."]],
    ["today", "⚡", "Command bar", "Tell TaskerBay what to do in plain English, and it does it in one go.", ["Tap 🔍 (or press Ctrl + K) and type e.g. “move overdue to monday”, “assign Sara's tasks to Ali”, “make all report tasks high”, or “tick off everything in groceries”.", "You see exactly what will change before anything happens, and can undo straight after."]],
    ["today", "🎙️", "KAI, your assistant", "KAI is TaskerBay's voice assistant. Ask by voice or typing; ask by voice and KAI answers out loud, and lists it on screen too.", ["Tap 🎙️ at the top of any screen (or “KAI” on Today) and just speak. On iPhone it uses your keyboard's 🎤 dictation, so there are no permission pop-ups.", "Try “what's pending?”, “my calendar for the next 2 months”, “bills due this month”, “upcoming birthdays”, “what is Sara working on?”, “anything to approve?” or “how much did I spend this month?”.", "You can also say “add call the bank tomorrow 10am” or “move overdue to Monday”.", "Turn on “Hey KAI” in Settings to open KAI by voice while TaskerBay is open (computer and Android). On iPhone, Settings shows how to set up “Hey Siri, KAI”.", "Typed questions are answered on screen. Tap “Read aloud” under any answer, or tick the option to hear those too. Tap 🔊 to turn speaking off."]],
    ["settings", "☀️", "Daily voice summary", "Every day at your chosen time, KAI tells you about your day out loud: meetings, what's due, what's overdue, habits, bills, birthdays and the one thing to focus on.", ["Set the time and days in Settings → Daily voice summary.", "At that time you get a notification; tap it and KAI starts speaking. If TaskerBay is already open, KAI starts on its own.", "Tap “Hear today's summary now” any time to try it."]],
    ["today", "🎧", "Hands-free briefing", "Tap “Brief me” on Today and TaskerBay reads out what's due and your habits.", ["Answer by voice: “done”, “later” (moves it to tomorrow), “skip” or “stop”.", "Works with buttons too, or in silent mode."]],
    ["inbox", "🔔", "Inbox", "Notifications: things assigned to you, approvals, reminders and team updates.", ["A number on the bell means something new.", "Turn on push notifications in Settings to get them on your phone."]],
  ]],
  ["Habits & focus", [
    ["routine", "🔁", "Routine", "Daily habits with streaks, like drinking water, reading or exercise.", ["Add a habit and pick which days it repeats.", "Tick it each day to build a streak."]],
    ["focus", "⏱", "Focus", "Timed work sessions to get one thing done without distraction.", ["Pick a task and start a 25-minute session.", "Focus guard pauses the timer if you leave TaskerBay. Turn it off if you lock your phone while focusing.", "Your focus time shows up later in Insights."]],
    ["dates", "🎂", "Important dates", "Birthdays, anniversaries, ID or visa renewals and warranties, with reminders before each one.", ["Add the date and pick when to be reminded (1 month, 1 week, 1 day before, and so on).", "Add the year of birth to see how old someone turns.", "Untick “Every year” for one-off dates like an expiry."]],
    ["review", "🧭", "Weekly review", "A 10-minute check-in to close last week and plan this one.", ["See what you finished and give every overdue task a new date, no date, or mark it done.", "Pick your top 3 for the week. They stay pinned on Today.", "A reminder appears on Today every Sunday and Monday until you've done it."]],
    ["notes", "🔐", "Private notes", "Notes locked with a passphrase only you know.", ["Even TaskerBay can't read them.", "If you forget the passphrase, the notes can't be recovered, so keep it safe."]],
    ["lists", "🛒", "Lists", "Shopping and household lists you can share and tick off together, live.", ["Type “2kg rice” and the amount is picked up.", "On Android, tap 📷 to scan a product barcode and add it by name.", "Share a list with your workspace so everyone sees changes instantly."]],
  ]],
  ["Money", [
    ["money", "💰", "Money", "Your own spending and monthly budgets.", ["Add an expense or income with a category.", "Set a budget per category and see what's left this month.", "Copy the month as a table to paste into Excel.", "Titles like “Carrefour” or “Uber” fill in the category for you, and it learns from your own entries.", "The 🔮 card shows the next 3 months at your current pace, and when you'll reach each savings goal."]],
    ["bills", "🧾", "Bills & subscriptions", "Rent, phone, internet, Netflix, insurance: everything that repeats, with reminders before each due date.", ["Add a bill with its amount, next due date and how often it repeats.", "Tap Paid when you pay it. It's added to your spending and moves to the next date.", "See what all your bills cost per month and per year."]],
    ["goals", "🎯", "Savings goals", "Save for a car, a trip or an emergency fund and see if you're on track.", ["Set the target and, if you like, a date.", "TaskerBay tells you how much to put aside each month, and whether you're on track or behind.", "Tap “Add money” whenever you save something."]],
    ["split", "➗", "Split costs", "Share costs for a dinner, trip or flat and see who owes whom.", ["Add the people, then each cost with who paid and who it's split between.", "“Settle up” shows the fewest payments needed to make everyone square.", "Copy the summary to send in WhatsApp, and tick payments off as they happen."]],
    ["funds", "🤝", "Funds", "Shared money for a trip, event or project, with an admin who approves every entry.", ["Whoever creates the fund is its admin. Add people, give each a spending limit, and make anyone an approver if you want help reviewing.", "Members add expenses. They stay “Waiting” until the admin or an approver approves them, then they're posted with a reference number like FND-0001.", "Open the Reports tab for charts, alerts and the approval log, and the Ledger tab for posted entries with a running balance. Download either as a PDF or Excel file.", "Open any entry to comment on it, e.g. to ask for a receipt before approving."]],
  ]],
  ["Working with others", [
    ["team", "👥", "Team & updates", "Shared workspaces: invite people, assign tasks and follow updates.", ["Create a shared workspace, then invite people by email.", "Use the workspace switcher at the top left to move between Personal and team spaces.", "The feed shows every status update and change."]],
    ["chat", "💬", "Team chat", "Chat with everyone in a shared workspace, privately with one person, or inside any shared task.", ["Pick “# Everyone” or a person's name at the top. Private chats are seen only by the two of you.", "Tap 📊 to start a poll, e.g. “Lunch on Thursday or Friday?”. Everyone sees the votes live.", "Open a task to talk about just that task. Unread messages show as a badge.", "In newer Chrome, tap “translate” under a message to switch it between Arabic and English, done on your device."]],
    ["health", "💧", "Health", "Add your height, weight and goal once. TaskerBay works out your daily water, calories and protein, reminds you to sip water through the day, and builds a 30-day meal plan.", ["Water is split into small sips between your wake-up and bedtime, so it never feels like a lot at once. Reminders stay quiet when you are on track.", "Tap +250 ml (or the 💧 on Today) each time you drink.", "Pick vegetarian, vegan or a cuisine, and tap New menu for a fresh 30 days.", "These are general estimates for healthy adults, not medical advice."]],
    ["mynotes", "📝", "Notes", "Everyday notes: ideas, call notes, shopping lists and checklists. They save as you type.", ["Type “- [ ]” (or tap ☑ Checklist) for tick boxes you can tick right on the card.", "Pin important notes, add #tags and a colour, and search them all.", "➕ Make a task turns a note into a task (dates like “tomorrow 3pm” are understood).", "For secrets, use 🔐 Private notes, which are encrypted with your own passphrase."]],
    ["trip", "✈️", "Trip planner", "Tell KAI where and when you're travelling. You get a day-by-day itinerary with real places, timings and restaurants, maps with numbered stops, photos, local notes, a packing list and to-dos, as a brochure you can save as a PDF.", ["Pick your interests, pace and budget for a better plan.", "Tap a place or restaurant to open it in Google Maps; each day has a route link.", "⬇️ Download PDF saves a designed brochure straight to your device, with photos, a map and clickable places.", "➕ Add to my planner creates the packing list, prep tasks and a countdown."]],
    ["meeting", "📝", "Meeting notes", "Type or paste the actions from a meeting and turn them into tasks in one go.", ["One action per line. Start with a name (“Sara: send the quote by Thursday”) to assign it.", "Dates, times and !high are picked up, just like quick add.", "Check the preview, untick anything you don't want, then create them all at once."]],
    ["approvals", "✅", "Approvals", "Ask someone to approve something (leave, a purchase, a document) and keep a record.", ["Send a request to one or more people.", "They approve or reject with a note, and everything is logged.", "Set up repeating approvals for things that happen every month."]],
    ["timeline", "📅", "Timeline", "Tasks laid out by day, showing which tasks wait on others.", ["Link tasks so one can't start until another is done.", "Spot clashes and delays at a glance."]],
  ]],
  ["Automate", [
    ["workflows", "🔀", "Workflows", "The stages a task moves through, like To do → Doing → Review → Done.", ["Make your own stages and colours.", "Move a task to the next stage from its card."]],
    ["automations", "⚡", "Automations", "Rules that run by themselves: “when this happens, do that”.", ["Example: when a task moves to Review, assign it to your manager and notify them.", "Escalations in Settings warn people when tasks are overdue."]],
    ["settings", "📧", "Email to task", "Forward any email to your own TaskerBay address and it becomes a task.", ["Pick your address in Settings (yourname@taskerbay.com).", "The subject becomes the task title. Only emails sent from your own account address are turned into tasks; the email text and attachments are not copied."]],
  ]],
  ["Look back", [
    ["insights", "🧠", "Your coach", "TaskerBay learns your patterns and gives tips: habits you miss on certain days, your best hours, and how late certain kinds of task usually run.", ["Find it at the top of Insights.", "When you add a task with a date, the week preview warns you if that day is already full, and suggests an earlier date if that kind of task usually runs late."]],
    ["travel", "🕰️", "Time travel", "See your board as it was on any day in the last 90 days, and what changed that day.", ["Drag the slider to pick a day.", "Tasks changed that day are highlighted."]],
    ["wall", "📺", "Wall display", "A full-screen board for a TV or spare tablet: clock, due today, in progress and the week ahead. It updates live and keeps the screen awake.", ["Open it from More, then put the device on the wall.", "Tap Exit to leave."]],
    ["insights", "📊", "Insights", "Trends: how much you finish, your on-time rate and where your time goes.", ["Check it weekly to see what's slipping."]],
    ["report", "📈", "Weekly report", "A summary of what got done and what slipped, ready to share as a PDF.", ["Good for weekly check-ins with a manager or team."]],
    ["activity", "🧾", "Activity log", "Who changed what, and when, across your workspace.", ["Useful when something changed and you want to know who did it."]],
  ]],
  ["Your account", [
    ["settings", "⚙️", "Settings", "Profile, language, theme, region, notifications, security and backups.", ["Turn on two-step sign-in (an authenticator app) to protect your account.", "Install TaskerBay on your phone's home screen to use it like an app, even offline.", "Download a backup of your data at any time.", "Switch the screens to Arabic, or choose light or dark mode.", "Save places, print QR tags and choose a morning summary email."]],
  ]],
];
const guideBanner = () => { try { if (localStorage.getItem("tb.guideSeen")) return ""; } catch { return ""; } return `<div class="guide-banner"><span>📘</span><p><b>New here?</b> See what each section does and how to use it.</p><button class="btn sm" data-go="guide">Open guide</button><button class="icon-btn" data-action="guide-hide" aria-label="Hide">✕</button></div>`; };
function vGuide() {
  try { localStorage.setItem("tb.guideSeen", "1"); } catch {}
  const tips = [["⌨️", "On a computer: N adds a task, Ctrl + K (⌘ + K on a Mac) opens search and quick actions."], ["🎙️", "Tap the microphone in the task box to add a task by voice."], ["📶", "No signal? Keep working. Changes are saved and sync when you're back online."], ["🔒", "Your data is private. Only people you invite to a shared workspace see its tasks."]];
  return `<div class="view-h"><div><h1>📘 How TaskerBay works</h1><p>What each section is for and how to use it</p></div></div>
  <input class="inp" id="guide-q" type="search" placeholder="Search the guide, e.g. budget, invite, repeat" aria-label="Search the guide" style="margin-bottom:14px">
  <div class="card guide-tips"><div class="card-h"><h2>Quick tips</h2></div>${tips.map(([i, t]) => `<p><span>${i}</span>${esc(t)}</p>`).join("")}</div>
  ${GUIDE.map(([grp, items]) => `<section class="guide-grp"><h3 class="guide-h">${esc(grp)}</h3><div class="grid g-2">${items.map(([k, i, t, what, how]) => `<div class="card guide-card" data-text="${esc((t + " " + what + " " + how.join(" ")).toLowerCase())}">
    <div class="guide-top"><span class="ic">${i}</span><div><b>${esc(t)}</b><p>${esc(what)}</p></div></div>
    <ul>${how.map(h => `<li>${esc(h)}</li>`).join("")}</ul>
    <button class="btn ghost sm" data-go="${k}">Open ${esc(t)} ›</button></div>`).join("")}</div></section>`).join("")}
  <p class="muted guide-none" hidden style="text-align:center">Nothing matches. Try another word.</p>`;
}

/* ================= Bills, goals, split, important dates, weekly review, meeting notes ================= */
const CUR = () => CURRENCY || "AED";
const mny = (n, c) => `${c || CUR()} ${famt(n)}`;
const daysTo = k => Math.round((parseKey(k) - parseKey(dkey())) / 864e5);
const inDays = n => n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n < 0 ? `${-n} days ago` : `in ${n} days`;
const shortDate = k => parseKey(k).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const numIn = v => { const n = parseFloat(String(v || "").replace(/,/g, "")); return Number.isFinite(n) ? Math.round(n * 100) / 100 : null; };
const CAD = { weekly: ["Weekly", 52 / 12], monthly: ["Monthly", 1], quarterly: ["Every 3 months", 1 / 3], yearly: ["Yearly", 1 / 12] };
function advanceDue(k, cad) {
  const d = parseKey(k); if (cad === "weekly") return dkey(addDays(d, 7));
  const m = cad === "monthly" ? 1 : cad === "quarterly" ? 3 : 12, n = new Date(d.getFullYear(), d.getMonth() + m, 1);
  n.setDate(Math.min(d.getDate(), new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate())); return dkey(n);
}
const billIcon = b => { const n = (b.name + " " + b.category).toLowerCase(); return /rent|house|mortgage/.test(n) ? "🏠" : /phone|mobile|\bdu\b|etisalat|e&|virgin/.test(n) ? "📱" : /internet|wifi|broadband/.test(n) ? "🌐" : /netflix|spotify|youtube|disney|prime|osn|shahid|apple|icloud|music|tv/.test(n) ? "🎬" : /dewa|sewa|addc|electric|water|power|gas|utility/.test(n) ? "💡" : /insur/.test(n) ? "🛡️" : /gym|fitness/.test(n) ? "🏋️" : /car|loan|salik|parking|fuel/.test(n) ? "🚗" : /school|tuition|course|fees/.test(n) ? "🎓" : /card|credit|bank/.test(n) ? "💳" : "🧾"; };
const billsSoon = () => (S.db.bills || []).filter(b => b.active && daysTo(b.next_due) <= Math.max(1, b.remind_days)).length;
const moneyTabs = on => `<div class="seg scroll-seg" role="group" aria-label="Money">${[["money", "My spending"], ["bills", "Bills", billsSoon()], ["goals", "Goals"], ["split", "Split"], ["funds", "Funds", fundsWaiting()]].map(([k, l, n]) => `<button class="${on === k ? "on" : ""}" data-go="${k}">${l}${n ? ` <span class="badge">${n}</span>` : ""}</button>`).join("")}</div>`;
const checkBox = (id, label, on, hint = "") => `<label class="chk"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span>${label}${hint ? `<small>${hint}</small>` : ""}</span></label>`;

/* ---- Bills ---- */
function vBills() {
  const all = (S.db.bills || []).slice().sort((a, b) => a.next_due.localeCompare(b.next_due));
  const bs = all.filter(b => b.active), paused = all.filter(b => !b.active);
  const monthly = bs.reduce((n, b) => n + +b.amount * CAD[b.cadence][1], 0);
  const wk = bs.filter(b => daysTo(b.next_due) <= 7), over = bs.filter(b => daysTo(b.next_due) < 0);
  const row = b => { const d = daysTo(b.next_due); return `<div class="bill-row ${!b.active ? "off" : d < 0 ? "over" : d <= b.remind_days ? "soon" : ""}">
    <button class="bill-open" data-action="x-bill" data-id="${b.id}"><span class="bill-ic">${billIcon(b)}</span><span class="bill-main"><b>${esc(b.name)}</b><small>${CAD[b.cadence][0]} · ${!b.active ? "paused" : d < 0 ? `<em class="red">overdue since ${shortDate(b.next_due)}</em>` : `due ${inDays(d)} · ${shortDate(b.next_due)}`}${b.autopay ? " · autopay" : ""}</small></span><span class="bill-amt num">${famt(b.amount)}</span></button>
    ${b.active ? `<button class="btn sm ${d <= b.remind_days ? "" : "ghost"}" data-action="x-bill-paid" data-id="${b.id}">Paid ✓</button>` : ""}</div>`; };
  return `<div class="view-h"><div><h1>Bills & subscriptions</h1><p>Private to you · reminded before each due date</p><div style="margin-top:10px">${moneyTabs("bills")}</div></div><button class="btn" data-action="x-bill-new">${I.plus}<span>Add bill</span></button></div>
  ${bs.length ? `<div class="grid g-stats">
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>Every month</div><div class="v num">${famt(monthly)}</div><div class="d">${esc(CUR())} · ${bs.length} active</div></div>
    <div class="card stat" style="--c:var(--blue)"><div class="k"><i></i>Every year</div><div class="v num">${famt(monthly * 12)}</div><div class="d">${esc(CUR())}</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>Due in 7 days</div><div class="v num">${wk.length}</div><div class="d">${famt(wk.reduce((n, b) => n + +b.amount, 0))} ${esc(CUR())}</div></div>
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>Overdue</div><div class="v num">${over.length}</div><div class="d">${over.length ? "Tap Paid when done" : "All clear"}</div></div></div>` : ""}
  <div class="card mt">${bs.length ? bs.map(row).join("") : (emptyBox("No bills yet", "Add rent, phone, internet, Netflix, insurance and anything else that repeats. You get a reminder before each one is due, and tapping Paid adds it to your spending and moves it to the next date.", I.money) + starters("bill", ["Rent", "Phone", "Internet", "Netflix", "Car insurance"]))}</div>
  ${paused.length ? `<div class="card mt"><div class="card-h"><h2>Paused</h2></div>${paused.map(row).join("")}</div>` : ""}`;
}
function billSheet(b) {
  const isNew = !b; b = b || { id: uuid(), name: "", amount: "", category: "Bills", cadence: "monthly", next_due: dkey(addDays(new Date(), 7)), remind_days: 3, autopay: false, active: true, note: "" };
  U.sheet = { type: "bill" };
  openSheet(`<h2 id="sheet-title">${isNew ? "Add bill" : esc(b.name)}</h2>
  <form data-form="x-bill" data-id="${b.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><label for="bl-name">What is it?</label><input class="inp" id="bl-name" required maxlength="120" value="${esc(b.name)}" placeholder="e.g. Rent, Phone, Netflix, Car insurance" ${isNew ? "autofocus" : ""}></div>
    <div class="fgrid"><div class="field"><label for="bl-amt">Amount (${esc(CUR())})</label><input class="inp num" id="bl-amt" inputmode="decimal" value="${esc(b.amount)}" placeholder="0.00"></div>
    <div class="field"><label for="bl-due">Next due</label><input class="inp" type="date" id="bl-due" required value="${b.next_due}"></div></div>
    <div class="field"><span class="lab">Repeats</span>${picks("blcad", Object.entries(CAD).map(([k, v]) => [k, v[0]]), b.cadence)}</div>
    <div class="fgrid"><div class="field"><label for="bl-cat">Category</label><input class="inp" id="bl-cat" maxlength="40" value="${esc(b.category)}" list="bl-cats"><datalist id="bl-cats">${["Bills", "Rent", "Utilities", "Phone & internet", "Subscriptions", "Insurance", "Loan", "Education", "Transport"].map(c => `<option value="${c}">`).join("")}</datalist></div>
    <div class="field"><label for="bl-rem">Remind me</label><select class="inp" id="bl-rem">${[[0, "On the day"], [1, "1 day before"], [2, "2 days before"], [3, "3 days before"], [5, "5 days before"], [7, "1 week before"], [14, "2 weeks before"]].map(([v, l]) => `<option value="${v}" ${+b.remind_days === v ? "selected" : ""}>${l}</option>`).join("")}</select></div></div>
    ${checkBox("bl-auto", "Paid automatically (autopay)", b.autopay, "You still get a heads-up so the money is there.")}
    ${isNew ? "" : checkBox("bl-act", "Active", b.active, "Untick to pause without deleting.")}
    <div class="field"><label for="bl-note">Note (optional)</label><input class="inp" id="bl-note" maxlength="300" value="${esc(b.note || "")}" placeholder="Account no. ending, how you pay, etc."></div>
    ${!isNew && b.last_paid ? `<p class="muted" style="font-size:13px;margin:0 0 10px">Last paid ${shortDate(b.last_paid)}.</p>` : ""}
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="x-bill-del" data-id="${b.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Add bill" : "Save"}</button></div>
  </form>`);
}

/* ---- Savings goals ---- */
const GOAL_ICONS = ["🎯", "🚗", "🏠", "✈️", "💍", "🎓", "💻", "📱", "🛟", "🕋", "🎁", "🏖️"];
function goalPlan(g) {
  const left = Math.max(0, +g.target - +g.saved), pct = Math.min(100, +g.saved / +g.target * 100);
  if (g.done_at || left <= 0) return { pct: 100, left: 0, txt: "🎉 Reached!" };
  if (!g.target_date) return { pct, left, txt: `${mny(left)} to go` };
  const days = daysTo(g.target_date);
  if (days < 0) return { pct, left, txt: `${mny(left)} to go · the date has passed`, warn: true };
  const months = Math.max(1, days / 30.44), per = days < 45 ? `${mny(left / Math.max(1, days / 7))} a week` : `${mny(left / months)} a month`;
  const start = new Date(g.created_at), end = parseKey(g.target_date), want = +g.target * Math.min(1, Math.max(0, (Date.now() - start) / Math.max(1, end - start)));
  return { pct, left, txt: `Put aside ${per} to reach it by ${parseKey(g.target_date).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}`, track: +g.saved + 0.5 >= want ? "On track" : `Behind by ${mny(want - +g.saved)}`, warn: +g.saved + 0.5 < want };
}
function vGoals() {
  const gs = (S.db.savings_goals || []).slice().sort((a, b) => (!!a.done_at - !!b.done_at) || (a.target_date || "9").localeCompare(b.target_date || "9"));
  const saved = gs.reduce((n, g) => n + +g.saved, 0), target = gs.filter(g => !g.done_at).reduce((n, g) => n + +g.target, 0);
  return `<div class="view-h"><div><h1>Savings goals</h1><p>Private to you · see how much to put aside</p><div style="margin-top:10px">${moneyTabs("goals")}</div></div><button class="btn" data-action="x-goal-new">${I.plus}<span>New goal</span></button></div>
  ${gs.length ? `<div class="card goal-total"><span>Saved across all goals</span><b class="num">${mny(saved)}</b>${target ? `<small>of ${mny(target)} still being saved for</small>` : ""}</div>` : ""}
  <div class="grid g-2 mt">${gs.map(g => { const p = goalPlan(g); return `<div class="card goal ${g.done_at ? "done" : ""}">
    <button class="goal-top" data-action="x-goal" data-id="${g.id}"><span class="goal-ic">${esc(g.icon || "🎯")}</span><span><b>${esc(g.name)}</b><small>${mny(g.saved)} of ${mny(g.target)}</small></span><em class="num">${Math.round(p.pct)}%</em></button>
    <div class="goal-bar"><i style="width:${p.pct}%"></i></div>
    <p class="${p.warn ? "red" : "muted"}">${esc(p.txt)}${p.track ? ` · <b>${esc(p.track)}</b>` : ""}</p>
    ${g.done_at ? "" : `<div class="goal-btns"><button class="btn sm" data-action="x-goal-add" data-id="${g.id}">+ Add money</button><button class="btn ghost sm" data-action="x-goal-add" data-id="${g.id}" data-out="1">Take out</button></div>`}</div>`; }).join("") || `<div class="card" style="grid-column:1/-1">${(emptyBox("No goals yet", "Saving for a car, a trip, a wedding or an emergency fund? Set the amount and the date, and TaskerBay tells you how much to put aside each month and whether you're on track.", I.money) + starters("goal", ["Emergency fund", "Holiday", "New car", "Wedding"]))}</div>`}</div>${crystalCard()}`;
}
function goalSheet(g) {
  const isNew = !g; g = g || { id: uuid(), name: "", icon: "🎯", target: "", saved: 0, target_date: "", history: [] };
  U.sheet = { type: "goal" };
  openSheet(`<h2 id="sheet-title">${isNew ? "New savings goal" : esc(g.name)}</h2>
  <form data-form="x-goal" data-id="${g.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><span class="lab">Icon</span>${picks("glic", GOAL_ICONS, g.icon || "🎯")}</div>
    <div class="field"><label for="gl-name">Saving for</label><input class="inp" id="gl-name" required maxlength="120" value="${esc(g.name)}" placeholder="e.g. New car, Emergency fund, Holiday" ${isNew ? "autofocus" : ""}></div>
    <div class="fgrid"><div class="field"><label for="gl-target">Target (${esc(CUR())})</label><input class="inp num" id="gl-target" inputmode="decimal" required value="${esc(g.target)}" placeholder="0"></div>
    <div class="field"><label for="gl-date">By (optional)</label><input class="inp" type="date" id="gl-date" value="${g.target_date || ""}"></div></div>
    ${isNew ? `<div class="field"><label for="gl-saved">Already saved (optional)</label><input class="inp num" id="gl-saved" inputmode="decimal" placeholder="0"></div>` : ""}
    ${!isNew && (g.history || []).length ? `<div class="field"><span class="lab">History</span><div class="goal-hist">${g.history.slice(-12).reverse().map(h => `<div><span>${shortDate(h.d)}${h.n ? " · " + esc(h.n) : ""}</span><b class="${h.a < 0 ? "red" : "green"}">${h.a < 0 ? "−" : "+"}${famt(Math.abs(h.a))}</b></div>`).join("")}</div></div>` : ""}
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="x-goal-del" data-id="${g.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Create goal" : "Save"}</button></div>
  </form>`);
}
function goalMoneySheet(g, out) {
  U.sheet = { type: "goal-money" };
  openSheet(`<h2 id="sheet-title">${out ? "Take money out" : "Add money"} · ${esc(g.name)}</h2>
  <form data-form="x-goal-money" data-id="${g.id}" data-out="${out ? 1 : ""}">
    <div class="field"><label for="gm-amt">Amount (${esc(CUR())})</label><input class="inp num" id="gm-amt" inputmode="decimal" required placeholder="0" autofocus></div>
    <div class="field"><label for="gm-note">Note (optional)</label><input class="inp" id="gm-note" maxlength="80" placeholder="e.g. Salary, Bonus"></div>
    <div class="sheet-actions"><button class="btn" type="submit">${out ? "Take out" : "Add"}</button></div></form>`);
}

/* ---- Split costs ---- */
function splitCalc(g) {
  const bal = Object.fromEntries((g.people || []).map(p => [p.id, 0])); let total = 0;
  (g.items || []).forEach(it => { const among = (it.among || []).filter(id => id in bal); if (!among.length || !(it.paid_by in bal)) return; total += +it.amount; bal[it.paid_by] += +it.amount; among.forEach(id => { bal[id] -= +it.amount / among.length; }); });
  (g.settled || []).forEach(s => { if (s.from in bal) bal[s.from] += +s.amount; if (s.to in bal) bal[s.to] -= +s.amount; });
  Object.keys(bal).forEach(k => { bal[k] = Math.round(bal[k] * 100) / 100; });
  const dr = Object.entries(bal).filter(([, v]) => v < -0.004).map(([k, v]) => [k, -v]).sort((a, b) => b[1] - a[1]), cr = Object.entries(bal).filter(([, v]) => v > 0.004).sort((a, b) => b[1] - a[1]);
  const moves = []; let i = 0, j = 0;
  while (i < dr.length && j < cr.length) { const a = Math.min(dr[i][1], cr[j][1]); if (a > 0.004) moves.push({ from: dr[i][0], to: cr[j][0], amount: Math.round(a * 100) / 100 }); dr[i][1] -= a; cr[j][1] -= a; if (dr[i][1] < 0.005) i++; if (cr[j][1] < 0.005) j++; }
  return { bal, moves, total };
}
const spName = (g, id) => (g.people || []).find(p => p.id === id)?.name || "?";
function vSplit() {
  const gs = (S.db.split_groups || []).slice().sort((a, b) => (a.archived - b.archived) || b.created_at.localeCompare(a.created_at));
  const g = gs.find(x => x.id === U.splitId);
  if (g) return vSplitDetail(g);
  return `<div class="view-h"><div><h1>Split costs</h1><p>Who paid, who owes whom, settled in the fewest payments</p><div style="margin-top:10px">${moneyTabs("split")}</div></div><button class="btn" data-action="x-sp-new">${I.plus}<span>New split</span></button></div>
  <div class="grid g-2">${gs.map(x => { const c = splitCalc(x), mine = c.bal.me || 0; return `<button class="card split-card ${x.archived ? "off" : ""}" data-action="x-sp-open" data-id="${x.id}"><b>${esc(x.name)}</b><small>${(x.people || []).length} people · ${(x.items || []).length} costs · ${mny(c.total, x.currency)}</small>
    <span class="${mine > 0.004 ? "green" : mine < -0.004 ? "red" : "muted"}">${mine > 0.004 ? `You get back ${mny(mine, x.currency)}` : mine < -0.004 ? `You owe ${mny(-mine, x.currency)}` : c.moves.length ? `${c.moves.length} payment${c.moves.length === 1 ? "" : "s"} to settle` : "All settled ✓"}</span>${x.archived ? `<em class="chip">Archived</em>` : ""}</button>`; }).join("") || `<div class="card" style="grid-column:1/-1">${emptyBox("Nothing to split yet", "A dinner, a trip, a shared flat or a gift for a colleague: add who paid for what, and TaskerBay works out who owes whom in the fewest payments.", I.money)}</div>`}</div>`;
}
function vSplitDetail(g) {
  const c = splitCalc(g), cur = g.currency;
  return `<div class="view-h"><div><button class="link" data-action="x-sp-back" style="margin-bottom:6px;font-weight:700">‹ All splits</button><h1>${esc(g.name)}</h1><p>${mny(c.total, cur)} spent · ${(g.people || []).length} people</p></div>
    <div class="view-h-actions"><button class="btn ghost" data-action="x-sp-edit" data-id="${g.id}">Edit</button><button class="btn" data-action="x-sp-item" data-id="${g.id}">${I.plus}<span>Add cost</span></button></div></div>
  <div class="grid g-2">
    <div class="card"><div class="card-h"><h2>Balances</h2></div>${(g.people || []).map(p => { const v = c.bal[p.id] || 0; return `<div class="sp-bal"><span>${esc(p.name)}</span><b class="num ${v > 0.004 ? "green" : v < -0.004 ? "red" : "muted"}">${v > 0.004 ? "gets back " + famt(v) : v < -0.004 ? "owes " + famt(-v) : "settled"}</b></div>`; }).join("")}</div>
    <div class="card"><div class="card-h"><h2>Settle up</h2>${c.moves.length ? `<button class="btn ghost sm" data-action="x-sp-copy" data-id="${g.id}">Copy for WhatsApp</button>` : ""}</div>
      ${c.moves.length ? c.moves.map(m => `<div class="sp-move"><span><b>${esc(spName(g, m.from))}</b> pays <b>${esc(spName(g, m.to))}</b></span><b class="num">${mny(m.amount, cur)}</b><button class="btn sm ghost" data-action="x-sp-settle" data-id="${g.id}" data-from="${m.from}" data-to="${m.to}" data-amt="${m.amount}">Paid ✓</button></div>`).join("") : `<p class="muted" style="margin:0">${(g.items || []).length ? "Everyone is square. 🎉" : "Add the first cost to see who owes whom."}</p>`}</div>
  </div>
  <div class="card mt"><div class="card-h"><h2>Costs</h2><span class="sub">${(g.items || []).length}</span></div>
    ${(g.items || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || "")).map(it => `<button class="sp-item" data-action="x-sp-item" data-id="${g.id}" data-item="${it.id}"><span><b>${esc(it.title || "Cost")}</b><small>${esc(spName(g, it.paid_by))} paid · split ${(it.among || []).length === (g.people || []).length ? "between everyone" : "between " + (it.among || []).map(id => spName(g, id)).join(", ")}${it.date ? " · " + shortDate(it.date) : ""}</small></span><b class="num">${famt(it.amount)}</b></button>`).join("") || `<p class="muted" style="margin:0">No costs yet.</p>`}
    ${(g.settled || []).length ? `<h3 class="sp-h">Payments made</h3>${g.settled.slice().reverse().map((s, i) => `<div class="sp-item static"><span>${esc(spName(g, s.from))} paid ${esc(spName(g, s.to))}<small>${s.date ? shortDate(s.date) : ""}</small></span><b class="num">${famt(s.amount)}</b><button class="icon-btn" data-action="x-sp-unsettle" data-id="${g.id}" data-i="${g.settled.length - 1 - i}" aria-label="Undo">↺</button></div>`).join("")}` : ""}
  </div>`;
}
function splitSheet(g) {
  const isNew = !g; g = g || { id: uuid(), name: "", currency: CUR(), people: [{ id: "me", name: (profile(me())?.full_name || "Me").split(" ")[0] }], items: [], settled: [] };
  U.sheet = { type: "split" };
  openSheet(`<h2 id="sheet-title">${isNew ? "New split" : "Edit split"}</h2>
  <form data-form="x-split" data-id="${g.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><label for="sp-name">Name</label><input class="inp" id="sp-name" required maxlength="120" value="${esc(g.name)}" placeholder="e.g. Hatta trip, Flat 302, Friday dinner" ${isNew ? "autofocus" : ""}></div>
    <div class="field"><label for="sp-cur">Currency</label><input class="inp" id="sp-cur" maxlength="8" value="${esc(g.currency)}"></div>
    <div class="field"><label for="sp-people">People (one per line, you first)</label><textarea class="inp" id="sp-people" rows="5" placeholder="Me&#10;Sara&#10;Ali">${esc((g.people || []).map(p => p.name).join("\n"))}</textarea><small class="muted">Renaming keeps their costs. Removing someone who has costs isn't allowed.</small></div>
    ${isNew ? "" : checkBox("sp-arch", "Archived", g.archived, "Hide it from the list once everything is settled.")}
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="x-sp-del" data-id="${g.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Create" : "Save"}</button></div>
  </form>`);
}
function splitItemSheet(g, it) {
  const isNew = !it; it = it || { id: uuid().slice(0, 8), title: "", amount: "", paid_by: "me" in Object.fromEntries((g.people || []).map(p => [p.id, 1])) ? "me" : g.people[0]?.id, among: (g.people || []).map(p => p.id), date: dkey() };
  U.sheet = { type: "split-item", id: g.id };
  openSheet(`<h2 id="sheet-title">${isNew ? "Add cost" : "Edit cost"}</h2>
  <form data-form="x-sp-item" data-id="${g.id}" data-item="${it.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><label for="si-title">What for</label><input class="inp" id="si-title" maxlength="120" value="${esc(it.title)}" placeholder="e.g. Dinner, Petrol, Groceries" ${isNew ? "autofocus" : ""}></div>
    <div class="fgrid"><div class="field"><label for="si-amt">Amount (${esc(g.currency)})</label><input class="inp num" id="si-amt" inputmode="decimal" required value="${esc(it.amount)}" placeholder="0.00"></div>
    <div class="field"><label for="si-date">Date</label><input class="inp" type="date" id="si-date" value="${it.date || dkey()}"></div></div>
    <div class="field"><label for="si-by">Paid by</label><select class="inp" id="si-by">${(g.people || []).map(p => `<option value="${p.id}" ${p.id === it.paid_by ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></div>
    <div class="field"><span class="lab">Split equally between</span><div class="sp-among">${(g.people || []).map(p => `<label class="chk"><input type="checkbox" name="si-among" value="${p.id}" ${(it.among || []).includes(p.id) ? "checked" : ""}><span>${esc(p.name)}</span></label>`).join("")}</div></div>
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="x-sp-item-del" data-id="${g.id}" data-item="${it.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Add" : "Save"}</button></div>
  </form>`);
}

/* ---- Important dates ---- */
const DATE_KINDS = { birthday: ["🎂", "Birthday"], anniversary: ["💐", "Anniversary"], renewal: ["🪪", "Renewal / expiry"], warranty: ["🛡️", "Warranty"], other: ["📌", "Other"] };
function nextOcc(x) {
  if (!x.yearly) return x.date;
  const t = new Date(), [, m, d] = x.date.split("-").map(Number), mk = y => { const dd = m === 2 && d === 29 ? 28 : d; return dkey(new Date(y, m - 1, dd)); };
  const k = mk(t.getFullYear()); return k >= dkey() ? k : mk(t.getFullYear() + 1);
}
function vDates() {
  const xs = (S.db.important_dates || []).map(x => ({ x, n: nextOcc(x) })).sort((a, b) => a.n.localeCompare(b.n));
  const soon = xs.filter(o => daysTo(o.n) >= 0 && daysTo(o.n) <= 30), later = xs.filter(o => daysTo(o.n) > 30), past = xs.filter(o => daysTo(o.n) < 0);
  const row = ({ x, n }) => { const d = daysTo(n), yrs = x.yearly && +x.date.slice(0, 4) > 1900 ? +n.slice(0, 4) - +x.date.slice(0, 4) : 0;
    return `<button class="dt-row ${d === 0 ? "today" : d < 0 ? "past" : d <= 7 ? "soon" : ""}" data-action="x-dt" data-id="${x.id}"><span class="dt-ic">${DATE_KINDS[x.kind]?.[0] || "📌"}</span><span class="dt-main"><b>${esc(x.title)}</b><small>${parseKey(n).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", year: x.yearly ? undefined : "numeric" })}${yrs > 0 ? ` · ${x.kind === "birthday" ? "turns " + yrs : yrs + (yrs === 1 ? " year" : " years")}` : ""}${x.note ? " · " + esc(x.note) : ""}</small></span><em class="dt-when">${d === 0 ? "Today 🎉" : d < 0 ? (x.kind === "renewal" || x.kind === "warranty" ? "Expired" : "Passed") : inDays(d)}</em></button>`; };
  return `<div class="view-h"><div><h1>Important dates</h1><p>Birthdays, anniversaries, renewals and warranties, with reminders</p></div><button class="btn" data-action="x-dt-new">${I.plus}<span>Add date</span></button></div>
  ${xs.length ? `${soon.length ? `<div class="card"><div class="card-h"><h2>Next 30 days</h2></div>${soon.map(row).join("")}</div>` : ""}
  ${later.length ? `<div class="card mt"><div class="card-h"><h2>Later</h2></div>${later.map(row).join("")}</div>` : ""}
  ${past.length ? `<div class="card mt"><div class="card-h"><h2>Expired or passed</h2></div>${past.map(row).join("")}</div>` : ""}`
  : `<div class="card">${(emptyBox("No dates yet", "Add birthdays and anniversaries, your ID, licence, visa or insurance renewal dates, and product warranties. You're reminded 30, 7 and 1 day before (you can change this), so nothing sneaks up on you.", I.plan) + starters("date", ["Mum's birthday", "Wedding anniversary", "Passport renewal", "Car registration", "Emirates ID renewal"]))}</div>`}`;
}
function dateSheet(x) {
  const isNew = !x; x = x || { id: uuid(), title: "", kind: "birthday", date: "", yearly: true, remind: [30, 7, 1, 0], note: "" };
  U.sheet = { type: "idate" };
  openSheet(`<h2 id="sheet-title">${isNew ? "Add important date" : esc(x.title)}</h2>
  <form data-form="x-dt" data-id="${x.id}" data-new="${isNew ? 1 : ""}">
    <div class="field"><span class="lab">Type</span>${picks("dtkind", Object.entries(DATE_KINDS).map(([k, v]) => [k, v[0] + " " + v[1]]), x.kind)}</div>
    <div class="field"><label for="dt-title">Title</label><input class="inp" id="dt-title" required maxlength="160" value="${esc(x.title)}" placeholder="e.g. Mum's birthday, Emirates ID, Laptop warranty" ${isNew ? "autofocus" : ""}></div>
    <div class="field"><label for="dt-date">Date</label><input class="inp" type="date" id="dt-date" required value="${x.date}"><small class="muted">For a birthday, the year of birth is optional but shows their age.</small></div>
    ${checkBox("dt-yearly", "Every year", x.yearly, "Untick for one-off dates like an expiry.")}
    <div class="field"><span class="lab">Remind me</span><div class="picks" id="dt-rem">${[[60, "2 months"], [30, "1 month"], [14, "2 weeks"], [7, "1 week"], [3, "3 days"], [1, "1 day"], [0, "On the day"]].map(([v, l]) => `<button type="button" class="pick ${(x.remind || []).includes(v) ? "on" : ""}" data-action="x-dt-rem" data-v="${v}">${l} before</button>`).join("").replace("On the day before", "On the day")}</div></div>
    <div class="field"><label for="dt-note">Note (optional)</label><input class="inp" id="dt-note" maxlength="200" value="${esc(x.note || "")}" placeholder="e.g. Gift idea, where the receipt is"></div>
    <div class="sheet-actions">${isNew ? "" : `<button type="button" class="btn danger" data-action="x-dt-del" data-id="${x.id}">Delete</button>`}<button class="btn" type="submit">${isNew ? "Add" : "Save"}</button></div>
  </form>`);
}

/* ---- Weekly review ---- */
const reviewWeek = () => { const d = new Date(); if (d.getDay() === 0) d.setDate(d.getDate() + 1); return dkey(addDays(d, -((d.getDay() + 6) % 7))); };
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const top3 = () => (lsGet(`tb.top3.${S.user?.id}.${reviewWeek()}`) || []).filter(id => task(id));
const setTop3 = ids => lsSet(`tb.top3.${S.user?.id}.${reviewWeek()}`, ids.slice(0, 3));
const reviewedThisWeek = () => !!lsGet(`tb.review.${S.user?.id}.${reviewWeek()}`);
function vReview() {
  const today = dkey(), mine = t => (!t.assignee_id || t.assignee_id === me()) && !t.parent_id, since = addDays(new Date(), -7).toISOString();
  const done = S.db.tasks.filter(t => mine(t) && t.completed_at && t.completed_at >= since);
  const slipped = S.db.tasks.filter(t => mine(t) && !E.isDone(t) && t.due_date && t.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const next7 = S.db.tasks.filter(t => mine(t) && !E.isDone(t) && t.due_date && t.due_date >= today && t.due_date <= dkey(addDays(new Date(), 7))).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const open = S.db.tasks.filter(t => mine(t) && !E.isDone(t)), tp = top3();
  const pool = open.filter(t => !tp.includes(t.id)).sort((a, b) => (b.starred - a.starred) || ((a.due_date || "9").localeCompare(b.due_date || "9"))).slice(0, 12);
  const step = (n, t, sub, body) => `<div class="card rv-step"><div class="rv-n">${n}</div><div class="rv-b"><h2>${t}</h2><p class="muted">${sub}</p>${body}</div></div>`;
  return `<div class="view-h"><div><h1>🧭 Weekly review</h1><p>10 minutes to close last week and set up this one</p></div></div>
  ${step(1, `✅ ${done.length} done in the last 7 days`, done.length ? "Nice work. Here's what you finished." : "Nothing finished this week. That's okay, let's set up the next one.", done.length ? `<ul class="rv-list">${done.slice(0, 8).map(t => `<li>${esc(t.title)}</li>`).join("")}${done.length > 8 ? `<li class="muted">+${done.length - 8} more</li>` : ""}</ul>` : "")}
  ${step(2, `⏰ ${slipped.length} slipped`, slipped.length ? "Give each one a new home: a new day, no date, or done." : "Nothing overdue. 🎉", slipped.map(t => `<div class="rv-task"><button class="rv-t" data-action="open-task" data-id="${t.id}"><b>${esc(t.title)}</b><small class="red">was due ${shortDate(t.due_date)}</small></button><div class="rv-btns"><button class="btn sm ghost" data-action="x-rv-move" data-id="${t.id}" data-v="1">Tomorrow</button><button class="btn sm ghost" data-action="x-rv-move" data-id="${t.id}" data-v="mon">Next week</button><button class="btn sm ghost" data-action="x-rv-move" data-id="${t.id}" data-v="none">No date</button><button class="btn sm" data-action="x-rv-done" data-id="${t.id}">Done</button></div></div>`).join(""))}
  ${step(3, "⭐ This week's top 3", "Pick the three things that would make this week a success. They stay pinned on Today.", `${tp.length ? `<ol class="rv-top">${tp.map(id => `<li><span>${esc(task(id).title)}</span><button class="icon-btn" data-action="x-rv-top" data-id="${id}" aria-label="Remove">✕</button></li>`).join("")}</ol>` : ""}${tp.length < 3 ? `<div class="rv-pool">${pool.map(t => `<button class="chip-btn" data-action="x-rv-top" data-id="${t.id}">+ ${esc(t.title)}</button>`).join("") || `<p class="muted">Add a few tasks first.</p>`}</div>` : ""}`)}
  ${step(4, `📅 ${next7.length} coming up in the next 7 days`, next7.length ? "Check the load looks right. Too much? Move something now." : "A clear week ahead.", next7.length ? `<ul class="rv-list">${next7.slice(0, 10).map(t => `<li><b>${esc(t.title)}</b> <span class="muted">· ${dayName(t.due_date)}</span></li>`).join("")}</ul>` : "")}
  <div style="text-align:center;margin:18px 0"><button class="btn" data-action="x-rv-finish">${reviewedThisWeek() ? "Done ✓ (update)" : "Finish review"}</button></div>`;
}
function todayExtras() {
  const tp = top3(), dow = new Date().getDay(), out = [];
  if (!reviewedThisWeek() && (dow === 0 || dow === 1)) out.push(`<div class="guide-banner"><span>🧭</span><p><b>Weekly review</b> · close last week and pick your top 3 for this one.</p><button class="btn sm" data-go="review">Start</button></div>`);
  if (tp.length) out.push(`<div class="card top3"><div class="card-h"><h2>⭐ This week's top 3</h2><button class="link" data-go="review">Change</button></div>${tp.map(id => { const t = task(id); return `<button class="top3-row ${E.isDone(t) ? "done" : ""}" data-action="open-task" data-id="${id}"><i>${E.isDone(t) ? "✓" : ""}</i><span>${esc(t.title)}</span></button>`; }).join("")}</div>`);
  const bills = (S.db.bills || []).filter(b => b.active && daysTo(b.next_due) <= Math.max(1, b.remind_days)).sort((a, b) => a.next_due.localeCompare(b.next_due));
  const dates = (S.db.important_dates || []).map(x => ({ x, n: nextOcc(x) })).filter(o => daysTo(o.n) >= 0 && daysTo(o.n) <= 7).sort((a, b) => a.n.localeCompare(b.n));
  if (bills.length || dates.length) out.push(`<div class="card coming"><div class="card-h"><h2>🔔 Coming up</h2></div>${bills.map(b => `<div class="coming-row"><span>${billIcon(b)} <b>${esc(b.name)}</b> <small class="${daysTo(b.next_due) < 0 ? "red" : "muted"}">${daysTo(b.next_due) < 0 ? "overdue" : "due " + inDays(daysTo(b.next_due))} · ${famt(b.amount)}</small></span><button class="btn sm ghost" data-action="x-bill-paid" data-id="${b.id}">Paid ✓</button></div>`).join("")}${dates.map(({ x, n }) => `<button class="coming-row" data-go="dates"><span>${DATE_KINDS[x.kind]?.[0] || "📌"} <b>${esc(x.title)}</b> <small class="muted">${daysTo(n) === 0 ? "today 🎉" : inDays(daysTo(n))}</small></span></button>`).join("")}</div>`);
  return out.join("");
}

/* ---- Meeting notes → tasks ---- */
function mtParse(text) {
  const members = S.db.workspace_members.map(m => ({ id: m.user_id, full: (nameOf(m.user_id) || "").toLowerCase() })).filter(m => m.full && m.full !== "someone");
  const who = name => { const n = name.toLowerCase().replace(/^@/, "").trim(); if (!n) return null; if (["me", "i", "myself"].includes(n)) return me(); return members.find(m => m.full === n || m.full.split(" ")[0] === n || m.full.startsWith(n))?.id || null; };
  return text.split("\n").map(l => l.replace(/^\s*(?:[-*•–·▪︎]|\d+[.)]|\[ ?\])\s*/, "").trim()).filter(l => l && l.length > 2 && !/:\s*$/.test(l)).slice(0, 60).map(l => {
    let assignee = null, rest = l; const m = l.match(/^@?([A-Za-z؀-ۿ][\w؀-ۿ .'-]{0,30}?)\s*[:–—-]\s+(.+)$/);
    if (m && who(m[1])) { assignee = who(m[1]); rest = m[2]; }
    const p = parseQuick(rest); return { on: true, title: p.title || rest, assignee: assignee || (p.assignee_id !== me() ? p.assignee_id : null) || me(), due_date: p.due_date, due_time: p.due_time, priority: p.priority, area: p.area };
  });
}
function vMeeting() {
  const rows = U.mtRows || [], team = S.db.workspace_members.length > 1;
  return `<div class="view-h"><div><h1>📝 Meeting notes → tasks</h1><p>Paste or type the actions from a meeting. Each line becomes a task.</p></div></div>
  <div class="card"><div class="field"><label for="mt-title">Meeting (optional)</label><input class="inp" id="mt-title" maxlength="120" value="${esc(U.mtTitle || "")}" placeholder="e.g. Monday team meeting"></div>
    <div class="field"><label for="mt-notes">Actions, one per line</label><textarea class="inp" id="mt-notes" rows="8" placeholder="${team ? "Sara: send the supplier quote by Thursday&#10;Ali - book the venue tomorrow !high&#10;Update the budget sheet friday" : "Call the bank tomorrow 10am&#10;Send the report by Thursday !high&#10;Book the dentist next week"}">${esc(U.mtText || "")}</textarea>
    <small class="muted">${team ? "Start a line with a teammate's name and a colon or dash to assign it to them (e.g. “Sara: …”). Lines without a name are yours. " : ""}Dates, times and !high are picked up, like in quick add. Headings ending in “:” are skipped.</small></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="x-mt-preview">Preview tasks</button><label class="btn ghost" for="ph-in">📷 From a photo</label><input type="file" id="ph-in" accept="image/*" capture="environment" hidden></div>
    <p class="muted" id="ph-msg" style="font-size:12.5px;margin:8px 0 0">Snap a whiteboard or a handwritten list. The photo is read on this device and isn't uploaded or saved.</p></div>
  ${rows.length ? `<div class="card mt"><div class="card-h"><h2>${rows.filter(r => r.on).length} tasks to create</h2></div>
    ${rows.map((r, i) => `<div class="mt-row ${r.on ? "" : "off"}"><input type="checkbox" data-mt="${i}" ${r.on ? "checked" : ""} aria-label="Include"><div><b>${esc(r.title)}</b><small>${r.due_date ? dueLabel(r) : "no date"} · ${esc(r.priority)}</small></div>${team ? `<select class="inp" data-mt-who="${i}" aria-label="Assign to">${S.db.workspace_members.map(m => `<option value="${m.user_id}" ${m.user_id === r.assignee ? "selected" : ""}>${esc(m.user_id === me() ? "Me" : nameOf(m.user_id))}</option>`).join("")}</select>` : ""}</div>`).join("")}
    ${checkBox("mt-group", "Group them as steps under one task", !!U.mtTitle, "Uses the meeting name as the main task.")}
    <div class="sheet-actions"><button class="btn ghost" data-action="x-mt-clear">Clear</button><button class="btn" data-action="x-mt-create">Create ${rows.filter(r => r.on).length} tasks</button></div></div>` : ""}`;
}

/* ---- Chat polls ---- */
function pollHtml(m) {
  const votes = (S.db.chat_votes || []).filter(v => v.message_id === m.id), mine = votes.find(v => v.user_id === me()), tot = votes.length;
  return `<div class="poll"><div class="poll-q">📊 ${esc(m.body)}</div>${(m.poll.options || []).map((o, i) => { const vs = votes.filter(v => v.option === i); return `<button class="poll-opt ${mine?.option === i ? "on" : ""}" data-action="x-vote" data-id="${m.id}" data-v="${i}"><i style="width:${tot ? vs.length / tot * 100 : 0}%"></i><span>${esc(o)}</span><em>${vs.length || ""}</em></button>`; }).join("")}<small>${tot ? `${tot} vote${tot === 1 ? "" : "s"} · ${votes.map(v => esc(nameOf(v.user_id).split(" ")[0])).join(", ")}` : "Tap an option to vote"}</small></div>`;
}
function pollSheet(room) {
  U.sheet = { type: "poll", room };
  openSheet(`<h2 id="sheet-title">📊 New poll</h2><form data-form="x-poll" data-room="${esc(room || "")}">
    <div class="field"><label for="po-q">Question</label><input class="inp" id="po-q" required maxlength="300" placeholder="e.g. Team lunch: Thursday or Friday?" autofocus></div>
    <div class="field"><span class="lab">Options</span><div id="po-opts">${[1, 2, 3].map(i => `<input class="inp po-opt" maxlength="80" placeholder="Option ${i}${i > 2 ? " (optional)" : ""}" style="margin-bottom:6px">`).join("")}</div><button type="button" class="link" data-action="x-poll-more">+ Add option</button></div>
    <div class="sheet-actions"><button class="btn" type="submit">Post poll</button></div></form>`);
}

/* ---- Fund comments ---- */
const fcOf = id => (S.db.fund_comments || []).filter(c => c.entry_id === id).sort((a, b) => a.created_at.localeCompare(b.created_at));
function fundThread(f, x) {
  const cs = fcOf(x.id), who = uid => fMembers(f).find(m => m.user_id === uid)?.name || nameOf(uid);
  return `<div class="fthread"><h3>💬 Comments${cs.length ? ` (${cs.length})` : ""}</h3>
    ${cs.map(c => `<div class="fc ${c.user_id === me() ? "me" : ""}"><div><b>${esc(who(c.user_id))}</b><small>${timeAgo(c.created_at)}</small>${c.user_id === me() || isFundOwner(f) ? `<button class="link" data-action="x-fc-del" data-id="${c.id}">delete</button>` : ""}</div><p>${esc(c.body)}</p></div>`).join("") || `<p class="muted" style="font-size:13px;margin:0 0 8px">Ask about this entry or add context. The admin, approvers and the person who added it are notified.</p>`}
    <form data-form="x-fcom" data-id="${x.id}" class="fc-send"><label for="fc-body" class="sr">Comment</label><input class="inp" id="fc-body" maxlength="2000" placeholder="Write a comment…" autocomplete="off"><button class="btn" type="submit">Send</button></form></div>`;
}



/* ================= Today: new dashboard pieces ================= */
function todayTiles(nToday, nOver) {
  const tk = dkey(), meets = meetingsOn(tk).filter(m => !m.allDay && m.busy !== "FREE");
  const bills = (S.db.bills || []).filter(b => b.active && daysTo(b.next_due) <= 7), billSum = bills.reduce((n, b) => n + +b.amount, 0);
  const rt = (S.db.routine_items || []).filter(r => !r.archived && r.user_id === me()); let due = 0, got = 0;
  for (let i = 0; i < 7; i++) { const d = addDays(new Date(), -i), k = dkey(d); for (const r of rt) if (!r.days || r.days.includes(d.getDay())) { due++; if (logged(r, k)) got++; } }
  const hp = due ? Math.round(got / due * 100) : 0;
  const tile = (go, bg, col, ic, v, l, sub) => `<button class="tb-tile card" data-go="${go}"><span class="tb-ic" style="background:${bg};color:${col}">${ic}</span><span><b class="num">${v}</b><small>${l}</small>${sub ? `<em>${sub}</em>` : ""}</span></button>`;
  return `<div class="tb-tiles">
    ${tile("tasks", "var(--accent-soft)", "var(--accent)", '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/></svg>', nToday, "Tasks today", nOver ? `${nOver} overdue` : "")}
    ${tile("plan", "color-mix(in srgb,#6D4FD8 14%,var(--surface))", "#6D4FD8", '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>', meets.length, meets.length === 1 ? "Meeting" : "Meetings", "")}
    ${tile("bills", "var(--gold-soft)", "var(--gold)", '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>', bills.length, "Bills this week", bills.length ? mny(billSum) : "")}
    ${tile("routine", "color-mix(in srgb,var(--blue) 14%,var(--surface))", "var(--blue)", '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 20v-6M10 20V8M15 20v-9M20 20V4"/></svg>', rt.length ? hp + "%" : "–", "Habits this week", "")}
  </div>`;
}
function scheduleCard() {
  const tk = dkey(), now = new Date(), nm = now.getHours() * 60 + now.getMinutes(), mine = t => !t.assignee_id || t.assignee_id === me();
  const toMin = s => { const [h, m] = String(s).split(":").map(Number); return h * 60 + (m || 0); };
  const items = [
    ...meetingsOn(tk).filter(m => !m.allDay && m.busy !== "FREE").map(m => ({ at: m.sm, end: m.em, n: m.title || "Meeting", kind: "meet" })),
    ...S.db.tasks.filter(t => t.due_date === tk && t.due_time && mine(t) && !t.parent_id).map(t => ({ at: toMin(fmtTime(t.due_time)), n: t.title, kind: E.isDone(t) ? "done" : "task", id: t.id })),
    ...routineToday().filter(r => r.time_of_day).map(r => ({ at: toMin(fmtTime(r.time_of_day)), n: r.name, kind: logged(r) ? "done" : "rt" }))
  ].sort((a, b) => a.at - b.at).slice(0, 9);
  let nowShown = false; const rows = [];
  for (const x of items) {
    if (!nowShown && x.at > nm) { rows.push(`<div class="tb-now"><i></i><span>NOW ${esc(hm(nm))}</span><b></b></div>`); nowShown = true; }
    const past = (x.end || x.at + 30) < nm || x.kind === "done", soon = !past && x.at > nm && x.at - nm <= 120;
    rows.push(`<${x.id ? `button data-action="open-task" data-id="${x.id}"` : "div"} class="tb-ev k-${x.kind} ${past ? "is-past" : ""}"><span class="tm">${esc(hm(x.at))}</span><span class="bx"><b>${esc(x.n)}</b>${soon ? `<small>in ${x.at - nm >= 60 ? `${Math.floor((x.at - nm) / 60)} h ` : ""}${(x.at - nm) % 60} m</small>` : x.kind === "rt" ? "<small>Routine</small>" : ""}</span></${x.id ? "button" : "div"}>`);
  }
  if (!nowShown && items.length) rows.push(`<div class="tb-now"><i></i><span>NOW ${esc(hm(nm))}</span><b></b></div>`);
  return `<section class="card"><div class="card-h"><h2>Schedule</h2><button class="link" data-go="plan">Planner</button></div>
    ${items.length ? `<div class="tb-sched">${rows.join("")}</div>` : emptyBox("Nothing timed today", "Give a task a time, or connect your calendar in Settings.")}</section>`;
}
const ADMIN_NOTE = /(Access requests|Open Admin|sign-up request|Trial ended:|asks for (a trial extension|permanent access)|Auto-extended|joined with your invite|Trial survey from|Bug from|Idea from|Feedback from)/i;
function updatesCard() {
  const ns = S.db.notifications.filter(n => (!n.workspace_id || S.db.workspaces.some(w => w.id === n.workspace_id)) && !ADMIN_NOTE.test(n.body || "")).slice().sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3);
  const cols = ["#6D4FD8", "#0A7A5B", "#2F67D8", "#C26A12", "#B23A6B"], col = id => cols[[...String(id || "x")].reduce((n, c) => n + c.charCodeAt(0), 0) % cols.length];
  return `<section class="card"><div class="card-h"><h2>Notifications</h2><button class="link" data-go="inbox">View all${unread() ? ` · ${unread()}` : ""}</button></div>
    ${ns.length ? ns.map(n => `<button class="tb-up ${n.read ? "" : "new"}" data-go="inbox"><span class="av" style="background:${n.actor_id ? col(n.actor_id) : "var(--surface-2)"};color:${n.actor_id ? "#fff" : "var(--muted)"}">${n.actor_id ? esc((nameOf(n.actor_id) || "?")[0].toUpperCase()) : "🔔"}</span><span><b>${esc(n.body.replace(/\s+Open .*$/, "").slice(0, 90))}</b><small>${esc(timeAgo(n.created_at))}</small></span></button>`).join("") : emptyBox("All quiet", "Messages, assignments and reminders show up here.")}</section>`;
}
function doneChartCard() {
  const mine = t => !t.assignee_id || t.assignee_id === me(), months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push({ k: dkey(d).slice(0, 7), l: d.toLocaleDateString("en-GB", { month: "short" }), n: 0 }); }
  for (const t of S.db.tasks) if (t.completed_at && mine(t)) { const m = months.find(x => x.k === dkey(new Date(t.completed_at)).slice(0, 7)); if (m) m.n++; }
  const max = Math.max(1, ...months.map(m => m.n)), best = months.reduce((a, b) => b.n > a.n ? b : a, months[0]);
  return `<section class="card"><div class="card-h"><h2>Tasks completed</h2><span class="sub">6 months</span></div>
    <div class="tb-chart">${months.map((m, i) => `<div title="${m.n} done in ${m.l}"><small class="num">${m.n || ""}</small><i class="${m === best && m.n ? "best" : i === 5 ? "cur" : ""}" style="height:${Math.max(6, Math.round(m.n / max * 110))}px"></i><span>${m.l}</span></div>`).join("")}</div></section>`;
}
function habitGridCard() {
  const rt = (S.db.routine_items || []).filter(r => !r.archived && r.user_id === me()).slice(0, 5), days = [];
  for (let i = 6; i >= 0; i--) days.push(addDays(new Date(), -i));
  if (!rt.length) return `<section class="card"><div class="card-h"><h2>Habits</h2></div>${emptyBox("No habits yet", "Add a few in Routine and watch the week fill up.")}<button class="btn sm ghost" data-go="routine">Open Routine</button></section>`;
  let due = 0, got = 0;
  const cell = (r, d) => { const k = dkey(d), sched = !r.days || r.days.includes(d.getDay()), on = logged(r, k), today = k === dkey(); if (sched) { due++; if (on) got++; } return `<i class="${on ? "on" : !sched ? "off" : today ? "td" : ""}" title="${esc(r.name)} · ${d.toLocaleDateString("en-GB", { weekday: "short" })}"></i>`; };
  const rows = rt.map(r => `<span class="hn">${esc(r.name)}</span>${days.map(d => cell(r, d)).join("")}`).join("");
  return `<section class="card"><div class="card-h"><h2>Habits</h2><span class="sub">${due ? Math.round(got / due * 100) : 0}% this week</span></div>
    <div class="tb-habits"><span></span>${days.map(d => `<small>${d.toLocaleDateString("en-GB", { weekday: "narrow" })}</small>`).join("")}${rows}</div></section>`;
}
function comingUpCard() {
  const out = [];
  for (const b of S.db.bills || []) if (b.active) { const d = daysTo(b.next_due); if (d >= -3 && d <= 30) out.push({ k: b.next_due, d, t: b.name, s: `${mny(+b.amount)} · ${d < 0 ? "overdue" : d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`}`, c: "gold", go: "bills" }); }
  for (const x of S.db.important_dates || []) { const n = nextOcc(x), d = daysTo(n); if (d >= 0 && d <= 30) out.push({ k: n, d, t: x.title, s: d === 0 ? "Today" : `in ${d} day${d === 1 ? "" : "s"}`, c: "blue", go: "dates" }); }
  for (const t of S.db.trips || []) { const d = daysTo(t.start_day); if (d >= 0 && d <= 90) out.push({ k: t.start_day, d, t: t.data?.plan?.title || `Trip to ${t.place}`, s: `${d} day${d === 1 ? "" : "s"} to go`, c: "accent", go: "trip" }); }
  out.sort((a, b) => a.k.localeCompare(b.k));
  return `<section class="card"><div class="card-h"><h2>Coming up</h2></div>
    ${out.length ? out.slice(0, 4).map(o => `<button class="tb-cu" data-go="${o.go}"><span class="dd ${o.c}"><small>${esc(parseKey(o.k).toLocaleDateString("en-GB", { month: "short" }).toUpperCase())}</small><b>${parseKey(o.k).getDate()}</b></span><span><b>${esc(o.t)}</b><small>${esc(o.s)}</small></span></button>`).join("") : emptyBox("Nothing in the next month", "Bills, birthdays and trips will show here.")}</section>`;
}

/* ================= Growth & admin tools: streaks, tour, feedback, survey, invites, announcements ================= */
function streakDays() {
  const days = new Set(), mine = t => t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  for (const t of S.db.tasks || []) if (t.completed_at && mine(t)) days.add(dkey(new Date(t.completed_at)));
  for (const l of S.db.routine_logs || []) if (!l.user_id || l.user_id === me()) days.add(l.day);
  const d = new Date(); let n = 0;
  if (!days.has(dkey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dkey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function streakChip() {
  const n = streakDays(); if (n < 2) return "";
  const marks = [3, 7, 14, 30, 60, 100, 365];
  if (marks.includes(n) && lsGet("tb.streakToast") !== `${dkey()}:${n}`) { lsSet("tb.streakToast", `${dkey()}:${n}`); setTimeout(() => toast(`🔥 ${n}-day streak! Keep it going.`), 900); }
  return `<span class="streak" title="Days in a row you finished at least one task or routine">🔥 ${n}-day streak</span>`;
}
/* ================= Animated product tour: spotlight + pointer across the real screens ================= */
const TOUR = [
  { ic: "👋", t: "Welcome to TaskerBay", b: "Your day, tasks, planner, health, money, notes and team in one calm place. This tour takes about a minute. Sit back, or press <b>→</b> to go faster.", intro: true },
  { go: "today", sel: ".ap-hello", ic: "☀️", t: "Your day at a glance", b: "A live clock, what's left for today, how much of the day has passed and your water so far." },
  { go: "today", sel: ".ap-qc", ic: "⚡", t: "Capture anything in plain words", b: "Type or say it the way you think. “Call the bank tomorrow 10am” becomes a task with the date, time and reminder set.", demo: "type" },
  { go: "today", sel: ".ws-card, .ap-next", ic: "📆", t: "Your week, in rings", b: "Each day fills up as you finish tasks and habits. Tap a day to open it in the Planner." },
  { go: "today", sel: ".ap-kaiT", ic: "🎙️", t: "Meet KAI, your assistant", b: "Ask “what's pending this week?” or say “remind me to send payroll Friday 3pm”. KAI answers out loud and does it for you.", tap: true },
  { go: "plan", sel: ".pl-cols, .weekstrip", ic: "🗓️", t: "Plan the week", b: "Drag tasks between days, see your timeline with a live NOW line, and let AI plan your day around meetings and deadlines." },
  { go: "tasks", sel: "form.qa", ic: "✅", t: "Tasks that understand you", b: "Shortcuts like <b>fri 3pm #work !high</b>, bulk add from a pasted list, steps, updates and recurring tasks." },
  { go: "tasks", sel: ".wv-side, .filters, .chips", ic: "📊", t: "Always know where you stand", b: "Filters for today, overdue and upcoming, plus your progress, open tasks by area and what's coming next." },
  { go: "routine", sel: ".view-h + *, .card", ic: "🔁", t: "Habits & routine", b: "Build daily habits, keep a streak, and journal your mood and wins." },
  { go: "health", sel: ".h-water, .h-form", ic: "💧", t: "Health, made gentle", b: "Water split into small sips across your day with quiet reminders, plus your calories, protein and BMI." },
  { go: "health", sel: ".hp-card, .h-meals", ic: "🍽️", t: "A 30-day menu that's yours", b: "Pick cuisines down to the region (Kerala, Hyderabadi, Emirati…), set a budget, exclude what you can't eat and favour what you love." },
  { go: "money", sel: ".view-h + *, .card", ic: "💰", t: "Money without the stress", b: "Track spending, bills with reminders, savings goals and split costs with friends." },
  { go: "mynotes", sel: ".note-bar, .view-h", ic: "📝", t: "Notes & checklists", b: "Quick notes with tick boxes, tags, colours and pins. Turn any note into a task in one tap." },
  { go: "today", sel: ".toptabs, .rail, .tabbar", ic: "🧭", t: "Your menu, your way", b: "Everything is one tap away. Reorder or hide sections in <b>Settings → Customise menu</b>." },
  { go: "settings", sel: "#look-card", ic: "🎨", t: "Make it yours", b: "Fourteen designs including Studio, accent colours, text size and effects. Your look syncs to every device." },
  { ic: "🎉", t: "You're all set!", b: "That's TaskerBay. Start by capturing one thing on your mind. You can replay this tour any time from Settings.", outro: true }];
const tourReduce = () => matchMedia("(prefers-reduced-motion: reduce)").matches || look().fx === "off";
let TR = null;
function tourShow(i = 0) { if (i >= TOUR.length) return tourEnd(true); if (!TR) tourOpen(); tourStep(i); }
function tourOpen() {
  TR = { i: 0, auto: false, back: U.view, timer: null, typer: null };
  const el = document.createElement("div"); el.id = "tour"; el.className = "tr" + (tourReduce() ? " still" : "");
  el.innerHTML = `<div class="tr-block"></div><div class="tr-spot"></div><div class="tr-ptr"><i></i></div>
    <div class="tr-card" role="dialog" aria-modal="true" aria-live="polite" aria-labelledby="tr-h"><div class="tr-prog"><i></i></div>
      <div class="tr-top"><span class="tr-ic"></span><span class="tr-n"></span><button class="tr-x" aria-label="Close tour">✕</button></div>
      <h2 id="tr-h"></h2><p class="tr-b"></p>
      <div class="tr-bar"><button class="tr-auto" aria-pressed="false" title="Auto-play">▶ Auto-play</button><span class="grow"></span><button class="btn ghost sm tr-prev">Back</button><button class="btn sm tr-next">Next</button></div></div>`;
  document.body.appendChild(el);
  $(".tr-x", el).onclick = () => tourEnd(false); $(".tr-prev", el).onclick = () => tourStep(TR.i - 1); $(".tr-next", el).onclick = () => tourStep(TR.i + 1);
  $(".tr-auto", el).onclick = () => { TR.auto = !TR.auto; $(".tr-auto", el).setAttribute("aria-pressed", TR.auto); $(".tr-auto", el).textContent = TR.auto ? "❚❚ Pause" : "▶ Auto-play"; tourTimer(); };
  TR.key = e => { if (!TR) return; if (e.key === "Escape") tourEnd(false); else if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); tourStep(TR.i + 1); } else if (e.key === "ArrowLeft") tourStep(TR.i - 1); };
  TR.re = () => TR && tourPlace(false);
  addEventListener("keydown", TR.key, true); addEventListener("resize", TR.re); addEventListener("scroll", TR.re, true);
  requestAnimationFrame(() => el.classList.add("on"));
}
function tourEnd(done) {
  if (!TR) return; clearTimeout(TR.timer); clearInterval(TR.typer); lsSet("tb.tourDone", true);
  removeEventListener("keydown", TR.key, true); removeEventListener("resize", TR.re); removeEventListener("scroll", TR.re, true);
  const qc = $("#qc-in"); if (qc && qc.dataset.tourTyped) { qc.value = ""; delete qc.dataset.tourTyped; }
  const el = $("#tour"); const back = TR.back; TR = null;
  if (el) { el.classList.remove("on"); setTimeout(() => el.remove(), 350); }
  if (done) { go("today"); setTimeout(() => { burstConfetti?.(); toast("Welcome aboard! Try capturing your first task. ✨"); }, 350); } else if (back && back !== U.view) go(back);
}
const burstConfetti = () => { if (tourReduce()) return; const c = document.createElement("div"); c.className = "tr-conf"; const cols = ["#E8833A", "#7E9C6A", "#D9708C", "#4C7BD9", "#F2B45A", "#17161B"];
  c.innerHTML = [...Array(70)].map(() => `<i style="left:${Math.random() * 100}%;background:${cols[Math.floor(Math.random() * cols.length)]};animation-delay:${Math.random() * .4}s;animation-duration:${1.6 + Math.random() * 1.4}s;transform:rotate(${Math.random() * 360}deg)"></i>`).join(""); document.body.appendChild(c); setTimeout(() => c.remove(), 3600); };
function tourTimer() { if (!TR) return; clearTimeout(TR.timer); const pb = $(".tr-prog i"); if (pb) { pb.style.transition = "none"; pb.style.width = "0"; }
  if (!TR.auto) return; const ms = TOUR[TR.i]?.demo ? 7500 : 6000; requestAnimationFrame(() => requestAnimationFrame(() => { if (pb) { pb.style.transition = `width ${ms}ms linear`; pb.style.width = "100%"; } }));
  TR.timer = setTimeout(() => tourStep(TR.i + 1), ms); }
async function tourStep(i) {
  if (!TR) return; if (i < 0) i = 0; if (i >= TOUR.length) return tourEnd(true);
  clearTimeout(TR.timer); clearInterval(TR.typer); TR.i = i; const st = TOUR[i], el = $("#tour");
  const qc = $("#qc-in"); if (qc && qc.dataset.tourTyped && st.demo !== "type") { qc.value = ""; delete qc.dataset.tourTyped; }
  el.classList.add("moving");
  if (st.go && U.view !== st.go) { go(st.go); await new Promise(r => setTimeout(r, 420)); }
  let tg = null; if (st.sel) for (const sel of st.sel.split(",")) { const c = [...document.querySelectorAll(sel.trim())].find(x => x.offsetParent && x.getBoundingClientRect().width > 0 && !x.closest("#tour")); if (c) { tg = c; break; } }
  if (tg) { const r = tg.getBoundingClientRect(), lim = innerWidth < 640 ? innerHeight - 290 : innerHeight - 40; if (r.top < 70 || r.bottom > lim) {
    if (innerWidth < 640 && r.height < innerHeight - 320) { tg.style.scrollMarginTop = "90px"; tg.scrollIntoView({ behavior: tourReduce() ? "auto" : "smooth", block: "start" }); await new Promise(r2 => setTimeout(r2, tourReduce() ? 30 : 420)); } else { tg.scrollIntoView({ behavior: tourReduce() ? "auto" : "smooth", block: r.height > innerHeight * .6 ? "start" : "center" }); await new Promise(r2 => setTimeout(r2, tourReduce() ? 30 : 420)); } } }
  if (!TR || TR.i !== i) return;
  TR.tg = tg; const card = $(".tr-card", el);
  card.classList.remove("show"); void card.offsetWidth;
  $(".tr-ic", el).textContent = st.ic; $(".tr-n", el).textContent = st.intro || st.outro ? "" : `${i} of ${TOUR.length - 2}`;
  $("#tr-h").innerHTML = st.t; $(".tr-b", el).innerHTML = st.b;
  $(".tr-prev", el).style.visibility = i ? "visible" : "hidden"; $(".tr-next", el).textContent = st.intro ? "Start the tour →" : st.outro ? "Let's go" : "Next";
  el.classList.toggle("center", !tg); el.classList.toggle("intro", !!st.intro || !!st.outro);
  tourPlace(true); el.classList.remove("moving"); card.classList.add("show");
  if (tg && !tourReduce()) { const ptr = $(".tr-ptr", el); ptr.classList.remove("tap"); void ptr.offsetWidth; setTimeout(() => ptr.classList.add("tap"), 650); }
  if (st.demo === "type") { const q = $("#qc-in"); if (q) { const txt = "Call the bank tomorrow 10am"; q.value = ""; q.dataset.tourTyped = "1"; let k = 0; TR.typer = setInterval(() => { if (!TR) return; q.value = txt.slice(0, ++k); if (k >= txt.length) clearInterval(TR.typer); }, tourReduce() ? 1 : 70); } }
  if (st.outro) burstConfetti();
  $(".tr-next", el).focus({ preventScroll: true }); tourTimer();
}
function tourPlace(anim) {
  const el = $("#tour"); if (!el || !TR) return; const tg = TR.tg, spot = $(".tr-spot", el), card = $(".tr-card", el), ptr = $(".tr-ptr", el);
  const mob = innerWidth < 640;
  if (!tg || !document.body.contains(tg)) { card.classList.remove("dock"); spot.style.cssText = `top:${innerHeight / 2}px;left:${innerWidth / 2}px;width:0;height:0`; ptr.style.opacity = 0; card.style.cssText = ""; return; }
  const r = tg.getBoundingClientRect(), pad = 10, top = Math.max(6, r.top - pad), left = Math.max(6, r.left - pad), w = Math.min(innerWidth - left - 6, r.width + pad * 2), h = Math.min(innerHeight - top - 6, r.height + pad * 2);
  const rad = parseFloat(getComputedStyle(tg).borderRadius) || 16;
  spot.style.cssText = `top:${top}px;left:${left}px;width:${w}px;height:${h}px;border-radius:${Math.min(rad + 6, 40)}px`;
  const px = Math.min(innerWidth - 30, left + Math.min(w * .72, w - 24)), py = Math.min(innerHeight - 30, top + Math.min(h * .6, h - 20));
  ptr.style.opacity = 1; ptr.style.transform = `translate(${px}px,${py}px)`;
  if (mob) { card.style.cssText = ""; card.classList.add("dock"); return; } card.classList.remove("dock");
  const cw = Math.min(380, innerWidth - 32), ch = card.offsetHeight || 220, gap = 18;
  let cx, cy;
  if (innerHeight - (top + h) > ch + gap + 10) { cy = top + h + gap; cx = left + w / 2 - cw / 2; }
  else if (top > ch + gap + 10) { cy = top - ch - gap; cx = left + w / 2 - cw / 2; }
  else if (innerWidth - (left + w) > cw + gap + 10) { cx = left + w + gap; cy = top + h / 2 - ch / 2; }
  else if (left > cw + gap + 10) { cx = left - cw - gap; cy = top + h / 2 - ch / 2; }
  else { cx = innerWidth / 2 - cw / 2; cy = innerHeight - ch - 24; }
  cx = Math.max(16, Math.min(innerWidth - cw - 16, cx)); cy = Math.max(16, Math.min(innerHeight - ch - 16, cy));
  card.style.cssText = `width:${cw}px;transform:translate(${cx}px,${cy}px)`;
}
function maybeTour() {
  if (U.tourChecked) return; U.tourChecked = true;
  if (lsGet("tb.tourDone") || S.mode === "demo") return;
  // people who already use the app don't need it
  if ((S.db.tasks || []).filter(t => t.created_by === me()).length > 5) { lsSet("tb.tourDone", true); return; }
  setTimeout(() => { if (!$(".sheet.open, .sheet-wrap.open")) tourShow(0); }, 1200);
}
function feedbackCard() {
  return `<div class="card"><div class="card-h"><h2>💬 Send feedback</h2></div>
    <p class="muted" style="margin:-4px 0 10px;font-size:14px">Found a bug or have an idea? It goes straight to the owner.</p>
    <form data-form="x-fb"><div class="seg fb-kind" style="margin-bottom:10px"><button type="button" class="on" data-fbk="idea">💡 Idea</button><button type="button" data-fbk="bug">🐞 Bug</button><button type="button" data-fbk="other">💬 Other</button></div>
    <textarea class="inp" id="fb-msg" rows="3" maxlength="2000" placeholder="What's on your mind?" required></textarea>
    <button class="btn" type="submit" style="margin-top:10px">Send</button></form></div>`;
}
const SURVEY_OPTS = ["Tasks", "Planner", "KAI voice", "Money", "Chat", "Routines", "Notes", "Funds"];
function surveyHTML() {
  return `<div id="survey" class="survey"><h3>Quick question <span class="muted" style="font-weight:400">(optional)</span></h3>
    <p class="muted" style="margin:0 0 6px;font-size:13px">What did you use most?</p>
    <div class="chips-pick">${SURVEY_OPTS.map(o => `<button type="button" class="chip" data-sv="${o}">${o}</button>`).join("")}</div>
    <input class="inp" id="sv-miss" maxlength="500" placeholder="What was missing?" style="margin:10px 0">
    <p class="muted" style="margin:0 0 6px;font-size:13px">Would you keep using TaskerBay?</p>
    <div class="seg" id="sv-keep"><button type="button" data-k="Yes">Yes</button><button type="button" data-k="Maybe">Maybe</button><button type="button" data-k="No">No</button></div>
    <button class="btn ghost" id="sv-send" style="margin-top:10px;width:100%">Send answers</button></div>`;
}
function wireSurvey() {
  const box = $("#survey"); if (!box) return;
  api.rpc("my_survey_done").then(d => { if (d) box.innerHTML = `<p class="muted" style="margin:0">📝 Thanks for your answers.</p>`; }).catch(() => {});
  box.querySelectorAll("[data-sv]").forEach(b => b.onclick = () => b.classList.toggle("on"));
  box.querySelectorAll("#sv-keep [data-k]").forEach(b => b.onclick = () => { box.querySelectorAll("#sv-keep [data-k]").forEach(x => x.classList.remove("on")); b.classList.add("on"); });
  $("#sv-send").onclick = async () => {
    const used = [...box.querySelectorAll("[data-sv].on")].map(b => b.dataset.sv).join(", "), missing = $("#sv-miss").value.trim(), keep = box.querySelector("#sv-keep .on")?.dataset.k || "";
    if (!used && !missing && !keep) { toast("Pick at least one answer."); return; }
    try { await api.rpc("send_feedback", { kind: "survey", message: missing, data: { used, missing, keep } }); box.innerHTML = `<p class="muted" style="margin:0">📝 Thanks, the owner has your answers.</p>`; } catch (e) { toast(e.message); }
  };
}
/* admin extras */
const loadOnce = (k, fn) => { if (U[k] === undefined) { U[k] = null; fn().then(r => { U[k] = r ?? []; render(); }, e => { U[k] = { err: e.message }; render(); }); } };
const sparkOf = id => { const t = Array.isArray(U.trend) ? U.trend.find(x => x.id === id) : null; if (!t?.w) return ""; return `<span class="spark" title="Days active per week, last 4 weeks: ${t.w.join(", ")}">${t.w.map(n => `<i style="height:${Math.max(2, Math.round(n / 7 * 18))}px" class="${n ? "" : "z"}"></i>`).join("")}</span>`; };
const inviteURL = c => `${location.origin}${location.pathname}#invite=${c}`;
function adminExtras() {
  loadOnce("flags", () => api.rpc("admin_flags")); loadOnce("inv", () => api.rpc("list_invites")); loadOnce("fb", () => api.rpc("admin_feedback"));
  const F = U.flags && !U.flags.err ? U.flags : null, inv = Array.isArray(U.inv) ? U.inv : [], fb = Array.isArray(U.fb) ? U.fb : [];
  const now = new Date(), live = i => !i.revoked && i.uses < i.max_uses && (!i.expires_at || new Date(i.expires_at) > now);
  const fbIc = k => ({ bug: "🐞", idea: "💡", survey: "📝", other: "💬" })[k] || "💬";
  return `<div class="grid g-2" style="margin-top:14px">
  <div class="card"><div class="card-h"><h2>🔗 Invite links</h2></div>
    <p class="muted" style="margin:-4px 0 10px;font-size:14px">People who join with an invite link are approved straight away and get their activation email. Everyone else waits for you to approve them.</p>
    <form data-form="x-inv" class="inv-form"><div class="field"><label for="inv-days">Access</label><select class="inp" id="inv-days"><option value="7">7-day trial</option><option value="14" selected>14-day trial</option><option value="30">30-day trial</option><option value="">Permanent</option></select></div>
      <div class="field"><label for="inv-uses">Can be used</label><select class="inp" id="inv-uses"><option value="1">Once</option><option value="5">5 times</option><option value="10">10 times</option><option value="50">50 times</option></select></div>
      <div class="field" style="grid-column:1/-1"><label for="inv-label">Label (optional)</label><input class="inp" id="inv-label" maxlength="80" placeholder="e.g. HR team"></div>
      <button class="btn" type="submit" style="grid-column:1/-1">Create link</button></form>
    ${U.newInv ? `<div class="inv-new"><code>${esc(inviteURL(U.newInv))}</code><div style="display:flex;gap:8px;margin-top:8px"><button class="btn sm" data-action="x-inv-copy" data-v="${esc(U.newInv)}">Copy</button>${navigator.share ? `<button class="btn ghost sm" data-action="x-inv-share" data-v="${esc(U.newInv)}">Share</button>` : ""}</div><p class="muted" style="font-size:12px;margin:6px 0 0">Link valid for 14 days.</p></div>` : ""}
    ${U.inv?.err ? `<p class="muted">${esc(U.inv.err)}</p>` : inv.length ? `<div class="inv-list">${inv.slice(0, 12).map(i => `<div class="inv-row ${live(i) ? "" : "off"}"><div><b>${esc(i.label || i.code)}</b><small>${i.days ? i.days + "-day trial" : "Permanent"} · used ${i.uses}/${i.max_uses}${i.revoked ? " · revoked" : !live(i) ? (i.uses >= i.max_uses ? " · used up" : " · expired") : " · until " + esc(fmtWhen(i.expires_at).split(",")[0])}</small></div>${live(i) ? `<button class="btn ghost sm" data-action="x-inv-copy" data-v="${esc(i.code)}">Copy</button><button class="link red" data-action="x-inv-revoke" data-id="${i.id}">Revoke</button>` : ""}</div>`).join("")}</div>` : ""}
  </div>
  <div class="card"><div class="card-h"><h2>📣 Announcement</h2></div>
    <p class="muted" style="margin:-4px 0 10px;font-size:14px">Tell everyone with access about something new. They get an app notification${" "}and, if ticked, an email.</p>
    <form data-form="x-ann"><div class="field"><label for="ann-t">Title</label><input class="inp" id="ann-t" maxlength="120" placeholder="e.g. New: talk to KAI" required></div>
      <div class="field"><label for="ann-b">Message</label><textarea class="inp" id="ann-b" rows="3" maxlength="3000" placeholder="A line or two about what's new"></textarea></div>
      <label class="chk"><input type="checkbox" id="ann-mail" checked> Also send by email</label>
      <button class="btn" type="submit" style="margin-top:10px">Send to everyone</button></form>
  </div>
  <div class="card"><div class="card-h"><h2>🎁 Auto-extend active users</h2></div>
    <p class="muted" style="margin:-4px 0 10px;font-size:14px">When a trial is 1 day from ending and the person's usage is 60% or more, add 7 days once, email them and tell you.</p>
    ${F ? `<button class="btn ${F.auto_extend ? "" : "ghost"}" data-action="x-autoext" data-v="${F.auto_extend ? "0" : "1"}">${F.auto_extend ? "✅ On · tap to turn off" : "Off · tap to turn on"}</button>` : `<p class="muted">${U.flags?.err ? esc(U.flags.err) : "Loading…"}</p>`}
    <p class="muted" style="font-size:12.5px;margin:12px 0 0">Also automatic: a friendly “here's what's waiting” email to anyone who hasn't opened the app for 3 days (at most once a week), and your weekly report every Monday at 9 AM.</p>
  </div>
  <div class="card"><div class="card-h"><h2>💬 Feedback</h2>${fb.filter(f => f.status === "new").length ? `<span class="badge-n">${fb.filter(f => f.status === "new").length}</span>` : ""}</div>
    ${U.fb?.err ? `<p class="muted">${esc(U.fb.err)}</p>` : !fb.length ? `<p class="muted" style="margin:0;font-size:14px">Nothing yet. Ideas, bugs and trial-survey answers from users show up here.</p>` : `<div class="fb-list">${fb.slice(0, 30).map(f => `<div class="fb-row ${f.status}"><div class="fb-ic">${fbIc(f.kind)}</div><div class="grow"><b>${esc(f.who)}</b> <small class="muted">${esc(timeAgo(f.created_at))}</small>
      ${f.message ? `<p>${esc(f.message)}</p>` : ""}${f.kind === "survey" ? `<p class="muted" style="font-size:13px">Used most: ${esc(f.data?.used || "–")} · Keep using: ${esc(f.data?.keep || "–")}${f.data?.missing ? `<br>Missing: ${esc(f.data.missing)}` : ""}</p>` : ""}</div>
      ${f.status !== "done" ? `<button class="btn ghost sm" data-action="x-fb-done" data-id="${f.id}">Done</button>` : `<span class="chip">Done</span>`}</div>`).join("")}</div>`}
  </div></div>`;
}


/* ================= Exciting set: spend alerts, energy picks, meeting pop-ups, challenges, trip planner, photo → tasks ================= */
function budgetAlerts() {
  const mk = dkey().slice(0, 7), { byCat } = monthData(mk), dim = new Date(+mk.slice(0, 4), +mk.slice(5, 7), 0).getDate(), left = dim - new Date().getDate();
  return (S.db.budgets || []).filter(b => +b.amount > 0).map(b => { const spent = byCat[b.category] || 0; return { cat: b.category, spent, amt: +b.amount, pct: Math.round(spent / +b.amount * 100), left }; })
    .filter(x => x.pct >= 80).sort((a, b) => b.pct - a.pct);
}
const budgetSay = () => budgetAlerts().slice(0, 3).map(x => x.pct >= 100 ? `Heads up: you're over your ${x.cat} budget, at ${x.pct} percent.` : `You've used ${x.pct} percent of your ${x.cat} budget with ${x.left} day${x.left === 1 ? "" : "s"} left this month.`).join(" ");
function spendBanner() {
  const a = budgetAlerts(); if (!a.length) return "";
  return `<div class="spend-alert ${a[0].pct >= 100 ? "over" : ""}"><span>💸</span><p>${a.slice(0, 2).map(x => `<b>${esc(CATS[x.cat]?.[0] || "")} ${esc(x.cat)}</b> ${x.pct >= 100 ? `over budget (${x.pct}%)` : `${x.pct}% used · ${x.left} day${x.left === 1 ? "" : "s"} left`}`).join("<br>")}</p><button class="btn ghost sm" data-go="money">See</button></div>`;
}
function energyTips(m) {
  if (m == null) return "";
  const today = dkey(), soon = dkey(addDays(new Date(), 3));
  const open = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && (t.assignee_id === me() || (!t.assignee_id && t.created_by === me())) && (!t.due_date || t.due_date <= soon));
  const pr = { High: 0, Medium: 1, Low: 2 }, byDue = (a, b) => (a.due_date || "9").localeCompare(b.due_date || "9");
  let head, pick;
  if (m <= 1) { head = "Low energy? Start with quick wins:"; pick = open.filter(t => t.energy === "quick" || (t.estimate_min && t.estimate_min <= 20) || t.priority === "Low").sort(byDue); if (!pick.length) pick = open.slice().sort((a, b) => (a.estimate_min || 30) - (b.estimate_min || 30)); }
  else if (m >= 3) { head = "Good energy! Tackle the big ones:"; pick = open.filter(t => t.energy === "deep" || t.priority === "High").sort((a, b) => pr[a.priority] - pr[b.priority] || byDue(a, b)); if (!pick.length) pick = open.slice().sort(byDue); }
  else { head = "Steady day. Clear what's due first:"; pick = open.filter(t => t.due_date && t.due_date <= today).sort(byDue); if (!pick.length) pick = open.slice().sort(byDue); }
  if (!pick.length) return `<p class="energy-tip muted">Nothing urgent on your list. Enjoy the day ✨</p>`;
  return `<div class="energy-tip"><b>${head}</b>${pick.slice(0, 3).map(t => `<button class="et-item" data-action="open-task" data-id="${t.id}">${esc(t.title)}</button>`).join("")}</div>`;
}
/* meeting pop-ups: 5 minutes before, and a nudge to capture actions after */
const meetSeen = new Set();
function meetTick() {
  if (!S.ready || document.hidden) return;
  const today = dkey(), d = new Date(), nm = d.getHours() * 60 + d.getMinutes();
  for (const m of meetingsOn(today)) {
    if (m.allDay || m.busy === "FREE") continue;
    const k1 = `${m.id}|${today}|pre`, k2 = `${m.id}|${today}|post`;
    if (m.sm - nm <= 5 && m.sm - nm >= 0 && !meetSeen.has(k1) && !lsGet("tb.mt." + k1)) { meetSeen.add(k1); lsSet("tb.mt." + k1, 1); meetPop(m, "pre"); return; }
    if (nm - m.em >= 0 && nm - m.em <= 30 && !meetSeen.has(k2) && !lsGet("tb.mt." + k2)) { meetSeen.add(k2); lsSet("tb.mt." + k2, 1); meetPop(m, "post"); return; }
  }
}
function meetPop(m, when) {
  $("#meet-pop")?.remove();
  const el = document.createElement("div"); el.id = "meet-pop"; el.className = "meet-pop"; el.setAttribute("role", "status");
  el.innerHTML = when === "pre" ? `<span>⏰</span><p><b>${esc(m.title || "Meeting")}</b> starts in ${Math.max(0, m.sm - (new Date().getHours() * 60 + new Date().getMinutes()))} min${m.location ? ` · ${esc(m.location)}` : ""}</p><button class="btn sm" id="mp-go">📝 Notes</button><button class="mp-x" aria-label="Close">✕</button>`
    : `<span>📝</span><p>How did <b>${esc(m.title || "the meeting")}</b> go? Add the actions while they're fresh.</p><button class="btn sm" id="mp-go">Add actions</button><button class="mp-x" aria-label="Close">✕</button>`;
  document.body.appendChild(el); try { buzz(20); } catch {}
  el.querySelector(".mp-x").onclick = () => el.remove();
  $("#mp-go").onclick = () => { el.remove(); U.mtTitle = m.title || ""; go("meeting"); };
  setTimeout(() => el.remove(), when === "pre" ? 6 * 60e3 : 20 * 60e3);
}
setInterval(meetTick, 30e3);
/* challenges with friends */
const chEnd = c => dkey(addDays(parseKey(c.start_day), c.days - 1));
const chMine = c => (S.db.challenge_members || []).some(m => m.challenge_id === c.id && m.user_id === me());
const chDays = (c, uid) => (S.db.challenge_checkins || []).filter(x => x.challenge_id === c.id && x.user_id === uid);
function chStreak(c, uid) { const set = new Set(chDays(c, uid).map(x => x.day)); const d = new Date(); let n = 0; if (!set.has(dkey(d))) d.setDate(d.getDate() - 1); while (set.has(dkey(d))) { n++; d.setDate(d.getDate() - 1); } return n; }
function challengesCard() {
  const today = dkey(), all = (S.db.challenges || []).filter(c => chEnd(c) >= dkey(addDays(new Date(), -7))).sort((a, b) => a.start_day.localeCompare(b.start_day));
  const row = c => {
    const ended = chEnd(c) < today, started = c.start_day <= today, dayN = Math.min(c.days, Math.round((parseKey(today) - parseKey(c.start_day)) / 864e5) + 1);
    const mem = (S.db.challenge_members || []).filter(m => m.challenge_id === c.id), mine = chMine(c), doneToday = chDays(c, me()).some(x => x.day === today);
    const board = mem.map(m => ({ uid: m.user_id, n: chDays(c, m.user_id).length, s: chStreak(c, m.user_id) })).sort((a, b) => b.n - a.n || b.s - a.s);
    return `<div class="ch-row"><div class="ch-top"><span class="ch-em">${esc(c.emoji)}</span><div class="grow"><b>${esc(c.title)}</b><small>${ended ? "Finished" : started ? `Day ${dayN} of ${c.days}` : `Starts ${esc(parseKey(c.start_day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))}`} · ${mem.length} ${mem.length === 1 ? "person" : "people"}</small></div>
      ${!mine && !ended ? `<button class="btn sm" data-action="x-ch-join" data-id="${c.id}">Join</button>` : mine && started && !ended ? `<button class="btn sm ${doneToday ? "" : "ghost"}" data-action="x-ch-check" data-id="${c.id}">${doneToday ? "✅ Done today" : "Mark today"}</button>` : ""}</div>
      ${board.length ? `<div class="ch-board">${board.slice(0, 6).map((b, i) => `<span class="${b.uid === me() ? "me" : ""}">${i === 0 && b.n ? "🥇 " : ""}${esc(b.uid === me() ? "You" : nameOf(b.uid).split(" ")[0])} <b>${b.n}/${c.days}</b>${b.s > 1 ? ` · 🔥${b.s}` : ""}</span>`).join("")}</div>` : ""}
      ${c.created_by === me() ? `<button class="link red ch-del" data-action="x-ch-del" data-id="${c.id}">Delete</button>` : mine && !ended ? `<button class="link ch-del" data-action="x-ch-leave" data-id="${c.id}">Leave</button>` : ""}</div>`;
  };
  return `<div class="card mt"><div class="card-h"><h2>🏆 Challenges</h2><button class="link" data-action="x-ch-new">+ New</button></div>
    ${all.length ? all.map(row).join("") : `<p class="muted" style="margin:0;font-size:14px">Start a 7 or 30-day challenge (walk daily, no sugar, read 10 pages) and ${isTeam() ? "everyone in this workspace can join. You'll see each other's progress." : "invite people to this workspace to do it together."}</p>`}</div>`;
}
const CH_EMOJI = ["🏃", "💧", "📚", "🧘", "🥗", "🚭", "💪", "🌅", "🏆"];
function chSheet() {
  U.sheet = { type: "ch" };
  openSheet(`<h2 id="sheet-title">🏆 New challenge</h2><form data-form="x-ch">
    <div class="field"><label for="ch-t">What's the challenge?</label><input class="inp" id="ch-t" maxlength="80" required placeholder="e.g. Walk 8,000 steps a day"></div>
    <div class="field"><span class="lab">Icon</span><div class="ch-emojis">${CH_EMOJI.map((e, i) => `<button type="button" class="pick ${i === 0 ? "on" : ""}" data-che="${e}">${e}</button>`).join("")}</div></div>
    <div class="field"><span class="lab">Length</span>${picks("chdays", [["7", "7 days"], ["21", "21 days"], ["30", "30 days"]], "30")}</div>
    <div class="field"><span class="lab">Starts</span>${picks("chstart", [["0", "Today"], ["1", "Tomorrow"]], "0")}</div>
    <p class="muted" style="font-size:13px;margin:0 0 8px">${isTeam() ? "Everyone in this workspace gets a notification and can join." : "Only you are in this workspace right now; invite people in Team to do it together."}</p>
    <div class="sheet-actions"><button class="btn" type="submit">Start challenge</button></div></form>`);
}
document.addEventListener("click", e => { const b = e.target.closest?.("[data-che]"); if (!b) return; b.parentElement.querySelectorAll("[data-che]").forEach(x => x.classList.toggle("on", x === b)); });
/* trip planner: itinerary, brochure, maps, print-quality PDF */
const TRIP_INTERESTS = ["Culture & history", "Food", "Shopping", "Nature", "Beaches", "Nightlife", "Kids", "Adventure", "Religious sites", "Photography"];
const TRIP_TYPES = { sight: ["🏛️", "Sight"], food: ["🍽️", "Food"], activity: ["🎟️", "Activity"], shopping: ["🛍️", "Shopping"], travel: ["🚗", "Travel"], rest: ["🛌", "Rest"] };
const DAY_COLORS = ["#0e7a74", "#d9822b", "#3b6fd4", "#c2417a", "#7a5bd1", "#2e9b5b", "#b5892a"];
const tripDays = (a, b) => Math.max(1, Math.round((parseKey(b) - parseKey(a)) / 864e5) + 1);
const fmtTripDate = k => parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const gmap = (name, place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name + (place ? ", " + place : ""))}`;
const okLL = (o, c) => o && isFinite(+o.lat) && isFinite(+o.lng) && Math.abs(+o.lat) <= 85 && Math.abs(+o.lng) <= 180 && !(+o.lat === 0 && +o.lng === 0) && (!c || Math.hypot(+o.lat - c.lat, (+o.lng - c.lng) * Math.cos(c.lat * Math.PI / 180)) < 1.4);
function tripFallback(p) {
  const d = n => dkey(addDays(parseKey(p.from), -n)), t = dkey(), clamp = k => k < t ? t : k;
  return { title: `Trip to ${p.place}`, summary: "", days: [], restaurants: [], notes: {}, ai: false,
    packing: ["Passport / Emirates ID", "Tickets & bookings", "Phone charger", "Power adapter", "Medicines", "Toiletries", "Clothes for each day", "Sleepwear", "Comfortable shoes", "Sunglasses", "Wallet & cards", "Some local cash", "Headphones", "Reusable water bottle"],
    todos: [{ title: "Check passport validity and visa", due: clamp(d(21)) }, { title: "Book flights and hotel", due: clamp(d(14)) }, { title: "Buy travel insurance", due: clamp(d(7)) }, { title: "Get some local currency", due: clamp(d(3)) }, { title: "Online check-in", due: clamp(d(1)) }, { title: "Pack the bags", due: clamp(d(1)) }],
    budget: [], currency: "AED", tip: "" };
}
function tripNormalize(j, T) {
  const str = (v, n = 300) => String(v ?? "").trim().slice(0, n), arr = v => Array.isArray(v) ? v : [];
  const today = dkey(), dateOk = k => /^\d{4}-\d{2}-\d{2}$/.test(k || "");
  let center = okLL(j.center) ? { lat: +j.center.lat, lng: +j.center.lng } : null;
  const days = arr(j.days).slice(0, 7).map((d, i) => ({ date: dateOk(d?.date) ? d.date : dkey(addDays(parseKey(T.from), i)), theme: str(d?.theme, 60),
    items: arr(d?.items).filter(x => x?.name).slice(0, 8).map(x => ({ time: /^\d{1,2}:\d{2}$/.test(x.time || "") ? x.time : "", end: /^\d{1,2}:\d{2}$/.test(x.end || "") ? x.end : "", type: TRIP_TYPES[x.type] ? x.type : "sight",
      name: str(x.name, 90), wiki: x.wiki ? str(x.wiki, 120) : "", area: str(x.area, 60), note: str(x.note, 200), tip: str(x.tip, 160), lat: +x.lat, lng: +x.lng })) })).filter(d => d.items.length);
  if (!center) { const pts = days.flatMap(d => d.items).filter(x => okLL(x)); if (pts.length) { const la = pts.map(x => x.lat).sort((a, b) => a - b), ln = pts.map(x => x.lng).sort((a, b) => a - b); center = { lat: la[la.length >> 1], lng: ln[ln.length >> 1] }; } }
  days.forEach(d => d.items.forEach(x => { if (!okLL(x, center)) { x.lat = null; x.lng = null; } }));
  const restaurants = arr(j.restaurants).filter(r => r?.name).slice(0, 10).map(r => ({ name: str(r.name, 90), cuisine: str(r.cuisine, 50), area: str(r.area, 60), price: str(r.price, 4), must_try: str(r.must_try, 80), hours: str(r.hours, 60), why: str(r.why, 140), lat: okLL(r, center) ? +r.lat : null, lng: okLL(r, center) ? +r.lng : null }));
  const notes = {}; for (const k of ["weather", "dress", "money", "transport", "etiquette", "safety", "phrases"]) if (j.notes?.[k]) notes[k] = str(j.notes[k], 400);
  return { ai: true, title: str(j.title, 80) || `Trip to ${T.place}`, summary: str(j.summary, 400), wiki: str(j.wiki, 120), center, stay: str(j.stay, 240), days, restaurants, notes,
    packing: arr(j.packing).map(x => str(x, 80)).filter(Boolean).slice(0, 24),
    todos: arr(j.todos).filter(x => x?.title).slice(0, 10).map(x => ({ title: str(x.title, 140), due: dateOk(x.due) && x.due >= today && x.due <= T.from ? x.due : (T.from < today ? today : T.from) })),
    budget: arr(j.budget).filter(b => b?.item && +b.amount > 0).slice(0, 8).map(b => ({ item: str(b.item, 40), amount: Math.round(+b.amount) })), currency: str(j.currency || "AED", 3).toUpperCase(), tip: str(j.tip, 300) };
}
/* pictures from Wikipedia (free); read straight from Wikimedia, nothing of yours is sent except the place name */
async function wikiPic(q, size, exact) {
  const base = "https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=pageimages&piprop=thumbnail&redirects=1&pithumbsize=" + size;
  const url = exact ? `${base}&titles=${encodeURIComponent(q)}` : `${base}&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(q)}`;
  try { const r = await fetch(url); if (!r.ok) return null; const j = await r.json(); const pg = Object.values(j.query?.pages || {})[0]; const src = pg?.thumbnail?.source; return src && !/\.svg/i.test(src) && !/logo|flag|map|coat_of_arms/i.test(src) ? src : null; } catch { return null; }
}
async function tripPictures(trip) {
  const P = trip.data.plan, img = trip.data.img ||= { items: {} }; img.items ||= {};
  if (!img.cover) img.cover = (P.wiki && await wikiPic(P.wiki, 1600, true)) || await wikiPic(`Tourism in ${trip.place.split(",")[0]}`, 1600, true) || await wikiPic(`${trip.place} landmark skyline`, 1600, false) || await wikiPic(trip.place.split(",")[0], 1600, true);
  const jobs = P.days.flatMap(d => d.items).filter(x => x.type !== "travel" && x.type !== "rest" && x.type !== "food" && !(x.name in img.items));
  let i = 0;
  const worker = async () => { while (i < jobs.length) { const x = jobs[i++]; img.items[x.name] = (x.wiki && await wikiPic(x.wiki, 900, true)) || await wikiPic(`${x.name} ${trip.place.split(",")[0]}`, 900, false) || ""; } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (!img.cover) img.cover = Object.values(img.items).find(Boolean) || "";
  return img;
}
/* map made of OpenStreetMap tiles with numbered pins; plain HTML so it shows on screen and in the PDF */
function tripMap(points, W = 1000, H = 560, small = false) {
  const pts = points.filter(p => p.lat != null); if (!pts.length) return "";
  const wx = (lng, z) => (lng + 180) / 360 * 256 * 2 ** z, wy = (lat, z) => { const s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z; };
  let z = 16; for (; z > 3; z--) { const xs = pts.map(p => wx(p.lng, z)), ys = pts.map(p => wy(p.lat, z)); if (Math.max(...xs) - Math.min(...xs) <= W - 120 && Math.max(...ys) - Math.min(...ys) <= H - 120) break; }
  if (pts.length === 1) z = Math.min(z, 14);
  const xs = pts.map(p => wx(p.lng, z)), ys = pts.map(p => wy(p.lat, z)), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2, ox = cx - W / 2, oy = cy - H / 2, n = 2 ** z;
  const tiles = []; for (let tx = Math.floor(ox / 256); tx <= Math.floor((ox + W) / 256); tx++) for (let ty = Math.floor(oy / 256); ty <= Math.floor((oy + H) / 256); ty++) { if (ty < 0 || ty >= n) continue; const wtx = ((tx % n) + n) % n;
    tiles.push(`<img src="https://tile.openstreetmap.org/${z}/${wtx}/${ty}.png" referrerpolicy="strict-origin-when-cross-origin" alt="" loading="eager" onerror="this.style.visibility='hidden'" style="left:${(tx * 256 - ox) / W * 100}%;top:${(ty * 256 - oy) / H * 100}%;width:${256 / W * 100}%;height:${256 / H * 100}%">`); }
  const pins = pts.map(p => `<a class="tm-pin ${small ? "sm" : ""}" href="${esc(p.href || "#")}" target="_blank" rel="noopener" title="${esc(p.name || "")}" style="left:${(wx(p.lng, z) - ox) / W * 100}%;top:${(wy(p.lat, z) - oy) / H * 100}%;--c:${p.color || "#0e7a74"}">${p.n}</a>`).join("");
  return `<div class="tmap" style="aspect-ratio:${W}/${H}">${tiles.join("")}${pins}<span class="tm-attr">© OpenStreetMap contributors</span></div>`;
}
function tripPoints(P, place, dayIdx = null) {
  const out = []; let n = 0;
  P.days.forEach((d, di) => d.items.forEach(x => { n++; if ((dayIdx == null || dayIdx === di) && x.lat != null) out.push({ lat: x.lat, lng: x.lng, n, name: x.name, color: DAY_COLORS[di % DAY_COLORS.length], href: gmap(x.name, place) }); }));
  return out;
}
const dayRoute = (d, place) => { const st = d.items.filter(x => x.type !== "rest").map(x => `${x.name}, ${place}`); if (st.length < 2) return ""; return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(st[0])}&destination=${encodeURIComponent(st[st.length - 1])}${st.length > 2 ? `&waypoints=${encodeURIComponent(st.slice(1, -1).slice(0, 8).join("|"))}` : ""}`; };
const NOTE_LABELS = { weather: ["☀️", "Weather"], dress: ["👕", "What to wear"], money: ["💳", "Money"], transport: ["🚇", "Getting around"], etiquette: ["🤝", "Local etiquette"], safety: ["🛟", "Safety"], phrases: ["💬", "Useful phrases"] };
/* the brochure: one HTML for the screen and the PDF */
function brochureHTML(t, forPrint = false) {
  const P = t.data.plan, F = t.data.form || {}, img = t.data.img || { items: {} }, place = t.place, nd = tripDays(t.start_day, t.end_day), ck = t.data.checked || {};
  const tot = (P.budget || []).reduce((n, b) => n + b.amount, 0); let num = 0;
  const page = (cls, inner) => `<section class="bk-page ${cls}">${inner}${forPrint ? "" : ""}<footer class="bk-foot"><span>${esc(P.title)}</span><span>TaskerBay · curated by KAI</span></footer></section>`;
  const cover = `<section class="bk-page bk-cover" ${img.cover ? `style="background-image:url('${esc(img.cover)}')"` : ""}><div class="bk-cover-in">
    <div class="bk-kicker">${esc(F.purpose || "Travel")} guide · ${nd} day${nd === 1 ? "" : "s"}</div><h1>${esc(P.title)}</h1><div class="bk-place">📍 ${esc(place)}</div>
    <div class="bk-meta"><span>🗓️ ${esc(fmtTripDate(t.start_day))} – ${esc(fmtTripDate(t.end_day))}</span>${F.who ? `<span>👥 ${esc(F.who)}</span>` : ""}${F.pace ? `<span>⏱️ ${esc(F.pace)} pace</span>` : ""}</div>
    ${P.summary ? `<p class="bk-sum">${esc(P.summary)}</p>` : ""}<div class="bk-brand">TaskerBay</div></div></section>`;
  const allPts = tripPoints(P, place);
  const overview = page("bk-over", `<h2 class="bk-h">Your trip at a glance</h2>
    ${allPts.length ? tripMap(allPts) : ""}
    <div class="bk-facts">${P.stay ? `<div><b>🏨 Where to stay</b><p>${esc(P.stay)}</p></div>` : ""}${P.notes?.weather ? `<div><b>☀️ Weather</b><p>${esc(P.notes.weather)}</p></div>` : ""}${tot ? `<div><b>💰 Rough budget</b><p>${esc(P.currency)} ${tot.toLocaleString()} for everyone</p></div>` : ""}${P.tip ? `<div><b>💡 Top tip</b><p>${esc(P.tip)}</p></div>` : ""}</div>
    ${P.days.length ? `<div class="bk-legend">${P.days.map((d, di) => `<div><h4 style="--c:${DAY_COLORS[di % DAY_COLORS.length]}">Day ${di + 1} · ${esc(d.theme || fmtTripDate(d.date))}</h4>${d.items.map(x => `<span><i style="background:${DAY_COLORS[di % DAY_COLORS.length]}">${++num}</i>${esc(x.name)}</span>`).join("")}</div>`).join("")}</div>` : `<p class="muted">KAI's day-by-day plan needs the live app with AI turned on. Your packing list and to-dos are below.</p>`}`);
  num = 0;
  const days = P.days.map((d, di) => { const col = DAY_COLORS[di % DAY_COLORS.length], route = dayRoute(d, place), dp = tripPoints(P, place, di);
    return page("bk-day", `<div class="bk-dayh" style="--c:${col}"><div class="bk-dayn">DAY ${di + 1}</div><div><h2>${esc(d.theme || "Exploring")}</h2><span>${esc(parseKey(d.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }))}</span></div></div>
      ${dp.length > 1 ? tripMap(dp, 1000, 380, true) : ""}
      <div class="bk-items">${d.items.map(x => { num++; const pic = img.items?.[x.name]; const ty = TRIP_TYPES[x.type] || TRIP_TYPES.sight;
        return `<div class="bk-item"><div class="bk-time"><b>${esc(x.time || "")}</b>${x.end ? `<small>${esc(x.end)}</small>` : ""}</div><div class="bk-body"><div class="bk-tag" style="--c:${col}"><i>${num}</i>${ty[0]} ${ty[1]}${x.area ? ` · ${esc(x.area)}` : ""}</div>
          <h3><a href="${esc(gmap(x.name, place))}" target="_blank" rel="noopener">${esc(x.name)}</a></h3>${x.note ? `<p>${esc(x.note)}</p>` : ""}${x.tip ? `<p class="bk-tip">💡 ${esc(x.tip)}</p>` : ""}</div>${pic ? `<img class="bk-pic" src="${esc(pic)}" alt="${esc(x.name)}" loading="eager" onerror="this.remove()">` : ""}</div>`; }).join("")}</div>
      ${route ? `<a class="bk-route" href="${esc(route)}" target="_blank" rel="noopener">🧭 Open Day ${di + 1}'s route in Google Maps</a>` : ""}`); }).join("");
  const rest = P.restaurants.length ? page("bk-rest", `<h2 class="bk-h">🍽️ Where to eat</h2><div class="bk-rgrid">${P.restaurants.map(r => `<a class="bk-r" href="${esc(gmap(r.name, place))}" target="_blank" rel="noopener"><div class="bk-rh"><b>${esc(r.name)}</b><span>${esc(r.price || "")}</span></div><small>${esc([r.cuisine, r.area].filter(Boolean).join(" · "))}</small>${r.why ? `<p>${esc(r.why)}</p>` : ""}${r.must_try ? `<p><b>Must try:</b> ${esc(r.must_try)}</p>` : ""}${r.hours ? `<p class="bk-hours">🕒 ${esc(r.hours)}</p>` : ""}</a>`).join("")}</div><p class="bk-small">Opening hours are typical times. Check before you go, especially on Fridays and public holidays.</p>`) : "";
  const notes = Object.entries(P.notes || {}).filter(([, v]) => v);
  const ess = page("bk-ess", `<h2 class="bk-h">🧳 Before you go</h2>
    ${notes.length ? `<div class="bk-notes">${notes.map(([k, v]) => `<div><b>${NOTE_LABELS[k]?.[0] || "📝"} ${NOTE_LABELS[k]?.[1] || k}</b><p>${esc(v)}</p></div>`).join("")}</div>` : ""}
    <div class="bk-cols"><div><h3>✅ To do</h3>${P.todos.map(x => `<div class="bk-check"><i></i><span>${esc(x.title)}</span><small>${esc(fmtTripDate(x.due))}</small></div>`).join("")}
      ${P.budget.length ? `<h3 style="margin-top:16px">💰 Rough budget</h3><table class="bk-budget">${P.budget.map(b => `<tr><td>${esc(b.item)}</td><td>${esc(P.currency)} ${b.amount.toLocaleString()}</td></tr>`).join("")}<tr class="tot"><td>Total</td><td>${esc(P.currency)} ${tot.toLocaleString()}</td></tr></table><p class="bk-small">An estimate from KAI, not live prices.</p>` : ""}</div>
    <div><h3>🎒 Packing list</h3><div class="bk-pack">${P.packing.map((x, i) => forPrint ? `<div class="bk-check"><i></i><span>${esc(x)}</span></div>` : `<button class="bk-check ${ck[i] ? "on" : ""}" data-action="x-tp-check" data-v="${i}"><i></i><span>${esc(x)}</span></button>`).join("")}</div></div></div>
    <p class="bk-small" style="margin-top:18px">Suggestions by KAI, TaskerBay's assistant. Places, prices and hours can change, so confirm bookings and opening times before you travel. Photos: Wikipedia / Wikimedia Commons. Maps: © OpenStreetMap contributors.</p>`);
  return cover + overview + days + rest + ess;
}
function vTrip() {
  const trips = (S.db.trips || []).slice().sort((a, b) => b.start_day.localeCompare(a.start_day));
  const cur = U.tripId && trips.find(t => t.id === U.tripId);
  if (cur) {
    const P = cur.data.plan;
    if (!cur.data.img && !U.tripPicsBusy && P.ai) { U.tripPicsBusy = cur.id; tripPictures(cur).then(async img => { U.tripPicsBusy = null; await update("trips", cur, { data: { ...cur.data, img }, updated_at: new Date().toISOString() }); render(); }).catch(() => { U.tripPicsBusy = null; }); }
    return `<div class="trip-bar"><button class="btn ghost sm" data-action="x-trip-back">← All trips</button><div class="grow"></div>
      <button class="btn sm" data-action="x-trip-pdf">⬇️ Download PDF</button>${cur.data.added ? `<span class="chip">✓ In your planner</span>` : `<button class="btn ghost sm" data-action="x-trip-add">➕ Add to my planner</button>`}<button class="btn ghost sm red" data-action="x-trip-del" aria-label="Delete trip">🗑</button></div>
      ${U.tripPicsBusy === cur.id ? `<p class="muted trip-loading">📸 Finding photos of each place…</p>` : ""}
      <div class="book">${brochureHTML(cur)}</div>`;
  }
  const T = U.trip || {}, ints = new Set(T.interests || ["Culture & history", "Food"]);
  return `<div class="trip-hero"><div><h1>✈️ Trip planner</h1><p>Tell KAI where you're going. You get a day-by-day itinerary with places, timings and restaurants, maps and photos, a packing list and to-dos, all in a brochure you can save as a PDF.</p></div></div>
  ${T.busy ? `<div class="card trip-busy"><div class="tb-plane">✈️</div><h2>KAI is planning ${esc(T.place)}…</h2><p class="muted">Picking places, timings and restaurants for ${tripDays(T.from, T.to)} day${tripDays(T.from, T.to) === 1 ? "" : "s"}. This takes about 20 to 60 seconds.</p></div>` : `
  <div class="card"><form data-form="x-trip" class="trip-form">
    <div class="field" style="grid-column:1/-1"><label for="tr-place">Where to?</label><input class="inp" id="tr-place" maxlength="80" required placeholder="e.g. Baku, Azerbaijan" value="${esc(T.place || "")}"></div>
    <div class="field"><label for="tr-from">Arriving</label><input class="inp" type="date" id="tr-from" required min="${dkey()}" value="${esc(T.from || "")}"></div>
    <div class="field"><label for="tr-to">Leaving</label><input class="inp" type="date" id="tr-to" required min="${dkey()}" value="${esc(T.to || "")}"></div>
    <div class="field"><label for="tr-who">Who's going?</label><input class="inp" id="tr-who" maxlength="60" placeholder="e.g. 2 adults, 1 child" value="${esc(T.who || "")}"></div>
    <div class="field"><label for="tr-why">Purpose</label><select class="inp" id="tr-why">${["Holiday", "Honeymoon", "Family holiday", "Work trip", "Umrah / Hajj", "Conference", "Weekend break"].map(o => `<option ${T.purpose === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>
    <div class="field" style="grid-column:1/-1"><span class="lab">Interests</span><div class="trip-ints">${TRIP_INTERESTS.map(o => `<button type="button" class="chip ${ints.has(o) ? "on" : ""}" data-ti="${esc(o)}">${esc(o)}</button>`).join("")}</div></div>
    <div class="field"><span class="lab">Pace</span><select class="inp" id="tr-pace">${[["relaxed", "Relaxed"], ["balanced", "Balanced"], ["packed", "Packed"]].map(([v, l]) => `<option value="${v}" ${(T.pace || "balanced") === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="field"><span class="lab">Budget</span><select class="inp" id="tr-bud">${[["budget", "Budget"], ["mid-range", "Mid-range"], ["luxury", "Luxury"]].map(([v, l]) => `<option value="${v}" ${(T.budget_level || "mid-range") === v ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <button class="btn" type="submit" style="grid-column:1/-1">✨ Plan my trip</button></form></div>`}
  ${trips.length ? `<h2 class="trip-sub">Your trips</h2><div class="trip-list">${trips.map(t => `<button class="trip-card" data-action="x-trip-open" data-id="${t.id}" ${t.data.img?.cover ? `style="background-image:url('${esc(t.data.img.cover)}')"` : ""}><span><b>${esc(t.data.plan?.title || t.place)}</b><small>${esc(t.place)} · ${esc(fmtTripDate(t.start_day))} – ${esc(fmtTripDate(t.end_day))}</small></span></button>`).join("")}</div>` : ""}`;
}
document.addEventListener("click", e => { const b = e.target.closest?.("[data-ti]"); if (!b) return; b.classList.toggle("on"); });
async function tripPdf(t, btn) {
  if (U.pdfBusy) return; U.pdfBusy = true; const lbl = btn?.innerHTML; const set = (pct, what) => { if (btn) btn.innerHTML = `⏳ ${what}… ${pct}%`; };
  try {
    if (btn) btn.disabled = true; set(1, "Preparing");
    if (!t.data.img && t.data.plan.ai) { try { const img = await tripPictures(t); t.data.img = img; update("trips", t, { data: { ...t.data, img } }).catch(() => {}); } catch {} }
    const { buildTripPdf } = await import("./brochure.js?v=2");
    const bytes = await buildTripPdf(t, { progress: set, colors: DAY_COLORS, days: tripDays, parse: parseKey, gmap, route: dayRoute, tile: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png` });
    const name = `${t.data.plan.title || "Trip"} - ${t.place}`.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim().slice(0, 80) + ".pdf";
    const blob = new Blob([bytes], { type: "application/pdf" }), url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 60e3);
    toast(`Brochure downloaded (${Math.max(1, Math.round(bytes.length / 1048576 * 10) / 10)} MB).`);
  } catch (e) { toast("Couldn't make the PDF: " + (e.message || e)); }
  finally { U.pdfBusy = false; if (btn) { btn.disabled = false; btn.innerHTML = lbl; } }
}
/* photo → tasks: the text is read on this device; only the reading engine is downloaded */
let tessP = null;
const loadTess = () => tessP ||= new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"; sc.onload = () => res(window.Tesseract); sc.onerror = () => { tessP = null; rej(new Error("Couldn't load the text reader. Check your internet and try again.")); }; document.head.appendChild(sc); });
async function photoToText(file) {
  const msg = $("#ph-msg"), set = t => { if (msg) msg.textContent = t; };
  set("Loading the text reader (first time takes a little longer)…");
  const T = await loadTess();
  const w = await T.createWorker("eng", 1, { langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int", logger: m => { if (m.status === "recognizing text") set(`Reading the photo… ${Math.round((m.progress || 0) * 100)}%`); } });
  try { const { data } = await w.recognize(file); return data.text || ""; } finally { w.terminate(); }
}
document.addEventListener("change", async e => {
  if (e.target?.id !== "ph-in" || !e.target.files?.[0]) return;
  const file = e.target.files[0]; e.target.value = "";
  try {
    const txt = cleanOcr(await photoToText(file)), ta = $("#mt-notes");
    if (!txt) { $("#ph-msg").textContent = "Couldn't find any text in that photo. Try a clearer, closer shot."; return; }
    if (ta) { ta.value = (ta.value.trim() ? ta.value.trim() + "\n" : "") + txt; U.mtText = ta.value; }
    $("#ph-msg").textContent = `✅ Read ${txt.split("\n").length} lines. Check them, fix any typos, then tap Preview tasks.`;
  } catch (err) { const m = $("#ph-msg"); if (m) m.textContent = err.message || "Couldn't read the photo."; }
});
const cleanOcr = t => t.split(/\n+/).map(l => l.replace(/^[\s•\-–—*·▪◦☐☑✓✔□■>\d.)\]]{0,4}\s*/, "").replace(/\s{2,}/g, " ").trim()).filter(l => l.length >= 3 && /[a-z]{2}/i.test(l)).join("\n");


/* ================= Better experience: appearance, starters, wrap-up, what's new, search everywhere ================= */
const LOOK_DEF = { style: "classic", accent: "auto", size: "m", dense: false, contrast: false, fx: "full" };
const ACCENTS = { teal: ["#0E7A74", "#2DB6AE"], blue: ["#2F5FD0", "#6E95F2"], purple: ["#6D4BD8", "#A48BF5"], rose: ["#C23A6B", "#EE7BA4"], orange: ["#C8611B", "#F29A57"], green: ["#2E8B4E", "#5CC184"] };
const DESIGNS = [["classic", "TaskerBay", "Navy & mint", "#F2F5F9", "#fff", "#0E2A52", "#0A7A5B"], ["studio", "Studio", "Frosted grey & black", "linear-gradient(160deg,#F6F3F2,#E6E3E7 55%,#D9D3E2)", "rgba(255,255,255,.75)", "#17161B", "#17161B"], ["glass", "Glass", "Frosted & airy", "linear-gradient(135deg,#C9C3FF,#BDEDEA 60%,#FFD2BC)", "rgba(255,255,255,.7)", "#141826", "#5B5BD6"], ["midnight", "Midnight Gold", "Dark luxury", "#0A1020", "#111A2E", "#F2EEE6", "#D4AF6A"],
  ["paper", "Paper", "Warm editorial", "#F2ECE1", "#FFFCF6", "#2A231D", "#7B2D26"], ["neon", "Neon", "Electric dark", "linear-gradient(135deg,#05060A,#0E1422)", "#0E1016", "#22D3EE", "#F472B6"], ["soft", "Soft", "Calm pastel", "#F4F1FB", "#fff", "#221F33", "#7C5CE6"], ["mono", "Mono", "Pure minimal", "#F5F5F4", "#fff", "#0A0A0A", "#111"],
  ["aurora", "Aurora", "Moving northern lights", "radial-gradient(60% 60% at 20% 20%,#3B4FB0,transparent),radial-gradient(60% 60% at 80% 40%,#1F8A7E,transparent),#060914", "rgba(14,19,36,.75)", "#B9C8FF", "#7C9BFF"],
  ["rosegold", "Rose Gold", "Blush & rose gold", "#F8F0EE", "#fff", "#2E2125", "linear-gradient(135deg,#D9A0A8,#B76E79,#C9A27E)"], ["royal", "Royal", "Velvet purple & gold", "radial-gradient(80% 80% at 100% 0%,#4A2A8A,transparent),#120B22", "#1B1230", "#F1EAFF", "#E7C46F"],
  ["ocean", "Ocean", "Fresh blue", "linear-gradient(180deg,#D3E8F4,#EEF5F9)", "#fff", "#0F2233", "#0A6FA8"], ["sunset", "Sunset", "Warm glow", "linear-gradient(135deg,#FFD9C4,#FFF3EC 60%,#FFE6B8)", "#fff", "#2B1A14", "#E8553E"],
  ["desert", "Desert", "Sand & terracotta", "#F3EADB", "#FFFDF8", "#2D2219", "#B5532F"], ["forest", "Forest", "Deep green night", "radial-gradient(80% 80% at 0% 0%,#1E4A33,transparent),#0B140F", "#121E17", "#E9F3EC", "#5FBF87"]];
const look = () => ({ ...LOOK_DEF, ...(lsGet("tb.look") || {}) });
/* premium touches: cursor spotlight on cards, celebration burst when a task is completed */
document.addEventListener("pointermove", e => { if (e.pointerType !== "mouse" || document.documentElement.dataset.fx !== "full") return; const c = e.target.closest?.(".card"); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty("--mx", `${e.clientX - r.left}px`); c.style.setProperty("--my", `${e.clientY - r.top}px`); }, { passive: true });
function burstAt(x, y, n = 14) {
  if (document.documentElement.dataset.fx === "off" || reduced) return;
  const el = document.createElement("div"); el.className = "burst"; el.style.left = x + "px"; el.style.top = y + "px";
  const cols = [getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#0E7A74", getComputedStyle(document.documentElement).getPropertyValue("--gold").trim() || "#E39B2D", "#F472B6", "#60A5FA"];
  for (let i = 0; i < n; i++) { const a = Math.PI * 2 * i / n + Math.random() * .4, d = 28 + Math.random() * 34, b = document.createElement("i"); b.style.background = cols[i % cols.length]; b.style.setProperty("--dx", `${Math.cos(a) * d}px`); b.style.setProperty("--dy", `${Math.sin(a) * d - 10}px`); b.style.setProperty("--rot", `${Math.random() * 360}deg`); if (i % 3 === 0) b.style.borderRadius = "50%"; el.appendChild(b); }
  document.body.appendChild(el); setTimeout(() => el.remove(), 800);
}
document.addEventListener("click", e => { const b = e.target.closest?.('[data-action="toggle"]'); if (!b || !/^Complete/.test(b.getAttribute("aria-label") || "")) return; const r = b.getBoundingClientRect(); burstAt(r.left + r.width / 2, r.top + r.height / 2); }, true);
/* look & feel follows you across devices: saved on your profile, newest change wins */
let lookUpT = null;
function lookChanged() {
  const L0 = { ...look(), t: Date.now() }; lsSet("tb.look", L0);
  if (S.mode !== "cloud") return;
  clearTimeout(lookUpT); lookUpT = setTimeout(() => { const v = { ...look(), theme }; api.updateProfile({ look: v }).then(() => { const pr = profile(me()); if (pr) localUpsert("profiles", { ...pr, look: v }); }).catch(() => {}); }, 600);
}
function lookFromServer(rl) {
  if (!rl || typeof rl !== "object" || !rl.t) return false;
  const L0 = look(); if ((L0.t || 0) >= rl.t) return false;
  const { theme: th, ...rest } = rl; lsSet("tb.look", { ...LOOK_DEF, ...rest });
  if (th && th !== theme) { theme = th; applyTheme(theme); try { localStorage.setItem("tb.theme", theme); } catch {} }
  applyLook(); if (S.ready) { shell(); renderChrome(); } return true;
}
function navAddHealth() { if (lsGet("tb.navHealth")) return; lsSet("tb.navHealth", true); const n = look().nav; if (Array.isArray(n) && n.length && !n.includes("health")) { const at = n.indexOf("routine"); n.splice(at < 0 ? Math.min(3, n.length) : at + 1, 0, "health"); navChanged({ nav: n }); } }
async function pullLook() { try { const rl = await api.myLook(); if (lookFromServer(rl)) render(); else if (!rl?.t && lsGet("tb.look")) lookChanged(); } catch {} navAddHealth(); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.ready) pullLook(); });
function applyLook() { const L0 = look(), h = document.documentElement; if (L0.accent && L0.accent !== "auto") h.dataset.accent = L0.accent; else delete h.dataset.accent; if (L0.style && L0.style !== "classic") h.dataset.style = L0.style; else delete h.dataset.style; h.dataset.fx = reduced && L0.fx === "full" ? "subtle" : (L0.fx || "full"); h.dataset.size = L0.size; h.toggleAttribute("data-dense", !!L0.dense); h.toggleAttribute("data-contrast", !!L0.contrast); }
applyLook();
function lookCard() {
  const L0 = look(), p = profile(me()) || {};
  const qt = m => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return `<div class="card" id="look-card"><div class="card-h"><h2>🎨 Look & feel</h2></div>
    <div class="field"><span class="lab">Design style</span><div class="style-grid">${DESIGNS.map(([k, n, d, bg, card, ink, ac]) => `<button class="sty ${(L0.style || "classic") === k ? "on" : ""}" data-action="x-style" data-v="${k}" aria-pressed="${(L0.style || "classic") === k}"><div class="sty-prev" style="background:${bg}"><i style="background:${ink}"></i><i style="background:${ink}"></i><div style="display:flex;gap:5px;margin-top:auto"><b style="background:${ac}"></b><b style="background:${card};border:1px solid rgba(127,127,127,.25)"></b></div></div><span>${n}</span><small>${d}</small></button>`).join("")}</div></div>
    <div class="field"><span class="lab">Accent colour</span><div class="look-acc"><button class="auto ${L0.accent === "auto" || !L0.accent ? "on" : ""}" data-action="x-look" data-k="accent" data-v="auto" aria-label="Style's own colour" title="Style's own colour">A</button>${Object.entries(ACCENTS).map(([k, [c]]) => `<button class="${L0.accent === k ? "on" : ""}" data-action="x-look" data-k="accent" data-v="${k}" style="--c:${c}" aria-label="${k}" aria-pressed="${L0.accent === k}"></button>`).join("")}</div></div>
    <div class="field"><span class="lab">Text size</span><div class="seg">${[["m", "Normal"], ["l", "Large"], ["xl", "Extra large"]].map(([v, l]) => `<button class="${L0.size === v ? "on" : ""}" data-action="x-look" data-k="size" data-v="${v}">${l}</button>`).join("")}</div></div>
    <div class="field"><span class="lab">Effects</span><div class="seg">${[["full", "Full"], ["subtle", "Subtle"], ["off", "Off"]].map(([v, l]) => `<button class="${(L0.fx || "full") === v ? "on" : ""}" data-action="x-look" data-k="fx" data-v="${v}">${l}</button>`).join("")}</div><small class="muted">Full: glow that follows your cursor, shine on cards, celebration bursts. Off saves battery.</small></div>
    <div class="field"><span class="lab">Layout</span><div class="seg"><button class="${L0.dense ? "" : "on"}" data-action="x-look" data-k="dense" data-v="0">Comfortable</button><button class="${L0.dense ? "on" : ""}" data-action="x-look" data-k="dense" data-v="1">Compact</button></div></div>
    <label class="chk" style="margin-bottom:6px"><input type="checkbox" id="look-contrast" ${L0.contrast ? "checked" : ""}> High contrast (easier to read)</label>
    <p class="muted" style="font-size:12.5px;margin:6px 0 0">Light / dark: the 🌙 button at the top. Arabic: Settings → Language.</p>
    ${S.mode === "cloud" ? `<div class="field" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px"><label class="chk"><input type="checkbox" id="quiet-on" ${p.quiet_on ? "checked" : ""}> 🌙 Quiet hours: no pop-ups from the inbox</label>
      <div class="quiet-t"><label>From <input class="inp" type="time" id="quiet-from" value="${qt(p.quiet_from ?? 1320)}"></label><label>to <input class="inp" type="time" id="quiet-to" value="${qt(p.quiet_to ?? 420)}"></label></div>
      <small class="muted">Messages still land in your inbox; you just won't be buzzed. Anything marked urgent still comes through. Your own task reminders and routines still ring.</small></div>` : ""}</div>`;
}
document.addEventListener("change", async e => {
  if (e.target?.id === "look-contrast") { lsSet("tb.look", { ...look(), contrast: e.target.checked }); lookChanged(); applyLook(); return; }
  if (e.target?.id === "quiet-on" || e.target?.id === "quiet-from" || e.target?.id === "quiet-to") {
    const m = v => { const [h, mi] = String(v || "0:0").split(":").map(Number); return Math.min(1439, (h || 0) * 60 + (mi || 0)); };
    await saveSummary({ quiet_on: $("#quiet-on").checked, quiet_from: m($("#quiet-from").value), quiet_to: m($("#quiet-to").value) });
  }
});
const STARTER_IC = { bill: "🧾", date: "🎂", goal: "🎯", routine: "🔁", task: "✨" };
const starters = (kind, list) => `<div class="starters"><span>Quick start:</span>${list.map(x => `<button class="chip" data-action="x-starter" data-k="${kind}" data-v="${esc(x)}">${STARTER_IC[kind] || "+"} ${esc(x)}</button>`).join("")}</div>`;
async function runStarter(kind, v) {
  if (kind === "task") { const pq = parseQuick(v); await E.createTask({ title: pq.title || v, due_date: pq.due_date || null, due_time: pq.due_time || null, repeat: pq.repeat || "", priority: pq.priority || "Medium", remind_before: pq.remind_before ?? 0 }); toast(`Added “${(pq.title || v).slice(0, 40)}”. Tap it to change anything.`); return; }
  ({ bill: billSheet, date: dateSheet, goal: goalSheet, routine: routineSheet })[kind]?.();
  setTimeout(() => { const i = $("#sheet input:not([type]), #sheet input[type=text]"); if (i) { i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.focus(); } }, 80);
}
/* evening wrap-up / morning start on Today */
function dayPhaseCard() {
  const h = new Date().getHours(), today = dkey(); if (lsGet("tb.phaseHide") === today) return "";
  const mine = t => t.assignee_id === me() || (!t.assignee_id && t.created_by === me());
  if (h >= 18) {
    const doneToday = S.db.tasks.filter(t => t.completed_at && mine(t) && dkey(new Date(t.completed_at)) === today).length;
    const left = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && mine(t) && t.due_date && t.due_date <= today);
    let nd = addDays(new Date(), 1); for (let i = 0; i < 7 && !E.isWorkday(nd); i++) nd = addDays(nd, 1); const nk = dkey(nd);
    const tom = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && mine(t) && t.due_date === nk).sort((a, b) => (fmtTime(a.due_time) || "99").localeCompare(fmtTime(b.due_time) || "99"));
    const st = streakDays();
    return `<div class="phase-card eve"><div class="ph-top"><span>🌙</span><div class="grow"><b>Close the day</b><small>${doneToday ? `${doneToday} done today${st > 1 ? ` · 🔥 ${st}-day streak` : ""}` : "Nothing finished yet today"}</small></div><button class="ph-x" data-action="x-phase-hide" aria-label="Hide for today">✕</button></div>
      ${left.length ? `<p>${left.length} still open from today${left.some(t => t.due_date < today) ? " and before" : ""}.</p><button class="btn sm" data-action="x-roll" data-v="${nk}">Move ${left.length} to ${nd.toLocaleDateString("en-GB", { weekday: "long" })}</button>` : `<p>All clear for today. Well done ✨</p>`}
      <p class="muted" style="margin:10px 0 0;font-size:13px">${parseKey(nk).toLocaleDateString("en-GB", { weekday: "long" })}: ${tom.length ? `${tom.length} task${tom.length === 1 ? "" : "s"}${tom[0]?.due_time ? `, first at ${fmtTime(tom[0].due_time)}` : ""}` : "nothing planned yet"}.</p></div>`;
  }
  if (h >= 5 && h < 11) {
    const due = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && mine(t) && t.due_date && t.due_date <= today);
    const meets = meetingsOn(today).filter(m => !m.allDay && m.busy !== "FREE");
    const first = due.slice().sort((a, b) => (a.priority === "High" ? 0 : 1) - (b.priority === "High" ? 0 : 1) || (fmtTime(a.due_time) || "99").localeCompare(fmtTime(b.due_time) || "99"))[0];
    return `<div class="phase-card morn"><div class="ph-top"><span>☀️</span><div class="grow"><b>Start your day</b><small>${due.length} due today${meets.length ? ` · ${meets.length} meeting${meets.length === 1 ? "" : "s"}, first at ${hm(meets[0].sm)}` : ""}</small></div><button class="ph-x" data-action="x-phase-hide" aria-label="Hide for today">✕</button></div>
      ${first ? `<p>First thing: <button class="link" data-action="open-task" data-id="${first.id}">${esc(first.title)}</button></p>` : `<p>Nothing due. Pick something that moves you forward.</p>`}</div>`;
  }
  return "";
}
/* what's new after each update */
const WHATS_NEW = { v: "2026-12-03", items: [["✈️", "Trip planner", "Day-by-day itinerary with places, restaurants, maps and a designed PDF brochure.", "trip"], ["🏆", "Challenges", "Start a 7 or 30-day challenge and do it together with your team.", "routine"], ["📷", "Photo to tasks", "Snap a whiteboard or list and turn it into tasks.", "meeting"], ["🎨", "Look & feel", "Accent colours, bigger text, compact layout and quiet hours.", "settings"], ["🔎", "Search everything", "The 🔍 button now finds bills, dates, goals, lists, trips and chat too.", null], ["🌙", "Close the day", "In the evening, move what's left to tomorrow in one tap.", "today"]] };
function maybeWhatsNew() {
  if (U.newChecked) return; U.newChecked = true;
  if (S.mode !== "cloud" || lsGet("tb.seenNew") === WHATS_NEW.v) return;
  if (!lsGet("tb.tourDone")) { lsSet("tb.seenNew", WHATS_NEW.v); return; } // brand-new people get the tour instead
  setTimeout(() => {
    if ($("#tour") || $(".sheet.open")) return;
    lsSet("tb.seenNew", WHATS_NEW.v);
    const el = document.createElement("div"); el.id = "tour"; el.className = "tour";
    el.innerHTML = `<div class="tour-card wn" role="dialog" aria-modal="true" aria-labelledby="wn-h"><div class="tour-ic">🎉</div><h2 id="wn-h">What's new in TaskerBay</h2>
      <div class="wn-list">${WHATS_NEW.items.map(([ic, t, d, v]) => `<button class="wn-item" ${v ? `data-wn="${v}"` : `data-wn-search="1"`}><span>${ic}</span><div><b>${t}</b><small>${d}</small></div></button>`).join("")}</div>
      <div class="tour-btns"><button class="btn" id="wn-ok">Got it</button></div></div>`;
    document.body.appendChild(el);
    el.addEventListener("click", e => { const b = e.target.closest("[data-wn],[data-wn-search],#wn-ok"); if (!b) { if (e.target === el) el.remove(); return; } el.remove(); if (b.dataset.wn) go(b.dataset.wn); else if (b.dataset.wnSearch) openPalette(); });
  }, 1600);
}
/* search everything (in the 🔍 palette) */
function searchMore(q) {
  if (!q || q.length < 2) return [];
  const has = (...v) => v.filter(Boolean).join(" ").toLowerCase().includes(q), out = [];
  for (const b of S.db.bills || []) if (has(b.name, b.note, b.category)) out.push({ ico: "🧾", l: b.name, sub: "Bill" + (b.next_due ? " · due " + fmtTripDate(b.next_due) : ""), run: () => { go("bills"); setTimeout(() => billSheet(b), 120); } });
  for (const x of S.db.important_dates || []) if (has(x.title, x.note)) out.push({ ico: "🎂", l: x.title, sub: "Important date · " + fmtTripDate(x.date), run: () => { go("dates"); setTimeout(() => dateSheet(x), 120); } });
  for (const g of S.db.savings_goals || []) if (has(g.name, g.note)) out.push({ ico: g.icon || "🎯", l: g.name, sub: "Savings goal", run: () => { go("goals"); setTimeout(() => goalSheet(g), 120); } });
  for (const l of S.db.shared_lists || []) if (has(l.name)) out.push({ ico: l.icon || "📋", l: l.name, sub: "List", run: () => { U.listId = l.id; go("lists"); } });
  for (const it of S.db.list_items || []) if (has(it.text)) { const l = (S.db.shared_lists || []).find(x => x.id === it.list_id); out.push({ ico: it.done ? "☑️" : "▫️", l: it.text, sub: "In list " + (l?.name || ""), run: () => { U.listId = it.list_id; go("lists"); } }); }
  for (const n of S.db.notes || []) if (has(n.title, n.body, (n.tags || []).join(" "))) out.push({ ico: "📝", l: n.title || n.body.split("\n")[0].slice(0, 60) || "Note", sub: "Note · " + timeAgo(n.updated_at), run: () => { go("mynotes"); setTimeout(() => noteSheet(n), 120); } });
  for (const t of S.db.trips || []) if (has(t.place, t.data?.plan?.title)) out.push({ ico: "✈️", l: t.data?.plan?.title || t.place, sub: "Trip · " + fmtTripDate(t.start_day), run: () => { U.tripId = t.id; go("trip"); } });
  for (const r of S.db.routine_items || []) if (!r.archived && has(r.name)) out.push({ ico: r.icon || "🔁", l: r.name, sub: "Routine", run: () => go("routine") });
  for (const c of S.db.challenges || []) if (has(c.title)) out.push({ ico: c.emoji, l: c.title, sub: "Challenge", run: () => go("routine") });
  for (const m of (S.db.chat_messages || []).slice(0, 600)) if (m.body && has(m.body)) out.push({ ico: "💬", l: m.body.slice(0, 80), sub: `${nameOf(m.author_id)} · ${timeAgo(m.created_at)}`, run: () => go("chat") });
  return out.slice(0, 20);
}


/* ================= Notes (everyday notes; the encrypted ones live in Private notes) ================= */
const NOTE_COLORS = [["", "Default"], ["#FFF4C2", "Lemon"], ["#FFD9D2", "Peach"], ["#D9F2E3", "Mint"], ["#DCEBFF", "Sky"], ["#EADFFF", "Lilac"], ["#F1E6D6", "Sand"]];
const noteDark = () => matchMedia("(prefers-color-scheme: dark)").matches && document.documentElement.dataset.theme !== "light" || document.documentElement.dataset.theme === "dark" || ["midnight", "neon", "aurora", "royal", "forest"].includes(document.documentElement.dataset.style);
const noteBg = c => !c ? "" : noteDark() ? `background:color-mix(in srgb,${c} 16%,var(--surface));border-color:color-mix(in srgb,${c} 30%,var(--line))` : `background:${c};border-color:color-mix(in srgb,${c} 70%,#000 6%)`;
function noteBodyHtml(b, max = 0, id = "") {
  let lines = String(b || "").split("\n"); const more = max && lines.length > max; if (max) lines = lines.slice(0, max);
  const out = lines.map((l, i) => { const m = l.match(/^\s*[-*]\s\[( |x|X)\]\s?(.*)$/); if (m) return `<button class="nb-chk ${m[1] !== " " ? "on" : ""}" ${id ? `data-action="x-note-tick" data-id="${id}" data-v="${i}"` : "disabled"}><i></i><span>${esc(m[2])}</span></button>`;
    const b2 = l.match(/^\s*[-*•]\s+(.*)$/); if (b2) return `<div class="nb-li">• ${esc(b2[1])}</div>`; const h = l.match(/^#{1,3}\s+(.*)$/); if (h) return `<div class="nb-h">${esc(h[1])}</div>`;
    return l.trim() ? `<div>${esc(l).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')}</div>` : `<div class="nb-gap"></div>`; }).join("");
  return out + (more ? `<div class="nb-more">…</div>` : "");
}
/* ================= Health: water, calories, protein, 30-day meals ================= */
const myHealth = () => (S.db.health || []).find(h => h.user_id === me()) || null;
const todayWater = () => (S.db.health_days || []).find(d => d.user_id === me() && d.day === dkey())?.water_ml || 0;
const HEALTH_COLS = ["height_cm", "weight_kg", "age", "sex", "activity", "goal", "diet", "cuisine", "cuisines", "exclude", "likes", "budget", "wake", "sleep", "water_ml", "remind", "plan_seed", "plan_start"];
async function saveHealth(patch) {
  const cur = myHealth() || {}, row = { user_id: me(), updated_at: new Date().toISOString() };
  for (const k of HEALTH_COLS) if (k in cur) row[k] = cur[k];
  Object.assign(row, patch); if (!row.plan_start) row.plan_start = dkey();
  await upsert("health", row);
}
async function addWater(ml) {
  const d = (S.db.health_days || []).find(x => x.user_id === me() && x.day === dkey());
  const v = Math.max(0, Math.min(15000, (d?.water_ml || 0) + ml));
  const hh = myHealth(); await upsert("health_days", { user_id: me(), day: dkey(), water_ml: v, weight_kg: d?.weight_kg ?? null, target_ml: hh ? HL.needs(hh).water : (d?.target_ml ?? null), updated_at: new Date().toISOString() });
  const h = myHealth(), t = h ? HL.needs(h).water : 0; buzz(10);
  if (ml > 0) toast(t && v >= t && v - ml < t ? `💧 ${(v / 1000).toFixed(1)} L. Daily water done, well done!` : `💧 +${ml} ml · ${(v / 1000).toFixed(1)} L today`, ml > 0 ? () => addWater(-ml) : null);
}
function waterPill() {
  const h = myHealth(); if (!h?.weight_kg) return "";
  const t = HL.needs(h).water, v = todayWater();
  return `<button class="ap-water" data-action="x-water" data-v="250" title="Add a glass (250 ml)"><span>💧</span><b>${(v / 1000).toFixed(1)}</b>/${(t / 1000).toFixed(1)} L<i>＋</i></button>`;
}
const dropRing = (v, t) => { const pc = Math.min(1, v / t), r = 52, c = 2 * Math.PI * r;
  return `<svg class="h-ring" viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${r}" fill="none" stroke="var(--line)" stroke-width="11"/><circle cx="64" cy="64" r="${r}" fill="none" stroke="url(#hgr)" stroke-width="11" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pc)}" transform="rotate(-90 64 64)"/><defs><linearGradient id="hgr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs></svg>`; };
function waterRecordCard(h, n) {
  const H = HL.waterHistory(h, (S.db.health_days || []).filter(d => d.user_id === me()), dkey(), 30);
  const lab = { done: "Completed", part: "Partly done", miss: "Not completed", today: "Today, in progress", pre: "Before you started" };
  return `<section class="card wr-card"><div class="card-h"><h2>💧 Water record</h2><span class="sub">Last 30 days</span></div>
    <div class="wr-stats"><div><b class="num">${H.streak}</b><small>day streak</small></div><div class="ok"><b class="num">${H.done}</b><small>completed</small></div><div class="pt"><b class="num">${H.part}</b><small>partly</small></div><div class="ms"><b class="num">${H.missed}</b><small>not completed</small></div><div><b>${(H.avg / 1000).toFixed(1)} L</b><small>daily average</small></div></div>
    <div class="wr-grid">${H.days.map(x => `<span class="wr-d ${x.st}" title="${esc(x.d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }))}: ${x.st === "pre" ? lab.pre : `${((x.v || 0) / 1000).toFixed(1)} of ${(x.tg / 1000).toFixed(1)} L · ${lab[x.st]}`}"><i style="--p:${Math.round((x.pc || 0) * 100)}%"></i><small>${x.d.getDate()}</small></span>`).join("")}</div>
    <div class="wr-key"><span><i class="done"></i>Completed</span><span><i class="part"></i>60% or more</span><span><i class="miss"></i>Not completed</span><span><i class="today"></i>Today</span></div>
    ${(() => { const y = H.days[H.days.length - 2]; return y && y.st === "miss" ? `<p class="wr-note">Yesterday wasn't completed (${((y.v || 0) / 1000).toFixed(1)} of ${(y.tg / 1000).toFixed(1)} L). Today is a fresh start. 💪</p>` : y && y.st === "done" ? `<p class="wr-note ok">Yesterday: target reached. Nice! 🎉</p>` : ""; })()}</section>`;
}
function menuPrefsCard(h) {
  const cu = h.cuisines || [], ex = h.exclude || [], lk = h.likes || [], bud = h.budget || "balanced";
  const tags = (arr, kind) => arr.map((t, i) => `<span class="hp-tag ${kind}">${esc(t)}<button data-action="x-hp-rm" data-k="${kind}" data-v="${i}" aria-label="Remove ${esc(t)}">✕</button></span>`).join("");
  const sugg = (list, arr, kind) => list.filter(x => !arr.includes(x) && !HL.covered(x, ex)).slice(0, 10).map(x => `<button class="chip sm" data-action="x-hp-add" data-k="${kind}" data-v="${esc(x)}">+ ${esc(x)}</button>`).join("");
  return `<section class="card hp-card"><div class="card-h"><h2>🍽️ Menu preferences</h2><span class="sub">Your 30-day menu updates as you change these</span></div>
  <div class="hp-grid">
    <div class="hp-blk hp-cuis"><span class="hp-lab">Cuisine <small>pick as many as you like, tap one to choose regions</small></span><div class="hp-chips">
      <button class="chip ${!cu.length ? "on" : ""}" data-action="x-hp-cui" data-v="">🌍 All</button>${Object.entries(HL.CUISINE_CHIPS).map(([k, l]) => { const act = cu.some(c => c === k || c.startsWith(k + "-")), nr = cu.filter(c => c.startsWith(k + "-")).length; return `<button class="chip ${act ? "on" : ""}" data-action="x-hp-cui" data-v="${k}" aria-pressed="${act}">${esc(l)}${nr ? ` <span class="hp-n">${nr}</span>` : ""}</button>`; }).join("")}</div>
      ${Object.keys(HL.CUISINE_CHIPS).filter(k => cu.some(c => c === k || c.startsWith(k + "-"))).map(k => `<div class="hp-regs"><span>${esc(HL.cuisineName(k))}</span><button class="chip sm ${cu.includes(k) ? "on" : ""}" data-action="x-hp-reg" data-v="${k}">All ${esc(HL.cuisineName(k))}</button>${HL.REGIONS[k].map(([r, n]) => `<button class="chip sm ${cu.includes(r) ? "on" : ""}" data-action="x-hp-reg" data-v="${r}" aria-pressed="${cu.includes(r)}">${esc(n)}</button>`).join("")}</div>`).join("")}</div>
    <div class="hp-blk"><span class="hp-lab">Budget</span><div class="hp-seg">${Object.entries(HL.BUDGETS).map(([k, [ic, l, d]]) => `<button class="${bud === k ? "on" : ""}" data-action="x-hp-bud" data-v="${k}" title="${esc(d)}"><b>${ic} ${esc(l)}</b><small>${esc(d)}</small></button>`).join("")}</div></div>
    <div class="hp-blk"><span class="hp-lab">Don't include <small>allergies or dislikes, never in your menu</small></span>
      <div class="hp-tags">${tags(ex, "exclude") || `<small class="muted">Nothing excluded</small>`}</div>
      <form class="hp-add" data-form="x-hp" data-k="exclude"><input class="inp" id="hp-exclude" maxlength="30" placeholder="e.g. mushroom, dairy, nuts" autocomplete="off"><button class="btn ghost sm" type="submit">Exclude</button></form>
      <div class="hp-sugg">${sugg(HL.EXCLUDE_SUGGEST, ex, "exclude")}</div></div>
    <div class="hp-blk"><span class="hp-lab">I like <small>shown more often</small></span>
      <div class="hp-tags">${tags(lk, "likes") || `<small class="muted">Add a few favourites</small>`}</div>
      <form class="hp-add" data-form="x-hp" data-k="likes"><input class="inp" id="hp-likes" maxlength="30" placeholder="e.g. chicken, lentils, oats" autocomplete="off"><button class="btn ghost sm" type="submit">Add</button></form>
      <div class="hp-sugg">${sugg(HL.LIKE_SUGGEST, lk, "likes")}</div></div>
  </div></section>`;
}
async function hpChange(patch, msg) { U.mealDay = null; await saveHealth(patch); render(); if (msg) toast(msg); }
function healthForm(h) {
  h = h || { activity: "light", goal: "maintain", diet: "any", cuisine: "mixed", wake: "07:00", sleep: "23:00", remind: true };
  const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  const rec = h.weight_kg ? HL.waterTarget({ ...h, water_ml: null }) : null;
  return `<form class="card h-form" data-form="x-health"><div class="card-h"><h2>${myHealth() ? "Edit your details" : "Set up Health"}</h2></div>
  <p class="muted" style="margin:-4px 0 14px">Add these once. TaskerBay works out your daily water, calories and protein, and builds a 30-day meal plan. Only you can see them.</p>
  <div class="h-grid">
    <div class="field"><label for="h-ht">Height (cm)</label><input class="inp" id="h-ht" type="number" inputmode="decimal" min="90" max="250" step="0.5" required value="${h.height_cm ?? ""}" placeholder="e.g. 172"></div>
    <div class="field"><label for="h-wt">Weight (kg)</label><input class="inp" id="h-wt" type="number" inputmode="decimal" min="25" max="350" step="0.1" required value="${h.weight_kg ?? ""}" placeholder="e.g. 75"></div>
    <div class="field"><label for="h-age">Age</label><input class="inp" id="h-age" type="number" inputmode="numeric" min="13" max="110" value="${h.age ?? ""}" placeholder="Optional"></div>
    <div class="field"><label for="h-sex">Sex</label><select class="inp" id="h-sex"><option value="">Prefer not to say</option><option value="male" ${h.sex === "male" ? "selected" : ""}>Male</option><option value="female" ${h.sex === "female" ? "selected" : ""}>Female</option></select></div>
    <div class="field h-wide"><label for="h-act">How active are you?</label><select class="inp" id="h-act">${opt(HL.ACTIVITY, h.activity)}</select></div>
    <div class="field"><label for="h-goal">Goal</label><select class="inp" id="h-goal">${opt(HL.GOALS, h.goal)}</select></div>
    <div class="field"><label for="h-diet">Food</label><select class="inp" id="h-diet">${opt(HL.DIETS, h.diet)}</select></div>
    <div class="field"><label for="h-wl">Daily water (L)</label><input class="inp" id="h-wl" type="number" inputmode="decimal" min="0.5" max="6" step="0.1" value="${h.water_ml ? (h.water_ml / 1000).toFixed(1) : ""}" placeholder="${rec ? `Auto: ${(rec / 1000).toFixed(1)}` : "Auto"}"></div>
    <div class="field"><label for="h-wake">I wake up at</label><input class="inp" id="h-wake" type="time" value="${String(h.wake).slice(0, 5)}"></div>
    <div class="field"><label for="h-sleep">I go to bed at</label><input class="inp" id="h-sleep" type="time" value="${String(h.sleep).slice(0, 5)}"></div>
  </div>
  <label class="chk" style="margin-top:6px"><input type="checkbox" id="h-rem" ${h.remind !== false ? "checked" : ""}><span>Remind me to drink water<small>Small sips spread across your day. No reminder when you're already on track.</small></span></label>
  <div class="sheet-actions">${myHealth() ? `<button class="btn ghost" type="button" data-action="x-health-cancel">Cancel</button>` : ""}<button class="btn" type="submit">${myHealth() ? "Save" : "Create my plan"}</button></div></form>`;
}
function vHealth() {
  const h = myHealth();
  const head = `<div class="view-h"><div><h1>💧 Health</h1><p>Water through the day, your calories & protein, and a 30-day meal plan.</p></div>${h ? `<button class="btn ghost sm" data-action="x-health-edit">✎ Edit details</button>` : ""}</div>`;
  if (!h || U.healthEdit) return head + healthForm(h) + healthNote();
  const n = HL.needs(h), B = HL.bmi(h), v = todayWater(), slots = HL.waterSlots(h), nm = HL.nowMin(h);
  const nextI = slots.findIndex(s => s.min > nm), dueBy = slots.filter(s => s.min <= nm).length * (slots[0]?.ml || 0);
  const cu = HL.waterCatchup(h, v);
  const status = cu ? (cu.lastStretch ? `Last stretch: about ${cu.amt} ml now, ${cu.glasses} more by ${fmtTime(cu.end)}.` : `${cu.behind} ml behind, no stress. The rest of your day has been re-planned below.`) : v >= n.water ? "Done for today. Great job! 🎉" : v >= dueBy ? (nextI >= 0 ? `You're on track. Next sip around ${fmtTime(slots[nextI].at)}.` : "Almost there, one more glass before bed.") : (dueBy - v < 150 ? "A few sips now keeps you on track." : `A glass now (about ${Math.min(Math.round((dueBy - v) / 50) * 50, 350)} ml) gets you back on track.`);
  const plan = HL.mealPlan(h, n, me()), dayIdx = ((Math.floor((parseKey(dkey()) - parseKey(h.plan_start || dkey())) / 864e5) % 30) + 30) % 30;
  const sel = U.mealDay ?? dayIdx, D = plan[sel];
  const wts = (S.db.health_days || []).filter(d => d.user_id === me() && d.weight_kg).sort((a, b) => a.day.localeCompare(b.day)).slice(-30);
  return head + `<div class="h-wrap">
  <section class="card h-water">
    <div class="h-ringbox">${dropRing(v, n.water)}<div class="h-ringtxt"><b>${(v / 1000).toFixed(1)}</b><span>of ${(n.water / 1000).toFixed(1)} L</span></div></div>
    <div class="h-wside">
      <h2>Water today</h2><p class="h-status">${status}</p>
      <div class="h-add"><button class="btn ghost sm" data-action="x-water" data-v="150">+150 ml</button><button class="btn sm" data-action="x-water" data-v="250">💧 +250 ml</button><button class="btn ghost sm" data-action="x-water" data-v="500">+500 ml</button>${v ? `<button class="btn ghost sm" data-action="x-water" data-v="-250" title="Remove 250 ml">−</button>` : ""}</div>
      ${(() => { const sz = (lsGet("tb.waterSizes") || []).filter(x => ![150, 250, 500].includes(x)); return sz.length ? `<div class="h-sizes">${sz.map(x => `<button class="chip sm" data-action="x-water" data-v="${x}" title="Add ${x} ml">🍶 ${x >= 1000 ? (x / 1000) + " L" : x + " ml"}</button>`).join("")}</div>` : ""; })()}
      <form class="h-cust" data-form="x-water-c"><input class="inp" id="h-wc" type="text" inputmode="decimal" placeholder="Other amount: 330 ml, 0.6 L" autocomplete="off" aria-label="Custom amount in ml or litres"><button class="btn ghost sm" type="submit">Add</button></form>
      <label class="chk h-rem"><input type="checkbox" id="h-rem-tg" ${h.remind ? "checked" : ""}><span>Gentle reminders</span></label>
    </div>
    ${cu ? `<div class="h-cu"><div class="h-cu-h"><b>⚡ Catch-up plan</b><small>${cu.glasses} × ${cu.amt} ml, about every ${cu.gap} min until ${fmtTime(cu.end)}${h.remind ? " · we'll remind you" : ""}</small></div><div class="h-cu-row">${cu.plan.map((x, i) => `<span class="${i === 0 ? "nx" : ""}"><b>${i === 0 ? "Now" : fmtTime(x.at)}</b>${x.ml} ml</span>`).join("")}</div></div>` : ""}
    <div class="h-slots ${cu ? "dim" : ""}" aria-label="Today's sips">${slots.map((s, i) => `<span class="${v >= s.upto ? "ok" : s.min <= nm ? "due" : i === nextI ? "nx" : ""}"><b>${fmtTime(s.at)}</b>${s.ml} ml</span>`).join("")}</div>
  </section>
  <section class="card h-nums">
    <div class="card-h"><h2>Your daily numbers</h2><span class="sub">${esc(HL.GOALS[n.goal])}</span></div>
    <div class="h-tiles">
      <div><small>Calories</small><b>${n.kcal.toLocaleString()}</b><span>kcal</span></div>
      <div><small>Protein</small><b>${n.protein}</b><span>g</span></div>
      <div><small>Carbs</small><b>${n.carbs}</b><span>g</span></div>
      <div><small>Fat</small><b>${n.fat}</b><span>g</span></div>
    </div>
    <div class="h-bmi ${B?.tone || ""}"><span>BMI <b>${B?.v ?? "–"}</b></span><span>${esc(B?.label || "")}</span></div>
    <p class="muted h-small">Maintenance is about ${n.tdee.toLocaleString()} kcal for your height, weight${h.age ? ", age" : ""} and activity.${n.teen && h.goal === "lose" ? " Under 18, we keep calories at maintenance. Talk to a doctor before cutting calories." : ""}</p>
    <form class="h-wform" data-form="x-weight"><label for="h-nw">Today's weight</label><input class="inp" id="h-nw" type="number" inputmode="decimal" step="0.1" min="25" max="350" value="${h.weight_kg}"><span>kg</span><button class="btn ghost sm" type="submit">Update</button></form>
    ${wts.length > 1 ? `<div class="h-spark">${spark(wts.map(w => +w.weight_kg))}<small>${wts[0].weight_kg} → ${wts[wts.length - 1].weight_kg} kg</small></div>` : ""}
  </section>
  ${waterRecordCard(h, n)}
  ${menuPrefsCard(h)}
  <section class="card h-meals">
    <div class="card-h"><h2>30-day meal plan</h2><span class="sub">${esc(HL.DIETS[h.diet])} · ${esc((h.cuisines || []).length ? h.cuisines.map(HL.cuisineName).join(", ") : "All cuisines")} · ${esc(HL.BUDGETS[h.budget || "balanced"][1])}</span><button class="btn ghost sm" data-action="x-meal-new" style="margin-left:auto">↻ New menu</button></div>
    <div class="h-days">${plan.map((_, i) => `<button class="${i === sel ? "on" : ""} ${i === dayIdx ? "td" : ""}" data-action="x-meal-day" data-v="${i}">${i === dayIdx ? "Today" : `Day ${i + 1}`}</button>`).join("")}</div>
    <div class="h-mlist">${D.meals.map(m => `<div class="h-meal ${m.liked ? "liked" : ""}"><span class="h-slot">${HL.SLOT_LABEL[m.slot]}${m.region ? `<em class="h-reg">${esc(m.region)}</em>` : ""}<em class="h-cost" title="${["", "Budget-friendly", "Mid-range", "Premium"][m.cost]}">${"$".repeat(m.cost)}</em>${m.liked ? `<em class="h-like" title="Has something you like">♥</em>` : ""}</span><b>${esc(m.name)}</b><p>${m.parts.map(esc).join(" · ")}</p><small>${m.kcal} kcal · ${m.p} g protein</small></div>`).join("")}</div>
    ${D.empty.length ? `<p class="h-warn">⚠️ No ${D.empty.map(k => HL.SLOT_LABEL[k].toLowerCase()).join(" or ")} fits your exclusions. Remove one to get options.</p>` : D.few.length ? `<p class="h-warn">Only a few ${D.few.map(k => HL.SLOT_LABEL[k].toLowerCase()).join(" & ")} options fit your choices, so some repeat. Add a cuisine or remove an exclusion for more variety.</p>` : ""}
    <div class="h-tot"><span>Day total <b>${D.kcal.toLocaleString()} kcal</b> · <b>${D.p} g</b> protein</span>${D.boost ? `<span class="h-boost">💪 ${esc(D.boost)}</span>` : ""}</div>
  </section>
  </div>` + healthNote();
}
const healthNote = () => `<p class="muted h-note">These are general estimates for healthy adults, not medical advice. If you are pregnant, breastfeeding, have a medical condition (for example kidney or heart problems or diabetes), or take regular medicine, check your water and food targets with your doctor.</p>`;
function spark(a) { const mn = Math.min(...a), mx = Math.max(...a), W = 160, Hh = 36, r = mx - mn || 1; return `<svg viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}"><polyline fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" points="${a.map((v, i) => `${(i / (a.length - 1)) * (W - 4) + 2},${Hh - 3 - ((v - mn) / r) * (Hh - 6)}`).join(" ")}"/></svg>`; }
document.addEventListener("change", e => { if (e.target?.id === "h-rem-tg") saveHealth({ remind: e.target.checked }).then(() => toast(e.target.checked ? "Water reminders on." : "Water reminders off.")); });

function vMyNotes() {
  const q = (U.noteQ || "").toLowerCase(), tag = U.noteTag || "", arch = !!U.noteArch;
  let ns = (S.db.notes || []).filter(n => !!n.archived === arch);
  const tags = [...new Set((S.db.notes || []).filter(n => !n.archived).flatMap(n => n.tags || []))].sort();
  if (tag) ns = ns.filter(n => (n.tags || []).includes(tag));
  if (q) ns = ns.filter(n => `${n.title} ${n.body} ${(n.tags || []).join(" ")}`.toLowerCase().includes(q));
  ns.sort((a, b) => (b.pinned - a.pinned) || b.updated_at.localeCompare(a.updated_at));
  const card = n => { const cl = (n.body.match(/^\s*[-*]\s\[( |x|X)\]/gm) || []), done = cl.filter(x => /\[(x|X)\]/.test(x)).length;
    return `<div class="note-card" style="${noteBg(n.color)}" data-action="x-note-open" data-id="${n.id}" role="button" tabindex="0">${n.pinned ? `<span class="note-pin" title="Pinned">📌</span>` : ""}
      ${n.title ? `<h3>${esc(n.title)}</h3>` : ""}<div class="nb">${noteBodyHtml(n.body, 10, n.id)}</div>
      <div class="note-foot">${(n.tags || []).slice(0, 3).map(t => `<span>#${esc(t)}</span>`).join("")}${cl.length ? `<span>☑ ${done}/${cl.length}</span>` : ""}<small>${esc(timeAgo(n.updated_at))}</small></div></div>`; };
  return `<div class="view-h"><div><h1>📝 Notes</h1><p>Quick notes, ideas, checklists and anything you want to remember.</p></div><button class="btn" data-action="x-note-new">+ New note</button></div>
  <div class="note-bar"><input class="inp" id="note-q" type="search" placeholder="Search notes" value="${esc(U.noteQ || "")}" autocomplete="off">
    <div class="note-tags"><button class="chip ${!tag && !arch ? "on" : ""}" data-action="x-note-tag" data-v="">All</button>${tags.map(t => `<button class="chip ${tag === t ? "on" : ""}" data-action="x-note-tag" data-v="${esc(t)}">#${esc(t)}</button>`).join("")}<button class="chip ${arch ? "on" : ""}" data-action="x-note-arch">🗄 Archive</button></div></div>
  ${ns.length ? `${!arch && ns.some(n => n.pinned) ? `<h4 class="note-sec">Pinned</h4><div class="note-grid">${ns.filter(n => n.pinned).map(card).join("")}</div><h4 class="note-sec">Others</h4>` : ""}<div class="note-grid">${ns.filter(n => arch || !n.pinned).map(card).join("")}</div>`
    : (q || tag ? emptyBox("No matching notes", "Try another word or tag.") : arch ? emptyBox("Archive is empty", "Archived notes appear here.") : `<div class="note-empty"><div style="font-size:42px">📝</div><h3>Your first note</h3><p class="muted">Jot ideas, meeting points, shopping lists or anything else. Tap a starter or + New note.</p>
      <div class="starters">${[["💡 Ideas", "Ideas", ""], ["🛒 Shopping list", "Shopping list", "- [ ] "], ["📞 Call notes", "Call notes", ""], ["✅ Checklist", "Checklist", "- [ ] "]].map(([l, t, b]) => `<button class="chip" data-action="x-note-new" data-t="${esc(t)}" data-b="${esc(b)}">${l}</button>`).join("")}</div></div>`)}`;
}
let noteSaveT = null;
function noteSheet(n) {
  const isNew = !n; n = n || { id: uuid(), user_id: me(), title: U.noteSeed?.t || "", body: U.noteSeed?.b || "", color: "", pinned: false, tags: [], archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  U.noteSeed = null; U.sheet = { type: "note", id: n.id, isNew, draft: n };
  openSheet(`<div class="note-ed" style="${noteBg(n.color)}">
    <input class="note-ti" id="ne-t" maxlength="200" placeholder="Title" value="${esc(n.title)}" aria-label="Title">
    <textarea class="note-tx" id="ne-b" placeholder="Start writing… Use “- [ ]” for a checklist." aria-label="Note">${esc(n.body)}</textarea>
    <div class="field" style="margin:6px 0"><input class="inp" id="ne-tags" placeholder="Tags, separated by commas (e.g. work, ideas)" value="${esc((n.tags || []).join(", "))}"></div>
    <div class="note-colors">${NOTE_COLORS.map(([c, l]) => `<button type="button" class="${(n.color || "") === c ? "on" : ""}" data-ncol="${c}" style="--c:${c || "var(--surface)"}" aria-label="${l}" title="${l}"></button>`).join("")}</div>
    <div class="note-tools"><button class="btn ghost sm" id="ne-check">☑ Checklist</button><button class="btn ghost sm" id="ne-pin">${n.pinned ? "📌 Unpin" : "📌 Pin"}</button><button class="btn ghost sm" id="ne-task">➕ Make a task</button>${navigator.share ? `<button class="btn ghost sm" id="ne-share">↗ Share</button>` : `<button class="btn ghost sm" id="ne-copy">⧉ Copy</button>`}
      ${isNew ? "" : `<button class="btn ghost sm" id="ne-arch">${n.archived ? "↩ Unarchive" : "🗄 Archive"}</button><button class="btn ghost sm red" id="ne-del">🗑 Delete</button>`}</div>
    <p class="muted note-saved" id="ne-st">${isNew ? "Saves as you type" : "Saved · " + esc(timeAgo(n.updated_at))}</p></div>`);
  const ta = $("#ne-b"), grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 4, innerHeight * 0.55) + "px"; }; grow();
  const patch = () => ({ title: $("#ne-t").value.trim().slice(0, 200), body: ta.value.slice(0, 30000), tags: $("#ne-tags").value.split(",").map(x => x.trim().replace(/^#/, "").toLowerCase()).filter(Boolean).slice(0, 8), color: U.sheet.draft.color || "", pinned: !!U.sheet.draft.pinned });
  const save = async () => { clearTimeout(noteSaveT); const P = patch(); const cur = (S.db.notes || []).find(x => x.id === n.id);
    if (!cur) { if (!P.title && !P.body.trim()) return; await insert("notes", { ...U.sheet.draft, ...P, updated_at: new Date().toISOString() }); }
    else if (cur.title !== P.title || cur.body !== P.body || cur.color !== P.color || cur.pinned !== P.pinned || (cur.tags || []).join() !== P.tags.join()) await update("notes", cur, { ...P, updated_at: new Date().toISOString() });
    const st = $("#ne-st"); if (st) st.textContent = "Saved"; };
  U.sheet.save = save;
  const queue = () => { const st = $("#ne-st"); if (st) st.textContent = "Saving…"; clearTimeout(noteSaveT); noteSaveT = setTimeout(save, 700); };
  ["#ne-t", "#ne-b", "#ne-tags"].forEach(sel => $(sel).addEventListener("input", () => { if (sel === "#ne-b") grow(); queue(); }));
  ta.addEventListener("keydown", e => { if (e.key !== "Enter") return; const pos = ta.selectionStart, line = ta.value.slice(0, pos).split("\n").pop(), m = line.match(/^(\s*[-*]\s(\[[ xX]\]\s)?)/); if (!m) return;
    if (line.trim() === m[1].trim()) { e.preventDefault(); ta.setRangeText("", pos - line.length, pos, "end"); queue(); return; }
    e.preventDefault(); const ins = "\n" + m[1].replace(/\[[xX]\]/, "[ ]"); ta.setRangeText(ins, pos, pos, "end"); grow(); queue(); });
  $$("[data-ncol]").forEach(b => b.onclick = () => { U.sheet.draft.color = b.dataset.ncol; $$("[data-ncol]").forEach(x => x.classList.toggle("on", x === b)); $(".note-ed").setAttribute("style", noteBg(b.dataset.ncol)); queue(); });
  $("#ne-check").onclick = () => { const pos = ta.selectionStart, before = ta.value.slice(0, pos); ta.setRangeText((before && !before.endsWith("\n") ? "\n" : "") + "- [ ] ", pos, pos, "end"); ta.focus(); grow(); queue(); };
  $("#ne-pin").onclick = () => { U.sheet.draft.pinned = !U.sheet.draft.pinned; $("#ne-pin").textContent = U.sheet.draft.pinned ? "📌 Unpin" : "📌 Pin"; queue(); };
  $("#ne-task").onclick = async () => { await save(); const P = patch(), title = P.title || P.body.split("\n").find(l => l.trim())?.replace(/^\s*[-*]\s(\[[ xX]\]\s)?/, "").trim() || "Note"; const pq = parseQuick(title);
    const t = await E.createTask({ title: (pq.title || title).slice(0, 200), due_date: pq.due_date || null, due_time: pq.due_time || null, priority: "Medium", notes: P.body.slice(0, 4000), assignee_id: me(), remind_before: 0 }); toast(`Task added: “${(t?.title || title).slice(0, 40)}”.`); };
  const txt = () => { const P = patch(); return [P.title, P.body].filter(Boolean).join("\n\n"); };
  $("#ne-share")?.addEventListener("click", async () => { try { await navigator.share({ title: patch().title || "Note", text: txt() }); } catch {} });
  $("#ne-copy")?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(txt()); toast("Copied."); } catch { toast("Couldn't copy."); } });
  $("#ne-arch")?.addEventListener("click", async () => { await save(); const cur = (S.db.notes || []).find(x => x.id === n.id); if (cur) { await update("notes", cur, { archived: !cur.archived, pinned: false }); toast(cur.archived ? "Archived." : "Moved back to notes.", () => update("notes", cur, { archived: !cur.archived })); } U.sheet.save = null; closeSheet(); });
  $("#ne-del")?.addEventListener("click", async () => { clearTimeout(noteSaveT); const cur = (S.db.notes || []).find(x => x.id === n.id); U.sheet.save = null; closeSheet(); if (cur) { await remove("notes", cur); toast("Note deleted.", () => insert("notes", cur)); } });
  if (isNew) setTimeout(() => { if (n.title) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } else $("#ne-t").focus(); }, 120);
}
document.addEventListener("input", e => { if (e.target?.id !== "note-q") return; U.noteQ = e.target.value; clearTimeout(U.noteQT); U.noteQT = setTimeout(() => { render(); const i = $("#note-q"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 160); });

/* ---- actions & forms ---- */
document.addEventListener("click", e => { const b = e.target.closest?.("[data-fbk]"); if (!b) return; b.parentElement.querySelectorAll("[data-fbk]").forEach(x => x.classList.toggle("on", x === b)); });
async function xAction(act, a, id) {
  const now = () => new Date().toISOString();
  switch (act) {
    case "x-voice": { const v = a.dataset.v; if (v === "phone") lsSet("tb.cloudVoice", false); else { lsSet("tb.cloudVoice", true); lsSet("tb.kaiVoice", v); U.cloudVoiceBroken = false; } $$('[data-action="x-voice"]').forEach(b => b.classList.toggle("on", b === a)); unlockTTS(); speakLong(v === "phone" ? "This is your phone's voice." : "Hi, I'm KAI. This is how I'll sound."); return true; }
    case "x-ext": extSheet(a.dataset.v); return true;
    case "x-tour": tourShow(0); return true;
    case "x-cal-day": { const k = a.dataset.v, mon = d => { const x = parseKey(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }; U.planWeek = Math.round((mon(k) - mon(dkey())) / (7 * 864e5)); U.planDay = k; go("plan"); return true; }
    case "x-nav-edit": go("settings"); setTimeout(() => $("#menu-card")?.scrollIntoView({ behavior: "smooth", block: "start" }), 250); return true;
    case "x-nav-reset": navChanged({ nav: null, tabs: null }); toast("Menu reset."); return true;
    case "x-nav-add": { const n = navList(), at = n.indexOf("more"); n.splice(at < 0 ? n.length : at, 0, a.dataset.v); navChanged({ nav: n }); return true; }
    case "x-nav-rm": { const n = navList(); n.splice(+a.dataset.v, 1); navChanged({ nav: n }); return true; }
    case "x-nav-mv": { const n = navList(), i = +a.dataset.v, j = i + +a.dataset.d; if (j < 0 || j >= n.length) return true; [n[i], n[j]] = [n[j], n[i]]; navChanged({ nav: n }); return true; }
    case "x-hp-cui": { const h = myHealth(); if (!h) return true; const v = a.dataset.v; let c = (h.cuisines || []).slice(); const act = c.some(x => x === v || x.startsWith(v + "-"));
      if (!v) c = []; else c = act ? c.filter(x => x !== v && !x.startsWith(v + "-")) : [...c, v]; await hpChange({ cuisines: c }); return true; }
    case "x-hp-reg": { const h = myHealth(); if (!h) return true; const v = a.dataset.v, par = v.split("-")[0]; let c = (h.cuisines || []).slice();
      if (!v.includes("-")) c = [...c.filter(x => !x.startsWith(par + "-") && x !== par), par];
      else { c = c.filter(x => x !== par); c = c.includes(v) ? c.filter(x => x !== v) : [...c, v]; if (!c.some(x => x.startsWith(par + "-"))) c.push(par); }
      await hpChange({ cuisines: c }); return true; }
    case "x-hp-bud": await hpChange({ budget: a.dataset.v }, `Menu set to ${HL.BUDGETS[a.dataset.v][1].toLowerCase()}.`); return true;
    case "x-hp-add": case "x-hp-rm": { const h = myHealth(); if (!h) return true; const k = a.dataset.k; let arr = (h[k] || []).slice();
      if (act === "x-hp-add") { const v = a.dataset.v.toLowerCase(); if (!arr.includes(v)) arr.push(v); if (k === "likes" && (h.exclude || []).includes(v)) { toast(`“${v}” is excluded. Remove it there first.`); return true; } } else arr.splice(+a.dataset.v, 1);
      await hpChange({ [k]: arr.slice(0, 40) }, act === "x-hp-add" && k === "exclude" ? `“${a.dataset.v}” won't appear in your menu.` : ""); return true; }
    case "x-water": await addWater(+a.dataset.v || 250); return true;
    case "x-health-edit": U.healthEdit = true; render(); return true;
    case "x-health-cancel": U.healthEdit = false; render(); return true;
    case "x-meal-day": U.mealDay = +a.dataset.v; render(); return true;
    case "x-meal-new": { const h = myHealth(); if (!h) return true; U.mealDay = null; await saveHealth({ plan_seed: (h.plan_seed || 1) + 1, plan_start: dkey() }); toast("Fresh 30-day menu ready. Day 1 is today."); return true; }
    case "x-note-new": U.noteSeed = a.dataset.t ? { t: a.dataset.t, b: a.dataset.b || "" } : null; noteSheet(null); return true;
    case "x-note-open": { const n = (S.db.notes || []).find(x => x.id === id); if (n) noteSheet(n); return true; }
    case "x-note-tag": U.noteTag = a.dataset.v || ""; U.noteArch = false; render(); return true;
    case "x-note-arch": U.noteArch = !U.noteArch; U.noteTag = ""; render(); return true;
    case "x-note-tick": { const n = (S.db.notes || []).find(x => x.id === id); if (!n) return true; const L = n.body.split("\n"), i = +a.dataset.v; if (!L[i]) return true; L[i] = L[i].replace(/\[( |x|X)\]/, m => m === "[ ]" ? "[x]" : "[ ]"); await update("notes", n, { body: L.join("\n"), updated_at: new Date().toISOString() }); if (/\[x\]/.test(L[i])) buzz(8); return true; }
    case "x-style": { const swap = () => { lsSet("tb.look", { ...look(), style: a.dataset.v, accent: "auto" }); lookChanged(); applyLook(); render(); }; if (document.startViewTransition && look().fx !== "off" && !reduced) document.startViewTransition(swap); else swap(); buzz(10); return true; }
    case "x-look": { const L0 = look(), k = a.dataset.k, v = a.dataset.v; L0[k] = k === "dense" ? v === "1" : v; lsSet("tb.look", L0); lookChanged(); applyLook(); render(); return true; }
    case "x-starter": await runStarter(a.dataset.k, a.dataset.v); return true;
    case "x-phase-hide": lsSet("tb.phaseHide", dkey()); render(); return true;
    case "x-roll": { const nk = a.dataset.v, today = dkey(), mine = t => t.assignee_id === me() || (!t.assignee_id && t.created_by === me()); const list = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && mine(t) && t.due_date && t.due_date <= today); const before = list.map(t => [t.id, t.due_date]);
      a.disabled = true; for (const t of list) await E.changeTask(t, { due_date: nk }); buzz(15); toast(`Moved ${list.length} to ${parseKey(nk).toLocaleDateString("en-GB", { weekday: "long" })}. Rest well 🌙`, async () => { for (const [tid, d] of before) { const t = task(tid); if (t) await E.changeTask(t, { due_date: d }); } }); return true; }
    case "x-ch-new": chSheet(); return true;
    case "x-ch-join": { const c = S.db.challenges.find(x => x.id === id); if (!c) return true; await insert("challenge_members", { challenge_id: c.id, user_id: me(), workspace_id: c.workspace_id, joined_at: new Date().toISOString() }); toast(`You joined “${c.title}”. Good luck!`); return true; }
    case "x-ch-leave": { const m = S.db.challenge_members.find(x => x.challenge_id === id && x.user_id === me()); if (m) { await remove("challenge_members", m); toast("You left the challenge."); } return true; }
    case "x-ch-del": { const c = S.db.challenges.find(x => x.id === id); if (!c) return true; await remove("challenges", c); S.db.challenge_members = S.db.challenge_members.filter(x => x.challenge_id !== id); S.db.challenge_checkins = S.db.challenge_checkins.filter(x => x.challenge_id !== id); toast("Challenge deleted."); render(); return true; }
    case "x-ch-check": { const c = S.db.challenges.find(x => x.id === id); if (!c) return true; const ex = S.db.challenge_checkins.find(x => x.challenge_id === id && x.user_id === me() && x.day === dkey());
      if (ex) await remove("challenge_checkins", ex); else { await insert("challenge_checkins", { challenge_id: id, user_id: me(), workspace_id: c.workspace_id, day: dkey(), created_at: new Date().toISOString() }); buzz(15); const n = chDays(c, me()).length; toast(n >= c.days ? `🏆 You completed “${c.title}”!` : `${c.emoji} Day done! ${n}/${c.days}`); } return true; }
    case "x-trip-open": U.tripId = id; render(); scrollTo(0, 0); return true;
    case "x-trip-back": U.tripId = null; render(); return true;
    case "x-trip-pdf": { const t = (S.db.trips || []).find(x => x.id === U.tripId); if (t) await tripPdf(t, a); return true; }
    case "x-trip-del": { const t = (S.db.trips || []).find(x => x.id === U.tripId); if (!t) return true; await remove("trips", t); U.tripId = null; toast("Trip deleted.", () => insert("trips", t)); render(); return true; }
    case "x-tp-check": { const t = (S.db.trips || []).find(x => x.id === U.tripId); if (!t) return true; const ck = { ...(t.data.checked || {}) }; ck[a.dataset.v] = !ck[a.dataset.v]; a.classList.toggle("on", ck[a.dataset.v]); await update("trips", t, { data: { ...t.data, checked: ck } }); return true; }
    case "x-trip-add": {
      const t = (S.db.trips || []).find(x => x.id === U.tripId), P = t?.data.plan, F = t?.data.form || {}; if (!P) return true; a.disabled = true;
      const list = { id: uuid(), workspace_id: S.wsId, name: `🧳 Packing: ${t.place}`.slice(0, 60), icon: "🧳", position: (S.db.shared_lists || []).length, created_by: me(), created_at: new Date().toISOString() };
      await insert("shared_lists", list);
      let pos = Date.now(); for (const it of P.packing) await insert("list_items", { id: uuid(), list_id: list.id, workspace_id: S.wsId, text: String(it).slice(0, 200), qty: "", done: false, done_by: null, done_at: null, position: pos++, created_by: me(), created_at: new Date().toISOString() });
      const tot = P.budget.reduce((n, b) => n + b.amount, 0), work = F.purpose === "Work trip" || F.purpose === "Conference";
      const notes = [`${t.start_day} → ${t.end_day}${F.who ? " · " + F.who : ""} · ${F.purpose || ""}`, P.stay ? "Stay: " + P.stay : "", ...P.days.map((d, i) => `Day ${i + 1} (${fmtTripDate(d.date)}) ${d.theme}: ` + d.items.map(x => `${x.time ? x.time + " " : ""}${x.name}`).join(" → ")), P.budget.length ? `Budget (${P.currency}): ` + P.budget.map(b => `${b.item} ${b.amount}`).join(", ") + ` · total ${tot}` : "", P.tip ? "Tip: " + P.tip : ""].filter(Boolean).join("\n");
      const parent = await E.createTask({ title: `✈️ Trip to ${t.place}`.slice(0, 200), due_date: t.start_day, priority: "Medium", area: work ? "Work" : "Personal", assignee_id: me(), notes: notes.slice(0, 4000) });
      for (const x of P.todos) await E.createTask({ title: x.title, due_date: x.due, priority: "Medium", area: parent.area, assignee_id: me(), parent_id: parent.id, remind_before: 0 }, 1);
      await insert("important_dates", { id: uuid(), user_id: me(), created_at: new Date().toISOString(), title: `✈️ Trip to ${t.place}`.slice(0, 160), kind: "other", date: t.start_day, yearly: false, remind: [7, 1], note: `Back ${t.end_day}` });
      await update("trips", t, { data: { ...t.data, added: true } });
      buzz(15); toast(`Added: ${P.packing.length} packing items, ${P.todos.length} tasks and a countdown.`); render(); return true;
    }
    case "x-inv-copy": { const u = inviteURL(a.dataset.v); try { await navigator.clipboard.writeText(u); toast("Invite link copied."); } catch (e) { prompt("Copy this link", u); } return true; }
    case "x-inv-share": { try { await navigator.share({ title: "Join me on TaskerBay", text: "Here's your TaskerBay invite:", url: inviteURL(a.dataset.v) }); } catch (e) {} return true; }
    case "x-inv-revoke": { try { await api.rpc("revoke_invite", { iid: +id }); U.inv = undefined; if (U.newInv) U.newInv = null; toast("Invite link revoked."); render(); } catch (e) { toast(e.message); } return true; }
    case "x-autoext": { try { await api.rpc("set_auto_extend", { on_off: a.dataset.v === "1" }); U.flags = undefined; toast(a.dataset.v === "1" ? "Auto-extend is on." : "Auto-extend is off."); render(); } catch (e) { toast(e.message); } return true; }
    case "x-fb-done": { try { await api.rpc("set_feedback_status", { fid: +id, st: "done" }); const f = (U.fb || []).find(x => x.id == id); if (f) f.status = "done"; render(); } catch (e) { toast(e.message); } return true; }
    case "x-sum-now": unlockTTS(); summaryOpen(false); return true;
    case "x-sum-play": unlockTTS(); if (U.sum?.playing) { stopSpeaking(); U.sum.playing = false; summarySheet(); } else if (U.sum?.speak) { U.sum.playing = true; U.sum.blocked = false; summarySheet(); speakLong(U.sum.speak, () => { if (U.sum) { U.sum.playing = false; if (U.sheet?.type === "summary") summarySheet(); } }); } return true;
    case "x-sum-close": stopSpeaking(); closeSheet(); return true;
    case "x-sum-day": { const pr = profile(me()) || {}, d = new Set(pr.summary_days || [0, 1, 2, 3, 4, 5, 6]), v = +a.dataset.v; d.has(v) ? d.delete(v) : d.add(v); a.classList.toggle("on"); await saveSummary({ summary_days: [...d].sort() }); return true; }
    case "x-kai-copy": try { await navigator.clipboard.writeText("https://taskerbay.com/#kai"); toast("Link copied."); } catch { toast("Copy it from the box."); } return true;
    case "x-ask": wakeStop(); unlockTTS(); askSheet(); if (a.closest(".topbar, .hello-btns, .ap-kaiT") && !U.ask.listening && lsGet("tb.askAutoMic") !== false) { if (micMode() === "keyboard") askDictate(); else if (SPEECH) setTimeout(askListen, 250); } return true;
    case "x-ask-ex": unlockTTS(); askRun(a.textContent); return true;
    case "x-ask-read": { unlockTTS(); const x = U.ask?.log[+a.dataset.i]; if (x) { U.ask.speaking = true; askSheet(); speakLong(x.a.say); } return true; }
    case "x-ask-hush": stopSpeaking(); askSheet(); return true;
    case "x-ask-act": await askAct(+a.dataset.i); return true;
    case "x-ask-mic": unlockTTS(); if (micMode() === "keyboard" || !SPEECH) askDictate(); else askListen(); return true;
    case "x-mic-mode": lsSet("tb.micMode", micMode() === "keyboard" ? "builtin" : "keyboard"); U.ask.dictate = false; askSheet(); toast(micMode() === "keyboard" ? "Using your keyboard's dictation. No more permission pop-ups." : "TaskerBay will listen directly. Your phone may ask for the microphone."); return true;
    case "x-ask-mute": U.ask.muted = !U.ask.muted; lsSet("tb.askMute", U.ask.muted); stopSpeaking(); askSheet(); toast(U.ask.muted ? "Spoken answers off." : "Spoken answers on."); return true;
    case "x-ask-cmd": if (U.cmd) cmdPreview(U.cmd); return true;
    case "x-cmd-run": await cmdRun(); return true;
    case "x-cmd-cancel": U.cmd = null; closeSheet(); return true;
    case "x-brief": wakeStop(); unlockTTS(); briefStart(); return true;
    case "x-brief-do": await briefDo(a.dataset.v); return true;
    case "x-brief-mute": if (U.brief) { U.brief.muted = !U.brief.muted; try { speechSynthesis.cancel(); U.brief.rec?.abort?.(); } catch {} U.brief.token++; briefSheet(); } return true;
    case "x-brief-stop": await briefDo("stop"); return true;
    case "x-sim-move": { const d = $("#nt-due"); if (d) { d.value = a.dataset.v; $$("#sheet [data-quickdue] .pick").forEach(x => x.classList.toggle("on", x.dataset.v === d.value)); ntSim(); } return true; }
    case "x-wall-exit": wallOff(); go("more"); return true;
    case "x-scan": scanSheet(id); return true;
    case "x-scan-again": scanSheet(id); return true;
    case "x-tr": translateMsg(id); return true;
    case "x-guard": lsSet("tb.focusGuard", !guardOn()); render(); return true;
    case "x-bill-new": billSheet(); return true;
    case "x-bill": billSheet(S.db.bills.find(b => b.id === id)); return true;
    case "x-bill-del": { const b = S.db.bills.find(x => x.id === id); closeSheet(); await remove("bills", b); toast("Bill deleted.", () => insert("bills", b)); return true; }
    case "x-bill-paid": {
      const b = S.db.bills.find(x => x.id === id); if (!b) return true;
      const ex = { id: uuid(), user_id: me(), title: b.name, amount: +b.amount, flow: "out", category: b.category || "Bills", date: dkey(), paid_by: b.autopay ? "Autopay" : "Card", note: "Bill", created_at: now() };
      const before = { next_due: b.next_due, last_paid: b.last_paid, last_reminded: b.last_reminded }, nd = advanceDue(b.next_due, b.cadence);
      await update("bills", b, { last_paid: dkey(), next_due: nd, last_reminded: null });
      if (+b.amount > 0) await insert("expenses", ex);
      buzz(15); const r = a.getBoundingClientRect(); burst(r.left + r.width / 2, r.top, 14);
      toast(`${b.name} paid${+b.amount > 0 ? " · added to your spending" : ""} · next due ${shortDate(nd)}.`, async () => { await update("bills", S.db.bills.find(x => x.id === id), before); if (+b.amount > 0) await remove("expenses", ex); });
      return true;
    }
    case "x-goal-new": goalSheet(); return true;
    case "x-goal": goalSheet(S.db.savings_goals.find(g => g.id === id)); return true;
    case "x-goal-add": goalMoneySheet(S.db.savings_goals.find(g => g.id === id), a.dataset.out === "1"); return true;
    case "x-goal-del": { const g = S.db.savings_goals.find(x => x.id === id); closeSheet(); await remove("savings_goals", g); toast("Goal deleted.", () => insert("savings_goals", g)); return true; }
    case "x-sp-new": splitSheet(); return true;
    case "x-sp-open": U.splitId = id; render(true); scrollTo({ top: 0 }); return true;
    case "x-sp-back": U.splitId = null; render(true); return true;
    case "x-sp-edit": splitSheet(S.db.split_groups.find(g => g.id === id)); return true;
    case "x-sp-del": { const g = S.db.split_groups.find(x => x.id === id); closeSheet(); U.splitId = null; await remove("split_groups", g); toast("Split deleted.", () => insert("split_groups", g)); return true; }
    case "x-sp-item": { const g = S.db.split_groups.find(x => x.id === id); if (!g) return true; if ((g.people || []).length < 2) { toast("Add at least two people first (Edit)."); return true; } splitItemSheet(g, (g.items || []).find(i => i.id === a.dataset.item)); return true; }
    case "x-sp-item-del": { const g = S.db.split_groups.find(x => x.id === id); closeSheet(); await update("split_groups", g, { items: (g.items || []).filter(i => i.id !== a.dataset.item) }); toast("Cost removed."); return true; }
    case "x-sp-settle": { const g = S.db.split_groups.find(x => x.id === id); await update("split_groups", g, { settled: [...(g.settled || []), { from: a.dataset.from, to: a.dataset.to, amount: +a.dataset.amt, date: dkey() }] }); buzz(15); toast("Marked as paid."); return true; }
    case "x-sp-unsettle": { const g = S.db.split_groups.find(x => x.id === id), s = [...(g.settled || [])]; s.splice(+a.dataset.i, 1); await update("split_groups", g, { settled: s }); toast("Payment removed."); return true; }
    case "x-sp-copy": {
      const g = S.db.split_groups.find(x => x.id === id), c = splitCalc(g);
      const txt = `${g.name} · ${mny(c.total, g.currency)} spent\n\nTo settle up:\n${c.moves.map(m => `• ${spName(g, m.from)} pays ${spName(g, m.to)} ${mny(m.amount, g.currency)}`).join("\n")}\n\n(worked out with TaskerBay)`;
      try { await navigator.clipboard.writeText(txt); toast("Copied. Paste it in WhatsApp or anywhere."); } catch { toast("Couldn't copy here."); } return true;
    }
    case "x-dt-new": dateSheet(); return true;
    case "x-dt": dateSheet(S.db.important_dates.find(x => x.id === id)); return true;
    case "x-dt-rem": a.classList.toggle("on"); return true;
    case "x-dt-del": { const x = S.db.important_dates.find(y => y.id === id); closeSheet(); await remove("important_dates", x); toast("Date deleted.", () => insert("important_dates", x)); return true; }
    case "x-rv-move": { const t = task(id); if (!t) return true; const v = a.dataset.v, nd = v === "none" ? null : v === "mon" ? dkey(addDays(new Date(), ((8 - new Date().getDay()) % 7) || 7)) : dkey(addDays(new Date(), 1)); await E.changeTask(t, { due_date: nd, ...(nd ? {} : { due_time: null }) }); toast(nd ? `Moved to ${dayName(nd)}.` : "Date removed."); return true; }
    case "x-rv-done": { const t = task(id); if (!t) return true; await E.changeTask(t, { stage: E.doneStage(E.workflowOf(t)) }); buzz(15); toast("Done ✅"); return true; }
    case "x-rv-top": { const tp = top3(); setTop3(tp.includes(id) ? tp.filter(x => x !== id) : [...tp, id]); render(); return true; }
    case "x-rv-finish": lsSet(`tb.review.${S.user?.id}.${reviewWeek()}`, 1); toast("Review saved. Have a good week!"); go("today"); return true;
    case "x-mt-preview": { U.mtText = $("#mt-notes").value; U.mtTitle = $("#mt-title").value.trim(); U.mtRows = mtParse(U.mtText); if (!U.mtRows.length) toast("Type at least one action."); render(); return true; }
    case "x-mt-clear": U.mtRows = []; U.mtText = ""; U.mtTitle = ""; render(); return true;
    case "x-mt-create": {
      const rows = (U.mtRows || []).filter(r => r.on); if (!rows.length) return true;
      const group = $("#mt-group")?.checked, title = ($("#mt-title")?.value.trim()) || `Meeting ${new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
      a.disabled = true;
      const parent = group ? await E.createTask({ title, area: rows[0].area, priority: "Medium", assignee_id: me() }) : null;
      for (const r of rows) await E.createTask({ title: r.title, due_date: r.due_date, due_time: r.due_time, priority: r.priority, area: r.area, assignee_id: r.assignee, parent_id: parent?.id || null, remind_before: 0 }, parent ? 1 : 0);
      U.mtRows = []; U.mtText = ""; U.mtTitle = ""; buzz(15); toast(`${rows.length} task${rows.length === 1 ? "" : "s"} created${rows.some(r => r.assignee !== me()) ? " and assigned" : ""}.`); go("tasks"); return true;
    }
    case "x-room": U.chatRoom = a.dataset.v; render(); return true;
    case "x-poll": pollSheet(a.dataset.room || null); return true;
    case "x-poll-more": { const box = $("#po-opts"); if (box.children.length < 8) box.insertAdjacentHTML("beforeend", `<input class="inp po-opt" maxlength="80" placeholder="Option ${box.children.length + 1} (optional)" style="margin-bottom:6px">`); return true; }
    case "x-vote": { const opt = +a.dataset.v, cur = (S.db.chat_votes || []).find(v => v.message_id === id && v.user_id === me()); if (cur && cur.option === opt) await remove("chat_votes", cur); else await upsert("chat_votes", { message_id: id, user_id: me(), workspace_id: S.wsId, option: opt, created_at: now() }); buzz(8); return true; }
    case "x-fc-del": { const c = S.db.fund_comments.find(x => x.id === id); if (!c) return true; await remove("fund_comments", c); const x = S.db.fund_entries.find(e => e.id === c.entry_id); if (x) fundEntrySheet(fundOf(x.project_id), x); return true; }
  }
  return false;
}
async function xSubmit(kind, f) {
  const now = new Date().toISOString(), isNew = f.dataset.new === "1", id = f.dataset.id;
  if (kind === "x-hp") { const k = f.dataset.k, inp = $("#hp-" + k), h = myHealth(); if (!h || !inp) return true; const vals = inp.value.split(/[,;]+/).map(x => x.trim().toLowerCase()).filter(x => x.length > 1 && x.length <= 30);
    if (!vals.length) return true; const arr = [...new Set([...(h[k] || []), ...vals])]; if (k === "likes") { const clash = vals.filter(v => (h.exclude || []).includes(v)); if (clash.length) { toast(`“${clash[0]}” is excluded. Remove it there first.`); return true; } }
    inp.value = ""; await hpChange({ [k]: arr.slice(0, 40) }, k === "exclude" ? `${vals.join(", ")} won't appear in your menu.` : "Got it. You'll see these more often."); return true; }
  if (kind === "x-health") { const num = id => { const v = parseFloat($("#" + id).value); return Number.isFinite(v) ? v : null; };
    const wl = num("h-wl"), row = { height_cm: num("h-ht"), weight_kg: num("h-wt"), age: num("h-age") ? Math.round(num("h-age")) : null, sex: $("#h-sex").value || null, activity: $("#h-act").value, goal: $("#h-goal").value, diet: $("#h-diet").value, water_ml: wl ? Math.round(wl * 1000) : null, wake: $("#h-wake").value || "07:00", sleep: $("#h-sleep").value || "23:00", remind: $("#h-rem").checked };
    if (!row.height_cm || !row.weight_kg) { toast("Add your height and weight."); return true; }
    const first = !myHealth(); if (!row.water_ml) row.water_ml = HL.waterTarget(row);
    await saveHealth(row); U.healthEdit = false; U.mealDay = null; render(); toast(first ? "Your health plan is ready. 💧" : "Saved. Your numbers and menu are updated."); return true; }
  if (kind === "x-weight") { const w = parseFloat($("#h-nw").value); if (!(w >= 25 && w <= 350)) { toast("Enter a weight between 25 and 350 kg."); return true; }
    const h = myHealth(), d = (S.db.health_days || []).find(x => x.user_id === me() && x.day === dkey());
    await upsert("health_days", { user_id: me(), day: dkey(), water_ml: d?.water_ml || 0, weight_kg: w, target_ml: d?.target_ml ?? HL.needs(h).water, updated_at: new Date().toISOString() });
    await saveHealth({ weight_kg: w, water_ml: h.water_ml === HL.waterTarget(h) ? HL.waterTarget({ ...h, weight_kg: w }) : h.water_ml }); toast("Weight updated. Targets recalculated."); return true; }
  if (kind === "x-water-c") { const raw = $("#h-wc").value.trim().toLowerCase().replace(",", "."), n = parseFloat(raw); if (!(n > 0)) { toast("Enter an amount, e.g. 330 ml or 0.5 L."); return true; }
    const ml = Math.round(/l\b|litre|liter/.test(raw) && !/ml/.test(raw) || n <= 5 ? n * 1000 : n); if (ml < 10 || ml > 3000) { toast("Enter between 10 ml and 3 L."); return true; }
    lsSet("tb.waterSizes", [ml, ...(lsGet("tb.waterSizes") || []).filter(x => x !== ml)].slice(0, 4)); $("#h-wc").value = ""; await addWater(ml); render(); return true; }
  if (kind === "x-qnote") { const v = $("#qn-in").value.trim(); if (!v) return true; const nl = v.indexOf("\n"), t = nl > 0 && nl < 80 ? v.slice(0, nl) : "", b = t ? v.slice(nl + 1) : v;
    await insert("notes", { id: uuid(), user_id: me(), title: t, body: b, color: "", pinned: false, tags: [], archived: false, created_at: now, updated_at: now }); $("#qn-in").value = ""; toast("Note saved."); return true; }
  if (kind === "x-qc") { const v = $("#qc-in").value.trim(); if (!v) return true; const lines = v.split(/\n+/).map(x => x.trim()).filter(Boolean).slice(0, 20);
    for (const l of lines) { const pq = parseQuick(l); await E.createTask({ title: (pq.title || l).slice(0, 200), due_date: pq.due_date || null, due_time: pq.due_time || null, repeat: pq.repeat || "", priority: pq.priority || "Medium", remind_before: pq.remind_before ?? 0 }); }
    $("#qc-in").value = ""; buzz(12); toast(lines.length === 1 ? `Added “${lines[0].slice(0, 40)}”.` : `Added ${lines.length} tasks.`); return true; }
  if (kind === "x-hero-ask") { const q = $("#hero-ask").value.trim(); if (!q) { askSheet(); return true; } $("#hero-ask").value = ""; unlockTTS(); askSheet(); askRun(q); return true; }
  if (kind === "x-ch") {
    const title = $("#ch-t").value.trim(); if (!title) return true;
    const emoji = f.querySelector("[data-che].on")?.dataset.che || "🏆", days = +(pickVal("chdays") || 30), start = dkey(addDays(new Date(), +(pickVal("chstart") || 0)));
    const c = { id: uuid(), workspace_id: S.wsId, created_by: me(), title: title.slice(0, 80), emoji, days, start_day: start, created_at: new Date().toISOString() };
    closeSheet(); await insert("challenges", c); await insert("challenge_members", { challenge_id: c.id, user_id: me(), workspace_id: S.wsId, joined_at: new Date().toISOString() });
    toast(isTeam() ? `${emoji} Challenge started. Your team has been told.` : `${emoji} Challenge started.`); return true;
  }
  if (kind === "x-trip") {
    const T = { place: $("#tr-place").value.trim(), from: $("#tr-from").value, to: $("#tr-to").value, who: $("#tr-who").value.trim(), purpose: $("#tr-why").value, pace: $("#tr-pace").value, budget_level: $("#tr-bud").value, interests: [...f.querySelectorAll("[data-ti].on")].map(b => b.dataset.ti) };
    if (!T.place || !T.from || !T.to) return true;
    if (T.to < T.from) { toast("The leaving date is before the arrival date."); return true; }
    U.trip = { ...T, busy: true }; render(); scrollTo(0, 0);
    let plan = null;
    if (AI_ON) { try { const j = await api.ai("itinerary", { ...T, today: dkey() }); if (j && typeof j === "object") plan = tripNormalize(j, T); if (plan && !plan.days.length) plan = null; } catch (e) { toast(/allowance/i.test(e.message) ? e.message : "KAI couldn't build the itinerary right now. Here's a basic plan; try again later for the full one."); } }
    if (!plan) plan = tripFallback(T);
    const row = { id: uuid(), user_id: me(), place: T.place.slice(0, 120), start_day: T.from, end_day: T.to, data: { form: { who: T.who, purpose: T.purpose, pace: T.pace, budget_level: T.budget_level, interests: T.interests }, plan }, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    await insert("trips", row);
    U.trip = null; U.tripId = row.id; render(); scrollTo(0, 0); return true;
  }
  if (kind === "x-fb") { const m = $("#fb-msg").value.trim(), k = f.querySelector("[data-fbk].on")?.dataset.fbk || "idea"; if (m.length < 3) { toast("Please write a few words."); return; } try { await api.rpc("send_feedback", { kind: k, message: m, data: {} }); $("#fb-msg").value = ""; toast("Thanks! The owner has your " + (k === "bug" ? "bug report." : k === "idea" ? "idea." : "message.")); } catch (e) { toast(e.message); } return true; }
  if (kind === "x-inv") { const d = $("#inv-days").value; try { const c = await api.rpc("create_invite", { days: d ? +d : null, max_uses: +$("#inv-uses").value, label: $("#inv-label").value.trim(), valid_days: 14 }); U.newInv = c; U.inv = undefined; render(); try { await navigator.clipboard.writeText(inviteURL(c)); toast("Link created and copied."); } catch (e) { toast("Link created."); } } catch (e) { toast(e.message); } return true; }
  if (kind === "x-ann") { const t = $("#ann-t").value.trim(), b = $("#ann-b").value.trim(), em = $("#ann-mail").checked; if (t.length < 2) { toast("Add a title."); return; } const btn = f.querySelector("[type=submit]"); btn.disabled = true; try { const n = await api.rpc("announce", { title: t, body: b, by_email: em }); f.reset(); toast(`Sent to ${n} ${n === 1 ? "person" : "people"}${em ? " by app and email" : ""}.`); } catch (e) { toast(e.message); } btn.disabled = false; return true; }
  if (kind === "x-ext") { const k = f.dataset.v, note = $("#ext-note").value.trim(); try { await api.requestExtension(k, note); closeSheet(); U.ext = { ext_request: k, ext_requested_at: new Date().toISOString() }; toast("Request sent. You'll get an email when the owner answers."); render(); } catch (e) { toast(e.message || "Couldn't send the request."); } return; }
  if (kind === "x-ask") { const v = $("#ask-in").value; $("#ask-in").value = ""; const dict = !!U.ask?.dictate; if (U.ask) U.ask.dictate = false; unlockTTS(); await askRun(v, dict); if (dict && U.sheet?.type === "ask") { U.ask.dictate = true; askSheet(); } return; }
  if (kind === "x-scan-add") { const v = $("#scan-name").value.trim(); if (!v) return; await insert("list_items", { id: uuid(), list_id: id, workspace_id: S.wsId, text: v.slice(0, 200), qty: "", done: false, done_by: null, done_at: null, position: Date.now(), created_by: me(), created_at: now }); toast(`Added “${v.slice(0, 40)}”.`); scanSheet(id); return; }
  if (kind === "x-bill") {
    const row = { name: $("#bl-name").value.trim(), amount: numIn($("#bl-amt").value) ?? 0, next_due: $("#bl-due").value, cadence: pickVal("blcad") || "monthly", category: $("#bl-cat").value.trim() || "Bills", remind_days: +$("#bl-rem").value, autopay: $("#bl-auto").checked, note: $("#bl-note").value.trim() };
    if (!row.name || !row.next_due) return; if (row.amount < 0) return toast("Amount can't be negative.");
    if (!isNew) row.active = $("#bl-act").checked;
    closeSheet();
    if (isNew) await insert("bills", { id, user_id: me(), active: true, created_at: now, ...row }); else await update("bills", S.db.bills.find(b => b.id === id), { ...row, last_reminded: null });
    toast(isNew ? `Added. You'll be reminded ${row.remind_days ? row.remind_days + " day" + (row.remind_days === 1 ? "" : "s") + " before" : "on the day"}.` : "Saved."); return;
  }
  if (kind === "x-goal") {
    const row = { name: $("#gl-name").value.trim(), icon: pickVal("glic") || "🎯", target: numIn($("#gl-target").value), target_date: $("#gl-date").value || null };
    if (!row.name || !(row.target > 0)) return toast("Enter a target above zero.");
    closeSheet();
    if (isNew) { const sv = numIn($("#gl-saved")?.value) || 0; await insert("savings_goals", { id, user_id: me(), saved: sv, history: sv ? [{ d: dkey(), a: sv, n: "Starting amount" }] : [], done_at: sv >= row.target ? now : null, created_at: now, ...row }); toast("Goal created."); }
    else { const g = S.db.savings_goals.find(x => x.id === id); await update("savings_goals", g, { ...row, done_at: +g.saved >= row.target ? (g.done_at || now) : null }); toast("Saved."); }
    return;
  }
  if (kind === "x-goal-money") {
    const g = S.db.savings_goals.find(x => x.id === id), amt = numIn($("#gm-amt").value); if (!g || !(amt > 0)) return toast("Enter an amount above zero.");
    const a = f.dataset.out === "1" ? -amt : amt, saved = Math.max(0, Math.round((+g.saved + a) * 100) / 100), reached = !g.done_at && saved >= +g.target;
    closeSheet();
    await update("savings_goals", g, { saved, history: [...(g.history || []), { d: dkey(), a, n: $("#gm-note").value.trim().slice(0, 80) }].slice(-200), done_at: saved >= +g.target ? (g.done_at || now) : null });
    if (reached) { burst(innerWidth / 2, innerHeight / 3, 60); toast(`🎉 You reached “${g.name}”!`); } else toast(a > 0 ? `Added. ${mny(Math.max(0, +g.target - saved))} to go.` : "Taken out.");
    return;
  }
  if (kind === "x-split") {
    const old = S.db.split_groups.find(g => g.id === id), names = $("#sp-people").value.split("\n").map(s => s.trim()).filter(Boolean).slice(0, 30);
    const name = $("#sp-name").value.trim(); if (!name) return; if (names.length < 2) return toast("Add at least two people.");
    const prev = old?.people || [{ id: "me" }];
    const people = names.map((n, i) => ({ id: prev[i]?.id || (i === 0 ? "me" : uuid().slice(0, 8)), name: n.slice(0, 40) }));
    if (old) { const used = new Set([...(old.items || []).flatMap(i => [i.paid_by, ...(i.among || [])]), ...(old.settled || []).flatMap(s => [s.from, s.to])]); const gone = prev.filter(p => used.has(p.id) && !people.some(q => q.id === p.id)); if (gone.length) return toast(`${gone.map(p => p.name).join(", ")} still has costs. Remove those first.`); }
    const row = { name, currency: ($("#sp-cur").value.trim() || CUR()).toUpperCase().slice(0, 8), people };
    closeSheet();
    if (old) await update("split_groups", old, { ...row, archived: $("#sp-arch")?.checked || false }); else { await insert("split_groups", { id, user_id: me(), items: [], settled: [], archived: false, created_at: now, ...row }); U.splitId = id; }
    toast(old ? "Saved." : "Created. Add the first cost."); return;
  }
  if (kind === "x-sp-item") {
    const g = S.db.split_groups.find(x => x.id === id), amount = numIn($("#si-amt").value); if (!g) return;
    const among = [...document.querySelectorAll('#sheet input[name="si-among"]:checked')].map(i => i.value);
    if (!(amount > 0)) return toast("Enter an amount above zero."); if (!among.length) return toast("Pick who it's split between.");
    const it = { id: f.dataset.item, title: $("#si-title").value.trim(), amount, paid_by: $("#si-by").value, among, date: $("#si-date").value || dkey() };
    closeSheet();
    await update("split_groups", g, { items: isNew ? [...(g.items || []), it] : (g.items || []).map(x => x.id === it.id ? it : x) });
    toast(isNew ? "Cost added." : "Saved."); return;
  }
  if (kind === "x-dt") {
    const row = { title: $("#dt-title").value.trim(), kind: pickVal("dtkind") || "other", date: $("#dt-date").value, yearly: $("#dt-yearly").checked, remind: [...document.querySelectorAll("#dt-rem .pick.on")].map(b => +b.dataset.v), note: $("#dt-note").value.trim() };
    if (!row.title || !row.date) return;
    closeSheet();
    if (isNew) await insert("important_dates", { id, user_id: me(), created_at: now, ...row }); else await update("important_dates", S.db.important_dates.find(x => x.id === id), { ...row, last_reminded: null });
    toast(isNew ? "Added." : "Saved."); return;
  }
  if (kind === "x-poll") {
    const q = $("#po-q").value.trim(), opts = [...document.querySelectorAll("#sheet .po-opt")].map(i => i.value.trim()).filter(Boolean).slice(0, 8), room = f.dataset.room || null;
    if (!q) return; if (opts.length < 2) return toast("Add at least two options.");
    closeSheet();
    await insert("chat_messages", { id: uuid(), workspace_id: S.wsId, task_id: room && !String(room).startsWith("dm:") ? room : null, author_id: me(), body: q.slice(0, 300), poll: { options: opts }, created_at: now });
    setTimeout(() => scrollChat(room, true), 50); return;
  }
  if (kind === "x-fcom") {
    const x = S.db.fund_entries.find(e => e.id === id), body = $("#fc-body").value.trim(); if (!x || !body) return;
    await insert("fund_comments", { id: uuid(), project_id: x.project_id, entry_id: x.id, user_id: me(), body: body.slice(0, 2000), created_at: now });
    fundEntrySheet(fundOf(x.project_id), x); setTimeout(() => $("#fc-body")?.focus(), 50); return;
  }
}

/* ================= Futuristic set: commands, briefing, learning, simulator, crystal ball, time travel, wall, scan, focus guard, translate ================= */
/* ---- Command bar ---- */
const CMD_STOP = new Set(["all", "my", "the", "tasks", "task", "everything", "items", "of", "for", "in", "on", "that", "are", "is", "from"]);
function cmdTasks(phrase) {
  const p = ` ${phrase.toLowerCase().replace(/[“”"']/g, "")} `, today = dkey(), tags = [];
  let ts = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id);
  const mon = addDays(parseKey(today), -((new Date().getDay() + 6) % 7)), sun = dkey(addDays(mon, 6)), nmon = dkey(addDays(mon, 7)), nsun = dkey(addDays(mon, 13));
  const take = (re, f, tag) => { if (re.test(p)) { ts = ts.filter(f); tags.push(tag); } };
  take(/\boverdue|late\b/, t => t.due_date && t.due_date < today, "overdue");
  take(/\btoday'?s?\b|\bdue today\b/, t => t.due_date === today, "due today");
  take(/\btomorrow'?s?\b/, t => t.due_date === dkey(addDays(new Date(), 1)), "due tomorrow");
  take(/\bthis week'?s?\b/, t => t.due_date >= today && t.due_date <= sun, "this week");
  take(/\bnext week'?s?\b/, t => t.due_date >= nmon && t.due_date <= nsun, "next week");
  take(/\b(high|urgent|important)\b/, t => t.priority === "High", "high priority");
  take(/\blow priority\b/, t => t.priority === "Low", "low priority");
  take(/\bstarred\b/, t => t.starred, "starred");
  take(/\b(undated|no date|without (a )?date)\b/, t => !t.due_date, "no date");
  take(/\bwork\b/, t => t.area === "Work", "work");
  take(/\bpersonal\b/, t => t.area === "Personal", "personal");
  const ppl = S.db.workspace_members.map(m => ({ id: m.user_id, first: (nameOf(m.user_id) || "").split(" ")[0].toLowerCase() })).filter(x => x.first && x.first !== "someone");
  for (const x of ppl) if (new RegExp(`\\b${x.first}'?s\\b`).test(p) || new RegExp(`\\b(for|of|by) ${x.first}\\b`).test(p)) { ts = ts.filter(t => t.assignee_id === x.id); tags.push(nameOf(x.id).split(" ")[0] + "'s"); }
  if (/\b(my|mine)\b/.test(p) && isTeam()) { ts = ts.filter(t => !t.assignee_id || t.assignee_id === me()); tags.push("mine"); }
  const about = p.match(/\b(?:about|with|called|named|containing)\s+(.+?)\s*$/);
  if (about) { const w = about[1].trim(); ts = ts.filter(t => t.title.toLowerCase().includes(w)); tags.push(`“${w}”`); }
  else if (!tags.length) { const ws = p.trim().split(/\s+/).filter(w => w.length > 2 && !CMD_STOP.has(w)); if (!ws.length && !/\b(all|everything)\b/.test(p)) return null; if (ws.length) { ts = ts.filter(t => ws.every(w => t.title.toLowerCase().includes(w))); tags.push(`“${ws.join(" ")}”`); } else tags.push("all open"); }
  return { ts, label: tags.join(", ") };
}
function cmdParse(q) {
  q = q.trim().toLowerCase().replace(/[.!]+$/, ""); if (q.length < 6) return null; let m;
  if ((m = q.match(/^(?:move|push|reschedule|shift|postpone)\s+(.+?)\s+to\s+(.+)$/))) {
    const sel = cmdTasks(m[1]); const d = /^(no date|someday|nothing)$/.test(m[2]) ? null : parseQuick("x " + m[2]).due_date; if (!sel || (d === undefined)) return null;
    if (d === null && !/^(no date|someday|nothing)$/.test(m[2])) return null;
    return { kind: "tasks", items: sel.ts, desc: `Move ${sel.label} tasks to ${d ? dayName(d) : "no date"}`, patch: d ? { due_date: d } : { due_date: null, due_time: null } };
  }
  if ((m = q.match(/^(?:mark|tick|complete|finish|check)\s+(?:off\s+)?(.+?)\s+(?:as\s+)?(?:done|complete|completed|finished|bought)$/)) || (m = q.match(/^(?:complete|finish)\s+(.+)$/))) {
    const lname = m[1].replace(/^(all|everything)\s+(in|on|from)\s+(the\s+)?/, "").replace(/\s+list$/, "").trim();
    const l = (S.db.shared_lists || []).find(x => x.name.toLowerCase() === lname || x.name.toLowerCase().includes(lname));
    if (l && /\b(in|on|from)\b|list/.test(m[1])) { const items = S.db.list_items.filter(i => i.list_id === l.id && !i.done); return { kind: "list", items, desc: `Tick off everything in ${l.name}`, list: l }; }
    const sel = cmdTasks(m[1]); if (!sel) return null; return { kind: "done", items: sel.ts, desc: `Mark ${sel.label} tasks as done` };
  }
  if ((m = q.match(/^(?:tick off|check off|tick|complete|finish|buy)\s+(?:all|everything)\s+(?:in|on|from)\s+(?:the\s+)?(.+?)(?:\s+list)?$/))) {
    const l = (S.db.shared_lists || []).find(x => x.name.toLowerCase().includes(m[1].trim()));
    if (l) return { kind: "list", items: S.db.list_items.filter(i => i.list_id === l.id && !i.done), desc: `Tick off everything in ${l.name}`, list: l };
  }
  if ((m = q.match(/^(?:clear|remove|delete)\s+(?:the\s+)?(?:ticked|done|bought|checked)\s+(?:items\s+)?(?:in|from|on)\s+(?:the\s+)?(.+?)(?:\s+list)?$/))) {
    const l = (S.db.shared_lists || []).find(x => x.name.toLowerCase().includes(m[1].trim())); if (!l) return null;
    return { kind: "listclear", items: S.db.list_items.filter(i => i.list_id === l.id && i.done), desc: `Remove ticked items from ${l.name}`, list: l };
  }
  if ((m = q.match(/^(?:assign|give|hand over|handover)\s+(.+?)\s+to\s+(\w+)$/)) && isTeam()) {
    const who = m[2] === "me" ? me() : S.db.workspace_members.find(x => nameOf(x.user_id).toLowerCase().startsWith(m[2]))?.user_id; const sel = cmdTasks(m[1]); if (!who || !sel) return null;
    return { kind: "tasks", items: sel.ts, desc: `Assign ${sel.label} tasks to ${who === me() ? "me" : nameOf(who).split(" ")[0]}`, patch: { assignee_id: who } };
  }
  if ((m = q.match(/^(star|unstar)\s+(.+)$/))) { const sel = cmdTasks(m[2]); if (!sel) return null; return { kind: "tasks", items: sel.ts, desc: `${m[1] === "star" ? "Star" : "Unstar"} ${sel.label} tasks`, patch: { starred: m[1] === "star" } }; }
  if ((m = q.match(/^(?:make|set)\s+(.+?)\s+(?:to\s+)?(high|medium|low)(?:\s+priority)?$/)) || (m = q.match(/^set\s+priority\s+(?:of\s+)?(.+?)\s+to\s+(high|medium|low)$/))) {
    const sel = cmdTasks(m[1]); if (!sel) return null; const pr = m[2][0].toUpperCase() + m[2].slice(1); return { kind: "tasks", items: sel.ts, desc: `Set ${sel.label} tasks to ${pr} priority`, patch: { priority: pr } };
  }
  return null;
}
function cmdItems(q) { const c = cmdParse(q); return c ? [{ ico: "⚡", l: c.desc, sub: `${c.items.length} item${c.items.length === 1 ? "" : "s"} · preview first`, run: () => cmdPreview(c) }] : []; }
function cmdPreview(c) {
  U.cmd = c; U.sheet = { type: "cmd" };
  const names = c.kind === "list" || c.kind === "listclear" ? c.items.map(i => i.text) : c.items.map(t => t.title);
  openSheet(`<h2 id="sheet-title">⚡ ${esc(c.desc)}</h2>
  ${names.length ? `<p class="muted" style="margin:-4px 0 10px">${names.length} item${names.length === 1 ? "" : "s"} will change:</p><ul class="cmd-list">${names.slice(0, 40).map(n => `<li>${esc(n)}</li>`).join("")}${names.length > 40 ? `<li class="muted">+${names.length - 40} more</li>` : ""}</ul>` : `<p class="muted">Nothing matches, so nothing would change.</p>`}
  <div class="sheet-actions"><button class="btn ghost" data-action="x-cmd-cancel">Cancel</button>${names.length ? `<button class="btn" data-action="x-cmd-run">Do it</button>` : ""}</div>
  <p class="muted" style="font-size:12.5px;margin:10px 0 0">You can undo straight after.</p>`);
}
async function cmdRun() {
  const c = U.cmd; if (!c) return; closeSheet(); const n = c.items.length; let undo;
  if (c.kind === "tasks") { const before = c.items.map(t => [t.id, Object.fromEntries(Object.keys(c.patch).map(k => [k, t[k] ?? null]))]); for (const t of c.items) await E.changeTask(task(t.id) || t, c.patch); undo = async () => { for (const [id, b] of before) if (task(id)) await E.changeTask(task(id), b); }; }
  else if (c.kind === "done") { const before = c.items.map(t => [t.id, t.stage]); for (const t of c.items) if (task(t.id)) await E.changeTask(task(t.id), { stage: E.doneStage(E.workflowOf(t)) }); undo = async () => { for (const [id, st] of before) if (task(id)) await E.changeTask(task(id), { stage: st }); }; }
  else if (c.kind === "list") { const now = new Date().toISOString(); for (const i of c.items) await update("list_items", i, { done: true, done_by: me(), done_at: now }); undo = async () => { for (const i of c.items) { const x = S.db.list_items.find(y => y.id === i.id); if (x) await update("list_items", x, { done: false, done_by: null, done_at: null }); } }; }
  else if (c.kind === "listclear") { for (const i of c.items) await remove("list_items", i); undo = async () => { for (const i of c.items) await insert("list_items", i); }; }
  buzz(15); toast(`Done: ${c.desc.toLowerCase()} (${n}).`, undo); U.cmd = null;
}

/* ---- Hands-free briefing ---- */
const TTS = typeof window !== "undefined" && "speechSynthesis" in window;
function say(text) { if (cloudVoiceOn() && !U.brief?.muted) return new Promise(res => cloudSpeak(text, res)); return new Promise(res => { if (!TTS || U.brief?.muted) return res(); try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-GB"; u.rate = 1; u.onend = res; u.onerror = res; speechSynthesis.speak(u); setTimeout(res, Math.min(15000, 900 + text.length * 80)); } catch { res(); } }); }
function hear() { return new Promise(res => { if (!SPEECH || U.brief?.muted) return res(""); try { const r = new SPEECH(); r.lang = "en-US"; r.interimResults = false; r.maxAlternatives = 3; let got = ""; r.onresult = e => { got = [...e.results[0]].map(a => a.transcript).join(" ").toLowerCase(); }; r.onend = () => res(got); r.onerror = () => res(""); U.brief.rec = r; r.start(); setTimeout(() => { try { r.stop(); } catch {} }, 6000); } catch { res(""); } }); }
function briefItems() {
  const today = dkey(), mine = t => !t.assignee_id || t.assignee_id === me();
  const ts = S.db.tasks.filter(t => mine(t) && !E.isDone(t) && !t.parent_id && t.due_date && t.due_date <= today).sort((a, b) => (a.due_date.localeCompare(b.due_date)) || (fmtTime(a.due_time) || "99").localeCompare(fmtTime(b.due_time) || "99"));
  const rt = routineToday().filter(r => !logged(r));
  return [...ts.map(t => ({ kind: "task", id: t.id, text: `${t.title}${t.due_date < today ? ", overdue" : t.due_time ? ", at " + fmtTime(t.due_time) : ""}` })), ...rt.map(r => ({ kind: "habit", id: r.id, text: `Habit: ${r.name}` }))];
}
function briefSheet() {
  const b = U.brief; if (!b) return;
  const it = b.items[b.i];
  U.sheet = { type: "brief" };
  openSheet(`<h2 id="sheet-title">🎧 Your briefing</h2>
  ${it ? `<p class="muted" style="margin:-4px 0 6px">${b.i + 1} of ${b.items.length}</p><div class="brief-now">${esc(it.text)}</div>
    <p class="brief-hint">${SPEECH && !b.muted ? (b.listening ? "🎙️ Listening… say <b>done</b>, <b>skip</b>, <b>later</b> or <b>stop</b>" : "Say or tap:") : "Tap:"}</p>
    <div class="brief-btns"><button class="btn" data-action="x-brief-do" data-v="done">✓ Done</button><button class="btn ghost" data-action="x-brief-do" data-v="later">${it.kind === "task" ? "Tomorrow" : "Later"}</button><button class="btn ghost" data-action="x-brief-do" data-v="skip">Skip</button></div>`
  : `<div class="brief-now">That's everything. ${b.done ? `${b.done} done, ` : ""}${b.moved ? `${b.moved} moved to tomorrow. ` : ""}Have a good day! ☀️</div>`}
  <div class="sheet-actions"><button class="btn ghost" data-action="x-brief-mute">${b.muted ? "🔊 Sound on" : "🔇 Silent"}</button><button class="btn ghost" data-action="x-brief-stop">${it ? "Stop" : "Close"}</button></div>`);
}
async function briefStep() {
  const b = U.brief; if (!b || b.stopped) return;
  briefSheet(); const it = b.items[b.i];
  if (!it) { await say(`That's everything. ${b.done ? b.done + " done." : ""} Have a good day.`); return; }
  const token = ++b.token; await say(it.text); if (b.stopped || token !== b.token) return;
  b.listening = true; briefSheet(); const heard = await hear(); b.listening = false; if (b.stopped || token !== b.token) return;
  const v = /\b(done|did it|finished|yes|complete)\b/.test(heard) ? "done" : /\b(later|tomorrow|move)\b/.test(heard) ? "later" : /\b(skip|next|no)\b/.test(heard) ? "skip" : /\b(stop|cancel|enough|quit)\b/.test(heard) ? "stop" : "";
  if (v) await briefDo(v); else briefSheet();
}
async function briefDo(v) {
  const b = U.brief; if (!b) return; b.token++; try { b.rec?.abort?.(); speechSynthesis?.cancel(); } catch {}
  if (v === "stop") { b.stopped = true; closeSheet(); U.brief = null; return; }
  const it = b.items[b.i];
  if (it && v === "done") { if (it.kind === "task" && task(it.id)) await E.changeTask(task(it.id), { stage: E.doneStage(E.workflowOf(task(it.id))) }); else if (it.kind === "habit") { const r = S.db.routine_items.find(x => x.id === it.id); if (r && !logged(r)) await insert("routine_logs", { item_id: r.id, user_id: me(), day: dkey() }); } b.done++; buzz(15); }
  if (it && v === "later" && it.kind === "task" && task(it.id)) { await E.changeTask(task(it.id), { due_date: dkey(addDays(new Date(), 1)) }); b.moved++; }
  b.i++; briefStep();
}
async function briefStart() {
  const items = briefItems(), first = (profile(me())?.full_name || "").split(" ")[0];
  U.brief = { items, i: 0, done: 0, moved: 0, token: 0, muted: false };
  briefSheet();
  await say(`${greeting()}${first && first !== "You" ? ", " + first : ""}. ${items.length ? `You have ${items.length} thing${items.length === 1 ? "" : "s"} for today.` : "Nothing is due today."} ${budgetSay()}`);
  briefStep();
}

/* ---- Learning: lateness, habit coach, auto categories ---- */
const LATE_STOP = new Set(["the", "and", "for", "with", "from", "this", "that", "about", "send", "call", "make", "check", "update", "review", "get", "new", "to", "of", "on", "at", "my", "a", "an"]);
const kw = s => (s || "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(w => w.length > 3 && !LATE_STOP.has(w));
let lateCache = null, lateAt = 0;
function lateMap() {
  if (lateCache && Date.now() - lateAt < 60e3) return lateCache;
  const m = {};
  S.db.tasks.filter(t => t.completed_at && t.due_date && (!t.assignee_id || t.assignee_id === me())).forEach(t => { const late = Math.round((parseKey(dkey(new Date(t.completed_at))) - parseKey(t.due_date)) / 864e5); new Set(kw(t.title)).forEach(w => (m[w] ||= []).push(late)); });
  lateCache = m; lateAt = Date.now(); return m;
}
const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
function lateFor(title) {
  const m = lateMap(); let best = null;
  for (const w of new Set(kw(title))) { const a = m[w]; if (!a || a.length < 3) continue; const md = Math.round(median(a)); if (md >= 1 && (!best || md > best.days)) best = { word: w, days: md, n: a.length }; }
  return best;
}
function lateList() { return Object.entries(lateMap()).filter(([, a]) => a.length >= 3).map(([w, a]) => ({ w, d: median(a), n: a.length, on: a.filter(x => x <= 0).length / a.length })).sort((a, b) => b.d - a.d); }
function coachTips() {
  const tips = [], wk = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
  const since = addDays(new Date(), -56);
  S.db.routine_items.filter(r => !r.archived && (r.days || []).length).forEach(r => {
    const logs = new Set(S.db.routine_logs.filter(l => l.item_id === r.id).map(l => l.day)), miss = Array(7).fill(0), due = Array(7).fill(0);
    for (let d = new Date(Math.max(since, new Date(r.created_at || since))); d < parseKey(dkey()); d = addDays(d, 1)) if (r.days.includes(d.getDay())) { due[d.getDay()]++; if (!logs.has(dkey(d))) miss[d.getDay()]++; }
    const totalDue = due.reduce((a, b) => a + b, 0), totalMiss = miss.reduce((a, b) => a + b, 0); if (totalDue < 6) return;
    let worst = -1; for (let i = 0; i < 7; i++) if (due[i] >= 3 && miss[i] / due[i] >= 0.67 && (worst < 0 || miss[i] / due[i] > miss[worst] / due[worst])) worst = i;
    if (worst >= 0 && totalMiss / totalDue < 0.6) tips.push(`${r.icon || "🔁"} You usually miss <b>${esc(r.name)}</b> on ${wk[worst]} (${miss[worst]} of the last ${due[worst]}). Take ${wk[worst]} off its days, or move it to a different time.`);
    else if (totalMiss / totalDue >= 0.7) tips.push(`${r.icon || "🔁"} <b>${esc(r.name)}</b> is getting missed most days. Try fewer days a week, or a smaller version, to rebuild the streak.`);
  });
  const done = S.db.tasks.filter(t => t.completed_at && (!t.assignee_id || t.assignee_id === me()) && new Date(t.completed_at) > since);
  if (done.length >= 10) {
    const h = Array(24).fill(0); done.forEach(t => h[new Date(t.completed_at).getHours()]++);
    let bs = 0, bh = 0; for (let i = 0; i < 24; i++) { const s = h[i] + (h[i + 1] || 0) + (h[i + 2] || 0); if (s > bs) { bs = s; bh = i; } }
    if (bs / done.length >= 0.35) tips.push(`⏰ You finish most tasks between <b>${fmt12(bh * 60)} and ${fmt12(((bh + 3) % 24) * 60)}</b> (${Math.round(bs / done.length * 100)}%). Put hard work there and keep meetings outside it.`);
    const dw = Array(7).fill(0); done.forEach(t => dw[new Date(t.completed_at).getDay()]++); const top = dw.indexOf(Math.max(...dw)); if (dw[top] / done.length >= 0.3) tips.push(`📅 ${wk[top]} are your most productive day (${dw[top]} of ${done.length} tasks). Plan the big things for then.`);
  }
  const fs = S.db.focus_sessions.filter(f => new Date(f.created_at) > since);
  if (fs.length >= 6) { const h = Array(24).fill(0); fs.forEach(f => h[new Date(f.created_at).getHours()]++); const top = h.indexOf(Math.max(...h)); tips.push(`🎯 Most of your focus sessions end around ${fmt12(top * 60)}. That's your natural focus window.`); }
  const ll = lateList()[0]; if (ll && ll.d >= 1) tips.push(`⏳ Tasks about <b>“${esc(ll.w)}”</b> usually finish ${Math.round(ll.d)} day${Math.round(ll.d) === 1 ? "" : "s"} late (${ll.n} tasks). When you add one, TaskerBay will suggest an earlier date.`);
  return tips;
}
function insightsExtra() {
  const tips = coachTips(), ll = lateList().slice(0, 6);
  return `${`<div class="card mb coach"><div class="card-h"><h2>🧠 Your coach</h2><span class="sub">learned from your last 8 weeks</span></div>${tips.length ? `<ul>${tips.map(t => `<li>${t}</li>`).join("")}</ul>` : `<p class="muted" style="margin:0">Keep using TaskerBay for a couple of weeks. Patterns appear here once there's enough to learn from (habits, finished tasks and focus sessions).</p>`}</div>`}
  ${ll.length ? `<div class="card mb"><div class="card-h"><h2>⏳ How long things really take</h2><span class="sub">days late, typical</span></div>${ll.map(x => `<div class="late-row"><span>“${esc(x.w)}”</span><small class="muted">${x.n} tasks · ${Math.round(x.on * 100)}% on time</small><b class="${x.d >= 1 ? "red" : "green"}">${x.d >= 1 ? "+" + Math.round(x.d) + " d" : x.d <= -1 ? Math.round(-x.d) + " d early" : "on time"}</b></div>`).join("")}</div>` : ""}`;
}
const CAT_HINTS = [[/carrefour|lulu|spinneys|waitrose|union coop|choithrams|grocer|supermarket|bakala|baqala/, "Food"], [/restaurant|cafe|coffee|starbucks|tim hortons|mcdonald|kfc|pizza|talabat|deliveroo|careem food|noon food|lunch|dinner|breakfast|shawarma/, "Food"], [/uber|careem|taxi|metro|nol|salik|petrol|fuel|adnoc|enoc|eppco|parking|rta/, "Transport"], [/rent|ejari/, "Rent"], [/dewa|sewa|addc|etisalat|\be&\b|\bdu\b|internet|electric|water bill|phone bill|netflix|osn|shahid|spotify/, "Bills"], [/loan|emi|installment|credit card/, "Loans"], [/pharmacy|aster|life pharmacy|boots|doctor|clinic|hospital|dental|medicine/, "Health"], [/amazon|noon|namshi|shein|ikea|mall|clothes|shoes|zara|h&m|centrepoint/, "Shopping"], [/flight|emirates|flydubai|air arabia|hotel|booking\.com|airbnb|visa fee/, "Travel"], [/salary|payroll|bonus/, "Salary"], [/mum|mom|dad|family|kids|school|send home|remittance|exchange house/, "Family"]];
function guessCat(title) {
  const t = (title || "").toLowerCase().trim(); if (t.length < 3) return null;
  const words = kw(t).concat(t.split(/\s+/).filter(w => w.length > 2)), votes = {};
  S.db.expenses.forEach(x => { const xt = (x.title || "").toLowerCase(); if (!xt) return; if (xt === t) votes[x.category] = (votes[x.category] || 0) + 5; else if (words.some(w => xt.includes(w))) votes[x.category] = (votes[x.category] || 0) + 1; });
  const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]; if (best && best[1] >= 2 && CATS[best[0]]) return best[0];
  return CAT_HINTS.find(([re]) => re.test(t))?.[1] || null;
}

/* ---- Week simulator (new task sheet) ---- */
function weekLoad(due, extraMin) {
  if (!due) return "";
  const d0 = parseKey(due), mon = addDays(d0, -((d0.getDay() + 6) % 7)), today = dkey(), mine = t => !t.assignee_id || t.assignee_id === me();
  const days = [...Array(7)].map((_, i) => { const k = dkey(addDays(mon, i)), ts = S.db.tasks.filter(t => t.due_date === k && !E.isDone(t) && mine(t) && !t.parent_id); const min = ts.reduce((n, t) => n + (t.estimate_min || 30), 0) + (k === due ? extraMin : 0); return { k, n: ts.length + (k === due ? 1 : 0), min, work: E.isWorkday(addDays(mon, i)) }; });
  const cap = 6 * 60, over = days.find(x => x.k === due && (x.min > cap || x.n >= 8)), alt = over ? days.filter(x => x.k >= today && x.k !== due && x.work).sort((a, b) => a.min - b.min)[0] : null;
  const max = Math.max(cap, ...days.map(x => x.min));
  return `<div class="wsim"><div class="wsim-bars">${days.map(x => `<div class="${x.k === due ? "on" : ""} ${x.min > cap || x.n >= 8 ? "hot" : ""} ${x.k < today ? "past" : ""}"><i style="height:${Math.max(4, x.min / max * 100)}%"></i><small>${parseKey(x.k).toLocaleDateString("en-GB", { weekday: "narrow" })}</small><em>${x.n}</em></div>`).join("")}</div>
    <p class="${over ? "red" : "muted"}">${over ? `⚠️ ${dayName(due)} is already full (${over.n} tasks, about ${Math.round(over.min / 60)} h).${alt ? ` <button type="button" class="link" data-action="x-sim-move" data-v="${alt.k}">Use ${dayName(alt.k)}</button>, it's lighter.` : ""}` : `${dayName(due)}: ${days.find(x => x.k === due).n} task${days.find(x => x.k === due).n === 1 ? "" : "s"}, about ${Math.max(1, Math.round(days.find(x => x.k === due).min / 60))} h. Looks fine.`}</p></div>`;
}
function ntSim() {
  const box = $("#nt-sim"); if (!box) return;
  const title = $("#nt-title")?.value || "", p = title ? parseQuick(title) : {}, due = $("#nt-due")?.value || p.due_date || "";
  const lf = title ? lateFor(title) : null;
  box.innerHTML = weekLoad(due, p.estimate_min || 30) + (lf && due ? `<p class="late-hint">⏳ Tasks about “${esc(lf.word)}” usually finish ${lf.days} day${lf.days === 1 ? "" : "s"} late. <button type="button" class="link" data-action="x-sim-move" data-v="${dkey(addDays(parseKey(due), -lf.days))}">Set ${dayName(dkey(addDays(parseKey(due), -lf.days)))} instead</button> to land on time.</p>` : "");
}

/* ---- Money crystal ball ---- */
function crystal() {
  const now = new Date(), mk = i => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return dkey(d).slice(0, 7); };
  const past = [1, 2, 3].map(mk), sum = (m, f) => S.db.expenses.filter(x => x.date.startsWith(m) && x.flow === f).reduce((n, x) => n + +x.amount, 0);
  const months = past.filter(m => S.db.expenses.some(x => x.date.startsWith(m))); let inc, out, partial = false;
  if (months.length) { inc = months.reduce((n, m) => n + sum(m, "in"), 0) / months.length; out = months.reduce((n, m) => n + sum(m, "out"), 0) / months.length; }
  else { const cm = dkey().slice(0, 7); if (!S.db.expenses.some(x => x.date.startsWith(cm)) || now.getDate() < 7) return null; const f = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() / now.getDate(); inc = sum(cm, "in") * f; out = sum(cm, "out") * f; partial = true; }
  const bills = (S.db.bills || []).filter(b => b.active).reduce((n, b) => n + +b.amount * CAD[b.cadence][1], 0);
  const goals = (S.db.savings_goals || []).filter(g => !g.done_at).map(g => {
    const dep = (g.history || []).filter(h => h.a > 0 && h.n !== "Starting amount" && parseKey(h.d) > addDays(now, -90)), per = dep.reduce((n, h) => n + h.a, 0) / 3;
    const left = +g.target - +g.saved, eta = per > 0 ? new Date(now.getFullYear(), now.getMonth() + Math.ceil(left / per), 1) : null;
    return { g, per, eta, late: eta && g.target_date ? eta > parseKey(g.target_date) : false };
  });
  return { inc, out, net: inc - out, bills, goals, n: months.length, partial, next: [0, 1, 2].map(i => new Date(now.getFullYear(), now.getMonth() + i, 1)) };
}
function crystalCard() {
  const c = crystal(); if (!c) return "";
  const mon = d => d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
  return `<div class="card mt crystal"><div class="card-h"><h2>🔮 Next 3 months</h2><span class="sub">${c.partial ? "based on this month so far" : `based on your last ${c.n} month${c.n === 1 ? "" : "s"}`}</span></div>
    <div class="cb-months">${c.next.map((d, i) => `<div><small>${mon(d)}</small><b class="num ${c.net >= 0 ? "green" : "red"}">${c.net >= 0 ? "+" : "−"}${famt(Math.abs(c.net))}</b><span>${c.net >= 0 ? "saved" : "short"}${i ? ` · ${c.net >= 0 ? "+" : "−"}${famt(Math.abs(c.net * (i + 1)))} total` : ""}</span></div>`).join("")}</div>
    <p class="muted" style="font-size:13px;margin:10px 0 0">Typical month: ${famt(c.inc)} in, ${famt(c.out)} out${c.bills ? `, of which about ${famt(c.bills)} is bills` : ""}.</p>
    ${c.goals.length ? `<ul class="cb-goals">${c.goals.map(x => `<li>${esc(x.g.icon || "🎯")} <b>${esc(x.g.name)}</b>: ${x.per > 0 ? `at your pace (${famt(x.per)}/month) you'll reach it around <b class="${x.late ? "red" : "green"}">${x.eta.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</b>${x.g.target_date ? (x.late ? `, after your ${parseKey(x.g.target_date).toLocaleDateString("en-GB", { month: "short", year: "numeric" })} target` : ", ahead of your target 🎉") : ""}` : "no money added in the last 3 months, so no end date yet"}.</li>`).join("")}</ul>` : ""}</div>`;
}

/* ---- Time travel ---- */
function travelState(D) {
  const end = D + "T23:59:59", ups = S.db.task_updates.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  const ts = S.db.tasks.filter(t => !t.parent_id && t.created_at.slice(0, 10) <= D);
  return ts.map(t => {
    const my = ups.filter(u => u.task_id === t.id), before = my.filter(u => u.created_at <= end), after = my.filter(u => u.created_at > end);
    let stage = [...before].reverse().find(u => u.to_stage)?.to_stage || after.find(u => u.from_stage)?.from_stage || t.stage;
    const stages = E.stagesOf(t), st = stages.find(s => s.key === stage) || stages[0];
    const doneAt = t.completed_at && t.completed_at <= end;
    const dueChg = [...before].reverse().find(u => u.new_due_date)?.new_due_date, laterChg = after.some(u => u.new_due_date);
    const due = dueChg || (laterChg ? null : t.due_date);
    const note = [...before].reverse().find(u => u.kind === "comment")?.body || "";
    return { t, st: doneAt ? stages.find(s => s.type === "done") || st : st, due, note, changed: my.some(u => u.created_at.slice(0, 10) === D) || t.created_at.slice(0, 10) === D || (t.completed_at || "").slice(0, 10) === D };
  });
}
function vTravel() {
  const back = U.travel ?? 7, D = dkey(addDays(new Date(), -back)), rows = travelState(D);
  const wf = E.defaultWorkflow(), stages = wf?.stages || E.FALLBACK_STAGES;
  const col = s => rows.filter(r => r.st.key === s.key || (!stages.some(x => x.key === r.st.key) && s.type === r.st.type));
  const dayUps = S.db.task_updates.filter(u => u.created_at.slice(0, 10) === D).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const overdue = rows.filter(r => r.st.type !== "done" && r.due && r.due < D).length;
  return `<div class="view-h"><div><h1>🕰️ Time travel</h1><p>See ${esc(ws()?.name || "your workspace")} as it was on any day</p></div></div>
  <div class="card tt-ctrl"><div class="tt-date">${back === 0 ? "Today" : parseKey(D).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}<small>${back === 0 ? "" : back === 1 ? "yesterday" : back + " days ago"}</small></div>
    <input type="range" id="tt-range" min="0" max="90" value="${90 - back}" aria-label="Pick a day"><div class="tt-ends"><span>90 days ago</span><span>Today</span></div>
    <div class="tt-stats"><span><b>${rows.filter(r => r.st.type !== "done").length}</b> open</span><span><b>${rows.filter(r => r.st.type === "done").length}</b> done</span><span class="${overdue ? "red" : ""}"><b>${overdue}</b> overdue</span><span><b>${rows.filter(r => r.changed).length}</b> changed that day</span></div></div>
  <div class="tt-board">${stages.map(s => { const c = col(s); return `<div class="tt-col"><h3><i style="background:${s.color}"></i>${esc(s.name)} <span>${c.length}</span></h3>${c.slice(0, 30).map(r => `<button class="tt-card ${r.changed ? "chg" : ""}" data-action="open-task" data-id="${r.t.id}"><b>${esc(r.t.title)}</b>${r.due ? `<small class="${r.st.type !== "done" && r.due < D ? "red" : ""}">due ${shortDate(r.due)}</small>` : ""}${r.note ? `<small class="muted">“${esc(r.note.slice(0, 60))}”</small>` : ""}</button>`).join("") || `<p class="muted" style="font-size:12.5px">Empty</p>`}</div>`; }).join("")}</div>
  <div class="card mt"><div class="card-h"><h2>What happened that day</h2><span class="sub">${dayUps.length}</span></div>${dayUps.length ? dayUps.slice(0, 40).map(u => `<div class="upd sys"><i></i><span>${new Date(u.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · <b>${esc(nameOf(u.author_id).split(" ")[0])}</b> ${esc(u.body)}${task(u.task_id) ? ` · ${esc(task(u.task_id).title)}` : ""}</span></div>`).join("") : `<p class="muted" style="margin:0">No updates recorded that day.</p>`}
  <p class="muted" style="font-size:12px;margin:10px 0 0">Built from task updates and finish times. Tasks finished more than 4 months ago aren't loaded, and dates changed without an update may show as they are now.</p></div>`;
}

/* ---- Wall display ---- */
let wallTimer = null, wakeLock = null;
async function wallOn() { document.body.classList.add("wall-mode"); try { wakeLock = await navigator.wakeLock?.request("screen"); } catch {} clearInterval(wallTimer); wallTimer = setInterval(() => { const c = $("#wall-clock"); if (c && U.view === "wall") c.innerHTML = wallClock(); else if (U.view !== "wall") wallOff(); }, 15000); try { document.documentElement.requestFullscreen?.().catch(() => {}); } catch {} }
function wallOff() { document.body.classList.remove("wall-mode"); clearInterval(wallTimer); wallTimer = null; try { wakeLock?.release(); } catch {} wakeLock = null; try { if (document.fullscreenElement) document.exitFullscreen(); } catch {} }
const wallClock = () => { const d = new Date(); return `<b>${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</b><span>${d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</span>`; };
function vWall() {
  if (!document.body.classList.contains("wall-mode")) setTimeout(wallOn, 0);
  const today = dkey(), open = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id);
  const due = open.filter(t => t.due_date && t.due_date <= today).sort((a, b) => a.due_date.localeCompare(b.due_date) || (fmtTime(a.due_time) || "99").localeCompare(fmtTime(b.due_time) || "99"));
  const doing = open.filter(t => E.stageOf(t)?.type === "doing" || (E.stageOf(t)?.type !== "todo" && E.stageOf(t)?.type !== "done"));
  const doneToday = S.db.tasks.filter(t => t.completed_at && dkey(new Date(t.completed_at)) === today);
  const week = open.filter(t => t.due_date > today && t.due_date <= dkey(addDays(new Date(), 7))).sort((a, b) => a.due_date.localeCompare(b.due_date));
  const here = S.here ? [...S.here] : [];
  const item = t => `<div class="wl-item ${t.due_date < today ? "over" : ""}">${t.assignee_id && isTeam() ? avatar(t.assignee_id) : ""}<span>${esc(t.title)}</span><small>${t.due_date < today ? "overdue" : t.due_time ? fmtTime(t.due_time) : ""}</small></div>`;
  return `<div class="wall"><div class="wl-top"><div class="wl-ws">${esc(ws()?.icon || "")} ${esc(ws()?.name || "")}</div><div id="wall-clock" class="wl-clock">${wallClock()}</div><button class="btn ghost sm wl-exit" data-action="x-wall-exit">Exit</button></div>
    <div class="wl-kpis"><div><b>${due.length}</b><span>due today${due.some(t => t.due_date < today) ? ` · ${due.filter(t => t.due_date < today).length} overdue` : ""}</span></div><div><b>${doing.length}</b><span>in progress</span></div><div><b>${doneToday.length}</b><span>done today 🎉</span></div>${isTeam() ? `<div><b>${here.length}</b><span>online now</span></div>` : ""}</div>
    <div class="wl-grid"><div class="wl-col"><h3>Today</h3>${due.slice(0, 12).map(item).join("") || `<p class="wl-empty">All clear ✨</p>`}</div>
    <div class="wl-col"><h3>In progress</h3>${doing.slice(0, 12).map(item).join("") || `<p class="wl-empty">Nothing in progress</p>`}</div>
    <div class="wl-col"><h3>Next 7 days</h3>${week.slice(0, 12).map(t => `<div class="wl-item">${t.assignee_id && isTeam() ? avatar(t.assignee_id) : ""}<span>${esc(t.title)}</span><small>${parseKey(t.due_date).toLocaleDateString("en-GB", { weekday: "short" })}</small></div>`).join("") || `<p class="wl-empty">A quiet week</p>`}</div></div>
    ${isTeam() ? `<div class="wl-who"><h3>Who's on what</h3><div class="wl-who-g">${S.db.workspace_members.map(m => { const t = doing.find(x => x.assignee_id === m.user_id) || due.find(x => x.assignee_id === m.user_id); return `<div class="wl-person">${avatar(m.user_id)}<b>${esc(nameOf(m.user_id).split(" ")[0])}</b><span>${t ? esc(t.title) : "—"}</span>${here.includes(m.user_id) ? `<i class="wl-on" title="Online now"></i>` : ""}</div>`; }).join("")}</div></div>` : ""}
    ${doneToday.length ? `<div class="wl-done">✅ ${doneToday.slice(-6).map(t => esc(t.title)).join(" · ")}</div>` : ""}</div>`;
}

/* ---- Scan barcode → list ---- */
const CAN_SCAN = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
async function scanSheet(listId) {
  U.sheet = { type: "scan" }; const ac = new AbortController(); U.sheetAbort = ac;
  openSheet(`<h2 id="sheet-title">📷 Scan a barcode</h2><div class="scan-box"><video id="scan-v" playsinline muted></video><i class="scan-line"></i></div><p class="muted" id="scan-msg" style="text-align:center">Point the camera at the product's barcode.</p>
    <form data-form="x-scan-add" data-id="${listId}" id="scan-form" hidden><div class="field"><label for="scan-name">Item</label><input class="inp" id="scan-name" maxlength="200"></div><div class="sheet-actions"><button type="button" class="btn ghost" data-action="x-scan-again" data-id="${listId}">Scan another</button><button class="btn" type="submit">Add to list</button></div></form>`);
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }); } catch { $("#scan-msg").textContent = "Camera not available. Allow camera access for TaskerBay and try again."; return; }
  ac.signal.addEventListener("abort", () => stream.getTracks().forEach(t => t.stop()));
  const v = $("#scan-v"); v.srcObject = stream; await v.play().catch(() => {});
  const det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "qr_code"] });
  while (!ac.signal.aborted) {
    await new Promise(r => setTimeout(r, 250));
    let codes = []; try { codes = await det.detect(v); } catch {}
    if (!codes.length) continue;
    const code = codes[0].rawValue; stream.getTracks().forEach(t => t.stop()); buzz(30);
    $("#scan-msg").textContent = `Found ${code}. Looking up the name…`;
    let name = "";
    if (/^\d{8,14}$/.test(code)) { try { const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,quantity`, { signal: AbortSignal.timeout(6000) }); const j = await r.json(); const p = j.product || {}; name = [p.brands?.split(",")[0], p.product_name, p.quantity].filter(Boolean).join(" ").trim(); } catch {} }
    else name = code.slice(0, 120);
    if (ac.signal.aborted) return;
    $("#scan-msg").textContent = name ? "Found it. Edit the name if you like." : `Code ${code}. Product not in the open database, so type a name.`;
    $("#scan-form").hidden = false; const inp = $("#scan-name"); inp.value = name; inp.focus(); return;
  }
}

/* ---- Focus guard ---- */
const guardOn = () => lsGet("tb.focusGuard") !== false;
document.addEventListener("visibilitychange", () => {
  if (typeof FT === "undefined" || !guardOn()) return;
  if (document.hidden) { if (FT.running && FT.mode === "focus") FT.leftAt = Date.now(); return; }
  if (!FT.leftAt) return; const away = Date.now() - FT.leftAt, at = FT.leftAt; FT.leftAt = null;
  if (!FT.running || away < 20000) return;
  clearInterval(FT.timer); FT.running = false; FT.left = Math.max(1, Math.round((FT.endAt - at) / 1000)); FT.distractions = (FT.distractions || 0) + 1; document.title = "TaskerBay";
  render(); toast(`Focus paused: you were away ${Math.round(away / 60000) || "<1"} min. Tap Resume when you're back. 🎯`);
});

/* ---- Translate chat (on-device, where the browser supports it) ---- */
const CAN_TR = typeof self !== "undefined" && "Translator" in self && "LanguageDetector" in self;
async function translateMsg(id) {
  const m = S.db.chat_messages.find(x => x.id === id); if (!m) return; U.tr ||= {};
  if (U.tr[id]) { delete U.tr[id]; render(); return; }
  try {
    const det = await LanguageDetector.create(), [top] = await det.detect(m.body); const src = top?.detectedLanguage || "en";
    const tgt = src === "ar" ? "en" : src === "en" ? "ar" : (L.lang() === "ar" ? "ar" : "en"); if (src === tgt) { toast("That's already in your language."); return; }
    const av = await Translator.availability({ sourceLanguage: src, targetLanguage: tgt }); if (av === "unavailable") { toast("This browser can't translate that language yet."); return; }
    if (av !== "available") toast("Getting the translator ready on this device (one time)…");
    const tr = await Translator.create({ sourceLanguage: src, targetLanguage: tgt }); U.tr[id] = await tr.translate(m.body); render();
  } catch (e) { toast("Couldn't translate here."); }
}

/* ================= KAI, the voice assistant (voice or typed questions) ================= */
const NUMW = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2, few: 3 };
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function askRange(q) {
  const t = parseKey(dkey()), k = dkey, d = n => addDays(t, n), eom = (y, m) => new Date(y, m + 1, 0);
  let m;
  if (/\btoday\b|\btonight\b/.test(q)) return [k(t), k(t), "today"];
  if (/\btomorrow\b/.test(q)) return [k(d(1)), k(d(1)), "tomorrow"];
  if (/\byesterday\b/.test(q)) return [k(d(-1)), k(d(-1)), "yesterday"];
  if (/\bthis weekend\b|\bweekend\b/.test(q)) { const sat = d((6 - t.getDay() + 7) % 7); return [k(sat), k(addDays(sat, 1)), "this weekend"]; }
  if (/\bnext week\b/.test(q)) { const mon = d(((8 - t.getDay()) % 7) || 7); return [k(mon), k(addDays(mon, 6)), "next week"]; }
  if (/\b(this|the) week\b|\bweek\b/.test(q) && !/\bnext\s+\w+\s+weeks?\b/.test(q)) return [k(t), k(d((7 - t.getDay()) % 7)), "this week"];
  if (/\bnext month\b/.test(q)) { const a = new Date(t.getFullYear(), t.getMonth() + 1, 1); return [k(a), k(eom(a.getFullYear(), a.getMonth())), a.toLocaleDateString("en-GB", { month: "long" })]; }
  if (/\b(this|the) month\b|\bmonth\b/.test(q) && !/\bnext\s+\w+\s+months?\b|\bmonths\b/.test(q)) return [k(t), k(eom(t.getFullYear(), t.getMonth())), "the rest of this month"];
  if ((m = q.match(/\b(?:next|coming|upcoming|within|in the next|for the next)\s+(\d+|\w+)\s+(day|week|month|year)s?\b/))) {
    const n = +m[1] || NUMW[m[1]] || 1, u = m[2], end = u === "day" ? d(n) : u === "week" ? d(n * 7) : u === "month" ? new Date(t.getFullYear(), t.getMonth() + n, t.getDate()) : new Date(t.getFullYear() + n, t.getMonth(), t.getDate());
    return [k(t), k(end), `the next ${n} ${u}${n === 1 ? "" : "s"}`];
  }
  if ((m = q.match(/\b(?:in|for|during|of)\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/))) {
    const mi = MONTHS.indexOf(m[1]), y = mi < t.getMonth() ? t.getFullYear() + 1 : t.getFullYear(), a = new Date(y, mi, 1);
    return [k(mi === t.getMonth() && y === t.getFullYear() ? t : a), k(eom(y, mi)), a.toLocaleDateString("en-GB", { month: "long", year: "numeric" })];
  }
  if (/\b(this|rest of the|the) year\b/.test(q)) return [k(t), k(new Date(t.getFullYear(), 11, 31)), "the rest of the year"];
  return null;
}
const askMine = t => !t.assignee_id || t.assignee_id === me();
const dLabel = k => { const n = daysTo(k); return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === -1 ? "Yesterday" : parseKey(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };
const sayDay = k => { const n = daysTo(k); return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : "on " + parseKey(k).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }); };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const listSay = (arr, f, max = 4) => arr.slice(0, max).map(f).join(", ") + (arr.length > max ? `, and ${arr.length - max} more` : "");
const taskLi = t => `<button class="ask-li" data-action="open-task" data-id="${t.id}"><span>${esc(t.title)}</span><small class="${t.due_date && t.due_date < dkey() && !E.isDone(t) ? "red" : "muted"}">${E.isDone(t) && t.completed_at ? "done " + dLabel(dkey(new Date(t.completed_at))).toLowerCase() : t.due_date ? dLabel(t.due_date) + (t.due_time ? " " + fmtTime(t.due_time) : "") : "no date"}${t.assignee_id && t.assignee_id !== me() && isTeam() ? " · " + esc(nameOf(t.assignee_id).split(" ")[0]) : ""}</small></button>`;
const sec = (h, body) => body ? `<h4 class="ask-h">${h}</h4>${body}` : "";
function holidaysIn(a, b) { const out = []; for (let x = parseKey(a); dkey(x) <= b && out.length < 40; x = addDays(x, 1)) { const h = E.holidayOn(dkey(x)); if (h) out.push({ k: dkey(x), name: h.name }); } return out; }
function agenda(a, b) {
  const days = {}, add = (k, it) => (days[k] ||= []).push(it);
  S.db.tasks.filter(t => askMine(t) && !E.isDone(t) && !t.parent_id && t.due_date >= a && t.due_date <= b).forEach(t => add(t.due_date, { type: "task", t, m: t.due_time ? minOf(t.due_time) : 9999 }));
  if (b <= dkey(addDays(new Date(), 120))) for (let x = parseKey(a); dkey(x) <= b; x = addDays(x, 1)) meetingsOn(dkey(x)).forEach(e => add(dkey(x), { type: "meet", e, m: e.allDay ? -1 : e.sm }));
  holidaysIn(a, b).forEach(h => add(h.k, { type: "hol", name: h.name, m: -2 }));
  (S.db.bills || []).filter(x => x.active).forEach(x => { let nd = x.next_due, i = 0; while (nd <= b && i++ < 30) { if (nd >= a) add(nd, { type: "bill", b: x, m: -1 }); nd = advanceDue(nd, x.cadence); } });
  (S.db.important_dates || []).forEach(x => { const n = nextOcc(x); if (n >= a && n <= b) add(n, { type: "date", x, m: -1 }); if (x.yearly) { const n2 = dkey(new Date(+n.slice(0, 4) + 1, +n.slice(5, 7) - 1, +n.slice(8))); if (n2 >= a && n2 <= b) add(n2, { type: "date", x, m: -1 }); } });
  return Object.keys(days).sort().map(k => ({ k, items: days[k].sort((x, y) => x.m - y.m) }));
}
const minOf = tm => { const [h, mi] = String(tm).split(":").map(Number); return h * 60 + (mi || 0); };
function agendaItemHtml(it) {
  if (it.type === "task") return taskLi(it.t).replace('class="ask-li"', 'class="ask-li task"');
  if (it.type === "meet") return `<div class="ask-li meet"><span>📅 ${esc(it.e.title)}</span><small class="muted">${it.e.allDay ? "all day" : hm(it.e.sm)}</small></div>`;
  if (it.type === "hol") return `<div class="ask-li hol"><span>🎉 ${esc(it.name)}</span><small class="muted">holiday</small></div>`;
  if (it.type === "bill") return `<button class="ask-li" data-go="bills"><span>${billIcon(it.b)} ${esc(it.b.name)}</span><small class="muted">bill · ${famt(it.b.amount)}</small></button>`;
  return `<button class="ask-li" data-go="dates"><span>${DATE_KINDS[it.x.kind]?.[0] || "📌"} ${esc(it.x.title)}</span><small class="muted">${esc(DATE_KINDS[it.x.kind]?.[1] || "")}</small></button>`;
}
const itemSay = it => it.type === "task" ? it.t.title : it.type === "meet" ? it.e.title : it.type === "hol" ? it.name + " holiday" : it.type === "bill" ? it.b.name + " bill" : it.x.title;
async function askAnswer(raw) {
  const q = raw.toLowerCase().replace(/^\s*(hey |ok |okay )?kai[,!.:]?\s+(?=\S)/, "").replace(/[?!.]+$/, "").replace(/\bwhat's\b/g, "what is").replace(/\bi've\b/g, "i have").trim(), R = askRange(q), today = dkey();
  if (!q) return null;
  let m;
  // add a task
  if ((m = raw.match(/^\s*(?:please\s+)?(?:add(?:\s+a)?(?:\s+task)?|create(?:\s+a)?\s+task|new task|remind me to|remember to|i need to|todo|to do)\s*[:,-]?\s+(.+)$/i))) {
    const p = parseQuick(m[1]); if (!p.title) return null;
    const t = await E.createTask({ ...p, title: p.title, assignee_id: p.assignee_id || me() });
    return { say: `Added: ${p.title}${p.due_date ? ", " + dayName(p.due_date) : ""}${p.due_time ? " at " + fmtTime(p.due_time) : ""}.`, html: `<p>✅ Added.</p>${t ? taskLi(t) : ""}` };
  }
  // about KAI
  if (/^(hi|hello|hey|salam|salaam|assalam\w*)( kai)?$|\b(who are you|your name|what are you|what can you do|help)\b/.test(q)) {
    const n = (profile(me())?.full_name || "").split(" ")[0];
    return { say: `${/^(hi|hello|hey|sal|ass)/.test(q) ? `Hello${n && n !== "You" ? " " + n : ""}! ` : ""}I'm KAI, your TaskerBay assistant. Ask me what's pending, what's on your calendar, which bills are due, upcoming birthdays, or tell me to add a task.`, html: `<p>👋 I'm <b>KAI</b>, your TaskerBay assistant. Try:</p><div class="ask-ex">${ASK_EX.slice(0, 6).map(e => `<button class="chip-btn" data-action="x-ask-ex">${esc(e)}</button>`).join("")}</div>` };
  }
  // bulk commands
  const c = cmdParse(q); if (c) { U.cmd = c; return { say: `${c.desc}. That's ${plural(c.items.length, "item")}. Tap “Check and do it” to confirm.`, html: `<p>⚡ ${esc(c.desc)} (${plural(c.items.length, "item")}).</p>${c.items.length ? `<button class="btn" data-action="x-ask-cmd">Check and do it</button>` : ""}` }; }
  // calendar / agenda
  if (/\b(calendar|schedule|agenda|plan|planned|what is on|what's on|coming up|upcoming|busy|meetings?|events?|happening)\b/.test(q) && !/\b(bill|birthday|holiday)s?\b/.test(q)) {
    const [a, b, lab] = R || [today, dkey(addDays(new Date(), 6)), "the next 7 days"], ag = agenda(a, b);
    const n = { task: 0, meet: 0, hol: 0, bill: 0, date: 0 }; ag.forEach(d => d.items.forEach(i => n[i.type]++));
    if (!ag.length) return { say: `Nothing is scheduled for ${lab}.`, html: `<p>Nothing scheduled for ${esc(lab)}. 🌿</p>` };
    const parts = [n.task && plural(n.task, "task"), n.meet && plural(n.meet, "meeting"), n.hol && plural(n.hol, "holiday"), n.bill && plural(n.bill, "bill"), n.date && plural(n.date, "important date")].filter(Boolean);
    const first = ag.slice(0, 3).map(d => `${(x => x[0].toUpperCase() + x.slice(1))(sayDay(d.k).replace(/^on /, ""))}: ${listSay(d.items, itemSay, 3)}`).join(". ");
    const busiest = ag.slice().sort((x, y) => y.items.length - x.items.length)[0];
    return { say: `For ${lab} you have ${parts.join(", ")}. ${first}.${ag.length > 3 && busiest.items.length > 2 ? ` Your busiest day is ${sayDay(busiest.k).replace(/^on /, "")}.` : ""}`,
      html: `<p><b>${esc(lab[0].toUpperCase() + lab.slice(1))}</b>: ${parts.join(" · ")}</p>${ag.slice(0, 70).map(d => `<div class="ask-day"><div class="ask-dk">${dLabel(d.k)}${d.k === busiest.k && d.items.length > 2 ? " 🔥" : ""}</div>${d.items.map(agendaItemHtml).join("")}</div>`).join("")}` };
  }
  // overdue
  if (/\b(overdue|late|missed|behind)\b/.test(q) && !/\bbill/.test(q)) {
    const ts = S.db.tasks.filter(t => askMine(t) && !E.isDone(t) && !t.parent_id && t.due_date && t.due_date < today).sort((a, b) => a.due_date.localeCompare(b.due_date));
    return { say: ts.length ? `You have ${plural(ts.length, "overdue task")}: ${listSay(ts, t => t.title)}.` : "Nothing is overdue. Well done.", html: ts.length ? ts.map(taskLi).join("") + `<p class="muted ask-tip">Say “move overdue to tomorrow” to reschedule them all.</p>` : "<p>Nothing overdue. 🎉</p>" };
  }
  // spending
  if (/\b(spend|spent|spending|expenses?|money|budget)\b/.test(q)) {
    const mk = (R && R[2] !== "the rest of this month" ? R[0] : today).slice(0, 7), xs = S.db.expenses.filter(x => x.date.startsWith(mk));
    const out = xs.filter(x => x.flow !== "in").reduce((s, x) => s + +x.amount, 0), inn = xs.filter(x => x.flow === "in").reduce((s, x) => s + +x.amount, 0);
    const byCat = {}; xs.filter(x => x.flow !== "in").forEach(x => byCat[x.category] = (byCat[x.category] || 0) + +x.amount); const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const bud = S.db.budgets.reduce((s, b) => s + +b.amount, 0), mn = parseKey(mk + "-01").toLocaleDateString("en-GB", { month: "long" });
    return { say: `In ${mn} you've spent ${famt(out)} ${CUR()}${inn ? ` and received ${famt(inn)}` : ""}.${top.length ? ` Most went on ${listSay(top, ([c, v]) => `${c}, ${famt(v)}`, 3)}.` : ""}${bud ? ` That's ${Math.round(out / bud * 100)} percent of your budget.` : ""}`,
      html: `<p><b>${mn}</b>: spent ${famt(out)} ${esc(CUR())}${inn ? ` · in ${famt(inn)}` : ""}${bud ? ` · ${Math.round(out / bud * 100)}% of budget` : ""}</p>${top.map(([c, v]) => `<div class="ask-li"><span>${(CATS[c] || CATS.Other)[0]} ${esc(c)}</span><small class="muted">${famt(v)}</small></div>`).join("")}<button class="link" data-go="money">Open Money ›</button>` };
  }
  // finished
  if (/\b(finished|completed|done|achieved|accomplished)\b|\bdid i (do|finish|complete|get)\b/.test(q)) {
    let [a, b, lab] = R || [dkey(addDays(new Date(), -6)), today, "the last 7 days"];
    if (lab === "this week") { a = dkey(addDays(new Date(), -((new Date().getDay() + 6) % 7))); b = today; } else if (lab === "the rest of this month") { a = today.slice(0, 8) + "01"; b = today; lab = "this month"; }
    const ts = S.db.tasks.filter(t => askMine(t) && t.completed_at && dkey(new Date(t.completed_at)) >= a && dkey(new Date(t.completed_at)) <= b);
    return { say: ts.length ? `You finished ${plural(ts.length, "task")} in ${lab}, including ${listSay(ts, t => t.title, 3)}.` : `Nothing finished in ${lab} yet.`, html: ts.length ? `<p>✅ ${plural(ts.length, "task")} done in ${esc(lab)}</p>` + ts.map(taskLi).join("") : `<p>Nothing finished in ${esc(lab)} yet.</p>` };
  }
  // bills
  if (/\bbills?\b|\bsubscriptions?\b|\brent\b/.test(q)) {
    const [a, b, lab] = R || [today, dkey(addDays(new Date(), 30)), "the next 30 days"], ag = agenda(a, b).flatMap(d => d.items.filter(i => i.type === "bill").map(i => ({ ...i, k: d.k })));
    const over = (S.db.bills || []).filter(x => x.active && x.next_due < today), tot = ag.reduce((s, i) => s + +i.b.amount, 0);
    return { say: `${over.length ? `${plural(over.length, "bill")} overdue: ${listSay(over, x => x.name)}. ` : ""}${ag.length ? `${plural(ag.length, "bill")} due in ${lab}, ${famt(tot)} ${CUR()} in total. ${listSay(ag, i => `${i.b.name} ${sayDay(i.k)}`, 3)}.` : `No bills due in ${lab}.`}`,
      html: `${over.length ? sec("Overdue", over.map(x => `<button class="ask-li" data-go="bills"><span>${billIcon(x)} ${esc(x.name)}</span><small class="red">since ${shortDate(x.next_due)} · ${famt(x.amount)}</small></button>`).join("")) : ""}${sec(`Due in ${esc(lab)} · ${famt(tot)} ${esc(CUR())}`, ag.map(i => `<button class="ask-li" data-go="bills"><span>${billIcon(i.b)} ${esc(i.b.name)}</span><small class="muted">${dLabel(i.k)} · ${famt(i.b.amount)}</small></button>`).join("")) || "<p>No bills due. 🎉</p>"}` };
  }
  // important dates
  if (/\b(birthdays?|anniversar(y|ies)|renewals?|expir(e|y|ing|es)|warrant(y|ies)|important dates?)\b/.test(q)) {
    const [a, b, lab] = R || [today, dkey(addDays(new Date(), 60)), "the next 2 months"];
    const ds = (S.db.important_dates || []).map(x => ({ x, n: nextOcc(x) })).filter(o => o.n >= a && o.n <= b).filter(o => /birthday/.test(q) ? o.x.kind === "birthday" : /anniversar/.test(q) ? o.x.kind === "anniversary" : /renew|expir/.test(q) ? o.x.kind === "renewal" : /warrant/.test(q) ? o.x.kind === "warranty" : true).sort((p, r) => p.n.localeCompare(r.n));
    return { say: ds.length ? `In ${lab}: ${listSay(ds, o => `${o.x.title} ${sayDay(o.n)}`)}.` : `Nothing in ${lab}.`, html: ds.length ? ds.map(o => `<button class="ask-li" data-go="dates"><span>${DATE_KINDS[o.x.kind]?.[0] || "📌"} ${esc(o.x.title)}</span><small class="muted">${dLabel(o.n)} · ${inDays(daysTo(o.n))}</small></button>`).join("") : `<p>Nothing in ${esc(lab)}.</p>` };
  }
  // holidays
  if (/\b(holidays?|day off|days off|eid|long weekend)\b/.test(q)) {
    const [a, b, lab] = R || [today, dkey(addDays(new Date(), 365)), "the next 12 months"], hs = holidaysIn(a, b);
    return { say: hs.length ? `${hs.length === 1 ? "The next holiday is" : "Coming up"}: ${listSay(hs, h => `${h.name} ${sayDay(h.k)}`)}.` : `No public holidays in ${lab}. You can set your region in Settings.`, html: hs.length ? hs.map(h => `<div class="ask-li hol"><span>🎉 ${esc(h.name)}</span><small class="muted">${dLabel(h.k)} · ${inDays(daysTo(h.k))}</small></div>`).join("") : `<p>No public holidays in ${esc(lab)}.</p>` };
  }
  // habits
  if (/\b(habits?|routine|streaks?)\b/.test(q)) {
    const rt = routineToday(), left = rt.filter(r => !logged(r));
    return { say: rt.length ? (left.length ? `${plural(left.length, "habit")} left today: ${listSay(left, r => r.name)}.` : "All your habits are done for today. Great job.") : "You don't have habits set for today.", html: rt.map(r => `<div class="ask-li"><span>${esc(r.icon || "🔁")} ${esc(r.name)}</span><small class="${logged(r) ? "green" : "muted"}">${logged(r) ? "done ✓" : "to do"} · ${streak(r)}🔥</small></div>`).join("") + `<button class="link" data-go="routine">Open Routine ›</button>` };
  }
  // approvals
  if (/\b(approv\w*|waiting for me|review)\b/.test(q)) {
    const fw = S.db.fund_entries.filter(x => x.status === "pending" && canReview(fundOf(x.project_id), x)), ap = (S.db.approvals || []).filter(x => x.approver_id === me() && x.status === "pending");
    const n = fw.length + ap.length;
    return { say: n ? `${plural(n, "thing")} waiting for you: ${listSay([...ap.map(x => x.title), ...fw.map(x => `${x.title || x.category} in ${fundOf(x.project_id)?.name}`)], s => s, 3)}.` : "Nothing is waiting for your approval.", html: n ? `${sec("Approvals", ap.map(x => `<button class="ask-li" data-go="approvals"><span>✅ ${esc(x.title)}</span><small class="muted">${esc(nameOf(x.requested_by).split(" ")[0])}</small></button>`).join(""))}${sec("Fund entries", fw.map(x => `<button class="ask-li" data-action="fd-open" data-id="${x.project_id}"><span>💰 ${esc(x.title || x.category)}</span><small class="muted">${esc(fundOf(x.project_id)?.name || "")} · ${famt(x.amount)}</small></button>`).join(""))}` : "<p>Nothing waiting for you. ✨</p>" };
  }
  // goals
  if (/\b(goals?|saving|savings|saved)\b/.test(q)) {
    const gs = (S.db.savings_goals || []).filter(g => !g.done_at);
    return { say: gs.length ? listSay(gs, g => `${g.name}: ${Math.round(+g.saved / +g.target * 100)} percent, ${famt(+g.target - +g.saved)} to go`) + "." : "You don't have any savings goals yet.", html: gs.map(g => `<button class="ask-li" data-go="goals"><span>${esc(g.icon || "🎯")} ${esc(g.name)}</span><small class="muted">${Math.round(+g.saved / +g.target * 100)}% · ${famt(+g.target - +g.saved)} to go</small></button>`).join("") || "<p>No goals yet.</p>" };
  }
  // a teammate
  const who = S.db.workspace_members.find(x => x.user_id !== me() && new RegExp(`\\b${(nameOf(x.user_id) || "").split(" ")[0].toLowerCase()}\\b`).test(q));
  if (who && isTeam()) {
    const ts = S.db.tasks.filter(t => t.assignee_id === who.user_id && !E.isDone(t) && !t.parent_id).sort((a, b) => (a.due_date || "9").localeCompare(b.due_date || "9")), fn = nameOf(who.user_id).split(" ")[0];
    return { say: ts.length ? `${fn} has ${plural(ts.length, "open task")}${ts.filter(t => t.due_date && t.due_date < today).length ? `, ${ts.filter(t => t.due_date && t.due_date < today).length} overdue` : ""}: ${listSay(ts, t => t.title, 3)}.` : `${fn} has no open tasks.`, html: ts.map(taskLi).join("") || `<p>${esc(fn)} has no open tasks.</p>` };
  }
  // focus
  if (/\bfocus\w*\b/.test(q)) {
    const td = S.db.focus_sessions.filter(f => f.day === today).reduce((s, f) => s + f.minutes, 0), wk = S.db.focus_sessions.filter(f => f.day >= dkey(addDays(new Date(), -6))).reduce((s, f) => s + f.minutes, 0);
    return { say: `You focused ${td} minutes today and ${Math.round(wk / 6) / 10} hours in the last 7 days.`, html: `<p>🎯 Today ${td} min · last 7 days ${Math.round(wk / 6) / 10} h</p><button class="link" data-go="focus">Start a session ›</button>` };
  }
  // pending (default for "what do I have / what's left")
  if (/\b(pending|open|left|to ?do|outstanding|remaining|backlog|have i got|do i have|what should i|what next|next)\b/.test(q) || R) {
    const [a, b, lab] = R || ["0000", "9999", ""];
    const ts = S.db.tasks.filter(t => askMine(t) && !E.isDone(t) && !t.parent_id && (!R || (t.due_date && t.due_date <= b && (t.due_date >= a || a === today)))).sort((x, y) => (x.due_date || "9").localeCompare(y.due_date || "9") || (x.priority === "High" ? -1 : 1));
    const over = ts.filter(t => t.due_date && t.due_date < today), tod = ts.filter(t => t.due_date === today), wk = ts.filter(t => t.due_date > today && t.due_date <= dkey(addDays(new Date(), 7))), later = ts.filter(t => t.due_date > dkey(addDays(new Date(), 7))), none = ts.filter(t => !t.due_date);
    if (!ts.length) return { say: `Nothing pending${lab ? " for " + lab : ""}. You're all clear.`, html: "<p>All clear. ✨</p>" };
    const head = [over.length && `${over.length} overdue`, tod.length && `${tod.length} due today`, wk.length && `${wk.length} this week`, later.length && `${later.length} later`, none.length && `${none.length} with no date`].filter(Boolean).join(", ");
    const focus = [...over, ...tod].length ? [...over, ...tod] : ts;
    return { say: `You have ${plural(ts.length, "pending task")}${lab ? " for " + lab : ""}: ${head}. ${focus === ts ? "First up" : "The urgent ones"}: ${listSay(focus, t => t.title, 3)}.`,
      html: `<p><b>${plural(ts.length, "pending task")}</b>${lab ? " · " + esc(lab) : ""}</p>${sec("⚠️ Overdue", over.map(taskLi).join(""))}${sec("Today", tod.map(taskLi).join(""))}${sec("This week", wk.map(taskLi).join(""))}${sec("Later", later.slice(0, 15).map(taskLi).join(""))}${sec("No date", none.slice(0, 10).map(taskLi).join(""))}` };
  }
  // search
  const words = q.split(/\s+/).filter(w => w.length > 2 && !["the", "and", "about", "any", "anything", "what", "show", "find", "tasks", "task", "for", "with", "are", "there", "my"].includes(w));
  const hits = words.length ? S.db.tasks.filter(t => !t.parent_id && words.every(w => t.title.toLowerCase().includes(w) || (t.notes || "").toLowerCase().includes(w))).slice(0, 12) : [];
  if (hits.length) return { say: `I found ${plural(hits.length, "task")} about ${words.join(" ")}: ${listSay(hits, t => t.title, 3)}.`, html: hits.map(taskLi).join("") };
  return null;
}

/* ---- Ask with AI (free via Groq on the server) ---- */
const askAIOn = () => AI_ON && lsGet("tb.askAI") !== false && navigator.onLine !== false;
function aiContext() {
  const today = dkey(), refs = {}, lines = [], wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const d = k => { const x = parseKey(k); return `${wd[x.getDay()]} ${k}`; };
  const open = S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id && (askMine(t) || isTeam())).sort((a, b) => (a.due_date || "9").localeCompare(b.due_date || "9")).slice(0, 70);
  lines.push(`OPEN TASKS (${open.length}${S.db.tasks.filter(t => !E.isDone(t) && !t.parent_id).length > 70 ? ", most urgent shown" : ""}):`);
  open.forEach((t, i) => { const r = "t" + (i + 1); refs[r] = t.id; lines.push(`[${r}] ${t.title.slice(0, 90)} | ${t.due_date ? "due " + d(t.due_date) + (t.due_time ? " " + fmtTime(t.due_time) : "") + (t.due_date < today ? " OVERDUE" : "") : "no date"} | ${t.priority}${t.starred ? " starred" : ""} | ${E.stageOf(t)?.name || ""}${isTeam() && t.assignee_id ? " | for " + (t.assignee_id === me() ? "me" : nameOf(t.assignee_id).split(" ")[0]) : ""}`); });
  const done = S.db.tasks.filter(t => t.completed_at && askMine(t) && !t.parent_id && new Date(t.completed_at) > addDays(new Date(), -14)).slice(-25);
  if (done.length) lines.push(`DONE IN LAST 14 DAYS: ${done.map(t => `${t.title.slice(0, 60)} (${dkey(new Date(t.completed_at))})`).join("; ")}`);
  const ag = agenda(today, dkey(addDays(new Date(), 75))).map(x => ({ k: x.k, items: x.items.filter(i => i.type !== "task") })).filter(x => x.items.length);
  if (ag.length) lines.push(`CALENDAR next 75 days (meetings, holidays, bills, important dates):\n${ag.slice(0, 60).map(x => `${d(x.k)}: ${x.items.map(i => i.type === "meet" ? `meeting "${i.e.title.slice(0, 60)}" ${i.e.allDay ? "all day" : hm(i.e.sm) + "-" + hm(i.e.em)}` : i.type === "hol" ? `holiday ${i.name}` : i.type === "bill" ? `bill ${i.b.name} ${famt(i.b.amount)}` : `${i.x.kind} ${i.x.title}`).join("; ")}`).join("\n")}`);
  const rt = routineToday(); if (rt.length) lines.push(`HABITS TODAY: ${rt.map(r => `${r.name} ${logged(r) ? "done" : "not done"} (streak ${streak(r)})`).join("; ")}`);
  const mk = today.slice(0, 7), xs = S.db.expenses.filter(x => x.date.startsWith(mk)), byC = {}; xs.filter(x => x.flow !== "in").forEach(x => byC[x.category] = (byC[x.category] || 0) + +x.amount);
  if (xs.length) lines.push(`MONEY THIS MONTH: spent ${famt(xs.filter(x => x.flow !== "in").reduce((a, x) => a + +x.amount, 0))}, received ${famt(xs.filter(x => x.flow === "in").reduce((a, x) => a + +x.amount, 0))}; by category ${Object.entries(byC).map(([c, v]) => `${c} ${famt(v)}`).join(", ")}${S.db.budgets.length ? `; budgets ${S.db.budgets.map(b => `${b.category} ${famt(b.amount)}`).join(", ")}` : ""}`);
  const bills = (S.db.bills || []).filter(b => b.active); if (bills.length) lines.push(`BILLS: ${bills.map(b => `${b.name} ${famt(b.amount)} ${b.cadence} next ${b.next_due}${b.next_due < today ? " OVERDUE" : ""}`).join("; ")}`);
  const gs = (S.db.savings_goals || []); if (gs.length) lines.push(`SAVINGS GOALS: ${gs.map(g => `${g.name} ${famt(g.saved)} of ${famt(g.target)}${g.target_date ? " by " + g.target_date : ""}${g.done_at ? " reached" : ""}`).join("; ")}`);
  const fw = S.db.fund_entries.filter(x => x.status === "pending" && canReview(fundOf(x.project_id), x)), ap = (S.db.approvals || []).filter(x => x.approver_id === me() && x.status === "pending");
  if (fw.length || ap.length) lines.push(`WAITING FOR MY APPROVAL: ${[...ap.map(x => x.title), ...fw.map(x => `${x.title || x.category} ${famt(x.amount)} in fund ${fundOf(x.project_id)?.name}`)].join("; ")}`);
  const fs = S.db.focus_sessions.filter(f => f.day === today).reduce((a, f) => a + f.minutes, 0); lines.push(`FOCUS TODAY: ${fs} min`);
  return { text: lines.join("\n").slice(0, 9000), refs };
}
async function askAI(q) {
  const A = U.ask, ctx = aiContext(), prof = profile(me()) || {}, wdn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const r = await api.ai("assistant", { question: q, now: new Date().toLocaleString("en-GB"), weekday: new Date().toLocaleDateString("en-GB", { weekday: "long" }), today: dkey(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, name: (prof.full_name || "").split(" ")[0] || "there", workspace: ws()?.name || "", people: isTeam() ? S.db.workspace_members.map(m => nameOf(m.user_id).split(" ")[0]).join(", ") : "", work_days: (prof.work_days || [1, 2, 3, 4, 5]).map(i => wdn[i]).join(", "), currency: CUR(), context: ctx.text, history: A.log.slice(-4).filter(x => x.ai).map(x => ({ q: x.q, a: x.a.say })) });
  const speak = String(r?.speak || "").trim() || "I couldn't find an answer to that.";
  const show = (Array.isArray(r?.show) ? r.show : []).slice(0, 30).map(l => String(l));
  const acts = (Array.isArray(r?.actions) ? r.actions : []).slice(0, 5).map(a => ({ ...a, ids: (a.refs || []).map(x => ctx.refs[String(x).replace(/[\[\]]/g, "")]).filter(Boolean) })).filter(a => a.type === "create_task" ? a.title : a.ids?.length);
  acts.forEach(a => { a.q = q; }); A.pending = acts;
  const lineHtml = l => { const m = l.match(/\[?\b(t\d{1,3})\b\]?/), id = m && ctx.refs[m[1]], txt = esc((id ? l.replace(/\s*\[?\b(t\d{1,3})\b\]?\s*[:·-]?\s*/g, (x, r) => ctx.refs[r] ? " " : x) : l).replace(/\s{2,}/g, " ").trim()); return id ? `<button class="ask-li" data-action="open-task" data-id="${id}"><span>${txt}</span></button>` : `<div class="ask-li"><span>${txt}</span></div>`; };
  const html = `<p>${esc(speak)}</p>${show.length ? `<div class="ask-show">${show.map(lineHtml).join("")}</div>` : ""}${acts.length ? `<div class="ask-acts">${acts.map((a, i) => `<button class="btn sm" data-action="x-ask-act" data-i="${i}">${esc(a.label || (a.type === "create_task" ? "Add task: " + a.title : a.type === "move_tasks" ? `Move ${a.ids.length} to ${a.due}` : `Mark ${a.ids.length} done`))}</button>`).join("")}</div>` : ""}<small class="ask-ai">✨ AI answer · check anything important</small>`;
  return { say: speak, html, ai: true };
}
function kaiVague(s) {
  const t = String(s).toLowerCase(), dl = /\b(before|by|until|till|no later than)\s+/.test(t);
  const m = [[/\b(first thing|early morning)\b/, "08:00"], [/\b(noon|midday|lunch\w*)\b/, "12:00"], [/\b(eod|cob|eob|end of (the )?day|close of business)\b/, "17:00"], [/\bmorning\b/, "09:00"], [/\bafternoon\b/, "14:00"], [/\bevening\b/, "18:00"], [/\b(tonight|night)\b/, "20:00"]].find(([r]) => r.test(t));
  return { time: m ? m[1] : null, remind: m && dl ? 60 : 0 };
}
async function askAct(i) {
  const a = U.ask?.pending?.[i]; if (!a) return; U.ask.pending[i] = null;
  if (a.type === "create_task") {
    const due = /^\d{4}-\d\d-\d\d$/.test(a.due || "") ? a.due : null; let time = /^\d{1,2}:\d\d$/.test(a.time || "") ? a.time.padStart(5, "0") : null, rb = 0;
    // KAI sometimes leaves the time out: read it from what was said ("9 Dec morning", "before noon", "3pm")
    if (!time) { const said = `${a.q || ""} ${a.title || ""}`, pq = parseQuick(said), v = kaiVague(said); time = pq.due_time || v.time; if (v.remind) rb = v.remind; else if (pq.remind_before) rb = pq.remind_before; }
    if (due && !time) time = "09:00";
    const t = await E.createTask({ title: String(a.title).slice(0, 200), due_date: due, due_time: due ? time : null, remind_before: rb, priority: ["High", "Medium", "Low"].includes(a.priority) ? a.priority : "Medium", assignee_id: me() });
    toast(`Added “${t?.title || a.title}”${due ? ` · ${dayName(due)}${time ? " " + fmtTime(time) : ""}` : ""}.`); }
  else if (a.type === "move_tasks" && /^\d{4}-\d\d-\d\d$/.test(a.due || "")) { const before = a.ids.map(id => [id, task(id)?.due_date ?? null]); for (const id of a.ids) if (task(id)) await E.changeTask(task(id), { due_date: a.due }); toast(`Moved ${a.ids.length} to ${dayName(a.due)}.`, async () => { for (const [id, d] of before) if (task(id)) await E.changeTask(task(id), { due_date: d }); }); }
  else if (a.type === "complete_tasks") { const before = a.ids.map(id => [id, task(id)?.stage]); for (const id of a.ids) if (task(id)) await E.changeTask(task(id), { stage: E.doneStage(E.workflowOf(task(id))) }); toast(`Marked ${a.ids.length} done.`, async () => { for (const [id, st] of before) if (task(id)) await E.changeTask(task(id), { stage: st }); }); }
  buzz(15); if (U.sheet?.type === "ask") askSheet();
}

/* ---- "Hey KAI" wake word (while TaskerBay is open, where the browser can listen continuously) ---- */
const WAKE_RE = /\b(?:hey|hi|hay|ok|okay|hello)?\s*(?:kai|kye|kay|kaii|ky|guy|chai)\b[,.!?]?\s*(.*)$/i;
const wakeOk = () => !!SPEECH && !IS_IOS;
const wakeOn = () => wakeOk() && lsGet("tb.wake") === true;
let wakeRec = null, wakeRestart = null;
function wakeStop() { clearTimeout(wakeRestart); if (wakeRec) { const r = wakeRec; wakeRec = null; try { r.onend = null; r.abort(); } catch {} } updateWakeDot(); }
function wakeStart() {
  if (!wakeOn() || wakeRec || document.hidden || U.sheet?.type === "ask" || U.ask?.listening) return;
  const r = new SPEECH(); r.continuous = true; r.interimResults = true; r.lang = L.lang() === "ar" ? "ar-AE" : "en-US"; wakeRec = r;
  let fired = false, startedAt = Date.now();
  r.onresult = e => {
    if (fired) return;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i], txt = res[0].transcript.trim(), m = txt.match(WAKE_RE);
      if (!m) continue;
      const hasWake = /\b(hey|hi|ok|okay|hello)\s*(kai|kye|kay|guy|chai)\b/i.test(txt) || /^\s*(kai|kye|kay)\b/i.test(txt);
      if (!hasWake) continue;
      if (!res.isFinal && !m[1]) return; // wait: they may keep talking
      fired = true; wakeStop(); buzz(20);
      const rest = (m[1] || "").trim();
      unlockTTS(); askSheet();
      if (rest.length > 2) askRun(rest, true); else setTimeout(askListen, 150);
      return;
    }
  };
  r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { lsSet("tb.wake", false); toast("“Hey KAI” needs the microphone. Allow it for TaskerBay, then turn it on again in Settings."); } };
  r.onend = () => { if (wakeRec === r) { wakeRec = null; wakeRestart = setTimeout(wakeStart, Date.now() - startedAt < 1500 ? 4000 : 300); } updateWakeDot(); };
  try { r.start(); } catch { wakeRec = null; }
  updateWakeDot();
}
function updateWakeDot() { const b = $(".ask-top"); if (b) { b.classList.toggle("wake", !!wakeRec); b.title = wakeRec ? "Listening for “Hey KAI”" : "Ask KAI, your assistant"; } }
document.addEventListener("visibilitychange", () => { if (document.hidden) wakeStop(); else setTimeout(wakeStart, 500); });
function wakeCard() {
  return `<div class="card"><div class="card-h"><h2>🎙️ “Hey KAI”</h2></div>
    ${wakeOk() ? `<label class="chk"><input type="checkbox" id="wake-tg" ${wakeOn() ? "checked" : ""}><span>Open KAI when I say “Hey KAI”<small>Works while TaskerBay is open on screen. Say “Hey KAI” on its own, or straight away “Hey KAI, what's pending today?”. Listening happens in your browser and stops when you leave the app. Uses a little more battery.</small></span></label>`
    : `<p class="muted" style="font-size:13.5px;margin:0 0 8px">${IS_IOS ? "iPhone doesn't let websites listen in the background, so use Siri instead:" : "This browser can't listen for a wake word. You can still open KAI with a shortcut:"}</p>`}
    <p class="muted" style="font-size:13px;margin:8px 0 6px"><b>Open KAI from anywhere:</b> this link opens TaskerBay straight into KAI.</p>
    <div class="kai-link"><code>https://taskerbay.com/#kai</code><button class="btn ghost sm" data-action="x-kai-copy">Copy</button></div>
    ${IS_IOS ? `<ol class="kai-steps"><li>Open the <b>Shortcuts</b> app → <b>+</b> → <b>Add Action</b> → <b>Open URLs</b>.</li><li>Paste the link above as the URL.</li><li>Name the shortcut <b>KAI</b> and tap Done.</li><li>Now say <b>“Hey Siri, KAI”</b> and TaskerBay opens with KAI ready. Tap 🎤 on the keyboard and speak.</li></ol>`
    : `<p class="muted" style="font-size:12.5px;margin:6px 0 0">On Android you can add it to your home screen or a Google Assistant routine (“Hey Google, open KAI” → open this link).</p>`}</div>`;
}

/* ---- Daily voice summary ("Your day with KAI") ---- */
function localSummary() {
  const today = dkey(), prof = profile(me()) || {}, first = (prof.full_name || "").split(" ")[0];
  const mine = S.db.tasks.filter(t => askMine(t) && !E.isDone(t) && !t.parent_id);
  const due = mine.filter(t => t.due_date === today).sort((a, b) => (fmtTime(a.due_time) || "99").localeCompare(fmtTime(b.due_time) || "99"));
  const over = mine.filter(t => t.due_date && t.due_date < today), meets = meetingsOn(today).filter(m => m.busy !== "FREE");
  const rt = routineToday().filter(r => !logged(r)), hol = E.holidayOn(today);
  const bills = (S.db.bills || []).filter(b => b.active && daysTo(b.next_due) <= 3), dates = (S.db.important_dates || []).map(x => ({ x, n: nextOcc(x) })).filter(o => daysTo(o.n) >= 0 && daysTo(o.n) <= 7);
  const tp = top3().map(task).filter(t => t && !E.isDone(t));
  const focus = [...over.filter(t => t.priority === "High"), ...due.filter(t => t.priority === "High"), ...tp, ...over, ...due][0];
  const p = [];
  p.push(`${greeting()}${first && first !== "You" ? ", " + first : ""}. It's ${new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.${hol ? ` Today is ${hol.name}.` : ""}`);
  if (meets.length) p.push(`You have ${plural(meets.length, "meeting")}${meets[0] && !meets[0].allDay ? `, the first at ${hm(meets[0].sm)}: ${meets[0].title}` : ""}.`);
  if (due.length) p.push(`${plural(due.length, "task")} due today: ${listSay(due, t => t.title + (t.due_time ? " at " + fmtTime(t.due_time) : ""), 4)}.`); else p.push("Nothing is due today.");
  if (over.length) p.push(`${plural(over.length, "task")} overdue, including ${listSay(over, t => t.title, 2)}.`);
  if (rt.length) p.push(`Habits for today: ${listSay(rt, r => r.name, 4)}.`);
  if (bills.length) p.push(`${bills.length === 1 ? "A bill is" : "Bills are"} coming up: ${listSay(bills, b => `${b.name} ${sayDay(b.next_due).replace(/^on /, "")}`, 3)}.`);
  if (dates.length) p.push(`Don't forget: ${listSay(dates, o => `${o.x.title} ${sayDay(o.n)}`, 2)}.`);
  if (focus) p.push(`If you do one thing today, make it: ${focus.title}.`);
  p.push("Have a great day.");
  return { speak: p.join(" "), lines: [...meets.slice(0, 5).map(m => `📅 ${m.allDay ? "All day" : hm(m.sm)} · ${m.title}`), ...over.slice(0, 5).map(t => `⚠️ Overdue · ${t.title}`), ...due.slice(0, 8).map(t => `☑️ ${t.due_time ? fmtTime(t.due_time) + " · " : ""}${t.title}`), ...rt.map(r => `🔁 ${r.name}`), ...bills.map(b => `🧾 ${b.name} · ${dLabel(b.next_due)}`), ...dates.map(o => `${DATE_KINDS[o.x.kind]?.[0] || "📌"} ${o.x.title} · ${dLabel(o.n)}`)], focus };
}
async function summaryOpen(auto = false) {
  U.sum = { state: "loading", auto }; U.sheet = { type: "summary" }; summarySheet();
  let out = null;
  if (askAIOn()) {
    try {
      U.ask ||= { log: [], muted: false, readAll: false };
      const a = await askAI((budgetSay() ? "Include this budget alert: " + budgetSay() + " " : "") + "Give me my spoken morning briefing for today. Greet me by name, then cover: meetings today, tasks due today and anything overdue, habits, bills or important dates coming up, and the single most important thing to focus on, with a short encouraging close. You may use up to 150 words for this.");
      out = { speak: a.say, html: a.html, ai: true };
    } catch (e) { /* fall back to the offline summary */ }
  }
  if (!out) { const l = localSummary(); if (budgetSay()) { l.speak += " " + budgetSay(); l.lines.push(...budgetAlerts().slice(0, 3).map(x => `💸 ${x.cat}: ${x.pct}% of budget used`)); } out = { speak: l.speak, html: `<p>${esc(l.speak)}</p>${l.lines.length ? `<div class="ask-show">${l.lines.map(x => `<div class="ask-li"><span>${esc(x)}</span></div>`).join("")}</div>` : ""}` }; }
  U.sum = { state: "ready", ...out, auto };
  lsSet(`tb.sumPlayed.${S.user?.id}`, dkey());
  if (U.sheet?.type !== "summary") return;
  summarySheet();
  if (TTS) { U.sum.playing = true; summarySheet(); speakLong(out.speak, () => { if (U.sum) { U.sum.playing = false; if (U.sheet?.type === "summary") summarySheet(); } }); setTimeout(() => { if (!cloudVoiceOn() && U.sum?.playing && !speechSynthesis.speaking && !speechSynthesis.pending) { U.sum.playing = false; U.sum.blocked = true; summarySheet(); } }, 2500); }
}
function summarySheet() {
  const m = U.sum || {};
  openSheet(`<div class="ask-head"><h2 id="sheet-title">☀️ Your day with KAI</h2></div>
  ${m.state === "loading" ? `<p class="ask-think">✨ KAI is putting your day together…</p>` : `<div class="ask-a sum-body">${m.html || ""}</div>
    <div class="sum-btns">${TTS ? `<button class="btn ${m.blocked ? "" : "ghost"}" data-action="x-sum-play">${m.playing ? "⏸ Stop" : m.blocked ? "▶ Tap to listen" : "▶ Play again"}</button>` : ""}<button class="btn ghost" data-action="x-sum-close">Done</button><button class="btn ghost" data-action="x-ask">🎙️ Ask KAI</button></div>`}
  <p class="muted" style="font-size:12px;margin:10px 0 0">Change the time in Settings → Daily voice summary.</p>`);
}
function summaryCard() {
  const p = profile(me()) || {}, on = p.summary_on !== false, min = p.summary_min ?? 540, days = p.summary_days || [0, 1, 2, 3, 4, 5, 6], wd = ["S", "M", "T", "W", "T", "F", "S"];
  const pushOk = typeof Notification !== "undefined" && Notification.permission === "granted";
  return `<div class="card"><div class="card-h"><h2>☀️ Daily voice summary</h2></div>
    <label class="chk"><input type="checkbox" id="sum-on" ${on ? "checked" : ""}><span>Give me a spoken summary of my day<small>At your time, you get a notification. Tap it and KAI reads out your meetings, what's due, what's overdue, habits, bills and the one thing to focus on.</small></span></label>
    <div><div class="field"><label for="sum-time">Time</label><input class="inp" type="time" id="sum-time" value="${pad(Math.floor(min / 60))}:${pad(min % 60)}" ${on ? "" : "disabled"}></div>
    <div class="field"><span class="lab">Days</span><div class="sum-days">${wd.map((d, i) => `<button type="button" class="pick ${days.includes(i) ? "on" : ""}" data-action="x-sum-day" data-v="${i}" ${on ? "" : "disabled"}>${d}</button>`).join("")}</div></div></div>
    ${pushOk ? "" : `<p class="red" style="font-size:12.5px;margin:0 0 8px">Turn on “Popup notifications” below for this device so the summary can reach you.</p>`}
    ${AI_ON ? `<div class="field" style="margin-top:4px"><span class="lab">KAI's voice</span><div class="picks">${[["hannah", "Hannah"], ["troy", "Troy"], ["austin", "Austin"], ["phone", "Phone voice"]].map(([v, l]) => `<button type="button" class="pick ${(lsGet("tb.cloudVoice") === false ? "phone" : lsGet("tb.kaiVoice") || "hannah") === v ? "on" : ""}" data-action="x-voice" data-v="${v}">${l}</button>`).join("")}</div><small class="muted">AI voices sound natural and play even when the phone is on silent. “Phone voice” is your phone's built-in voice, which is muted on silent.</small></div>` : ""}
    <button class="btn ghost sm" data-action="x-sum-now">▶ Hear today's summary now</button>
    <p class="muted" style="font-size:12px;margin:8px 0 0">If TaskerBay is open at that time, KAI starts speaking by itself. Phones don't let a website talk while closed, so otherwise one tap on the notification plays it.</p></div>`;
}
async function saveSummary(patch) { const pr = profile(me()); try { await api.updateProfile(patch); if (pr) localUpsert("profiles", { ...pr, ...patch }); toast("Saved."); } catch (e) { toast("Couldn't save: " + (e.message || e)); } }
// if the app is open at the summary time, start talking
setInterval(() => {
  if (!S.ready || document.hidden || U.sheet) return;
  const p = profile(me()); if (!p || p.summary_on === false) return;
  const now = new Date(), min = now.getHours() * 60 + now.getMinutes(), at = p.summary_min ?? 540;
  if (min < at || min > at + 30 || !(p.summary_days || [0, 1, 2, 3, 4, 5, 6]).includes(now.getDay()) || lsGet(`tb.sumPlayed.${S.user?.id}`) === dkey()) return;
  summaryOpen(true);
}, 30e3);
const ASK_EX = ["What's pending?", "My calendar for the next 2 months", "What's due this week?", "Anything overdue?", "Bills due this month", "Upcoming birthdays", "What did I finish this week?", "Anything to approve?", "Next holiday", "How much did I spend this month?", "Add call the bank tomorrow 10am"];
function askSheet() {
  U.ask ||= { log: [], muted: lsGet("tb.askMute") === true, readAll: lsGet("tb.askReadAll") === true };
  const A = U.ask; U.sheet = { type: "ask" };
  openSheet(`<div class="ask-head"><h2 id="sheet-title">🎙️ KAI <small class="kai-sub">your TaskerBay assistant</small></h2><button class="icon-btn" data-action="x-ask-mute" aria-label="${A.muted ? "Turn voice on" : "Turn voice off"}" title="${A.muted ? "Voice off" : "Voice on"}">${A.muted ? "🔇" : "🔊"}</button></div>
  <div class="ask-log" id="ask-log">${A.log.length ? A.log.slice(-6).map((x, i, arr) => `<div class="ask-q">${x.voice ? "🎙️ " : ""}${esc(x.q)}</div><div class="ask-a">${x.a.html}${TTS ? `<button class="ask-read" data-action="x-ask-read" data-i="${A.log.length - arr.length + i}">🔊 Read aloud</button>` : ""}</div>`).join("") : `<p class="muted" style="margin:0 0 6px">Hi, I'm KAI. Ask me about your tasks, calendar, bills, dates, habits, money or team, or tell me to add or move things.</p>`}</div>
  ${A.log.length ? "" : `<div class="ask-ex">${ASK_EX.map(e => `<button class="chip-btn" data-action="x-ask-ex">${esc(e)}</button>`).join("")}</div>`}
  <form data-form="x-ask" class="ask-bar"><input class="inp" id="ask-in" placeholder="${A.dictate ? "Tap 🎤 on the keyboard and speak" : SPEECH || micMode() === "keyboard" ? "Tap the mic or type…" : "Type a question…"}" autocomplete="off" enterkeyhint="send" maxlength="300">${SPEECH || micMode() === "keyboard" ? `<button type="button" class="btn ${A.listening || A.dictate ? "rec" : ""} ask-mic" data-action="x-ask-mic" aria-label="Speak">${A.listening ? "■" : "🎙️"}</button>` : ""}<button class="btn" type="submit" aria-label="Ask">➤</button></form>
  ${A.dictate && !A.listening ? `<p class="ask-dict">Voice mode: tap <b>🎤</b> on your keyboard, speak, then tap <b>➤</b>. The answer is read back to you. No permission pop-ups.</p>` : ""}
  ${A.thinking ? `<p class="ask-think">✨ Thinking…</p>` : ""}
  ${A.listening ? `<p class="ask-listen">Listening… ask your question</p>` : A.speaking ? `<button class="ask-stop" data-action="x-ask-hush">🔊 Speaking… tap to stop</button>` : ""}
  ${TTS ? `<label class="chk ask-opt"><input type="checkbox" id="ask-readall" ${A.readAll ? "checked" : ""}><span>Also read answers to typed questions</span></label>` : ""}
  ${AI_ON ? `<label class="chk ask-opt"><input type="checkbox" id="ask-ai" ${lsGet("tb.askAI") !== false ? "checked" : ""}><span>Smart AI answers for KAI (free) <small>Understands any question. Your question and the relevant planner items are sent to the AI service (Groq) to answer it. They are not used to train AI.</small></span></label>` : ""}
  ${SPEECH ? `<p class="ask-mode">Mic: <b>${micMode() === "keyboard" ? "keyboard dictation" : "TaskerBay listens"}</b> · <button class="link" data-action="x-mic-mode">${micMode() === "keyboard" ? "let TaskerBay listen instead" : "use keyboard dictation (no permission pop-ups)"}</button></p>` : ""}`);
  const log = $("#ask-log"); if (log) log.scrollTop = log.scrollHeight;
}
let ttsVoice = null;
function pickVoice() { if (ttsVoice || !TTS) return ttsVoice; const vs = speechSynthesis.getVoices(); ttsVoice = vs.find(v => /en-GB/i.test(v.lang) && /natural|neural|google|siri|premium|enhanced/i.test(v.name)) || vs.find(v => /en-(GB|US)/i.test(v.lang) && v.localService) || vs.find(v => /^en/i.test(v.lang)) || null; return ttsVoice; }
if (TTS) try { speechSynthesis.onvoiceschanged = () => { ttsVoice = null; pickVoice(); }; } catch {}
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
let kaiAudio = null;
function audioEl() { if (!kaiAudio) { kaiAudio = new Audio(); kaiAudio.preload = "auto"; kaiAudio.setAttribute("playsinline", ""); } return kaiAudio; }
function unlockTTS() {
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
  // a real <audio> element plays through the media channel, which ignores the silent switch; unlock it on this tap
  if (!U.audioUnlocked) { try { const a = audioEl(); a.src = SILENT_WAV; const p = a.play(); if (p) p.then(() => { U.audioUnlocked = true; }).catch(() => {}); else U.audioUnlocked = true; } catch {} }
  if (!TTS || U.ttsUnlocked) return; try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); U.ttsUnlocked = true; } catch {}
}
// KAI's AI voice: audio files from the server (free via Groq). Plays even on silent; falls back to the phone's voice.
const cloudVoiceOn = () => AI_ON && S.mode === "cloud" && navigator.onLine !== false && lsGet("tb.cloudVoice") !== false && !U.cloudVoiceBroken;
let cloudJob = 0;
async function cloudSpeak(text, onDone) {
  const job = ++cloudJob, parts = String(text).replace(/\s+/g, " ").match(/[^.!?]+[.!?]*\s*/g) || [text], chunks = [];
  parts.forEach(p => { const l = chunks[chunks.length - 1]; if (l && (l + p).length < 230) chunks[chunks.length - 1] = l + p; else chunks.push(p.slice(0, 560)); });
  const voice = lsGet("tb.kaiVoice") || "hannah", get = i => i < chunks.length ? api.tts(chunks[i].trim(), voice) : null;
  try {
    let next = get(0);
    for (let i = 0; i < chunks.length; i++) {
      const blob = await next; if (job !== cloudJob) return;
      next = get(i + 1);
      const url = URL.createObjectURL(blob), a = audioEl();
      await new Promise((res, rej) => { a.onended = res; a.onerror = () => rej(new Error("play")); a.src = url; const p = a.play(); if (p) p.catch(rej); });
      URL.revokeObjectURL(url); if (job !== cloudJob) return;
    }
    onDone?.();
  } catch (e) {
    if (job !== cloudJob) return;
    if (/terms|isn't set up|AI voice 4/.test(e?.message || "")) U.cloudVoiceBroken = true;
    webSpeak(text, onDone); // fall back to the phone's own voice
  }
}
let ttsKeep = null;
function speakLong(text, onDone) {
  if (!text) return onDone?.();
  if (cloudVoiceOn()) { try { speechSynthesis.cancel(); } catch {} clearInterval(ttsKeep); const done = () => { U.ask && (U.ask.speaking = false); onDone?.(); if (U.sheet?.type === "ask") $(".ask-stop")?.remove(); }; return cloudSpeak(text, done); }
  return webSpeak(text, onDone);
}
function webSpeak(text, onDone) {
  if (!TTS || !text) return onDone?.();
  try { speechSynthesis.cancel(); } catch {}
  const parts = String(text).replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]*\s*/g) || [text], chunks = [];
  parts.forEach(p => { const last = chunks[chunks.length - 1]; if (last && (last + p).length < 180) chunks[chunks.length - 1] = last + p; else chunks.push(p); });
  setTimeout(() => {
    chunks.forEach((c, i) => { const u = new SpeechSynthesisUtterance(c.trim()); const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-GB"; u.rate = 1.02; if (i === chunks.length - 1) { u.onend = () => { clearInterval(ttsKeep); U.ask && (U.ask.speaking = false); onDone?.(); if (U.sheet?.type === "ask") $(".ask-stop")?.remove(); }; u.onerror = u.onend; } speechSynthesis.speak(u); });
    clearInterval(ttsKeep); ttsKeep = setInterval(() => { try { if (!speechSynthesis.speaking) clearInterval(ttsKeep); else if (!/Android|iPhone|iPad/i.test(navigator.userAgent)) { speechSynthesis.pause(); speechSynthesis.resume(); } } catch {} }, 10000);
  }, 250);
}
function stopSpeaking() { cloudJob++; try { kaiAudio?.pause(); } catch {} try { speechSynthesis.cancel(); } catch {} clearInterval(ttsKeep); if (U.ask) U.ask.speaking = false; }
async function askRun(q, byVoice = false) {
  q = (q || "").trim(); if (!q) return; const A = U.ask; A.busy = true;
  let a;
  if (askAIOn() && !/^\s*(add|remind me|create|new task|move|push|assign|mark|tick|star|unstar|make|set)\b/i.test(q)) {
    A.thinking = true; if (U.sheet?.type === "ask") askSheet();
    try { a = await askAI(q); } catch (e) { A.aiErr = e.message || String(e); }
    A.thinking = false;
  }
  if (!a) try { a = await askAnswer(q); if (a && A.aiErr) { a.html += `<small class="ask-ai">Offline answer (AI unavailable: ${esc(A.aiErr)})</small>`; A.aiErr = null; } } catch (e) { a = { say: "Sorry, something went wrong.", html: `<p>Sorry, something went wrong: ${esc(e.message || e)}</p>` }; }
  if (!a) a = { say: "Sorry, I didn't get that. Try asking what's pending, or your calendar for next week.", html: `<p>I didn't get that. Try one of these:</p><div class="ask-ex">${ASK_EX.slice(0, 6).map(e => `<button class="chip-btn" data-action="x-ask-ex">${esc(e)}</button>`).join("")}</div>` };
  A.log.push({ q, a, voice: byVoice, ai: !!a.ai }); A.log = A.log.slice(-12); A.busy = false;
  const talk = TTS && !A.muted && (byVoice || A.readAll);
  if (talk) A.speaking = true;
  if (U.sheet?.type === "ask") askSheet();
  if (talk) speakLong(a.say);
}
const micMode = () => lsGet("tb.micMode") || (IS_IOS ? "keyboard" : "builtin");
function askDictate() {
  const A = U.ask; A.dictate = true; askSheet();
  $("#sheet").classList.add("on"); const i = $("#ask-in"); if (i) { i.focus({ preventScroll: true }); setTimeout(() => { if (document.activeElement !== i) i.focus(); }, 60); }
}
function voiceErr(code) {
  if (code === "not-allowed" || code === "service-not-allowed") toast("Microphone is blocked. Allow it for taskerbay.com in your browser's site settings, then try again.");
  else if (code === "audio-capture") toast("No microphone found. Check your mic is connected and not used by another app.");
  else if (code === "network") toast("Voice needs an internet connection. Check your connection, or type instead.");
  else if (code === "no-speech") toast("Didn't hear anything. Tap the mic and speak a little louder.");
}
function askListen() {
  if (micMode() === "keyboard") return askDictate();
  const A = U.ask; if (!SPEECH) return;
  if (A.listening) { try { A.rec?.stop(); } catch {} return; }
  stopSpeaking(); unlockTTS(); wakeStop();
  const r = new SPEECH(); r.lang = L.lang() === "ar" ? "ar-AE" : "en-US"; r.interimResults = true; r.maxAlternatives = 1; A.rec = r; A.listening = true; askSheet();
  let final = "";
  r.onresult = e => { let s = ""; for (const res of e.results) s += res[0].transcript; final = s; const i = $("#ask-in"); if (i) i.value = s; };
  let err = "";
  r.onerror = e => { err = e.error; A.listening = false; if (U.sheet?.type === "ask") askSheet(); voiceErr(e.error); };
  r.onend = () => { A.listening = false; if (U.sheet?.type !== "ask") return; askSheet(); if (final.trim()) askRun(final, true); else if (!err) toast("Didn't catch that. Tap the mic and speak, or type your question."); };
  try { r.start(); } catch { A.listening = false; askSheet(); setTimeout(() => { try { if (!A.listening) askListen(); } catch {} }, 400); }
}

/* ================= Trial: ask for more time or permanent access ================= */
const trialEnd = () => U.acc && !U.acc.is_admin && U.acc.access_until ? new Date(U.acc.access_until) : null;
function trialLeftText(d) { const ms = d - Date.now(), days = Math.ceil(ms / 864e5); return ms <= 0 ? "has ended" : ms < 864e5 ? `ends in ${Math.max(1, Math.round(ms / 36e5))} h` : `ends in ${days} day${days === 1 ? "" : "s"}`; }
async function loadMyExt() { if (S.mode !== "cloud" || U.extLoaded) return; U.extLoaded = true; try { U.ext = await api.myExtension(); if (S.ready) render(); } catch (e) {} }
function trialBanner() {
  const d = trialEnd(); if (!d || d - Date.now() > 7 * 864e5) return "";
  loadMyExt(); const r = U.ext?.ext_request;
  return `<div class="trial-banner ${d - Date.now() < 3 * 864e5 ? "warn" : ""}"><span>⏳</span><p><b>Your trial ${trialLeftText(d)}</b> (${esc(fmtWhen(d.toISOString()))}).${r ? ` You asked for ${r === "permanent" ? "permanent access" : "more time"}; the owner has been told.` : " Want to keep using TaskerBay?"}</p>${r ? `<button class="btn ghost sm" data-action="x-ext" data-v="${r === "permanent" ? "extend" : "permanent"}">${r === "permanent" ? "Ask for more time" : "Ask for permanent"}</button>` : `<button class="btn sm" data-action="x-ext" data-v="extend">Ask for more time</button><button class="btn ghost sm" data-action="x-ext" data-v="permanent">Permanent</button>`}</div>`;
}
function extSheet(kind) {
  U.sheet = { type: "ext" };
  openSheet(`<h2 id="sheet-title">${kind === "permanent" ? "🎟️ Ask for permanent access" : "⏳ Ask for more time"}</h2>
  <form data-form="x-ext" data-v="${kind}"><p class="muted" style="margin:-4px 0 12px">The owner gets an alert and an email. You'll get an email as soon as they ${kind === "permanent" ? "decide" : "extend your trial"}.</p>
  <div class="field"><label for="ext-note">Message (optional)</label><textarea class="inp" id="ext-note" rows="3" maxlength="500" placeholder="${kind === "permanent" ? "e.g. I use it every day for my team's work." : "e.g. I need two more weeks to try it with my team."}"></textarea></div>
  <div class="sheet-actions"><button class="btn" type="submit">Send request</button></div></form>`);
}
function yourAccessCard() {
  const d = trialEnd(); if (!d) return "";
  loadMyExt(); const r = U.ext?.ext_request;
  return `<div class="card"><div class="card-h"><h2>🎟️ Your access</h2></div>
    <p style="margin:0 0 10px;font-size:14px">You're on a trial that ${trialLeftText(d)}: <b>${esc(fmtWhen(d.toISOString()))}</b>.</p>
    ${r ? `<p class="muted" style="margin:0 0 10px;font-size:13.5px">✅ You asked for ${r === "permanent" ? "permanent access" : "more time"} ${esc(timeAgo(U.ext.ext_requested_at))}. You'll get an email when the owner answers.</p>` : ""}
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ${r ? "ghost" : ""}" data-action="x-ext" data-v="extend">Ask for more time</button><button class="btn ghost" data-action="x-ext" data-v="permanent">Ask for permanent access</button></div></div>`;
}

/* ================= Fund reports ================= */
const fundTabs = f => `<div class="seg fund-tabs" style="margin-bottom:14px">${[["overview", "Overview"], ["reports", "📊 Reports"], ["ledger", "📒 Ledger"]].map(([k, l]) => `<button class="${(U.fundTab || "overview") === k ? "on" : ""}" data-action="fd-tab" data-v="${k}">${l}</button>`).join("")}</div>`;
function fundHeader(f) {
  return `<div class="view-h"><div><button class="link" data-action="fd-back" style="margin-bottom:6px;font-weight:700">‹ All funds</button><h1>${esc(f.name)}</h1><p>${{ owner: "You're the admin", approver: "You're an approver", member: "You're a member" }[fundRoleOf(f)] || ""} · ${esc(f.currency)}</p></div></div>${fundTabs(f)}`;
}
function fundPeriod() {
  const p = U.fundPer || "all", t = parseKey(dkey());
  if (p === "month") return [dkey(new Date(t.getFullYear(), t.getMonth(), 1)), dkey(t), "This month"];
  if (p === "last") return [dkey(new Date(t.getFullYear(), t.getMonth() - 1, 1)), dkey(new Date(t.getFullYear(), t.getMonth(), 0)), "Last month"];
  if (p === "30") return [dkey(addDays(t, -29)), dkey(t), "Last 30 days"];
  if (p === "custom") return [U.fundFrom || dkey(addDays(t, -29)), U.fundTo || dkey(t), "Custom"];
  return ["0000-01-01", "9999-12-31", "All time"];
}
function fundReportData(f) {
  const [from, to, label] = fundPeriod(), who = U.fundRepWho || "", cat = U.fundRepCat || "";
  const all = S.db.fund_entries.filter(x => x.project_id === f.id);
  const inScope = x => x.date >= from && x.date <= to && (!who || x.member_id === who) && (!cat || x.category === cat);
  const es = all.filter(inScope), ok = es.filter(x => x.status === "approved"), pend = es.filter(x => x.status === "pending"), rej = es.filter(x => x.status === "rejected");
  const sum = (a, k) => a.filter(x => x.kind === k).reduce((n, x) => n + +x.amount, 0);
  const spent = sum(ok, "out"), coll = sum(ok, "in"), budget = +f.total_budget || 0;
  const allSpent = all.filter(x => x.status === "approved" && x.kind === "out").reduce((n, x) => n + +x.amount, 0);
  const dated = ok.map(x => x.date).sort(), d0 = dated[0], d1 = dated[dated.length - 1];
  const days = d0 ? Math.max(1, Math.round((parseKey(d1 > dkey() ? d1 : dkey()) - parseKey(d0)) / 864e5) + 1) : 0;
  const perDay = days ? spent / days : 0, left = budget - allSpent;
  const runOut = budget && perDay > 0 && left > 0 ? addDays(new Date(), Math.ceil(left / perDay)) : null;
  const byCat = {}, byPer = {}, byMonth = {};
  ok.forEach(x => { (byCat[x.category] ||= { in: 0, out: 0, n: 0 })[x.kind] += +x.amount; byCat[x.category].n++; (byPer[x.member_id] ||= { in: 0, out: 0, n: 0 })[x.kind] += +x.amount; byPer[x.member_id].n++; const m = x.date.slice(0, 7); (byMonth[m] ||= { in: 0, out: 0 })[x.kind] += +x.amount; });
  const reviewed = es.filter(x => x.reviewed_at && x.created_by !== x.reviewed_by), turn = reviewed.map(x => (new Date(x.reviewed_at) - new Date(x.created_at)) / 36e5).filter(h => h >= 0);
  const avgTurn = turn.length ? turn.reduce((a, b) => a + b, 0) / turn.length : null;
  const oldest = pend.length ? Math.max(...pend.map(x => (Date.now() - new Date(x.created_at)) / 864e5)) : 0;
  const avgOut = ok.filter(x => x.kind === "out").length ? spent / ok.filter(x => x.kind === "out").length : 0;
  const ex = [];
  fMembers(f).forEach(m => { const lim = m.limit_amount == null ? null : +m.limit_amount, out = all.filter(x => x.member_id === m.id && x.status === "approved" && x.kind === "out").reduce((n, x) => n + +x.amount, 0); if (lim != null && out > lim) ex.push(`⚠️ ${m.name} is over their limit: ${fmoney(f, out)} of ${fmoney(f, lim)}.`); });
  Object.entries(f.cat_budgets || {}).forEach(([c, b]) => { const out = all.filter(x => x.category === c && x.status === "approved" && x.kind === "out").reduce((n, x) => n + +x.amount, 0); if (out > b) ex.push(`⚠️ ${c} is over its budget: ${fmoney(f, out)} of ${fmoney(f, b)}.`); });
  if (budget && allSpent > budget) ex.push(`⚠️ The fund is over budget by ${fmoney(f, allSpent - budget)}.`);
  ok.filter(x => x.kind === "out" && avgOut && +x.amount >= avgOut * 3 && +x.amount > 0).slice(0, 5).forEach(x => ex.push(`🔎 Large spend: ${fmoney(f, x.amount)} · ${x.title || x.category} (${refOf(f, x)}), about ${Math.round(+x.amount / avgOut)}× the average.`));
  if (oldest >= 3) ex.push(`⏳ ${pend.length} entr${pend.length === 1 ? "y has" : "ies have"} been waiting, the oldest for ${Math.floor(oldest)} days.`);
  if (rej.length) ex.push(`❌ ${rej.length} entr${rej.length === 1 ? "y was" : "ies were"} rejected in this period (${fmoney(f, rej.reduce((n, x) => n + +x.amount, 0))}).`);
  return { from, to, label, es, ok, pend, rej, spent, coll, budget, allSpent, left, perDay, runOut, byCat, byPer, byMonth, avgTurn, oldest, ex, reviewed };
}
const hrs = h => h == null ? "–" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${Math.round(h / 24)} days`;
function vFundReports(f) {
  const R = fundReportData(f), mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed";
  const cats = [...new Set(S.db.fund_entries.filter(x => x.project_id === f.id).map(x => x.category))].sort();
  // cumulative spend vs budget
  const outs = R.ok.filter(x => x.kind === "out").sort((a, b) => a.date.localeCompare(b.date));
  let cum = 0; const pts = outs.map(x => [x.date, (cum += +x.amount)]);
  const maxY = Math.max(R.budget || 0, cum, 1), W = 320, H = 130;
  const xs = pts.length ? [parseKey(pts[0][0]).getTime(), parseKey(pts[pts.length - 1][0]).getTime()] : [0, 1], xr = Math.max(1, xs[1] - xs[0]);
  const line = pts.map(([d, v]) => `${((parseKey(d).getTime() - xs[0]) / xr * W).toFixed(1)},${(H - v / maxY * H).toFixed(1)}`).join(" ");
  const curve = pts.length > 1 ? `<svg viewBox="-4 -4 ${W + 8} ${H + 8}" class="fr-curve" preserveAspectRatio="none">${R.budget ? `<line x1="0" x2="${W}" y1="${H - R.budget / maxY * H}" y2="${H - R.budget / maxY * H}" stroke="var(--red)" stroke-dasharray="5 4" stroke-width="1.5" vector-effect="non-scaling-stroke"/>` : ""}<polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="3" vector-effect="non-scaling-stroke"/></svg><div class="fr-leg"><span><i style="background:var(--accent)"></i>spent so far</span>${R.budget ? `<span><i style="background:var(--red)"></i>budget</span>` : ""}</div>` : `<p class="muted" style="font-size:13px">Needs at least two approved spends.</p>`;
  const bar = (label, v, max, extra = "", color = "var(--accent)") => `<div class="fr-bar"><span>${esc(label)}</span><i style="width:${max ? Math.min(100, v / max * 100) : 0}%;background:${color}"></i><b>${fmoney(f, v)}</b>${extra}</div>`;
  const catMax = Math.max(1, ...Object.entries(R.byCat).map(([c, v]) => Math.max(v.out, +(f.cat_budgets || {})[c] || 0)));
  const perMax = Math.max(1, ...Object.entries(R.byPer).map(([id, v]) => Math.max(v.out, +(S.db.fund_members.find(m => m.id === id)?.limit_amount || 0))));
  const months = Object.keys(R.byMonth).sort(), mMax = Math.max(1, ...months.map(m => Math.max(R.byMonth[m].in, R.byMonth[m].out)));
  return `<div class="card fr-filters">
    <div class="seg wrap">${[["all", "All time"], ["month", "This month"], ["last", "Last month"], ["30", "30 days"], ["custom", "Custom"]].map(([k, l]) => `<button class="${(U.fundPer || "all") === k ? "on" : ""}" data-action="fd-per" data-v="${k}">${l}</button>`).join("")}</div>
    ${(U.fundPer || "all") === "custom" ? `<div class="hol-add"><input class="inp" type="date" id="fr-from" value="${R.from}" aria-label="From"><input class="inp" type="date" id="fr-to" value="${R.to}" aria-label="To"></div>` : ""}
    <div class="hol-add"><select class="inp" id="fr-who" aria-label="Person"><option value="">Everyone</option>${fMembers(f).map(m => `<option value="${m.id}" ${U.fundRepWho === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}</select>
      <select class="inp" id="fr-cat" aria-label="Category"><option value="">All categories</option>${cats.map(c => `<option ${U.fundRepCat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
    <div class="fr-ex"><button class="btn" data-action="fr-pdf">📄 PDF report</button><button class="btn ghost" data-action="fr-csv">⬇ Excel / CSV</button></div></div>
  <div class="grid g-stats fund-stats" style="margin-top:14px">
    <div class="card stat" style="--c:var(--red)"><div class="k"><i></i>Spent</div><div class="v num">${famt(R.spent)}</div><div class="d">${esc(R.label)} · posted</div></div>
    <div class="card stat" style="--c:var(--green)"><div class="k"><i></i>Collected</div><div class="v num">${famt(R.coll)}</div><div class="d">Net ${famt(R.coll - R.spent)}</div></div>
    <div class="card stat" style="--c:var(--gold)"><div class="k"><i></i>Burn rate</div><div class="v num">${famt(R.perDay)}</div><div class="d">per day${R.runOut ? ` · budget lasts to ${R.runOut.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</div></div>
    <div class="card stat" style="--c:var(--accent)"><div class="k"><i></i>Approvals</div><div class="v num">${R.pend.length}</div><div class="d">waiting · avg ${hrs(R.avgTurn)} to approve</div></div>
  </div>
  ${R.ex.length ? `<div class="card mt fr-flags"><div class="card-h"><h2>🚩 Needs attention</h2></div><ul>${R.ex.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
  <div class="grid g-2 mt">
    <div class="card"><div class="card-h"><h2>Spending vs budget</h2></div>${curve}</div>
    <div class="card"><div class="card-h"><h2>By category</h2><span class="sub">spent${Object.keys(f.cat_budgets || {}).length ? " · | budget" : ""}</span></div>${Object.entries(R.byCat).filter(([, v]) => v.out > 0).sort((a, b) => b[1].out - a[1].out).map(([c, v]) => { const b = +(f.cat_budgets || {})[c] || 0; return bar(c, v.out, catMax, b ? `<em class="fr-mark" style="left:calc(64px + (100% - 150px) * ${Math.min(1, b / catMax)})" title="Budget ${fmoney(f, b)}"></em>` : "", b && v.out > b ? "var(--red)" : "var(--accent)"); }).join("") || `<p class="muted">Nothing posted.</p>`}</div>
    <div class="card"><div class="card-h"><h2>By person</h2><span class="sub">spent · | limit</span></div>${Object.entries(R.byPer).filter(([, v]) => v.out > 0).sort((a, b) => b[1].out - a[1].out).map(([id, v]) => { const lim = S.db.fund_members.find(m => m.id === id)?.limit_amount; return bar(mName(id), v.out, perMax, lim != null ? `<em class="fr-mark" style="left:calc(64px + (100% - 150px) * ${Math.min(1, +lim / perMax)})" title="Limit ${fmoney(f, lim)}"></em>` : "", lim != null && v.out > +lim ? "var(--red)" : "var(--blue)"); }).join("") || `<p class="muted">Nothing posted.</p>`}</div>
    <div class="card"><div class="card-h"><h2>Month by month</h2><span class="sub"><i class="lg" style="background:var(--green)"></i>in <i class="lg" style="background:var(--red)"></i>out</span></div>${months.length ? `<div class="fr-months">${months.map(m => `<div><div class="fr-mb"><i style="height:${R.byMonth[m].in / mMax * 100}%;background:var(--green)"></i><i style="height:${R.byMonth[m].out / mMax * 100}%;background:var(--red)"></i></div><small>${new Date(m + "-01T00:00").toLocaleDateString("en-GB", { month: "short" })}</small></div>`).join("")}</div>` : `<p class="muted">Nothing posted.</p>`}</div>
  </div>
  <div class="card mt"><div class="card-h"><h2>✅ Approval log</h2><span class="sub">${R.reviewed.length}</span></div>
    ${R.reviewed.length ? `<div class="ftable-wrap"><table class="ftable"><thead><tr><th>Ref</th><th>Entry</th><th>By</th><th>Result</th><th>Reviewed by</th><th>Took</th></tr></thead><tbody>${R.reviewed.sort((a, b) => b.reviewed_at.localeCompare(a.reviewed_at)).slice(0, 40).map(x => `<tr><td>${refOf(f, x) || "–"}</td><td>${esc(x.title || x.category)} · ${fmoney(f, x.amount)}</td><td>${esc(nameOf(x.created_by))}</td><td>${stChip(x.status)}</td><td>${esc(nameOf(x.reviewed_by))}<br><small class="muted">${esc(fmtWhen(x.reviewed_at))}</small></td><td>${hrs((new Date(x.reviewed_at) - new Date(x.created_at)) / 36e5)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted" style="margin:0">No reviews in this period.</p>`}</div>`;
}
function ledgerRows(f, R) {
  let bal = 0;
  return R.ok.slice().sort((a, b) => (a.ref_no || 0) - (b.ref_no || 0)).map(x => { bal += x.kind === "in" ? +x.amount : -x.amount; return { x, bal }; });
}
function vFundLedger(f) {
  const R = fundReportData(f), mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed", rows = ledgerRows(f, R);
  return `<div class="card fr-filters"><div class="seg wrap">${[["all", "All time"], ["month", "This month"], ["last", "Last month"], ["30", "30 days"]].map(([k, l]) => `<button class="${(U.fundPer || "all") === k ? "on" : ""}" data-action="fd-per" data-v="${k}">${l}</button>`).join("")}</div><div class="fr-ex"><button class="btn ghost" data-action="fr-csv">⬇ Excel / CSV</button></div></div>
  <div class="card mt"><div class="card-h"><h2>📒 Posted entries</h2><span class="sub">${rows.length} · only approved entries are posted</span></div>
  ${rows.length ? `<div class="ftable-wrap"><table class="ftable ledger"><thead><tr><th>Ref</th><th>Date</th><th>Person</th><th>Details</th><th>In</th><th>Out</th><th>Balance</th></tr></thead><tbody>${rows.map(({ x, bal }) => `<tr data-action="fd-entry" data-id="${x.id}"><td><b>${refOf(f, x)}</b></td><td>${parseKey(x.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit" })}</td><td>${esc(mName(x.member_id))}</td><td>${esc(x.title || x.category)}<br><small class="muted">${esc(x.category)}${x.note ? " · " + esc(x.note) : ""}</small></td><td class="amt-in">${x.kind === "in" ? famt(x.amount) : ""}</td><td class="amt-out">${x.kind === "out" ? famt(x.amount) : ""}</td><td class="num" style="${bal < 0 ? "color:var(--red)" : ""}">${famt(bal)}</td></tr>`).join("")}</tbody>
  <tfoot><tr><td colspan="4">Total</td><td>${famt(R.coll)}</td><td>${famt(R.spent)}</td><td>${famt(R.coll - R.spent)}</td></tr></tfoot></table></div>` : `<p class="muted" style="margin:0">Nothing posted in this period.</p>`}
  <p class="muted" style="font-size:12.5px;margin:10px 0 0">Balance = collected minus spent, in posting order. Waiting and rejected entries never appear here.</p></div>`;
}
function fundCsv(f) {
  const R = fundReportData(f), mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed";
  const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["Ref", "Status", "Date", "Person", "Type", "Category", "Title", "Note", `Amount (${f.currency})`, "Added by", "Added at", "Reviewed by", "Reviewed at", "Review note"];
  const lines = R.es.slice().sort((a, b) => a.date.localeCompare(b.date)).map(x => [refOf(f, x), x.status, x.date, mName(x.member_id), x.kind === "in" ? "Collected" : "Spent", x.category, x.title, x.note, (x.kind === "in" ? 1 : -1) * +x.amount, nameOf(x.created_by), x.created_at?.slice(0, 16).replace("T", " "), x.reviewed_by ? nameOf(x.reviewed_by) : "", x.reviewed_at?.slice(0, 16).replace("T", " ") || "", x.review_note || ""]);
  const csv = "﻿" + [head, ...lines].map(r => r.map(q).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" }), a = document.createElement("a"), url = URL.createObjectURL(blob);
  a.href = url; a.download = `${f.name.replace(/[^\w\- ]+/g, "").trim() || "fund"} - ${R.label}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast("Downloaded. It opens in Excel.");
}
async function fundReportPdf(f) {
  const { Report } = await import("./pdf.js");
  const R = fundReportData(f), mName = id => S.db.fund_members.find(m => m.id === id)?.name || "Removed", m2 = v => fmoney(f, v);
  const r = new Report({ title: `${f.name} · fund report`, subtitle: `${R.label}${R.label !== "All time" ? ` (${R.from} to ${R.to})` : ""}${U.fundRepWho ? " · " + mName(U.fundRepWho) : ""}${U.fundRepCat ? " · " + U.fundRepCat : ""} · made ${new Date().toLocaleDateString("en-GB")} by ${nameOf(me())}`, footer: "TaskerBay · taskerbay.com" });
  r.heading("Summary");
  r.boxes([["Budget", m2(R.budget)], ["Spent (posted)", m2(R.spent), [200, 40, 40]], ["Collected", m2(R.coll), [22, 140, 80]], ["Budget left", m2(R.left), R.left < 0 ? [200, 40, 40] : null], ["Burn rate / day", m2(R.perDay)], ["Waiting approval", String(R.pend.length)]]);
  if (R.runOut) r.note(`At the current pace the budget lasts until ${R.runOut.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}.`);
  if (R.ex.length) { r.heading("Needs attention"); R.ex.forEach(x => r.note(x.replace(/^[^\w]+\s*/u, "• "))); }
  r.heading("By category");
  r.table([{ h: "Category", w: .4, bold: true }, { h: "Spent", w: .2, align: "right" }, { h: "Budget", w: .2, align: "right" }, { h: "Collected", w: .2, align: "right" }], Object.entries(R.byCat).sort((a, b) => b[1].out - a[1].out).map(([c, v]) => [c, m2(v.out), (f.cat_budgets || {})[c] ? m2(f.cat_budgets[c]) : "-", m2(v.in)]));
  r.heading("By person");
  r.table([{ h: "Person", w: .34, bold: true }, { h: "Spent", w: .18, align: "right" }, { h: "Limit", w: .18, align: "right" }, { h: "Collected", w: .15, align: "right" }, { h: "Entries", w: .15, align: "right" }], Object.entries(R.byPer).map(([id, v]) => { const lim = S.db.fund_members.find(m => m.id === id)?.limit_amount; return [mName(id), m2(v.out), lim == null ? "-" : m2(lim), m2(v.in), String(v.n)]; }), { rowColor: row => row[2] !== "-" && parseFloat(String(row[1]).replace(/[^\d.]/g, "")) > parseFloat(String(row[2]).replace(/[^\d.]/g, "")) ? [200, 40, 40] : null });
  r.heading("Ledger (posted entries)");
  r.table([{ h: "Ref", w: .13, bold: true }, { h: "Date", w: .12 }, { h: "Person", w: .17 }, { h: "Details", w: .28 }, { h: "Amount", w: .15, align: "right" }, { h: "Balance", w: .15, align: "right" }], ledgerRows(f, R).map(({ x, bal }) => [refOf(f, x), x.date, mName(x.member_id), x.title || x.category, (x.kind === "in" ? "+" : "-") + famt(x.amount), famt(bal)]));
  if (R.pend.length) { r.heading("Waiting for approval"); r.table([{ h: "Date", w: .15 }, { h: "Person", w: .2 }, { h: "Details", w: .4, bold: true }, { h: "Amount", w: .25, align: "right" }], R.pend.map(x => [x.date, mName(x.member_id), x.title || x.category, (x.kind === "in" ? "+" : "-") + famt(x.amount)]), { rowColor: () => [170, 120, 0] }); }
  if (R.reviewed.length) { r.heading("Approval log"); r.table([{ h: "Ref", w: .12 }, { h: "Entry", w: .3, bold: true }, { h: "Result", w: .13 }, { h: "Reviewed by", w: .25 }, { h: "Took", w: .2, align: "right" }], R.reviewed.sort((a, b) => a.reviewed_at.localeCompare(b.reviewed_at)).map(x => [refOf(f, x) || "-", `${x.title || x.category} ${famt(x.amount)}`, x.status, nameOf(x.reviewed_by), hrs((new Date(x.reviewed_at) - new Date(x.created_at)) / 36e5)])); }
  await savePdf(r, `${f.name.replace(/[^\w\- ]+/g, "").trim() || "fund"} report.pdf`, `${f.name} report`);
}

/* ================= Morning email ================= */
function digestCard() {
  if (S.mode !== "cloud") return "";
  const p = profile(me()) || {}, mode = p.email_digest || "off", hr = p.email_digest_hour ?? 7;
  const hl = h => `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;
  return `<div class="card"><div class="card-h"><h2>☀️ Morning email</h2></div>
    <p class="muted" style="margin:0 0 10px;font-size:14px">A short email each morning with what's due today, what's overdue, the week ahead and anything waiting for your approval. Days with nothing due are skipped.</p>
    <div class="seg" role="group" aria-label="Morning email">${[["off", "Off"], ["weekdays", "Mon–Fri"], ["daily", "Every day"]].map(([v, l]) => `<button class="${mode === v ? "on" : ""}" data-action="dg-mode" data-v="${v}">${l}</button>`).join("")}</div>
    ${mode !== "off" ? `<div class="field" style="margin-top:12px"><label for="dg-hour">Send at</label><select class="inp" id="dg-hour">${[5, 6, 7, 8, 9, 10].map(h => `<option value="${h}" ${h === hr ? "selected" : ""}>${hl(h)}</option>`).join("")}</select></div>` : ""}
    <button class="btn ghost" data-action="dg-test" style="margin-top:12px">Send me today's email now</button></div>`;
}
async function digestAction(act, a) {
  const pr = profile(me());
  if (act === "dg-mode") { const v = a.dataset.v; try { await api.updateProfile({ email_digest: v }); if (pr) localUpsert("profiles", { ...pr, email_digest: v }); toast(v === "off" ? "Morning email turned off." : "Morning email is on."); } catch (e) { toast(e.message); } render(); return; }
  if (act === "dg-test") { a.disabled = true; a.textContent = "Sending…"; try { const r = await api.mail("digest"); toast(r?.sent ? `Sent to ${r.email}.` : "Nothing to send."); } catch (e) { toast(e.message); } a.disabled = false; a.textContent = "Send me today's email now"; }
}

/* ================= Access approval ================= */
const accessOk = acc => !!acc?.approved && (acc.is_admin || (!!acc.activated_at && (!acc.access_until || new Date(acc.access_until) > new Date())));
const fmtWhen = t => new Date(t).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
// Opened from the activation email: wait for a real tap before using the one-time token (mail scanners open links but don't tap buttons)
function activateLinkScreen(tok) {
  $("#root").innerHTML = `<div class="auth"><div class="auth-card">
    <div class="brand"><img src="icons/logo-full.png" alt="TaskerBay" class="brand-full" width="190" height="63"></div>
    <h1>Activate your account</h1><p class="lead">Your TaskerBay access is approved. Tap the button to continue, then choose your password.</p>
    <button class="btn" id="act-go" style="width:100%">Activate my account</button><p class="muted" id="act-msg" style="margin:10px 0 0;font-size:13.5px"></p></div></div>`;
  $("#act-go").onclick = async e => {
    e.target.disabled = true; e.target.textContent = "Checking the link…";
    try { await api.verifyActivation(tok); history.replaceState(null, "", location.pathname); location.reload(); }
    catch (err) { history.replaceState(null, "", location.pathname); e.target.disabled = false; e.target.textContent = "Go to sign in"; e.target.onclick = () => location.reload();
      $("#act-msg").textContent = "This activation link has expired or was already used. Sign in with your email and password, then tap “Send the activation email again”."; }
  };
}
async function activationScreen(acc) {
  const via = await api.signInMethods?.().catch(() => []) || [];
  const fromLink = via.some(m => /otp|magiclink|recovery|invite|email/.test(m));
  const first = acc?.full_name ? ", " + esc(acc.full_name.split(" ")[0]) : "";
  $("#root").innerHTML = `<div class="auth"><div class="auth-card">
    <div class="brand"><img src="icons/logo-full.png" alt="TaskerBay" class="brand-full" width="190" height="63"></div>
    ${fromLink ? `<h1>Activate your account</h1>
    <p class="lead">Welcome${first}! Your access is approved. Enter your password to activate your account (${esc(S.user.email || "")}).</p>
    <form id="act-f"><div class="field"><label for="act-p">Password</label><input class="inp" id="act-p" type="password" minlength="8" required autocomplete="new-password" placeholder="At least 8 characters"></div>
    <div class="field"><label for="act-p2">Type it again</label><input class="inp" id="act-p2" type="password" minlength="8" required autocomplete="new-password"></div>
    <p class="muted" style="font-size:13px;margin:-2px 0 12px">You can use the same password you chose when you signed up.</p>
    <button class="btn" type="submit" style="width:100%">Activate my account</button><p class="muted" id="act-msg" style="margin:10px 0 0;font-size:13.5px"></p></form>`
    : `<h1>You're approved 🎉</h1>
    <p class="lead">Thanks${first}. Your access has been approved. We've emailed an activation link to <b>${esc(S.user.email || "")}</b>. Open it, then enter your password to activate your account.</p>
    <button class="btn" id="act-resend">Send the activation email again</button><p class="muted" id="act-msg" style="margin:10px 0 0;font-size:13.5px"></p>
    <div class="alt">or</div><button class="btn ghost" onclick="location.reload()">I've activated, check again</button>`}
    <div class="alt">or</div><button class="btn ghost" id="pend-out">Sign out</button></div></div>`;
  $("#pend-out").onclick = () => api.signOut();
  const msg = t => { const m = $("#act-msg"); if (m) m.textContent = t; };
  if ($("#act-resend")) $("#act-resend").onclick = async e => { e.target.disabled = true; try { await api.mail("activation"); msg(`Sent. Check ${S.user.email} (and the spam folder).`); } catch (err) { msg(err.message); } setTimeout(() => { e.target.disabled = false; }, 60e3); };
  if ($("#act-f")) $("#act-f").onsubmit = async e => {
    e.preventDefault(); const p1 = $("#act-p").value, p2 = $("#act-p2").value;
    if (p1.length < 8) return msg("Use at least 8 characters.");
    if (p1 !== p2) return msg("The two passwords don't match.");
    const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Activating…";
    try { await api.activate(p1); msg("Activated! Opening TaskerBay…"); history.replaceState(null, "", location.pathname); setTimeout(() => location.reload(), 800); }
    catch (err) { b.disabled = false; b.textContent = "Activate my account"; msg(err.message); }
  };
}
function pendingScreen(acc) {
  const ended = acc?.approved && acc.access_until && new Date(acc.access_until) <= new Date();
  if (acc?.approved && !acc.is_admin && !acc.activated_at && !ended) { activationScreen(acc); return; }
  $("#root").innerHTML = `<div class="auth"><div class="auth-card">
    <div class="brand"><img src="icons/logo-full.png" alt="TaskerBay" class="brand-full" width="190" height="63"></div>
    ${ended ? `<h1>Your trial has ended</h1>
    <p class="lead">Your trial ended on ${esc(fmtWhen(acc.access_until))}. Your tasks are kept safe. Ask the owner for more time or permanent access. You'll get an email when they answer.</p>
    <div id="ext-box"><textarea class="inp" id="ext-note-p" rows="2" maxlength="500" placeholder="Message to the owner (optional)" style="margin-bottom:10px"></textarea>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"><button class="btn" id="ext-more" style="flex:1">Ask for more time</button><button class="btn ghost" id="ext-perm" style="flex:1">Ask for permanent</button></div>
    <p class="muted" id="ext-msg" style="font-size:13px;margin:0 0 12px"></p></div>${surveyHTML()}` : `<h1>Waiting for approval</h1>
    <p class="lead">Thanks${acc?.full_name ? ", " + esc(acc.full_name.split(" ")[0]) : ""}. Your account (${esc(S.user.email || "")}) has been created and the owner has been notified. Once it's approved you'll get an <b>activation email</b>: open it and enter your password to start using TaskerBay.</p>`}
    <button class="btn" onclick="location.reload()">Check again</button>
    <div class="alt">or</div>
    <button class="btn ghost" id="pend-out">Sign out</button></div></div>`;
  $("#pend-out").onclick = () => api.signOut();
  if (ended) {
    const msg = $("#ext-msg"), go2 = async k => { try { await api.requestExtension(k, $("#ext-note-p").value.trim()); msg.textContent = `✅ Request sent (${k === "permanent" ? "permanent access" : "more time"}). You'll get an email when the owner answers.`; } catch (e) { msg.textContent = e.message || "Couldn't send the request."; } };
    $("#ext-more").onclick = () => go2("extend"); $("#ext-perm").onclick = () => go2("permanent");
    api.myExtension().then(r => { if (r?.ext_request) msg.textContent = `✅ You asked for ${r.ext_request === "permanent" ? "permanent access" : "more time"} ${timeAgo(r.ext_requested_at)}. You'll get an email when the owner answers.`; }).catch(() => {});
    wireSurvey();
    const h = location.hash.slice(1); if (h === "trial-extend" || h === "trial-permanent") $("#ext-note-p").focus();
  }
}
function accessCard() {
  if (!U.isAdmin) return "";
  loadAdm();
  if (!U.access) { U.access = "loading"; api.accessRequests().then(r => { U.access = r || []; render(); }).catch(e => { U.access = { error: e.message }; render(); }); }
  const list = Array.isArray(U.access) ? U.access : [];
  const now = new Date(), expired = x => x.approved && !x.is_admin && x.access_until && new Date(x.access_until) <= now;
  const reqs = list.filter(x => x.approved && x.ext_request), pend = list.filter(x => !x.approved), ended = list.filter(x => expired(x) && !x.ext_request), ok = list.filter(x => x.approved && !expired(x) && !x.ext_request);
  const trialRow = (x, isEnded) => `<div class="acc-row"><div>${avatarText(x.full_name || x.email)}</div><div class="who">${Array.isArray(U.adm) ? usageBar(U.adm.find(u => u.id === x.id)) : ""}<b>${esc(x.full_name || "(no name)")}</b><small>${esc(x.email || "")} · ${isEnded ? `<span class="flag">trial ended ${esc(fmtWhen(x.access_until))}</span>` : x.access_until ? `trial until ${esc(fmtWhen(x.access_until))}` : x.is_admin ? "admin" : "permanent"}${x.ext_request ? `</small><small class="acc-req">🙋 Asked for ${x.ext_request === "permanent" ? "permanent access" : "more time"} ${esc(timeAgo(x.ext_requested_at))}${x.ext_note ? ` · “${esc(x.ext_note)}”` : ""}` : ""}${!x.is_admin && !x.activated_at ? ` · <span class="flag" style="color:var(--orange)!important">not activated yet${x.activation_sent_at ? ", link sent " + esc(timeAgo(x.activation_sent_at)) : ""}</span>` : ""}</small></div>
    <div class="acc-btns">${!x.is_admin && !x.activated_at && !isEnded ? `<button class="btn ghost" data-action="acc-activate" data-id="${x.id}">Resend activation email</button>` : ""}<button class="btn ghost" data-action="acc-email" data-id="${x.id}">Change email</button>${x.id !== me() ? `<button class="btn ghost" data-action="acc-mfa" data-id="${x.id}" title="If they lost their phone">Reset 2-step sign-in</button>` : ""}${x.is_admin ? "" : `${x.access_until ? `<button class="btn ghost" data-action="acc-grant" data-days="7" data-id="${x.id}">+1 week</button><button class="btn ghost" data-action="acc-grant" data-days="30" data-id="${x.id}">+1 month</button><button class="btn ${x.ext_request === "permanent" ? "" : "ghost"}" data-action="acc-grant" data-id="${x.id}">Make permanent</button>` : `<button class="btn ghost" data-action="acc-grant" data-days="7" data-id="${x.id}">Change to 1-week trial</button>`}<button class="btn ghost danger-t" data-action="acc-remove" data-id="${x.id}">Remove</button>`}</div></div>`;
  const row = (x, pending) => `<div class="acc-row"><div>${avatarText(x.full_name || x.email)}</div><div class="who"><b>${esc(x.full_name || "(no name)")}</b><small>${esc(x.email || "")} · ${pending ? "asked " + timeAgo(x.created_at) : x.is_admin ? "admin" : "approved"}</small></div><div class="acc-btns"><button class="btn" data-action="acc-grant" data-id="${x.id}">Permanent</button><button class="btn ghost" data-action="acc-grant" data-days="7" data-id="${x.id}">1-week trial</button><button class="btn ghost danger-t" data-action="acc-remove" data-id="${x.id}">Reject</button></div></div>`;
  return `<div class="card"><div class="card-h"><h2>👤 Access requests</h2>${pend.length + reqs.length ? `<span class="badge-n">${pend.length + reqs.length}</span>` : ""}</div>
    ${U.access === "loading" ? `<p class="muted" style="margin:0">Loading…</p>` : U.access?.error ? `<p class="muted" style="margin:0">${esc(U.access.error)}</p>` : `
    ${pend.length ? pend.map(x => row(x, true)).join("") : `<p class="muted" style="margin:0 0 8px;font-size:14px">No one is waiting. When someone creates an account at taskerbay.com, they'll appear here and you'll get an alert.</p>`}
    ${reqs.length ? `<div class="acc-sec">🙋 Asking for more time or permanent access (${reqs.length})</div>${reqs.map(x => trialRow(x, expired(x))).join("")}` : ""}
    ${ended.length ? `<div class="acc-sec">⏳ Trial ended (${ended.length})</div>${ended.map(x => trialRow(x, true)).join("")}` : ""}
    ${ok.length ? `<details class="acc-ok" ${ok.some(x => x.access_until) ? "open" : ""}><summary>People with access (${ok.length})</summary>${ok.map(x => trialRow(x, false)).join("")}</details>` : ""}
    <p class="muted" style="font-size:12.5px;margin:10px 0 0"><b>Trials</b>: people get a reminder email 3 days and 1 day before their trial ends, can ask you for more time or permanent access, and are emailed when you extend it. Access stops by itself at the end and you get an alert. Their tasks are kept, so you can extend or make it permanent later. <b>Remove</b> deletes the account and its data.</p>`}</div>`;
}
function backupCard() {
  if (!U.isAdmin) return "";
  return `<div class="card"><div class="card-h"><h2>🗄️ Backups</h2></div>
    <p class="muted" style="margin:0 0 12px;font-size:14px">A full copy of all TaskerBay data is saved <b>every night at 3 AM</b> in a private, locked store that only you (the admin) can download. The last 30 days are kept.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-action="backup-dl">⬇ Download latest backup</button><button class="btn ghost" data-action="backup-now">Download a fresh copy now</button></div></div>`;
}
const avatarText = n => `<span class="av-t">${esc(String(n || "?").trim().charAt(0).toUpperCase())}</span>`;

/* ================= Boot ================= */
async function boot() {
  try {
    await initBackend();
    AI_ON = ENABLE_AI && (S.mode === "cloud" || (S.mode === "claude" && api.hasAI()));
    const actTok = new URLSearchParams(location.search).get("activate");
    if (actTok && S.mode === "cloud") { activateLinkScreen(actTok); return; }
    const user = await api.session();
    if (!user) { authScreen(); return; }
    S.user = user;
    let offlineStart = false;
    if (S.mode === "cloud") {
      loadOutbox();
      const mf = await api.mfaState().catch(() => null);
      if (mf?.factor && mf.current !== "aal2") { mfaScreen(mf.factor); return; }
      let acc;
      try { acc = await api.myAccess(); try { localStorage.setItem("tb.acc." + user.id, JSON.stringify(acc)); } catch (e) {} }
      catch (e) { if (!isNetErr(e)) throw e; try { acc = JSON.parse(localStorage.getItem("tb.acc." + user.id) || "null"); } catch (x) {} if (!acc) throw new Error("You're offline. Connect once to sign in, then TaskerBay works without signal too."); offlineStart = true; }
      if (!accessOk(acc)) { pendingScreen(acc); return; }
      U.isAdmin = !!acc.is_admin; U.acc = acc;
    }
    if (!offlineStart) { try { await flushOutbox(); await api.loadAll(); } catch (e) { if (!(S.mode === "cloud" && isNetErr(e))) throw e; offlineStart = true; } }
    if (offlineStart) { const snap = restoreSnapshot(); if (!snap) throw new Error("You're offline and this device has no saved copy yet. Connect once and TaskerBay will work offline after that."); S.offline = true; try { localStorage.setItem("tb.ws", snap.ws); } catch (e) {} }
    let saved = null; try { saved = localStorage.getItem("tb.ws"); } catch (e) {}
    S.wsId = S.db.workspaces.some(w => w.id === saved) ? saved : (S.db.workspaces.find(w => w.owner_id === user.id && w.name === "Personal") || S.db.workspaces[0])?.id;
    if (!S.wsId) { $("#root").innerHTML = `<div class="auth"><div class="auth-card"><h1>Almost there</h1><p class="lead">Your account has no workspace yet. Make sure the database setup script has been run, then reload.</p><button class="btn" onclick="location.reload()">Reload</button></div></div>`; return; }
    if (!offlineStart) { try { await api.loadWorkspace(S.wsId); } catch (e) { if (!(S.mode === "cloud" && isNetErr(e) && restoreSnapshot())) throw e; S.offline = true; } }
    { const cal = loadCalendar().catch(() => {}); await Promise.race([cal, new Promise(r => setTimeout(r, 1500))]); cal.then(() => S.ready && render()); }
    shell(); S.ready = true; L.applyLang(L.lang());
    if (S.mode === "cloud") setTimeout(pullLook, 300);
    const h = location.hash.slice(1); U.view = VIEWS[h] ? h : "today";
    render(true);
    if (h.startsWith("tag=")) { history.replaceState(null, "", "#" + U.view); setTimeout(() => runTag(h.slice(4)).catch(e => toast(e.message)), 300); }
    else if (h === "add" || h === "search") { history.replaceState(null, "", "#today"); setTimeout(() => h === "add" ? newTaskSheet() : openPalette(), 250); }
    else if (h === "trial-extend" || h === "trial-permanent") { history.replaceState(null, "", "#settings"); U.view = "settings"; render(true); if (trialEnd()) setTimeout(() => extSheet(h === "trial-permanent" ? "permanent" : "extend"), 300); }
    else if (h === "summary") { history.replaceState(null, "", "#today"); setTimeout(() => summaryOpen(true), 300); }
    else if (h === "kai") { history.replaceState(null, "", "#today"); setTimeout(() => { askSheet(); if (micMode() !== "keyboard" && SPEECH) askListen(); }, 300); }
    else openFromHash();
    if (S.mode === "cloud") {
      try { const pr = profile(me()); if (pr && !pr.region) { const rg = myRegion(); await api.updateProfile({ region: rg.c }); localUpsert("profiles", { ...pr, region: rg.c }); } } catch (e) {}
      try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; const pr = profile(me()); if (tz && pr && pr.timezone !== tz) { await api.updateProfile({ timezone: tz }); localUpsert("profiles", { ...pr, timezone: tz }); } } catch (e) {}
      let off = false; try { off = localStorage.getItem("tb.pushOff") === "1"; } catch (e) {}
      if (!off && pushSupported() && Notification.permission === "granted") syncPush(true).then(() => render()).catch(() => {});
    }
    onChange(() => { if (S.mode === "claude") AI_ON = ENABLE_AI && api.hasAI(); saveSnapshot(); if (VK) vDecryptAll().then(() => render()); else render(); });
    saveSnapshot(); placeWatch(); setTimeout(wakeStart, 1500);
    addEventListener("hashchange", () => { if (location.hash === "#summary") { history.replaceState(null, "", "#" + U.view); summaryOpen(true); return; } if (location.hash === "#kai") { history.replaceState(null, "", "#" + U.view); askSheet(); if (micMode() !== "keyboard" && SPEECH) askListen(); } });
    E.runOverdue(); setInterval(() => E.runOverdue(), 3600e3); setTimeout(checkDueAlerts, 1500);
    refreshKnownWords(); SP.loadDict().then(() => { refreshKnownWords(); $$("[data-quick]").forEach(i => { const h = $(`[data-hint-for="${i.id}"]`); if (h && i.value) h.innerHTML = hintFor(i.value); }); });
    // Coming back to the app (phone unlocked, tab reopened, back online): fetch the latest from every device
    if (S.mode === "cloud") {
      let hiddenAt = 0, busy = false;
      const resync = async () => { if (busy) return; busy = true; try { const acc = await api.myAccess(); if (!accessOk(acc)) { pendingScreen(acc); busy = false; return; } await api.refresh(); } catch (e) {} busy = false; };
      document.addEventListener("visibilitychange", () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 15e3) resync(); });
      addEventListener("online", async () => { S.offline = outboxCount() > 0; render(); const n = await flushOutbox(); if (n) toast(`Back online. ${n} change${n === 1 ? "" : "s"} saved.`); resync(); });
      addEventListener("offline", () => { S.offline = true; render(); });
      setInterval(() => { if (outboxCount()) flushOutbox(); }, 30e3);
      addEventListener("pageshow", e => { if (e.persisted) resync(); });
      setInterval(() => { if (!document.hidden) resync(); }, 5 * 60e3);
    }
    let lastDay = dkey(); setInterval(() => { if (dkey() !== lastDay) { lastDay = dkey(); U.plan = null; U.planState = "idle"; render(); } }, 60e3);
  } catch (e) {
    console.error(e);
    $("#root").innerHTML = `<div class="auth"><div class="auth-card"><h1>Can't load TaskerBay</h1><p class="lead">${esc(e.message || e)}</p><p class="muted" style="font-size:13px">Check your internet connection and the Supabase keys in js/config.js.</p><button class="btn" onclick="location.reload()">Try again</button></div></div>`;
  }
}
boot();
