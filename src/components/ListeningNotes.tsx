"use client";

import { useEffect, useState } from "react";
import { Download, Play } from "lucide-react";
import { captureMoment, changeNote, cueLabel, notePrefix, notesMarkdown, readNotes, type ListeningNote } from "@/lib/podcasts/listening-notes";
import type { ListeningEpisode } from "@/lib/podcasts/catalog";
import type { AudioClip } from "@/lib/podcasts/chat";
import { api, problem } from "@/lib/podcasts/client";

export function useListeningNotes(slug: string) {
  const [notes, setNotes] = useState<ListeningNote[]>([]);
  const [editors, setEditors] = useState<Record<string, ListeningNote>>({});
  function edit(note: ListeningNote) { setEditors((open) => ({ ...open, [note.id]: note })); }
  function close(id: string) {
    setEditors((open) => { const next = { ...open }; delete next[id]; return next; });
  }
  const [error, setError] = useState("");
  useEffect(() => {
    const reload = () => {
      try { setNotes(readNotes(localStorage, slug)); }
      catch { setError("This browser could not open your saved notes. Check its site storage settings."); }
    };
    const sync = (event: StorageEvent) => { if (!event.key || event.key.startsWith(notePrefix(slug))) reload(); };
    reload();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [slug]);
  function capture(episode: ListeningEpisode, time: number, clip?: AudioClip) {
    try {
      const note = captureMoment(episode, time, clip);
      localStorage.setItem(notePrefix(slug) + note.id, JSON.stringify(note));
      setNotes(readNotes(localStorage, slug));
      edit(note);
      setError("");
    } catch { setError("The moment could not be saved. Check that this browser allows site storage and has space available."); }
  }
  function update(note: ListeningNote, text: string | null) {
    try {
      changeNote(localStorage, slug, note, text);
      setNotes(readNotes(localStorage, slug));
      close(note.id);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The note could not be updated.");
    }
  }
  return { notes, editors, edit, close, error, capture, update };
}

export function ListeningNotes({ slug, show, book, play }: {
  slug: string; show: string; book: ReturnType<typeof useListeningNotes>; play: (episode: ListeningEpisode, clip: AudioClip) => void;
}) {
  const [replayError, setReplayError] = useState("");
  async function replay(note: ListeningNote) {
    setReplayError("");
    try {
      const { episode } = await api<{ episode: ListeningEpisode | null }>("?" + new URLSearchParams({ episodes: slug, id: note.episode.id }));
      if (episode && !episode.audio) throw new Error("Audio is unavailable for this episode.");
      play(episode ?? { ...note.episode, summary: "", published: "" }, note.clip);
    } catch (err) { setReplayError(problem(err)); }
  }
  function download() {
    const text = notesMarkdown(show, slug, book.notes, location.origin);
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = slug + "-notes.md"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="panel notebook" aria-label="My listening notes">
    <div className="notebook-head"><div className="panel-heading"><h2>My listening notes</h2>
      <p>Saved in this browser on this device. Export a copy to keep your notes and replay links.</p></div>
      {book.notes.length > 0 && <button className="button outline small" onClick={download}><Download size={16}/> Export Markdown</button>}</div>
    {book.error && <p role="alert" className="status-message error">{book.error}</p>}
    {replayError && <p role="alert" className="status-message error">{replayError}</p>}
    {!book.notes.length && <p className="muted">Play an episode and choose <strong>Save moment</strong> to keep the last 30 seconds and add a note.</p>}
    {book.notes.map((note) => <article key={note.id} className="notebook-note">
      <h3>{note.episode.title}</h3>
      <button type="button" className="button outline small" onClick={() => void replay(note)}>
        <Play size={14}/> Replay {cueLabel(note.clip)}</button>
      {book.editors[note.id] ? <form className="field-grid" onSubmit={(event) => {
        event.preventDefault();
        const text = String(new FormData(event.currentTarget).get("text") ?? "");
        book.update(book.editors[note.id], text);
      }}>
        <label>Your note<textarea name="text" rows={3} maxLength={6000} defaultValue={book.editors[note.id].text} placeholder="What do you want to remember?"/></label>
        <div className="episode-actions"><button className="button primary small">Save note</button>
          <button type="button" className="button outline small" onClick={() => book.close(note.id)}>Cancel</button></div>
      </form> : <>
        {note.text && <p className="note-text">{note.text}</p>}
        <div className="episode-actions"><button className="button outline small" onClick={() => book.edit(note)}>{note.text ? "Edit note" : "Add note"}</button>
          <button className="button ghost small" onClick={() => { if (window.confirm("Delete this saved moment and its note?")) book.update(note, null); }}>Delete</button></div>
      </>}
    </article>)}
  </section>;
}
