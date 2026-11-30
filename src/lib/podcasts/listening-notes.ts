import { z } from "zod";
import type { ListeningEpisode } from "./catalog";
import { audioTime, publicPath } from "./types";
import type { AudioClip } from "./chat";

const momentSchema = z.object({
  id: z.string(), created: z.number(), text: z.string().max(6000),
  episode: z.object({
    id: z.string(), title: z.string(), audio: z.string().regex(/^(https?:\/\/|\/podcast-art\/)/),
    audioKind: z.literal("hls").optional(), url: z.string(),
  }),
  clip: z.object({ start: z.number().nonnegative(), end: z.number().nonnegative().optional() }),
});
export type ListeningNote = z.infer<typeof momentSchema>;
export const notePrefix = (slug: string) => "etchd:notes:v1:" + slug + ":";

export function captureMoment(episode: ListeningEpisode, time: number, playing?: AudioClip): ListeningNote {
  if (!Number.isFinite(time) || time < 0) throw new Error("Wait for the audio to load before saving a moment.");
  const lower = playing?.start ?? 0;
  const end = Math.max(lower, Math.min(time, playing?.end ?? time));
  const start = Math.max(lower, end - 30);
  return {
    id: crypto.randomUUID(), created: Date.now(), text: "",
    episode: { id: episode.id, title: episode.title, url: episode.url, audio: episode.audio, audioKind: episode.audioKind },
    clip: end > start ? { start, end } : { start, ...(playing?.end !== undefined ? { end: playing.end } : {}) },
  };
}

export function readNotes(storage: Storage, slug: string) {
  const prefix = notePrefix(slug);
  const notes: ListeningNote[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const value = momentSchema.safeParse(JSON.parse(storage.getItem(key) ?? "null"));
      if (value.success && key === prefix + value.data.id) notes.push(value.data);
    } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  }
  return notes.sort((a, b) => b.created - a.created);
}

// Store each moment separately so a save in one tab preserves other moments.
export function changeNote(storage: Storage, slug: string, before: ListeningNote, text: string | null) {
  const key = notePrefix(slug) + before.id;
  const latest = storage.getItem(key);
  if (!latest || JSON.parse(latest).text !== before.text) throw new Error("This note changed in another tab. Reopen it to edit the latest version.");
  if (text === null) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify(momentSchema.parse({ ...before, text })));
}

export function cueLabel(clip: AudioClip) {
  return audioTime(clip.start) + (clip.end === undefined ? "" : "–" + audioTime(clip.end));
}

export function notesMarkdown(show: string, slug: string, notes: ListeningNote[], origin: string) {
  const escape = (s: string) => s.replace(/[\\`*_\[\]<>#]/g, "\\$&");
  const lines = ["# " + escape(show) + " — listening notes", ""];
  for (const { episode, clip, text } of notes) {
    const link = new URL(publicPath(slug), origin);
    link.searchParams.set("tab", "episodes");
    link.searchParams.set("episode", episode.id);
    link.searchParams.set("from", String(clip.start));
    if (clip.end !== undefined) link.searchParams.set("to", String(clip.end));
    lines.push("## " + escape(episode.title), "", "[Replay " + cueLabel(clip) + "](<" + link.href + ">)", "");
    if (text) lines.push(...text.split("\n").map((line) => "> " + escape(line)), "");
  }
  return lines.join("\n");
}
