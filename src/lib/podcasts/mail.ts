import { db, type Sql } from "./db";

export async function sendPodcastEmail(to: string, subject: string, body: string, id?: string) {
  if (!process.env.RESEND_API_KEY || !process.env.ETCHD_EMAIL_FROM) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json",
      ...(id ? { "idempotency-key": id } : {}),
    },
    body: JSON.stringify({ from: process.env.ETCHD_EMAIL_FROM, to, subject, text: body }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  return !!response?.ok;
}

export async function enqueueMail(sql: Sql, id: string, recipient: string, subject: string, body: string, due = new Date()) {
  await sql.query("INSERT INTO etchd_mail (id,recipient,subject,body,due) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
    [id, recipient, subject, body, due.toISOString()]);
}

export async function flushMail() {
  if (!process.env.RESEND_API_KEY || !process.env.ETCHD_EMAIL_FROM) return 0;
  const sql = await db();
  const ready = await sql.query<{ id: string; recipient: string; subject: string; body: string }>(`
    UPDATE etchd_mail SET leased_until = now() + interval '5 minutes'
    WHERE id IN (SELECT id FROM etchd_mail WHERE due <= now() AND sent IS NULL
      AND (leased_until IS NULL OR leased_until <= now()) ORDER BY due LIMIT 10 FOR UPDATE SKIP LOCKED)
    RETURNING id, recipient, subject, body
  `);
  const results = await Promise.all(ready.map(async (mail) => {
    if (!await sendPodcastEmail(mail.recipient, mail.subject, mail.body, mail.id)) return false;
    await sql.query("UPDATE etchd_mail SET sent = now() WHERE id = $1", [mail.id]);
    return true;
  }));
  return results.filter(Boolean).length;
}
