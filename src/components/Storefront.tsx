"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, CreditCard, ListMusic, LoaderCircle, LockKeyhole, Mic, Search, Sparkles } from "lucide-react";
import { Artwork } from "./Artwork";
import { Status } from "./Access";
import { api, problem } from "@/lib/podcasts/client";
import { dateLabel, estimatedProcessing, money, publicPath, type Package, type PublicShow } from "@/lib/podcasts/types";

type Mode = "sponsor" | "episodes" | "ai";
const utcDay = (date: Date) => date.toISOString().slice(0, 10);
const monthName = (date: Date) => new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
const dayOffset = (date: string) => new Date(date + "T00:00:00Z");

function Calendar({ available, dates, toggle, locked }: { available: string[]; dates: string[]; toggle: (date: string) => void; locked: boolean }) {
  const first = dayOffset(available[0] ?? utcDay(new Date()));
  const [offset, setOffset] = useState(0);
  const start = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  const last = available.at(-1);
  return <div className="calendar">
    <div className="calendar-toolbar"><h3>{monthName(start)}</h3><div>
      <button type="button" className="icon-button" disabled={offset === 0} onClick={() => setOffset(offset - 1)} aria-label="Previous month"><ChevronLeft size={19}/></button>
      <button type="button" className="icon-button" disabled={!last || last <= utcDay(end)} onClick={() => setOffset(offset + 1)} aria-label="Next month"><ChevronRight size={19}/></button>
    </div></div>
    <div className="calendar-grid">
      {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => <span key={day} className="weekday">{day}</span>)}
      {Array.from({ length: start.getUTCDay() }, (_, index) => <span key={"space-" + index}/>)}
      {Array.from({ length: end.getUTCDate() }, (_, index) => {
        const date = utcDay(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), index + 1)));
        const enabled = available.includes(date);
        const selected = dates.includes(date);
        return <button key={date} type="button" className={`cal-day ${selected ? "selected" : ""}`} disabled={!enabled || locked}
          aria-label={dateLabel(date, { weekday: "long", month: "long", day: "numeric" })}
          aria-pressed={selected} onClick={() => toggle(date)}>{index + 1}</button>;
      })}
    </div>
    <div className="calendar-legend"><span><i/> Available</span><span><i/> Selected</span></div>
  </div>;
}

export function Storefront({ initial, checkout, booking }: { initial: PublicShow; checkout?: string; booking?: string }) {
  const [show, setShow] = useState(initial);
  const [mode, setMode] = useState<Mode>(initial.bookable || initial.packages.length ? "sponsor" : "episodes");
  const [selected, setSelected] = useState<Package | null>(initial.packages[0] ?? null);
  const [dates, setDates] = useState<string[]>([]);
  const [hold, setHold] = useState<{ id: string; expires: number } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [reserving, setReserving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState(checkout === "return" ? "pending" : checkout === "cancel" ? "cancel" : "");
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (initial.bookable && !initial.demo) {
      void api<{ show: PublicShow }>("?public=" + initial.slug).then(({ show }) => setShow(show)).catch(() => {});
    }
  }, [initial.bookable, initial.demo, initial.slug]);
  useEffect(() => {
    if (checkout !== "return" || !booking) return;
    let disposed = false;
    let count = 0;
    let next: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await api<{ status: string }>(`?status=${encodeURIComponent(booking!)}&slug=${initial.slug}`);
        if (disposed) return;
        if (result.status !== "held") { setOutcome(result.status); return; }
      } catch { /* A webhook or the next status request can complete confirmation. */ }
      if (!disposed && ++count < 6) next = setTimeout(poll, 2600);
    }
    void poll();
    return () => { disposed = true; clearTimeout(next); };
  }, [booking, checkout, initial.slug]);
  useEffect(() => {
    if (!hold) return;
    const timer = setInterval(() => setRemaining(Math.max(0, Math.ceil((hold.expires - Date.now()) / 1000))), 500);
    return () => clearInterval(timer);
  }, [hold]);

  function toggle(date: string) {
    setError("");
    setDates((current) => current.includes(date) ? current.filter((item) => item !== date)
      : current.length >= 8 ? current : [...current, date].sort());
  }

  async function beginBrief() {
    if (!selected || !dates.length) return;
    setReserving(true); setError("");
    try {
      const reserved = await api<{ id: string; expires: number }>({ action: "hold", slug: show.slug, packageId: selected.id, dates });
      setRemaining(Math.max(0, Math.ceil((reserved.expires - Date.now()) / 1000)));
      setHold(reserved);
      requestAnimationFrame(() => document.getElementById("creative-brief")?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (error) {
      setError(problem(error));
      await refreshAvailability(selected.id);
    } finally { setReserving(false); }
  }

  async function refreshAvailability(packageId: string) {
    try {
      const { show: refreshed } = await api<{ show: PublicShow }>("?public=" + initial.slug);
      setShow(refreshed);
      setDates((dates) => dates.filter((date) => refreshed.dates[packageId]?.includes(date)));
    } catch { /* Leave selected dates available after a temporary network error. */ }
  }

  async function changeDates() {
    if (!hold || !selected) return;
    setReserving(true); setError("");
    try {
      if (hold.id) await api({ action: "release", slug: show.slug, holdId: hold.id });
      setHold(null);
      await refreshAvailability(selected.id);
    } catch (error) { setError(problem(error)); }
    finally { setReserving(false); }
  }

  async function placeBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !dates.length || !hold || !remaining) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const result = await api<{ url?: string; demo?: boolean }>({
        action: "checkout", slug: show.slug, holdId: hold.id || undefined, packageId: selected.id, dates, brief: Object.fromEntries(form),
      });
      if (result.url) window.location.assign(result.url);
      if (result.demo) { setOutcome("demo"); setHold(null); setDates([]); }
    } catch (error) {
      setError(problem(error));
    } finally { setBusy(false); }
  }

  const episodes = show.episodes.filter((episode) => (episode.title + " " + episode.summary).toLowerCase().includes(query.toLowerCase().trim()));
  const subtotal = (selected?.price ?? 0) * dates.length;
  const processing = show.passProcessing ? estimatedProcessing(subtotal) : 0;
  return <main className="show-page">
    <div className="site-width">
      <div className="store-breadcrumb"><Link href="/"><ArrowLeft size={15}/> EtchdPodcasts</Link>{show.demo && <span>Demo storefront</span>}</div>
      <section className="show-banner">
        <Artwork src={show.artwork} title="" className="show-art"/>
        <div>
          <span className="show-overline"><AudioLines size={16}/> PODCAST & EPISODE LIBRARY</span>
          <h1>{show.title}</h1><p>{show.description}</p>
          {show.audience && <div className="audience">{show.audience}</div>}
          <div className="show-links">
            {show.apple && <a href={show.apple} rel="noreferrer" target="_blank">Apple Podcasts <ArrowUpRight size={13}/></a>}
            {show.spotify && <a href={show.spotify} rel="noreferrer" target="_blank">Spotify <ArrowUpRight size={13}/></a>}
            {show.website && <a href={show.website} rel="noreferrer" target="_blank">Website <ArrowUpRight size={13}/></a>}
          </div>
        </div>
        {!show.claimed && <Link className="button outline claim-show" href={"/podcasts/claim/" + show.slug}>Claim this show <ArrowUpRight size={16}/></Link>}
      </section>
      <nav className="show-tabs" aria-label="Podcast sections">
        {([["sponsor", "Sponsor the show", CalendarDays], ["episodes", "Episodes", ListMusic], ["ai", "AI search", Sparkles]] as const)
          .map(([tab, title, Icon]) => <button className={mode === tab ? "current" : ""} type="button" key={tab} aria-pressed={mode === tab} onClick={() => setMode(tab)}><Icon size={18}/>{title}</button>)}
      </nav>
      {mode === "sponsor" && <div className="store-columns">
        <div className="store-main">
          {outcome && <Status text={
            ({ pending: "Waiting for Stripe to confirm your payment.", cancel: "Checkout was closed. The temporary hold clears automatically.",
              demo: "Demo booking complete. No payment was collected.", paid: "Payment confirmed. Your sponsorship is booked.",
              aired: "This sponsorship has aired.", expired: "The checkout hold expired. You can choose another date.",
              refunded: "This sponsorship was refunded.", missing: "We couldn’t find that booking." } as Record<string, string>)[outcome]
          } error={["expired", "missing", "refunded"].includes(outcome)}/>}
          {show.packages.length ? <>
            <div className="panel">
              <div className="panel-heading"><h2>Sponsor an episode</h2><p>Choose the format you want to book.</p></div>
              <div className="offer-list">{show.packages.map((item) => <button className={`offer ${selected?.id === item.id ? "chosen" : ""}`} key={item.id}
                type="button" aria-pressed={selected?.id === item.id} disabled={busy || reserving || !!hold} onClick={() => { setSelected(item); setDates([]); setError(""); }}>
                <span className="mini-icon plum"><Mic size={20}/></span><span><strong>{item.title}</strong><small>{item.placement} · {item.seconds} sec</small><span className="offer-description">{item.description}</span></span>
                <span><strong>{money(item.price)}</strong><small>per episode</small></span>
              </button>)}</div>
            </div>
            {selected && show.bookable && <div className="panel">
              <div className="panel-heading"><h2>Pick your episode dates</h2><p>Select up to eight available dates.</p></div>
              <Calendar key={selected.id + ":" + (show.dates[selected.id]?.[0] ?? "")} available={show.dates[selected.id] ?? []} dates={dates} locked={!!hold || reserving} toggle={toggle}/>
              {!show.dates[selected.id]?.length && <p className="muted">No open dates for this package right now.</p>}
            </div>}
            {hold && selected && !!dates.length && <div className="panel" id="creative-brief">
              <div className="panel-heading"><h2>Send your creative brief</h2><p>The host receives it with your paid booking.</p></div>
              <form onSubmit={placeBooking} className="field-grid">
                <div className="form-row"><label>Brand name<input name="brand" maxLength={140} required placeholder="Acme Studio"/></label><label>Contact email<input type="email" name="email" required placeholder="you@brand.com"/></label></div>
                <label>Talking points or ad script<textarea name="script" required maxLength={6000} rows={5} placeholder="What should the host say about your brand?"/></label>
                <label>CTA or tracking URL <small>(optional)</small><input type="url" name="cta" maxLength={2000} placeholder="https://yourbrand.com/offer"/></label>
                <label>Promo code or pronunciation notes <small>(optional)</small><input name="notes" maxLength={600} placeholder="Use code SIGNAL at checkout"/></label>
                <button className="button primary full" type="submit" disabled={busy || reserving || remaining === 0}>
                  {show.demo ? "Complete demo booking" : "Continue to Stripe Checkout"} {busy ? <LoaderCircle className="spin" size={18}/> : <ArrowRight size={18}/>}
                </button>
              </form>
            </div>}
            <Status text={error} error/>
          </> : <div className="panel empty"><CalendarDays size={30}/><h2>Bookings aren’t open yet</h2><p>You can still browse this show’s episodes or connect to its AI search.</p>{!show.claimed && <Link className="button outline" href={"/podcasts/claim/" + show.slug}>Claim this show <ArrowRight size={16}/></Link>}</div>}
        </div>
        {selected && <aside className="panel booking-summary">
          <span className="feature-icon"><CreditCard size={22}/></span><h2>Your booking</h2>
          <div className="summary-line"><span>{selected.title}</span><strong>{money(selected.price)}</strong></div>
          <div className="summary-line"><span>Episode dates</span><strong>{dates.length || "—"}</strong></div>
          {dates.length > 0 && <div className="date-pills">{dates.map((date) => <span key={date}>{dateLabel(date)}</span>)}</div>}
          {processing > 0 && <div className="summary-line"><span>Estimated card processing</span><strong>{money(processing)}</strong></div>}
          <div className="summary-total"><span>Total</span><strong>{money(subtotal + processing)}</strong></div>
          {hold ? <><p className="hold-clock">{remaining ? `Dates held for ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}` : "This hold has expired."}</p>
            <button type="button" className="button outline full" disabled={busy || reserving} onClick={changeDates}>Change dates</button></> :
            <button type="button" className="button primary full" disabled={!dates.length || !show.bookable || busy || reserving} onClick={beginBrief}>
              Reserve dates &amp; add brief {reserving ? <LoaderCircle className="spin" size={17}/> : <ArrowRight size={17}/>}</button>}
          <p className="checkout-note"><LockKeyhole size={15}/>{show.demo ? "Demo only · no card required" : "Secure card checkout · 10-minute hold"}</p>
        </aside>}
      </div>}
      {mode === "episodes" && <section className="panel episode-panel">
        <div className="panel-heading"><h2>Episodes</h2><p>Imported from the podcast RSS feed.</p></div>
        <label className="search-field"><Search size={18}/><input aria-label="Search episode titles and notes" placeholder="Search episode titles and notes" value={query} onChange={(event) => setQuery(event.target.value)}/></label>
        <div className="episode-list">{episodes.map((episode) => <article key={episode.id}>
          <span className="mini-icon lilac"><AudioLines size={19}/></span><div>{episode.published && <small>{dateLabel(episode.published, { month: "short", day: "numeric", year: "numeric" })}</small>}
            <h3>{episode.title}</h3><p>{episode.summary}</p>{episode.url && <a className="inline-link" href={episode.url} target="_blank" rel="noreferrer">Open episode <ArrowUpRight size={13}/></a>}</div>
        </article>)}{!episodes.length && <p className="muted">No matching episodes.</p>}</div>
      </section>}
      {mode === "ai" && <McpPanel show={show}/>}
      <footer className="show-footer"><Link href="/">EtchdPodcasts</Link><Link href={publicPath(show.slug)}>{show.title}</Link></footer>
    </div>
  </main>;
}

function McpPanel({ show }: { show: PublicShow }) {
  const path = "/api/podcasts/mcp/" + show.slug;
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(show.demo ? "building in public" : "");
  const [pending, setPending] = useState(false);
  const [quotes, setQuotes] = useState<{ text: string; timestamp_seconds: number | null; source: string; episode: { title: string; url: string } }[] | null>(null);
  const [address, setAddress] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAddress(window.location.origin + path));
    return () => cancelAnimationFrame(frame);
  }, [path]);

  async function search(event: FormEvent) {
    event.preventDefault(); setPending(true); setError(""); setQuotes(null);
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_quotes", arguments: { query, limit: 4 } } }),
      });
      const body = await response.json();
      if (!response.ok || !body.result || body.result.isError) throw new Error("Quote search is currently unavailable.");
      setQuotes(JSON.parse(body.result.content[0].text).quotes);
    } catch (error) { setError(problem(error)); }
    finally { setPending(false); }
  }

  return <section className="panel mcp-panel">
    <span className="feature-icon"><Sparkles size={23}/></span>
    <div className="panel-heading"><h2>Connect the episode library</h2><p>Add this read-only MCP server as a custom connector in a supported version of Claude or ChatGPT. It searches the episode catalog and quotes from available transcripts.</p></div>
    <div className="connector"><input readOnly aria-label="MCP endpoint" value={address || path}/><button className="button primary" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(window.location.origin + path); setCopied(true); } catch { setError("Select and copy the endpoint above."); }
    }}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? "Copied" : "Copy URL"}</button></div>
    <form className="quote-search" onSubmit={search}><label>Try a quote search<div className="connector"><input aria-label="Quote query" value={query} onChange={(event) => setQuery(event.target.value)} required maxLength={300} placeholder="A topic or phrase"/><button className="button outline" disabled={pending}>{pending ? <LoaderCircle size={16} className="spin"/> : <Search size={16}/>} Search</button></div></label></form>
    <Status text={error} error/>
    {quotes && <div className="quotes">{quotes.length ? quotes.map((quote, index) => <figure key={index}><blockquote>“{quote.text}”</blockquote><figcaption>
      {quote.episode.url ? <a href={quote.episode.url} target="_blank" rel="noreferrer">{quote.episode.title}</a> : quote.episode.title}
      {quote.timestamp_seconds != null && ` · ${Math.floor(quote.timestamp_seconds / 60)}:${String(Math.floor(quote.timestamp_seconds % 60)).padStart(2, "0")}`} · {quote.source}
    </figcaption></figure>) : <p className="muted">No matching quotes in available transcripts.</p>}</div>}
  </section>;
}
