import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { startCopyGuard } from '@/lib/copy-guard';

/**
 * 应用入口。
 * 1) 先跑文案负面词守卫（仅 dev）
 * 2) 挂载 React
 * 3) 注册 Service Worker（仅生产）
 */

startCopyGuard(import.meta.env.DEV);

const container = document.getElementById('root');
if (!container) {
  throw new Error('#root not found');
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', document.baseURI).href;
    navigator.serviceWorker.register(swUrl).catch(() => {
      /* 注册失败不影响主流程 */
    });
  });
}
