/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable experimental features for larger payloads
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
  // Increase API route body size limit
  api: {
    bodyParser: {
      sizeLimit: '50mb',
    },
    responseLimit: false,
  },
};

module.exports = nextConfig;
