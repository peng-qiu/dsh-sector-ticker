// 回归测试：新浪 CDN 会在新旧快照之间来回切换（报价时间倒退），
// 只应接受报价时间不倒退的样本，否则显示价格会"一高一低"跳动。
// 用法: node test/gold-filter.mjs
const realFetch = globalThis.fetch;
const PORT = '8797';
process.env.DSH_SECTOR_TICKER_PORT = PORT;

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
process.env.DSH_SECTOR_TICKER_DATA = mkdtempSync(join(tmpdir(), 'dsh-gold-test-'));

// 价格, 昨收, 报价时间, 日期 —— 模拟 CDN 返回乱序快照
const seq = [
  ['3608.51', '3624.21', '09:26:00', '2026-12-24'],
  ['3613.48', '3624.21', '09:18:00', '2026-12-24'], // 旧快照
  ['3613.48', '3624.21', '09:18:00', '2026-12-24'],
  ['3613.52', '3624.21', '09:19:00', '2026-12-24'], // 仍旧
  ['3612.00', '3624.21', '09:20:00', '2026-12-24'], // 仍旧
  ['3613.48', '3624.21', '09:18:00', '2026-12-24'], // 又回到旧
];
let i = 0;
const resp = (o, isText = false) => ({
  ok: true, status: 200, json: async () => o, text: async () => (isText ? o : JSON.stringify(o)),
});
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.startsWith('http://127.0.0.1')) return realFetch(u, opts);
  if (u.includes('hq.sinajs.cn')) {
    const s = seq[Math.min(i, seq.length - 1)];
    i++;
    const txt = `var hf_XAU="${s[0]},${s[1]},${s[0]},${s[0]},3630,3600,${s[2]},${s[1]},0,0,0,0,${s[3]},x";\n`
      + `var gds_AUTD="779.60,0,779.50,779.58,781.34,771.80,${s[2]},778.62,778.50,6952,1,6,${s[3]},y";`;
    return resp(txt, true);
  }
  return resp({});
};

const mod = await import('../index.js');
const cleanups = [];
const ctx = { effect(f) { try { cleanups.push(f()); } catch { /* ignore */ } } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) failed++;
};

mod.apply(ctx);

const prices = [];
for (let k = 0; k < 6; k++) {
  await sleep(3100);
  const r = await realFetch(`http://127.0.0.1:${PORT}/api/state`, { signal: AbortSignal.timeout(3000) });
  const j = await r.json();
  prices.push(j.gold?.price);
  console.log('  sample', k, 'price', j.gold?.price, 'quoteAt', j.gold?.quoteAt, 'autd', j.gold?.autd);
}

const uniq = [...new Set(prices.filter((p) => p !== undefined))];
check('价格不跳动', uniq.length === 1 && uniq[0] === 3608.51, JSON.stringify(prices));
check('只保留最新报价', prices.every((p) => p === 3608.51));

for (const c of cleanups) { try { await c?.(); } catch { /* ignore */ } }
console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
