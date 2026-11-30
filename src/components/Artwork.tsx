import { AudioLines } from "lucide-react";

export function Artwork({ src, title, className = "" }: { src: string; title: string; className?: string }) {
  return <span className={`artwork ${className}`}>
    <AudioLines size={26} aria-hidden="true" />
    {/* Public podcast artwork can be hosted on any publisher domain. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {src && <img src={src} alt={title} referrerPolicy="no-referrer" />}
  </span>;
}
