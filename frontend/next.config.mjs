/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/', destination: '/lobby', permanent: false }];
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.MATRIX_API_ORIGIN || 'http://127.0.0.1:3001'}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
