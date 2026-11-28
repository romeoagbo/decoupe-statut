import { defineConfig } from "vite";

export default defineConfig({
  // Chemins relatifs : le dossier dist/ fonctionne sur n'importe quel hébergeur statique (GitHub Pages, Netlify…).
  base: "./",
  // ffmpeg.wasm crée son propre Web Worker ; le pré-bundling de Vite le casse.
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
  worker: { format: "es" },
});
