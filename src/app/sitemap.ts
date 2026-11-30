import type { MetadataRoute } from "next";
import { blogPaths } from "@/lib/podcasts/blog";
import { blogOrigin } from "@/lib/podcasts/blog-origin";
import { blogPath, publicPath } from "@/lib/podcasts/types";

export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [origin, articles] = await Promise.all([blogOrigin(), blogPaths()]);
  const paths = new Set(["/", "/podcasts/directory", "/podcasts/sponsors", "/terms", "/privacy"]);
  for (const { slug, path } of articles) {
    paths.add(publicPath(slug));
    paths.add(blogPath(slug));
    paths.add(blogPath(slug, path));
  }
  return [...paths].map((path) => ({ url: origin + path }));
}
