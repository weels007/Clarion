import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Hash routing keeps every deep link working on static hosting: the app is a
// single document, and the route lives after the `#`.
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});
