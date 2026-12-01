import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@resvg/resvg-js"],
  outputFileTracingIncludes: {
    "/api/print-master": ["./assets/fonts/**/*"],
    "/api/download": ["./assets/fonts/**/*"],
    "/api/inngest": ["./assets/fonts/**/*"],
    // Keepsake editor: the page reads the fonts to list the eligible ones, and the admin-only
    // font route streams them. Keys are route globs, so the dynamic segment is written as "*".
    // The admin address is written out here because this file cannot rely on importing from
    // src/. It must match ADMIN_BASE_PATH in src/lib/admin-path.ts; a test checks that.
    "/adm/admin/keepsake-editor": ["./assets/fonts/**/*"],
    "/adm/admin/keepsake-editor/fonts/*": ["./assets/fonts/**/*"],
    // Admin Studio samples: the glyph check reads the font files before an export or a save.
    "/adm/admin/studio/glyphs": ["./assets/fonts/**/*"],
  },
  outputFileTracingExcludes: {
    "/checkout": ["./assets/fonts/**/*"],
    "/api/!(print-master|download|inngest)": ["./assets/fonts/**/*"],
    "/api/*/**": ["./assets/fonts/**/*"],
  },
  // MVP: the calligraphy Studio and its gallery product pages are paused.
  // Temporary redirects keep every existing link working; remove to restore.
  async redirects() {
    const redirects = [
      { source: "/create", destination: "/custom", permanent: false },
      { source: "/create/:path*", destination: "/custom", permanent: false },
      { source: "/gallery", destination: "/personal", permanent: false },
      { source: "/gallery/:slug", destination: "/personal", permanent: false },
      // The Creator Studio is paused and there are no creator accounts.
      { source: "/studio", destination: "/custom", permanent: false },
      { source: "/studio/:path*", destination: "/custom", permanent: false },
      // Pages that only feed the paused Studio.
      ...[
        "/vietnamese-thu-phap",
        "/japanese-shodo",
        "/korean-seoye",
        "/chinese-shufa",
      ].map((source) => ({ source, destination: "/custom", permanent: false })),
      // Pages written for the old creator marketplace (artists, royalties, licence tiers).
      { source: "/artists", destination: "/", permanent: false },
      { source: "/licensing", destination: "/terms", permanent: false },
      { source: "/cultural-guide", destination: "/verse-library", permanent: false },
    ];
    // The same pages under the Vietnamese address (/vi/...), keeping the visitor in /vi.
    // next.config redirects run before src/proxy.ts, so they are listed here, not derived.
    return [
      ...redirects,
      ...redirects.map((rule) => ({
        ...rule,
        source: `/vi${rule.source}`,
        destination: rule.destination === "/" ? "/vi" : `/vi${rule.destination}`,
      })),
    ];
  },
  async headers() {
    return [
      // Admin pages must never be indexed. (They are not listed in robots.txt on purpose:
      // that file is public.) Must match ADMIN_BASE_PATH in src/lib/admin-path.ts.
      {
        source: "/adm/admin/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      // A customer's private request page (the token is in the address): never cached, never
      // indexed, and no referrer, so the address is not passed to any other site. Listed
      // after the general rule so these values win.
      {
        source: "/r/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "private, no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
  images: {
    // The only local pictures the image optimizer may fetch: the shop's own static folders
    // under public/. Everything else on this site is refused by the optimizer, above all
    // /catalog-image/ (stored catalog pictures, which a signed-in admin can also preview
    // before publication: the optimizer must never fetch one and keep a public copy) and the
    // private /r/ and admin file routes. `search: ""` also refuses any query string.
    localPatterns: [
      { pathname: "/keepsakes/**", search: "" },
      { pathname: "/gallery/**", search: "" },
      { pathname: "/mockups/**", search: "" },
      { pathname: "/hero/**", search: "" },
      { pathname: "/uploads/**", search: "" },
      { pathname: "/thibut-logo.png", search: "" },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "files.cdn.printful.com",
      },
    ],
  },
};

export default nextConfig;
