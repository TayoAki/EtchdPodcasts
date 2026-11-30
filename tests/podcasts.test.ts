import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { POST as callDirectoryMcp } from "../src/app/api/podcasts/mcp/route";
import { consumeLogin, sessionEmail, signOut, startClaim, startLogin } from "../src/lib/podcasts/auth";
import { attachBrief, bookingTotals, holdDates, markAired, recordCheckout, recordRefund, releaseDates, reserveBooking, showBookings, startCheckout } from "../src/lib/podcasts/bookings";
import { db } from "../src/lib/podcasts/db";
import { blogPaths, createArticleDraft, hasArticles, readBlog, saveArticle } from "../src/lib/podcasts/blog";
import { articleCopy } from "../src/lib/podcasts/article-copy";
import { articleEvidence } from "../src/lib/podcasts/article-evidence";
import { sponsorNetwork } from "../src/lib/podcasts/sponsor-network";
import { demoShow } from "../src/lib/podcasts/demo";
import { episodePage } from "../src/lib/podcasts/catalog";
import { podcastEvidence, resolvePodcastReply } from "../src/lib/podcasts/chat";
import { podcastGraph } from "../src/lib/podcasts/graph";
import { directoryShow, discoverPodcasts } from "../src/lib/podcasts/directory";
import { mergeEpisodes, parseFeed, parseTranscript } from "../src/lib/podcasts/feed";
import { downloadPublic } from "../src/lib/podcasts/public-http";
import { searchEpisodes, searchQuotes } from "../src/lib/podcasts/search";
import { openDates, refreshFeed } from "../src/lib/podcasts/store";
import { ADULTING_DEMO_SLUG, scheduledDates, type Feed, type Settings } from "../src/lib/podcasts/types";

let directory: string;
const owner = "host@example.org";
const slug = "sample-feed";
const feed: Feed = { title: "Sample Feed", description: "A show", artwork: "", website: "", apple: "", spotify: "", days: [4], episodes: [] };
const settings: Settings = {
  audience: "", days: [4], blackout: [], passProcessing: false, published: true,
  packages: [{ id: "mid", title: "Mid-roll", description: "Host read", placement: "Mid-roll", price: 15000, seconds: 60, slots: 1, active: true }],
};
const brief = { brand: "Indie Co", email: "brand@example.org", script: "Try our weekly planner.", cta: "", notes: "" };

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "etchd-test-"));
  delete process.env.ETCHD_DATABASE_URL;
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.RESEND_API_KEY;
  process.env.ETCHD_LOCAL_DATA_DIR = directory;
  process.env.ETCHD_LOCAL_MAIL = "1";
  const sql = await db();
  await sql.query("INSERT INTO etchd_accounts (email,stripe_account,charges_enabled) VALUES ($1,'acct_example',true)", [owner]);
  await sql.query("INSERT INTO etchd_shows (slug,rss_url,feed,feed_email,settings,owner_email) VALUES ($1,$2,$3,$4,$5,$4)",
    [slug, "https://example.org/rss", JSON.stringify(feed), owner, JSON.stringify(settings)]);
});
after(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

test("sponsor discovery combines placement, category and contact filters and keeps brand contact data behind a session", async () => {
  const filters = { q: "daily dose", format: "Newsletter", category: "News & media", route: "Partnership email" };
  const publicPage = await sponsorNetwork(filters, "invalid");
  assert.equal(publicPage.signedIn, false);
  assert.deepEqual(publicPage.brands.map((b) => b.name), ["1440"]);
  assert.match(publicPage.brands[0].placements[0].url, /daily-dose-of-hope/);
  assert.match(publicPage.brands[0].checked, /^\d{4}-\d{2}-\d{2}$/);
  assert.doesNotMatch(JSON.stringify(publicPage), /mailto:|partners@|join1440.com\/contact/);
  assert.equal((await sponsorNetwork({ ...filters, format: "Podcast" })).count, 0);
  const result = await startLogin(new Request("https://example.org"), "network@example.org", undefined, false, undefined, "sponsors?q=1440&format=Newsletter");
  const link = new URL(result.preview!, "https://example.org");
  assert.equal(link.searchParams.get("destination"), "sponsors?q=1440&format=Newsletter");
  const { session } = await consumeLogin(link.searchParams.get("token")!);
  const signed = await sponsorNetwork(filters, session);
  assert.equal(signed.brands[0].contact?.target, "mailto:partners@join1440.com");
  assert.equal(signed.brands[0].contact?.source, "https://join1440.com/contact");
  assert.equal((await sponsorNetwork({ q: "BetterHelp" }, session)).brands[0].contact, undefined);
  await signOut(session);
  assert.equal((await sponsorNetwork(filters, session)).brands[0].contact, undefined);
});

test("the Adulting blog covers the full catalog and keeps distinct article paths with playable citations", async () => {
  const blog = await readBlog(ADULTING_DEMO_SLUG);
  assert.ok(blog);
  assert.equal(blog.articles.length, 36);
  assert.equal(new Set(blog.articles.map(({ path }) => path)).size, blog.articles.length);
  const cited = new Set<string>();
  for (const post of blog.articles) {
    assert.ok(articleCopy.safeParse(post).success);
    assert.ok(post.sources.length);
    for (const episode of post.sources) {
      cited.add(episode.id);
      assert.match(episode.url, /^https:\/\//);
      assert.match(episode.audio, /^https:\/\//);
      assert.ok(episode.passage?.label);
      assert.ok(Number.isInteger(episode.passage.start) && episode.passage.start >= 0);
    }
  }
  assert.deepEqual(cited, new Set(demoShow(ADULTING_DEMO_SLUG).episodes.map(({ id }) => id)));
  assert.equal(await readBlog("the-good-signal"), null);
});

test("the editor and writer share a bounded snapshot of episode notes and separated transcript passages", async () => {
  const episode = demoShow(ADULTING_DEMO_SLUG).episodes[0];
  assert.equal(await articleEvidence(episode), episode.summary.trim().slice(0, 5500));
  const transcript = ["INTRO", "MIDDLE", "LAST"].map((name) => ({ text: (name + " ").repeat(2000) }));
  const snapshot = await articleEvidence({ ...episode, transcript, transcriptSource: "audio" });
  assert.ok(snapshot.startsWith(episode.summary.trim().slice(0, 5500)));
  for (const [i, word] of ["INTRO", "MIDDLE", "LAST"].entries()) {
    assert.ok(snapshot.includes("Passage " + (i + 1) + " (machine transcript)\n" + word));
  }
  assert.ok(snapshot.length < episode.summary.length + 12_200);
});

test("only published owner drafts appear on the blog and in the sitemap, at a stable URL", async () => {
  const post = (await readBlog(ADULTING_DEMO_SLUG))!.articles[0];
  const copy = articleCopy.parse(post);
  const episode = { ...post.sources[0], published: "", summary: "Episode notes" };
  await (await db()).query("UPDATE etchd_shows SET feed=$2 WHERE slug=$1", [slug, JSON.stringify({ ...feed, episodes: [episode] })]);
  await assert.rejects(createArticleDraft(slug, "another@example.org", episode, copy));
  const { path, revision } = await createArticleDraft(slug, owner, episode, copy);
  await assert.rejects(createArticleDraft(slug, owner, episode, copy));
  assert.equal(await hasArticles(slug), false);
  assert.equal(await readBlog(slug), null);
  assert.equal((await blogPaths()).some((row) => row.slug === slug), false);
  const edited = { ...copy, title: "Reviewed by the owner" };
  const saved = await saveArticle(slug, path, edited, false, revision);
  for (const publish of [false, true]) {
    await assert.rejects(saveArticle(slug, path, copy, publish, revision), /article changed/);
  }
  const live = await saveArticle(slug, path, edited, true, saved.revision);
  assert.equal(live.path, path);
  assert.equal((await readBlog(slug))!.articles[0].title, edited.title);
  assert.equal(await hasArticles(slug), true);
  assert.ok((await blogPaths()).some((row) => row.slug === slug && row.path === path));
  await assert.rejects(saveArticle(slug, path, copy, true, live.revision));
  await (await db()).query("UPDATE etchd_articles SET published=NULL WHERE slug=$1", [slug]);
  assert.equal(await readBlog(slug), null);
  assert.equal((await saveArticle(slug, path, edited, true, live.revision)).path, path);
});

test("parses RSS metadata, feed ownership, episode identity and linked transcripts", () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel>
    <title>Coffee &amp; Sound</title><description><![CDATA[<p>We talk audio.</p><a href="https://open.spotify.com/show/a1">Spotify</a>]]></description>
    <itunes:image href="https://audio.example.org/cover.jpg"/><itunes:owner><itunes:email>HOST@example.org</itunes:email></itunes:owner>
    <item><title>Welcome</title><pubDate>Thu, 26 Nov 2026 13:00:00 +0000</pubDate><guid>episode-1</guid>
    <enclosure url="https://audio.example.org/welcome.mp3" /><podcast:transcript url="https://audio.example.org/welcome.vtt" type="text/vtt" /></item>
    </channel></rss>`;
  const result = parseFeed(rss, "https://audio.example.org/feed.xml");
  assert.equal(result.ownerEmail, owner);
  assert.equal(result.feed.title, "Coffee & Sound");
  assert.equal(result.feed.artwork, "https://audio.example.org/cover.jpg");
  assert.equal(result.feed.spotify, "https://open.spotify.com/show/a1");
  assert.deepEqual(result.feed.days, [4]);
  assert.equal(result.feed.episodes[0].transcriptKind, "text/vtt");
  assert.throws(() => parseFeed("<!DOCTYPE rss><rss></rss>", "https://example.org"), /valid podcast RSS/);
  assert.deepEqual(parseTranscript("WEBVTT\n\n00:00:10.500 --> 00:00:12.000\nHello podcast!\n", "text/vtt"), [{ start: 10.5, end: 12, text: "Hello podcast!" }]);
});

test("rejects downloads to non-public hosts", async () => {
  await assert.rejects(downloadPublic("http://localhost/", 100), /publicly hosted/);
});

test("keeps episodes with distinct enclosures when they share a page and omit GUIDs", () => {
  const url = "https://publisher.example.org/";
  const { feed } = parseFeed(`<rss><channel><title>Shared page</title>
    <item><title>Same title</title><link>/episodes</link><enclosure url="/first.mp3" /></item>
    <item><title>Same title</title><link>/episodes</link><enclosure url="/second.mp3" /></item>
    </channel></rss>`, url);
  assert.deepEqual(feed.episodes.map(({ audio }) => audio), [url + "first.mp3", url + "second.mp3"]);
});

test("keeps episodes with distinct pages when they share audio and omit GUIDs", () => {
  const url = "https://publisher.example.org/";
  const { feed } = parseFeed(`<rss><channel><title>Shared audio</title>
    <item><title>Same title</title><link>/first</link><enclosure url="/episodes.mp3" /></item>
    <item><title>Same title</title><link>/second</link><enclosure url="/episodes.mp3" /></item>
    </channel></rss>`, url);
  assert.deepEqual(feed.episodes.map((episode) => episode.url), [url + "first", url + "second"]);
});

test("refresh replaces moved audio and reconciles previously imported fallback IDs", () => {
  const url = "https://publisher.example.org/";
  const episodeWith = (audio: string) => parseFeed(`<rss><channel><title>Audio migration</title>
    <item><title>Episode</title><link>/episode</link><enclosure url="${audio}" /></item>
    </channel></rss>`, url).feed.episodes[0];
  const oldAudio = episodeWith("/old.mp3");
  const previous = { ...oldAudio, transcript: [{ text: "Old audio transcript" }], transcriptSource: "audio" as const };
  const current = episodeWith("/new.mp3");
  const legacyId = createHash("sha256").update(previous.audio).digest("hex").slice(0, 24);
  for (const id of [previous.id, legacyId]) {
    assert.deepEqual(mergeEpisodes([{ ...previous, id }], [current]), [{ ...current, ...(id === current.id ? {} : { previousIds: [id] }) }]);
    assert.deepEqual(mergeEpisodes([{ ...previous, id }], [oldAudio]), [{ ...previous, ...(id === previous.id ? {} : { previousIds: [id] }) }]);
  }
});

test("archives distinct episodes even when a page is reused between feed snapshots", () => {
  const url = "https://publisher.example.org/";
  const rss = (items: string) => `<rss><channel><title>Shared page</title>${items}</channel></rss>`;
  const item = (title: string, audio: string) => `<item><title>${title}</title><link>/episodes</link><enclosure url="${audio}" /></item>`;
  const [oldEpisode] = parseFeed(rss(item("First", "/first.mp3")), url).feed.episodes;
  const fresh = parseFeed(rss(item("Second", "/second.mp3")), url).feed.episodes;
  const archived = { ...oldEpisode, transcript: [{ text: "Saved transcript" }], transcriptSource: "audio" as const };
  assert.deepEqual(mergeEpisodes([archived], fresh), [...fresh, archived]);
  const corrected = parseFeed(rss(item("First corrected", "/first.mp3") + item("Second", "/second.mp3")), url).feed.episodes;
  const merged = mergeEpisodes([archived, ...fresh], corrected);
  assert.deepEqual(merged.map(({ title }) => title), ["First corrected", "Second"]);
  assert.deepEqual(merged[0].transcript, archived.transcript);
});

test("RSS title corrections keep an article associated with its episode and preserve its permalink", async () => {
  const show = "article-refresh";
  const url = "https://example.org/article-refresh.xml";
  const rss = (title: string) => parseFeed(`<rss><channel><title>Publisher</title><item><title>${title}</title>
    <link>/episode</link><description>Episode notes</description><enclosure url="/episode.mp3"/></item></channel></rss>`, url);
  const original = rss("Speling");
  const corrected = rss("Spelling");
  const before = original.feed.episodes[0], after = corrected.feed.episodes[0];
  assert.notEqual(before.id, after.id);
  const sql = await db();
  await sql.query("INSERT INTO etchd_shows(slug,rss_url,feed,feed_email,settings,owner_email) VALUES ($1,$2,$3,$4,$5,$4)",
    [show, url, JSON.stringify(original.feed), owner, JSON.stringify({ ...settings, published: false })]);
  const copy = articleCopy.parse((await readBlog(ADULTING_DEMO_SLUG))!.articles[0]);
  const draft = await createArticleDraft(show, owner, before, copy);
  await refreshFeed(show, owner, async () => ({ ...corrected, url }));
  await assert.rejects(createArticleDraft(show, owner, before, copy), /episode changed/);
  await assert.rejects(createArticleDraft(show, owner, after, copy), /already exists/);
  const edits = { ...copy, title: "Edited while RSS was syncing" };
  const saved = await saveArticle(show, draft.path, edits, false, draft.revision);
  assert.equal((await saveArticle(show, draft.path, edits, true, saved.revision)).path, draft.path);
  assert.equal((await readBlog(show))!.articles[0].title, edits.title);
  assert.equal((await readBlog(show))!.articles[0].sources[0].id, after.id);
});

test("articles stay with their release when a feed reuses both the page and audio URL", async () => {
  const show = "reused-release-url";
  const url = "https://example.org/latest.xml";
  const release = (title: string, date: string) => parseFeed(`<rss><channel><title>Daily</title><item>
    <title>${title}</title><link>/latest</link><pubDate>${date}</pubDate>
    <enclosure url="/latest.mp3"/></item></channel></rss>`, url);
  const first = release("Monday markets", "2026-11-23");
  const second = release("Tuesday tech", "2026-11-24");
  const sql = await db();
  await sql.query("INSERT INTO etchd_shows(slug,rss_url,feed,feed_email,settings,owner_email) VALUES ($1,$2,$3,$4,$5,$4)",
    [show, url, JSON.stringify(first.feed), owner, JSON.stringify({ ...settings, published: false })]);
  const copy = articleCopy.parse((await readBlog(ADULTING_DEMO_SLUG))!.articles[0]);
  const original = first.feed.episodes[0];
  const draft = await createArticleDraft(show, owner, original, copy);
  await saveArticle(show, draft.path, copy, true, draft.revision);
  await refreshFeed(show, owner, async () => ({ ...second, url }));
  const [citation] = (await readBlog(show))!.articles[0].sources;
  assert.equal(citation.id, original.id);
  assert.equal(citation.title, original.title);
  const next = await createArticleDraft(show, owner, second.feed.episodes[0], copy);
  assert.notEqual(next.path, draft.path);
});

test("discovers and parses standard SubRip transcripts with timestamps", () => {
  const url = "https://publisher.example.org/";
  const { feed } = parseFeed(`<rss xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel>
    <title>Captions</title><item><title>Episode</title>
    <podcast:transcript url="/captions.srt" type="application/x-subrip" />
    </item></channel></rss>`, url);
  const [episode] = feed.episodes;
  assert.equal(episode.transcriptUrl, url + "captions.srt");
  assert.deepEqual(parseTranscript("1\n00:00:03,500 --> 00:00:04,000\nHello podcast!\n", episode.transcriptKind!),
    [{ start: 3.5, end: 4, text: "Hello podcast!" }]);
});

test("blog citations follow RSS audio and publisher moves while retaining the reviewed copy", async () => {
  const show = "article-audio-move";
  const url = "https://publisher.example.org/audio.xml";
  const rss = (link: string, audio: string) => parseFeed(`<rss><channel><title>Publisher</title>
    <item><guid>stable-guid</guid><title>An episode</title><link>${link}</link><enclosure url="${audio}"/></item></channel></rss>`, url);
  const original = rss("/original", "/old.mp3");
  const moved = rss("/new", "/stream.m3u8");
  const direct = rss("/current", "/current.mp3");
  const episode = original.feed.episodes[0];
  const copy = articleCopy.parse((await readBlog(ADULTING_DEMO_SLUG))!.articles[0]);
  const sql = await db();
  await sql.query("INSERT INTO etchd_shows(slug,rss_url,feed,feed_email,settings,owner_email) VALUES ($1,$2,$3,$4,$5,$4)",
    [show, url, JSON.stringify(original.feed), owner, JSON.stringify({ ...settings, published: false })]);
  // The writer can finish after an RSS refresh that kept the GUID.
  await refreshFeed(show, owner, async () => ({ ...moved, url }));
  const draft = await createArticleDraft(show, owner, episode, copy);
  await saveArticle(show, draft.path, copy, true, draft.revision);
  const source = (await readBlog(show))!.articles[0].sources[0];
  assert.equal(source.audioKind, "hls");
  assert.equal(source.audio, "https://publisher.example.org/stream.m3u8");
  await refreshFeed(show, owner, async () => ({ ...direct, url }));
  const article = (await readBlog(show))!.articles[0];
  assert.equal(article.path, draft.path);
  assert.equal(article.title, copy.title);
  assert.deepEqual(article.sources, [{ id: episode.id, title: episode.title,
    audio: "https://publisher.example.org/current.mp3", url: "https://publisher.example.org/current" }]);
});

test("uses audio enclosures before other enclosure types and imports publisher categories", () => {
  const { feed } = parseFeed(`<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
    <title>Listening</title><itunes:category text="Education"><itunes:category text="Self-Improvement"/></itunes:category>
    <item><title>First episode</title><enclosure url="/art.png" type="image/png"/>
    <enclosure url="/episode.mp3" type="audio/mpeg"/></item>
    <item><title>Artwork only</title><enclosure url="/image" type="image/png"/><enclosure url="/fallback.webp?width=600"/></item>
    <item><title>Untyped audio</title><enclosure url="/audio-without-extension"/></item>
    <item><title>HLS audio</title><enclosure url="/stream.m3u8" type="application/vnd.apple.mpegurl"/></item></channel></rss>`, "https://publisher.example.org/rss");
  assert.deepEqual(feed.categories, ["Education", "Self-Improvement"]);
  assert.equal(feed.episodes[0].audio, "https://publisher.example.org/episode.mp3");
  assert.equal(feed.episodes[1].audio, "");
  assert.equal(feed.episodes[2].audio, "https://publisher.example.org/audio-without-extension");
  assert.equal(feed.episodes[3].audio, "https://publisher.example.org/stream.m3u8");
  assert.equal(feed.episodes[3].audioKind, "hls");
});

test("prefers a direct enclosure over HLS to preserve transcripts on sync", () => {
  const xml = (streams: string) => `<rss><channel><title>Publisher</title><item><title>Episode</title><guid>1</guid>
    ${streams}<enclosure url="/episode.mp3"/></item></channel></rss>`;
  const previous = parseFeed(xml(""), "https://publisher.example.org/rss").feed.episodes[0];
  const transcript = [{ text: "This transcript has been saved." }];
  const current = parseFeed(xml('<enclosure url="/playlist" type="application/vnd.apple.mpegurl"/>'), "https://publisher.example.org/rss").feed.episodes;
  assert.equal(current[0].audio, previous.audio);
  assert.deepEqual(mergeEpisodes([{ ...previous, transcript }], current)[0].transcript, transcript);
});

test("does not treat playlist names in URL parameters as HLS audio", () => {
  const { feed } = parseFeed(`<rss><channel><title>Publisher</title><item><title>Episode</title>
    <enclosure url="/episode.mp3?next=stream.m3u8" type="audio/mpeg" /></item></channel></rss>`, "https://publisher.example.org/rss");
  assert.equal(feed.episodes[0].audioKind, undefined);
});

test("searches and pages the catalog while returning only public listening fields", () => {
  const sample = demoShow(ADULTING_DEMO_SLUG);
  const first = episodePage(sample.episodes);
  assert.equal(first.total, 30);
  assert.equal(first.nextOffset, 24);
  const second = episodePage(sample.episodes, "", first.nextOffset!);
  assert.equal(second.episodes.length, 6);
  const last = sample.episodes.at(-1)!;
  assert.equal(second.episodes.at(-1)?.audio, last.audio);
  assert.equal(second.nextOffset, null);
  const match = episodePage([{ ...last, transcriptUrl: "https://example.org/transcript", transcript: [{ text: "Example" }] }], last.title);
  assert.deepEqual(Object.keys(match.episodes[0]).sort(), ["audio", "id", "published", "summary", "title", "url"]);
});

test("uses stable graph nodes and publisher evidence without exposing private storefront data", () => {
  const sample = demoShow(ADULTING_DEMO_SLUG);
  const first = podcastGraph(sample, 20, 0, sample.sampleRss);
  const next = podcastGraph(sample, 20, first.nextOffset!, sample.sampleRss);
  assert.equal(first.totalEpisodes, 30);
  assert.equal(next.nextOffset, null);
  assert.equal(first.nodes.filter(({ kind }) => kind === "episode").length, 20);
  assert.deepEqual(first.nodes.filter(({ kind }) => kind === "category"), next.nodes.filter(({ kind }) => kind === "category"));
  assert(first.edges.some(({ evidence }) => evidence.source === "RSS category" && evidence.text === "Education"));
  assert([...first.edges, ...next.edges].some(({ target, evidence }) => target === "topic:real-estate" && /real estate/i.test(evidence.text)));
  assert(!JSON.stringify(first).includes("Host-read mid-roll"));
});

test("graphs RSS person credits and explicit guest notes across episode pages", () => {
  const rss = "https://publisher.example.org/rss";
  const { feed } = parseFeed(`<rss xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel>
    <title>Publisher</title>
    <podcast:person>Alex Miller</podcast:person>
    <item><title>Newest episode</title><guid>first</guid><link>/first</link>
      <description><![CDATA[<p>Guest: Jordan Lee</p><p>Guest: Jackie Fox</p><p>Thanks to Taylor for listening.</p>]]></description>
      <podcast:person role="guest" href="/people/jordan">Jordan Lee</podcast:person>
    </item>
    <item><title>Earlier episode</title><guid>second</guid><link>/second</link>
      <description><![CDATA[<p>We discuss Sam Jones's latest book.</p><p>Guest: JORDAN LEE</p>]]></description>
    </item>
    </channel></rss>`, rss);
  const show = { ...feed, slug: "publisher" };
  const first = podcastGraph(show, 1, 0, rss);
  const next = podcastGraph(show, 1, first.nextOffset!, rss);
  const credit = first.edges.find((edge) => edge.role === "guest")!;
  assert.deepEqual(credit.evidence, { source: "RSS person", method: "publisher", text: "Jordan Lee", url: "https://publisher.example.org/first" });
  assert.equal(first.nodes.find((node) => node.id === credit.target)?.url, "https://publisher.example.org/people/jordan");
  assert.deepEqual(first.edges.filter(({ role }) => role === "guest").map(({ evidence }) => evidence.text), ["Jordan Lee", "Guest: Jackie Fox"]);
  assert(next.edges.some(({ target, role, evidence }) => target === credit.target && role === "guest" &&
    evidence.source === "Show notes" && evidence.text === "Guest: JORDAN LEE" && evidence.url === "https://publisher.example.org/second"));
  assert(first.edges.some(({ type, source, role, evidence }) =>
    type === "credits" && source === "podcast:publisher" && role === "host" && evidence.url === rss));
  assert.equal(first.edges.filter(({ role }) => role === "host").length, 1);
  assert(next.edges.some(({ role, evidence }) => role === "host" && evidence.method === "publisher-default" && evidence.url === rss));
  assert.equal(next.nextOffset, null);
  assert.deepEqual(next.nodes.filter(({ kind }) => kind === "person").map(({ label }) => label), ["Alex Miller", "JORDAN LEE"]);
});

test("preserves a stable named season across pages and distinguishes inferred topic evidence", () => {
  const { feed } = parseFeed(`<rss xmlns:podcast="https://podcastindex.org/namespace/1.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel><title>Publisher</title>
      <item><title>Real estate</title><guid>first</guid><enclosure url="/first.mp3" type="audio/mpeg"/>
      <podcast:season name="On location">2</podcast:season><itunes:season>3</itunes:season></item>
      <item><title>Budgeting</title><guid>second</guid><itunes:season>2</itunes:season></item>
      <item><title>Bonus</title><guid>third</guid><podcast:season>invalid</podcast:season></item>
    </channel></rss>`, "https://publisher.example.org/rss");
  const show = { ...feed, slug: "publisher" };
  const first = podcastGraph(show, 1, 0, "https://publisher.example.org/rss");
  const next = podcastGraph(show, 2, first.nextOffset!);
  const season = { id: "podcast:publisher:season:2", label: "On location", kind: "season" };
  assert.deepEqual(first.nodes.find(({ kind }) => kind === "season"), season);
  assert.deepEqual(next.nodes.find(({ kind }) => kind === "season"), season);
  assert.equal(next.edges.filter(({ type }) => type === "part_of_season").length, 1);
  assert(first.edges.some(({ type, evidence }) => type === "mentions_topic" && evidence.method === "keyword"));
  assert(first.edges.some(({ type, target, evidence }) => type === "part_of_season" &&
    target === season.id && evidence.method === "publisher" && evidence.url === "https://publisher.example.org/rss"));
});

test("resolves season namespaces by scope and prefers Podcasting 2.0", () => {
  const { feed } = parseFeed(`<rss xmlns:p="https://podcastindex.org/namespace/1.0" xmlns:podcast="urn:unrelated"
    xmlns:legacy="https://github.com/Podcastindex-org/podcast-namespace/blob/main/docs/1.0.md">
    <channel xmlns:apple="http://www.itunes.com/dtds/podcast-1.0.dtd"><title>Publisher</title>
      <item><title>Both</title><apple:season>3</apple:season><p:season name="On location">2</p:season></item>
      <item xmlns:p="urn:unrelated"><title>Apple</title><p:season>4</p:season><apple:season>2</apple:season></item>
      <item><title>Other</title><podcast:season>4</podcast:season></item>
      <item><title>Local</title><season xmlns="https://podcastindex.org/namespace/1.0">5</season></item>
      <item><title>Alias</title><apple:season>3</apple:season><legacy:season name="The road">6</legacy:season></item>
    </channel></rss>`, "https://publisher.example.org/rss");
  assert.deepEqual(feed.episodes.map(({ season }) => [season?.number, season?.label]), [
    [2, "On location"], [2, undefined], [undefined, undefined], [5, undefined], [6, "The road"],
  ]);
});

test("links the same Adulting guest to earlier and later episodes with playable sources", () => {
  const show = demoShow(ADULTING_DEMO_SLUG);
  const graph = podcastGraph(show, show.episodes.length, 0, show.sampleRss);
  const guest = graph.nodes.find(({ kind, label }) => kind === "person" && label === "Kayla Sloan")!;
  const credits = graph.edges.filter(({ type, target }) => type === "credits" && target === guest.id);
  assert.equal(credits.length, 2);
  for (const { source, evidence } of credits) {
    const node = graph.nodes.find(({ id }) => id === source)!;
    const episode = show.episodes.find(({ id }) => id === node.episodeId)!;
    assert.equal(evidence.source, "Show notes");
    assert(episode.summary.includes(evidence.text));
    assert.equal(evidence.url, episode.url);
    assert.equal(node.audio, episode.audio);
    assert(node.audio);
  }
  const host = graph.nodes.find(({ kind, label }) => kind === "person" && label === "Jadah Quick")!;
  const appearances = graph.edges.filter(({ target, role, source }) =>
    target === host.id && role === "host" && source.includes(":episode:"));
  assert.equal(appearances.length, 3);
  assert(appearances.every(({ evidence }) => show.episodes.some(({ url, summary }) =>
    url === evidence.url && summary.includes(evidence.text))));
});

test("uses source-owned clip timing and refuses invented chat citation IDs", async () => {
  const question = { role: "user", content: "How can I make a creative habit stick?" } as const;
  const evidence = await podcastEvidence(demoShow(), [question]);
  const clip = evidence.find(({ clip }) => clip);
  assert.deepEqual(clip?.clip, { start: 5, end: 9.25 });
  assert.equal(clip?.episode.audio, "/podcast-art/good-signal-listening-demo.mp3");
  assert(clip);
  assert.equal(resolvePodcastReply({ answer: "Fabricated", citation_ids: ["source-666"] }, evidence), null);
  const unanswered = resolvePodcastReply({ answer: "The sources don’t say.", citation_ids: [] }, evidence);
  assert.match(unanswered!.text, /doesn’t answer that question/);
  assert.deepEqual(unanswered!.citations, []);
  assert.deepEqual(resolvePodcastReply({ answer: "Start small.", citation_ids: [clip.id], start: 999 }, evidence)?.citations, [clip]);
  const notes = await podcastEvidence(demoShow(ADULTING_DEMO_SLUG), [{ role: "user", content: "What episodes cover investing in real estate?" }]);
  assert(notes.length > 0 && notes.every(({ source, clip }) => source === "RSS show notes" && !clip));
});

test("retrieves two-letter topics as whole words", async () => {
  const sample = demoShow();
  const [relevant, unrelated] = sample.episodes;
  const evidence = await podcastEvidence({ ...sample, episodes: [
    { ...relevant, title: "AI in podcasting", summary: "How AI changes podcasting", transcript: [{ text: "AI tools can improve audio." }] },
    { ...unrelated, title: "Daily habits", summary: "Daily routines", transcript: [{ text: "A detail they said often." }] },
  ] }, [{ role: "user", content: "What has the show said about AI?" }]);
  assert(evidence.some(({ source }) => source === "publisher transcript"));
  assert(evidence.every(({ episode }) => episode.id === relevant.id));
  const japanese = { episodes: [{ ...relevant, title: "不動産投資", transcript: [{ text: "不動産投資を学ぶ" }] }] };
  assert.equal(searchEpisodes(japanese, "投資", 1).length, 1);
  assert.equal((await searchQuotes(japanese, "投資", 1)).length, 1);
});

test("includes matching content late in a long episode note", async () => {
  const sample = demoShow();
  const episode = { ...sample.episodes[0], summary: "Introduction. ".repeat(200) + "We discuss how geothermal wells transfer heat." };
  const [citation] = await podcastEvidence({ title: sample.title, episodes: [episode] },
    [{ role: "user", content: "What did they say about geothermal wells?" }]);
  assert.match(citation.excerpt, /geothermal wells transfer heat/);
});

test("uses the previous topic for a short chat follow-up", async () => {
  const evidence = await podcastEvidence(demoShow(), [
    { role: "user", content: "What did they say about momentum?" },
    { role: "assistant", content: "Momentum comes from finishing small things." },
    { role: "user", content: "OK, why?" },
  ]);
  assert(evidence.some(({ excerpt }) => /Momentum comes from finishing small things/.test(excerpt)));
});

test("matches real source quotes and episode metadata", async () => {
  const show = demoShow();
  assert.equal(searchEpisodes(show, "momentum", 1)[0].title, "What founders get wrong about momentum");
  const [found] = await searchQuotes(show, "doing interesting work", 1);
  assert.equal(found.timestamp_seconds, 754);
  assert.match(found.text, /doing interesting work/);
  assert.equal(found.source, "publisher transcript");
});

test("discovers the Adulting Is Ghetto sample and keeps live listings to published shows", async () => {
  const result = await discoverPodcasts("adulting is ghetto", 5);
  assert.deepEqual(result.podcasts.map(({ slug }) => slug), [ADULTING_DEMO_SLUG]);
  assert.equal(result.podcasts[0].demo, true);
  const sample = await directoryShow(result.podcasts[0].slug);
  assert(sample);
  const [episode] = searchEpisodes(sample, "investing into real estate", 1);
  assert.match(episode.title, /Investing into Real Estate/);
  assert.match(episode.audio_url, /^https:\/\/anchor\.fm\//);
  const dates = sample.dates["demo-pre"].slice(0, 1);
  assert.equal((await holdDates(sample.slug, "demo-pre", dates)).id, "");
  assert.deepEqual(await startCheckout(new Request("http://localhost:3000"), sample.slug, undefined, "demo-pre", dates, brief), { demo: true });

  const firstPage = await discoverPodcasts("", 1);
  assert.equal(firstPage.next_offset, 1);
  const afterDemos = await discoverPodcasts("", 1, 2);
  assert.deepEqual(afterDemos.podcasts.map(({ slug }) => slug), [slug]);
  assert(await directoryShow(slug));
  const sql = await db();
  for (const [hiddenSlug, title, email, published] of [
    ["directory-unclaimed", "Unlisted unclaimed", null, true],
    ["directory-unpublished", "Unlisted unpublished", owner, false],
  ] as const) {
    await sql.query("INSERT INTO etchd_shows (slug,rss_url,feed,feed_email,settings,owner_email) VALUES ($1,$2,$3,'',$4,$5)",
      [hiddenSlug, "https://example.org/" + hiddenSlug, JSON.stringify({ ...feed, title }), JSON.stringify({ ...settings, published }), email]);
    assert.equal(await directoryShow(hiddenSlug), null);
  }
  assert.deepEqual((await discoverPodcasts("unlisted", 5)).podcasts, []);
});

test("returns published MCP package prices before payments are enabled", async () => {
  const response = await callDirectoryMcp(new Request("http://localhost/api/podcasts/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "get_sponsorship_slots", arguments: { slug } },
    }),
  }));
  assert.equal(response.status, 200);
  const message = await response.json();
  assert.deepEqual(JSON.parse(message.result.content[0].text).packages, [
    { id: "mid", title: "Mid-roll", placement: "Mid-roll", price_cents: 15000, currency: "usd", dates: [] },
  ]);
});

test("applies Free and Pro fees and estimates optional processing", () => {
  assert.deepEqual(bookingTotals(15000, 2, false, false), { total: 30000, fee: 1200, processing: 0 });
  assert.deepEqual(bookingTotals(15000, 2, true, false), { total: 30000, fee: 0, processing: 0 });
  assert.equal(bookingTotals(15000, 2, false, true).processing, 927);
});

test("keeps blackout dates and held inventory out of availability", () => {
  const [blackout, held, available] = scheduledDates([4], []);
  const open = openDates({ ...settings, blackout: [blackout] }, [{ package_id: "mid", dates: [held] }]);
  assert(!open.mid.includes(blackout));
  assert(!open.mid.includes(held));
  assert(open.mid.includes(available));
});

test("serializes competing holds and records a paid booking only once", async () => {
  const [date, second] = scheduledDates([4], []);
  const results = await Promise.allSettled([
    reserveBooking(slug, "mid", [date, second], brief),
    reserveBooking(slug, "mid", [date], brief),
  ]);
  const wins = results.filter((entry) => entry.status === "fulfilled");
  assert.equal(wins.length, 1);
  assert.equal(results.filter((entry) => entry.status === "rejected").length, 1);
  const { row } = wins[0].value;
  const session = { id: "cs_example", metadata: { etchd_booking: row.id }, amount_total: row.total,
    currency: "usd", payment_status: "paid", payment_intent: "pi_example" } satisfies Parameters<typeof recordCheckout>[0];
  await recordCheckout(session, "acct_other", "paid");
  assert.equal((await showBookings(slug)).length, 0);
  await Promise.all([recordCheckout(session, "acct_example", "paid"), recordCheckout(session, "acct_example", "paid")]);
  const [booking] = await showBookings(slug);
  assert.equal(booking.script, brief.script);
  assert.equal(booking.status, "paid");
  await markAired(slug, owner, row.id, "https://example.org/new-episode");
  assert.equal((await showBookings(slug))[0].status, "aired");
  const mail = await (await db()).query<{ id: string }>("SELECT id FROM etchd_mail WHERE id LIKE $1", [row.id + "%"]);
  assert.equal(mail.length, 3);
});

test("magic links are single-use and sessions can be revoked", async () => {
  const request = new Request("http://localhost:3000");
  const result = await startLogin(request, owner, undefined, false, slug);
  const preview = new URL(result.preview!, request.url);
  assert.equal(preview.searchParams.get("show"), slug);
  const token = preview.searchParams.get("token")!;
  const confirmation = await consumeLogin(token);
  assert.equal(await sessionEmail(confirmation.session), owner);
  await assert.rejects(consumeLogin(token), /invalid or expired/);
  await signOut(confirmation.session);
  assert.equal(await sessionEmail(confirmation.session), null);
});

test("releases inventory and skips confirmations if a refund arrives before the payment event", async () => {
  const date = scheduledDates([4], []).at(-2)!;
  const { row } = await reserveBooking(slug, "mid", [date], brief);
  const intent = "pi_refunded_first";
  const session = { id: "cs_refunded_first", metadata: { etchd_booking: row.id }, amount_total: row.total,
    currency: "usd", payment_status: "paid", payment_intent: intent } satisfies Parameters<typeof recordCheckout>[0];
  await recordRefund({ refunded: true, payment_intent: intent }, "acct_example");
  await recordCheckout(session, "acct_example", "paid");
  assert.equal((await showBookings(slug)).find(({ id }) => id === row.id)?.status, "refunded");
  assert.deepEqual(await (await db()).query("SELECT id FROM etchd_mail WHERE id LIKE $1", [row.id + "%"]), []);
  const replacement = await reserveBooking(slug, "mid", [date]);
  await releaseDates(slug, replacement.row.id);
});

test("claim links use the RSS owner at issuance and at confirmation", async () => {
  const claimSlug = "unclaimed-feed";
  const url = "https://publisher.example.org/rss";
  const sql = await db();
  await sql.query("INSERT INTO etchd_shows (slug,rss_url,feed,feed_email,settings) VALUES ($1,$2,$3,'',$4)",
    [claimSlug, url, JSON.stringify(feed), JSON.stringify(settings)]);
  const request = new Request("http://localhost:3000");
  const readFeed = (ownerEmail: string) => async () => ({ ownerEmail, url, feed, rawDescription: "" });
  const former = await startClaim(request, claimSlug, false, readFeed("former@example.org"));
  const raw = (preview: string) => new URL(preview, request.url).searchParams.get("token")!;
  const newOwner = "current@example.org";
  await assert.rejects(consumeLogin(raw(former.preview!), readFeed(newOwner)), /no longer matches/);
  const current = await startClaim(request, claimSlug, false, readFeed(newOwner));
  const confirmed = await consumeLogin(raw(current.preview!), readFeed(newOwner));
  assert.equal(confirmed.slug, claimSlug);
  assert.equal(await sessionEmail(confirmed.session), newOwner);
});

test("reserves inventory before the brief, releases abandoned dates, and protects submitted briefs", async () => {
  const date = scheduledDates([4], []).at(-1)!;
  const first = await reserveBooking(slug, "mid", [date]);
  await assert.rejects(reserveBooking(slug, "mid", [date]), /no longer available/);
  await releaseDates(slug, first.row.id);
  await assert.rejects(attachBrief(slug, first.row.id, brief), /hold expired/);
  const second = await reserveBooking(slug, "mid", [date]);
  assert.equal((await attachBrief(slug, second.row.id, brief)).script, brief.script);
  await assert.rejects(attachBrief(slug, second.row.id, { ...brief, script: "Changed" }), /already started/);
  await releaseDates(slug, second.row.id);
  await assert.rejects(reserveBooking(slug, "mid", [date]), /no longer available/);
});

test("keeps a paid booking visible behind a full page of newer fulfilled bookings", async () => {
  const date = scheduledDates([4], []).at(-3)!;
  const { row } = await reserveBooking(slug, "mid", [date], brief);
  const sql = await db();
  await sql.query("UPDATE etchd_bookings SET status = 'paid', created_at = now() - interval '1 day' WHERE id = $1", [row.id]);
  await sql.query(`
    INSERT INTO etchd_bookings
      (id,slug,package_id,package_title,dates,brand,email,script,cta,notes,total,fee,processing,owner_email,stripe_account,status,expires_at)
    SELECT 'fulfilled-' || n,slug,package_id,package_title,dates,brand,email,script,cta,notes,total,fee,processing,owner_email,stripe_account,'aired',expires_at
    FROM etchd_bookings CROSS JOIN generate_series(1, 201) AS n WHERE id = $1
  `, [row.id]);
  const bookings = await showBookings(slug);
  assert.equal(bookings.filter(({ status }) => status !== "paid").length, 200);
  assert.equal(bookings.find(({ id }) => id === row.id)?.status, "paid");
});
