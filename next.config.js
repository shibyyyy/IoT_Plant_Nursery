/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['172.29.208.1'],
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
};

module.exports = nextConfig;