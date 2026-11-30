import { createRequire } from "node:module";
import type { NextConfig } from "next";

const require = createRequire(import.meta.url);
const tailwindTurbopackLoader = require.resolve("@tailwindcss/turbopack");

const nextConfig: NextConfig = {
  transpilePackages: ["@arete/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: [tailwindTurbopackLoader],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/student",
          destination: "/student/index.html",
        },
        {
          source: "/student/:path((?!_expo|assets|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)",
          destination: "/student/index.html",
        },
      ],
    };
  },
};

export default nextConfig;
