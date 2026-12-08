import { createHash, timingSafeEqual } from "node:crypto";
import {
  parseRange,
  socialReport,
  type Evidence,
  type Range,
} from "./social-report";

function reply(status: number, data: unknown) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(status === 405 ? { Allow: "GET" } : {}),
      ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    },
  });
}
export function rejectMethod() {
  return reply(405, { error: "method_not_allowed" });
}
export function socialHandler(
  read: (range: Range) => Promise<Evidence>,
  env: Record<string, string | undefined> = process.env,
) {
  let requests: number[] = [];
  return async (req: Request) => {
    if (req.method !== "GET") return rejectMethod();
    const expected = env.MUSE_SOCIAL_KEY_SHA256 || "";
    const key = /^Bearer ([a-zA-Z0-9_-]{43,128})$/.exec(
      req.headers.get("authorization") || "",
    )?.[1];
    if (
      env.SOCIAL_READER_ENABLED !== "true" ||
      !key ||
      !/^[a-f0-9]{64}$/.test(expected) ||
      !timingSafeEqual(
        Buffer.from(expected, "hex"),
        createHash("sha256").update(key).digest(),
      )
    )
      return reply(401, { error: "unauthorized" });
    const now = Date.now();
    requests = requests.filter((t) => t > now - 60000);
    if (requests.length >= 20) return reply(429, { error: "rate_limited" });
    requests.push(now);
    const range = parseRange(new URL(req.url).searchParams);
    if (!range) return reply(400, { error: "invalid_date_range" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const evidence = await Promise.race([
        read(range),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Error("timeout")), 15000);
        }),
      ]);
      return reply(200, socialReport(range, evidence));
    } catch {
      return reply(503, { error: "report_unavailable" });
    } finally {
      clearTimeout(timer);
    }
  };
}
