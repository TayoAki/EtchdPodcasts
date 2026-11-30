import sample from "./adulting-sample.json";
import articles from "./adulting-articles.json";
import { db, hasDatabase } from "./db";
import { ownedShow, PodcastError } from "./store";
import { ADULTING_DEMO_SLUG, isDemoSlug, type Episode } from "./types";
import type { ArticleCopy, ArticleSource, BlogArticle } from "./article-copy";

function source({ id, title, url, audio, audioKind }: Episode): ArticleSource {
  return { id, title, url, audio, audioKind };
}

const episodesById = new Map(sample.feed.episodes.map((episode) => [episode.id, episode]));
const sampleArticles: BlogArticle[] = articles.map(({ episodeIds, ...article }) => ({
  ...article, published: "2026-11-30", sources: episodeIds.map((id) => source(episodesById.get(id)!)),
}));

export async function hasArticles(slug: string) {
  if (isDemoSlug(slug) || !hasDatabase()) return slug === ADULTING_DEMO_SLUG;
  return (await (await db()).query("SELECT 1 FROM etchd_articles WHERE slug=$1 AND published IS NOT NULL LIMIT 1", [slug])).length > 0;
}

export async function readBlog(slug: string) {
  if (slug === ADULTING_DEMO_SLUG) return { title: sample.feed.title, artwork: sample.feed.artwork, articles: sampleArticles };
  if (isDemoSlug(slug) || !hasDatabase()) return null;
  const rows = await (await db()).query<{ title: string; artwork: string; path: string; copy: ArticleCopy; source: ArticleSource; published: string }>(`
    SELECT s.feed->>'title' AS title, s.feed->>'artwork' AS artwork, a.path, a.copy, a.source, a.published::text
    FROM etchd_articles a JOIN etchd_shows s ON s.slug=a.slug WHERE a.slug=$1 AND a.published IS NOT NULL ORDER BY a.published DESC, a.path
  `, [slug]);
  if (!rows.length) return null;
  return { title: rows[0].title, artwork: rows[0].artwork, articles: rows.map((row): BlogArticle => ({
    ...row.copy, path: row.path, published: row.published, category: "Episodes", sources: [row.source],
  })) };
}

export async function blogPaths() {
  const samples = sampleArticles.map(({ path }) => ({ slug: ADULTING_DEMO_SLUG, path }));
  return hasDatabase() ? samples.concat(await (await db()).query<{ slug: string; path: string }>("SELECT slug,path FROM etchd_articles WHERE published IS NOT NULL")) : samples;
}

export async function createArticleDraft(slug: string, owner: string, episode: Episode, copy: ArticleCopy) {
  return (await db()).transaction(async (sql) => {
    const show = await ownedShow(slug, owner, sql, true);
    if (!show.feed.episodes.some(({ id }) => id === episode.id)) throw new PodcastError("The episode changed while writing. Refresh the blog editor.", 409);
    const stem = copy.title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-|-$/g, "");
    const path = (stem || "episode") + "-" + episode.id;
    const inserted = await sql.query<{ path: string; revision: number }>(`INSERT INTO etchd_articles (slug,path,episode_id,copy,source,notes) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING RETURNING path, revision`, [slug, path, episode.id, JSON.stringify(copy), JSON.stringify(source(episode)), episode.summary]);
    if (!inserted.length) throw new PodcastError("An article for this episode already exists. Refresh the blog editor to open it.", 409);
    return inserted[0];
  });
}

export async function saveArticle(slug: string, episodeId: string, copy: ArticleCopy, publish: boolean, revision: number) {
  const result = await (await db()).query<{ path: string; revision: number }>(`UPDATE etchd_articles SET copy=$3, revision=revision+1,
    published=CASE WHEN $4 THEN CURRENT_DATE ELSE NULL END WHERE slug=$1 AND episode_id=$2 AND published IS NULL AND revision=$5
    RETURNING path, revision`, [slug, episodeId, JSON.stringify(copy), publish, revision]);
  if (!result.length) throw new PodcastError("This article changed. Copy any edits you want to keep, then reopen the latest draft.", 409);
  return result[0];
}
