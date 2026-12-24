import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Hot reload needs inline scripts and a socket. The packaged app keeps the strict policy of index.html.
const devCsp = { name: 'dev-csp', apply: 'serve' as const, transformIndexHtml: (html: string) => html.replace(/<meta http-equiv[^>]+>/, '') }

export default defineConfig({
  main: {
    define: { 'process.env.AIRFLOW_GITHUB_CLIENT_ID': JSON.stringify(process.env.AIRFLOW_GITHUB_CLIENT_ID ?? '') },
    build: { externalizeDeps: false, rollupOptions: { input: 'src/main/index.ts', external: ['electron', 'bufferutil', 'utf-8-validate'], output: { format: 'es', entryFileNames: 'index.js' } } }
  },
  preload: { build: { externalizeDeps: false, rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: { root: 'src/renderer', plugins: [react(), devCsp], build: { rollupOptions: { input: 'src/renderer/index.html' }, assetsInlineLimit: 0, minify: true } }
})
