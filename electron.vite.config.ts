import react from '@vitejs/plugin-react'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build, type Plugin } from 'vite'
import { defineConfig } from 'electron-vite'

function findNodeIncludeDir(): string {
  const candidates = [
    resolve(dirname(process.execPath), '../include/node'),
    process.config?.variables && 'node_prefix' in process.config.variables
      ? resolve(String(process.config.variables.node_prefix), 'include/node')
      : '',
    '/usr/local/include/node',
    '/opt/homebrew/include/node'
  ].filter(Boolean)
  const hit = candidates.find((dir) => existsSync(join(dir, 'node_api.h')))
  if (!hit) throw new Error('Could not locate node_api.h to build pip-panel.node')
  return hit
}

let cachedPipPanel: { sourceText: string; binary: Buffer } | null = null

function compileMacPipPanel(sourcePath: string): Buffer {
  const sourceText = readFileSync(sourcePath, 'utf8')
  if (cachedPipPanel && cachedPipPanel.sourceText === sourceText) return cachedPipPanel.binary
  const includeDir = findNodeIncludeDir()
  const workDir = mkdtempSync(join(tmpdir(), 'cooper-pip-panel-'))
  try {
    const outPath = join(workDir, 'pip-panel.node')
    execFileSync(
      'clang++',
      [
        '-std=c++17',
        '-ObjC++',
        '-fobjc-arc',
        '-O2',
        '-shared',
        '-undefined',
        'dynamic_lookup',
        '-mmacosx-version-min=12.0',
        '-arch',
        'arm64',
        '-arch',
        'x86_64',
        `-I${includeDir}`,
        '-framework',
        'Cocoa',
        sourcePath,
        '-o',
        outPath
      ],
      { stdio: 'inherit' }
    )
    const binary = readFileSync(outPath)
    cachedPipPanel = { sourceText, binary }
    return binary
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
}

/**
 * Makes electron-chrome-web-store verify CRX3 signatures and extract ZIPs safely
 * (without adm-zip), which it has no options for. Fails the build if its code changes.
 */
function checkExtensionSignatures(): Plugin {
  const parseCall = 'return parseCrx(crxBuffer);'
  const unpackRe = /const zip = new (?:AdmZip|import_adm_zip\.default)\(crx\.contents\);\s*zip\.extractAllTo\(destPath,\s*true\);/g
  let done = false
  return {
    name: 'cooper-extension-signatures',
    transform(code, id) {
      if (!/electron-chrome-web-store\/dist\/(esm|cjs)\/browser\/index\.m?js$/.test(id.replaceAll('\\', '/'))) return
      if (code.split(parseCall).length !== 2) this.error('electron-chrome-web-store changed how it reads extensions')
      const unpackMatches = code.match(unpackRe)
      if (!unpackMatches || unpackMatches.length !== 1) {
        this.error('electron-chrome-web-store changed how it extracts extensions')
      }
      done = true
      const reader = JSON.stringify(resolve(__dirname, 'src/main/crx.ts'))
      const patched = code
        .replace(parseCall, 'return readSignedCrx(crxBuffer);')
        .replace(unpackRe, 'extractSafeCrxZip(crx.contents, destPath);')
      return { code: `import { readSignedCrx, extractSafeCrxZip } from ${reader};\n${patched}`, map: null }
    },
    generateBundle() {
      if (!done) this.error('Extension signature and extraction checks are missing from the build')
    }
  }
}

export default defineConfig({
  main: {
    // The optional trackpad binding is only installed on macOS.
    // electron-chrome-web-store is bundled so its signature check can be added.
    build: { externalizeDeps: { exclude: ['electron-chrome-web-store'] }, rollupOptions: { external: ['macos-haptics'] } },
    plugins: [checkExtensionSignatures(), {
      name: 'cooper-macos-pip-panel',
      generateBundle() {
        if (process.platform !== 'darwin') return
        const sourcePath = resolve(__dirname, 'src/main/native/pip-panel.mm')
        this.addWatchFile(sourcePath)
        this.emitFile({ type: 'asset', fileName: 'pip-panel.node', source: compileMacPipPanel(sourcePath) })
      }
    }, {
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
