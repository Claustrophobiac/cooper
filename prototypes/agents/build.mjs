// Run from the repo root with node prototypes/agents/build.mjs.
// Bundle the same sidebar React tree and styles that ship in Cooper, with a local fixture bridge.
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { readFile, writeFile } from 'node:fs/promises'
const dir = import.meta.dirname
const bundle = await build({
  configFile: false,
  plugins: [react()],
  build: {
    modulePreload:false, write: false, cssCodeSplit: false, assetsInlineLimit: Infinity,
    rollupOptions: { input: dir + '/demo.tsx', output: { format: 'iife', codeSplitting: false } }
  }
})
const output = bundle.output
const script = output.find(part => part.type === 'chunk').code
const css = output.find(part => part.fileName.endsWith('.css')).source
const template = await readFile(dir + '/canvas.html', 'utf8')
const dark = await readFile('src/renderer/src/styles.css', 'utf8')
const tokens = dark.split(":root:not([data-theme='light']) {")[1].split('}')[0]
await writeFile(dir + '/../agent-indicators.html', template
  .replace('/* styles */', () => css + '\n:root[data-theme=dark]{' + tokens + '}')
  .replace('/* renderer */', () => script.replaceAll('</script', '<\\/script')))
