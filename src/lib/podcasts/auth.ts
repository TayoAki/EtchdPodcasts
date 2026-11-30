import { createHash, randomBytes } from "node:crypto";
import { db, hasDatabase } from "./db";
import { loadFeed } from "./feed";
import { sendPodcastEmail } from "./mail";
import { lookupShow, PodcastError } from "./store";
import { publicPath, sponsorDestination } from "./types";

export const sessionCookie = "etchd_session";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const token = () => randomBytes(32).toString("base64url");
export const adminEmails = () => (process.env.ETCHD_ADMIN_EMAILS ?? "").toLowerCase().split(",").map((email) => email.trim()).filter(Boolean);
export const localMail = () => !process.env.ETCHD_DATABASE_URL && !process.env.STRIPE_SECRET_KEY && process.env.ETCHD_LOCAL_MAIL === "1";

export function appOrigin(request?: Request) {
  const configured = process.env.ETCHD_PUBLIC_URL;
  if (configured) return new URL(configured).origin;
  if (request && !process.env.STRIPE_SECRET_KEY && !process.env.RESEND_API_KEY) {
    const url = new URL(request.url);
    const host = request.headers.get("host");
    if (host && host !== url.host && /^[a-z0-9.:-]+$/i.test(host)) {
      const proto = request.headers.get("x-forwarded-proto") === "https" ? "https:" : url.protocol;
      return new URL(proto + "//" + host).origin;
    }
    return url.origin;
  }
  throw new PodcastError("Set ETCHD_PUBLIC_URL before connecting live services.", 503);
}

export async function sessionEmail(raw?: string) {
  if (!raw || !tokenPattern.test(raw) || !hasDatabase()) return null;
  const sql = await db();
  return (await sql.query<{ email: string }>("SELECT email FROM etchd_sessions WHERE hash = $1 AND expiry > now()", [hash(raw)]))[0]?.email ?? null;
}

export async function startLogin(request: Request, email: string, slug?: string, outreach = false, returnSlug?: string, destination?: string) {
  const sql = await db();
  const raw = token();
  const signature = hash(raw);
  const url = new URL("/podcasts/verify", appOrigin(request));
  url.searchParams.set("token", raw);
  if (returnSlug) url.searchParams.set("show", returnSlug);
  const next = sponsorDestination(destination);
  if (next) url.searchParams.set("destination", next);
  const recent = await sql.query("SELECT 1 FROM etchd_login WHERE email = $1 AND expiry > now() LIMIT 3", [email]);
  if (recent.length >= 3) throw new PodcastError("An email was sent recently. Use the most recent link or try again later.", 429);
  await sql.query("INSERT INTO etchd_login (hash,email,slug,expiry) VALUES ($1,$2,$3,$4)",
    [signature, email, slug ?? null, new Date(Date.now() + (outreach ? 7 * 86_400_000 : 20 * 60_000)).toISOString()]);
  if (localMail()) return { preview: url.pathname + url.search };
  const showUrl = slug ? new URL(publicPath(slug), url.origin).href : "";
  const text = outreach
    ? `We made a podcast page from your public RSS feed. Preview it here: ${showUrl}\n\nClaim your page and set up sponsor bookings: ${url.href}\n\nYou can ignore this message if you're not interested.`
    : `Open this link to ${slug ? "claim your podcast page" : "open EtchdPodcasts Studio"}: ${url.href}\n\nThis link expires in 20 minutes.`;
  if (!await sendPodcastEmail(email, slug ? "Claim your EtchdPodcasts page" : "Sign in to EtchdPodcasts", text, signature)) {
    await sql.query("DELETE FROM etchd_login WHERE hash = $1", [signature]);
    throw new PodcastError("Email delivery is currently unavailable.", 503);
  }
  return {};
}

export async function startClaim(request: Request, slug: string, outreach = false, readFeed = loadFeed) {
  const show = await lookupShow(slug);
  if (!show || show.owner_email) throw new PodcastError("This page is unavailable to claim.", 404);
  const current = await readFeed(show.rss_url).catch(() => null);
  if (!current) throw new PodcastError("The feed is unavailable. Try again later.", 503);
  if (!current.ownerEmail) throw new PodcastError("This feed has no owner email. Sign in to verify through the RSS description.", 409);
  const updated = await (await db()).query(`UPDATE etchd_shows SET feed_email = $1
    WHERE slug = $2 AND rss_url = $3 AND owner_email IS NULL RETURNING slug`, [current.ownerEmail, slug, show.rss_url]);
  if (!updated.length) throw new PodcastError("This page is unavailable to claim.", 409);
  return startLogin(request, current.ownerEmail, slug, outreach);
}

export async function consumeLogin(raw: string, readFeed = loadFeed) {
  const invalidLink = () => new PodcastError("This sign-in link is invalid or expired.", 400);
  const invalidClaim = () => new PodcastError("This claim link no longer matches the RSS owner. Request a new link or verify through the RSS description.", 409);
  if (!tokenPattern.test(raw)) throw invalidLink();
  const signature = hash(raw);
  const sql = await db();
  type Login = { email: string; slug: string | null };
  const [pending] = await sql.query<Login>("SELECT email, slug FROM etchd_login WHERE hash = $1 AND expiry > now()", [signature]);
  if (!pending) throw invalidLink();
  let verifiedRss: string | null = null;
  if (pending.slug) {
    const show = await lookupShow(pending.slug, sql);
    if (!show || (show.owner_email && show.owner_email !== pending.email)) throw invalidClaim();
    if (!show.owner_email) {
      const current = await readFeed(show.rss_url).catch(() => null);
      if (!current) throw new PodcastError("The feed is unavailable. Try again later.", 503);
      if (current.ownerEmail !== pending.email) throw invalidClaim();
      verifiedRss = show.rss_url;
    }
  }
  return sql.transaction(async (tx) => {
    const [login] = await tx.query<Login>(`
      DELETE FROM etchd_login WHERE hash = $1 AND expiry > now() RETURNING email, slug
    `, [signature]);
    if (!login) throw invalidLink();
    await tx.query("INSERT INTO etchd_accounts (email) VALUES ($1) ON CONFLICT DO NOTHING", [login.email]);
    let slug: string | null = null;
    if (login.slug) {
      const [claimed] = await tx.query<{ slug: string }>(`
        UPDATE etchd_shows SET owner_email = $1 WHERE slug = $2
          AND (owner_email = $1 OR (owner_email IS NULL AND feed_email = $1 AND rss_url = $3)) RETURNING slug
      `, [login.email, login.slug, verifiedRss]);
      if (!claimed) throw invalidClaim();
      slug = claimed.slug;
    }
    const session = token();
    await tx.query("INSERT INTO etchd_sessions (hash,email,expiry) VALUES ($1,$2,now() + interval '30 days')", [hash(session), login.email]);
    return { session, slug };
  });
}

export async function signOut(raw?: string) {
  if (raw && tokenPattern.test(raw) && hasDatabase()) await (await db()).query("DELETE FROM etchd_sessions WHERE hash = $1", [hash(raw)]);
}

export function feedCode(slug: string, raw: string) {
  return "etchd-verify-" + hash(raw + ":" + slug).slice(0, 28);
}

export async function verifyFeed(slug: string, raw: string, email: string) {
  const show = await lookupShow(slug);
  if (!show || show.owner_email) throw new PodcastError("This page is unavailable to claim.", 404);
  const current = await loadFeed(show.rss_url).catch(() => null);
  if (!current?.rawDescription.includes(feedCode(slug, raw))) throw new PodcastError("The code has not appeared in the RSS description yet. Update the feed and try again.", 422);
  const result = await (await db()).query("UPDATE etchd_shows SET owner_email = $1 WHERE slug = $2 AND owner_email IS NULL RETURNING slug", [email, slug]);
  if (!result.length) throw new PodcastError("This podcast has already been claimed.", 409);
}
