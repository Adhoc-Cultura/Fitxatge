import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base relativa: funciona a https://usuari.github.io/nom-repositori/ sense configurar res més
export default defineConfig({
  plugins: [react()],
  base: "./",
});
