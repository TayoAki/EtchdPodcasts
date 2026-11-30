"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Status } from "./Access";

export function McpConnector({ path, label = "MCP endpoint" }: { path: string; label?: string }) {
  const [address, setAddress] = useState(path);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setAddress(new URL(path, window.location.origin).href));
    return () => cancelAnimationFrame(frame);
  }, [path]);
  return <>
    <div className="connector">
      <input readOnly aria-label={label} value={address} />
      <button className="button outline" type="button" onClick={async () => {
        try {
          await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
          setCopied(true);
          setError("");
        } catch { setError("Select and copy the endpoint above."); }
      }}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? "Copied" : "Copy URL"}</button>
    </div>
    <Status text={error} error />
  </>;
}
