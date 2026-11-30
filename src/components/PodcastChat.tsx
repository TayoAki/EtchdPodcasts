"use client";

import { useState, type FormEvent } from "react";
import { ArrowUpRight, LoaderCircle, Play, Send, Sparkles } from "lucide-react";
import { Status } from "./Access";
import { api, problem } from "@/lib/podcasts/client";
import type { ListeningEpisode } from "@/lib/podcasts/catalog";
import type { AudioClip, ChatMessage, PodcastReply } from "@/lib/podcasts/chat";

export function audioTime(seconds: number) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function PodcastChat({ slug, title, play }: {
  slug: string; title: string; play: (episode: ListeningEpisode, clip?: AudioClip) => void;
}) {
  const [turns, setTurns] = useState<{ question: string; reply?: PodcastReply }[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const suggested = slug === "the-good-signal" ? "How can I make a creative habit stick?" : "What has the show said about ";

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    const messages = turns.slice(-4).flatMap(({ question, reply }): ChatMessage[] => reply ? [
      { role: "user", content: question },
      { role: "assistant", content: reply.text },
    ] : []);
    setBusy(true);
    setError("");
    setInput("");
    setTurns([...turns, { question }]);
    try {
      const reply = await api<PodcastReply>({ action: "chat", slug, messages: [...messages, { role: "user", content: question }] });
      setTurns([...turns, { question, reply }]);
    } catch (error) {
      setTurns(turns);
      setInput(question);
      setError(problem(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel chat-panel">
    <span className="feature-icon"><Sparkles size={23}/></span>
    <div className="panel-heading"><h2>Ask {title}</h2>
      <p>Search show notes and available transcripts. Play a cited clip when the transcript has timestamps.</p>
    </div>
    <div className="podcast-chat-log" role="log" aria-label="Podcast conversation">
      {turns.map(({ question, reply }, index) => <div className="podcast-chat-turn" key={index}>
        <p className="chat-question">{question}</p>
        {reply && <div className="chat-answer">
          <span className="chat-answer-label">{reply.mode === "ai" ? "AI answer" : "Source search"}</span>
          <p>{reply.text}</p>
          {reply.citations.length > 0 && <ul className="chat-citations">
            {reply.citations.map(({ id, episode, source, clip, excerpt }) => <li key={id}>
              <strong>{episode.title}</strong>
              <small>{source}{clip && " · " + audioTime(clip.start)}</small>
              <blockquote>{excerpt}</blockquote>
              <div className="episode-actions">
                {episode.audio && <button className="button outline episode-play" type="button" onClick={() => play(episode, clip)}>
                  <Play size={14}/>{clip?.end !== undefined ? "Play clip" : clip ? "Play from " + audioTime(clip.start) : "Play episode"}
                </button>}
                {episode.url && <a className="inline-link" href={episode.url} target="_blank" rel="noreferrer">Open source <ArrowUpRight size={13}/></a>}
              </div>
            </li>)}
          </ul>}
        </div>}
      </div>)}
      {busy && <p className="chat-answer muted"><LoaderCircle className="spin" size={16}/> Searching this podcast…</p>}
    </div>
    <form className="podcast-chat-form" onSubmit={ask}>
      <input aria-label="Ask about this podcast" value={input} onChange={(event) => setInput(event.target.value)}
        placeholder={suggested} maxLength={400} required/>
      <button className="button primary" disabled={busy || !input.trim()}><Send size={16}/> Ask</button>
    </form>
    <Status text={error} error/>
  </section>;
}
