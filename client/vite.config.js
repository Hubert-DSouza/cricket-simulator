import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    basicSsl()
  ],
  server: {
    host: true,
    port: 3000,
    https: true,
    proxy: {
      '/socket.io': {
        target: 'https://localhost:3001',
        secure: false, // bypass SSL issues during proxying
        ws: true
      }
    }
  },
  build: {
    rollupOptions: {
      input: {
        main: './index.html',
        cricket: './cricket.html'
      }
    }
  }
})
