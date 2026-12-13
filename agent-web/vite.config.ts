import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "a2ui", test: /node_modules\/@a2ui\// },
            { name: "mcp", test: /node_modules\/@modelcontextprotocol\// },
            { name: "react", test: /node_modules\/(react|react-dom|scheduler)\// },
          ],
        },
      },
    },
  },
  server: {
    allowedHosts: process.env.TAILNET_HOST ? ["framework", process.env.TAILNET_HOST] : [],
    proxy: {
      "/mcp": { target: "http://127.0.0.1:18888", changeOrigin: true },
      "/ag-ui": "http://127.0.0.1:18888",
    },
  },
  test: {
    environment: "node",
  },
});
