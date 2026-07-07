import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      // Allow importing sibling workspace packages by relative path during dev.
      allow: ['..', '../..'],
    },
  },
});
