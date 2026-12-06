import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { colorSchemeScript } from '../../src/core/scheme.js'

export default defineConfig({
  plugins: [
    react(),
    {
      // The remembered scheme, or the garage's dark default, on the page before it paints.
      name: 'garage-color-scheme',
      transformIndexHtml: () => [{ tag: 'script', children: colorSchemeScript('dark'), injectTo: 'head-prepend' }],
    },
  ],
})
