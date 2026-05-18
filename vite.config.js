import { defineConfig } from 'vite'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// 新增工具：在这里加一项 input，并在 src/shared/tools-registry.js 中注册
export default defineConfig({
  base: './',
  server: {
    open: true,
    port: 5173,
  },
  build: {
    rollupOptions: {
      input: {
        home:      resolve(__dirname, 'index.html'),
        tileset:   resolve(__dirname, 'src/tools/tileset/index.html'),
        customCut: resolve(__dirname, 'src/tools/custom-cut/index.html'),
      },
    },
  },
})
