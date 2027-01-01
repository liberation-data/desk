import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The inset-grouped List's test page (desk#616): `npx vite test/pages/list`. Not shipped and not a sample.
export default defineConfig({ plugins: [react()] })
