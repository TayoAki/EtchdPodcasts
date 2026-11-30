"use client";

import { useState } from "react";
import { ArrowUpRight, AudioLines, Network, Play } from "lucide-react";
import type { PodcastGraph as Graph } from "@/lib/podcasts/graph";
import type { ListeningEpisode } from "@/lib/podcasts/catalog";

export function PodcastGraph({ graph, episodes, play }: {
  graph: Graph; episodes: ListeningEpisode[]; play: (episode: ListeningEpisode) => void;
}) {
  const podcast = graph.nodes.find((node) => node.kind === "podcast");
  const categories = graph.nodes.filter((node) => node.kind === "category");
  const topics = graph.nodes.filter((node) => node.kind === "topic");
  const [selected, setSelected] = useState("");
  const topic = topics.find((node) => node.id === selected);
  const selectedEdges = topic ? graph.edges.filter((edge) => edge.target === topic.id) : [];
  const matches = selectedEdges.map((edge) => {
    const node = graph.nodes.find((node) => node.id === edge.source);
    return { episode: episodes.find((episode) => episode.id === node?.episodeId), evidence: edge.evidence };
  });

  return <section className="panel graph-panel">
    <div className="panel-heading"><h2>Podcast graph</h2>
      <p>{episodes.length < graph.totalEpisodes ? `Latest ${episodes.length} of ${graph.totalEpisodes} episodes` : `${episodes.length} episodes`}. Select a topic to see which episodes mention it.</p>
    </div>
    <div className="graph-map">
      <div className="graph-hub"><Network size={23}/><span><small>Podcast</small><strong>{podcast?.label}</strong></span></div>
      <div className="graph-branches">
        {categories.length > 0 && <div className="graph-branch"><h3>Publisher categories</h3>
          <ul className="graph-nodes">{categories.map(({ id, label }) => <li key={id}><span>{label}</span></li>)}</ul>
        </div>}
        <div className="graph-branch"><h3>Topics in titles and show notes</h3>
          <ul className="graph-nodes">{topics.map(({ id, label }) => <li key={id}>
            <button type="button" aria-pressed={selected === id} onClick={() => setSelected(selected === id ? "" : id)}>{label}</button>
          </li>)}</ul>
          {!topics.length && <p className="muted">No topics were identified in these episodes.</p>}
        </div>
      </div>
    </div>
    {topic && <div className="graph-episodes" aria-live="polite">
      <h3>{topic.label} <span>{selectedEdges.length} {selectedEdges.length === 1 ? "episode" : "episodes"}</span></h3>
      <ul>{matches.map(({ episode, evidence }) => episode && <li key={episode.id}>
        <AudioLines size={17} aria-hidden="true"/>
        <span><strong>{episode.title}</strong><small>{evidence.source} · “{evidence.text}”</small></span>
        {episode.audio && <button type="button" className="icon-button" aria-label={"Play " + episode.title} onClick={() => play(episode)}><Play size={16}/></button>}
        {evidence.url && <a className="icon-button" aria-label={"Source for " + episode.title} href={evidence.url} target="_blank" rel="noreferrer"><ArrowUpRight size={17}/></a>}
      </li>)}</ul>
    </div>}
  </section>;
}
