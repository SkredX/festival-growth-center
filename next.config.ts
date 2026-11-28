import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Scripts and tests are not part of the deployed app bundle.
  eslint: { ignoreDuringBuilds: false },
};

export default nextConfig;
