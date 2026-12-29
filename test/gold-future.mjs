// 回归测试：跨零点时新浪会把上一条 23:59 的报价标成新的一天（未来时间）。
// 若把它写进 lastXauQuoteAt，之后所有真实报价都会被判成"旧快照"丢弃，金价冻结一整天。
// 用法: node test/gold-future.mjs
const realFetch = globalThis.fetch;
const PORT = '8798';
process.env.DSH_SECTOR_TICKER_PORT = PORT;

const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');
process.env.DSH_SECTOR_TICKER_DATA = mkdtempSync(join(tmpdir(), 'dsh-gold-future-'));

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const tomorrow = (() => { const d = new Date(now.getTime() + 86400_000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
// 未来时间：明天的 23:59:00
const seq = [
  ['3596.02', tomorrow, '23:59:00'],
  ['3605.22', today, '09:10:00'],
  ['3606.40', today, '09:10:03'],
  ['3607.10', today, '09:10:06'],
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
    const txt = `var hf_XAU="${s[0]},3636.758,${s[0]},${s[0]},3630,3600,${s[2]},3636.76,0,0,0,0,${s[1]},x";\n`
      + `var gds_AUTD="776.13,0,775.5,776.1,786.94,772.51,09:30:00,781.63,781,37186,1,2,${s[1]},y";\n`
      + 'var fx_susdcny="09:10:00,6.6840,6.6841,6.6809,0,6.6855,6.6860,6.6820,6.6840,x,0,0,0";';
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

let last = null;
for (let k = 0; k < 5; k++) {
  await sleep(3100);
  const r = await realFetch(`http://127.0.0.1:${PORT}/api/state`, { signal: AbortSignal.timeout(3000) });
  const j = await r.json();
  last = j.gold;
  console.log('  sample', k, 'price', j.gold?.price, 'quoteAt', j.gold?.quoteAt);
}

check('未来时间戳不会让金价冻结', last && last.price === 3607.1, String(last && last.price));
check('quoteAt 不是未来时间', last && last.quoteAt <= Date.now(), String(last && last.quoteAt));

for (const c of cleanups) { try { await c?.(); } catch { /* ignore */ } }
console.log(failed === 0 ? '\n全部通过' : `\n${failed} 项失败`);
process.exit(failed === 0 ? 0 : 1);
