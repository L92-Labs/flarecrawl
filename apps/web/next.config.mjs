import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // OpenNext builds the Worker bundle; standalone is unused on Workers.
};

export default nextConfig;

initOpenNextCloudflareForDev();
