import type { Feed } from "./types";

type NodeKind = "podcast" | "episode" | "category" | "topic";
type GraphNode = { id: string; kind: NodeKind; label: string; episodeId?: string; url?: string };
type GraphEdge = {
  source: string; target: string; type: "publishes" | "classified_as" | "mentions_topic";
  evidence: { source: "RSS feed" | "RSS category" | "Episode title" | "Show notes"; text: string; url?: string };
};

const topics = [
  ["Relationships", /\b(?:relationships?|dating|marriage|friendship|love languages?)\b/i],
  ["Money", /\b(?:financ(?:e|es|ial)|money|taxes|invest(?:ing|ment)|budget(?:ing)?|side hustle)\b/i],
  ["Real estate", /\b(?:real estate|property invest(?:ing|ment))\b/i],
  ["Health and wellness", /\b(?:health|wellness|fitness|nutrition|juicing|exercise|sleep)\b/i],
  ["Mental health", /\b(?:mental health|therapy|anxiety|depression|burnout)\b/i],
  ["Spirituality", /\b(?:spirituality|faith|prayer|meditation|inner purpose)\b/i],
  ["Careers", /\b(?:career|mentorship|workplace|employment|job search)\b/i],
  ["Entrepreneurship", /\b(?:business|entrepreneurs?|founders?|startups?|side hustle)\b/i],
  ["Creativity", /\b(?:creativ(?:e|ity)|design(?:ers?)?|writing|art(?:ists?)?)\b/i],
  ["Education", /\b(?:education|school|teaching|universit(?:y|ies)|learning)\b/i],
  ["Technology", /\b(?:technology|software|artificial intelligence|machine learning|computing)\b/i],
  ["Culture", /\b(?:culture|community|identity|heritage|society)\b/i],
  ["Sports", /\b(?:sports|football|basketball|baseball|soccer|athletics)\b/i],
  ["Travel", /\b(?:travel(?:ing|ling)?|tourism|road trip)\b/i],
  ["Music", /\b(?:music|musicians?|songwriting|concerts?)\b/i],
  ["Science", /\b(?:science|scientists?|biology|physics|chemistry|astronomy)\b/i],
] as const;

export type PodcastGraph = ReturnType<typeof podcastGraph>;

export function podcastGraph(show: Pick<Feed, "title" | "website" | "episodes" | "categories"> & { slug: string }, limit: number, offset = 0, rss = "") {
  const prefix = "podcast:" + show.slug;
  const nodes = new Map<string, GraphNode>([[prefix, { id: prefix, kind: "podcast", label: show.title, url: show.website }]]);
  const edges: GraphEdge[] = [];
  for (const category of show.categories ?? []) {
    const id = "category:" + category.toLowerCase();
    if (nodes.has(id)) continue;
    nodes.set(id, { id, kind: "category", label: category });
    edges.push({ source: prefix, target: id, type: "classified_as", evidence: { source: "RSS category", text: category, url: rss } });
  }
  for (const episode of show.episodes.slice(offset, offset + limit)) {
    const id = prefix + ":episode:" + episode.id;
    nodes.set(id, { id, kind: "episode", label: episode.title, episodeId: episode.id, url: episode.url });
    edges.push({ source: prefix, target: id, type: "publishes", evidence: { source: "RSS feed", text: episode.title, url: episode.url || rss } });
    for (const [label, pattern] of topics) {
      const titleMatch = episode.title.match(pattern);
      const match = titleMatch ?? episode.summary.match(pattern);
      if (!match) continue;
      const topicId = "topic:" + label.toLowerCase().replaceAll(" ", "-");
      nodes.set(topicId, { id: topicId, kind: "topic", label });
      edges.push({ source: id, target: topicId, type: "mentions_topic",
        evidence: { source: titleMatch ? "Episode title" : "Show notes", text: match[0], url: episode.url || rss } });
    }
  }
  return { nodes: [...nodes.values()], edges, totalEpisodes: show.episodes.length,
    nextOffset: offset + limit < show.episodes.length ? offset + limit : null };
}
