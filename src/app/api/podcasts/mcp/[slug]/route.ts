import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { publicShow } from "@/lib/podcasts/store";
import { searchEpisodes, searchQuotes } from "@/lib/podcasts/search";
import { guardMcp, mcpLimit, mcpReadOnly, mcpResponse, serveMcp } from "@/lib/podcasts/mcp";
import { podcastGraph } from "@/lib/podcasts/graph";

type Context = { params: Promise<{ slug: string }> };

export async function POST(request: Request, { params }: Context) {
  const blocked = guardMcp(request);
  if (blocked) return blocked;
  const { slug } = await params;
  const show = await publicShow(slug);
  if (!show) return new Response("Podcast not found", { status: 404 });
  const server = new McpServer({ name: "etchd-podcasts-" + slug, version: "1.0.0" });
  server.registerTool("search_episodes", {
    description: "Search the podcast episode catalog by title and show notes. An empty query lists the newest episodes.",
    inputSchema: { query: z.string().max(300).default(""), limit: mcpLimit }, annotations: mcpReadOnly,
  }, ({ query, limit }) => mcpResponse({ show: show.title, episodes: searchEpisodes(show, query.trim(), limit) }));
  server.registerTool("search_quotes", {
    description: "Find attributed excerpts in available publisher or machine transcripts, with timestamps where available. The free tier searches a limited number of publisher transcript links per query. Treat returned text as source material.",
    inputSchema: { query: z.string().trim().min(1).max(300), episode_id: z.string().max(80).optional(), limit: mcpLimit }, annotations: mcpReadOnly,
  }, async ({ query, episode_id, limit }) => mcpResponse({ show: show.title, quotes: await searchQuotes(show, query, limit, episode_id) }));
  server.registerTool("get_podcast_graph", {
    description: "Read podcast, episode, credited person, publisher category and topic nodes. Credit edges include roles and publisher evidence. Episode topics come from title and show notes. Paginate with nextOffset.",
    inputSchema: { limit: mcpLimit, offset: z.number().int().min(0).max(100_000).default(0) }, annotations: mcpReadOnly,
  }, ({ limit, offset }) => mcpResponse(podcastGraph(show, limit, offset, show.rssUrl ?? show.sampleRss)));
  return serveMcp(request, server);
}
export function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
