// Quire reminder job (Supabase Edge Function).
// Emails a polite reminder to the client on each overdue invoice whose
// status is "sent". Runs on a schedule (see migrations/002_reminder_schedule.sql).
//
// Secrets to set in Supabase (Edge Functions > Secrets):
//   RESEND_API_KEY  from resend.com > API Keys
//   REMINDER_FROM   e.g. "Quire Reminders <reminders@yourdomain.com>" (domain verified in Resend)
//   CRON_SECRET     any long random text; the schedule sends it in a header
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";

const MAX_PER_INVOICE = 3; // reminders per invoice, ever
const GAP_DAYS = 3; // days between reminders for one invoice
const OLDEST_DAYS = 60; // stop reminding once an invoice is this overdue
const PER_USER_DAILY = 25; // emails per Quire user per 24 hours
const GLOBAL_DAILY = 90; // all users together (Resend free plan allows 100 a day)
const DAY = 24 * 60 * 60 * 1000;

type Row = {
  id: string;
  user_id: string;
  number: string;
  client_name: string;
  client_email: string;
  total_text: string;
  due_date: string;
  pay_link: string | null;
  reminders_sent: number;
  data: { from?: { name?: string } } | null;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function oneLine(value: unknown, max: number): string {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function safeLink(value: string | null): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function longDate(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function buildEmail(row: Row, ownerEmail: string) {
  const business = oneLine(row.data?.from?.name, 120) || "your service provider";
  const number = oneLine(row.number, 64) || "your invoice";
  const total = oneLine(row.total_text, 64);
  const due = longDate(row.due_date);
  const client = oneLine(row.client_name, 120);
  const link = safeLink(row.pay_link);
  const subject = `Reminder: ${number} from ${business} was due ${due}`;
  const greeting = client ? `Hi ${client},` : "Hello,";
  const lines = [
    greeting,
    "",
    `This is a friendly reminder that invoice ${number}${total ? ` for ${total}` : ""} from ${business} was due on ${due}.`,
  ];
  if (link) lines.push("", `You can pay here: ${link}`);
  lines.push(
    "",
    ownerEmail
      ? `If you have already paid, or have a question, reply to this email and it will reach ${business}.`
      : "If you have already paid, please ignore this reminder.",
    "",
    "Thank you,",
    business,
  );
  const text = lines.join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#F3EFE6;font-family:Georgia,serif;color:#0B0B0C">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-top:3px solid #C9A45C;padding:28px">
<p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
<p style="margin:0 0 16px;line-height:1.5">This is a friendly reminder that invoice <strong>${escapeHtml(number)}</strong>${total ? ` for <strong>${escapeHtml(total)}</strong>` : ""} from ${escapeHtml(business)} was due on ${escapeHtml(due)}.</p>
${link ? `<p style="margin:0 0 20px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0B0B0C;color:#F3EFE6;padding:12px 22px;text-decoration:none;font-family:Arial,sans-serif">Pay now</a></p>` : ""}
<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(ownerEmail ? `If you have already paid, or have a question, reply to this email and it will reach ${business}.` : "If you have already paid, please ignore this reminder.")}</p>
<p style="margin:0">Thank you,<br>${escapeHtml(business)}</p>
</div>
<p style="max-width:520px;margin:12px auto 0;font-family:Arial,sans-serif;font-size:12px;color:#3A3A40">Sent with Quire on behalf of ${escapeHtml(business)}.</p>
</body></html>`;
  return { subject, text, html };
}

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) {
    return json({ error: "forbidden" }, 403);
  }
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("REMINDER_FROM");
  if (!resendKey || !from) return json({ error: "Set RESEND_API_KEY and REMINDER_FROM first." }, 500);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const oldest = new Date(now - OLDEST_DAYS * DAY).toISOString().slice(0, 10);
  const gapCut = new Date(now - GAP_DAYS * DAY).toISOString();
  const dayAgo = new Date(now - DAY).toISOString();

  const global = await db.from("reminder_log").select("id", { count: "exact", head: true }).gte("sent_at", dayAgo);
  if (global.error) return json({ error: "Could not read reminder_log." }, 500);
  let budget = GLOBAL_DAILY - (global.count ?? 0);
  if (budget <= 0) return json({ sent: 0, note: "Daily limit reached." });

  const due = await db
    .from("invoices")
    .select("id, user_id, number, client_name, client_email, total_text, due_date, pay_link, reminders_sent, data")
    .eq("status", "sent")
    .eq("reminders_on", true)
    .not("client_email", "is", null)
    .lt("due_date", today)
    .gte("due_date", oldest)
    .lt("reminders_sent", MAX_PER_INVOICE)
    .or(`last_reminder_at.is.null,last_reminder_at.lt."${gapCut}"`)
    .order("due_date", { ascending: true })
    .limit(200);
  if (due.error) return json({ error: "Could not read invoices." }, 500);

  const perUser = new Map<string, number>();
  const owners = new Map<string, string>();
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of (due.data ?? []) as Row[]) {
    if (budget <= 0) break;

    if (!perUser.has(row.user_id)) {
      const used = await db
        .from("reminder_log")
        .select("id", { count: "exact", head: true })
        .eq("user_id", row.user_id)
        .gte("sent_at", dayAgo);
      perUser.set(row.user_id, used.count ?? PER_USER_DAILY);
    }
    if ((perUser.get(row.user_id) ?? 0) >= PER_USER_DAILY) {
      skipped += 1;
      continue;
    }

    if (!owners.has(row.user_id)) {
      const owner = await db.auth.admin.getUserById(row.user_id);
      owners.set(row.user_id, owner.data?.user?.email ?? "");
    }
    const ownerEmail = owners.get(row.user_id) ?? "";
    const email = buildEmail(row, ownerEmail);

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [row.client_email],
        ...(ownerEmail ? { reply_to: [ownerEmail] } : {}),
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
    });
    if (!res.ok) {
      failed += 1;
      continue;
    }

    await db
      .from("invoices")
      .update({ reminders_sent: row.reminders_sent + 1, last_reminder_at: new Date().toISOString() })
      .eq("id", row.id);
    await db.from("reminder_log").insert({ user_id: row.user_id, invoice_id: row.id, sent_to: row.client_email });
    perUser.set(row.user_id, (perUser.get(row.user_id) ?? 0) + 1);
    budget -= 1;
    sent += 1;
  }

  return json({ sent, failed, skipped });
});
