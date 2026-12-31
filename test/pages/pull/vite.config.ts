import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Pull to refresh's test page: `npx vite test/pages/pull`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
