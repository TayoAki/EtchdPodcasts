import type { Episode } from "./types";

export const episodePageSize = 24;
export type ListeningEpisode = Pick<Episode, "id" | "title" | "summary" | "published" | "audio" | "audioKind" | "url">;
export type EpisodePage = ReturnType<typeof episodePage>;

export function replayEpisode(episodes: Episode[], id: string) {
  return episodes.find((episode) => episode.id === id) ?? episodes.find((episode) => episode.previousIds?.includes(id));
}

export function episodePage(episodes: Episode[], query = "", offset = 0) {
  const term = query.trim().toLowerCase();
  const matches = term
    ? episodes.filter(({ title, summary }) => (title + " " + summary).toLowerCase().includes(term))
    : episodes;
  const end = offset + episodePageSize;
  return {
    episodes: matches.slice(offset, end).map(({ id, title, summary, published, audio, audioKind, url }): ListeningEpisode =>
      ({ id, title, summary, published, audio, url, ...(audioKind ? { audioKind } : {}) })),
    nextOffset: end < matches.length ? end : null,
    total: matches.length,
  };
}
