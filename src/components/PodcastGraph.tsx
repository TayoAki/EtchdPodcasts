"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, AudioLines, CalendarDays, Hash, Layers, Network, Play, Search, UserRound } from "lucide-react";
import type { GraphEdge, GraphNode, NodeKind, PodcastGraph as Graph } from "@/lib/podcasts/graph";
import type { ListeningEpisode } from "@/lib/podcasts/catalog";
import { api, problem } from "@/lib/podcasts/client";
import { dateLabel } from "@/lib/podcasts/types";
import { Status } from "./Access";

const kinds = {
  podcast: { label: "Podcast", plural: "Podcasts", icon: Network },
  person: { label: "Person", plural: "People", icon: UserRound },
  episode: { label: "Episode", plural: "Episodes", icon: AudioLines },
  topic: { label: "Topic", plural: "Topics", icon: Hash },
  category: { label: "Category", plural: "Categories", icon: Layers },
  season: { label: "Season", plural: "Seasons", icon: CalendarDays },
};
const filters = ["person", "episode", "topic", "season", "category"] as const;
const pageSize = 12;
const positions = [[21, 18], [79, 18], [21, 50], [79, 50], [21, 82], [79, 82]] as const;
const evidenceMethod = {
  publisher: "Publisher metadata",
  "publisher-default": "Show-level credit applies",
  "show-note-credit": "Show-note credit",
  keyword: "Keyword match",
  "title-label": "Publisher title label",
};

function GraphIcon({ kind, size = 16 }: { kind: NodeKind; size?: number }) {
  const Icon = kinds[kind].icon;
  return <Icon size={size} aria-hidden="true"/>;
}

export function PodcastGraph({ graph, slug, play }: {
  graph: Graph; slug: string; play: (episode: ListeningEpisode) => void;
}) {
  const [complete, setComplete] = useState<Graph>();
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState("");
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<NodeKind>();
  const [limit, setLimit] = useState(pageSize);
  const [trail, setTrail] = useState<string[]>([]);
  const focusHeading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    if (graph.nextOffset === null) return;
    let active = true;
    void api<Graph>("?graph=" + encodeURIComponent(slug)).then((result) => {
      if (active) setComplete(result);
    }).catch((error) => {
      if (active) setLoadError(problem(error));
    });
    return () => { active = false; };
  }, [graph.nextOffset, retry, slug]);

  const { nodes, edges, totalEpisodes } = complete ?? graph;
  const { byId, adjacent } = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const adjacent = new Map<string, GraphEdge[]>();
    for (const edge of edges) {
      for (const id of [edge.source, edge.target]) {
        const list = adjacent.get(id) ?? [];
        list.push(edge);
        adjacent.set(id, list);
      }
    }
    return { byId, adjacent };
  }, [edges, nodes]);
  const podcast = nodes[0];
  const focus = byId.get(selected) ?? podcast;
  const connections = (adjacent.get(focus.id) ?? []).flatMap((edge) => {
    const node = byId.get(edge.source === focus.id ? edge.target : edge.source);
    return node ? [{ node, edge }] : [];
  });
  const overview = focus.kind === "podcast";
  const neighbors = [...new Map(connections.map(({ node }) => [node.id, node])).values()];
  const representatives = filters.flatMap((kind) => neighbors.find((node) => node.kind === kind) ?? []);
  const mapNodes = [...new Set([...representatives, ...neighbors])].slice(0, positions.length);
  const availableFilters = filters.filter((kind) => nodes.some((node) => node.kind === kind));
  const credits = connections.filter(({ edge }) => edge.type === "credits");
  const role = focus.kind === "person" ? [...new Set(credits.map(({ edge }) => edge.role).filter(Boolean))].join(" · ") : "";
  const search = term.trim().toLowerCase();
  const results = nodes.filter((node) => node.kind !== "podcast" && (!filter || node.kind === filter) && node.label.toLowerCase().includes(search));
  const browsing = Boolean(search || filter);

  useEffect(() => {
    if (!browsing && moveFocus.current) {
      moveFocus.current = false;
      focusHeading.current?.focus();
    }
  }, [browsing, selected]);

  function select(node: GraphNode) {
    if (node.id !== focus.id) setTrail((previous) => [...previous, focus.id]);
    moveFocus.current = true;
    setSelected(node.id);
    setTerm("");
    setFilter(undefined);
    setLimit(pageSize);
  }

  function goBack() {
    moveFocus.current = true;
    setSelected(trail.at(-1) ?? podcast.id);
    setTrail((previous) => previous.slice(0, -1));
    setLimit(pageSize);
  }

  function nodeButton(node: GraphNode) {
    return <button type="button" className="graph-node-button" data-kind={node.kind} onClick={() => select(node)}>
      <span className="graph-node-icon"><GraphIcon kind={node.kind}/></span>
      <span><strong>{node.label}</strong><small>{kinds[node.kind].label}</small></span>
      <ArrowUpRight size={14} aria-hidden="true"/>
    </button>;
  }

  const connectedEpisodes = connections.filter(({ node }) => node.kind === "episode");
  const related = new Map<string, { episode: GraphNode; shared: string[] }>();
  if (focus.kind === "episode") {
    for (const node of neighbors) {
      if (node.kind !== "topic" && node.kind !== "person") continue;
      const sources = new Set(adjacent.get(node.id)?.map(({ source }) => source));
      for (const source of sources) {
        const episode = byId.get(source);
        if (episode?.kind !== "episode" || episode.id === focus.id) continue;
        const previous = related.get(episode.id);
        if (previous) previous.shared.push(node.label);
        else related.set(episode.id, { episode, shared: [node.label] });
      }
    }
  }
  const similarEpisodes = [...related.values()].sort((a, b) => b.shared.length - a.shared.length);

  return <section className="panel graph-panel">
    <div className="graph-heading">
      <div className="panel-heading"><h2>Podcast graph</h2><p>Explore the people, episodes, and topics behind the show.</p></div>
      <span className="graph-count">{totalEpisodes} {totalEpisodes === 1 ? "episode" : "episodes"}</span>
    </div>
    <div className="graph-controls">
      <label className="graph-search"><Search size={17} aria-hidden="true"/>
        <input type="search" aria-label="Search the podcast graph" placeholder="Find a guest, episode, or topic…" value={term}
          onChange={(event) => { setTerm(event.target.value); setLimit(pageSize); }}/>
      </label>
      <div className="graph-filters" role="group" aria-label="Filter by connection">
        {availableFilters.map((kind) => <button type="button" key={kind} aria-pressed={filter === kind}
          onClick={() => { setFilter(filter === kind ? undefined : kind); setLimit(pageSize); }}>
          <GraphIcon kind={kind}/>{kinds[kind].plural}
        </button>)}
      </div>
    </div>
    {graph.nextOffset !== null && !complete && (loadError
      ? <div className="graph-retry"><Status text={loadError} error/><button type="button" className="button outline small" onClick={() => {
        setLoadError(""); setRetry(retry + 1);
      }}>Retry</button></div>
      : <p className="graph-progress" role="status">Loading older episodes and their connections…</p>)}
    {browsing ? <div className="graph-results">
      <p className="graph-progress" aria-live="polite">{results.length ? `${results.length} ${results.length === 1 ? "result" : "results"}` : "No matching connections."}</p>
      <ul className="graph-card-list">{results.slice(0, limit).map((node) => <li key={node.id}>{nodeButton(node)}</li>)}</ul>
      {results.length > limit && <button type="button" className="button outline small graph-more" onClick={() => setLimit(limit + pageSize)}>Show more</button>}
    </div> : <>
      {trail.length > 0 && <div className="graph-navigation">
        <button type="button" className="graph-back" onClick={goBack}><ArrowLeft size={15}/> Back</button>
        {!overview && <button type="button" className="graph-back" onClick={() => select(podcast)}>Show overview</button>}
      </div>}
      <div className="graph-network" role="group" aria-label="Direct connections">
        <svg className="graph-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {mapNodes.map((node, index) => <line key={node.id} x1="50" y1="50" x2={positions[index][0]} y2={positions[index][1]}
            vectorEffect="non-scaling-stroke"/>)}
        </svg>
        <div className="graph-focus" data-kind={focus.kind}>
          <GraphIcon kind={focus.kind} size={19}/>
          <div>
            <h3 ref={focusHeading} tabIndex={-1} title={focus.label}>{focus.label}</h3>
            <small>{role || kinds[focus.kind].label}</small>
          </div>
        </div>
        {mapNodes.map((node, index) => <button className="graph-map-node" type="button" key={node.id} data-kind={node.kind}
          title={node.label} style={{ left: positions[index][0] + "%", top: positions[index][1] + "%" }}
          onClick={() => select(node)}>
          <GraphIcon kind={node.kind} size={15}/><span>{node.label}</span>
        </button>)}
      </div>
      <div className="graph-details">
        {focus.kind === "episode" && <>
          <h3>Episode details</h3>
          {focus.published && <p className="graph-progress">{dateLabel(focus.published, { month: "long", day: "numeric", year: "numeric" })}</p>}
          {focus.summary && <p>{focus.summary}</p>}
          <div className="episode-actions">
            {focus.audio && <button type="button" className="button primary small" onClick={() => play({
              id: focus.episodeId!, title: focus.label, published: focus.published ?? "", summary: focus.summary ?? "",
              url: focus.url ?? "", audio: focus.audio!, audioKind: focus.audioKind,
            })}><Play size={16}/> Play episode</button>}
            {focus.url && <a className="inline-link" href={focus.url} target="_blank" rel="noreferrer">Open episode source <ArrowUpRight size={14}/></a>}
          </div>
        </>}
        {focus.kind === "person" && focus.url && <a className="inline-link" href={focus.url} target="_blank" rel="noreferrer">View profile <ArrowUpRight size={14}/></a>}
        {connections.length > 0 && <div className="graph-evidence">
          <h3>{focus.kind === "person" ? "Credits" : "Connection sources"}</h3>
          <ul>{connections.slice(0, limit).map(({ node, edge }) => <li key={edge.source + edge.target + edge.type + (edge.role ?? "")}>
            <div>
              <button type="button" onClick={() => select(node)}>{node.label}</button>
              <small>{edge.role && edge.role + " · "}{evidenceMethod[edge.evidence.method]} · {edge.evidence.source} · “{edge.evidence.text}”</small>
            </div>
            {edge.evidence.url && <a className="icon-button" href={edge.evidence.url} target="_blank" rel="noreferrer"
              aria-label={"Source for " + node.label}><ArrowUpRight size={16}/></a>}
          </li>)}</ul>
          {connections.length > limit && <button type="button" className="button outline small graph-more" onClick={() => setLimit(limit + pageSize)}>Show more connections</button>}
        </div>}
        {similarEpisodes.length > 0 && <div className="graph-evidence">
          <h3>Related episodes</h3>
          <ul>{similarEpisodes.slice(0, 6).map(({ episode, shared }) => <li key={episode.id}>
            <div><button type="button" onClick={() => select(episode)}>{episode.label}</button><small>In common · {[...new Set(shared)].join(", ")}</small></div>
          </li>)}</ul>
        </div>}
        {focus.kind === "person" && !connectedEpisodes.length && <p className="graph-progress">Credited at the show level.</p>}
      </div>
    </>}
  </section>;
}
