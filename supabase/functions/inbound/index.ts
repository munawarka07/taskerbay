// TaskerBay "email to task": Resend calls this webhook when mail arrives at <username>@taskerbay.com.
// Checks the webhook signature, finds whose private address it was, and only accepts mail sent FROM that
// person's own TaskerBay email. Attachments are never read or stored. With RESEND_FULL_API_KEY the body is read too, and with
// GROQ_API_KEY the free AI turns subject + body into a clear task (title, due date, priority, steps, summary). Without them the
// subject becomes the task title, and a date, time or priority in it ("Thursday 3pm", "12/12", "urgent", "!high") is picked up.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ok = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

async function verify(req: Request, body: string) {
  const secret = Deno.env.get("RESEND_WEBHOOK_SECRET"); if (!secret) return false;
  const id = req.headers.get("svix-id"), ts = req.headers.get("svix-timestamp"), sig = req.headers.get("svix-signature");
  if (!id || !ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(secret.replace(/^whsec_/, "")), c => c.charCodeAt(0)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  const expect = btoa(String.fromCharCode(...mac));
  return sig.split(" ").some(s => s.split(",")[1] === expect);
}
// A phrase that clearly says when ("before noon", "by EOD", "friday afternoon"), so a "good morning" greeting doesn't count.
const WHEN_PHRASE = /\b(before|by|until|at|around|in the|this|tomorrow|today|tmrw|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s+(noon|midday|lunch(?: ?time)?|morning|afternoon|evening|eod|end of (?:the )?(?:day|business)|cob|close of business|first thing)\b/;
// Turns words like "before noon", "morning", "EOD" into a sensible time; "before"/"by" deadlines get a reminder an hour earlier.
function vagueTime(s: string): { time: string; before: number } | null {
  const dl = /\b(before|by|until|no later than|latest by)\s+/.test(s);
  const pick: [RegExp, string][] = [[/\b(noon|midday|lunch ?time|lunch)\b/, "12:00"], [/\b(eod|end of (the )?(day|business)|cob|close of business)\b/, "17:00"], [/\b(first thing|early morning|start of (the )?day)\b/, "09:00"], [/\bmorning\b/, "09:00"], [/\bafternoon\b/, "14:00"], [/\b(evening|after work)\b/, "18:00"], [/\btonight\b/, "20:00"], [/\bmidnight\b/, "23:30"]];
  for (const [re, t] of pick) if (re.test(s)) return { time: t, before: dl || /\b(eod|cob|end of|close of)\b/.test(s) ? 60 : 0 };
  return null;
}
// Reads a date, time and priority out of the subject ("Budget review Thursday 3pm", "Fwd: contract — by 12/12 !high").
const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function readSubject(subject: string, tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const today = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  const key = (d: Date) => d.toISOString().slice(0, 10), add = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
  let s = " " + subject.toLowerCase() + " ", date: string | null = null, time: string | null = null, priority = "Medium", before = 0;
  if (/(^|\s)(!high|!!|urgent|asap|important|high priority|top priority|critical)(\s|[.,:;!]|$)/.test(s)) priority = "High";
  else if (/(^|\s)(!low|low priority|no rush|whenever)(\s|[.,:;!]|$)/.test(s)) priority = "Low";
  let m;
  if (/\bday after tomorrow\b/.test(s)) date = key(add(today, 2));
  else if (/\b(tomorrow|tmrw|tmr)\b/.test(s)) date = key(add(today, 1));
  else if (/\b(today|tonight|eod|end of (the )?day|cob)\b/.test(s)) { date = key(today); if (/\b(eod|end of (the )?day|cob)\b/.test(s)) { time = "17:00"; before = 60; } }
  else if ((m = s.match(/\b(next )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\b/))) { const want = DOW.indexOf(m[2].slice(0, 3)); let diff = (want - today.getUTCDay() + 7) % 7; if (m[1] && diff === 0) diff = 7; date = key(add(today, diff)); }
  else if ((m = s.match(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/))) { const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : today.getUTCFullYear(); let d = new Date(Date.UTC(y, +m[2] - 1, +m[1])); if (!m[3] && d < today) d = new Date(Date.UTC(y + 1, +m[2] - 1, +m[1])); if (+m[2] <= 12 && +m[1] <= 31) date = key(d); }
  else if ((m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(\d{4}))?\b/) || s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/))) {
    const a = /^\d/.test(m[1]) ? { d: +m[1], mo: MON.indexOf(m[2].slice(0, 3)) } : { d: +m[2], mo: MON.indexOf(m[1].slice(0, 3)) };
    const y = m[3] ? +m[3] : today.getUTCFullYear(); let d = new Date(Date.UTC(y, a.mo, a.d)); if (!m[3] && d < today) d = new Date(Date.UTC(y + 1, a.mo, a.d)); date = key(d);
  } else if (/\b(end of (the )?week|this week)\b/.test(s)) { const diff = (5 - today.getUTCDay() + 7) % 7; date = key(add(today, diff)); }
  else if (/\bnext week\b/.test(s)) { const diff = ((1 - today.getUTCDay() + 7) % 7) || 7; date = key(add(today, diff)); }
  if (!time && (m = s.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/))) { let h = +m[1] % 12; if (/p/.test(m[3])) h += 12; if (h < 24 && +(m[2] || 0) < 60) time = `${String(h).padStart(2, "0")}:${m[2] || "00"}`; }
  else if (!time && (m = s.match(/\b(?:at |@ ?)?([01]?\d|2[0-3]):([0-5]\d)\b/))) time = `${m[1].padStart(2, "0")}:${m[2]}`;
  if (!time) { const f = s.match(WHEN_PHRASE) || s.match(/\b(eod|cob|tonight|first thing)\b/); const v = f ? vagueTime(" " + f[0] + " ") : null; if (v) { time = v.time; before = v.before; } }
  if (time && !date) date = key(today);
  const clean = subject.replace(/(^|\s)(!high|!low|!!)(?=\s|$)/gi, " ").replace(/\s{2,}/g, " ").trim();
  return { date, time, priority, clean, before };
}
// Free AI (Groq) reads the subject and body and pulls out the task: a clear title, due date/time, priority, steps and a short summary.
async function aiRead(subject: string, text: string, from: string, tz: string, today: string) {
  const key = Deno.env.get("GROQ_API_KEY"); if (!key || (!text && !subject)) return null;
  const sys = `You turn an email the user forwarded or wrote to themselves into ONE task for their planner. Today is ${today} (time zone ${tz}).
Reply with only JSON: {"title":"short action, starts with a verb, max 80 chars","due":"YYYY-MM-DD or null","time":"HH:MM 24h: the stated time, or the closest sensible time for vague words (noon/lunch 12:00, morning 09:00, first thing 09:00, afternoon 14:00, EOD/end of day/COB 17:00, evening 18:00, tonight 20:00); null only if nothing at all hints at a time","remind_before":"minutes before the time to remind: 60 for deadlines (before/by/until), 15 for meetings or calls, else 0","priority":"High|Medium|Low","steps":["concrete sub-steps, max 8, only if the email lists or clearly implies several actions"],"summary":"1-3 plain sentences: what is asked, by whom, key numbers/names/deadlines"}
Resolve relative dates ("by Thursday", "end of month", "EOD") to real dates. Use High only for urgent or very soon deadlines. Ignore signatures, disclaimers and quoted older replies. Never invent facts.`;
  const user = `From: ${from}\nSubject: ${subject}\n\n${text.slice(0, 6000)}`;
  for (const model of ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"]) {
    const body: Record<string, unknown> = { model, temperature: 0.2, max_tokens: 700, response_format: { type: "json_object" }, messages: [{ role: "system", content: sys }, { role: "user", content: user }] };
    if (model.startsWith("openai/")) body.reasoning_effort = "low";
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) { if ([429, 413, 400, 404, 503].includes(r.status)) continue; return null; }
      const j = await r.json(), out = JSON.parse(j.choices?.[0]?.message?.content || "{}");
      if (!out.title) return null;
      return {
        title: String(out.title).slice(0, 200),
        due: /^\d{4}-\d{2}-\d{2}$/.test(out.due || "") ? out.due : null,
        time: /^([01]\d|2[0-3]):[0-5]\d$/.test(out.time || "") && out.time !== "00:00" ? out.time : null,
        priority: ["High", "Medium", "Low"].includes(out.priority) ? out.priority : "Medium",
        before: [0, 5, 10, 15, 30, 60, 120, 1440].includes(+out.remind_before) ? +out.remind_before : 0,
        steps: (Array.isArray(out.steps) ? out.steps : []).map((x: unknown) => String(x).slice(0, 160)).filter(Boolean).slice(0, 8),
        summary: String(out.summary || "").slice(0, 600),
      };
    } catch { continue; }
  }
  return null;
}
const addr = (s: string) => (String(s || "").match(/<([^>]+)>/)?.[1] || String(s || "")).trim().toLowerCase();

Deno.serve(async (req) => {
  if (req.method !== "POST") return ok({ error: "POST only" }, 405);
  const body = await req.text();
  if (!(await verify(req, body))) return ok({ error: "bad signature" }, 401);
  const ev = JSON.parse(body || "{}");
  if (ev.type !== "email.received") return ok({ ignored: ev.type });
  const d = ev.data || {};
  const tos: string[] = [...(d.to || []), ...(d.cc || [])].map(addr);
  const local = tos.map(t => t.match(/^([a-z0-9][a-z0-9._-]{1,29})@taskerbay\.com$/)?.[1]).find(x => x && !/^(noreply|no-reply)$/.test(x));
  if (!local) return ok({ ignored: "not a task address" });
  const { data: own } = await db.rpc("inbox_owner", { local_part: local });
  const o = Array.isArray(own) ? own[0] : own;
  if (!o?.user_id || !o.ws) return ok({ ignored: "unknown address" });
  if (addr(d.from) !== String(o.email).toLowerCase()) return ok({ ignored: "not from the owner" });
  // full message (text only)
  let text = "", subject = String(d.subject || "");
  const key = Deno.env.get("RESEND_FULL_API_KEY");
  if (key && d.email_id) {
    const r = await fetch(`https://api.resend.com/emails/receiving/${d.email_id}`, { headers: { Authorization: `Bearer ${key}` } });
    if (r.ok) { const m = await r.json(); subject = m.subject || subject; text = String(m.text || "").trim() || String(m.html || "").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim(); }
  }
  const raw = subject.replace(/^\s*((re|fw|fwd|aw|wg)\s*:\s*)+/i, "").trim();
  const when = readSubject(raw, o.tz || "Asia/Dubai");
  text = text.replace(/\n{3,}/g, "\n\n").split(/\n-- \n|\nOn .{5,80} wrote:\n|\n-{2,}\s*Original Message/)[0].slice(0, 3000);
  const tzToday = new Intl.DateTimeFormat("en-CA", { timeZone: o.tz || "Asia/Dubai" }).format(new Date());
  const ai = await aiRead(raw, text, addr(d.from), o.tz || "Asia/Dubai", tzToday);
  // the subject wins when it states a date/priority explicitly; otherwise use what the AI read from the body
  if (!when.time) { // body: only phrases that clearly state when ("before noon", "by EOD", "tomorrow morning"), not a "good morning" greeting
    const f = text.toLowerCase().slice(0, 2000).match(WHEN_PHRASE);
    const v = f ? vagueTime(" " + f[0] + " ") : null; if (v) { when.time = v.time; when.before = v.before; }
  }
  if (ai) {
    if (!when.date && ai.due) when.date = ai.due;
    if (!when.time && ai.time) { when.time = ai.time; when.before = ai.before; } else if (when.time && !when.before && ai.before && ai.time === when.time) when.before = ai.before;
    if (when.priority === "Medium" && ai.priority !== "Medium") when.priority = ai.priority;
  }
  let guessed = false;
  if (when.date && !when.time) { when.time = "09:00"; guessed = true; } // date only: remind at the start of that day
  const title = (ai?.title || when.clean).slice(0, 300) || "Task from email";
  const now = new Date().toISOString();
  const { data: wf } = await db.from("workflows").select("id, stages, is_default").eq("workspace_id", o.ws).order("position");
  const def = (wf || []).find((w: any) => w.is_default) || (wf || [])[0];
  const stage = def?.stages?.[0]?.key || "todo";
  const { data: t, error } = await db.from("tasks").insert({ workspace_id: o.ws, title, notes: [ai?.summary, raw && ai ? `Subject: ${raw}` : "", text ? `From email:\n${text}` : "From email"].filter(Boolean).join("\n\n"), area: "Work", priority: when.priority, due_date: when.date, due_time: when.time ? when.time + ":00" : null, remind_before: when.before || 0, created_by: o.user_id, assignee_id: o.user_id, workflow_id: def?.id || null, stage, position: Date.now(), created_at: now, updated_at: now }).select("id").single();
  if (error) return ok({ error: error.message }, 500);
  if (ai?.steps.length) await db.from("tasks").insert(ai.steps.map((st, i) => ({ workspace_id: o.ws, parent_id: t.id, title: st, area: "Work", priority: "Medium", created_by: o.user_id, assignee_id: o.user_id, workflow_id: def?.id || null, stage, position: Date.now() + i, created_at: now, updated_at: now })));
  await db.from("notifications").insert({ user_id: o.user_id, workspace_id: o.ws, task_id: t.id, body: `📧 Added from your email: “${title}”${when.date ? ` · due ${when.date}${when.time ? " " + when.time : ""}${guessed ? " (no time given, so 9 AM)" : ""}${when.before ? ` · reminder ${when.before >= 60 ? when.before / 60 + " h" : when.before + " min"} before` : ""}` : ""}${ai?.steps.length ? ` · ${ai.steps.length} steps` : ""}${ai ? " ✨" : ""}` });
  return ok({ created: t.id });
});
