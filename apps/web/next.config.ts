import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@bookself/shared', '@bookself/api-client'],
};

export default nextConfig;
