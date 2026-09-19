import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Vite 构建配置。
 * - base './'：PWA 需要相对路径，便于任意子目录托管。
 * - '@' 别名指向 src。
 * - vitest 复用同一份配置，领域层为纯函数，使用 node 环境即可。
 * - allowedHosts：Vite 5.4.12 起默认按 Host 头拦截（DNS rebinding 防护），
 *   经内网穿透域名访问会返回 403「Blocked request」。手机调试用隧道时把
 *   这些隧道域名加进白名单，避免每次都要手改配置。
 */
const TUNNEL_HOSTS = ['.lhr.life', '.localhost.run', '.trycloudflare.com', '.loca.lt'];

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // host: true → 同时监听局域网地址（手机同 Wi-Fi 直连 http://<本机IP>:5173）
  server: { host: true, allowedHosts: TUNNEL_HOSTS },
  preview: { host: true, allowedHosts: TUNNEL_HOSTS },
  build: {
    target: 'es2020',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
  },
});
