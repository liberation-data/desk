import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The references test page: `npx vite test/pages/references`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
