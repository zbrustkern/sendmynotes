import { campaignEntryUrl } from "@/lib/card-entry-links";
import React, { Suspense } from "react";
import { WeddingEntry } from "@/components/wedding/WeddingLink";
import { redirect } from "next/navigation";
import { getFeatureFlagsState, isReworkV3Enabled } from "@/lib/feature-flags";
import { ExperienceRouter } from "@/components/ExperienceRouter";
import { RootAutoSelectRedirect } from "@/components/RootAutoSelectRedirect";

interface PageProps {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: PageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const rawAuto = resolvedParams["auto_select"];
  const autoParam = Array.isArray(rawAuto) ? rawAuto[0] : rawAuto;
  const rawUtm = resolvedParams["utm_source"];
  const utmSource =
    typeof rawUtm === "string"
      ? rawUtm.trim().toLowerCase()
      : Array.isArray(rawUtm) && typeof rawUtm[0] === "string"
      ? rawUtm[0].trim().toLowerCase()
      : undefined;

  const isAuto = autoParam === "1" || utmSource === "google" || utmSource === "meta";

  // Server-side redirect: if legacy auto_select=1 or paid campaign UTM source is present on root,
  // redirect to /send with all attribution parameters preserved without forcing auto_select=1.
  if (isAuto) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(resolvedParams)) {
      if (typeof value === "string") {
        params.set(key, value);
      } else if (Array.isArray(value)) {
        value.forEach((v) => params.append(key, v));
      }
    }
    redirect(campaignEntryUrl(params));
  }

  const isV3 = await isReworkV3Enabled({ searchParams: resolvedParams });
  const flags = await getFeatureFlagsState();

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FAF8F5] flex items-center justify-center p-8">
          <div className="text-center space-y-3">
            <div className="w-8 h-8 border-2 border-stone-300 border-t-amber-800 rounded-full animate-spin mx-auto" />
            <p className="text-xs font-serif uppercase tracking-widest text-stone-600">
              Opening SendMyNotes...
            </p>
          </div>
        </div>
      }
    >
      <RootAutoSelectRedirect />
      {process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED === "true" && <WeddingEntry />}
      <ExperienceRouter
        initialIsV3={isV3}
        initialMultiSendEnabled={flags.flags.multiSendEnabled === true}
        embedded={false}
        initialStep="card"
      />
    </Suspense>
  );
}
