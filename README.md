# EtchdPodcasts

EtchdPodcasts turns a public podcast RSS feed into a sponsor storefront and a read-only, Streamable HTTP MCP server. A creator can import and claim a show, publish ad packages, and take prepaid sponsorship bookings. Sponsors can pick episode dates and send their script before going to Stripe Checkout.

## Run locally

Use Node 22 or later.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. **See an example** opens Adulting Is Ghetto with a playable 30-episode snapshot from [Jadah Quick’s podcast RSS feed](https://anchor.fm/s/a9237eb4/podcast/rss). Its packages and dates are for demonstration. The original feed can be imported separately and claimed by its owner. The Good Signal is a fictional sample with searchable quotes and a timed audio clip. Demo bookings collect no payment and store no brief. Local RSS previews persist in `.data/` using PGlite.

To try sign-in without email delivery, set `ETCHD_LOCAL_MAIL=1` in `.env.local`. The resulting page shows the sign-in link directly. Use this setting only for local development or a private preview. It is disabled when any Stripe key or PostgreSQL URL is configured.

Run `npm ci && npm run verify` on Node 22 to run the same typecheck, lint, tests and production build used by GitHub Actions. The command also works on a self-hosted machine or an external CI provider. An automated PR check requires a connected runner or CI integration.

## Deploy

1. Set the variables in `.env.example`. Point `ETCHD_DATABASE_URL` at a PostgreSQL database or Supabase direct/session-pooler connection with TLS and permissions to create the app tables. The app creates its schema on first database access. The web app uses a server-only database connection. Configure an HTTPS origin with `ETCHD_PUBLIC_URL`. Use a Node deployment with at least 180 seconds available for on-demand audio transcription.
2. Configure a verified Resend sender. Sign-in and shared claim links are sent to the verified address. When the feed omits an owner email, a signed-in host can add a challenge to its show description and then verify control.
3. Enable Stripe Connect and direct card payments for US accounts. New creators use Stripe-hosted Express onboarding through Accounts v2. Stripe collects its processing fees, and EtchdPodcasts collects its application fee on Free bookings. Create a recurring USD price of $19 per month and set its ID as `STRIPE_PRO_PRICE_ID`. Enable the Stripe Customer Portal and its subscription management features. Register both webhook destinations with separate signing secrets:

   | Scope | Webhook path | Events |
   | --- | --- | --- |
   | Connected accounts | `/api/podcasts/stripe/connect` | `account.updated`, `checkout.session.completed`, `checkout.session.expired`, `charge.refunded` |
   | Platform account | `/api/podcasts/stripe/billing` | `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` |

4. Run `GET /api/podcasts/maintenance` every minute with `Authorization: Bearer <ETCHD_CRON_SECRET>`. This worker closes expired Checkout sessions and sends queued receipts and reminders. The hold starts when a sponsor confirms selected dates and continues while they fill in their brief and pay. It lasts ten minutes, and inventory is released once Stripe confirms Checkout can no longer accept payment. Booking and reminder dates use UTC. Optional card processing is an estimate based on standard US domestic card pricing. Actual fees depend on the connected Stripe account and payment method.
5. Optionally supply `DEEPGRAM_API_KEY`. Pro creators can transcribe audio enclosures up to 95 MB individually from Studio. The original publisher continues to host the audio. Use **Sync RSS** to import new episodes.
6. To enable the operator importer, set `ETCHD_ADMIN_EMAILS`, `PODCAST_INDEX_KEY`, and `PODCAST_INDEX_SECRET`. Operators can search Podcast Index, create individual previews, and send a claim email to a feed's listed owner after reviewing the result.
7. Set a server-side `OPENROUTER_API_KEY` to enable generated podcast chat answers and article drafts. Chat sends the recent conversation and short excerpts from public episode notes and transcripts to OpenRouter. Studio’s Blog tab sends the episode title, notes, available transcript excerpts, and an optional reader question to plan, write, and edit a private draft. The owner can review the evidence alongside the draft, save edits, publish, and unpublish. Published articles appear at `/@<show-slug>/blog` and in the sitemap. Set `ETCHD_CHAT_MODEL` to override the default with a model that supports structured outputs. Without a key or during a provider error, chat shows matching source excerpts.

## Exercise Stripe in a sandbox

Use a separate database and a Stripe test secret key with Connect enabled. Set `ETCHD_PUBLIC_URL` to the origin where you open the app. Configure sign-in email for the test host, then claim an RSS feed you control, onboard a connected test account, and publish a package.

Use Stripe CLI to forward the test events to local routes, or create the same two webhook destinations in Stripe Workbench for a deployed sandbox.

```sh
stripe listen --forward-to localhost:3000/api/podcasts/stripe/billing --forward-connect-to localhost:3000/api/podcasts/stripe/connect
```

For CLI forwarding, use the signing secret it prints for both local webhook variables. Reserve a date, submit a brief, and complete Checkout with a [Stripe test card](https://docs.stripe.com/testing). Check that the booking is paid in Studio and the date disappears from availability. The public sample storefronts use an in-app demonstration, so run the Stripe test against your claimed test storefront.

## Listen and search

Creators can open **Find sponsors** in Studio or visit `/podcasts/sponsors`. Each brand has a dated source review and links to documented placements. Anyone can filter by publication, topic, media format, category and contact type. Signing in reveals published business contacts and application links. Affiliate and general inquiries have distinct labels. A past placement does not establish an open buying brief.

The initial catalog is maintained in `src/lib/podcasts/sponsor-seed.json`. Update the source links and review date together. Database initialization imports the records into `etchd_sponsor_brands` and preserves newer dated records. Without a database the demo can display the public catalog.

The **Episodes** tab searches the full imported catalog and plays the publisher's RSS audio. The **AI chat** tab answers questions about an individual show and cites episode notes or transcript excerpts. Audio with a timed transcript can play from the matching passage and stops at the cue end when the transcript supplies one. Audio with notes alone plays from the beginning. To try a timed clip, ask [The Good Signal](/@the-good-signal?tab=ai) how to make a creative habit stick.

Choose **Save moment** while listening to capture the preceding 30 seconds, bounded by any active clip. In **My notes**, add or edit an annotation, replay a moment, delete it or export the show's notebook to Markdown. The export includes replay links with the episode and cue times. Notes live in this browser profile and can be cleared with its site data.

The original EtchdPodcasts terms and privacy notice appear at `/terms` and `/privacy`. Before a public launch, review them for the actual operator, jurisdiction, retention practices and service providers. Configure a monitored `ETCHD_LEGAL_EMAIL`, `ETCHD_LEGAL_OPERATOR` and the operator mailing address.

## Connect an AI assistant

Open **MCP directory** at `/podcasts/directory` to find sample storefronts and claimed shows whose owners have published them. Connect to `/api/podcasts/mcp` to use `discover_podcasts`, `search_episodes`, `get_podcast_graph`, and `get_sponsorship_slots` for listed shows. Set `ETCHD_PUBLIC_URL` on deployed instances so these tools return canonical connector and storefront URLs.

Use the MCP URL on the storefront’s **AI chat** tab. An example endpoint is `http://localhost:3000/api/podcasts/mcp/the-good-signal`. Claude, ChatGPT, and other MCP clients need to be able to reach the deployment URL and allow custom remote MCP connectors.

- `search_episodes` searches title and show notes, with optional transcribed-audio matches. An empty query lists recent episodes.
- `search_quotes` returns actual transcript excerpts, their source, and timestamps when available. It searches the published transcript in up to six RSS-linked candidates per request, plus available indexed transcripts. Episodes without transcripts provide metadata only.
- `get_podcast_graph` returns paginated show, episode, season, credited person, publisher category, and topic nodes. Each edge reports its source and how it was derived. The storefront **Graph** tab loads the full catalog and lets listeners follow connections, inspect sources, and play episodes. See the [ontology and design notes](docs/podcast-graph.md).

The MCP endpoint exposes public episode data. Sponsor scripts, contact details, and payouts stay in Studio.
