/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep M0's "build doesn't gate on types" behaviour; type errors still show in the editor.
  // (Next.js 16 no longer lints during `next build`, so no eslint option is needed.)
  typescript: { ignoreBuildErrors: true },
};
export default nextConfig;
