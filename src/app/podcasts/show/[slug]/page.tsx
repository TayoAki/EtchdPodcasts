import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { browserShow, publicShow } from "@/lib/podcasts/store";
import { episodePage, episodePageSize, replayEpisode } from "@/lib/podcasts/catalog";
import { podcastGraph } from "@/lib/podcasts/graph";
import { hasArticles } from "@/lib/podcasts/blog";

type Context = { params: Promise<{ slug: string }>; searchParams: Promise<{ checkout?: string; booking?: string; tab?: string; episode?: string; from?: string; to?: string }> };
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const show = await publicShow((await params).slug);
  return show ? { title: show.title, description: show.description, alternates: { canonical: "/@" + show.slug } } : { title: "Podcast unavailable" };
}
export default async function Show({ params, searchParams }: Context) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const found = await publicShow(slug);
  if (!found) notFound();
  const firstPlayable = found.episodes.find((episode) => episode.audio);
  const episode = query.episode ? replayEpisode(found.episodes, query.episode) : undefined;
  const start = Number(query.from);
  const end = Number(query.to);
  const cue = episode?.audio && Number.isFinite(start) && start >= 0
    ? { episode: episodePage([episode]).episodes[0], clip: { start, ...(Number.isFinite(end) && end > start ? { end } : {}) } }
    : undefined;
  return <Storefront key={JSON.stringify([slug, cue?.episode.id, cue?.clip])} cue={cue} initial={browserShow(found)} episodes={episodePage(found.episodes)} hasBlog={await hasArticles(slug)}
    graph={podcastGraph(found, episodePageSize, 0, found.rssUrl ?? found.sampleRss)}
    firstPlayable={firstPlayable && episodePage([firstPlayable]).episodes[0]} tab={query.tab} checkout={query.checkout} booking={query.booking}/>;
}
