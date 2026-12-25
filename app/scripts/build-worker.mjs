import { rmSync } from "node:fs";
import { build, normalizePath, transformWithOxc } from "vite";

const outDir = "dist/main";
const assetsDir = "worker-assets";
const pi = "@earendil-works/pi-coding-agent";

rmSync(`${outDir}/${assetsDir}`, { recursive: true, force: true });
await build({
  configFile: false,
  publicDir: false,
  ssr: { noExternal: true, external: ["@embedpdf/pdfium", "@embedpdf/engines/pdfium"] },
  plugins: [
    {
      name: "pi-module-url",
      transform: {
        filter: { code: "import.meta.url" },
        handler(code, id) {
          const file = normalizePath(id).split(`/node_modules/${pi}/`)[1];
          if (!file) return;
          const url = `new URL(${JSON.stringify(`../${file}`)}, import.meta.resolve("${pi}")).href`;
          return transformWithOxc(`const piModuleUrl = ${url};\n${code}`, id, {
            define: { "import.meta.url": "piModuleUrl" },
          });
        },
      },
    },
  ],
  build: { ssr: "src/main/worker.ts", target: "node24", outDir, assetsDir, emptyOutDir: false },
});
