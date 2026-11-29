import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { storePlugin } from './vite-store';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(async () => {
  // Optional local extras that are not part of the repository (see .gitignore):
  // the Minecraft sticker library. The app works the same without it.
  const extras: PluginOption[] = [];
  const library = path.join(root, 'vite-library.mjs');
  if (existsSync(library)) {
    const module = (await import(pathToFileURL(library).href)) as { libraryPlugin: (root: string) => PluginOption };
    extras.push(module.libraryPlugin(root));
  }
  return {
    // Relative asset paths, so the build runs from any folder — including a
    // GitHub Pages project site at /<repo>/.
    base: './',
    // The store saves songs into ./saved, so every browser shares them.
    plugins: [react(), storePlugin(root), ...extras],
    server: {
      port: 5180,
      strictPort: false,
      // Saved songs and library images are data, not source: writing them must not reload the page.
      watch: { ignored: ['**/saved/**', '**/library/**'] },
    },
    build: {
      target: 'es2022',
      sourcemap: true,
    },
  };
});
