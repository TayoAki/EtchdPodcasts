import { db, hasDatabase } from "./db";
import { demoShow } from "./demo";
import { publicShow } from "./store";
import { demoSlugs, mcpShowPath, publicPath } from "./types";

type Entry = { slug: string; title: string; description: string; artwork: string; demo: boolean };

export async function discoverPodcasts(query: string, limit: number, offset = 0) {
  const term = query.trim().toLowerCase();
  const demos: Entry[] = demoSlugs.map((slug) => {
    const { title, description, artwork } = demoShow(slug);
    return { slug, title, description, artwork, demo: true };
  }).filter(({ title, description }) => (title + " " + description).toLowerCase().includes(term));
  const results = demos.slice(offset, offset + limit + 1);
  if (results.length <= limit && hasDatabase()) {
    const published = await (await db()).query<Entry>(`
      SELECT slug, feed->>'title' AS title, feed->>'description' AS description, feed->>'artwork' AS artwork, false AS demo
      FROM etchd_shows
      WHERE owner_email IS NOT NULL AND settings->>'published' = 'true'
        AND position($1 IN lower(concat_ws(' ', feed->>'title', feed->>'description'))) > 0
      ORDER BY lower(feed->>'title'), slug OFFSET $2 LIMIT $3
    `, [term, Math.max(0, offset - demos.length), limit + 1 - results.length]);
    results.push(...published);
  }
  return {
    podcasts: results.slice(0, limit).map((entry) => ({
      ...entry, storefront_path: publicPath(entry.slug), mcp_path: mcpShowPath(entry.slug),
    })),
    next_offset: results.length > limit ? offset + limit : null,
  };
}

export async function directoryShow(slug: string) {
  const show = await publicShow(slug);
  return show?.claimed && show.packages.length ? show : null;
}
