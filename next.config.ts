import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The end-to-end tests build into a separate folder so they never disturb a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  experimental: {
    serverActions: {
      // Reference photos, receipts and portfolio images are uploaded through Server Actions, one
      // file per request, each at most 4 MB (src/lib/uploads.ts). Serverless hosts such as Netlify
      // cap a request at about 6 MB, so this stays below that.
      bodySizeLimit: "5mb",
    },
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // Old URLs from the previous site keep working.
  async redirects() {
    return [
      { source: "/enquire", destination: "/book", permanent: true },
      { source: "/admin/enquiries", destination: "/admin/leads", permanent: false },
      { source: "/admin/enquiries/:id", destination: "/admin/leads", permanent: false },
      { source: "/admin/portfolio", destination: "/admin/website/portfolio", permanent: false },
      { source: "/admin/services", destination: "/admin/website/services", permanent: false },
      { source: "/admin/instagram", destination: "/admin/website/instagram", permanent: false },
      { source: "/admin/media", destination: "/admin/website/media", permanent: false },
    ];
  },
};

export default nextConfig;
