import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { db, type Sql } from "./db";
import { appOrigin } from "./auth";
import { enqueueMail } from "./mail";
import { account, inventory, lookupShow, openDates, ownedShow, PodcastError } from "./store";
import { stripeClient, stripeId } from "./stripe";
import { demoShow } from "./demo";
import { estimatedProcessing, isDemoSlug, money, publicPath, type Booking } from "./types";

export type Brief = { brand: string; email: string; script: string; cta: string; notes: string };
type Row = Brief & {
  id: string; slug: string; package_id: string; package_title: string; dates: string[];
  total: number; fee: number; processing: number; stripe_account: string; stripe_session: string | null;
  owner_email: string; status: string; proof: string; expires_at: Date;
};
const emptyBrief: Brief = { brand: "", email: "", script: "", cta: "", notes: "" };

export function bookingTotals(price: number, quantity: number, pro: boolean, passProcessing: boolean) {
  const subtotal = price * quantity;
  const fee = pro ? 0 : Math.round(subtotal * 0.04);
  const processing = passProcessing ? estimatedProcessing(subtotal) : 0;
  return { total: subtotal + processing, fee, processing };
}

export async function reserveBooking(slug: string, packageId: string, dates: string[], brief = emptyBrief) {
  const sql = await db();
  return sql.transaction(async (tx) => {
    const show = await lookupShow(slug, tx, true);
    if (!show?.settings.published || !show.owner_email) throw new PodcastError("This storefront is not accepting bookings.", 409);
    const host = await account(show.owner_email, tx);
    if (!host.stripe_account || !host.charges_enabled) throw new PodcastError("The host has not enabled payments yet.", 409);
    const selected = show.settings.packages.find((item) => item.id === packageId && item.active);
    const open = openDates(show.settings, await inventory(slug, tx))[packageId];
    if (!selected || !dates.length || new Set(dates).size !== dates.length || dates.some((date) => !open?.includes(date))) {
      throw new PodcastError("One of these dates is no longer available. Choose another date.", 409);
    }
    const { total, fee, processing } = bookingTotals(selected.price, dates.length, host.pro, show.settings.passProcessing);
    const id = randomUUID();
    const [row] = await tx.query<Row>(`
      INSERT INTO etchd_bookings (id,slug,package_id,package_title,dates,brand,email,script,cta,notes,total,fee,processing,owner_email,stripe_account,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now() + interval '10 minutes') RETURNING *
    `, [id, slug, packageId, selected.title, JSON.stringify(dates), brief.brand, brief.email, brief.script, brief.cta, brief.notes,
      total, fee, processing, show.owner_email, host.stripe_account]);
    return { row };
  });
}

function checkDemo(slug: string, packageId: string, dates: string[]) {
  const open = demoShow(slug).dates[packageId];
  if (!open || !dates.length || new Set(dates).size !== dates.length || dates.some((date) => !open.includes(date))) {
    throw new PodcastError("Choose an available date from the demo calendar.", 409);
  }
}

export async function holdDates(slug: string, packageId: string, dates: string[]) {
  if (isDemoSlug(slug)) {
    checkDemo(slug, packageId, dates);
    return { id: "", expires: Date.now() + 600_000 };
  }
  stripeClient();
  await expireBookings(slug);
  const { row } = await reserveBooking(slug, packageId, dates);
  return { id: row.id, expires: +new Date(row.expires_at) };
}

export async function releaseDates(slug: string, id: string) {
  await (await db()).query(`UPDATE etchd_bookings SET status = 'expired'
    WHERE slug = $1 AND id = $2 AND status = 'held' AND stripe_session IS NULL AND script = ''`, [slug, id]);
}

export async function attachBrief(slug: string, id: string, brief: Brief) {
  const sql = await db();
  return sql.transaction(async (tx) => {
    const [hold] = await tx.query<Row>(`
      SELECT * FROM etchd_bookings WHERE id = $1 AND slug = $2 AND status = 'held' AND expires_at > now() FOR UPDATE
    `, [id, slug]);
    if (!hold) throw new PodcastError("Your checkout hold expired. Choose your dates again.", 409);
    if (hold.script) {
      if (hold.brand !== brief.brand || hold.email !== brief.email || hold.script !== brief.script || hold.cta !== brief.cta || hold.notes !== brief.notes) {
        throw new PodcastError("Checkout has already started for this brief. Use the original details to continue.", 409);
      }
      return hold;
    }
    const [row] = await tx.query<Row>(`UPDATE etchd_bookings SET brand = $1, email = $2, script = $3, cta = $4, notes = $5
      WHERE id = $6 RETURNING *`, [brief.brand, brief.email, brief.script, brief.cta, brief.notes, id]);
    return row;
  });
}

export async function startCheckout(request: Request, slug: string, holdId: string | undefined, packageId: string, dates: string[], brief: Brief) {
  if (isDemoSlug(slug)) {
    checkDemo(slug, packageId, dates);
    return { demo: true };
  }
  if (!holdId) throw new PodcastError("Reserve your dates before continuing to Checkout.", 409);
  const stripe = stripeClient();
  const origin = appOrigin(request);
  const row = await attachBrief(slug, holdId, brief);
  if (row.stripe_session) {
    const existing = await stripe.checkout.sessions.retrieve(row.stripe_session, {}, { stripeAccount: row.stripe_account });
    if (existing.status === "open" && existing.url) return { url: existing.url };
    throw new PodcastError("This Checkout session has closed. Return to the storefront to check your booking.", 409);
  }
  const unitPrice = (row.total - row.processing) / row.dates.length;
  const page = new URL(publicPath(slug), origin).href;
  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [{
    quantity: row.dates.length,
    price_data: { currency: "usd", unit_amount: unitPrice, product_data: { name: row.package_title, description: row.dates.join(", ") } },
  }];
  if (row.processing) lineItems.push({
    quantity: 1, price_data: { currency: "usd", unit_amount: row.processing, product_data: { name: "Card processing estimate" } },
  });
  const session = await stripe.checkout.sessions.create({
    ui_mode: "hosted_page", integration_identifier: "hosted_web_0001", origin_context: "web",
    billing_address_collection: "auto", phone_number_collection: { enabled: false },
    automatic_tax: { enabled: false }, allow_promotion_codes: false, submit_type: "auto",
    mode: "payment", allowed_payment_method_types: ["card"], line_items: lineItems, customer_email: row.email,
    metadata: { etchd_booking: row.id }, payment_intent_data: row.fee ? { application_fee_amount: row.fee } : undefined,
    success_url: page + "?checkout=return&booking=" + row.id, cancel_url: page + "?checkout=cancel",
  }, { stripeAccount: row.stripe_account, idempotencyKey: "etchd-booking-" + row.id });
  const saved = await (await db()).query(`UPDATE etchd_bookings SET stripe_session = $1
    WHERE id = $2 AND status = 'held' AND expires_at > now() RETURNING id`, [session.id, row.id]);
  if (!saved.length || !session.url) throw new PodcastError("Checkout is unavailable. Please try again.", 503);
  return { url: session.url };
}

type CheckoutState = Pick<Stripe.Checkout.Session, "id" | "metadata" | "payment_intent" | "payment_status" | "amount_total" | "currency">;
type RefundState = Pick<Stripe.Charge, "payment_intent" | "refunded">;

async function reconcileRefund(tx: Sql, stripeAccount: string, intent: string, refunded: boolean) {
  // Both webhook paths lock the payment before changing the booking.
  const [state] = await tx.query<{ refunded: boolean }>(`
    INSERT INTO etchd_payment_state (stripe_account,stripe_intent,refunded) VALUES ($1,$2,$3)
    ON CONFLICT (stripe_account,stripe_intent) DO UPDATE SET refunded = etchd_payment_state.refunded OR EXCLUDED.refunded
    RETURNING refunded
  `, [stripeAccount, intent, refunded]);
  return state.refunded;
}

export async function recordCheckout(session: CheckoutState, stripeAccount: string, kind: "paid" | "expired") {
  const id = session.metadata?.etchd_booking;
  if (!id) return;
  const intent = stripeId(session.payment_intent);
  if (kind === "paid" && (session.payment_status !== "paid" || session.currency !== "usd" || !intent)) return;
  const sql = await db();
  await sql.transaction(async (tx) => {
    const refunded = kind === "paid" && intent ? await reconcileRefund(tx, stripeAccount, intent, false) : false;
    const [row] = await tx.query<Row>("SELECT * FROM etchd_bookings WHERE id = $1 FOR UPDATE", [id]);
    if (!row || row.status !== "held" || row.stripe_account !== stripeAccount || (row.stripe_session && row.stripe_session !== session.id)) return;
    if (kind === "expired") {
      await tx.query("UPDATE etchd_bookings SET status = 'expired' WHERE id = $1", [id]);
      return;
    }
    if (session.amount_total !== row.total || !intent) return;
    await tx.query("UPDATE etchd_bookings SET status = $1, stripe_session = $2, stripe_intent = $3 WHERE id = $4",
      [refunded ? "refunded" : "paid", session.id, intent, id]);
    if (refunded) return;
    const brief = `Sponsor: ${row.brand}\nPackage: ${row.package_title}\nEpisode dates: ${row.dates.join(", ")}\nContact: ${row.email}\n\n${row.script}\n\nCTA: ${row.cta || "—"}\nPronunciation: ${row.notes || "—"}`;
    await enqueueMail(tx, id + "-host", row.owner_email, "New paid sponsorship booking", brief);
    await enqueueMail(tx, id + "-sponsor", row.email, "Your podcast sponsorship is booked",
      `Your ${row.package_title} is booked for ${row.dates.join(", ")}. Payment received: ${money(row.total)}.`);
    for (const date of row.dates) {
      const reminder = new Date(+new Date(date + "T00:00:00Z") - 2 * 86_400_000);
      if (+reminder > Date.now()) await enqueueMail(tx, id + "-reminder-" + date, row.owner_email, `Ad read reminder for ${date}`, brief, reminder);
    }
  });
}

export async function expireBookings(slug?: string) {
  if (!process.env.STRIPE_SECRET_KEY) return 0;
  const sql = await db();
  const stripe = stripeClient();
  const expired = await sql.query<Row>(`
    SELECT * FROM etchd_bookings WHERE status = 'held' AND expires_at <= now()
    AND ($1::text IS NULL OR slug = $1) ORDER BY expires_at LIMIT 30
  `, [slug ?? null]);
  await Promise.all(expired.map(async (row) => {
    if (!row.stripe_session) {
      // The Checkout URL is only returned after the Stripe session ID is persisted.
      await sql.query("UPDATE etchd_bookings SET status = 'expired' WHERE id = $1 AND status = 'held' AND stripe_session IS NULL", [row.id]);
      return;
    }
    const options = { stripeAccount: row.stripe_account };
    try {
      const session = await stripe.checkout.sessions.retrieve(row.stripe_session, {}, options);
      if (session.status === "complete") await recordCheckout(session, row.stripe_account, "paid");
      if (session.status === "expired") await recordCheckout(session, row.stripe_account, "expired");
      if (session.status === "open") {
        const closed = await stripe.checkout.sessions.expire(session.id, {}, options);
        if (closed.status === "expired") await recordCheckout(closed, row.stripe_account, "expired");
      }
    } catch (error) { console.error("Etchd checkout reconciliation failed", row.id, error instanceof Error ? error.name : "Error"); }
  }));
  return expired.length;
}

export async function recordRefund(charge: RefundState, stripeAccount: string) {
  const intent = stripeId(charge.payment_intent);
  if (!charge.refunded || !intent) return;
  const sql = await db();
  await sql.transaction(async (tx) => {
    await reconcileRefund(tx, stripeAccount, intent, true);
    const [row] = await tx.query<{ id: string }>(`UPDATE etchd_bookings SET status = 'refunded'
      WHERE stripe_intent = $1 AND stripe_account = $2 AND status IN ('paid','aired') RETURNING id`, [intent, stripeAccount]);
    if (row) await tx.query("DELETE FROM etchd_mail WHERE id LIKE $1 AND sent IS NULL", [row.id + "-reminder-%"]);
  });
}

export async function bookingStatus(slug: string, id: string) {
  const sql = await db();
  const [row] = await sql.query<Row>("SELECT * FROM etchd_bookings WHERE id = $1 AND slug = $2", [id, slug]);
  if (!row) return "missing";
  if (row.status === "held" && row.stripe_session && process.env.STRIPE_SECRET_KEY) {
    const session = await stripeClient().checkout.sessions.retrieve(row.stripe_session, {}, { stripeAccount: row.stripe_account });
    if (session.status === "complete") await recordCheckout(session, row.stripe_account, "paid");
    return (await sql.query<{ status: string }>("SELECT status FROM etchd_bookings WHERE id = $1", [id]))[0].status;
  }
  return row.status;
}

export async function showBookings(slug: string): Promise<Booking[]> {
  const rows = await (await db()).query<Row>(`
    SELECT * FROM (
      SELECT * FROM etchd_bookings WHERE slug = $1 AND status = 'paid'
      UNION ALL
      (SELECT * FROM etchd_bookings WHERE slug = $1 AND status IN ('aired','refunded')
        ORDER BY created_at DESC, id DESC LIMIT 200)
    ) AS studio_bookings
    ORDER BY created_at DESC, id DESC
  `, [slug]);
  return rows.map((row) => ({
    id: row.id, slug, packageTitle: row.package_title, dates: row.dates, status: row.status,
    brand: row.brand, email: row.email, script: row.script, cta: row.cta,
    notes: row.notes, total: row.total, fee: row.fee, proof: row.proof,
  }));
}

export async function markAired(slug: string, email: string, id: string, proof: string) {
  const sql = await db();
  await sql.transaction(async (tx) => {
    await ownedShow(slug, email, tx, true);
    const [row] = await tx.query<Row>(`
      UPDATE etchd_bookings SET status = 'aired', proof = $1 WHERE id = $2 AND slug = $3 AND status = 'paid' RETURNING *
    `, [proof, id, slug]);
    if (!row) throw new PodcastError("Only a paid booking can be marked aired.", 409);
    await tx.query("DELETE FROM etchd_mail WHERE id LIKE $1 AND sent IS NULL", [id + "-reminder-%"]);
    await enqueueMail(tx, id + "-aired", row.email, "Your podcast ad has aired",
      `Your ${row.package_title} for ${row.dates.join(", ")} has aired.${proof ? "\n\nListen here: " + proof : ""}`);
  });
}
