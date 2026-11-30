import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { account, browserShow, lookupShow, ownedShow, podcastCatalog, PodcastError, publicShow, refreshFeed } from "@/lib/podcasts/store";
import { adminEmails, consumeLogin, feedCode, localMail, sessionCookie, sessionEmail, signOut, startClaim, startLogin, verifyFeed } from "@/lib/podcasts/auth";
import { bookingStatus, expireBookings, holdDates, markAired, releaseDates, showBookings, startCheckout } from "@/lib/podcasts/bookings";
import { billingPortal, connectAccount, refreshConnect, syncSubscription, upgrade } from "@/lib/podcasts/stripe";
import { directoryImport, directorySearch, saveSettings, transcribe } from "@/lib/podcasts/creator";
import { failure, json, jsonBody, sameOrigin } from "@/lib/podcasts/http";
import { hasDatabase, db } from "@/lib/podcasts/db";
import { flushMail } from "@/lib/podcasts/mail";
import { webUrl } from "@/lib/podcasts/public-http";
import { isHlsAudio, placements } from "@/lib/podcasts/types";
import { episodePage, replayEpisode } from "@/lib/podcasts/catalog";
import { podcastGraph } from "@/lib/podcasts/graph";
import { podcastReply } from "@/lib/podcasts/chat";
import { clientIp, limited } from "@/lib/rate-limit";
import { articleCopy } from "@/lib/podcasts/article-copy";
import { articleEvidence } from "@/lib/podcasts/article-evidence";
import { writeArticle } from "@/lib/podcasts/article-writer";
import { createArticleDraft, saveArticle } from "@/lib/podcasts/blog";

export const maxDuration = 180;
const slug = z.string().regex(/^[a-z0-9-]{2,60}$/);
const id = z.string().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/);
const date = z.iso.date();
const revision = z.number().int().positive();
const articlePath = z.string().min(1).max(150).regex(/^[a-zA-Z0-9_-]+$/);
const email = z.string().trim().max(254).email().transform((input) => input.toLowerCase());
const required = (max: number) => z.string().trim().min(1, "Complete all required fields.").max(max);
const optional = (max: number) => z.string().trim().max(max).default("");
const url = optional(2000).refine((value) => !value || !!webUrl(value), "Use a full HTTP or HTTPS link.");
const dated = z.array(date).min(1, "Choose at least one date.").max(8);
const settings = z.object({
  audience: optional(700), days: z.array(z.number().int().min(0).max(6)).min(1, "Choose a publishing day.").max(7).transform((days) => [...new Set(days)]),
  blackout: z.array(date).max(365).transform((dates) => [...new Set(dates)]),
  passProcessing: z.boolean(), published: z.boolean(),
  packages: z.array(z.object({
    id, title: required(80), description: required(450), placement: z.enum(placements),
    seconds: z.number().int().min(5).max(7200), price: z.number().int().min(100).max(1_000_000),
    slots: z.number().int().min(1).max(10), active: z.boolean(),
  })).max(3).refine((items) => new Set(items.map((item) => item.id)).size === items.length, "Package IDs must be unique."),
}).refine((value) => !value.published || value.packages.some((item) => item.active), "Add an active package before publishing.");
const brief = z.object({ brand: required(140), email, script: required(6000), cta: url, notes: optional(600) });

const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("draft-article"), slug, episodeId: id, angle: optional(300) }),
  z.object({ action: z.literal("publish-article"), slug, path: articlePath, copy: articleCopy, revision }),
  z.object({ action: z.literal("save-article"), slug, path: articlePath, copy: articleCopy, revision }),
  z.object({ action: z.literal("open-article"), slug, path: articlePath }),
  z.object({ action: z.literal("withdraw-article"), slug, path: articlePath, revision }),
  z.object({ action: z.literal("chat"), slug, messages: z.array(z.object({
    role: z.enum(["user", "assistant"]), content: required(2400),
  })).min(1).max(9).refine((items) => items.at(-1)?.role === "user", "Ask a question to continue.") }),
  z.object({ action: z.literal("import"), url: required(2000) }),
  z.object({ action: z.literal("login"), email, returnSlug: slug.optional(), destination: z.string().max(4096).optional() }),
  z.object({ action: z.literal("confirm"), token: required(64) }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("claim"), slug }),
  z.object({ action: z.literal("claim-code"), slug }),
  z.object({ action: z.literal("verify-feed"), slug }),
  z.object({ action: z.literal("hold"), slug, packageId: id, dates: dated }),
  z.object({ action: z.literal("release"), slug, holdId: z.uuid() }),
  z.object({ action: z.literal("checkout"), slug, holdId: z.uuid().optional(), packageId: id, dates: dated, brief }),
  z.object({ action: z.literal("settings"), slug, settings }),
  z.object({ action: z.literal("connect"), slug }),
  z.object({ action: z.literal("refresh-connect"), slug }),
  z.object({ action: z.literal("upgrade"), slug }),
  z.object({ action: z.literal("billing"), slug }),
  z.object({ action: z.literal("sync-plan"), slug }),
  z.object({ action: z.literal("refresh-feed"), slug }),
  z.object({ action: z.literal("transcribe"), slug, episodeId: id }),
  z.object({ action: z.literal("mark-aired"), slug, booking: z.uuid(), proof: url }),
  z.object({ action: z.literal("directory"), query: required(130) }),
  z.object({ action: z.literal("outreach"), slug }),
]);

export async function POST(request: NextRequest) {
  try {
    sameOrigin(request);
    const input = actions.parse(await jsonBody(request));
    if (input.action === "chat") {
      if (limited("etchd:chat:" + clientIp(request), 8, 60_000) || limited("etchd:chat:all", 90, 60_000)) {
        throw new PodcastError("Podcast chat is busy. Try again in a minute.", 429);
      }
      const show = await podcastCatalog(input.slug);
      if (!show) throw new PodcastError("Podcast not found.", 404);
      return json(await podcastReply(show, input.messages));
    }
    const limit = ["import","login","claim","confirm","verify-feed","outreach","hold"].includes(input.action) ? 10 : 45;
    if (limited(`etchd:${input.action}:${clientIp(request)}`, limit, 60_000)) throw new PodcastError("Too many requests. Try again in a minute.", 429);
    if (!hasDatabase() && !(input.action === "checkout" || input.action === "hold")) throw new PodcastError("The podcast database is not configured.", 503);
    const raw = request.cookies.get(sessionCookie)?.value;
    if (input.action === "import") return json({ slug: await directoryImport(input.url) });
    if (input.action === "login") return json(await startLogin(request, input.email, undefined, false, input.returnSlug, input.destination));
    if (input.action === "claim") return json(await startClaim(request, input.slug));
    if (input.action === "hold") return json(await holdDates(input.slug, input.packageId, input.dates));
    if (input.action === "release") { await releaseDates(input.slug, input.holdId); return json({ ok: true }); }
    if (input.action === "checkout") return json(await startCheckout(request, input.slug, input.holdId, input.packageId, input.dates, input.brief));
    if (input.action === "confirm") {
      const confirmed = await consumeLogin(input.token);
      const response = NextResponse.json({ slug: confirmed.slug }, { headers: { "Cache-Control": "no-store" } });
      response.cookies.set(sessionCookie, confirmed.session, {
        httpOnly: true, secure: !localMail() && process.env.NODE_ENV === "production",
        sameSite: "lax", path: "/", maxAge: 30 * 86400,
      });
      return response;
    }
    if (input.action === "logout") {
      await signOut(raw);
      const response = NextResponse.json({ ok: true });
      response.cookies.delete(sessionCookie);
      return response;
    }
    const signedIn = await sessionEmail(raw);
    if (!signedIn || !raw) throw new PodcastError("Sign in to continue.", 401);
    if (input.action === "directory" || input.action === "outreach") {
      if (!adminEmails().includes(signedIn)) throw new PodcastError("This tool is available to operators only.", 403);
      if (input.action === "directory") return json({ results: await directorySearch(input.query) });
      return json(await startClaim(request, input.slug, true));
    }
    if (input.action === "claim-code") {
      const show = await lookupShow(input.slug);
      if (!show || show.owner_email) throw new PodcastError("This page is unavailable to claim.", 404);
      return json({ code: feedCode(input.slug, raw) });
    }
    if (input.action === "verify-feed") {
      await verifyFeed(input.slug, raw, signedIn);
      return json({ ok: true });
    }
    const owned = await ownedShow(input.slug, signedIn);
    switch (input.action) {
      case "draft-article": {
        if (limited("etchd:writer:" + signedIn, 6, 60_000)) throw new PodcastError("Try again in a minute.", 429);
        const episode = owned.feed.episodes.find(({ id }) => id === input.episodeId);
        if (!episode?.summary.trim()) throw new PodcastError("Choose an episode with source notes.");
        const notes = await articleEvidence(episode);
        const copy = await writeArticle(owned.feed.title, [{ title: episode.title, evidence: notes }], input.angle);
        const draft = await createArticleDraft(input.slug, signedIn, episode, copy, notes);
        return json({ ...draft, copy, notes });
      }
      case "open-article": {
        const [draft] = await (await db()).query("SELECT copy,notes,path,revision FROM etchd_articles WHERE slug=$1 AND path=$2 AND published IS NULL", [input.slug, input.path]);
        if (!draft) throw new PodcastError("Draft unavailable.", 404);
        return json(draft);
      }
      case "save-article":
      case "publish-article": return json(await saveArticle(input.slug, input.path, input.copy, input.action === "publish-article", input.revision));
      case "withdraw-article": {
        const [draft] = await (await db()).query(`UPDATE etchd_articles SET published=NULL, revision=revision+1
          WHERE slug=$1 AND path=$2 AND revision=$3 AND published IS NOT NULL RETURNING revision`,
        [input.slug, input.path, input.revision]);
        if (!draft) throw new PodcastError("This article changed. Refresh the blog editor.", 409);
        return json(draft);
      }
      case "settings": await saveSettings(input.slug, signedIn, input.settings); break;
      case "connect": return json({ url: await connectAccount(request, signedIn, input.slug) });
      case "refresh-connect": await refreshConnect(signedIn); break;
      case "upgrade": return json({ url: await upgrade(request, signedIn, input.slug) });
      case "billing": return json({ url: await billingPortal(request, signedIn, input.slug) });
      case "sync-plan": {
        const customer = (await account(signedIn)).stripe_customer;
        if (customer) await syncSubscription(customer);
        break;
      }
      case "refresh-feed": await refreshFeed(input.slug, signedIn); break;
      case "transcribe": await transcribe(input.slug, signedIn, input.episodeId); break;
      case "mark-aired":
        await markAired(input.slug, signedIn, input.booking, input.proof);
        await flushMail();
        break;
    }
    return json({ ok: true });
  } catch (error) { return failure(error); }
}

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams;
    if (limited("etchd:info:" + clientIp(request), 100, 60_000)) throw new PodcastError("Too many requests. Try again shortly.", 429);
    if (query.has("graph")) {
      const show = await podcastCatalog(slug.parse(query.get("graph")));
      if (!show) throw new PodcastError("Podcast not found.", 404);
      return json(podcastGraph(show, show.episodes.length, 0, show.rssUrl));
    }
    if (query.has("episodes")) {
      const name = slug.parse(query.get("episodes"));
      const term = z.string().trim().max(300).parse(query.get("q") ?? "");
      const offset = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).parse(query.get("offset") ?? "0");
      const show = await podcastCatalog(name);
      if (!show) throw new PodcastError("Podcast not found.", 404);
      if (query.has("id")) {
        const episode = replayEpisode(show.episodes, id.parse(query.get("id")));
        return json({ episode: episode ? episodePage([episode]).episodes[0] : null });
      }
      return json(episodePage(show.episodes, term, offset));
    }
    if (query.has("public")) {
      const name = slug.parse(query.get("public"));
      const show = await publicShow(name);
      if (!show) throw new PodcastError("Podcast not found.", 404);
      if (show.bookable && !show.demo && await expireBookings(name)) {
        const refreshed = await publicShow(name);
        if (refreshed) return json({ show: browserShow(refreshed) });
      }
      return json({ show: browserShow(show) });
    }
    if (query.has("status")) {
      const name = slug.parse(query.get("slug"));
      const booking = z.uuid().parse(query.get("status"));
      return json({ status: await bookingStatus(name, booking) });
    }
    const signedIn = await sessionEmail(request.cookies.get(sessionCookie)?.value);
    if (!signedIn) throw new PodcastError("Sign in to open your studio.", 401);
    if (query.has("studio")) {
      const name = slug.parse(query.get("studio"));
      const [show, owner, bookings] = await Promise.all([ownedShow(name, signedIn), account(signedIn), showBookings(name)]);
      return json({
        slug: name, title: show.feed.title, artwork: show.feed.artwork, rss: show.rss_url, settings: show.settings,
        stripeConnected: !!owner.stripe_account, payments: owner.charges_enabled, pro: owner.pro,
        billing: !!owner.stripe_customer, bookings,
        articles: await (await db()).query("SELECT episode_id AS id,path,copy->>'title' AS title,revision,(published IS NOT NULL) AS live FROM etchd_articles WHERE slug=$1 ORDER BY published DESC,path", [name]),
        episodes: show.feed.episodes.map((episode) => ({
          id: episode.id, title: episode.title, published: episode.published,
          audio: Boolean(episode.audio), transcriptionSupported: Boolean(episode.audio) && !isHlsAudio(episode),
          transcribed: episode.transcriptSource === "audio",
        })),
      });
    }
    const shows = await (await db()).query<{ slug: string; title: string; artwork: string }>(`
      SELECT slug,feed->>'title' AS title,feed->>'artwork' AS artwork FROM etchd_shows WHERE owner_email = $1 ORDER BY created_at DESC
    `, [signedIn]);
    return json({ email: signedIn, admin: adminEmails().includes(signedIn), shows });
  } catch (error) { return failure(error); }
}
