import type { Episode } from "./types";
import { episodeTranscript } from "./search";

/** Keep a bounded, reviewable snapshot of exactly what the writer receives. */
export async function articleEvidence(episode: Episode) {
  const notes = episode.summary.trim().slice(0, 5500);
  const { segments, source } = await episodeTranscript(episode);
  const transcript = segments.map(({ text }) => text.trim()).filter(Boolean).join(" ");
  if (!transcript) return notes;
  // Include contiguous passages from the middle and end as well as the introduction.
  const width = 4000;
  const excerpts = transcript.length <= width * 3 ? [transcript] :
    [0, Math.floor((transcript.length - width) / 2), transcript.length - width].map((start) => {
      const slice = transcript.slice(start, start + width);
      const left = start ? slice.replace(/^\S*\s*/, "") : slice;
      return start + width < transcript.length ? left.replace(/\s+\S*$/, "") : left;
    });
  return [notes, ...excerpts.map((excerpt, i) => "Passage " + (i + 1) + " (" + source + ")\n" + excerpt)].join("\n\n");
}
