import Link from "next/link";
import { LegalNotice } from "@/components/LegalNotice";

export const metadata = { title: "Terms of use" };
export const dynamic = "force-dynamic";
export default function Terms() {
  return <LegalNotice title="Terms of use">
    <section><h2>Using EtchdPodcasts</h2>
      <p>These terms apply when you use EtchdPodcasts to listen, save notes, publish a show, contact a brand or buy advertising. If you act for a show or business, you must have permission to act on its behalf. Keep sign-in links private and tell the operator if another person gains access to your account.</p></section>
    <section><h2>Publisher audio and listening notes</h2>
      <p>Podcasts, artwork, transcripts and guest contributions belong to their respective rights holders. A public RSS feed lets the player locate an episode. It does not give you a general license to redistribute the recording or use a guest’s words or likeness in an advertisement.</p>
      <p>A saved moment stores playback times and your own annotation. The player streams the passage from its source. You retain the rights you have in your writing. Check permissions before publishing someone else’s transcript or recording, and export notes you want to keep before clearing browser storage.</p></section>
    <section><h2>Claiming and publishing a show</h2>
      <p>Claim only shows you own or manage. When you submit or publish material, you authorize the service to store, process and display it as needed for the features you use. Public pages and published articles may be indexed by search engines or retrieved by connected assistants. A preview listing or sponsor history does not imply endorsement.</p>
      <p>You are responsible for reviewing AI drafts, transcript accuracy, attribution and permissions before publishing. AI answers can misidentify speakers or misunderstand a passage. Use the linked recording to check important claims.</p></section>
    <section><h2>Bookings and recurring billing</h2>
      <p>The creator sets packages, prices and available dates. Sponsors should check the package, dates, script, total and any creator conditions before paying. The creator is responsible for delivering the placement and disclosing sponsored content. For a scheduling change, missed placement or refund request, identify the booking to the creator or contact the operator below.</p>
      <p>Stripe processes card payments and creator payouts. Free accounts pay a 4% platform fee on sponsor bookings. Pro is $19 per month and waives that platform fee while active. Stripe processing fees are separate. Review the checkout total before purchase. Manage or cancel recurring billing through the billing portal in Studio. Sample storefront bookings are demonstrations and collect no payment.</p></section>
    <section><h2>Using the sponsor directory</h2>
      <p>Placement links document a past or publicly listed relationship. Contact types explain where a brand accepts inquiries. A listing does not promise an available budget, a reply or a booking. Follow the brand’s application rules, identify yourself accurately, and respect requests to stop contact. Do not use the directory for unsolicited bulk messages.</p></section>
    <section><h2>Rights, availability and changes</h2>
      <p>Do not submit unlawful or infringing content, impersonate another person or interfere with others’ access. To report a rights issue, identify the work, the affected URL, your relationship to the rights holder and a private reply address. The operator can investigate, correct or remove material, or restrict misuse.</p>
      <p>Publisher streams, external services and feeds can change or become unavailable. These terms preserve rights and remedies that applicable law makes mandatory. Revisions will appear on this page with an updated date. The <Link href="/privacy">privacy notice</Link> explains how the service handles information.</p></section>
  </LegalNotice>;
}
