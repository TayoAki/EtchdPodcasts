import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { Header } from "@/components/Brand";
import { McpConnector } from "@/components/McpConnector";
import { discoverPodcasts } from "@/lib/podcasts/directory";
import { mcpDirectoryPath } from "@/lib/podcasts/types";

export const metadata = {
  title: "Podcast MCP directory",
  description: "Find podcasts and connect their MCP servers to search real episodes, notes, and available transcripts.",
};
const pageSize = 12;
const path = "/podcasts/directory";

export default async function Directory({ searchParams }: { searchParams: Promise<{ q?: string | string[]; offset?: string | string[] }> }) {
  const { q, offset: pageOffset } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 300) : "";
  const rawOffset = typeof pageOffset === "string" ? Number(pageOffset) : 0;
  const offset = Number.isInteger(rawOffset) && rawOffset > 0 && rawOffset <= 10_000 ? rawOffset : 0;
  const { podcasts, next_offset } = await discoverPodcasts(query, pageSize, offset);
  const pageLink = (start: number) => path + "?" + new URLSearchParams({ q: query, offset: String(start) });

  return <><Header/><main className="mcp-directory">
    <section className="directory-intro">
      <div className="site-width directory-intro-inner">
        <div>
          <h1>Podcast MCP directory</h1>
          <p>Find a show, listen to its episodes, or connect its MCP server to your AI assistant.</p>
        </div>
        <div className="panel directory-connection">
          <h2>Connect the directory</h2>
          <p>Use one connector to discover shows, search episodes, explore topic graphs, and check sponsorship dates.</p>
          <McpConnector path={mcpDirectoryPath} label="Directory MCP endpoint" />
        </div>
      </div>
    </section>
    <section className="site-width directory-results" aria-label="Podcast results">
      <form action={path} className="directory-search">
        <label className="search-field"><Search size={18}/><input type="search" name="q" aria-label="Search podcasts by name or description" placeholder="Search podcasts by name or description" defaultValue={query} maxLength={300} /></label>
        <button className="button primary">Search</button>
        {query && <Link href={path} className="button outline">Clear</Link>}
      </form>
      {podcasts.length ? <div className="directory-grid">{podcasts.map((podcast) => <article className="panel directory-card" key={podcast.slug}>
        <div className="directory-card-head">
          <Artwork src={podcast.artwork} title="" />
          <div><h2><Link href={podcast.storefront_path}>{podcast.title}</Link></h2>{podcast.demo && <span className="directory-demo">Demo storefront</span>}</div>
        </div>
        <p>{podcast.description}</p>
        <McpConnector path={podcast.mcp_path} label={podcast.title + " MCP endpoint"} />
        <div className="directory-links">
          <Link className="inline-link" href={podcast.storefront_path + "?tab=episodes"}>Browse episodes <ArrowUpRight size={15}/></Link>
          <Link className="inline-link" href={podcast.storefront_path + "?tab=graph"}>Topic graph <ArrowUpRight size={15}/></Link>
          <Link className="inline-link" href={podcast.storefront_path}>Sponsor <ArrowUpRight size={15}/></Link>
        </div>
      </article>)}</div> : <div className="panel empty"><Search size={25}/><h2>No matching podcasts</h2><p>Try a show name or a shorter search.</p></div>}
      {(offset > 0 || next_offset !== null) && <nav className="directory-pagination" aria-label="Podcast results pages">
        {offset > 0 && <Link className="button outline" href={pageLink(Math.max(0, offset - pageSize))}><ArrowLeft size={16}/> Previous</Link>}
        {next_offset !== null && next_offset <= 10_000 && <Link className="button outline" href={pageLink(next_offset)}>Next <ArrowRight size={16}/></Link>}
      </nav>}
    </section>
  </main></>;
}
