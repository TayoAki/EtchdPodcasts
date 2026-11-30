import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "stripe"],
  async rewrites() {
    return [
      { source: "/@:slug", destination: "/podcasts/show/:slug" },
      { source: "/@:slug/blog/:article*", destination: "/podcasts/show/:slug/blog/:article*" },
    ];
  },
};
export default config;
