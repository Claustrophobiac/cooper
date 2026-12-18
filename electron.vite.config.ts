import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { build } from 'vite'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    // The optional trackpad binding is only installed on macOS.
    build: { rollupOptions: { external: ['macos-haptics'] } },
    // Keep the CLI standalone. Sharing chunks with Electron can run the CLI at browser startup.
    plugins: [{
      name: 'cooper-agent-helper',
      async generateBundle() {
        const output = await build({
          configFile: false,
          logLevel: 'error',
          build: {
            ssr: resolve(__dirname, 'src/tools/agent.ts'),
            write: false,
            rollupOptions: { output: { format: 'cjs', codeSplitting: false } }
          },
          ssr: { noExternal: true }
        })
        const result = Array.isArray(output) ? output[0] : output
        if (!('output' in result) || result.output.length !== 1 || result.output[0].type !== 'chunk') {
          throw new Error('Expected a standalone Cooper agent helper')
        }
        this.emitFile({ type: 'asset', fileName: 'agent.js', source: result.output[0].code })
      }
    }]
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
