import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "stripe"],
  async rewrites() {
    return [{ source: "/@:slug", destination: "/podcasts/show/:slug" }];
  },
};
export default config;
