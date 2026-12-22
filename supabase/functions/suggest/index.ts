// Supabase Edge Function "suggest": AI ideas for a place, for the Just us site.
// Needs the secret ANTHROPIC_API_KEY (Edge Functions -> Secrets). Only members can call it.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: member } = await sb.rpc("is_member");
    if (!member) return json({ error: "not allowed" }, 403);

    const { place } = await req.json();
    const p = String(place ?? "").slice(0, 200).trim();
    if (!p) return json({ error: "no place" }, 400);

    const prompt =
      `A couple (he is Portuguese, she is Sicilian; they like food, art, music, nature and quirky places) is planning a trip to: ${p}.\n` +
      `Give 5 famous, classic things to see or do there, and 3 off-the-beaten-track ideas most tourists miss.\n` +
      `Each idea has a short name and one short line on why it's worth it, both in English (en), European Portuguese (pt) and Italian (it).\n` +
      `Reply with JSON only: {"famous":[{"name":{"en":"","pt":"","it":""},"why":{"en":"","pt":"","it":""}}],"offbeat":[...]}`;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-5-5",
        max_tokens: 1500,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!r.ok) return json({ error: "ai " + r.status }, 502);
    const out = await r.json();
    const text: string = out?.content?.[0]?.text ?? "";
    const m = text.match(/\{[\s\S]*\}/);
    return json(m ? JSON.parse(m[0]) : { error: "bad answer" });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
