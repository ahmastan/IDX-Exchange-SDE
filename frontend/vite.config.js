import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Where /api requests are forwarded during development. Defaults to the
// Express server on port 5000; set API_PROXY_TARGET to point elsewhere (e.g.
// when macOS AirPlay Receiver is holding port 5000).
const apiTarget = process.env.API_PROXY_TARGET || "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  // Vite only exposes VITE_* variables to the browser by default. The guide
  // uses CRA's REACT_APP_ prefix (REACT_APP_GOOGLE_MAPS_API_KEY), so allow
  // both. Anything with these prefixes ends up in the shipped JavaScript, so
  // never give a secret one of them.
  envPrefix: ["VITE_", "REACT_APP_"],
  server: {
    // The guide's data flow puts React on port 3000. strictPort makes Vite
    // fail loudly instead of silently moving to 3001 if 3000 is taken.
    port: 3000,
    strictPort: true,
    // The browser only ever talks to localhost:3000, and Vite forwards /api/*
    // to Express. This is the Vite equivalent of CRA's "proxy" field in
    // package.json, and it only applies to the dev server.
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
    },
  },
  // Vitest reads this block. jsdom gives tests a fake browser DOM to render
  // React components into.
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
    // npm run test:coverage. Measures application code only; the run fails if
    // statements or lines drop below the 70% target.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{js,jsx}"],
      exclude: ["src/**/*.test.{js,jsx}", "src/test/**", "src/main.jsx"],
      reporter: ["text", "html"],
      thresholds: { statements: 70, lines: 70 },
    },
  },
});
