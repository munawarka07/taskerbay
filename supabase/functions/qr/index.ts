// TaskerBay QR codes for tap tags: turns a taskerbay.com link into an SVG QR code. Only TaskerBay links are accepted.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import QRCode from "npm:qrcode@1.5.3";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const body = await req.json().catch(() => ({}));
  const text = String(body.text || "");
  if (!/^https:\/\/taskerbay\.com\/[^\s]{0,300}$/.test(text)) return new Response(JSON.stringify({ error: "Only TaskerBay links" }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  const svg = await QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } });
  return new Response(svg, { headers: { ...cors, "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=86400" } });
});
