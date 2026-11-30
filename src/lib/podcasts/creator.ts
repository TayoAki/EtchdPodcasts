import { createHash } from "node:crypto";
import { db } from "./db";
import { downloadPublic, webUrl } from "./public-http";
import { account, importFeed, ownedShow, PodcastError } from "./store";
import { isHlsAudio, type Segment, type Settings } from "./types";

export async function saveSettings(slug: string, email: string, settings: Settings) {
  const sql = await db();
  await sql.transaction(async (tx) => {
    await ownedShow(slug, email, tx, true);
    await tx.query("UPDATE etchd_shows SET settings = $1 WHERE slug = $2", [JSON.stringify(settings), slug]);
  });
}

type Deepgram = { results?: { channels?: { alternatives?: {
  transcript?: string; paragraphs?: { paragraphs?: { sentences?: { text: string; start: number; end?: number }[] }[] };
}[] }[] } };

export async function transcribe(slug: string, email: string, id: string) {
  const show = await ownedShow(slug, email);
  if (!(await account(email)).pro) throw new PodcastError("Full audio transcription requires Pro.", 403);
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new PodcastError("Audio transcription is not configured.", 503);
  const episode = show.feed.episodes.find((item) => item.id === id);
  if (!episode?.audio) throw new PodcastError("This episode has no audio enclosure.", 404);
  if (episode.transcriptSource === "audio" && episode.transcript?.length) return;
  if (isHlsAudio(episode)) throw new PodcastError("Audio transcription requires a direct media file.", 422);
  const audio = await downloadPublic(episode.audio, 95_000_000, 45_000)
    .catch((error: Error) => { throw new PodcastError(error.message, 422); });
  const type = audio.type.split(";")[0];
  if (!/^(audio\/|video\/|application\/octet-stream)/i.test(type)) throw new PodcastError("The enclosure did not return playable audio.", 422);
  const response = await fetch("https://api.deepgram.com/v1/listen?model=nova-3&smart_format=true&paragraphs=true&detect_language=true", {
    method: "POST", headers: { authorization: "Token " + key, "content-type": type },
    body: new Uint8Array(audio.body), signal: AbortSignal.timeout(115_000),
  }).catch(() => null);
  if (!response?.ok) throw new PodcastError("Transcription could not finish. Please retry.", 502);
  const result = await response.json() as Deepgram;
  const alternative = result.results?.channels?.[0]?.alternatives?.[0];
  const segments: Segment[] = (alternative?.paragraphs?.paragraphs ?? []).flatMap((paragraph) =>
    (paragraph.sentences ?? []).map(({ text, start, end }) => ({ text, start, end })));
  if (!segments.length && alternative?.transcript) {
    for (const text of alternative.transcript.match(/[\s\S]{1,900}/g) ?? []) segments.push({ text });
  }
  if (!segments.length) throw new PodcastError("The provider returned no spoken text.", 422);
  const sql = await db();
  await sql.transaction(async (tx) => {
    const current = await ownedShow(slug, email, tx, true);
    const target = current.feed.episodes.find((item) => item.id === id && item.audio === episode.audio);
    if (!target) throw new PodcastError("The feed changed while audio was processing.", 409);
    target.transcript = segments;
    target.transcriptSource = "audio";
    await tx.query("UPDATE etchd_shows SET feed = $1 WHERE slug = $2", [JSON.stringify(current.feed), slug]);
  });
}

type DirectoryFeed = { title: string; url: string; description?: string; lastUpdateTime?: number; lastEpisodeTime?: number };
export async function directorySearch(query: string) {
  const key = process.env.PODCAST_INDEX_KEY;
  const secret = process.env.PODCAST_INDEX_SECRET;
  if (!key || !secret) throw new PodcastError("Podcast Index is not configured.", 503);
  const time = Math.floor(Date.now() / 1000);
  const url = new URL("https://api.podcastindex.org/api/1.0/search/byterm");
  url.searchParams.set("q", query);
  url.searchParams.set("max", "30");
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), headers: {
    "User-Agent": "EtchdPodcasts/1.0", "X-Auth-Key": key, "X-Auth-Date": String(time),
    Authorization: createHash("sha1").update(key + secret + time).digest("hex"),
  } }).catch(() => null);
  if (!response?.ok) throw new PodcastError("Podcast Index could not return results.", 502);
  const { feeds } = await response.json() as { feeds?: DirectoryFeed[] };
  const hasSponsor = (item: DirectoryFeed) => /sponsored by|promo code|use code|partner/i.test(item.description ?? "");
  return (feeds ?? []).filter((item) => webUrl(item.url)).sort((a, b) =>
    Number(hasSponsor(b)) - Number(hasSponsor(a)) || (b.lastEpisodeTime ?? b.lastUpdateTime ?? 0) - (a.lastEpisodeTime ?? a.lastUpdateTime ?? 0))
    .slice(0, 15).map(({ title, url, lastEpisodeTime }) => ({ title, url, lastEpisodeTime }));
}

export function directoryImport(input: string) {
  const url = webUrl(input);
  if (!url) throw new PodcastError("Enter a valid RSS feed URL.");
  return importFeed(url);
}
