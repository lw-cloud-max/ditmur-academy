import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    '/api/report-email': ['./assets/report-fonts/**/*', './public/logo.jpg'],
    '/api/report-pdf': ['./assets/report-fonts/**/*', './public/logo.jpg'],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
