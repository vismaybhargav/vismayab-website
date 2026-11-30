import type { NextConfig } from "next";
import filament from "filament/package.json";

const nextConfig: NextConfig = {
  devIndicators: false,
  webpack(config, { isServer }) {
    if (!isServer) {
      // MuJoCo uses this Node built-in only when running outside the browser.
      config.resolve.fallback = { ...config.resolve.fallback, module: false };
      // The Filament script loads filament.wasm relative to its own URL.
      config.module.rules.push({
        test: /[\\/]node_modules[\\/]filament[\\/]filament\.(js|wasm)$/,
        type: "asset/resource",
        generator: { filename: `static/filament/${filament.version}/[name][ext]` },
      });
    }
    return config;
  },
};

export default nextConfig;
