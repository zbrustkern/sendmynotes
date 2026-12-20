import { weddingRequest, WeddingRequestError } from "./client";
import type { WeddingArtworkSelection } from "@/lib/wedding/artwork";

export class ProofExhausted extends Error {}
const retryMessage = "We couldn’t load your proof. Your edits are still here. Choose Review card proof again.";

function transient(error: unknown) {
  return error instanceof TypeError || (error instanceof Error && error.name === "AbortError") ||
    (error instanceof WeddingRequestError && [408, 500, 502, 503, 504].includes(error.status) && !error.code);
}

// A proxy error can arrive while the server is still preparing the proof.
// Only the first request can create artwork. Subsequent requests check that exact job.
export async function requestCardProof(input: Record<string, unknown>, signal: AbortSignal, requestId = crypto.randomUUID()) {
  const delays = [0, 400, 900, 1600, 2500, 3600, 5000];
  for (const delay of delays) {
    if (signal.aborted) break;
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (signal.aborted) break;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort);
    const timer = setTimeout(abort, delay ? 3500 : 45000);
    try {
      const result = await weddingRequest<WeddingArtworkSelection | {pending: true}>("artwork", {
        method: "POST", signal: controller.signal, headers: {"Content-Type":"application/json"},
        body: JSON.stringify({...input, requestId, action: delay ? "proofStatus" : "compose"}),
      });
      if (result && "assetId" in result && /^art_[a-f0-9]{64}$/.test(result.assetId) &&
          result.url === "/api/wedding/artwork?id=" + result.assetId && result.orientation === input.orientation) {
        return { proof:result, requestId, recovered:delay !== 0 };
      }
      // Empty or truncated success responses are also ambiguous. Never accept a fallback image.
    } catch (error) {
      if (!transient(error)) throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
  if (signal.aborted) throw new DOMException("Proof request canceled", "AbortError");
  throw new ProofExhausted(retryMessage);
}
