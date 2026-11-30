import Link from "next/link";
import { AccessForm, CardShell } from "@/components/Access";
export const metadata = { title: "Sign in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show } = await searchParams;
  return <CardShell icon="mail" title="Sign in to Studio" description="We’ll send you a secure link to your email address.">
    <AccessForm mode="login" returnSlug={show && /^[a-z0-9-]{2,60}$/.test(show) ? show : undefined}/>
    <p className="access-foot">New to EtchdPodcasts? <Link href="/podcasts/start">Import your show</Link></p>
  </CardShell>;
}
