"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, CalendarDays, CreditCard, LayoutGrid, LoaderCircle, Plus, Rss, Search, Trash2 } from "lucide-react";
import { api, problem } from "@/lib/podcasts/client";
import { DAYS, dateLabel, money, placements, publicPath, type Booking, type Package, type Settings } from "@/lib/podcasts/types";
import { Artwork } from "./Artwork";
import { Status } from "./Access";
import { ArticleEditor, type StudioArticle } from "./ArticleEditor";

type Homes = { email: string; admin: boolean; shows: { slug: string; title: string; artwork: string }[] };
type StudioData = {
  slug: string; title: string; artwork: string; rss: string; settings: Settings;
  stripeConnected: boolean; payments: boolean; pro: boolean; billing: boolean; bookings: Booking[];
  articles: StudioArticle[];
  episodes: { id: string; title: string; published: string; audio: boolean; transcribed: boolean; transcriptionSupported: boolean }[];
};

export function StudioHome() {
  const router = useRouter();
  const [data, setData] = useState<Homes | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void api<Homes>("").then(setData).catch((error) => setError(problem(error))); }, []);
  return <main className="site-width studio-page">
    <div className="studio-top">
      <div><span className="section-kicker"><LayoutGrid size={16}/> CREATOR STUDIO</span><h1>Your podcasts</h1>{data && <p>{data.email}</p>}</div>
      <div className="top-actions"><Link className="button outline" href="/podcasts/sponsors">Find sponsors</Link><button className="button outline" onClick={async () => {
        try { await api({ action: "logout" }); router.replace("/"); router.refresh(); } catch (error) { setError(problem(error)); }
      }}>Sign out</button><Link className="button primary" href="/podcasts/start"><Plus size={18}/> Add podcast</Link></div>
    </div>
    <Status text={error} error/>
    {!data && !error && <p className="muted">Loading your studio…</p>}
    {data?.shows.length === 0 && <section className="panel empty"><Rss size={32}/><h2>No podcasts yet</h2><p>Import your RSS feed and claim the preview to manage it here.</p><Link className="button primary" href="/podcasts/start">Import a podcast <ArrowRight size={17}/></Link></section>}
    <div className="studio-shows">{data?.shows.map((show) => <Link className="panel" href={"/podcasts/studio/" + show.slug} key={show.slug}>
      <Artwork src={show.artwork} title=""/><div><h2>{show.title}</h2><p>{publicPath(show.slug)}</p></div><ArrowUpRight size={20}/>
    </Link>)}</div>
    {data?.admin && <Directory />}
  </main>;
}

function Directory() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ title: string; url: string; lastEpisodeTime?: number }[] | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  async function act(action: "directory" | "import" | "outreach", url?: string, slug?: string) {
    setBusy(url ?? action); setStatus(undefined);
    try {
      if (action === "directory") {
        const result = await api<{ results: NonNullable<typeof results> }>({ action, query });
        setResults(result.results);
      } else if (action === "import" && url) {
        const result = await api<{ slug: string }>({ action, url });
        setPreviews((current) => ({ ...current, [url]: result.slug }));
      } else if (action === "outreach" && slug) {
        const result = await api<{ preview?: string }>({ action, slug });
        setStatus({ text: result.preview ? "Local preview mode is active." : "The claim link was sent to the feed owner." });
      }
    } catch (error) { setStatus({ text: problem(error), error: true }); }
    finally { setBusy(""); }
  }
  return <section className="panel directory">
    <div className="panel-heading"><h2>Podcast Index importer</h2><p>Find a show, prepare its preview, and send a claim link to the owner listed in the feed.</p></div>
    <form className="connector" onSubmit={(event) => { event.preventDefault(); void act("directory"); }}>
      <input aria-label="Search Podcast Index" placeholder="Podcast name or topic" required maxLength={130} value={query} onChange={(event) => setQuery(event.target.value)}/>
      <button className="button primary" disabled={!!busy}>{busy === "directory" ? <LoaderCircle size={16} className="spin"/> : <Search size={16}/>} Search</button>
    </form>
    <Status text={status?.text} error={status?.error}/>
    {results && <div className="directory-rows">{results.map((result) => <div key={result.url}>
      <div><strong>{result.title}</strong>{result.lastEpisodeTime && <small>Last release {dateLabel(new Date(result.lastEpisodeTime * 1000).toISOString().slice(0, 10))}</small>}</div>
      {previews[result.url] ? <div className="top-actions"><Link className="button outline small" href={publicPath(previews[result.url])}>Preview</Link>
        <button className="button primary small" disabled={!!busy} onClick={() => act("outreach", result.url, previews[result.url])}>Send claim email</button></div>
        : <button className="button outline small" disabled={!!busy} onClick={() => act("import", result.url)}>Build preview</button>}
    </div>)}{results.length === 0 && <p className="muted">No shows matched your search.</p>}</div>}
  </section>;
}

export function Studio({ slug, returning }: { slug: string; returning?: string }) {
  const [data, setData] = useState<StudioData | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [section, setSection] = useState<"storefront" | "bookings" | "episodes" | "blog">("storefront");
  const [status, setStatus] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState("");
  const [blackout, setBlackout] = useState("");
  const [proof, setProof] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    async function load() {
      let feedback;
      if (returning) {
        try { await api({ action: returning, slug }); }
        catch (error) { feedback = { text: problem(error), error: true }; }
      }
      try {
        const result = await api<StudioData>("?studio=" + encodeURIComponent(slug));
        if (active) { setData(result); setSettings(result.settings); }
      } catch (error) { feedback = { text: problem(error), error: true }; }
      if (active && feedback) setStatus(feedback);
    }
    void load();
    return () => { active = false; };
  }, [slug, returning]);

  async function perform(action: string, fields: Record<string, unknown> = {}) {
    setBusy(action); setStatus(undefined);
    try {
      const result = await api<{ url?: string }>({ action, slug, ...fields });
      if (result.url) { window.location.assign(result.url); return; }
      const refreshed = await api<StudioData>("?studio=" + encodeURIComponent(slug));
      setData(refreshed);
      if (action === "settings") setSettings(refreshed.settings);
      const messages: Record<string, string> = {
        settings: "Storefront settings saved.", "mark-aired": "Booking marked aired. The sponsor receipt is queued.",
        "refresh-feed": "RSS episodes updated.", transcribe: "Transcript added to the AI episode library.",
      };
      setStatus({ text: messages[action] ?? "Studio updated." });
    } catch (error) { setStatus({ text: problem(error), error: true }); }
    finally { setBusy(""); }
  }

  function updatePackage(id: string, update: Partial<Package>) {
    setSettings((current) => current && ({ ...current, packages: current.packages.map((item) => item.id === id ? { ...item, ...update } : item) }));
  }
  function addPackage() {
    setSettings((current) => current && ({ ...current, packages: [...current.packages, {
      id: crypto.randomUUID(), title: "", description: "", placement: "Mid-roll", seconds: 60, price: 20000, slots: 1, active: true,
    }] }));
  }
  function save(event: FormEvent) {
    event.preventDefault();
    if (settings) void perform("settings", { settings });
  }

  return <main className="site-width studio-page">
    <Link href="/podcasts/studio" className="inline-link"><ArrowLeft size={16}/> All podcasts</Link>
    {!data || !settings ? <><Status text={status?.text} error={status?.error}/>{!status && <p className="muted">Loading this show…</p>}</> : <>
      <div className="studio-top">
        <div className="studio-identity"><Artwork src={data.artwork} title=""/><div><span className="section-kicker">CREATOR STUDIO</span><h1>{data.title}</h1></div></div>
        <div className="top-actions"><Link className="button outline" href="/podcasts/sponsors">Find sponsors</Link>
          <Link className="button outline" href={publicPath(slug)}>View public page <ArrowUpRight size={17}/></Link></div>
      </div>
      <nav className="show-tabs" aria-label="Studio sections">
        {([["storefront", "Storefront", LayoutGrid], ["bookings", "Bookings", CalendarDays], ["episodes", "Episodes & AI", AudioLines], ["blog", "Blog", Rss]] as const)
          .map(([tag, label, Icon]) => <button type="button" key={tag} className={section === tag ? "current" : ""} aria-pressed={section === tag}
            onClick={() => { setSection(tag); setStatus(undefined); }}><Icon size={18}/>{label}</button>)}
      </nav>
      <Status text={status?.text} error={status?.error}/>
      <div hidden={section !== "blog"}><ArticleEditor slug={slug} episodes={data.episodes} published={data.articles}
        onChange={(update) => setData((current) => current && { ...current, articles: update(current.articles) })}/></div>
      {section === "storefront" && <div className="store-columns">
        <form className="store-main" onSubmit={save}>
          <section className="panel field-grid"><div className="panel-heading"><h2>Podcast details & schedule</h2><p>Set the dates and audience details sponsors will see.</p></div>
            <label>Audience and download statistics<textarea rows={3} maxLength={700} value={settings.audience} onChange={(event) => setSettings({ ...settings, audience: event.target.value })} placeholder="5,000 downloads per episode · Founders and independent makers"/></label>
            <fieldset><legend>Recurring episode days (UTC)</legend><div className="day-picker">{DAYS.map((day, index) =>
              <button type="button" key={day} aria-pressed={settings.days.includes(index)} onClick={() => setSettings({ ...settings, days: settings.days.includes(index) ? settings.days.filter((i) => i !== index) : [...settings.days, index] })}>{day}</button>)}</div></fieldset>
            <label>Blackout dates</label>
            <div className="connector"><input aria-label="Blackout date" type="date" value={blackout} onChange={(event) => setBlackout(event.target.value)}/><button type="button" disabled={!blackout || settings.blackout.includes(blackout)} className="button outline" onClick={() => {
              setSettings({ ...settings, blackout: [...settings.blackout, blackout].sort() }); setBlackout("");
            }}>Add date</button></div>
            <div className="date-pills">{settings.blackout.map((date) => <button type="button" key={date} title="Remove blackout date" onClick={() => setSettings({ ...settings, blackout: settings.blackout.filter((item) => item !== date) })}>{dateLabel(date)} <Trash2 size={13}/></button>)}</div>
          </section>
          <section className="panel field-grid"><div className="panel-heading"><h2>Sponsorship packages</h2><p>Create up to three packages for your episode dates.</p></div>
            {settings.packages.map((item, index) => <fieldset className="package-editor field-grid" key={item.id}>
              <div className="package-top"><strong>Package {index + 1}</strong><button type="button" className="icon-button" aria-label={`Remove package ${index + 1}`} onClick={() => setSettings({ ...settings, packages: settings.packages.filter((entry) => entry.id !== item.id) })}><Trash2 size={17}/></button></div>
              <label>Name<input required maxLength={80} value={item.title} onChange={(event) => updatePackage(item.id, { title: event.target.value })}/></label>
              <label>Description<textarea required maxLength={450} rows={3} value={item.description} onChange={(event) => updatePackage(item.id, { description: event.target.value })}/></label>
              <div className="form-row"><label>Placement<select value={item.placement} onChange={(event) => updatePackage(item.id, { placement: event.target.value as Package["placement"] })}>{placements.map((placement) => <option key={placement}>{placement}</option>)}</select></label>
                <label>Length (seconds)<input required type="number" min="5" max="7200" value={item.seconds || ""} onChange={(event) => updatePackage(item.id, { seconds: Number(event.target.value) })}/></label></div>
              <div className="form-row"><label>Price (USD)<input required type="number" min="1" max="10000" step="0.01" value={item.price ? item.price / 100 : ""} onChange={(event) => updatePackage(item.id, { price: Math.round(Number(event.target.value) * 100) })}/></label>
                <label>Slots per episode<input required type="number" min="1" max="10" value={item.slots || ""} onChange={(event) => updatePackage(item.id, { slots: Number(event.target.value) })}/></label></div>
              <label className="check-label"><input type="checkbox" checked={item.active} onChange={(event) => updatePackage(item.id, { active: event.target.checked })}/> Offer this package</label>
            </fieldset>)}
            {settings.packages.length < 3 && <button type="button" className="button outline" onClick={addPackage}><Plus size={17}/> Add package</button>}
          </section>
          <section className="panel field-grid"><div className="panel-heading"><h2>Publishing</h2></div>
            <label className="check-label"><input type="checkbox" checked={settings.passProcessing} onChange={(event) => setSettings({ ...settings, passProcessing: event.target.checked })}/> Pass estimated US card processing fees to the sponsor</label>
            <label className="check-label"><input type="checkbox" checked={settings.published} onChange={(event) => setSettings({ ...settings, published: event.target.checked })}/> Publish packages on the storefront</label>
            <button className="button primary" disabled={!!busy}>{busy === "settings" && <LoaderCircle className="spin" size={17}/>} Save storefront</button>
            <Status text={status?.text} error={status?.error}/>
          </section>
        </form>
        <aside className="panel booking-summary">
          <span className="feature-icon"><CreditCard size={22}/></span><h2>Payouts & plan</h2>
          <p className="muted">{data.payments ? "Stripe is ready to accept sponsor payments." : "Connect Stripe Express to accept sponsor payments and receive payouts."}</p>
          <button type="button" className="button outline full" disabled={!!busy} onClick={() => perform(data.payments ? "refresh-connect" : "connect")}>
            {data.payments ? "Refresh Stripe status" : data.stripeConnected ? "Continue Stripe setup" : "Connect Stripe"} <ArrowUpRight size={16}/>
          </button>
          <div className="summary-total"><span>Current plan</span><strong>{data.pro ? "Pro" : "Free"}</strong></div>
          {!data.pro && <button type="button" className="button primary full" disabled={!!busy} onClick={() => perform("upgrade")}>Upgrade · $19/mo <ArrowUpRight size={16}/></button>}
          {data.billing && <button type="button" className="button outline full" disabled={!!busy} onClick={() => perform("billing")}>Manage billing <ArrowUpRight size={16}/></button>}
        </aside>
      </div>}
      {section === "bookings" && <div className="panel">
        <div className="panel-heading"><h2>Sponsor bookings</h2><p>Paid bookings and their submitted ad scripts appear here.</p></div>
        {!data.bookings.length && <p className="muted">No paid bookings yet.</p>}
        {data.bookings.map((entry) => <article className="booking-entry" key={entry.id}>
          <div className="package-top"><h3>{entry.brand} · {entry.packageTitle}</h3><span>{entry.status} · {money(entry.total)}</span></div>
          <p>{entry.dates.map((date) => dateLabel(date)).join(", ")} · <a href={"mailto:" + entry.email}>{entry.email}</a></p>
          <div className="ad-script">{entry.script}</div>
          {entry.cta && <p><a className="inline-link" href={entry.cta} rel="noreferrer" target="_blank">Sponsor CTA <ArrowUpRight size={14}/></a></p>}
          {entry.notes && <p>{entry.notes}</p>}
          {entry.proof && <p><a className="inline-link" href={entry.proof} rel="noreferrer" target="_blank">Published episode <ArrowUpRight size={14}/></a></p>}
          {entry.status === "paid" && <form className="connector" onSubmit={(event) => {
            event.preventDefault(); void perform("mark-aired", { booking: entry.id, proof: proof[entry.id] ?? "" });
          }}><input type="url" aria-label="Published episode URL (optional)" placeholder="Published episode URL (optional)" value={proof[entry.id] ?? ""} onChange={(event) => setProof({ ...proof, [entry.id]: event.target.value })}/>
            <button className="button outline" disabled={!!busy}>Mark aired</button></form>}
        </article>)}
      </div>}
      {section === "episodes" && <section className="panel">
        <div className="package-top"><div className="panel-heading"><h2>Episode library</h2><p>Sync your feed or transcribe audio to make more quotes searchable.</p></div>
          <button className="button outline" type="button" disabled={!!busy} onClick={() => perform("refresh-feed")}>{busy === "refresh-feed" ? <LoaderCircle size={16} className="spin"/> : <Rss size={16}/>} Sync RSS</button></div>
        {!data.pro && <p className="muted">Full audio transcription is available on Pro.</p>}
        <div className="directory-rows">{data.episodes.map((episode) => <div key={episode.id}><div><strong>{episode.title}</strong>{episode.published && <small>{dateLabel(episode.published)}</small>}</div>
          {data.pro && episode.audio && (episode.transcribed ? <span className="muted">Transcribed</span> :
            episode.transcriptionSupported ? <button className="button outline small" type="button" disabled={!!busy} onClick={() => perform("transcribe", { episodeId: episode.id })}>Transcribe audio</button> :
            <span className="muted">Transcription requires a direct media file</span>)}</div>)}
          {!data.episodes.length && <p className="muted">No episodes found in the RSS feed.</p>}
        </div>
      </section>}
    </>}
  </main>;
}
