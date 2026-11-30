"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, LoaderCircle, Play, Plus, Sparkles } from "lucide-react";
import { Status } from "./Access";
import { api, problem } from "@/lib/podcasts/client";
import type { ListeningEpisode } from "@/lib/podcasts/catalog";
import type { AudioClip, ChatMessage, PodcastReply } from "@/lib/podcasts/chat";

export function audioTime(seconds: number) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function PodcastChat({ slug, title, prompts, play }: {
  slug: string; title: string; prompts: string[]; play: (episode: ListeningEpisode, clip?: AudioClip) => void;
}) {
  const [turns, setTurns] = useState<{ question: string; reply?: PodcastReply }[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const latestTurn = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (log.current && latestTurn.current) {
      log.current.scrollTop = latestTurn.current.offsetTop - 12;
    }
  }, [turns, busy]);

  async function ask(text: string, submittedDraft: boolean) {
    const question = text.trim();
    if (!question || busy) return;
    const messages = turns.slice(-4).flatMap(({ question, reply }): ChatMessage[] => reply ? [
      { role: "user", content: question },
      { role: "assistant", content: reply.text },
    ] : []);
    setBusy(true);
    setError("");
    if (submittedDraft) setInput("");
    setTurns([...turns, { question }]);
    try {
      const reply = await api<PodcastReply>({ action: "chat", slug, messages: [...messages, { role: "user", content: question }] });
      setTurns([...turns, { question, reply }]);
    } catch (error) {
      setTurns(turns);
      if (submittedDraft) setInput((draft) => draft || question);
      setError(problem(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className={"chat-panel" + (turns.length ? " chat-active" : "")} aria-label={"Chat with " + title}>
    {turns.length > 0 ? <>
      <div className="chat-toolbar">
        <button className="chat-reset" type="button" disabled={busy} onClick={() => {
          setTurns([]);
          setInput("");
          setError("");
          composer.current?.focus();
        }}><Plus size={16}/> New chat</button>
      </div>
      <div ref={log} className="podcast-chat-log" role="log" aria-label="Podcast conversation" tabIndex={0}>
        {turns.map(({ question, reply }, index) => <div className="podcast-chat-turn" key={index}
          ref={index === turns.length - 1 ? latestTurn : undefined}>
          <p className="chat-question"><span className="chat-sr-only">You: </span>{question}</p>
          {reply && <div className="chat-answer">
            <span className="chat-answer-label"><Sparkles size={16} aria-hidden="true"/>{reply.mode === "ai" ? title : "Source search"}</span>
            <p>{reply.text}</p>
            {reply.citations.length > 0 && <div className="chat-sources">
              <h3>Episode sources</h3>
              <ul className="chat-citations">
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
              </ul>
            </div>}
          </div>}
        </div>)}
        {busy && <p className="chat-loading"><LoaderCircle className="spin" size={16} aria-hidden="true"/> Searching this podcast…</p>}
      </div>
    </> : <div className="chat-welcome">
      <div className="chat-orb" aria-hidden="true"><Sparkles size={28}/></div>
      <h2>Ask <span>{title}</span></h2>
      <p>Find answers in the episodes and listen to the source.</p>
    </div>}
    <div className="chat-composer">
      <Status text={error} error/>
      <form className="podcast-chat-form" onSubmit={(event) => {
        event.preventDefault();
        composer.current?.focus();
        void ask(input, true);
      }}>
        <textarea ref={composer} rows={2} aria-label="Ask about this podcast" value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          placeholder={turns.length ? "Ask a follow-up…" : "Ask anything about this podcast…"} maxLength={400}/>
        <button className="chat-send" type="submit" aria-label="Send message" disabled={busy || !input.trim()}><ArrowUp size={20}/></button>
      </form>
      {!turns.length && prompts.length > 0 && <div className="chat-prompts" aria-label="Suggested questions">
        {prompts.map((prompt) => <button type="button" key={prompt} onClick={() => void ask(prompt, false)}><ArrowUpRight size={15}/>{prompt}</button>)}
      </div>}
    </div>
  </section>;
}
