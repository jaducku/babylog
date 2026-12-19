import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Bundles the MCP App view into one self-contained HTML file: dist/ui/index.html
export default defineConfig({
  root: "ui",
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: { outDir: "../dist/ui", emptyOutDir: true },
});
