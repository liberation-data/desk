import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The rich text editor's test page: `npx vite test/pages/editor`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
