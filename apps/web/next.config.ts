import type { NextConfig } from 'next';

const isStaticExport = process.env.NEXT_OUTPUT_MODE === 'export';

const nextConfig: NextConfig = {
  output: isStaticExport ? 'export' : 'standalone',
  ...(isStaticExport ? { images: { unoptimized: true } } : {}),
  transpilePackages: ['@bookself/shared', '@bookself/api-client'],
  experimental: {
    optimizePackageImports: ['lucide-react', 'date-fns', '@bookself/shared'],
  },
};

export default nextConfig;
