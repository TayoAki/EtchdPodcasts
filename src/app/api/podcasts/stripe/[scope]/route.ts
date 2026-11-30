import type Stripe from "stripe";
import { recordCheckout, recordRefund } from "@/lib/podcasts/bookings";
import { stripeClient, stripeId, syncConnect, syncSubscription } from "@/lib/podcasts/stripe";
import { flushMail } from "@/lib/podcasts/mail";

type Context = { params: Promise<{ scope: string }> };
export async function POST(request: Request, { params }: Context) {
  const { scope } = await params;
  const secret = scope === "connect" ? process.env.STRIPE_CONNECT_WEBHOOK_SECRET
    : scope === "billing" ? process.env.STRIPE_BILLING_WEBHOOK_SECRET : "";
  const signature = request.headers.get("stripe-signature");
  if (!secret || !signature) return new Response(null, { status: 400 });
  let event: Stripe.Event;
  try { event = stripeClient().webhooks.constructEvent(await request.text(), signature, secret); }
  catch { return new Response("Invalid Stripe signature", { status: 400 }); }
  if (scope === "connect" && event.account) {
    if (event.type === "account.updated") await syncConnect(event.data.object);
    if (event.type === "checkout.session.completed") {
      await recordCheckout(event.data.object, event.account, "paid");
      await flushMail();
    }
    if (event.type === "checkout.session.expired") await recordCheckout(event.data.object, event.account, "expired");
    if (event.type === "charge.refunded") await recordRefund(event.data.object, event.account);
  }
  if (scope === "billing" && !event.account) {
    if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      const customer = stripeId(event.data.object.customer);
      if (customer) await syncSubscription(customer);
    }
  }
  return new Response(null, { status: 204 });
}
