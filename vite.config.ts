import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(({mode}) => {
  const isProd = mode === 'production';
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'generate-absolute-seo-files',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;
          const rawSiteUrl = (process.env.VITE_SITE_URL || process.env.APP_URL || '').trim();
          const siteUrl = /^https?:\/\//i.test(rawSiteUrl) ? rawSiteUrl.replace(/\/+$/, '') : '';
          const lastmod = new Date().toISOString().slice(0, 10);

          const sitemapPath = path.join(distDir, 'sitemap.xml');
          if (fs.existsSync(sitemapPath)) {
            let xml = fs.readFileSync(sitemapPath, 'utf8');
            xml = xml.replace(/<url><loc>(\/[^<]*)<\/loc>/g, (_m, route: string) => {
              const loc = siteUrl ? `${siteUrl}${route}` : route;
              return `<url><loc>${loc}</loc><lastmod>${lastmod}</lastmod>`;
            });
            fs.writeFileSync(sitemapPath, xml, 'utf8');
          }

          if (siteUrl) {
            const robotsPath = path.join(distDir, 'robots.txt');
            if (fs.existsSync(robotsPath)) {
              let robots = fs.readFileSync(robotsPath, 'utf8');
              robots = robots.replace(/^Sitemap:\s*\/sitemap\.xml$/m, `Sitemap: ${siteUrl}/sitemap.xml`);
              fs.writeFileSync(robotsPath, robots, 'utf8');
            }

            const htmlPath = path.join(distDir, 'index.html');
            if (fs.existsSync(htmlPath)) {
              let html = fs.readFileSync(htmlPath, 'utf8');
              html = html.replace(
                /content="\/pwa-512x512\.png"/g,
                `content="${siteUrl}/pwa-512x512.png"`
              );
              html = html.replace(
                /"logo":\s*"\/pwa-512x512\.png"/g,
                `"logo": "${siteUrl}/pwa-512x512.png"`
              );
              html = html.replace(
                /"target":\s*"\/\?q=\{search_term_string\}"/g,
                `"target": "${siteUrl}/?q={search_term_string}"`
              );
              if (!html.includes('rel="canonical"')) {
                html = html.replace(
                  '</head>',
                  `  <link rel="canonical" href="${siteUrl}/" />\n    <meta property="og:url" content="${siteUrl}/" />\n  </head>`
                );
              }
              fs.writeFileSync(htmlPath, html, 'utf8');
            }
          }
        },
      },
    ],
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'react-router-dom',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: !isProd,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/firebase')) return 'firebase-vendor';
            if (id.includes('node_modules/pdfjs-dist') || id.includes('node_modules/pdf-lib')) {
              return 'pdf-vendor';
            }
            if (
              id.includes('node_modules/xlsx') ||
              id.includes('node_modules/docx') ||
              id.includes('node_modules/pptxgenjs') ||
              id.includes('node_modules/mammoth')
            ) {
              return 'office-vendor';
            }
            if (id.includes('node_modules/tesseract.js')) return 'ocr-vendor';
          },
        },
      },
    },
    server: {
      hmr: false,
      watch: null,
      headers: {
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
        'Content-Security-Policy': "frame-ancestors 'self' https://aistudio.google.com https://*.google.com",
      },
    },
    preview: {
      headers: {
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-Frame-Options': 'DENY',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob: https://apis.google.com https://www.gstatic.com https://cdn.jsdelivr.net https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep2.adtrafficquality.google https://fundingchoicesmessages.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com https://cdn.jsdelivr.net data:; img-src 'self' data: blob: https:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://translate.googleapis.com https://api.mymemory.translated.net https://cdn.jsdelivr.net https://fonts.gstatic.com https://fonts.googleapis.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://fundingchoicesmessages.google.com wss://*.firebaseio.com; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://googleads.g.doubleclick.net https://tpc.googlesyndication.com https://ep2.adtrafficquality.google https://www.google.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
      },
    },
  };
});
