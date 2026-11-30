# Podcast graph and ontology

The graph serves three questions. **Who appears on this show?** starts at a person and follows credited episodes. **What else should I listen to?** starts at an episode and follows shared people or topics. **What supports this relationship?** reads the connection source and opens the publisher page when a link is available.

## Model

| From | Relationship | To | Evidence |
| --- | --- | --- | --- |
| Podcast | `publishes` | Episode | RSS item title and link |
| Podcast | `classified_as` | Category | Publisher RSS category |
| Podcast or episode | `credits` | Person | Podcasting 2.0 person tag or an explicit credit in show notes |
| Episode | `part_of_season` | Season | Podcasting 2.0 or iTunes season tag, or an explicit season label in the demo's published title |
| Episode | `mentions_topic` | Topic | A bounded keyword match in the episode title or notes |

An edge carries the claim, its evidence excerpt, the evidence URL when available, and the derivation method. A `credits` edge also carries the credited role. A listener can distinguish individual publisher credits, show-level defaults, credited names in published notes, season labels, and keyword matches. A topic match indexes a phrase the publisher used. Editorial review is still needed before treating it as a substantive topic for an AEO article.

Podcasting 2.0 treats item-level person tags as a complete override of channel defaults. When an item has no person tags, the graph applies channel-level RSS credits and labels these edges as defaults. Explicit guest names in published notes can supplement RSS credits. A guest edge records the publisher's credit and makes no claim about who spoke a specific sentence. Exact speaker attribution and playback timestamps belong on a future transcript passage backed by timed source cues. [Podcasting 2.0 person](https://podcasting2.org/docs/podcast-namespace/tags/person) · [Podcasting 2.0 season](https://podcasting2.org/docs/podcast-namespace/tags/season)

The public graph is modeled as a property graph in application JSON. Schema.org offers useful mappings for future canonical pages and export. A show maps to `PodcastSeries`, an episode to `PodcastEpisode`, and a season to `CreativeWorkSeason`. A qualified credit can map to a `Role` when the enclosing property represents that person's contribution. W3C PROV-O's `wasDerivedFrom` informs source tracking. SKOS offers preferred and alternate labels and broader/narrower meaning for a future governed topic vocabulary. [Schema.org PodcastEpisode](https://schema.org/PodcastEpisode) · [Schema.org Role](https://schema.org/Role) · [PROV-O](https://www.w3.org/TR/prov-o/) · [SKOS](https://www.w3.org/TR/skos-reference/)

Person and season IDs are scoped to a show. A person currently groups matching normalized names, with a curated alias in the Adulting Is Ghetto sample. A general alias or cross-show person merge requires corroboration such as a publisher-asserted profile URL or an editorial decision. Namesakes in one show can currently resolve to the same node. Controlled topic IDs can already join across shows. A category is a publisher classification for a show and does not imply that each episode covers it.

## Interaction and scale

The map draws at most six real immediate neighbors of the selected node. Selecting a node moves the focus and reorients the view. Search and type filters operate over the full catalog. The adjacent list exposes each connection and its source using standard HTML controls, including connections omitted from the compact map. The related-episode list uses the distinct people and topics the episodes share. [Shneiderman, The Eyes Have It](https://www.cs.umd.edu/~ben/papers/Shneiderman1996eyes.pdf) · [W3C accessible complex images](https://www.w3.org/WAI/tutorials/images/complex/)

The bounded layout gives each focus state a predictable reading order. A force-directed layout becomes useful for exploratory tasks such as spotting communities across many shows. At that scale, test the tasks first and compare rendering and navigation with a dedicated engine such as Cytoscape.js. Keep the HTML connection list and visible source details. [Cytoscape.js](https://js.cytoscape.org/)

The storefront fetches the full public graph only when the Graph tab is open. MCP clients can retrieve catalog slices independently using `nextOffset`. Both views use the same relationship rules. If graph queries expand to multiple shows or many transcript passages, measure payload size, latency, and query patterns before introducing indexed server-side neighborhoods or a separate graph store.

To check the graph component with Impeccable locally, install the design skill in the repository and run its detector.

```sh
npx impeccable install -y --providers=devin --scope=project --no-hooks
npx impeccable detect src/components/PodcastGraph.tsx
```

## Next extensions

1. Persist stable, editor-confirmed person identities and redirects for merged aliases. Preserve alternate names and provenance for each identity assertion.
2. Add episode-to-chapter or episode-to-passage edges only when publisher chapters or timed transcripts provide explicit boundaries. Add speaker attribution when the source identifies the speaker. Retain context, start time, end time, and source when exposing a clip. [Podcasting 2.0 chapters](https://podcasting2.org/docs/podcast-namespace/tags/chapters)
3. Create a governed topic vocabulary with synonyms and parent topics. Use reviewed citations to promote a keyword match to a stronger editorial claim and link it from canonical episode or article pages.
4. If partners need RDF exchange, export a versioned JSON-LD vocabulary and validate the published relationship shapes with SHACL. [JSON-LD 1.1](https://www.w3.org/TR/json-ld11/) · [SHACL](https://www.w3.org/TR/shacl/)
