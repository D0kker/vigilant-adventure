import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.indexOf('/node_modules/@mui/') >= 0 || id.indexOf('/node_modules/@emotion/') >= 0) return 'material';
          if (id.indexOf('/node_modules/@xyflow/') >= 0) return 'topology';
          if (id.indexOf('/node_modules/react/') >= 0 || id.indexOf('/node_modules/react-dom/') >= 0) return 'react';
        },
      },
    },
  },
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
});
