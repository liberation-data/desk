import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The test page for an AppFrame under a sheet (desk#527): `npx vite test/pages/frame-sheet`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
