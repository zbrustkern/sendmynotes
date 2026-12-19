"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { studioProfileFromPath } from "@/lib/wedding/profiles";
import { authHeaders } from "./client";



// The browser's cookie authorizes each check. Never put private links or IDs in history.
export function ResumeCheckout() {
  const { loading, user } = useAuth();
  const [links, setLinks] = useState<{label: string; path: string;backup?:boolean}[]>([]);
  const [message, setMessage] = useState("");
  async function reopen(path: string) {
    setMessage("Checking your saved checkout…");
    try {
      const headers = new Headers(await authHeaders());
      headers.delete("x-smn-project");
      headers.set("x-smn-studio", studioProfileFromPath(path));
      headers.set("content-type", "application/json");
      const response = await fetch("/api/wedding/project", {
        method: "POST", headers, body: JSON.stringify({action: "restoreCheckout", path}),
      });
      if (response.ok) { location.assign(path); return; }
    } catch { /* Keep the studio links available. */ }
    setMessage("We couldn’t reopen checkout. Open the studio to check your saved projects.");
  }
  useEffect(() => {
    if (loading) return;
    let sequence = 0;
    async function refresh() {
      const version = ++sequence;
      setLinks([]);
      const headers = new Headers(await authHeaders());
      headers.delete("x-smn-project");
      try {
        const response=await fetch('/api/wedding/project?checkoutStatus=all',{cache:'no-store',credentials:'same-origin',headers});
        if(response.ok && version===sequence) setLinks((await response.json()).links ?? []);
      } catch {}
    }
    const check = () => void refresh().catch(() => {});
    check();
    const restored=(event:PageTransitionEvent)=>{if(event.persisted)check();};
    window.addEventListener("pageshow", restored);
    return () => { ++sequence; window.removeEventListener("pageshow", restored); };
  }, [loading, user]);
  return <>
    {links.map(link => <p className="wed-notice" role="status" key={link.path}>
      You have a checkout in progress. {link.backup
        ? <button onClick={() => void reopen(link.path)}>Reopen {link.label} checkout</button>
        : <a href={link.path}>Resume {link.label}</a>}
    </p>)}
    {message && <p role="status">{message}</p>}
  </>;
}
