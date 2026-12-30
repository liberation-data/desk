import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The sidebar's test page: `npx vite test/pages/sidebar`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
