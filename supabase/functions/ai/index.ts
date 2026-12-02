// TaskerBay AI: a Supabase Edge Function that asks the AI on the server, so the API key never reaches the browser.
// Secret:  GROQ_API_KEY (free at console.groq.com), or ANTHROPIC_API_KEY for Claude.
// Only signed-in, approved TaskerBay users can call it.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const SMART = Deno.env.get("AI_MODEL_SMART") ?? "claude-sonnet-5-5";
const FAST = Deno.env.get("AI_MODEL_FAST") ?? "claude-haiku-5-5";

// Free by default: Groq (no card needed, does not train on your data). Falls back to Claude if only an Anthropic key is set.
const GROQ_MODELS = (Deno.env.get("AI_MODEL_GROQ") ?? "openai/gpt-oss-120b,llama-3.3-70b-versatile,llama-3.1-8b-instant").split(",").map(s => s.trim()).filter(Boolean);
async function groq(prompt: string, json: boolean, maxTokens: number, system?: string): Promise<string> {
  const key = Deno.env.get("GROQ_API_KEY")!;
  let last = "";
  for (const model of GROQ_MODELS) {
    const body: Record<string, unknown> = { model, max_tokens: maxTokens, temperature: 0.3, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }] };
    if (json && system) body.response_format = { type: "json_object" };
    if (model.startsWith("openai/gpt-oss")) body.reasoning_effort = "low";
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) { const j = await r.json(); return j.choices?.[0]?.message?.content ?? ""; }
    last = `AI service ${r.status}: ${(await r.text()).slice(0, 200)}`;
    if (![429, 413, 400, 404, 503].includes(r.status)) break;
  }
  if (last.includes(" 429")) throw new Error("The free AI allowance is used up for the moment. Try again in a minute, or tomorrow.");
  throw new Error(last || "AI service failed");
}
async function claude(prompt: string, model: string, maxTokens = 1200, json = false, system?: string): Promise<string> {
  if (Deno.env.get("GROQ_API_KEY")) return groq(prompt, json, maxTokens, system);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new Error("AI is not set up yet: add a free GROQ_API_KEY in Supabase → Edge Functions → Secrets");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: maxTokens, ...(system ? { system } : {}), messages: [{ role: "user", content: prompt }] }),
  });
  if (!r.ok) throw new Error(`Claude API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  return (j.content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
}
function parseJSON(text: string): unknown {
  const t = text.trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) try { return JSON.parse(fence[1]); } catch { /* fall through */ }
  const s = Math.min(...["{", "["].map(c => t.indexOf(c)).filter(i => i >= 0));
  const e = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
  if (isFinite(s) && e > s) return JSON.parse(t.slice(s, e + 1));
  throw new Error("The AI's answer was not valid JSON");
}

// deno-lint-ignore no-explicit-any
const PROMPTS: Record<string, (p: any) => { prompt: string; model: string; json: boolean; system?: string; max?: number }> = {
  assistant: p => ({
    model: FAST, json: true, max: 700,
    system: `You are KAI, TaskerBay's voice assistant: a warm, efficient personal assistant inside a planner app. If asked who you are, say you are KAI. You answer questions about the user's own tasks, calendar, habits, bills, money, savings goals, important dates and team, using ONLY the data given. Never invent items. If the data doesn't contain the answer, say so briefly and suggest what they could ask or add.
Your answer will be READ ALOUD, so "speak" must sound natural when spoken: plain sentences, no markdown, no emojis, no bullet symbols, say dates like "Tuesday the 2nd of December", times like "3 pm", round money. Keep "speak" under 70 words unless the user asks for detail; summarise and mention the most important items first.
"show" is what appears on screen: up to 25 short lines (no markdown), e.g. "Tue 2 Dec · Payroll run · 3 pm". Use [t3] style refs exactly as given when a line is about a task.
You may propose actions; they only happen after the user taps to confirm. Supported actions:
{"type":"create_task","title":"...","due":"YYYY-MM-DD or null","time":"HH:MM or null","priority":"High|Medium|Low"}
{"type":"move_tasks","refs":["t1"],"due":"YYYY-MM-DD"}
{"type":"complete_tasks","refs":["t1"]}
Only propose actions when the user asks you to do something. Each action needs a short "label" field describing it for a button.
Reply with only JSON: {"speak":"...","show":["..."],"actions":[]}`,
    prompt: `Now: ${p.now} (${p.weekday}). Today is ${p.today}. Timezone ${p.tz}. User: ${p.name}. Workspace: ${p.workspace}${p.people ? `. People: ${p.people}` : ""}.
Working days: ${p.work_days}. Currency: ${p.currency}.
${p.context}
${p.history?.length ? `Earlier in this conversation:\n${p.history.map((h: { q: string; a: string }) => `User: ${h.q}\nYou: ${h.a}`).join("\n")}\n` : ""}User asks: ${JSON.stringify(String(p.question ?? "").slice(0, 500))}`,
  }),
  plan_day: p => ({
    model: SMART, json: true,
    prompt: `You are a calm, practical productivity coach for a busy person. Their working days are: ${p.work_days ?? "Mon–Fri"}.
It is now ${p.now}. Today's date key is ${p.today}.
Open tasks assigned to the user (JSON): ${JSON.stringify(p.tasks).slice(0, 20000)}
Today's routine (JSON): ${JSON.stringify(p.routine)}
Focus minutes so far today: ${p.focus_minutes}.
Build a realistic plan for the REST of today, starting from the current time. Respect fixed routine times. Put overdue and high-priority work first, include at least one 25-minute focus block and a short break, and don't overload the day.
Reply with only JSON: {"headline":"max 12 words, specific and encouraging","top3":["task id",...],"plan":[{"time":"HH:MM","what":"max 10 words"}],"tip":"one practical sentence"}
top3 holds up to 3 ids copied exactly from the task list. plan has 3 to 7 entries.`,
  }),
  breakdown: p => ({
    model: FAST, json: true,
    prompt: `Break this task into 3 to 7 small, concrete next steps a busy professional can tick off. Each step starts with a verb and is at most 8 words.
Task: ${JSON.stringify(p.title)}
${p.path?.length ? `It is a step inside: ${JSON.stringify(p.path)}` : ""}
Notes: ${JSON.stringify(p.notes ?? "")}
Steps already listed (don't repeat): ${JSON.stringify(p.existing ?? [])}
Reply with only a JSON array of strings.`,
  }),
  trip: p => ({
    model: FAST, json: true,
    prompt: `Plan the practical side of a trip for a busy professional. Today is ${p.today}.
Destination: ${JSON.stringify(String(p.place ?? "").slice(0, 80))}. Leaving ${p.from}, back ${p.to}. Travellers: ${JSON.stringify(String(p.who ?? "just me").slice(0, 60))}. Purpose: ${JSON.stringify(String(p.purpose ?? "holiday").slice(0, 60))}.
Reply with only a JSON object:
{"packing":["12 to 25 short packing items that fit this destination, season and purpose"],
"todos":[{"title":"short task starting with a verb","due":"YYYY-MM-DD"}],
"budget":[{"item":"Flights|Hotel|Food|Transport|Activities|Other","amount":number}],
"currency":"3-letter code",
"tip":"one short practical tip for this destination"}
Todos: 4 to 8 preparation steps (documents or visa check, bookings, insurance, currency, check-in, pack the night before). Each due date is between today and the leaving date, never after it.
Budget: a rough total per item for all travellers, in the currency people normally use in the UAE (AED) unless the travellers clearly come from elsewhere.`,
  }),
  itinerary: p => ({
    model: SMART, json: true, max: 6500,
    system: `You are an expert local travel planner who writes premium printed travel brochures. You only suggest real, well-known places and restaurants that exist at the destination, with their real names exactly as they appear on Google Maps or Wikipedia. Give approximate but realistic coordinates. Keep every text field short and specific. Reply with only one JSON object.`,
    prompt: `Plan a trip. Today is ${p.today}.
Destination: ${JSON.stringify(String(p.place ?? "").slice(0, 80))}. Arrive ${p.from}, leave ${p.to} (plan at most the first 7 days in detail).
Travellers: ${JSON.stringify(String(p.who ?? "1 adult").slice(0, 60))}. Purpose: ${JSON.stringify(String(p.purpose ?? "Holiday").slice(0, 40))}.
Interests: ${JSON.stringify((p.interests ?? []).slice(0, 8))}. Pace: ${p.pace ?? "balanced"}. Budget level: ${p.budget_level ?? "mid-range"}.
JSON shape:
{"title":"short catchy brochure title","summary":"2 sentences about this trip",
"wiki":"English Wikipedia article title for the destination","center":{"lat":0,"lng":0},
"stay":"best area to stay and why, 1 sentence",
"days":[{"date":"YYYY-MM-DD","theme":"3-6 words","items":[{"time":"HH:MM","end":"HH:MM","type":"sight|food|activity|shopping|travel|rest","name":"real place name","wiki":"English Wikipedia article title or null","area":"neighbourhood","note":"what to do there, max 18 words","tip":"insider tip or opening hours, max 14 words, or empty","lat":0,"lng":0}]}],
"restaurants":[{"name":"real restaurant","cuisine":"...","area":"...","price":"$|$$|$$$","must_try":"dish","hours":"typical opening hours","why":"max 14 words","lat":0,"lng":0}],
"notes":{"weather":"for these dates","dress":"","money":"currency, cards, tipping","transport":"getting around","etiquette":"","safety":"incl. emergency number","phrases":"3 useful local phrases with meaning"},
"packing":["12-20 items for this place, season and purpose"],
"todos":[{"title":"preparation task starting with a verb","due":"YYYY-MM-DD between today and arrival"}],
"budget":[{"item":"Flights|Hotel|Food|Transport|Activities|Other","amount":0}],"currency":"AED",
"tip":"one standout tip"}
Rules: ${p.pace === "relaxed" ? "3-4" : p.pace === "packed" ? "6-7" : "4-6"} items per day including lunch and dinner at real restaurants, in a sensible geographic order with realistic times; arrival day starts after arrival, last day ends before departure. 6-10 restaurants across price levels. 4-8 todos. Budget in AED for all travellers.`,
  }),
  capture: p => ({
    model: FAST, json: true,
    prompt: `Turn this note into tasks and money entries. Today is ${p.weekday} ${p.today}. Resolve relative dates to YYYY-MM-DD.
People in the workspace: ${JSON.stringify(p.people)}
Note: ${JSON.stringify(p.text)}
Reply with only a JSON array. Each item is either
{"type":"task","title":"short, starts with a verb","due":"YYYY-MM-DD or null","area":"Work|Personal|Projects","priority":"High|Medium|Low","steps":["optional sub-steps"],"assignee":"first name from the people list or null"}
or {"type":"expense","title":"short","amount":number,"flow":"out|in","category":"${(p.categories ?? []).join("|")}","date":"YYYY-MM-DD"}.
Money already spent or received becomes an expense. Use High priority only for urgent items. Put sub-steps in "steps" when the note lists them.`,
  }),
  month_insights: p => ({
    model: SMART, json: false,
    prompt: `You are a friendly personal-finance coach. Amounts are in ${p.currency}.
Month ${p.month}: spent ${p.spent}, received ${p.income}.
By category: ${JSON.stringify(p.by_category)}
Monthly budgets: ${JSON.stringify(p.budgets)}
Previous month by category: ${JSON.stringify(p.previous)}
Largest entries: ${JSON.stringify(p.largest)}
Write 3 short bullet points (start each with "• "): where most money went, anything unusual versus last month or budgets, and one specific action for next month. Plain text, under 90 words.`,
  }),
};

const hits = new Map<string, number[]>();
async function checkUser(req: Request): Promise<string> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const url = Deno.env.get("SUPABASE_URL")!, svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const u = await fetch(`${url}/auth/v1/user`, { headers: { authorization: `Bearer ${token}`, apikey: svc } });
  if (!u.ok) throw new Error("Please sign in again.");
  const { id } = await u.json();
  const pr = await fetch(`${url}/rest/v1/profiles?id=eq.${id}&select=approved,access_until`, { headers: { authorization: `Bearer ${svc}`, apikey: svc } });
  const [p] = pr.ok ? await pr.json() : [];
  if (!p?.approved || (p.access_until && new Date(p.access_until) < new Date())) throw new Error("Your access isn't active.");
  const now = Date.now(), arr = (hits.get(id) ?? []).filter(t => now - t < 36e5);
  if (arr.length >= 300) throw new Error("That's a lot of requests this hour. Try again a bit later.");
  arr.push(now); hits.set(id, arr);
  return id;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    await checkUser(req);
    const { kind, payload } = await req.json();
    if (kind === "tts") {
      // KAI's voice as an audio file (plays even when an iPhone is on silent). Free with Groq.
      const key = Deno.env.get("GROQ_API_KEY"); if (!key) throw new Error("AI voice isn't set up");
      const text = String(payload?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 600); if (!text) throw new Error("Nothing to say");
      const voice = ["hannah", "troy", "austin"].includes(payload?.voice) ? payload.voice : "hannah";
      const r = await fetch("https://api.groq.com/openai/v1/audio/speech", { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify({ model: "canopylabs/orpheus-v1-english", voice, input: text, response_format: "wav" }) });
      if (!r.ok) { const t = await r.text(); throw new Error(/terms/.test(t) ? "AI voice needs its terms accepted in the Groq console" : `AI voice ${r.status}`); }
      return new Response(await r.arrayBuffer(), { headers: { ...CORS, "content-type": "application/octet-stream", "cache-control": "no-store" } });
    }
    const build = PROMPTS[kind];
    if (!build) return new Response(JSON.stringify({ error: "Unknown AI request" }), { status: 400, headers: { ...CORS, "content-type": "application/json" } });
    const { prompt, model, json, system, max } = build(payload ?? {});
    const text = await claude(prompt, model, max ?? 1200, json, system);
    const result = json ? parseJSON(text) : text.trim();
    return new Response(JSON.stringify({ result }), { headers: { ...CORS, "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 200, headers: { ...CORS, "content-type": "application/json" } });
  }
});
