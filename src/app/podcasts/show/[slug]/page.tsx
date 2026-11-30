import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Storefront } from "@/components/Storefront";
import { browserShow, publicShow } from "@/lib/podcasts/store";

type Context = { params: Promise<{ slug: string }>; searchParams: Promise<{ checkout?: string; booking?: string }> };
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: Context): Promise<Metadata> {
  const show = await publicShow((await params).slug);
  return show ? { title: show.title, description: show.description, alternates: { canonical: "/@" + show.slug } } : { title: "Podcast unavailable" };
}
export default async function Show({ params, searchParams }: Context) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const found = await publicShow(slug);
  if (!found) notFound();
  return <Storefront initial={browserShow(found)} checkout={query.checkout} booking={query.booking}/>;
}
