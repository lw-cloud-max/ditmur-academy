import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    // sharp's native addon loads libvips dynamically; include it explicitly
    // in both report functions for the Vercel linux-x64 runtime.
    '/api/report-email': ['./assets/report-fonts/**/*', './public/logo.jpg', './node_modules/@img/sharp-libvips-linux-x64/lib/**/*'],
    '/api/report-pdf': ['./assets/report-fonts/**/*', './public/logo.jpg', './node_modules/@img/sharp-libvips-linux-x64/lib/**/*'],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
