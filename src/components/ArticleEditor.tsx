"use client";

import { useState } from "react";
import Link from "next/link";
import { api, problem } from "@/lib/podcasts/client";
import { blogPath } from "@/lib/podcasts/types";
import type { ArticleCopy } from "@/lib/podcasts/article-copy";
import { Status } from "./Access";

export type StudioArticle = { id: string; path: string; title: string; live: boolean; revision: number };

export function ArticleEditor({ slug, episodes, published, onChange }: {
  slug: string; episodes: { id: string; title: string }[]; published: StudioArticle[];
  onChange: (update: (articles: StudioArticle[]) => StudioArticle[]) => void;
}) {
  const [selected, setSelected] = useState("");
  const [angle, setAngle] = useState("");
  const [draft, setDraft] = useState<ArticleCopy>();
  const [opened, setOpened] = useState<{ path: string; revision: number; notes: string }>();
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const available = episodes.filter((episode) => !published.some((article) => article.id === episode.id));
  async function run(action: string, target: string) {
    setBusy(action); setFeedback(undefined);
    try {
      if (action === "draft-article" || action === "open-article") {
        const key = action === "draft-article" ? { episodeId: target, angle } : { path: target };
        const { copy, ...article } = await api<{ copy: ArticleCopy; notes: string; path: string; revision: number }>({ action, slug, ...key });
        setDraft(copy); setOpened(article); setSelected(""); setAngle("");
        if (action === "draft-article") onChange((posts) => posts.some((post) => post.path === article.path) ? posts :
          [{ id: target, path: article.path, title: copy.title, live: false, revision: article.revision }, ...posts]);
      } else if ((action === "publish-article" || action === "save-article") && draft && opened) {
        const { path, revision } = await api<{ path: string; revision: number }>({ action, slug, path: target, copy: draft, revision: opened.revision });
        const live = action === "publish-article";
        onChange((posts) => posts.map((post) => post.path === path ? { ...post, title: draft.title, live, revision } : post)); setDraft(undefined);
        setFeedback({ text: live ? "Article published." : "Draft saved." });
      } else if (action === "withdraw-article") {
        const { revision } = await api<{ revision: number }>({ action, slug, path: target, revision: published.find((post) => post.path === target)?.revision });
        onChange((posts) => posts.map((post) => post.path === target ? { ...post, live: false, revision } : post));
        setFeedback({ text: "Article unpublished and kept as a draft." });
      }
    } catch (error) { setFeedback({ text: problem(error), error: true }); }
    finally { setBusy(""); }
  }
  return <section className="panel field-grid blog-editor">
    <div className="panel-heading"><h2>Podcast blog</h2><p>Choose an episode, review the AI draft against its notes, then publish it on your show’s blog.</p></div>
    {!draft && <label>Source episode<select value={selected} disabled={!!busy} onChange={(event) => { setSelected(event.target.value); setAngle(""); }}>
      <option value="">Choose an episode</option>{available.map((ep) => <option key={ep.id} value={ep.id}>{ep.title}</option>)}
    </select></label>}
    {!draft && selected && <label>Reader’s question (optional)<input value={angle} disabled={!!busy} maxLength={300} onChange={(event) => setAngle(event.target.value)}/></label>}
    {!draft && <button className="button outline" type="button" disabled={!selected || !!busy} onClick={() => run("draft-article", selected)}>{busy === "draft-article" ? "Writing draft…" : "Generate article draft"}</button>}
    {draft && opened && <form className="field-grid" onSubmit={(event) => { event.preventDefault(); void run("publish-article", opened.path); }}>
      <details><summary>Review episode evidence</summary>{opened.notes.split(/\n\s*\n/).map((part, i) => <p key={i}>{part}</p>)}</details>
      <fieldset disabled={!!busy} className="field-grid">
        <label>Article title<input required maxLength={150} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })}/></label>
        <label>Opening answer<textarea required maxLength={320} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })}/></label>
        {draft.sections.map((section, i) => <div key={i} className="field-grid">
          <label>Section {i + 1} heading<input required maxLength={140} value={section.heading} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((s, j) => j === i ? { ...s, heading: e.target.value } : s) })}/></label>
          <label>Section {i + 1} text<textarea required rows={5} maxLength={4000} value={section.body} onChange={(e) => setDraft({ ...draft, sections: draft.sections.map((s, j) => j === i ? { ...s, body: e.target.value } : s) })}/></label>
        </div>)}
        <div className="top-actions"><button className="button primary">Publish article</button><button type="button" className="button outline" onClick={() => run("save-article", opened.path)}>Save draft</button><button type="button" className="button outline" onClick={() => setDraft(undefined)}>Cancel edits</button></div>
      </fieldset>
    </form>}
    <Status text={feedback?.text} error={feedback?.error}/>
    {!!published.length && <div className="directory-rows"><h3>Your articles</h3>{published.map((post) => <div key={post.path}>{post.live ? <Link className="inline-link" href={blogPath(slug, post.path)}>{post.title}</Link> : <span>{post.title} · Draft</span>}
      <button type="button" className="button outline small" disabled={!!busy || !!draft} onClick={() => run(post.live ? "withdraw-article" : "open-article", post.path)}>{post.live ? "Unpublish" : "Edit draft"}</button></div>)}</div>}
  </section>;
}
