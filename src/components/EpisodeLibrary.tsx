"use client";

import { useState, type FormEvent } from "react";
import { ArrowUpRight, AudioLines, Play, Search } from "lucide-react";
import { Status } from "./Access";
import { api, problem } from "@/lib/podcasts/client";
import { dateLabel } from "@/lib/podcasts/types";
import type { EpisodePage, ListeningEpisode } from "@/lib/podcasts/catalog";

export function EpisodeLibrary({ slug, initial, playingId, play }: {
  slug: string; initial: EpisodePage; playingId?: string; play: (episode: ListeningEpisode) => void;
}) {
  const [page, setPage] = useState(initial);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function load(search: string, offset = 0) {
    setPending(true);
    setError("");
    try {
      const result = await api<EpisodePage>("?" + new URLSearchParams({ episodes: slug, q: search, offset: String(offset) }));
      setPage(offset ? { ...result, episodes: [...page.episodes, ...result.episodes] } : result);
      setQuery(search);
    } catch (error) {
      setError(problem(error));
    } finally {
      setPending(false);
    }
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void load(input.trim());
  }

  return <section className="panel episode-panel">
    <div className="panel-heading"><h2>Episodes</h2><p aria-live="polite">{page.total} {query ? "matching " : ""}{page.total === 1 ? "episode" : "episodes"} from the podcast feed.</p></div>
    <form className="episode-search" onSubmit={search}>
      <label className="search-field"><Search size={18}/><input type="search" aria-label="Search episode titles and notes" placeholder="Search episode titles and notes" value={input} maxLength={300} onChange={(event) => setInput(event.target.value)}/></label>
      <button className="button outline" disabled={pending}>Search</button>
    </form>
    <Status text={error} error/>
    <div className="episode-list" aria-busy={pending}>{page.episodes.map((episode) => <article key={episode.id}>
      <span className="mini-icon lilac" aria-hidden="true"><AudioLines size={19}/></span><div>
        {episode.published && <small>{dateLabel(episode.published, { month: "short", day: "numeric", year: "numeric" })}</small>}
        <h3>{episode.title}</h3><p>{episode.summary}</p>
        <div className="episode-actions">
          {episode.audio && <button className="button outline episode-play" type="button" aria-label={"Play " + episode.title} onClick={() => play(episode)}>
            <Play size={15}/>{playingId === episode.id ? "Selected" : "Play"}
          </button>}
          {episode.url && <a className="inline-link" href={episode.url} target="_blank" rel="noreferrer">Open source <ArrowUpRight size={13}/></a>}
          {!episode.audio && <span className="muted">Audio unavailable</span>}
        </div>
      </div>
    </article>)}{!page.episodes.length && <p className="muted">No matching episodes.</p>}</div>
    {page.nextOffset !== null && <button className="button outline episode-more" type="button" disabled={pending} onClick={() => void load(query, page.nextOffset!)}>
      {pending ? "Loading…" : "Load more episodes"}
    </button>}
  </section>;
}
