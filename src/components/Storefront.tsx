"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, AudioLines, BookmarkPlus, BookOpen, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CreditCard, ListMusic, LoaderCircle, LockKeyhole, Mic, Network, Play, Plug, Sparkles, X } from "lucide-react";
import { Artwork } from "./Artwork";
import { Status } from "./Access";
import { McpConnector } from "./McpConnector";
import { EpisodeLibrary } from "./EpisodeLibrary";
import { ListeningNotes, useListeningNotes } from "./ListeningNotes";
import { PodcastChat } from "./PodcastChat";
import { api, problem } from "@/lib/podcasts/client";
import { DEMO_SLUG, audioTime, blogPath, dateLabel, estimatedProcessing, isHlsAudio, mcpShowPath, money, publicPath, type Package, type PublicShow } from "@/lib/podcasts/types";
import type { EpisodePage, ListeningEpisode } from "@/lib/podcasts/catalog";
import type { PodcastGraph as Graph } from "@/lib/podcasts/graph";
import type { AudioClip } from "@/lib/podcasts/chat";

type Mode = "sponsor" | "episodes" | "ai" | "graph" | "notes";
type Playback = { episode: ListeningEpisode; clip?: AudioClip };
const PodcastGraph = dynamic(() => import("./PodcastGraph").then((module) => module.PodcastGraph));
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

export function Storefront({ initial, episodes, graph, firstPlayable, tab, checkout, booking, hasBlog, cue }: {
  hasBlog: boolean;
  cue?: Playback;
  initial: PublicShow; episodes: EpisodePage; graph: Graph; firstPlayable?: ListeningEpisode; tab?: string; checkout?: string; booking?: string;
}) {
  const [show, setShow] = useState(initial);
  const [mode, setMode] = useState<Mode>(() => {
    if (!checkout && (tab === "episodes" || tab === "ai" || tab === "graph" || tab === "notes")) return tab;
    return initial.bookable || initial.packages.length ? "sponsor" : "episodes";
  });
  const [selected, setSelected] = useState<Package | null>(initial.packages[0] ?? null);
  const [dates, setDates] = useState<string[]>([]);
  const [hold, setHold] = useState<{ id: string; expires: number } | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [reserving, setReserving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState(checkout === "return" ? "pending" : checkout === "cancel" ? "cancel" : "");
  const player = useRef<HTMLAudioElement>(null);
  const [playback, setPlayback] = useState<Playback | null>(cue ?? null);
  const currentClip = useRef<AudioClip | undefined>(cue?.clip);
  const [ready, setReady] = useState(false);
  const book = useListeningNotes(initial.slug);
  const [audioError, setAudioError] = useState("");

  function playEpisode(episode: ListeningEpisode, clip?: AudioClip) {
    const audio = player.current;
    if (!audio || !episode.audio) return;
    currentClip.current = clip;
    setAudioError("");
    setPlayback({ episode, clip });
    if (isHlsAudio(episode) && !audio.canPlayType("application/vnd.apple.mpegurl") && !audio.canPlayType("application/x-mpegurl")) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      setAudioError("This browser cannot play the publisher’s HLS stream.");
      return;
    }
    if (playback?.episode.audio !== episode.audio || playback.clip || clip || audio.error) {
      setReady(false);
      audio.src = episode.audio;
    }
    if (clip && audio.readyState >= HTMLMediaElement.HAVE_METADATA) audio.currentTime = clip.start;
    void audio.play().catch(() => { /* Native controls remain available if autoplay is blocked. */ });
  }

  function closePlayer() {
    const audio = player.current;
    audio?.pause();
    audio?.removeAttribute("src");
    audio?.load();
    currentClip.current = undefined;
    setReady(false);
    setPlayback(null);
  }

  function startClip(audio: HTMLAudioElement) {
    if (currentClip.current) audio.currentTime = currentClip.current.start;
  }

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

  const subtotal = (selected?.price ?? 0) * dates.length;
  const processing = show.passProcessing ? estimatedProcessing(subtotal) : 0;
  const prompts = show.slug === DEMO_SLUG
    ? ["How can I make a creative habit stick?", "What did the show say about momentum?"]
    : [...new Map(graph.edges.filter(({ type }) => type === "mentions_topic")
      .map(({ target, evidence }) => [target, evidence.text.toLowerCase()])).values()].slice(0, 3)
      .map((phrase) => "What has the show said about " + phrase + "?");
  return <main className={"show-page" + (playback ? " with-player" : "")}>
    <div className="site-width">
      <div className="store-breadcrumb"><Link href="/"><ArrowLeft size={15}/> EtchdPodcasts</Link>{show.demo && <span>Demo storefront</span>}</div>
      <section className="show-banner">
        <Artwork src={show.artwork} title="" className="show-art"/>
        <div>
          <span className="show-overline"><AudioLines size={16}/> PODCAST & EPISODE LIBRARY</span>
          <h1>{show.title}</h1><p>{show.description}</p>
          {show.audience && <div className="audience">{show.audience}</div>}
          {firstPlayable && <button className="button primary show-listen" type="button" onClick={() => { setMode("episodes"); playEpisode(firstPlayable); }}>
            <Play size={16}/> Listen now
          </button>}
          <div className="show-links">
            {show.apple && <a href={show.apple} rel="noreferrer" target="_blank">Apple Podcasts <ArrowUpRight size={13}/></a>}
            {show.spotify && <a href={show.spotify} rel="noreferrer" target="_blank">Spotify <ArrowUpRight size={13}/></a>}
            {show.youtube && <a href={show.youtube} rel="noreferrer" target="_blank">YouTube <ArrowUpRight size={13}/></a>}
            {show.sampleRss && <a href={show.sampleRss} rel="noreferrer" target="_blank">Source RSS <ArrowUpRight size={13}/></a>}
            {show.website && <a href={show.website} rel="noreferrer" target="_blank">Website <ArrowUpRight size={13}/></a>}
          </div>
        </div>
        {!show.claimed && <Link className="button outline claim-show" href={"/podcasts/claim/" + show.slug}>Claim this show <ArrowUpRight size={16}/></Link>}
      </section>
      <nav className="show-tabs" aria-label="Podcast sections">
        {([["sponsor", "Sponsor", CalendarDays], ["episodes", "Episodes", ListMusic], ["notes", "My notes", BookOpen], ["ai", "AI chat", Sparkles], ["graph", "Graph", Network]] as const)
          .map(([tab, title, Icon]) => <button className={mode === tab ? "current" : ""} type="button" key={tab} aria-pressed={mode === tab} onClick={() => setMode(tab)}><Icon size={18}/>{title}</button>)}
        {hasBlog && <Link className="blog-nav-link" href={blogPath(show.slug)}>Blog</Link>}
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
            <div className="panel-heading"><h2>Sponsor an episode</h2><p>{show.demo ? "Try a sample package. Demo bookings collect no payment." : "Choose the format you want to book."}</p></div>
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
      {mode === "episodes" && <EpisodeLibrary slug={show.slug} initial={episodes} playingId={playback?.episode.id} play={playEpisode}/>}
      <div hidden={mode !== "notes"} id="listening-notes">
        <ListeningNotes book={book} slug={show.slug} show={show.title} play={playEpisode}/>
      </div>
      {mode === "graph" && <PodcastGraph graph={graph} slug={show.slug} play={playEpisode}/>}
      <div hidden={mode !== "ai"}>
        <PodcastChat slug={show.slug} title={show.title} prompts={prompts} play={playEpisode}/>
        <details className="chat-mcp">
          <summary><Plug size={14} aria-hidden="true"/> Connect to your AI assistant <ChevronDown size={14} aria-hidden="true"/></summary>
          <div className="chat-mcp-content">
            <p>Add this read-only MCP endpoint to search episodes and quotes or explore the topic graph in your AI assistant.</p>
            <McpConnector path={mcpShowPath(show.slug)}/>
          </div>
        </details>
      </div>
      <footer className="show-footer"><Link href="/">EtchdPodcasts</Link><Link href={publicPath(show.slug)}>{show.title}</Link></footer>
    </div>
    <section className="podcast-player" aria-label="Podcast player" hidden={!playback}>
      <div className="site-width player-inner">
        <Artwork src={show.artwork} title="" className="player-art"/>
        <div className="player-track" aria-live="polite">
          <strong>{playback?.episode.title}</strong>
          <span>{playback?.clip ? (playback.clip.end === undefined ? "From " : "Clip at ") + audioTime(playback.clip.start) : show.title}</span>
        </div>
        <audio ref={player} controls src={cue?.episode.audio} preload={cue ? "metadata" : "none"} aria-label={playback?.episode.title ? "Audio for " + playback.episode.title : "Episode audio"}
          onLoadedMetadata={(event) => { startClip(event.currentTarget); setReady(true); }}
          onPlay={(event) => {
            const end = currentClip.current?.end;
            if (end !== undefined && event.currentTarget.currentTime >= end) startClip(event.currentTarget);
          }}
          onTimeUpdate={(event) => {
            const end = currentClip.current?.end;
            if (end !== undefined && event.currentTarget.currentTime >= end) event.currentTarget.pause();
          }}
          onError={() => setAudioError("The publisher audio could not load.")}/>
        <button type="button" className="button outline small player-save" disabled={!ready || !!audioError} onClick={() => {
          if (!player.current || !playback) return;
          book.capture(playback.episode, player.current.currentTime, currentClip.current);
          setMode("notes");
          requestAnimationFrame(() => document.getElementById("listening-notes")?.scrollIntoView({ block: "start" }));
        }}><BookmarkPlus size={16}/> Save moment</button>
        <button type="button" className="icon-button player-close" aria-label="Close player" onClick={closePlayer}><X size={20}/></button>
        {audioError && <p className="player-error" role="status">{audioError} {playback?.episode.url && <a className="inline-link" href={playback.episode.url} target="_blank" rel="noreferrer">Open source <ArrowUpRight size={13}/></a>}</p>}
      </div>
    </section>
  </main>;
}
