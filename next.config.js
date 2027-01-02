/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  env: {
    GIT_COMMIT: process.env.GIT_COMMIT || process.env.NEXT_PUBLIC_GIT_COMMIT || '',
  },
  typescript: {
    // Next.js type checking during build is disabled to avoid redundant compilation
    // because `npx tsc --noEmit` already gates every CI workflow before `next build` starts.
    ignoreBuildErrors: true,
  },
  // Local `npm run dev` uses Turbopack; production builds use webpack (config below).
  // Same as the webpack alias: the app does not use unzipper's optional S3 v3 helper.
  turbopack: {
    resolveAlias: {
      '@aws-sdk/client-s3': './lib/stubs/empty-module.js',
      // pptxgenjs (PowerPoint downloads) names these for Node only; the browser never calls them.
      'node:fs': { browser: './lib/stubs/empty-module.js' },
      'node:https': { browser: './lib/stubs/empty-module.js' },
    },
  },
  // Vehicle photo background removal (lib/vehicle/cutout.ts) runs a WebAssembly model on the server.
  // Keep these packages out of the bundle and ship the .wasm files with the standalone build.
  serverExternalPackages: ['onnxruntime-web', 'sharp'],
  outputFileTracingIncludes: {
    // vehicle picture routes (cut-outs on the server, and the runtime the picture library sends to the browser)
    '/api/vehicle/**': [
      // cutout.ts imports the runtime at run time (hidden from the bundler), so ship what Node needs to
      // resolve it: the package manifest, its Node entry, the .wasm, and its one runtime dependency
      './node_modules/onnxruntime-web/package.json',
      './node_modules/onnxruntime-web/dist/ort.node.min.*',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
      './node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
      './node_modules/onnxruntime-web/dist/ort.wasm.min.mjs',
      './node_modules/onnxruntime-common/**/*',
    ],
  },
  generateBuildId: async () => {
    return process.env.GIT_COMMIT || process.env.NEXT_PUBLIC_GIT_COMMIT || 'production';
  },
  // R3: Disable on-the-fly image optimization to eliminate Sharp/libvips CPU spikes on Hostinger
  images: {
    unoptimized: true,
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '30mb',
    },
    proxyClientMaxBodySize: '50mb',
    agentUpgrade: 'security',
    // Build workers. Next defaults to (CPU count - 1): 63 on the shared Hostinger server, which
    // exhausts the account's thread limit ("OS can't spawn worker thread", os error 11), aborts the
    // build and leaves the live app unable to spawn (503) while it runs. Override with NEXT_BUILD_CPUS.
    cpus: Number(process.env.NEXT_BUILD_CPUS) || 2,
  },
  webpack: (config, { dev, isServer, webpack }) => {
    // pptxgenjs (PowerPoint downloads) names these for Node only; the browser never calls them.
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:(fs|https)$/, require.resolve('./lib/stubs/empty-module.js')));
    }
    // The app does not use unzipper's optional S3 v3 helper.
    config.resolve.alias['@aws-sdk/client-s3'] = false;
    if (dev) {
      config.watchOptions = {
        poll: false,
        aggregateTimeout: 300,
      };
    }
    return config;
  },
  poweredByHeader: false,
  compress: true,
  async redirects() {
    return [
      { source: '/hod-meet', destination: '/leadership-action-meeting', permanent: true },
      { source: '/hod-meet/:path*', destination: '/leadership-action-meeting/:path*', permanent: true },
    ];
  },
  async headers() {
    const isProd = process.env.NODE_ENV === 'production';
    return [
      ...(isProd
        ? [
            {
              source: '/_next/static/(.*)',
              headers: [
                {
                  key: 'Cache-Control',
                  value: 'public, max-age=31536000, immutable',
                },
              ],
            },
          ]
        : []),
      {
        source: '/_next/image(.*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
      {
        source: '/((?!_next/static|_next/image|favicon.ico|dashboards/[a-z0-9-]+/static/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff|woff2|ico)$).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          },
          {
            key: 'CDN-Cache-Control',
            value: 'no-store',
          },
          {
            key: 'Surrogate-Control',
            value: 'no-store',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'Expires',
            value: '0',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-XSS-Protection',
            value: '1; mode=block',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), geolocation=(), browsing-topics=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' data: https://fonts.gstatic.com",
              "img-src 'self' data: blob: https://*.supabase.co https://chandakgroup.tech https://lh3.googleusercontent.com",
              "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://chandakgroup.tech",
              "frame-src 'self' blob: https://*.supabase.co https://chandakgroup.tech",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
