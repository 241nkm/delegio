import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' — чтобы сборка работала и на GitHub Pages в подпапке, и локально
export default defineConfig({
  base: './',
  plugins: [react()],
  // Поток модели умного помощника собирается как ES-модуль: WebLLM внутри грузит части динамически
  worker: { format: 'es' },
})
