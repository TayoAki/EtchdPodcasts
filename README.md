# EtchdPodcasts

EtchdPodcasts turns a public podcast RSS feed into a sponsor storefront and a read-only, Streamable HTTP MCP server. A creator can import and claim a show, publish ad packages, and take prepaid sponsorship bookings. Sponsors can pick episode dates and send their script before going to Stripe Checkout.

## Run locally

Use Node 22 or later.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The **See an example** button leads to The Good Signal, a fictional storefront with an interactive booking demo and a real MCP endpoint backed by sample quotes. Demo bookings collect no payment and store no brief. Local RSS previews persist in `.data/` using PGlite.

To try sign-in without email delivery, set `ETCHD_LOCAL_MAIL=1` in `.env.local`. The resulting page shows the sign-in link directly. Use this setting only for local development or a private preview. It is disabled when a live Stripe key or PostgreSQL URL is configured.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

## Deploy

1. Set the variables in `.env.example`. Point `ETCHD_DATABASE_URL` at a PostgreSQL database or Supabase direct/session-pooler connection with TLS and permissions to create the app tables. The app creates its schema on first database access. The web app uses a server-only database connection. Configure an HTTPS origin with `ETCHD_PUBLIC_URL`. Use a Node deployment with at least 180 seconds available for on-demand audio transcription.
2. Configure a verified Resend sender. Sign-in and shared claim links are sent to the verified address. When the feed omits an owner email, a signed-in host can add a challenge to its show description and then verify control.
3. Enable Stripe Connect Express and card payments for US accounts. Create a recurring USD price of $19 per month and set its ID as `STRIPE_PRO_PRICE_ID`. Enable the Stripe Customer Portal and its subscription management features. Register both webhook destinations with separate signing secrets:

   | Scope | Webhook path | Events |
   | --- | --- | --- |
   | Connected accounts | `/api/podcasts/stripe/connect` | `account.updated`, `checkout.session.completed`, `checkout.session.expired`, `charge.refunded` |
   | Platform account | `/api/podcasts/stripe/billing` | `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` |

4. Run `GET /api/podcasts/maintenance` every minute with `Authorization: Bearer <ETCHD_CRON_SECRET>`. This worker closes expired Checkout sessions and sends queued receipts and reminders. The hold starts when a sponsor confirms selected dates and continues while they fill in their brief and pay. It lasts ten minutes, and inventory is released once Stripe confirms Checkout can no longer accept payment. Booking and reminder dates use UTC. Optional card processing is an estimate based on standard US domestic card pricing. Actual fees depend on the connected Stripe account and payment method.
5. Optionally supply `DEEPGRAM_API_KEY`. Pro creators can transcribe audio enclosures up to 95 MB individually from Studio. The original publisher continues to host the audio. Use **Sync RSS** to import new episodes.
6. To enable the operator importer, set `ETCHD_ADMIN_EMAILS`, `PODCAST_INDEX_KEY`, and `PODCAST_INDEX_SECRET`. Operators can search Podcast Index, create individual previews, and send a claim email to a feed's listed owner after reviewing the result.

## Connect an AI assistant

Use the MCP URL on the storefront’s **AI search** tab. An example endpoint is `http://localhost:3000/api/podcasts/mcp/the-good-signal`. Claude, ChatGPT, and other MCP clients need to be able to reach the deployment URL and allow custom remote MCP connectors.

- `search_episodes` searches title and show notes, with optional transcribed-audio matches. An empty query lists recent episodes.
- `search_quotes` returns actual transcript excerpts, their source, and timestamps when available. It searches the published transcript in up to six RSS-linked candidates per request, plus available indexed transcripts. Episodes without transcripts provide metadata only.

The MCP endpoint exposes public episode data. Sponsor scripts, contact details, and payouts stay in Studio.
