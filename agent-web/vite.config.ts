import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// A second checkout can run beside the default instance on its own API port.
const api = `http://127.0.0.1:${process.env.AGENT_API_PORT ?? 18888}`;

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
      "/mcp": { target: api, changeOrigin: true },
      "/ag-ui": api,
    },
  },
  test: {
    environment: "node",
  },
});
