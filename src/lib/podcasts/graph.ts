import { personNameKey, type Episode, type Feed, type PersonCredit } from "./types";

export type NodeKind = "podcast" | "episode" | "category" | "topic" | "person" | "season";
export type GraphNode = {
  id: string; kind: NodeKind; label: string; episodeId?: string; url?: string;
  audio?: string; audioKind?: Episode["audioKind"]; published?: string; summary?: string;
};
export type GraphEdge = {
  source: string; target: string; type: "publishes" | "classified_as" | "mentions_topic" | "credits" | "part_of_season";
  role?: string;
  evidence: {
    source: "RSS feed" | "RSS category" | "Episode title" | "Show notes" | "RSS person" | "RSS season";
    method: "publisher" | "publisher-default" | "show-note-credit" | "keyword" | "title-label";
    text: string; url?: string;
  };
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

export function podcastGraph(show: Pick<Feed, "title" | "website" | "episodes" | "categories" | "people"> & { slug: string }, limit: number, offset = 0, rss = "") {
  const prefix = "podcast:" + show.slug;
  const nodes = new Map<string, GraphNode>([[prefix, { id: prefix, kind: "podcast", label: show.title, url: show.website }]]);
  const edges: GraphEdge[] = [];
  const credits = new Set<string>();
  const defaults = (show.people ?? []).filter(({ source }) => source === "RSS person");
  const seasonNames = new Map(show.episodes.flatMap(({ season }) => season?.label ? [[season.number, season.label]] as const : []));
  function addCredit(sourceId: string, person: PersonCredit, sourceUrl: string, inherited = false) {
    const nameKey = personNameKey(person.name);
    const id = prefix + ":person:" + nameKey;
    const existing = nodes.get(id);
    nodes.set(id, { id, kind: "person", label: existing?.label ?? person.name, url: existing?.url || person.url });
    const key = JSON.stringify([sourceId, id, person.role]);
    if (credits.has(key)) return;
    credits.add(key);
    edges.push({ source: sourceId, target: id, type: "credits", role: person.role,
      evidence: { source: person.source,
        method: inherited ? "publisher-default" : person.source === "RSS person" ? "publisher" : "show-note-credit",
        text: person.text, url: person.evidenceUrl || sourceUrl || rss } });
  }
  for (const person of show.people ?? []) addCredit(prefix, person, rss || show.website);
  for (const category of show.categories ?? []) {
    const id = "category:" + category.toLowerCase();
    if (nodes.has(id)) continue;
    nodes.set(id, { id, kind: "category", label: category });
    edges.push({ source: prefix, target: id, type: "classified_as", evidence: { source: "RSS category", method: "publisher", text: category, url: rss } });
  }
  for (const episode of show.episodes.slice(offset, offset + limit)) {
    const id = prefix + ":episode:" + episode.id;
    nodes.set(id, { id, kind: "episode", label: episode.title, episodeId: episode.id, url: episode.url,
      published: episode.published, audio: episode.audio, audioKind: episode.audioKind, summary: episode.summary.slice(0, 360) });
    edges.push({ source: prefix, target: id, type: "publishes", evidence: { source: "RSS feed", method: "publisher", text: episode.title, url: episode.url || rss } });
    for (const person of episode.people ?? []) addCredit(id, person, episode.url);
    if (!episode.people?.some(({ source }) => source === "RSS person")) {
      for (const person of defaults) addCredit(id, person, rss || show.website, true);
    }
    if (episode.season) {
      const { number, source, text } = episode.season;
      const seasonId = prefix + ":season:" + number;
      const episodePage = episode.url !== episode.audio ? episode.url : "";
      const evidenceUrl = source === "RSS season" ? rss || episodePage : episodePage || rss;
      nodes.set(seasonId, { id: seasonId, kind: "season", label: seasonNames.get(number) ?? "Season " + number });
      edges.push({ source: id, target: seasonId, type: "part_of_season",
        evidence: { source, method: source === "RSS season" ? "publisher" : "title-label", text, url: evidenceUrl || undefined } });
    }
    for (const [label, pattern] of topics) {
      const titleMatch = episode.title.match(pattern);
      const match = titleMatch ?? episode.summary.match(pattern);
      if (!match) continue;
      const topicId = "topic:" + label.toLowerCase().replaceAll(" ", "-");
      nodes.set(topicId, { id: topicId, kind: "topic", label });
      edges.push({ source: id, target: topicId, type: "mentions_topic",
        evidence: { source: titleMatch ? "Episode title" : "Show notes", method: "keyword", text: match[0], url: episode.url || rss } });
    }
  }
  return { nodes: [...nodes.values()], edges, totalEpisodes: show.episodes.length,
    nextOffset: offset + limit < show.episodes.length ? offset + limit : null };
}
