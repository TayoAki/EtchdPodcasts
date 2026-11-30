import { LegalNotice } from "@/components/LegalNotice";

export const metadata = { title: "Privacy notice" };
export const dynamic = "force-dynamic";
export default function Privacy() {
  return <LegalNotice title="Privacy notice">
    <section><h2>Listening and saving moments</h2>
      <p>Your listening notebook uses this browser’s local storage. It holds your note text, the episode title and source, playback times and the time you saved the moment. Notes stay on this device and browser profile. Anyone sharing the profile may see them. You can edit or delete individual moments in My notes or clear all notes through your browser’s site-data settings.</p>
      <p>Export creates a Markdown file on your device. Replay links include the episode identifier and playback times. Your note text appears in the exported file. Share the file only with people you want to see it.</p>
      <p>Playing publisher-hosted audio, loading remote artwork or opening a source link sends a request to the relevant host. That host can receive your IP address and browser request information and applies its own policies.</p></section>
    <section><h2>Show pages and the sponsor network</h2>
      <p>EtchdPodcasts imports publicly available RSS metadata, episode descriptions, audio links, credits and available transcripts. It can use a feed’s owner email to verify a claim or send a show-preview invitation. Published pages, articles and public catalog entries can be read by visitors, search engines and connected assistants.</p>
      <p>The sponsor directory uses public brand and publisher pages to document placements and business contacts. Signed-in users can see the listed contact routes. Contact the operator to correct a credit, remove an outdated contact or ask about a show listing or claim invitation.</p></section>
    <section><h2>Accounts, bookings and email</h2>
      <p>We use account email addresses, expiring sign-in links and a session cookie to authenticate users and manage show ownership. The app stores hashes of sign-in and session tokens. Sessions expire after 30 days. Signing out revokes the current session. Private demos may display a test sign-in link directly.</p>
      <p>When you book, the service records your brand, email, selected dates, script, call to action, notes, price and payment status so the creator can fulfill the booking. The creator can view the booking in Studio. Stripe receives payment and onboarding information through its hosted interfaces. EtchdPodcasts stores identifiers and status information for reconciliation and billing. Enter card numbers only on Stripe’s payment page.</p>
      <p>Configured deployments use Resend for sign-in links, claim invitations and booking messages. The service keeps queued delivery records to send or retry messages. Hosting and database providers process requests and stored account, show and booking data as needed to run the app.</p></section>
    <section><h2>AI features and connected assistants</h2>
      <p>When AI generation is enabled, OpenRouter and the selected model provider receive the chat question, recent conversation and relevant episode excerpts to generate an answer. Studio article generation sends selected episode evidence and the creator’s optional reader question. Drafts and their evidence are stored for the owner to review. Keep sensitive information out of prompts.</p>
      <p>When a Pro creator requests transcription, the service sends episode audio to Deepgram and stores the resulting transcript. An assistant that you connect through MCP receives public catalog data in response to its requests. Review that assistant’s privacy settings before connecting.</p></section>
    <section><h2>Retention and your choices</h2>
      <p>Local notes remain until you delete them, clear site data or your browser removes them. Account, show, article and transaction records are retained to operate these features, reconcile payments and handle disputes or applicable recordkeeping obligations. Unpublishing a Studio article removes its public page while keeping the owner’s draft. Copies already exported or indexed elsewhere may persist.</p>
      <p>Depending on where you live, you may have rights to access, correct, export, object to processing or request deletion of personal information, and to complain to a data protection authority. Send requests to the operator below and identify the account, show or brand concerned. We may need information to verify your authority before changing a record. You can delete device-only notes yourself.</p></section>
  </LegalNotice>;
}
