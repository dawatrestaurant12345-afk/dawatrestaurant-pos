import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Lets phones / tablets on the restaurant Wi-Fi open the dev server (npm run dev) at
  // http://<this PC's IP>:3000. Only affects development, not the live site.
  allowedDevOrigins: ['192.168.1.9', '192.168.1.*', '192.168.0.*'],
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      ],
    }];
  },
};

export default nextConfig;
