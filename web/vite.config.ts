import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Relative asset base: the same bundle serves from localhost AND from
  // GitHub Pages (https://hasanasgap.github.io/qnx-imagelens/), where the
  // site lives under a /qnx-imagelens/ subpath.
  base: "./",
  server: {
    port: 5173,
    host: "127.0.0.1",
  },
});
