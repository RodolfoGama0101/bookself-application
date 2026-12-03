import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@bookself/shared', '@bookself/api-client'],
};

export default nextConfig;
