import React from "react";
import { isLargeOrder, LARGE_ORDER_NOTICE } from "@/lib/large-order";

export function OrderPolicyNotice({ count }: { count: number }) {
  return (
    <p className="text-xs leading-5 text-stone-600">
      {isLargeOrder(count) && <strong className="block text-stone-900">{LARGE_ORDER_NOTICE}</strong>}
      Please check your wording and addresses. These cards are made to order.{" "}
      <a href="/return-policy" target="_blank" rel="noopener noreferrer" className="underline">
        Refunds and cancellations
      </a>
    </p>
  );
}
