import process                   from 'node:process'
import { defineConfig, loadEnv } from 'vite'
import react                     from '@vitejs/plugin-react'
import mkcert                    from 'vite-plugin-mkcert'

// HTTPS (via mkcert) so the camera works on tablets: browsers only allow
// getUserMedia on https or localhost. The API is proxied under /api on the same
// origin, so an https page never calls an http API (mixed content) and the
// tablet's address need not be in the backend's CORS list.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [
      react(),
      mkcert(),
    ],
    server: {
      host:  '0.0.0.0',
      port:  5173,
      proxy: {
        '/api': {
          target: env.VITE_PROXY_TARGET || 'http://localhost:3000',
          changeOrigin: false,
          // Same-origin from the browser's point of view: drop Origin so the
          // backend's CORS check does not reject the tablet's address.
          configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
        },
      },
    },
  }
})
