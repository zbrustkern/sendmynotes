import type { Metadata } from "next";
import {entryProfile, type GroupOccasion, type StudioProfileId} from "./profiles";

export const THANK_YOU_PAGE_TITLE = "Thank-you cards | SendMyNotes";
export const THANK_YOU_PAGE_DESCRIPTION =
  "Send real pen-and-ink handwritten thank-you cards—written for you and mailed via USPS, whether you are thanking one person or your whole wedding list.";

export const WEDDING_PAGE_TITLE =
  "Wedding Thank-You Notes Written in Real Pen & Ink | SendMyNotes";
export const WEDDING_PAGE_DESCRIPTION =
  "Upload your wedding photo, import your guest and gift list, and personalize every note. Written in real pen & ink on folded cardstock, stamped, and mailed for you.";

export function resolveThankYouRobots(): Metadata["robots"] {
  const staging = process.env.STAGING_REVIEW_ONLY === "true";
  return staging
    ? { index: false, follow: false }
    : { index: true, follow: true };
}

export function getThankYouLayoutMetadata(): Metadata {
  return {
    title: { absolute: THANK_YOU_PAGE_TITLE },
    robots: resolveThankYouRobots(),
  };
}

export function getThankYouPageMetadata(): Metadata {
  return {
    title: { absolute: THANK_YOU_PAGE_TITLE },
    description: THANK_YOU_PAGE_DESCRIPTION,
    robots: resolveThankYouRobots(),
    alternates: {
      canonical: "https://sendmynotes.com/thank-you",
    },
  };
}

const previewImages = {
  wedding: {url: "/wedding/hero-handwritten-note.jpg", width: 960, height: 960, alt: "Handwritten thank-you note written in real blue pen and ink on folded white cardstock"},
  corporate: {url: "/presets/thinking-of-you-misty-pines.jpg", width: 1275, height: 1650, alt: "Pine trees on a personal correspondence card"},
  kids: {url: "/presets/birthday-balloons.jpg", width: 896, height: 1200, alt: "Birthday balloons on a thank-you card"},
};

export function getStudioPageMetadata(profile: StudioProfileId, occasion?: GroupOccasion): Metadata {
  const studio = entryProfile(profile, occasion);
  const title = profile === "wedding" ? WEDDING_PAGE_TITLE : studio.label + " | SendMyNotes";
  const description = profile === "wedding" ? WEDDING_PAGE_DESCRIPTION : studio.description;
  const canonical = "https://sendmynotes.com" + studio.path;
  const image = profile === "corporate" && occasion === "christmas-thank-you"
    ? {url: "/presets/thank-you-laurel-wreath.jpg", alt: "Laurel wreath Christmas thank-you card"}
    : previewImages[profile];
  return {
    title: {absolute: title}, description,
    robots: resolveThankYouRobots(),
    alternates: {canonical},
    openGraph: {title, description, type: "website", url: canonical, images: [{...image, type: "image/jpeg"}]},
    twitter: {card: "summary_large_image", title, description, images: [image.url]},
  };
}

export function getWeddingPageMetadata(): Metadata {
  return getStudioPageMetadata("wedding");
}
