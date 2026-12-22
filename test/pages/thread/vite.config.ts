import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The conversation thread's test page: `npx vite test/pages/thread`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
