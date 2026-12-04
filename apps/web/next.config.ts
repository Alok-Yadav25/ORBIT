import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import webpack from "webpack";

const emptyModulePath = path.resolve(__dirname, "src/lib/empty-module.ts");
const satPkgLink = path.resolve(__dirname, "node_modules/satellite.js");
const satPkgRealDir = fs.existsSync(satPkgLink) ? fs.realpathSync(satPkgLink) : satPkgLink;

if (process.env.VERCEL && !process.env.NEXT_PUBLIC_API_URL?.trim()) {
  throw new Error("Set NEXT_PUBLIC_API_URL to the hosted API origin before building on Vercel.");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: ["@orbit/contracts", "@orbit/design-tokens", "three"],
  images: {
    unoptimized: true,
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.plugins.push(
        new webpack.DefinePlugin({
          CESIUM_BASE_URL: JSON.stringify("/cesium"),
        }),
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          resource.request = resource.request.replace(/^node:/, "");
        }),
      );
      config.resolve.alias = {
        ...config.resolve.alias,
        "@spz-loader/core": emptyModulePath,
        "#wasm-single-thread": emptyModulePath,
        "#wasm-multi-thread": emptyModulePath,
        [path.join(satPkgRealDir, "dist/wasm/index.js")]: emptyModulePath,
        [path.join(satPkgRealDir, "dist/wasm/runtimes/index.js")]: emptyModulePath,
        [path.join(satPkgRealDir, "wasm-build/base-release/index.js")]: emptyModulePath,
        [path.join(satPkgRealDir, "wasm-build/pthreads-release/index.js")]: emptyModulePath,
      };
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
        worker_threads: false,
        module: false,
      };
    }
    return config;
  },
};

export default nextConfig;
