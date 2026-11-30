export type Segment = { text: string; start?: number; end?: number };
export type PersonCredit = {
  name: string; role: string; url?: string;
  source: "RSS person" | "Show notes"; text: string; evidenceUrl?: string;
};
export function personNameKey(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
export type EpisodeSeason = { number: number; label?: string; source: "RSS season" | "Episode title"; text: string };
export type Episode = {
  id: string; title: string; summary: string; published: string; url: string;
  previousIds?: string[];
  audio: string; audioKind?: "hls"; transcriptUrl?: string; transcriptKind?: string;
  transcript?: Segment[]; transcriptSource?: "publisher" | "audio";
  people?: PersonCredit[];
  season?: EpisodeSeason;
};
export type Feed = {
  title: string; description: string; artwork: string; website: string;
  apple: string; spotify: string; days: number[]; episodes: Episode[];
  categories?: string[];
  people?: PersonCredit[];
};
export type Package = {
  id: string; title: string; description: string; placement: "Pre-roll" | "Mid-roll" | "Post-roll" | "Guest spot" | "Bundle";
  seconds: number; price: number; slots: number; active: boolean;
};
export type Settings = {
  audience: string; days: number[]; blackout: string[]; packages: Package[];
  passProcessing: boolean; published: boolean;
};
export type PublicShow = Feed & {
  slug: string; claimed: boolean; bookable: boolean; demo?: boolean; audience: string;
  packages: Package[]; dates: Record<string, string[]>; episodes: Episode[]; passProcessing?: boolean;
  sampleRss?: string; rssUrl?: string; youtube?: string;
};
export type Booking = {
  id: string; slug: string; packageTitle: string; dates: string[]; status: string;
  brand: string; email: string; script: string; cta: string; notes: string;
  total: number; fee: number; proof: string;
};
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export function audioTime(seconds: number) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}
export const placements = ["Pre-roll", "Mid-roll", "Post-roll", "Guest spot", "Bundle"] as const;
export function isHlsAudio(episode: Pick<Episode, "audio" | "audioKind">) {
  return episode.audioKind === "hls" || /\.m3u8$/i.test(episode.audio.split(/[?#]/, 1)[0]);
}
export const money = (amount: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: amount % 100 ? 2 : 0,
}).format(amount / 100);
export function dateLabel(date: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}
export function scheduledDates(days: number[], blackout: string[], now = new Date()) {
  const start = new Date(now.toISOString().slice(0, 10) + "T00:00:00Z");
  return Array.from({ length: 90 }, (_, index) => new Date(+start + (index + 1) * 86_400_000))
    .filter((date) => days.includes(date.getUTCDay()))
    .map((date) => date.toISOString().slice(0, 10))
    .filter((date) => !blackout.includes(date));
}
export function publicPath(slug: string) {
  return "/@" + slug;
}
export const blogPath = (slug: string, article?: string) => publicPath(slug) + "/blog" + (article ? "/" + article : "");
export const mcpDirectoryPath = "/api/podcasts/mcp";
export function mcpShowPath(slug: string) {
  return mcpDirectoryPath + "/" + slug;
}
export const DEMO_SLUG = "the-good-signal";
export const ADULTING_DEMO_SLUG = "adulting-is-ghetto-example";
export const demoSlugs = [ADULTING_DEMO_SLUG, DEMO_SLUG] as const;
export function isDemoSlug(slug: string) {
  return demoSlugs.some((demo) => demo === slug);
}
export const estimatedProcessing = (subtotal: number) => subtotal ? Math.ceil((subtotal + 30) / 0.971) - subtotal : 0;

export function sponsorDestination(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096 || value.split("?", 1)[0] !== "sponsors") return undefined;
  const raw = new URLSearchParams(value.slice("sponsors?".length));
  const query = new URLSearchParams();
  for (const key of ["q", "format", "category", "route", "page"]) {
    const part = raw.get(key)?.trim().slice(0, 160);
    if (part) query.set(key, part);
  }
  return query.size ? "sponsors?" + query : "sponsors";
}
