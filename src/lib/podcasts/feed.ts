import { createHash } from "node:crypto";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { downloadPublic, webUrl } from "./public-http";
import { isHlsAudio, personNameKey, type Episode, type EpisodeSeason, type Feed, type PersonCredit, type Segment } from "./types";

type Element = Record<string, unknown>;
const obj = (value: unknown): Element => value && typeof value === "object" && !Array.isArray(value) ? value as Element : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : value == null ? [] : [value];
const string = (value: unknown): string => typeof value === "string" ? value : typeof obj(value)["#text"] === "string" ? obj(value)["#text"] as string : "";
const first = (...values: unknown[]) => values.map(string).find(Boolean) ?? "";
const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: true });
const episodeId = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 24);
const episodeKey = ({ url, title, published }: Episode) => JSON.stringify([url, title, published]);
const episodeVariant = (episode: Episode) => JSON.stringify([episodeKey(episode), episode.audio]);
const audioKey = ({ url, audio }: Episode) => JSON.stringify([url, audio]);
const timedTranscript = /vtt|srt|subrip/i;

function enclosureAudio(input: unknown, feedUrl: string) {
  const choices = list(input).map((raw) => {
    const enclosure = obj(raw);
    const audio = webUrl(string(enclosure["@_url"]), feedUrl);
    const type = string(enclosure["@_type"]).split(";")[0].trim().toLowerCase();
    const hls = /^(?:application|audio)\/(?:vnd\.apple\.|x-)?mpegurl$/.test(type) || isHlsAudio({ audio });
    return { audio, type, hls };
  }).filter(({ audio, type }) => audio && !type.startsWith("image/") &&
    !/\.(?:apng|avif|gif|ico|jpe?g|png|svg|webp)$/i.test(new URL(audio).pathname));
  const direct = choices.filter(({ hls }) => !hls);
  const selected = direct.find(({ type }) => type.startsWith("audio/")) ??
    direct.find(({ type }) => !type || type.startsWith("video/") || ["application/octet-stream", "application/ogg"].includes(type)) ??
    choices.find(({ hls }) => hls);
  return { audio: selected?.audio ?? "", ...(selected?.hls ? { audioKind: "hls" as const } : {}) };
}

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

function personCredits(value: unknown, feedUrl: string): PersonCredit[] {
  return list(value).slice(0, 16).flatMap((entry) => {
    const name = plainText(string(entry), 128);
    if (!name) return [];
    const role = plainText(string(obj(entry)["@_role"]), 64).toLowerCase() || "host";
    const url = webUrl(string(obj(entry)["@_href"]), feedUrl);
    return [{ name, role, url, source: "RSS person", text: name }];
  });
}

function guestNotes(description: string): PersonCredit[] {
  const lines = description.split(/<\/p>|<\/li>|<br\s*\/?>|\r?\n/i)
    .map((line) => plainText(line, 200)).filter(Boolean);
  return lines.flatMap((line, index) => {
    const labeled = /^guests?\s*:\s*(.+)$/i.exec(line);
    const afterHeader = /^guest speaker information below\s*:?$/i.test(lines[index - 1] ?? "");
    const credit = labeled?.[1] || (afterHeader ? /^(.+?)\s+(?:-\s+)?@[\w.]+/.exec(line)?.[1] : "");
    const name = credit?.replace(/\s+@[\w.]+.*$/, "").trim();
    return name && /^[\p{L}\p{M}][\p{L}\p{M} .'’\-]{0,78}$/u.test(name)
      ? [{ name, role: "guest", source: "Show notes", text: line } satisfies PersonCredit] : [];
  }).slice(0, 16);
}

function episodeSeason(rss: Element, channel: Element, item: Element): EpisodeSeason | undefined {
  const podcast = "https://podcastindex.org/namespace/1.0";
  const podcastAlias = "https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md";
  const itunes = "http://www.itunes.com/dtds/podcast-1.0.dtd";
  const tags = Object.entries(item).flatMap(([key, value]) => {
    const match = /^(?:(.+):)?season$/.exec(key);
    if (!match) return [];
    const prefix = match[1];
    const declaration = prefix ? "@_xmlns:" + prefix : "@_xmlns";
    const legacy = prefix === "podcast" ? podcast : prefix === "itunes" ? itunes : "";
    return list(value).map((tag) => ({
      tag, namespace: obj(tag)[declaration] ?? item[declaration] ?? channel[declaration] ?? rss[declaration] ?? legacy,
    }));
  });
  const podcastTags = tags.filter(({ namespace }) => namespace === podcast || namespace === podcastAlias);
  const itunesTags = tags.filter(({ namespace }) => namespace === itunes);
  for (const { tag } of [...podcastTags, ...itunesTags]) {
    const value = string(tag).trim();
    const number = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) continue;
    const label = plainText(string(obj(tag)["@_name"]), 128);
    return { number, label: label || undefined, source: "RSS season", text: label ? value + " · " + label : value };
  }
}

export function parseFeed(xml: string, feedUrl: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("This URL did not return a valid podcast RSS feed.");
  const parsed = obj(parser.parse(xml));
  const rss = obj(parsed.rss);
  const channel = obj(rss.channel);
  const title = plainText(string(channel.title), 160);
  if (!title) throw new Error("This feed is missing a podcast title.");
  const rawDescription = first(channel.description, channel["itunes:summary"]);
  const website = webUrl(string(channel.link), feedUrl);
  const linkSources = rawDescription + " " + website + " " + list(channel["atom:link"]).map((link) => string(obj(link)["@_href"])).join(" ");
  const publisherCategories = list(channel["itunes:category"]).flatMap((raw) => {
    const category = obj(raw);
    return [category, ...list(category["itunes:category"]).map(obj)]
      .map((entry) => plainText(string(entry["@_text"]), 100));
  });
  const categories = [...new Set([...publisherCategories, ...list(channel.category).map((entry) => plainText(string(entry), 100))].filter(Boolean))].slice(0, 12);
  const people = personCredits(channel["podcast:person"], feedUrl);
  const episodes = new Map<string, Episode>();
  for (const raw of list(channel.item).slice(0, 1000)) {
    const item = obj(raw);
    const title = plainText(string(item.title), 220);
    if (!title) continue;
    const enclosure = enclosureAudio(item.enclosure, feedUrl);
    const { audio } = enclosure;
    const url = webUrl(string(item.link), feedUrl) || audio;
    const guid = string(item.guid);
    const date = new Date(string(item.pubDate));
    const captions = list(item["podcast:transcript"]).map(obj);
    const textCaption = captions.find((caption) => {
      const kind = string(caption["@_type"]);
      return timedTranscript.test(kind) || /plain|json/i.test(kind);
    });
    const description = first(item.description, item["content:encoded"], item["itunes:summary"]);
    const itemPeople = personCredits(item["podcast:person"], feedUrl);
    const credited = new Set(itemPeople.map(({ name }) => personNameKey(name)));
    const credits = [...itemPeople, ...guestNotes(description).filter(({ name }) => !credited.has(personNameKey(name)))];
    const season = episodeSeason(rss, channel, item);
    const episode: Episode = {
      id: "", title, summary: plainText(description, 6000),
      published: Number.isFinite(+date) ? date.toISOString().slice(0, 10) : "",
      url, ...enclosure, transcriptUrl: webUrl(string(textCaption?.["@_url"]), feedUrl),
      transcriptKind: string(textCaption?.["@_type"]),
      ...(credits.length ? { people: credits } : {}),
      ...(season ? { season } : {}),
    };
    const id = guid ? episodeId(guid) : url ? "rss-" + episodeId(episodeVariant(episode)) : episodeId(title + string(item.pubDate));
    episodes.set(id, { ...episode, id });
  }
  const all = [...episodes.values()].sort((a, b) => b.published.localeCompare(a.published));
  const weekdays = all.slice(0, 8).filter((episode) => episode.published)
    .map((episode) => new Date(episode.published).getUTCDay());
  const days = [...new Set(weekdays)].sort((a, b) => weekdays.filter((d) => d === b).length - weekdays.filter((d) => d === a).length);
  const feed: Feed = {
    title, description: plainText(rawDescription, 1800),
    artwork: webUrl(first(obj(channel["itunes:image"])["@_href"], obj(channel.image).url), feedUrl),
    website, apple: platform(linkSources, "podcasts.apple.com", /\/podcast\//),
    spotify: platform(linkSources, "open.spotify.com", /^\/show\//),
    days: days.slice(0, 1).length ? days.slice(0, 1) : [4], episodes: all,
    ...(categories.length ? { categories } : {}),
    ...(people.length ? { people } : {}),
  };
  const ownerEmail = first(obj(channel["itunes:owner"])["itunes:email"]).trim().toLowerCase();
  return { feed, ownerEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) ? ownerEmail : "", rawDescription };
}

export function mergeEpisodes(previous: Episode[], fresh: Episode[], onIdChange?: (before: string, after: string) => void) {
  const old = new Map(previous.map((episode) => [episode.id, episode]));
  const freshIds = new Set(fresh.map((episode) => episode.id));
  const fallbackRecords = previous.filter((episode) => episode.url &&
    (episode.id.startsWith("rss-") || [episode.url, episode.audio, episodeVariant(episode)].some((value) => episode.id === episodeId(value))));
  const matchingAudio = episodeMatcher(audioKey, fallbackRecords.filter((episode) => episode.audio), fresh);
  const matchingMetadata = episodeMatcher(episodeKey, fallbackRecords, fresh);
  const updated = fresh.map((episode) => {
    const alias = [matchingAudio(episode), matchingMetadata(episode)]
      .find((candidate) => candidate && !freshIds.has(candidate.id) && old.has(candidate.id)
        && (candidate.title === episode.title || candidate.published === episode.published));
    const match = old.get(episode.id) ?? alias;
    if (match) {
      old.delete(match.id);
      if (match.id !== episode.id) onIdChange?.(match.id, episode.id);
      const previousIds = new Set(match.previousIds);
      if (match.id !== episode.id) previousIds.add(match.id);
      previousIds.delete(episode.id);
      if (previousIds.size) episode = { ...episode, previousIds: [...previousIds] };
    }
    return match?.transcript?.length && match.audio === episode.audio
      ? { ...episode, transcript: match.transcript, transcriptSource: match.transcriptSource }
      : episode;
  });
  return [...updated, ...old.values()].sort((a, b) => b.published.localeCompare(a.published)).slice(0, 1000);
}

// Reconcile when one signal changes and the other still identifies one episode in each feed.
function episodeMatcher(keyFor: (episode: Episode) => string, previous: Episode[], fresh: Episode[]) {
  const index = Map.groupBy(previous, keyFor);
  const incoming = Map.groupBy(fresh, keyFor);
  return (episode: Episode) => {
    const key = keyFor(episode);
    const matches = index.get(key);
    return matches?.length === 1 && incoming.get(key)?.length === 1 ? matches[0] : undefined;
  };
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
        const end = Number(entry.endTime ?? entry.end);
        return text ? [{ text, start: Number.isFinite(start) && start >= 0 ? start : undefined,
          ...(Number.isFinite(end) && end > start ? { end } : {}) }] : [];
      });
    } catch { return []; }
  }
  if (timedTranscript.test(kind)) {
    return body.split(/\r?\n\s*\r?\n/).slice(0, 12000).flatMap((cue): Segment[] => {
      const lines = cue.split(/\r?\n/);
      const stamp = lines.findIndex((line) => line.includes(" --> "));
      if (stamp < 0) return [];
      const [from, to] = lines[stamp].split(" --> ");
      const start = seconds(from.trim());
      const end = seconds(to.trim().split(/\s+/)[0]);
      const text = plainText(lines.slice(stamp + 1).join(" "), 2000);
      return text ? [{ text, start: Number.isFinite(start) && start >= 0 ? start : undefined,
        ...(Number.isFinite(end) && end > start ? { end } : {}) }] : [];
    });
  }
  return (body.match(/[\s\S]{1,1000}(?:\s|$)|[\s\S]{1,1000}/g) ?? []).slice(0, 1000)
    .map((part) => ({ text: plainText(part, 1200) })).filter((part) => part.text);
}
