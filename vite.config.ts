import { defineConfig } from 'vite';

export default defineConfig({
  // 相對路徑：放在任何子目錄下都能直接開
  base: './',
  build: {
    minify: false,
    modulePreload: false,
    rollupOptions: {
      output: { entryFileNames: 'game.js', assetFileNames: '[name][extname]' },
    },
  },
});
