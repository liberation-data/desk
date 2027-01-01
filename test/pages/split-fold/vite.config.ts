import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The fold's test page (desk#613): `npx vite test/pages/split-fold`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
