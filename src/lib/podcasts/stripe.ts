import { createHash } from "node:crypto";
import Stripe from "stripe";
import { appOrigin } from "./auth";
import { db } from "./db";
import { account, PodcastError, type Account } from "./store";

export function stripeClient() {
  if (!process.env.STRIPE_SECRET_KEY) throw new PodcastError("Stripe is not configured.", 503);
  return new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 10_000, maxNetworkRetries: 1 });
}
export const stripeId = (object: string | { id: string } | null | undefined) => typeof object === "string" ? object : object?.id;
const keyFor = (email: string) => createHash("sha256").update(email).digest("hex");
const ready = (connected: Stripe.Account) => connected.charges_enabled && connected.payouts_enabled;

export async function connectAccount(request: Request, email: string, slug: string) {
  const stripe = stripeClient();
  const origin = appOrigin(request);
  const sql = await db();
  const connected = await sql.transaction(async (tx) => {
    const [owner] = await tx.query<Account>("SELECT * FROM etchd_accounts WHERE email = $1 FOR UPDATE", [email]);
    if (!owner) throw new PodcastError("Your creator account is unavailable.", 404);
    if (owner.stripe_account) return { id: owner.stripe_account, v2: owner.stripe_account_v2 };
    const stripeAccount = await stripe.v2.core.accounts.create({
      contact_email: email, dashboard: "express",
      identity: { country: "us" },
      defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
      configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
    }, { idempotencyKey: "etchd-connect-v2-" + keyFor(email) });
    await tx.query("UPDATE etchd_accounts SET stripe_account = $1, stripe_account_v2 = true WHERE email = $2", [stripeAccount.id, email]);
    return { id: stripeAccount.id, v2: true };
  });
  const studio = new URL("/podcasts/studio/" + slug, origin).href;
  const redirects = { refresh_url: studio + "?stripe=refresh", return_url: studio + "?stripe=return" };
  const link = connected.v2 ? await stripe.v2.core.accountLinks.create({
    account: connected.id,
    use_case: { type: "account_onboarding", account_onboarding: redirects },
  }) : await stripe.accountLinks.create({
    account: connected.id, type: "account_onboarding", ...redirects,
  });
  return link.url;
}

export async function syncConnect(connectedId: string) {
  const sql = await db();
  await sql.transaction(async (tx) => {
    const found = await tx.query("SELECT email FROM etchd_accounts WHERE stripe_account = $1 FOR UPDATE", [connectedId]);
    if (!found.length) return;
    // Stripe maps Accounts v2 merchants to the same readiness fields in its v1 retrieve API.
    const connected = await stripeClient().accounts.retrieve(connectedId);
    await tx.query("UPDATE etchd_accounts SET charges_enabled = $1 WHERE stripe_account = $2", [ready(connected), connectedId]);
  });
}

export async function refreshConnect(email: string) {
  const owner = await account(email);
  if (owner.stripe_account && process.env.STRIPE_SECRET_KEY) {
    await syncConnect(owner.stripe_account);
  }
}

export async function upgrade(request: Request, email: string, slug: string) {
  const price = process.env.STRIPE_PRO_PRICE_ID;
  if (!price) throw new PodcastError("The Pro plan is not configured.", 503);
  const stripe = stripeClient();
  const origin = appOrigin(request);
  const sql = await db();
  const customerId = await sql.transaction(async (tx) => {
    const [owner] = await tx.query<Account>("SELECT * FROM etchd_accounts WHERE email = $1 FOR UPDATE", [email]);
    if (owner.pro) throw new PodcastError("Your account already has Pro.", 409);
    if (owner.stripe_customer) return owner.stripe_customer;
    const customer = await stripe.customers.create({ email }, { idempotencyKey: "etchd-customer-" + keyFor(email) });
    await tx.query("UPDATE etchd_accounts SET stripe_customer = $1 WHERE email = $2", [customer.id, email]);
    return customer.id;
  });
  return sql.transaction(async (tx) => {
    await tx.query("SELECT email FROM etchd_accounts WHERE email = $1 FOR UPDATE", [email]);
    const sessions = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 10 });
    const open = sessions.data.find((session) => session.mode === "subscription" && session.metadata?.etchd === "pro" && session.url);
    if (open?.url) return open.url;
    const subscriptions = await stripe.subscriptions.list({ customer: customerId, price, limit: 20 });
    if (subscriptions.data.some((item) => ["active", "trialing", "past_due", "unpaid"].includes(item.status))) {
      throw new PodcastError("A subscription already exists. Open billing to manage it.", 409);
    }
    const url = new URL("/podcasts/studio/" + slug, origin).href;
    const session = await stripe.checkout.sessions.create({
      customer: customerId, mode: "subscription", line_items: [{ price, quantity: 1 }],
      metadata: { etchd: "pro" }, success_url: url + "?billing=return", cancel_url: url,
    });
    if (!session.url) throw new PodcastError("Could not open subscription checkout.", 503);
    return session.url;
  });
}

export async function billingPortal(request: Request, email: string, slug: string) {
  const customer = (await account(email)).stripe_customer;
  if (!customer) throw new PodcastError("No billing account has been created.", 409);
  return (await stripeClient().billingPortal.sessions.create({
    customer, return_url: new URL("/podcasts/studio/" + slug, appOrigin(request)).href,
  })).url;
}

export async function syncSubscription(customer: string) {
  const price = process.env.STRIPE_PRO_PRICE_ID;
  if (!price) return;
  const sql = await db();
  await sql.transaction(async (tx) => {
    const found = await tx.query("SELECT email FROM etchd_accounts WHERE stripe_customer = $1 FOR UPDATE", [customer]);
    if (!found.length) return;
    const subscriptions = await stripeClient().subscriptions.list({ customer, price, limit: 30 });
    const pro = subscriptions.data.find((item) => item.status === "active" || item.status === "trialing");
    await tx.query("UPDATE etchd_accounts SET pro = $1, stripe_subscription = $2 WHERE stripe_customer = $3", [Boolean(pro), pro?.id ?? null, customer]);
  });
}
