import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Load env variables from the client directory
  const env = loadEnv(mode, __dirname, '');

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || env.VITE_SUPABASE_URL || env.SUPABASE_URL || '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '';

  const isProd = mode === 'production';

  // Vite 8 plugin: inject a console noop at the top of the entry bundle in production
  const silenceConsolePlugin = {
    name: 'silence-console',
    banner() {
      if (!isProd) return '';
      return `(function(){var n=function(){};window.console={log:n,warn:n,error:n,info:n,debug:n,group:n,groupEnd:n,groupCollapsed:n,time:n,timeEnd:n,trace:n};})();`;
    }
  };

  // Vite plugin to safely replace localStorage with window.safeLocalStorage in all files except the fallback utility itself
  const replaceLocalStoragePlugin = {
    name: 'replace-localstorage',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('storageFallback.js') || id.includes('env.mjs') || id.includes('vite/dist/client')) {
        return null;
      }
      if (
        id.endsWith('.js') ||
        id.endsWith('.jsx') ||
        id.endsWith('.ts') ||
        id.endsWith('.tsx') ||
        id.endsWith('.mjs') ||
        id.includes('node_modules')
      ) {
        return {
          code: code.replace(/\blocalStorage\b/g, 'window.safeLocalStorage'),
          map: null
        };
      }
      return null;
    }
  };

  return {
    plugins: [
      react(),
      basicSsl(),
      replaceLocalStoragePlugin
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
      sourcemap: true,
      rollupOptions: {
        plugins: [],
        input: {
          main: './index.html',
          cricket: './cricket.html',
          sports: './sports.html'
        },
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('three')) {
                return 'vendor-three';
              }
              if (id.includes('react') || id.includes('scheduler')) {
                return 'vendor-react';
              }
              return 'vendor-libs';
            }
          }
        }
      }
    }
  };
})
