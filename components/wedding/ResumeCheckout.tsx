"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { entryProfile, type StudioProfileId } from "@/lib/wedding/profiles";
import { authHeaders } from "./client";

const profiles: StudioProfileId[] = ["corporate", "kids", "wedding"];

// The browser's cookie authorizes each check. Never put private links or IDs in history.
export function ResumeCheckout() {
  const { loading, user } = useAuth();
  const [links, setLinks] = useState<{label: string; path: string}[]>([]);
  useEffect(() => {
    if (loading) return;
    let sequence = 0;
    async function refresh() {
      const version = ++sequence;
      setLinks([]);
      const headers = new Headers(await authHeaders());
      headers.delete("x-smn-project");
      const results = await Promise.all(profiles.map(async profile => {
        const scoped = new Headers(headers);
        scoped.set("x-smn-studio", profile);
        try {
          const response = await fetch("/api/wedding/project?checkoutStatus=1", {
            cache: "no-store", credentials: "same-origin", headers: scoped,
          });
          if (!response.ok) return null;
          const data = await response.json();
          if (data.active !== true) return null;
          const { label, path } = entryProfile(profile, data.christmas ? "christmas-thank-you" : undefined);
          return {label, path};
        } catch { return null; }
      }));
      if (version === sequence) setLinks(results.filter(item => item !== null));
    }
    const check = () => void refresh().catch(() => {});
    check();
    window.addEventListener("pageshow", check);
    return () => { ++sequence; window.removeEventListener("pageshow", check); };
  }, [loading, user]);
  return links.map(link => <p className="wed-notice" role="status" key={link.path}>
    You have a checkout in progress. <a href={link.path}>Resume {link.label}</a>
  </p>);
}
