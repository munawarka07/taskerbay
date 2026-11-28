// TaskerBay "email to task": Resend calls this webhook when mail arrives at <username>@taskerbay.com.
// Checks the webhook signature, finds whose private address it was, and only accepts mail sent FROM that
// person's own TaskerBay email. Attachments are never read or stored. The subject becomes the task title, and a
// date, time or priority in the subject ("Thursday 3pm", "12/12", "urgent", "!high") is picked up.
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
// Reads a date, time and priority out of the subject ("Budget review Thursday 3pm", "Fwd: contract — by 12/12 !high").
const DOW = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function readSubject(subject: string, tz: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const today = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day));
  const key = (d: Date) => d.toISOString().slice(0, 10), add = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
  let s = " " + subject.toLowerCase() + " ", date: string | null = null, time: string | null = null, priority = "Medium";
  if (/(^|\s)(!high|!!|urgent|asap|important|high priority|top priority|critical)(\s|[.,:;!]|$)/.test(s)) priority = "High";
  else if (/(^|\s)(!low|low priority|no rush|whenever)(\s|[.,:;!]|$)/.test(s)) priority = "Low";
  let m;
  if (/\bday after tomorrow\b/.test(s)) date = key(add(today, 2));
  else if (/\b(tomorrow|tmrw|tmr)\b/.test(s)) date = key(add(today, 1));
  else if (/\b(today|tonight|eod|end of (the )?day|cob)\b/.test(s)) { date = key(today); if (/\b(eod|end of (the )?day|cob)\b/.test(s)) time = "17:00"; }
  else if ((m = s.match(/\b(next )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)[a-z]*\b/))) { const want = DOW.indexOf(m[2].slice(0, 3)); let diff = (want - today.getUTCDay() + 7) % 7; if (m[1] && diff === 0) diff = 7; date = key(add(today, diff)); }
  else if ((m = s.match(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{2,4}))?\b/))) { const y = m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : today.getUTCFullYear(); let d = new Date(Date.UTC(y, +m[2] - 1, +m[1])); if (!m[3] && d < today) d = new Date(Date.UTC(y + 1, +m[2] - 1, +m[1])); if (+m[2] <= 12 && +m[1] <= 31) date = key(d); }
  else if ((m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+(\d{4}))?\b/) || s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/))) {
    const a = /^\d/.test(m[1]) ? { d: +m[1], mo: MON.indexOf(m[2].slice(0, 3)) } : { d: +m[2], mo: MON.indexOf(m[1].slice(0, 3)) };
    const y = m[3] ? +m[3] : today.getUTCFullYear(); let d = new Date(Date.UTC(y, a.mo, a.d)); if (!m[3] && d < today) d = new Date(Date.UTC(y + 1, a.mo, a.d)); date = key(d);
  } else if (/\b(end of (the )?week|this week)\b/.test(s)) { const diff = (5 - today.getUTCDay() + 7) % 7; date = key(add(today, diff)); }
  else if (/\bnext week\b/.test(s)) { const diff = ((1 - today.getUTCDay() + 7) % 7) || 7; date = key(add(today, diff)); }
  if (!time && (m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/))) { let h = +m[1] % 12; if (/p/.test(m[3])) h += 12; if (h < 24 && +(m[2] || 0) < 60) time = `${String(h).padStart(2, "0")}:${m[2] || "00"}`; }
  else if (!time && (m = s.match(/\b(?:at |@ ?)?([01]?\d|2[0-3]):([0-5]\d)\b/))) time = `${m[1].padStart(2, "0")}:${m[2]}`;
  if (time && !date) date = key(today);
  const clean = subject.replace(/(^|\s)(!high|!low|!!)(?=\s|$)/gi, " ").replace(/\s{2,}/g, " ").trim();
  return { date, time, priority, clean };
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
  const title = when.clean.slice(0, 300) || "Task from email";
  text = text.replace(/\n{3,}/g, "\n\n").split(/\n-- \n|\nOn .{5,80} wrote:\n|\n-{2,}\s*Original Message/)[0].slice(0, 3000);
  const now = new Date().toISOString();
  const { data: wf } = await db.from("workflows").select("id, stages, is_default").eq("workspace_id", o.ws).order("position");
  const def = (wf || []).find((w: any) => w.is_default) || (wf || [])[0];
  const stage = def?.stages?.[0]?.key || "todo";
  const { data: t, error } = await db.from("tasks").insert({ workspace_id: o.ws, title, notes: text ? `From email:\n${text}` : "From email", area: "Work", priority: when.priority, due_date: when.date, due_time: when.time ? when.time + ":00" : null, created_by: o.user_id, assignee_id: o.user_id, workflow_id: def?.id || null, stage, position: Date.now(), created_at: now, updated_at: now }).select("id").single();
  if (error) return ok({ error: error.message }, 500);
  await db.from("notifications").insert({ user_id: o.user_id, workspace_id: o.ws, task_id: t.id, body: `📧 Added from your email: “${title}”${when.date ? ` · due ${when.date}${when.time ? " " + when.time : ""}` : ""}` });
  return ok({ created: t.id });
});
