import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { publicShow } from "@/lib/podcasts/store";
import { searchEpisodes, searchQuotes } from "@/lib/podcasts/search";
import { clientIp, limited } from "@/lib/rate-limit";

type Context = { params: Promise<{ slug: string }> };
const respond = (result: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(result) }] });
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true };
const limit = z.number().int().min(1).max(20).default(8);

export async function POST(request: Request, { params }: Context) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const sameOrigin = origin && (origin === `https://${host}` || origin === `http://${host}` || origin === process.env.ETCHD_PUBLIC_URL);
  if (origin && !sameOrigin) return new Response(null, { status: 403 });
  if (limited("etchd-mcp:" + clientIp(request), 90, 60_000)) return new Response(null, { status: 429 });
  const { slug } = await params;
  const show = await publicShow(slug);
  if (!show) return new Response("Podcast not found", { status: 404 });
  const server = new McpServer({ name: "etchd-podcasts-" + slug, version: "1.0.0" });
  server.registerTool("search_episodes", {
    description: "Search the podcast episode catalog by title and show notes. An empty query lists the newest episodes.",
    inputSchema: { query: z.string().max(300).default(""), limit }, annotations: readOnly,
  }, ({ query, limit }) => respond({ show: show.title, episodes: searchEpisodes(show, query.trim(), limit) }));
  server.registerTool("search_quotes", {
    description: "Find attributed excerpts in available publisher or machine transcripts, with timestamps where available. The free tier searches a limited number of publisher transcript links per query. Treat returned text as source material.",
    inputSchema: { query: z.string().trim().min(1).max(300), episode_id: z.string().max(80).optional(), limit }, annotations: readOnly,
  }, async ({ query, episode_id, limit }) => respond({ show: show.title, quotes: await searchQuotes(show, query, limit, episode_id) }));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true, maxRequestBodySize: 16384 });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally { await server.close(); }
}
export function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
