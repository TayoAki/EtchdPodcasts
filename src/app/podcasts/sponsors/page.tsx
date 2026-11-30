import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowUpRight, LockKeyhole, Mail, Mic, Newspaper, Video } from "lucide-react";
import { sessionCookie } from "@/lib/podcasts/auth";
import { sponsorNetwork } from "@/lib/podcasts/sponsor-network";

const path = "/podcasts/sponsors";
export const metadata = {
  title: "Sponsor network",
  description: "Find brands that sponsor podcasts, newsletters and videos. Explore their placements and find their public partnership contacts.",
};
type Params = Record<string, string | string[] | undefined>;

export default async function Sponsors({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const param = (key: string) => typeof params[key] === "string" ? params[key].trim().slice(0, 160) : "";
  const filters = { q: param("q"), category: param("category"), format: param("format"), route: param("route") };
  const network = await sponsorNetwork({ ...filters, page: param("page") }, (await cookies()).get(sessionCookie)?.value);
  const pageLink = (page: number) => path + "?" + new URLSearchParams({ ...filters, page: String(page) });
  const destination = "sponsors?" + new URLSearchParams({ ...filters, page: String(network.page) });
  const login = "/podcasts/login?" + new URLSearchParams({ destination });
  return <main className="site-width sponsor-network">
    <header className="network-intro"><h1>Sponsor network</h1>
      <p>Find brands that have backed shows and publications like yours. Follow a placement to its source, then find the right place to pitch.</p>
      {network.accountsAvailable && !network.signedIn && <Link className="inline-link" href={login}><LockKeyhole size={15}/> Sign in free for contact details</Link>}
      {!network.accountsAvailable && <p>Contact details are available in the account-enabled edition.</p>}
    </header>
    <form className="network-filters" action={path}>
      <label>Search<input name="q" type="search" defaultValue={filters.q} maxLength={160} placeholder="Brand, publication or topic"/></label>
      {([["format", "Media format", network.formats], ["category", "Category", network.categories], ["route", "Contact type", network.routes]] as const)
        .map(([name, label, options]) => <label key={name}>{label}<select name={name} defaultValue={filters[name]}>
          <option value="">All</option>{options.map((value) => <option key={value}>{value}</option>)}
        </select></label>)}
      <button className="button primary">Search</button>
    </form>
    <div className="network-count"><strong>{network.count} {network.count === 1 ? "brand" : "brands"}</strong>
      {Object.values(filters).some(Boolean) && <Link href={path}>Clear filters</Link>}</div>
    {network.brands.map((brand) => <article key={brand.id} className="network-brand" id={brand.id}>
      <div><span className="network-category">{brand.category}</span><h2>{brand.name}</h2><p>{brand.description}</p></div>
      <div><h3>Placement evidence</h3><ul>{brand.placements.map((placement) => {
        const Icon = placement.format === "Newsletter" ? Newspaper : placement.format === "Video" ? Video : Mic;
        return <li key={placement.format + placement.url}><span className="network-media"><Icon size={14}/>{placement.format}</span>
          <a href={placement.url}>{placement.publisher} <ArrowUpRight size={14}/></a>
          <p>{placement.note}</p></li>;
      })}</ul></div>
      <div><h3>Contact route</h3><strong className="network-route">{brand.route}</strong>
        {brand.contact ? <>
          <a className="network-contact" href={brand.contact.target}>{brand.contact.target.startsWith("mailto:")
            ? <><Mail size={14}/>{brand.contact.target.slice(7)}</> : <>{brand.contact.label}<ArrowUpRight size={14}/></>}</a>
          <a className="network-source" href={brand.contact.source}>Brand source <ArrowUpRight size={12}/></a>
        </> : network.accountsAvailable && !network.signedIn && brand.route !== "No listed contact" && <Link href={login} className="network-source">View contact <LockKeyhole size={12}/></Link>}
        <small>Sources checked <time dateTime={brand.checked}>{brand.checked}</time></small>
      </div>
    </article>)}
    {!network.count && <div className="network-empty"><h2>No brands match these filters.</h2><p>Try a broader topic or clear the filters to see every brand.</p></div>}
    {network.pages > 1 && <nav className="directory-pagination" aria-label="Sponsor network pages">
      {network.page > 1 && <Link className="button outline" href={pageLink(network.page - 1)}>Previous</Link>}
      <span>Page {network.page} of {network.pages}</span>
      {network.page < network.pages && <Link className="button outline" href={pageLink(network.page + 1)}>Next</Link>}
    </nav>}
  </main>;
}
