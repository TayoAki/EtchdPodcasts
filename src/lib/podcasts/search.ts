import { downloadPublic } from "./public-http";
import { parseTranscript } from "./feed";
import type { Episode, PublicShow } from "./types";

function terms(query: string) {
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 12).map((word) =>
    /^[a-z0-9]{1,2}$/.test(word) ? new RegExp("(?<![a-z0-9])" + word + "(?![a-z0-9])") : word);
}
function relevance(value: string, words: ReturnType<typeof terms>) {
  const lower = value.toLowerCase();
  return words.reduce((score, word) => score + Number(typeof word === "string" ? lower.includes(word) : word.test(lower)), 0);
}

export function searchExcerpt(text: string, query: string, limit: number) {
  if (text.length <= limit) return text;
  const words = terms(query);
  const lower = text.toLowerCase();
  let bestStart = 0;
  let bestScore = relevance(text.slice(0, limit), words);
  for (const word of words) {
    const index = typeof word === "string" ? lower.indexOf(word) : lower.search(word);
    if (index < 0) continue;
    const start = Math.min(Math.max(0, index - Math.floor(limit / 3)), text.length - limit);
    const score = relevance(text.slice(start, start + limit), words);
    if (score > bestScore) {
      bestStart = start;
      bestScore = score;
    }
  }
  const end = bestStart + limit;
  return (bestStart ? "…" : "") + text.slice(bestStart, end).trim() + (end < text.length ? "…" : "");
}

function episodeResult(episode: Episode) {
  return { id: episode.id, title: episode.title, summary: episode.summary, date: episode.published, url: episode.url,
    audio_url: episode.audio, ...(episode.audioKind ? { audio_kind: episode.audioKind } : {}) };
}

type EpisodeSource = Pick<PublicShow, "episodes">;

export function searchEpisodes(show: EpisodeSource, query: string, limit: number) {
  const words = terms(query);
  return show.episodes.map((episode) => ({
    episode, score: relevance(episode.title, words) * 3 + relevance(episode.summary, words)
      + Math.max(0, ...(episode.transcript ?? []).map((segment) => relevance(segment.text, words))),
  })).filter((match) => !words.length || match.score > 0).sort((a, b) => b.score - a.score)
    .slice(0, limit).map(({ episode }) => episodeResult(episode));
}

export async function episodeTranscript(episode: Episode) {
  if (episode.transcript?.length) return { segments: episode.transcript, source: episode.transcriptSource === "audio" ? "machine transcript" : "publisher transcript" };
  if (episode.transcriptUrl) {
    try {
      const downloaded = await downloadPublic(episode.transcriptUrl, 2_000_000, 5500);
      const segments = parseTranscript(downloaded.body.toString("utf8"), episode.transcriptKind ?? downloaded.type);
      if (segments.length) return { segments, source: "publisher transcript" };
    } catch { /* A publisher may remove or move a transcript independently of the feed. */ }
  }
  return { segments: [], source: "" };
}

export async function searchQuotes(show: EpisodeSource, query: string, limit: number, episodeId?: string) {
  const words = terms(query);
  if (!words.length) return [];
  const candidates = episodeId ? show.episodes.filter((entry) => entry.id === episodeId) : show.episodes;
  const remote = new Set(candidates.filter((episode) => !episode.transcript?.length && episode.transcriptUrl).sort((a, b) =>
    relevance(b.title + " " + b.summary, words) - relevance(a.title + " " + a.summary, words)).slice(0, 6).map(({ id }) => id));
  const eligible = candidates.filter((episode) => episode.transcript?.length || remote.has(episode.id));
  const found = await Promise.all(eligible.map(async (episode) => {
    const { segments, source } = await episodeTranscript(episode);
    return segments.map((segment) => ({
      text: segment.text, timestamp_seconds: segment.start ?? null, end_seconds: segment.end ?? null, source, episode: episodeResult(episode),
      score: relevance(segment.text, words) + (words.length > 1 && segment.text.toLowerCase().includes(query.toLowerCase()) ? 3 : 0),
    })).filter((result) => result.score > 0);
  }));
  return found.flat().sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ text, timestamp_seconds, end_seconds, source, episode }) => ({ text, timestamp_seconds, end_seconds, source, episode }));
}
