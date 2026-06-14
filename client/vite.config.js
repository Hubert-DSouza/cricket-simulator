import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// Read env variables during build (supporting both prefixed and non-prefixed on Render)
const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    basicSsl()
  ],
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey)
  },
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
        cricket: './cricket.html',
        sports: './sports.html'
      }
    }
  }
})
