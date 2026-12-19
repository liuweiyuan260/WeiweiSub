// Minimal CDP evaluator: node tools/cdp_eval.mjs <urlSubstring> <expression> [timeoutMs]
const list = await (await fetch('http://127.0.0.1:9222/json')).json();
const target = list.find((t) => t.type === 'page' && t.url.includes(process.argv[2] || ''));
if (!target) { console.error('no tab'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled') {
    console.error('[console]', m.params.type, m.params.args.map((a) => a.value ?? a.description).join(' '));
  }
  if (m.method === 'Runtime.exceptionThrown') {
    console.error('[exception]', JSON.stringify(m.params.exceptionDetails).slice(0, 600));
  }
});
await new Promise((res) => ws.addEventListener('open', res));
function send(method, params = {}) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((res) => pending.set(mid, res));
}
await send('Runtime.enable');
await send('Log.enable');
const r = await Promise.race([
  send('Runtime.evaluate', { expression: process.argv[3] || 'document.title', awaitPromise: true, returnByValue: true }),
  new Promise((res) => setTimeout(() => res({ timeout: true }), 15000)),
]);
console.log(JSON.stringify(r, null, 2).slice(0, 5000));
ws.close();
