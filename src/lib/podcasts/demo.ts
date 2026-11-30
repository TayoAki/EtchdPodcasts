import adulting from "./adulting-sample.json";
import { adultingGuests, adultingHostCredits } from "./adulting-credits";
import { ADULTING_DEMO_SLUG, DEMO_SLUG, scheduledDates, type PublicShow } from "./types";

export function demoShow(slug = DEMO_SLUG): PublicShow {
  if (slug === ADULTING_DEMO_SLUG) {
    const dates = scheduledDates([0], []);
    return {
      ...adulting.feed, slug, sampleRss: adulting.rss, youtube: "https://www.youtube.com/@Adultingisghetto_/videos",
      people: [{ name: "Jadah Quick", role: "host", source: "Show notes", text: "host of Adulting Is Ghetto, Jadah Quick",
        evidenceUrl: adulting.feed.episodes.find(({ id }) => id === "c461d76a64d806af38c8adb5")?.url }],
      episodes: adulting.feed.episodes.map((episode) => ({
        ...episode,
        ...(/^SZN 2\b/i.test(episode.title) ? { season: { number: 2, source: "Episode title", text: "SZN 2" } } : {}),
        people: [
          ...(adultingHostCredits[episode.id] ? [{
            name: "Jadah Quick", role: "host", source: "Show notes" as const, text: adultingHostCredits[episode.id],
          }] : []),
          ...(adultingGuests[episode.id] ?? []).map((name) => ({
            name, role: "guest", source: "Show notes" as const,
            text: name === "Kayla Sloan" && episode.id === "5799776d0e1f69c7de9cbf20" ? "Kayla also known as AyoKaySlo" : name,
          })),
        ],
      })),
      demo: true, claimed: true, bookable: true, audience: "",
      packages: [
        { id: "demo-pre", title: "Pre-roll mention", description: "A short introduction to your brand at the start of the show.", placement: "Pre-roll", seconds: 30, price: 12500, slots: 1, active: true },
        { id: "demo-mid", title: "Host-read mid-roll", description: "A host-read spot during the episode, with a link in the show notes.", placement: "Mid-roll", seconds: 60, price: 25000, slots: 1, active: true },
      ],
      dates: { "demo-pre": dates, "demo-mid": dates },
    };
  }
  const dates = scheduledDates([2, 4], []);
  const episodes = [
    {
      title: "The quiet art of building in public", age: 4,
      summary: "Maya and her guest unpack trust, learning out loud, and the tiny habits behind a consistent creative practice.",
      transcript: [{ start: 754, text: "An audience is a side effect of doing interesting work in public, consistently." }],
    },
    {
      title: "What founders get wrong about momentum", age: 11,
      summary: "An honest conversation about creative momentum, useful constraints, and how to get a new project moving.",
      transcript: [{ start: 496, text: "Momentum comes from finishing small things, not from starting bigger things." }],
    },
    {
      title: "Making work people come back for", age: 18,
      summary: "A look at the creative rituals that help independent makers build a lasting relationship with their audience.",
      transcript: [{ start: 932, text: "Give people something they can use twice, and they'll remember where they found it." }],
    },
    {
      title: "Make a creative habit stick", age: 25,
      summary: "A short fictional audio demo about building a creative habit by starting with a small step.",
      audio: "/podcast-art/good-signal-listening-demo.mp3",
      transcript: [{ start: 5, end: 9.25, text: "A creative habit sticks when the next step is small enough to start today." }],
    },
  ];
  return {
    slug: DEMO_SLUG, title: "The Good Signal",
    description: "Maya Chen gets honest about great work with the founders, designers, and independent makers building it.",
    artwork: "/podcast-art/good-signal.webp", website: "", apple: "", spotify: "", days: [2, 4],
    demo: true, claimed: true, bookable: true,
    audience: "8,400 downloads per episode · Weekly interviews",
    packages: [
      { id: "demo-pre", title: "Pre-roll mention", description: "A warm introduction to your brand at the start of the show.", placement: "Pre-roll", seconds: 30, price: 12500, slots: 1, active: true },
      { id: "demo-mid", title: "Host-read mid-roll", description: "A conversational ad read by Maya, with a link in the show notes.", placement: "Mid-roll", seconds: 60, price: 25000, slots: 1, active: true },
      { id: "demo-bundle", title: "Podcast + newsletter", description: "A host-read spot and a featured placement in The Good Signal newsletter.", placement: "Bundle", seconds: 60, price: 35000, slots: 1, active: true },
    ],
    dates: { "demo-pre": dates, "demo-mid": dates.filter((_, index) => index % 5 !== 1), "demo-bundle": dates.filter((_, index) => index % 2 === 0) },
    episodes: episodes.map(({ age, ...episode }, index) => ({
      ...episode, id: `signal-${index + 1}`, published: new Date(Date.now() - age * 86_400_000).toISOString().slice(0, 10),
      url: "", audio: episode.audio ?? "", transcriptSource: "publisher",
    })),
  };
}
