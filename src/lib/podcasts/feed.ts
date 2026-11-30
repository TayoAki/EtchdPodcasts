import { createHash } from "node:crypto";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { downloadPublic, webUrl } from "./public-http";
import type { Episode, Feed, Segment } from "./types";

type Element = Record<string, unknown>;
const obj = (value: unknown): Element => value && typeof value === "object" && !Array.isArray(value) ? value as Element : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value];
const string = (value: unknown): string => typeof value === "string" ? value : typeof obj(value)["#text"] === "string" ? obj(value)["#text"] as string : "";
const first = (...values: unknown[]) => values.map(string).find(Boolean) ?? "";
const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: true });
const episodeId = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const episodeKey = ({ url, title, published }: Episode) => JSON.stringify([url, title, published]);
const episodeVariant = (episode: Episode) => JSON.stringify([episodeKey(episode), episode.audio]);
const timedTranscript = /vtt|srt|subrip/i;

export function plainText(value: string, limit: number) {
  return value.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ").trim().slice(0, limit);
}
const platform = (html: string, domain: string, pattern: RegExp) => {
  const urls = html.match(/https?:\/\/[^"'\s<>]+/g) ?? [];
  return urls.map((url) => webUrl(url)).find((url) => {
    if (!url) return false;
    const parsed = new URL(url);
    return parsed.hostname === domain && pattern.test(parsed.pathname);
  }) ?? "";
};

export function parseFeed(xml: string, feedUrl: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("This URL did not return a valid podcast RSS feed.");
  const parsed = obj(parser.parse(xml));
  const channel = obj(obj(parsed.rss).channel);
  const title = plainText(string(channel.title), 160);
  if (!title) throw new Error("This feed is missing a podcast title.");
  const rawDescription = first(channel.description, channel["itunes:summary"]);
  const website = webUrl(string(channel.link), feedUrl);
  const linkSources = rawDescription + " " + website + " " + list(channel["atom:link"]).map((link) => string(obj(link)["@_href"])).join(" ");
  const byGuid = new Map<string, Episode>();
  const fallbacks = new Map<string, Map<string, Episode>>();
  for (const raw of list(channel.item).slice(0, 1000)) {
    const item = obj(raw);
    const title = plainText(string(item.title), 220);
    if (!title) continue;
    const audio = webUrl(string(obj(item.enclosure)["@_url"]), feedUrl);
    const url = webUrl(string(item.link), feedUrl) || audio;
    const guid = string(item.guid);
    const date = new Date(string(item.pubDate));
    const captions = list(item["podcast:transcript"]).map(obj);
    const textCaption = captions.find((caption) => {
      const kind = string(caption["@_type"]);
      return timedTranscript.test(kind) || /plain|json/i.test(kind);
    });
    const episode: Episode = {
      id: "", title, summary: plainText(first(item.description, item["content:encoded"], item["itunes:summary"]), 6000),
      published: Number.isFinite(+date) ? date.toISOString().slice(0, 10) : "",
      url, audio, transcriptUrl: webUrl(string(textCaption?.["@_url"]), feedUrl),
      transcriptKind: string(textCaption?.["@_type"]),
    };
    if (guid) {
      const id = episodeId(guid);
      byGuid.set(id, { ...episode, id });
      continue;
    }
    const base = episodeId(url || title + string(item.pubDate));
    const variants = fallbacks.get(base) ?? new Map<string, Episode>();
    variants.set(episodeVariant(episode), episode);
    fallbacks.set(base, variants);
  }
  const extras = [...fallbacks].flatMap(([base, variants]) =>
    [...variants].map(([variant, episode]) => ({ ...episode, id: variants.size > 1 || byGuid.has(base) ? episodeId(variant) : base })),
  );
  const all = [...byGuid.values(), ...extras].sort((a, b) => b.published.localeCompare(a.published));
  const weekdays = all.slice(0, 8).filter((episode) => episode.published)
    .map((episode) => new Date(episode.published).getUTCDay());
  const days = [...new Set(weekdays)].sort((a, b) => weekdays.filter((d) => d === b).length - weekdays.filter((d) => d === a).length);
  const feed: Feed = {
    title, description: plainText(rawDescription, 1800),
    artwork: webUrl(first(obj(channel["itunes:image"])["@_href"], obj(channel.image).url), feedUrl),
    website, apple: platform(linkSources, "podcasts.apple.com", /\/podcast\//),
    spotify: platform(linkSources, "open.spotify.com", /^\/show\//),
    days: days.slice(0, 1).length ? days.slice(0, 1) : [4], episodes: all,
  };
  const ownerEmail = first(obj(channel["itunes:owner"])["itunes:email"]).trim().toLowerCase();
  return { feed, ownerEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) ? ownerEmail : "", rawDescription };
}

export function mergeEpisodes(previous: Episode[], fresh: Episode[]) {
  const old = new Map(previous.map((episode) => [episode.id, episode]));
  const freshIds = new Set(fresh.map((episode) => episode.id));
  const freshKeyCounts = new Map<string, number>();
  for (const episode of fresh) {
    const key = episodeKey(episode);
    freshKeyCounts.set(key, (freshKeyCounts.get(key) ?? 0) + 1);
  }
  // Index older fallback IDs for refreshes across an audio move or an ID change.
  const aliases = new Map<string, Episode[]>();
  for (const episode of previous) {
    if (!episode.url || freshIds.has(episode.id)) continue;
    const key = episodeKey(episode);
    const fallbackIds = [episodeId(episode.url), episodeId(episodeVariant(episode)), episodeId(episode.audio)];
    if (fallbackIds.includes(episode.id)) aliases.set(key, [...(aliases.get(key) ?? []), episode]);
  }
  const updated = fresh.map((episode) => {
    const key = episodeKey(episode);
    const matches = (aliases.get(key) ?? []).filter((candidate) => old.has(candidate.id));
    const sameAudio = matches.find((candidate) => candidate.audio === episode.audio);
    const soleMatch = freshKeyCounts.get(key) === 1 && matches.length === 1 ? matches[0] : undefined;
    const match = old.get(episode.id) ?? sameAudio ?? soleMatch;
    if (match) old.delete(match.id);
    return match?.transcript?.length && match.audio === episode.audio
      ? { ...episode, transcript: match.transcript, transcriptSource: match.transcriptSource }
      : episode;
  });
  return [...updated, ...old.values()].sort((a, b) => b.published.localeCompare(a.published)).slice(0, 1000);
}

export async function loadFeed(url: string) {
  const result = await downloadPublic(url, 25_000_000);
  return { ...parseFeed(result.body.toString("utf8"), result.url), url: result.url };
}

const seconds = (time: string) => time.replace(",", ".").split(":").reduce((acc, part) => acc * 60 + Number(part), 0);

export function parseTranscript(body: string, kind: string): Segment[] {
  if (/json/i.test(kind)) {
    try {
      return list(obj(JSON.parse(body)).segments).slice(0, 12000).flatMap((raw): Segment[] => {
        const entry = obj(raw);
        const text = plainText(first(entry.body, entry.text), 2000);
        const start = Number(entry.startTime ?? entry.start);
        return text ? [{ text, start: Number.isFinite(start) ? start : undefined }] : [];
      });
    } catch { return []; }
  }
  if (timedTranscript.test(kind)) {
    return body.split(/\r?\n\s*\r?\n/).slice(0, 12000).flatMap((cue): Segment[] => {
      const lines = cue.split(/\r?\n/);
      const stamp = lines.findIndex((line) => line.includes(" --> "));
      if (stamp < 0) return [];
      const start = seconds(lines[stamp].split(" --> ")[0].trim());
      const text = plainText(lines.slice(stamp + 1).join(" "), 2000);
      return text ? [{ text, start: Number.isFinite(start) ? start : undefined }] : [];
    });
  }
  return (body.match(/[\s\S]{1,1000}(?:\s|$)|[\s\S]{1,1000}/g) ?? []).slice(0, 1000)
    .map((part) => ({ text: plainText(part, 1200) })).filter((part) => part.text);
}
