import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        background: resolve(__dirname, 'src/background/index.ts'),
      },
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (/node_modules\/(recharts|recharts-scale|react-smooth|victory-vendor|lodash|eventemitter3)\//.test(id)) return 'charts';
          if (id.includes('node_modules/blueimp-md5/')) return 'md5';
          if (id.includes('node_modules/lucide-react/')) return 'icons';
          if (/node_modules\/(react|react-dom|react-is|scheduler)\//.test(id)) return 'react-vendor';
        },
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'background') {
            return 'background.js'
          }
          return 'assets/[name].js'
        },
        chunkFileNames: 'assets/[name].js',
        assetFileNames: (assetInfo) => {
          // 音频文件放入 videos 目录
          if (/\.(mp3|wav|ogg|m4a|aac)$/i.test(assetInfo.name)) {
            return 'audios/[name][extname]'
          }
          // CSS 文件放入 assets 目录
          if (/\.css$/i.test(assetInfo.name)) {
            return 'assets/[name][extname]'
          }
          // logos 图片放入 logos 目录
          if (/logos\/.*\.png$/i.test(assetInfo.name)) {
            return 'logos/[name][extname]'
          }
          return 'assets/[name][extname]'
        },
      },
    },
  },
})
