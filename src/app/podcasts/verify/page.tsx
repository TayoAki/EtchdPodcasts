import { sponsorDestination } from "@/lib/podcasts/types";
import { AccessForm, CardShell } from "@/components/Access";
export const metadata = { title: "Confirm sign-in", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string; show?: string; destination?: string }> }) {
  const { token, show, destination } = await searchParams;
  return <CardShell icon="link" title="Confirm your sign-in" description={token ? "Continue to open your EtchdPodcasts account." : "This link is missing a sign-in token. Request a new email and try again."}>
    <AccessForm mode="confirm" token={token} returnSlug={show && /^[a-z0-9-]{2,60}$/.test(show) ? show : undefined} destination={sponsorDestination(destination)}/>
  </CardShell>;
}
