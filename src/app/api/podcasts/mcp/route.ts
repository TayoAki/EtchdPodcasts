import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { directoryShow, discoverPodcasts } from "@/lib/podcasts/directory";
import { guardMcp, mcpLimit, mcpReadOnly, mcpResponse, serveMcp } from "@/lib/podcasts/mcp";
import { searchEpisodes } from "@/lib/podcasts/search";
import { podcastGraph } from "@/lib/podcasts/graph";
import { mcpShowPath, publicPath } from "@/lib/podcasts/types";

const slug = z.string().regex(/^[a-z0-9-]{2,60}$/);
const query = z.string().trim().max(300).default("");
const missing = () => ({ ...mcpResponse({ error: "Podcast is not listed in the directory." }), isError: true as const });

export async function POST(request: Request) {
  const blocked = guardMcp(request);
  if (blocked) return blocked;
  const origin = new URL(process.env.ETCHD_PUBLIC_URL || request.url).origin;
  const absolute = (path: string) => new URL(path, origin).href;
  const server = new McpServer({ name: "etchd-podcast-directory", version: "1.0.0" });

  server.registerTool("discover_podcasts", {
    description: "Find listed podcast storefronts and their MCP endpoints by name or description. Demo entries are marked.",
    inputSchema: { query, limit: mcpLimit, offset: z.number().int().min(0).max(10_000).default(0) },
    annotations: mcpReadOnly,
  }, async ({ query, limit, offset }) => {
    const { podcasts, next_offset } = await discoverPodcasts(query, limit, offset);
    return mcpResponse({
      podcasts: podcasts.map(({ storefront_path, mcp_path, ...entry }) => ({
        ...entry, storefront_url: absolute(storefront_path), mcp_url: absolute(mcp_path),
      })),
      next_offset,
    });
  });
  server.registerTool("search_episodes", {
    description: "Search the title and show notes of episodes from a podcast listed in the directory.",
    inputSchema: { slug, query, limit: mcpLimit }, annotations: mcpReadOnly,
  }, async ({ slug, query, limit }) => {
    const show = await directoryShow(slug);
    return show ? mcpResponse({ show: show.title, episodes: searchEpisodes(show, query, limit), mcp_url: absolute(mcpShowPath(slug)) }) : missing();
  });
  server.registerTool("get_podcast_graph", {
    description: "Read episodes, credited guests and hosts, publisher categories and topics for a listed podcast. Relationships include publisher evidence. Stable topic IDs connect shows with shared topics. Paginate with nextOffset.",
    inputSchema: { slug, limit: mcpLimit, offset: z.number().int().min(0).max(100_000).default(0) }, annotations: mcpReadOnly,
  }, async ({ slug, limit, offset }) => {
    const show = await directoryShow(slug);
    return show ? mcpResponse(podcastGraph(show, limit, offset, show.rssUrl ?? show.sampleRss)) : missing();
  });
  server.registerTool("get_sponsorship_slots", {
    description: "Read currently available dates and USD package prices for a listed podcast. Demo dates cannot be purchased.",
    inputSchema: { slug, limit: mcpLimit }, annotations: mcpReadOnly,
  }, async ({ slug, limit }) => {
    const show = await directoryShow(slug);
    if (!show) return missing();
    return mcpResponse({
      show: show.title, demo: !!show.demo, storefront_url: absolute(publicPath(slug)),
      packages: show.packages.map(({ id, title, placement, price }) => ({
        id, title, placement, price_cents: price, currency: "usd", dates: (show.dates[id] ?? []).slice(0, limit),
      })),
    });
  });
  return serveMcp(request, server);
}

export function GET() { return new Response(null, { status: 405, headers: { Allow: "POST" } }); }
