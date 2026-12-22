// Supabase Edge Function "notify": emails the other person when a message is sent on the Just us site.
// Sends through a Gmail account over SMTP port 465 (Supabase blocks 25 and 587).
// Needs the secrets GMAIL_USER (the Gmail address that sends) and GMAIL_APP_PASSWORD (a Google app password).
// The recipient's address is read from the members table, so no email is written in this code.
import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@6";

const SITE = "https://joaomalho-claude.github.io/Just-us/#messages";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user: me } } = await user.auth.getUser();
    const { data: member } = await user.rpc("is_member");
    if (!me || !member) return json({ error: "not allowed" }, 403);

    const { id } = await req.json();
    const { data: doc } = await user.from("docs").select("data").eq("path", "msgs/" + String(id)).maybeSingle();
    const m = doc?.data as { from?: string; text?: string } | undefined;
    if (!m || m.from !== me.id) return json({ error: "no message" }, 404);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: members } = await admin.from("members").select("email");
    const to = (members ?? []).map((r) => r.email as string).filter((e) => e.toLowerCase() !== (me.email ?? "").toLowerCase());
    if (!to.length) return json({ ok: true, sent: 0 });

    const { data: person } = await admin.from("docs").select("data").eq("path", "people/" + me.id).maybeSingle();
    const name = (person?.data as { name?: string } | undefined)?.name || "Just us";
    const text = String(m.text ?? "").slice(0, 4000);

    const mail = nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: Deno.env.get("GMAIL_USER")!, pass: Deno.env.get("GMAIL_APP_PASSWORD")! },
    });
    await mail.sendMail({
      from: `"Just us" <${Deno.env.get("GMAIL_USER")}>`,
      to,
      subject: `💛 ${name}: new message on Just us`,
      text: `${name} wrote:\n\n${text}\n\nReply here: ${SITE}`,
      html: `<div style="font-family:sans-serif;font-size:16px;line-height:1.5;color:#183c38">
<p><b>${esc(name)}</b> wrote:</p>
<blockquote style="margin:0;padding:12px 16px;background:#f3f5f4;border-left:4px solid #f3c623;border-radius:8px;white-space:pre-wrap">${esc(text)}</blockquote>
<p><a href="${SITE}" style="display:inline-block;margin-top:12px;padding:10px 18px;background:#183c38;color:#fff;border-radius:10px;text-decoration:none">Open messages</a></p></div>`,
    });
    return json({ ok: true, sent: to.length });
  } catch (e) {
    console.error(e);
    return json({ error: String(e) }, 500);
  }
});
