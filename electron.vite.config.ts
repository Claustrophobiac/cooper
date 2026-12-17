import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    // The optional trackpad binding is only installed on macOS.
    build: { rollupOptions: { external: ['macos-haptics'] } }
  },
  preload: {
    build: {
      // Sandboxed preloads can't require node_modules, so bundle this one in.
      externalizeDeps: { exclude: ['electron-chrome-extensions', '@mozilla/readability', 'dompurify'] },
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          page: resolve(__dirname, 'src/preload/page.ts'),
          'adblock-cosmetics': resolve(__dirname, 'src/preload/adblock-cosmetics.ts'),
          'extension-browser': resolve(__dirname, 'src/preload/extension-browser.ts')
        }
      }
    }
  },
  renderer: {
    plugins: [react()],
    optimizeDeps: {
      include: ['react', 'react-dom/client', 'motion/react']
    },
    build: {
      minify: true
    }
  }
})
