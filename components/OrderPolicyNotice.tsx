import React from "react";

export function OrderPolicyNotice() {
  return (
    <p className="text-xs leading-5 text-stone-600">
      Please check your wording and addresses. These cards are made to order.{" "}
      <a href="/return-policy" target="_blank" rel="noopener noreferrer" className="underline">
        Refunds and cancellations
      </a>
    </p>
  );
}
