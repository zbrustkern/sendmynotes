export const cardShortcuts = new Map<string, string>([
  ["/preview", "/"],
  // Wedding thank-you studio
  ["/weddings", "/thank-you/wedding"],
  ["/wedding", "/thank-you/wedding"],
  ["/wedding-thank-you", "/thank-you/wedding"],
  ["/wedding-thank-yous", "/thank-you/wedding"],
  ["/send/wedding", "/thank-you/wedding"],
  ["/send/weddings", "/thank-you/wedding"],

  // Kids' birthday thank-you studio
  ["/kids", "/thank-you/kids-birthday"],
  ["/kids-birthday", "/thank-you/kids-birthday"],
  ["/kids-birthdays", "/thank-you/kids-birthday"],
  ["/kids-thank-you", "/thank-you/kids-birthday"],
  ["/birthday-thank-you", "/thank-you/kids-birthday"],
  ["/send/kids", "/thank-you/kids-birthday"],
  ["/send/kids-birthday", "/thank-you/kids-birthday"],

  // Christmas gift thank-yous and individual holiday cards
  ["/christmas", "/send/group/christmas-thank-you"],
  ["/occasions/christmas", "/"],

  // Group cards studio
  ["/group", "/send/group"],
  ["/groups", "/send/group"],
  ["/group-cards", "/send/group"],
  ["/bulk", "/send/group"],
  ["/corporate", "/send/group"],
  ["/business", "/send/group"],
  ["/send/groups", "/send/group"],
  ["/send/bulk", "/send/group"],

  // Multi-card studio hub
  ["/thank-yous", "/thank-you"],
  ["/thankyou", "/thank-you"],
  ["/thankyous", "/thank-you"],
  ["/studios", "/thank-you"],
  ["/studio", "/thank-you"],

  // Single-card occasion shortcuts
  ["/birthday", "/send/birthday"],
  ["/birthdays", "/send/birthday"],
  ["/sympathy", "/send/sympathy"],
  ["/condolences", "/send/sympathy"],
  ["/congrats", "/send/congratulations"],
  ["/congratulations", "/send/congratulations"],
  ["/anniversary", "/send/anniversary"],
  ["/anniversaries", "/send/anniversary"],
  ["/get-well", "/send/get-well"],
  ["/thinking-of-you", "/send/thinking-of-you"],
]);

export function isChristmasOccasion(value?: string) {
  return /^(christmas|christmas-holidays|christmas-and-holidays|christmas & holidays)$/i.test(value?.trim() ?? "");
}

const privateFields = new Set([
  "note", "message", "handwritten", "printed", "greeting", "cover", "prompt",
  "to", "toname", "tofirst", "tolast", "tostreet", "tostreet2", "tocity", "tostate", "tozip",
  "street", "street1", "street2", "city", "state", "zip",
]);

export function removePrivateCardFields(query: URLSearchParams) {
  const keys = Array.from(query.keys()).filter(key => privateFields.has(key.toLowerCase()));
  for (const key of keys) query.delete(key);
  return keys.length > 0;
}

const campaignEntryFields = new Set([
  "auto_select", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "gclid", "gbraid", "wbraid", "fbclid", "discount", "code", "promo", "followupRef",
  "occasion", "preset", "font", "fontId", "step", "v3", "uploadDesign", "recover_artwork",
  "accountDraft", "accountContact", "accountOccasion",
]);

export function campaignEntryUrl(query: URLSearchParams) {
  const kept = new URLSearchParams();
  for (const [key, value] of query) {
    if (campaignEntryFields.has(key)) kept.append(key, value);
  }
  return kept.size ? `/send?${kept}` : "/send";
}
