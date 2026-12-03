import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/admin/guides/programmer": ["./docs/PROGRAMMER_GUIDE_DOWNLOAD.md"],
    "/api/letters/**": ["./public/letterhead/*.png"],
    "/api/letters/*/docx": ["./public/letterhead/betanor-letterhead-v3.docx"],
    "/api/emails": ["./public/letterhead/*.png"],
    "/api/emails/**": ["./public/letterhead/*.png"],
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
