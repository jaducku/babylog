import preact from "@preact/preset-vite";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Bundles the MCP App view into one self-contained HTML file: dist/ui/app.html
export default defineConfig({
  root: "ui",
  plugins: [preact(), viteSingleFile()],
  build: { outDir: "../dist/ui", emptyOutDir: true },
});
