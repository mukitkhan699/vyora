import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

// Vendor libraries that change infrequently are split into their own chunk so
// browser caching is preserved when only application code changes.
const VENDOR_CHUNKS = [
  'react',
  'react-dom',
  'socket.io-client',
  'lucide-react',
  'motion',
  'livekit-client',
];

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: ['socket.io-client'],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              for (const vendor of VENDOR_CHUNKS) {
                if (id.includes(`node_modules/${vendor}`)) {
                  return `vendor-${vendor}`;
                }
              }
              return 'vendor-other';
            }
            return undefined;
          },
          chunkFileNames: (chunkInfo) => {
            const facadeModuleId = chunkInfo.facadeModuleId ?? '';
            if (facadeModuleId.includes('node_modules')) {
              return 'assets/vendor-[name].[hash].js';
            }
            return 'assets/[name].[hash].js';
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},

      // ✅ Allow Cloudflare quick-tunnel hostnames (and common free tunnels).
      // Leading dot = any subdomain of that domain.
      allowedHosts: [
        '.trycloudflare.com',
        '.duckdns.org',
        'localhost',
        '127.0.0.1',
      ],
    },
  };
});
