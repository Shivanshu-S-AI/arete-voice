import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@arete/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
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
