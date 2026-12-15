/** @type {import('next').NextConfig} */
const nextConfig = {
  // FreeSewing and clipper-lib are plain Node ESM/CJS packages. Keep them out of
  // the server bundle so they load as-is on Vercel's Node runtime.
  serverExternalPackages: [
    '@freesewing/core',
    '@freesewing/core-plugins',
    '@freesewing/hugo', '@freesewing/simon', '@freesewing/teagan', '@freesewing/charlie', '@freesewing/titan',
    '@freesewing/brian',
    '@freesewing/library',
    '@freesewing/models',
    '@freesewing/config',
    '@freesewing/plugin-transform',
    'clipper-lib',
    'pdf-lib',
  ],
}

export default nextConfig
