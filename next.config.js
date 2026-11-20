/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ['172.21.224.1'],
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
};

module.exports = nextConfig;