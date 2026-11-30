"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, AudioLines, CheckCircle2, CircleAlert, Link2, LoaderCircle, Mail, Rss } from "lucide-react";
import { api, problem } from "@/lib/podcasts/client";
import { publicPath } from "@/lib/podcasts/types";

export function Status({ text, error }: { text?: string; error?: boolean }) {
  if (!text) return null;
  const Icon = error ? CircleAlert : CheckCircle2;
  return <div className={`status-message ${error ? "error" : "success"}`} role={error ? "alert" : "status"}><Icon size={17}/><span>{text}</span></div>;
}

export function CardShell({ icon, title, description, children }: { icon: "rss" | "mail" | "link" | "wave"; title: string; description: string; children: ReactNode }) {
  const Icon = { rss: Rss, mail: Mail, link: Link2, wave: AudioLines }[icon];
  return <main className="access-wrap"><section className="access-card">
    <span className="feature-icon"><Icon size={26}/></span><h1>{title}</h1><p>{description}</p>{children}
  </section></main>;
}

export function AccessForm({ mode, show, token, returnSlug, destination }: { mode: "start" | "login" | "confirm" | "claim"; show?: string; token?: string; returnSlug?: string; destination?: "sponsors" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState("");
  const isImport = mode === "start";
  const isLogin = mode === "login";
  const isClaim = mode === "claim";
  const isConfirm = mode === "confirm";
  const [value, setValue] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    setPreview("");
    try {
      if (isImport) {
        const response = await api<{ slug: string }>({ action: "import", url: value });
        router.push(publicPath(response.slug));
      } else if (isConfirm) {
        const response = await api<{ slug?: string }>({ action: "confirm", token });
        const next = destination === "sponsors" ? "/podcasts/sponsors" : "/podcasts/studio";
        router.replace(response.slug ? "/podcasts/studio/" + response.slug : returnSlug ? "/podcasts/claim/" + returnSlug : next);
        router.refresh();
      } else {
        const response = await api<{ preview?: string }>(isClaim ? { action: "claim", slug: show } : { action: "login", email: value, returnSlug, destination });
        setPreview(response.preview ?? "");
        setMessage(response.preview ? "Your local sign-in link is ready." : isClaim ? "We sent a claim link to the owner email in the RSS feed." : "Check your inbox for your sign-in link.");
      }
    } catch (error) { setError(problem(error)); }
    finally { setPending(false); }
  }
  return <>
    <form className="field-grid" onSubmit={submit}>
      {(isImport || isLogin) && <label>{isImport ? "Podcast RSS feed URL" : "Email address"}
        <input name={isImport ? "rss" : "email"} autoComplete={isLogin ? "email" : "url"} required type={isImport ? "url" : "email"}
          placeholder={isImport ? "https://yourpodcast.com/feed.xml" : "you@example.com"} value={value} onChange={(event) => setValue(event.target.value)} />
      </label>}
      <button className="button primary full" disabled={pending || (isConfirm && !token)}>
        {isImport ? "Build my preview" : isClaim ? "Email the feed owner" : isConfirm ? "Continue to EtchdPodcasts" : "Send sign-in link"}
        {pending ? <LoaderCircle className="spin" size={18}/> : <ArrowRight size={18}/>}
      </button>
    </form>
    <Status text={error} error/><Status text={message}/>
    {preview && <Link className="inline-link" href={preview}>Open local sign-in link <ArrowRight size={15}/></Link>}
  </>;
}

export function FeedOwnership({ slug }: { slug: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: "claim-code" | "verify-feed") {
    setBusy(true); setError("");
    try {
      const result = await api<{ code?: string }>({ action, slug });
      if (result.code) setCode(result.code);
      else router.push("/podcasts/studio/" + slug);
    } catch (error) { setError(problem(error)); }
    finally { setBusy(false); }
  }
  return <section className="verify-rss">
    <h2>Verify via RSS description</h2>
    <p>Use this if you cannot access the owner email listed in the feed.</p>
    {code && <><p>Add this code to the show description in your podcast host and republish the RSS feed.</p><code>{code}</code></>}
    <button className="button outline full" disabled={busy} onClick={() => run(code ? "verify-feed" : "claim-code")}>{code ? "Check my feed" : "Generate verification code"}{busy ? <LoaderCircle className="spin" size={17}/> : <ArrowRight size={17}/>}</button>
    <Status text={error} error/>
  </section>;
}
