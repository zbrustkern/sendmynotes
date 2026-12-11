import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@google-cloud/secret-manager"],
  outputFileTracingIncludes: {
    "/api/**": ["./public/aster-blanche-backplate.png", "./public/aster-blanche-landscape-backplate.png"],
    "/api/upload/**": ["./lib/upload/*.woff"],
    "/api/wedding/import": [
      "./lib/wedding/import-worker.cjs",
      "./node_modules/yauzl/**/*",
      "./node_modules/pend/**/*",
      "./node_modules/saxes/**/*",
      "./node_modules/xmlchars/**/*",
      "./node_modules/csv-parse/**/*",
    ],
    "/api/wedding/**": [
      "./lib/wedding/artwork-worker.cjs",
      "./node_modules/sharp/**/*",
      "./node_modules/@img/**/*",
      "./node_modules/opentype.js/**/*",
      "./public/presets/love-roses.jpg",
      "./public/presets/birthday-balloons.jpg",
      "./public/presets/thinking-of-you-misty-pines.jpg",
      "./lib/upload/*.woff",
      "./public/presets/thank-you-botanical.jpg",
      "./public/presets/thank-you-laurel-wreath.jpg",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },
  async redirects() {
    const portalShortcuts: Array<[string, string]> = [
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
    ];

    return [
      {
        source: "/preview",
        destination: "/",
        permanent: false,
      },
      {
        source: "/refund-policy",
        destination: "/return-policy",
        permanent: true,
      },
      {
        source: "/refunds",
        destination: "/return-policy",
        permanent: true,
      },
      {
        source: "/returns",
        destination: "/return-policy",
        permanent: true,
      },
      ...portalShortcuts.map(([source, destination]) => ({
        source,
        destination,
        permanent: false,
      })),
    ];
  },
};

export default nextConfig;
