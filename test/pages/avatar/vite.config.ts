import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Avatar's test page (desk#614): `npx vite test/pages/avatar`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
