import { babel } from '@rollup/plugin-babel';
import { compression } from 'vite-plugin-compression2';
import { fileURLToPath } from 'node:url';
import { imagetools } from 'vite-imagetools';
import { readFileSync, statSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import { dirname, resolve } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const previewCertDir = '/home/ubuntu/.local/share/se7en-certbot/config/live/161.104.106.93';

export default defineConfig(({ isPreview, mode }) => {
  const { VITE_BACKEND_URL: backendUrl } = loadEnv(mode, process.cwd(), 'VITE_');
  const gatewayProxy = { target: backendUrl, changeOrigin: true };

  return {
    plugins: [
      {
        name: 'cache-versioned-assets',
        configurePreviewServer(server) {
          const dist = resolve(server.config.root, server.config.build.outDir);
          server.middlewares.use((req, res, next) => {
            const path = req.url?.split('?')[0] ?? '';
            if (
              (req.method === 'GET' || req.method === 'HEAD') &&
              /^\/assets\/(js|css)\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(path) &&
              statSync(resolve(dist, path.slice(1)), { throwIfNoEntry: false })?.isFile()
            ) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
            next();
          });
        },
      },
      {
        ...babel({
          babelHelpers: 'bundled',
          extensions: ['.js', '.ts'],
          include: 'src/**/*',
        }),
        enforce: 'post',
      },
      imagetools({
        defaultDirectives: (url) => {
          if (url.searchParams.has('convert')) {
            return new URLSearchParams({
              format: 'webp',
              quality: '80',
            });
          }
          return new URLSearchParams();
        },
      }),

      compression({
        algorithm: 'gzip',
        threshold: 1024,
        include: /\.(js|css|html|json|svg)$/i,
        deleteOriginalAssets: false,
      }),
    ],

    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
        '@styles': resolve(__dirname, 'src/styles'),
      },
    },

    css: {
      preprocessorOptions: {
        scss: {
          additionalData: `
            @use "@styles/variables" as *;
            @use "@styles/mixins" as *;
          `,
          silenceDeprecations: ['legacy-js-api'],
        },
      },
      modules: {
        localsConvention: 'camelCaseOnly',
      },
    },

    server: {
      port: 3000,
      open: true,
      // Docker Compose exposes the gateway. The VM also supports direct service ports.
      proxy: backendUrl
        ? {
            '/api/v1': { ...gatewayProxy, ws: true },
            '/uploads/': gatewayProxy,
          }
        : {
            '^/api/v1/ws': {
              target: 'http://127.0.0.1:8020',
              changeOrigin: true,
              ws: true,
              rewrite: (path) => path.replace(/^\/api\/v1/, ''),
            },
            '^/api/v1/(auth|profile|contacts|users|csrf)(/|\\?|$)': {
              target: 'http://127.0.0.1:8010',
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api\/v1/, ''),
            },
            '^/api/v1/(chats(/|\\?|$)|messages(/|\\?|$)|channels(/|\\?|$))': {
              target: 'http://127.0.0.1:8020',
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api\/v1/, ''),
            },
            '^/api/v1': {
              target: 'http://127.0.0.1:8020',
              changeOrigin: true,
              rewrite: (path) => path.replace(/^\/api\/v1/, ''),
            },
            '/uploads/': {
              target: 'http://127.0.0.1:8030',
              changeOrigin: true,
            },
          },
    },

    build: {
      outDir: 'dist',
      emptyOutDir: true,
      minify: 'esbuild',
      sourcemap: false,
      chunkSizeWarningLimit: 500,

      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
        },
        output: {
          entryFileNames: 'assets/js/[name]-[hash].js',
          chunkFileNames: 'assets/js/[name]-[hash].js',
          assetFileNames: (assetInfo) => {
            const name = assetInfo.name || '';
            if (/\.(css)$/.test(name)) return 'assets/css/[name]-[hash][extname]';
            if (/\.(png|jpe?g|gif|svg|webp|ico|avif)$/.test(name))
              return 'assets/images/[name]-[hash][extname]';
            if (/\.(woff2?|eot|ttf|otf)$/.test(name)) return 'assets/fonts/[name]-[hash][extname]';
            if (/\.(mp4|webm|ogg|mp3|wav|flac|aac)$/.test(name))
              return 'assets/media/[name]-[hash][extname]';
            return 'assets/[name]-[hash][extname]';
          },
          manualChunks: (id) => {
            if (id.includes('node_modules')) {
              return 'vendor';
            }
          },
        },
      },
    },

    preview: {
      port: 4173,
      open: true,
      https: isPreview
        ? {
            cert: readFileSync(resolve(previewCertDir, 'fullchain.pem')),
            key: readFileSync(resolve(previewCertDir, 'privkey.pem')),
          }
        : undefined,
    },
  };
});
