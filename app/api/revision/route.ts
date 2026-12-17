export const dynamic = "force-dynamic";

// Firebase App Hosting places the build ID at the end of the serving revision.
// Never echo raw environment values or include operational details.
export function GET() {
  const build = process.env.K_REVISION?.match(/-(build-\d{4}-\d{2}-\d{2}-\d+)$/)?.[1];
  return Response.json({build: build ?? "unavailable"}, {
    headers: {"Cache-Control":"no-store", "X-Robots-Tag":"noindex"},
  });
}
