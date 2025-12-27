/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable experimental features for larger payloads
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
};

module.exports = nextConfig;
