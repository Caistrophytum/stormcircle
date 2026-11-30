import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { secureHtml } from "./security-policy";

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  // Keep one unmodified React element pipeline in development. The component
  // tagger injected refs into function components and could corrupt Fast
  // Refresh state, leaving hooks attached to a stale React dispatcher.
  plugins: [react(), {
    name: "stormcircle-browser-security",
    transformIndexHtml: {
      order: "post",
      handler: (html) => secureHtml(html, command === "serve"),
    },
  }],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));
