import { randomBytes } from "node:crypto";
import { articleSource } from "./article-copy";
import { db, hasDatabase, type Sql } from "./db";
import { demoShow } from "./demo";
import { loadFeed, mergeEpisodes } from "./feed";
import { isDemoSlug, scheduledDates, type Feed, type PublicShow, type Settings } from "./types";

export class PodcastError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
export type ShowRow = { slug: string; rss_url: string; feed: Feed; feed_email: string; owner_email: string | null; settings: Settings };
export type Account = {
  email: string; stripe_account: string | null; stripe_account_v2: boolean;
  stripe_customer: string | null; stripe_subscription: string | null; pro: boolean; charges_enabled: boolean;
};
export type InventoryRow = { package_id: string; dates: string[] };

export async function lookupShow(slug: string, sql?: Sql, lock = false) {
  return (await (sql ?? await db()).query<ShowRow>(`SELECT * FROM etchd_shows WHERE slug = $1${lock ? " FOR UPDATE" : ""}`, [slug]))[0];
}

export async function account(email: string, sql?: Sql) {
  return (await (sql ?? await db()).query<Account>("SELECT * FROM etchd_accounts WHERE email = $1", [email]))[0];
}

export async function ownedShow(slug: string, email: string, sql?: Sql, lock = false) {
  const show = await lookupShow(slug, sql, lock);
  if (!show || show.owner_email !== email) throw new PodcastError("This show is unavailable in your studio.", 404);
  return show;
}

export async function inventory(slug: string, sql?: Sql) {
  // A live Stripe session continues to reserve inventory until Stripe confirms it is closed.
  return (await (sql ?? await db()).query<InventoryRow>(`
    SELECT package_id, dates FROM etchd_bookings
    WHERE slug = $1 AND status IN ('held','paid','aired')
  `, [slug]));
}

export function openDates(settings: Settings, held: InventoryRow[]) {
  const dates = scheduledDates(settings.days, settings.blackout);
  const counts = new Map<string, number>();
  for (const row of held) {
    for (const date of row.dates) {
      const key = row.package_id + date;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return Object.fromEntries(settings.packages.filter((item) => item.active).map((item) =>
    [item.id, dates.filter((date) => (counts.get(item.id + date) ?? 0) < item.slots)]));
}

export async function publicShow(slug: string): Promise<PublicShow | null> {
  if (isDemoSlug(slug)) return demoShow(slug);
  if (!hasDatabase() || !/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const show = await lookupShow(slug);
  if (!show) return null;
  const owner = show.owner_email ? await account(show.owner_email) : null;
  const bookable = Boolean(show.settings.published && owner?.charges_enabled && owner.stripe_account && process.env.STRIPE_SECRET_KEY);
  const packages = show.settings.published ? show.settings.packages.filter((item) => item.active) : [];
  return {
    ...show.feed, slug, rssUrl: show.rss_url, claimed: Boolean(show.owner_email), bookable, packages, audience: show.settings.audience, passProcessing: show.settings.passProcessing,
    dates: bookable ? openDates(show.settings, await inventory(slug)) : {},
  };
}

export function browserShow(show: PublicShow): PublicShow {
  return { ...show, rssUrl: undefined, episodes: show.episodes.slice(0, 24).map((episode) => ({
    ...episode, transcript: show.demo ? episode.transcript : undefined, transcriptUrl: undefined,
  })) };
}

export async function podcastCatalog(slug: string) {
  if (isDemoSlug(slug)) {
    const show = demoShow(slug);
    return { ...show, rssUrl: show.sampleRss };
  }
  if (!hasDatabase() || !/^[a-z0-9-]{2,60}$/.test(slug)) return null;
  const show = await lookupShow(slug);
  return show ? { ...show.feed, slug, rssUrl: show.rss_url } : null;
}

export async function importFeed(url: string) {
  const sql = await db();
  const existing = (await sql.query<{ slug: string }>("SELECT slug FROM etchd_shows WHERE rss_url = $1", [url]))[0];
  if (existing) return existing.slug;
  const imported = await loadFeed(url).catch((error: Error) => { throw new PodcastError(error.message, 422); });
  const { feed, ownerEmail } = imported;
  const base = feed.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48).replace(/-$/, "") || "podcast";
  const settings: Settings = { audience: "", days: feed.days, blackout: [], packages: [], passProcessing: false, published: false };
  for (const slug of [base.length < 2 || isDemoSlug(base) ? "" : base, ...Array.from({ length: 3 }, () => base + "-" + randomBytes(4).toString("hex"))]) {
    if (!slug) continue;
    const inserted = await sql.query<{ slug: string }>(`
      INSERT INTO etchd_shows (slug, rss_url, feed, feed_email, settings) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT DO NOTHING RETURNING slug
    `, [slug, imported.url, JSON.stringify(feed), ownerEmail, JSON.stringify(settings)]);
    if (inserted.length) return inserted[0].slug;
    const canonical = (await sql.query<{ slug: string }>("SELECT slug FROM etchd_shows WHERE rss_url = $1", [imported.url]))[0];
    if (canonical) return canonical.slug;
  }
  throw new PodcastError("Could not create the preview. Try the RSS link again.", 409);
}

export async function refreshFeed(slug: string, email: string, readFeed = loadFeed) {
  const show = await ownedShow(slug, email);
  const updated = await readFeed(show.rss_url).catch((error: Error) => { throw new PodcastError(error.message, 422); });
  const sql = await db();
  await sql.transaction(async (tx) => {
    const current = await ownedShow(slug, email, tx, true);
    const aliases = new Map<string, string>();
    updated.feed.episodes = mergeEpisodes(current.feed.episodes, updated.feed.episodes, (before, after) => aliases.set(before, after));
    if (aliases.size) {
      // Keep the permalink and draft copy while moving the episode reference used by Studio.
      await tx.query(`UPDATE etchd_articles AS a SET episode_id=alias.value
        FROM jsonb_each_text($2::jsonb) AS alias WHERE a.slug=$1 AND a.episode_id=alias.key
        AND NOT EXISTS (SELECT 1 FROM etchd_articles b WHERE b.slug=a.slug AND b.episode_id=alias.value)`,
      [slug, JSON.stringify(Object.fromEntries(aliases))]);
    }
    const sources = Object.fromEntries(updated.feed.episodes.map((episode) => [episode.id, articleSource(episode)]));
    await tx.query(`UPDATE etchd_articles AS a SET source=episode.value FROM jsonb_each($2::jsonb) AS episode
      WHERE a.slug=$1 AND a.episode_id=episode.key AND a.source IS DISTINCT FROM episode.value`, [slug, JSON.stringify(sources)]);
    await tx.query("UPDATE etchd_shows SET feed = $1, feed_email = $2 WHERE slug = $3", [JSON.stringify(updated.feed), updated.ownerEmail, slug]);
  });
}
