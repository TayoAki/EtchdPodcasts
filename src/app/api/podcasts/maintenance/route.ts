import { timingSafeEqual } from "node:crypto";
import { expireBookings } from "@/lib/podcasts/bookings";
import { flushMail } from "@/lib/podcasts/mail";
import { db } from "@/lib/podcasts/db";

export async function GET(request: Request) {
  const secret = process.env.ETCHD_CRON_SECRET;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return new Response(null, { status: 401 });
  }
  const [checkoutProcessed, sent] = await Promise.all([expireBookings(), flushMail()]);
  const sql = await db();
  await sql.query("DELETE FROM etchd_login WHERE expiry <= now()");
  await sql.query("DELETE FROM etchd_sessions WHERE expiry <= now()");
  return Response.json({ checkoutProcessed, sent });
}
