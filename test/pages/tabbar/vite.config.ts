import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The tab bar's test page: `npx vite test/pages/tabbar`, and scripts/tabbar-check.mjs. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
