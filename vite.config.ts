import crypto from "node:crypto";
// Node 16 crypto polyfill
if (!(crypto as any).getRandomValues && (crypto as any).webcrypto) {
  (crypto as any).getRandomValues = (crypto as any).webcrypto.getRandomValues.bind((crypto as any).webcrypto);
}

import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

// https://vite.dev/config/
// base: the URL path the app is served under — "/" locally; the production build sets
// VITE_BASE_PATH=/algo-2/ (.env.production) because it's served at finedgealgo.com/algo-2.
export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, process.cwd(), "").VITE_BASE_PATH || "/",
  server: {
    host: true,
    allowedHosts: [".ngrok-free.app", ".ngrok.app", ".ngrok.io"],
  },
  plugins: [
    react(),
    svgr({
      svgrOptions: {
        icon: true,
        // This will transform your SVG to a React component
        exportType: "named",
        namedExport: "ReactComponent",
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 30000,
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === "EVAL" && warning.id?.includes("react-jvectormap")) return;
        warn(warning);
      },
    },
  },
  esbuild: {
    logOverride: { "css-syntax-error": "silent" },
  },
}));
