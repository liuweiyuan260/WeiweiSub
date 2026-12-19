// Capture screenshot from existing CDP tab: node tools/cdp_shot.mjs <urlSubstring> <out.png> [width] [height]
import fs from 'node:fs';
const list = await (await fetch('http://127.0.0.1:9222/json')).json();
const target = list.find((t) => t.type === 'page' && t.url.includes(process.argv[2] || ''));
if (!target) { console.error('no tab'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
await new Promise((res) => ws.addEventListener('open', res));
function send(method, params = {}) { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params })); return new Promise((res) => pending.set(mid, res)); }
await send('Page.enable');
const w = Number(process.argv[4] || 1440), h = Number(process.argv[5] || 900);
await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
await new Promise((r) => setTimeout(r, 1200));
const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
fs.writeFileSync(process.argv[3], Buffer.from(r.result.data, 'base64'));
console.log('saved', process.argv[3], w, h);
ws.close();
