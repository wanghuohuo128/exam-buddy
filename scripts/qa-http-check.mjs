/**
 * 开发服务器冒烟检查（PWA 静态资源是否可访问）。
 *
 * 用法：先 `npm run dev`（或 `npm run preview`），再
 *   node scripts/qa-http-check.mjs [baseUrl]
 * 默认检查 http://localhost:5173；结果直接打印到 stdout。
 */

const base = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '');
const PATHS = ['/', '/manifest.webmanifest', '/sw.js'];

async function check(path) {
  const url = `${base}${path}`;
  try {
    const res = await fetch(url);
    const text = await res.text();
    return {
      url,
      status: res.status,
      contentType: res.headers.get('content-type'),
      length: text.length,
      title: (text.match(/<title>([\s\S]*?)<\/title>/) || [])[1],
      hasMount: text.includes('id="root"') || text.includes("id='root'"),
    };
  } catch (error) {
    return { url, error: String(error) };
  }
}

const results = [];
for (const path of PATHS) {
  results.push(await check(path));
}

console.log(JSON.stringify(results, null, 2));

const failed = results.filter((item) => item.error || item.status !== 200);
if (failed.length > 0) {
  console.error(`\n[qa-http-check] ${failed.length}/${results.length} 项未通过`);
  process.exitCode = 1;
}
