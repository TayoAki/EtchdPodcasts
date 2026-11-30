import { sponsorDestination } from "@/lib/podcasts/types";
import Link from "next/link";
import { AccessForm, CardShell } from "@/components/Access";
export const metadata = { title: "Sign in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ show?: string; destination?: string }> }) {
  const { show, destination } = await searchParams;
  return <CardShell icon="mail" title="Sign in to Studio" description="We’ll send you a secure link to your email address.">
    <AccessForm mode="login" returnSlug={show && /^[a-z0-9-]{2,60}$/.test(show) ? show : undefined} destination={sponsorDestination(destination)}/>
    <p className="access-foot">New to EtchdPodcasts? <Link href="/podcasts/start">Import your show</Link></p>
  </CardShell>;
}
