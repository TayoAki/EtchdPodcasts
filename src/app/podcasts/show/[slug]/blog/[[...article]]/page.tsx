import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Artwork } from "@/components/Artwork";
import { readBlog } from "@/lib/podcasts/blog";
import { blogOrigin } from "@/lib/podcasts/blog-origin";
import { ADULTING_DEMO_SLUG, audioTime, blogPath, dateLabel, isHlsAudio, publicPath } from "@/lib/podcasts/types";
import type { BlogArticle } from "@/lib/podcasts/article-copy";

type Params = { params: Promise<{ slug: string; article?: string[] }> };
export const dynamic = "force-dynamic";
const load = cache(async (slug: string, path?: string) => {
  const blog = await readBlog(slug);
  if (!blog) notFound();
  const post = path ? blog.articles.find((article) => article.path === path) : undefined;
  if (path && !post) notFound();
  return { blog, post, url: (await blogOrigin()) + blogPath(slug, path) };
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, article } = await params;
  const { blog, post, url } = await load(slug, article?.join("/"));
  const title = post ? post.title + " · " + blog.title : blog.title + " Blog";
  const description = post?.description ?? "Listening guides and articles based on episodes of " + blog.title + ".";
  return { title, description, alternates: { canonical: url }, openGraph: {
    title, description, url, type: post ? "article" : "website",
  } };
}

function SourceEpisodes({ post }: { post: BlogArticle }) {
  return <section className="blog-sources"><h2>Listen to the source {post.sources.length === 1 ? "episode" : "episodes"}</h2>
    {post.sources.map((episode) => <div key={episode.id}>
      <h3>{episode.title}</h3>
      {episode.audio && !isHlsAudio(episode) && <>
        {episode.passage && <p>{audioTime(episode.passage.start)} · {episode.passage.label}</p>}
        <audio controls preload="none" src={episode.passage ? episode.audio.split("#")[0] + "#t=" + episode.passage.start : episode.audio}
          aria-label={"Play " + episode.title + (episode.passage ? " from " + audioTime(episode.passage.start) : "")}/>
      </>}
      {episode.url && <a className="inline-link" href={episode.url}>Publisher’s episode <ArrowUpRight size={14}/></a>}
    </div>)}
  </section>;
}

export default async function BlogPage({ params }: Params) {
  const { slug, article } = await params;
  const { blog, post, url } = await load(slug, article?.join("/"));
  const categories = [...new Set(blog.articles.map(({ category }) => category))];
  const schema = post ? {
    "@type": "BlogPosting", headline: post.title, description: post.description, datePublished: post.published,
    mainEntityOfPage: url, isPartOf: { "@type": "Blog", url: new URL(blogPath(slug), url).href },
    author: { "@type": "Organization", name: slug === ADULTING_DEMO_SLUG ? "EtchdPodcasts" : blog.title },
    citation: post.sources.map((episode) => ({ "@type": "PodcastEpisode", name: episode.title, url: episode.url || undefined,
      partOfSeries: { "@type": "PodcastSeries", name: blog.title } })),
  } : { "@type": "Blog", name: blog.title + " Blog", url,
    blogPost: blog.articles.map((entry) => ({ "@type": "BlogPosting", headline: entry.title, url: url + "/" + entry.path })) };
  const ids = new Set(post?.sources.map(({ id }) => id));
  const related = post ? blog.articles.filter((entry) => entry !== post)
    .map((entry) => ({ entry, score: entry.sources.filter(({ id }) => ids.has(id)).length * 2 + Number(entry.category === post.category) }))
    .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 3) : [];
  return <main className="site-width blog-page">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", ...schema }).replace(/</g, "\\u003c") }}/>
    <Link className="inline-link" href={post ? blogPath(slug) : publicPath(slug)}><ArrowLeft size={16}/>{blog.title}{post ? " blog" : ""}</Link>
    {post ? <article className="blog-story">
      <header><span className="section-kicker">{post.category}</span><h1>{post.title}</h1>
        <p className="blog-deck">{post.description}</p>
        <small>AI-assisted · {slug === ADULTING_DEMO_SLUG ? "EtchdPodcasts sample edition" : blog.title} · <time dateTime={post.published}>{dateLabel(post.published, { month: "long", day: "numeric", year: "numeric" })}</time></small>
      </header>
      {post.sections.map((section, index) => <section className="blog-prose" key={index}><h2>{section.heading}</h2>{section.body.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</section>)}
      {post.reference && <a href={post.reference.url} className="inline-link">{post.reference.name}<ArrowUpRight size={15}/></a>}
      <SourceEpisodes post={post}/>
      {!!related.length && <nav className="blog-related" aria-label="Related articles"><h2>Read next</h2>{related.map(({entry}) => <Link key={entry.path} href={blogPath(slug, entry.path)}>{entry.title}</Link>)}</nav>}
    </article> : <>
      <header className="blog-masthead"><Artwork title="" src={blog.artwork}/><div><span className="section-kicker">Podcast blog</span><h1>{blog.title}</h1>
        <p>{blog.articles.length} {blog.articles.length === 1 ? "article" : "articles"} drawn from {slug === ADULTING_DEMO_SLUG ? "the show’s recordings and episode notes" : "the show’s episodes"}.</p>
        {slug === ADULTING_DEMO_SLUG && <small>AI-assisted sample edition by EtchdPodcasts</small>}</div></header>
      {categories.length > 1 && <nav className="blog-editions" aria-label="Browse editions">{categories.map((category) => <a key={category} href={"#edition-" + category.toLowerCase()}>{category}</a>)}</nav>}
      {categories.map((category) => <section className="blog-edition" key={category} id={"edition-" + category.toLowerCase()}>
        <h2>{category}</h2><div className="blog-entries">{blog.articles.filter((a) => a.category === category).map((entry) => <article key={entry.path}><h3><Link href={blogPath(slug, entry.path)}>{entry.title}</Link></h3><p>{entry.description}</p></article>)}</div>
      </section>)}
    </>}
  </main>;
}
