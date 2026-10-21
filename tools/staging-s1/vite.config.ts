import {defineConfig} from 'vite';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  // Completely separate from the VQC application root and its .env files.
  root:here,
  envDir:false,
  publicDir:false,
  server:{host:'127.0.0.1',port:4177,strictPort:true},
  preview:{host:'127.0.0.1',port:4177,strictPort:true},
  build:{outDir:'dist',emptyOutDir:true,copyPublicDir:false},
  define:{'process.env.NODE_ENV':JSON.stringify('production')}
});
