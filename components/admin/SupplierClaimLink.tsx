import React from "react";

// Deliberately omit sender, recipient, addresses, messages, and internal order links.
export function SupplierClaimLink({ supplierId }: { supplierId?: string | null }) {
  if (!supplierId || !/^[a-zA-Z0-9_-]{1,160}$/.test(supplierId)) return null;
  const subject = "Production claim for Handwrytten order " + supplierId;
  const body = [
    "Hello Handwrytten support,",
    "Please review order " + supplierId + " under the Handwrytten Guarantee.",
    "The issue was [describe how the card differed from the submitted order].",
    "Please confirm whether you can cover a replacement, including postage, or refund the affected card. Please wait for my confirmation before placing a new order.",
    "Thank you",
  ].join("\r\n\r\n");
  return (
    <a className="text-xs font-medium text-indigo-800 underline"
      href={`mailto:contact@handwrytten.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
      Draft supplier claim
    </a>
  );
}
