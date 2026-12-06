import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The shell's test page: `npx vite test/pages/shell`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
