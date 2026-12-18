import { build } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'

// Electron fixtures bundle current TSX independently. Compile matching CSS without touching dist.
export async function rendererStyles(root, scratch) {
  const { output } = await build({
    root, configFile: false, envDir: false, publicDir: false, logLevel: 'error', plugins: [tailwindcss()],
    build: { write: false, rollupOptions: { input: join(root, 'src/index.css') } },
  })
  const css = output.find(asset => asset.fileName.endsWith('.css'))
  if (!css) throw new Error('No renderer stylesheet emitted')
  await writeFile(join(scratch, 'renderer.css'), css.source)
}
