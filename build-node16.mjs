// Node 16 compatibility polyfills
import crypto from "node:crypto";
if (!crypto.getRandomValues && crypto.webcrypto) {
  crypto.getRandomValues = crypto.webcrypto.getRandomValues.bind(crypto.webcrypto);
}
if (!globalThis.structuredClone) {
  globalThis.structuredClone = (obj) => JSON.parse(JSON.stringify(obj));
}

// run vite build — pass --mode via CLI arg (e.g. node build-node16.mjs live)
const { build } = await import("vite");
const mode = process.argv[2] || "production";
await build({ mode });
