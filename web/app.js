/* ============================================================================
 * WeiweiSub · 共享 Web UI (app.js)
 * 无构建、无外部依赖、无 CDN。真实模式对接 docs/API.md；演示模式由 demo.js 驱动。
 * ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------------------- utils -- */
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function uid(prefix) { return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function debounce(fn, ms) { var t; return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); }; }

  function I(name, cls) {
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  }
  function dot(tone) { return '<i class="dot ' + (tone || '') + '"></i>'; }

  function fmtCueTime(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, cs = Math.floor((ms % 1000) / 10);
    return (h > 0 ? h + ':' : '') + pad2(m) + ':' + pad2(s) + '.' + pad2(cs);
  }
  function fmtClock(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    return (h > 0 ? h + ':' + pad2(m) : pad2(m)) + ':' + pad2(s);
  }
  function fmtMs(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    if (ms < 1000) return ms + ' ms';
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' 秒';
    return Math.floor(ms / 60000) + ' 分 ' + pad2(Math.round((ms % 60000) / 1000)) + ' 秒';
  }
  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(n >= 10737418240 ? 0 : 1) + ' GB';
    if (n >= 1048576) { var mb = n / 1048576; return (mb >= 100 ? Math.round(mb) : mb.toFixed(1)) + ' MB'; }
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return Math.round(n) + ' B';
  }
  function fmtRelative(ts) {
    if (!ts) return '';
    var diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 172800000) return '昨天';
    var d = new Date(ts);
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }
  function fmtDateTime(ts) {
    var d = new Date(ts || Date.now());
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtSavedTime(ts) {
    var d = new Date(ts || Date.now());
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtSrt(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, z = ms % 1000;
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s) + ',' + ('00' + z).slice(-3);
  }
  function fmtVtt(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, z = ms % 1000;
    return pad2(h) + ':' + pad2(m) + ':' + pad2(s) + '.' + ('00' + z).slice(-3);
  }
  function fmtAss(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, cs = Math.floor((ms % 1000) / 10);
    return h + ':' + pad2(m) + ':' + pad2(s) + '.' + pad2(cs);
  }
  function fmtLrc(ms) {
    ms = Math.max(0, Math.round(ms || 0));
    var m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, cs = Math.floor((ms % 1000) / 10);
    return '[' + pad2(m) + ':' + pad2(s) + '.' + pad2(cs) + ']';
  }
  function parseTimeInput(str) {
    if (str == null) return null;
    var s = String(str).trim().replace(/，/g, ',').replace(/\s+/g, '');
    if (!s) return null;
    var m;
    if ((m = s.match(/^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/))) {
      return Math.round((+m[1] * 3600 + +m[2] * 60 + +m[3]) * 1000 + (m[4] ? +('0.' + m[4]) * 1000 : 0));
    }
    if ((m = s.match(/^(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?$/))) {
      return Math.round((+m[1] * 60 + +m[2]) * 1000 + (m[3] ? +('0.' + m[3]) * 1000 : 0));
    }
    if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return Math.round(parseFloat(m[1]) * 1000);
    return null;
  }
  function sanitizeName(str) {
    return String(str || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  }
  function stripExt(name) {
    return String(name || '').replace(/\.[a-zA-Z0-9]{1,5}$/, '');
  }
  function titleParts(title) {
    var parts = String(title || '').split('·').map(function (s) { return s.trim(); }).filter(Boolean);
    return { main: parts[0] || '未命名项目', sub: parts.slice(1).join(' · ') || '' };
  }
  function shortFfVersion(v) {
    var s = String(v || '').trim();
    if (!s) return '';
    var m = s.match(/^(\d+(?:\.\d+)*)/);
    return m ? m[1] : s.slice(0, 8);
  }
  function usedModelsBytes() {
    var ready = readyModels();
    var sum = ready.reduce(function (a, m) { return a + (Number(m.sizeBytes) || 0); }, 0);
    var api = S.storage && S.storage.modelsBytes != null ? Number(S.storage.modelsBytes) || 0 : 0;
    return Math.max(sum, api);
  }
  function greeting() {
    var h = new Date().getHours();
    if (h < 5) return '夜深了';
    if (h < 9) return '早上好';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }
  function todayLabel() {
    var d = new Date();
    var w = ['日', '一', '二', '三', '四', '五', '六'];
    return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日 · 周' + w[d.getDay()];
  }
  function hexToRgba(hex, alpha) {
    var h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6 || /[^0-9a-fA-F]/.test(h)) return 'rgba(0,0,0,' + alpha + ')';
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }
  function validHex(v) { return /^#[0-9a-fA-F]{6}$/.test(v) || /^#[0-9a-fA-F]{3}$/.test(v); }
  function normalizeHex(v) {
    var s = String(v || '').trim();
    if (!s) return null;
    if (s[0] !== '#') s = '#' + s;
    if (/^#[0-9a-fA-F]{3}$/.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toUpperCase() : null;
  }

  /* ------------------------------------------------------------- constants -- */
  var FONT_STACKS = {
    sans: '"Noto Sans CJK SC", "Noto Sans SC", "Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif',
    serif: '"Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif',
    round: '"Noto Sans CJK SC", "Noto Sans SC", "Yuanti SC", "YouYuan", "幼圆", "Microsoft YaHei UI", "PingFang SC", sans-serif',
    mono: '"Noto Sans Mono CJK SC", "Noto Sans Mono", "Cascadia Mono", "Cascadia Code", "SF Mono", Consolas, "Microsoft YaHei", monospace'
  };
  var FONT_OPTIONS = [
    { value: 'sans', label: '现代黑体', sample: '字', desc: '干净利落，适合口播与 Vlog', family: FONT_STACKS.sans },
    { value: 'serif', label: '人文宋体', sample: '字', desc: '电影质感，适合叙事与纪录片', family: FONT_STACKS.serif },
    { value: 'round', label: '圆润', sample: '字', desc: '柔和亲切，适合生活与美食', family: FONT_STACKS.round },
    { value: 'mono', label: '等宽', sample: '字', desc: '科技极客，适合教程与数码', family: FONT_STACKS.mono }
  ];
  var DEFAULT_STYLE = {
    font: 'sans', fontSize: 46, bold: true,
    textColor: '#FFFFFF', outlineColor: '#0B0D12', outlineWidth: 4,
    shadow: 1, textOpacity: 1, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.55,
    position: 'bottom', marginV: 56, align: 'center', maxWidth: 84, lineHeight: 1.25
  };
  var PRESETS = [
    { id: 'classic', name: '经典白字', desc: '白字黑边 · 百搭稳妥', sample: '字幕', style: { font: 'sans', fontSize: 46, bold: true, textColor: '#FFFFFF', outlineColor: '#0B0D12', outlineWidth: 4, shadow: 1, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.55, position: 'bottom', marginV: 56, align: 'center', maxWidth: 84, lineHeight: 1.25 } },
    { id: 'gold', name: '电影暗金', desc: '暖金衬线 · 故事质感', sample: '字幕', style: { font: 'serif', fontSize: 46, bold: true, textColor: '#F6E7C8', outlineColor: '#1A1206', outlineWidth: 3, shadow: 2, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.6, position: 'bottom', marginV: 64, align: 'center', maxWidth: 80, lineHeight: 1.3 } },
    { id: 'lime', name: '清爽青柠', desc: '薄荷高光 · 轻快明亮', sample: '字幕', style: { font: 'round', fontSize: 48, bold: true, textColor: '#EAFFF5', outlineColor: '#0C3B32', outlineWidth: 3, shadow: 0, bgEnabled: false, bgColor: '#052A24', bgOpacity: 0.5, position: 'bottom', marginV: 60, align: 'center', maxWidth: 84, lineHeight: 1.28 } },
    { id: 'box', name: '黑底字幕', desc: '纯色底框 · 信息清晰', sample: '字幕', style: { font: 'sans', fontSize: 42, bold: false, textColor: '#F7F8FA', outlineColor: '#000000', outlineWidth: 0, shadow: 0, bgEnabled: true, bgColor: '#05070B', bgOpacity: 0.72, position: 'bottom', marginV: 46, align: 'center', maxWidth: 82, lineHeight: 1.35 } },
    { id: 'title', name: '顶部标题', desc: '大字号置顶 · 栏目感', sample: '标题', style: { font: 'sans', fontSize: 62, bold: true, textColor: '#FFF3E2', outlineColor: '#1A1206', outlineWidth: 2, shadow: 1, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.5, position: 'top', marginV: 48, align: 'center', maxWidth: 86, lineHeight: 1.2 } }
  ];
  var TEXT_SWATCHES = ['#FFFFFF', '#FFF7E6', '#FFE45C', '#FFD166', '#FFB020', '#FF8A3D', '#FF6B6B', '#FFD3DC', '#F6E7C8', '#EAFFF5', '#5EEAD4', '#7CC8FF', '#D7F3FF', '#D9D4FF', '#12141A', '#000000'];
  var OUTLINE_SWATCHES = ['#000000', '#0B0D12', '#1A1206', '#2A1030', '#0B1B33', '#0C3B32', '#3A0D0D', '#3D2A00', '#FFFFFF', '#F6E7C8'];
  var BG_SWATCHES = ['#000000', '#05070B', '#0B1220', '#0A2A23', '#2A1A08', '#1B1530', '#2A0F16', '#0F2A3A', '#FFFFFF', '#F6E7C8'];
  var LANGUAGE_OPTIONS = [
    { value: 'auto', label: '自动检测', desc: '根据语音内容自动判断' },
    { value: 'zh', label: '中文', desc: '普通话 / 通用中文' },
    { value: 'en', label: 'English', desc: '英语' },
    { value: 'ja', label: '日本語', desc: '日语' },
    { value: 'ko', label: '한국어', desc: '韩语' },
    { value: 'yue', label: '粤语', desc: '广东话' }
  ];
  var LANG_LABELS = { auto: '自动检测', zh: '中文', en: 'English', ja: '日本語', ko: '한국어', yue: '粤语', multi: '多语种' };
  var LANG_SHORT = { auto: '自动', zh: '中文', en: '英语', ja: '日语', ko: '韩语', yue: '粤语', multi: '多语种' };
  var ROUTES = {
    home: { name: '工作台', icon: 'home', title: '工作台' },
    studio: { name: '字幕工作台', icon: 'captions', title: '字幕工作台' },
    style: { name: '字幕样式', icon: 'palette', title: '字幕样式' },
    burn: { name: '烧录', icon: 'flame', title: '烧录' },
    export: { name: '导出', icon: 'download', title: '导出' },
    models: { name: '模型中心', icon: 'cube', title: '模型中心' },
    settings: { name: '设置', icon: 'settings', title: '设置' }
  };
  var FORMATS = [
    { id: 'srt', name: 'SRT', label: 'SubRip 字幕', desc: '剪辑软件通用，兼容性最好', icon: 'captions' },
    { id: 'vtt', name: 'VTT', label: 'WebVTT 字幕', desc: '网页播放器与 HTML5 视频', icon: 'globe' },
    { id: 'ass', name: 'ASS', label: '高级字幕脚本', desc: '保留字体、描边与位置样式', icon: 'palette' },
    { id: 'txt', name: 'TXT', label: '纯文本讲稿', desc: '文案整理、公众号与逐字稿', icon: 'file-text' },
    { id: 'lrc', name: 'LRC', label: '歌词时间轴', desc: '音乐播放器与提词器', icon: 'music' }
  ];
  var STAGE_STEPS = {
    transcribe: [
      { id: 'extract', label: '抽取音频' },
      { id: 'vad', label: '检测语音' },
      { id: 'asr', label: '识别语音' },
      { id: 'merge', label: '整理字幕' }
    ],
    correct: [
      { id: 'prepare', label: '读取字幕' },
      { id: 'correct', label: 'Qwen 校对' },
      { id: 'done', label: '生成对照' }
    ],
    burn: [
      { id: 'prepare', label: '准备素材' },
      { id: 'burn', label: '烧录字幕' },
      { id: 'done', label: '封装输出' }
    ]
  };
  var STAGE_ORDER = {
    transcribe: ['extract', 'vad', 'asr', 'merge', 'done'],
    correct: ['prepare', 'correct', 'done'],
    burn: ['prepare', 'burn', 'done']
  };
  var JOB_TITLES = {
    transcribe: { title: '正在识别字幕', eyebrow: 'LOCAL TRANSCRIBE', msg: '本机离线识别中，请保持应用开启' },
    correct: { title: 'Qwen 正在校对', eyebrow: 'QWEN PROOFREAD', msg: '逐条检查错别字、标点与明显口误' },
    burn: { title: '正在烧录字幕', eyebrow: 'FFMPEG BURN-IN', msg: '正在把字幕渲染进画面，请稍候' }
  };
  /* 存储路径（API.md §7） */
  var STORAGE_TARGETS = [
    { key: 'modelsDir', label: '模型存储位置', short: '模型', icon: 'cube', desc: 'ASR 识别模型 · 约 0.6–1 GB · 支持迁移', migratable: true, migrateKey: 'models', usageKey: 'models' },
    { key: 'mediaDir', label: '录音保存位置', short: '录音', icon: 'mic', desc: '录音 WAV · 新录音生效，旧录音不迁移', migratable: false, migrateKey: null, usageKey: 'media' },
    { key: 'exportsDir', label: '字幕导出目录', short: '导出', icon: 'file-text', desc: 'SRT / VTT / ASS / TXT / LRC · 支持迁移', migratable: true, migrateKey: 'exports', usageKey: 'exports' },
    { key: 'videosDir', label: '烧录视频目录', short: '视频', icon: 'film', desc: '烧录 MP4 成片 · 支持迁移', migratable: true, migrateKey: 'videos', usageKey: 'videos' }
  ];
  var STORAGE_KEY_ORDER = ['modelsDir', 'mediaDir', 'exportsDir', 'videosDir'];
  var STORAGE_DEFAULT_THRESHOLD = 8589934592; /* 8 GiB */
  var STORAGE_CRITICAL_BYTES = 1610612736; /* 1.5 GiB 以下用红色警示 */

  /* ---------------------------------------------------------------- state -- */
  var S = {
    booted: false,
    demo: false,
    demoExplicit: false,
    autoDemo: false,
    backendDown: false,
    backendErr: '',
    offline: false,
    offlineErr: '',
    offlineBusy: false,
    emptySeed: false,
    demoFailOnce: false,
    health: null,
    models: [],
    modelsLoaded: false,
    modelsError: '',
    qwen: null,
    storage: null,
    settingsLoaded: false,
    settingsLoading: false,
    settingsError: '',
    settingsPromise: null,
    storageSettings: null,
    storageFlow: null,
    pickerFlow: null,
    lastStorageResult: null,
    storageBusy: false,
    pickingFolder: false,
    demoLowSpace: false,
    route: 'home',
    project: null,
    projects: [],
    exports: [],
    style: clone(DEFAULT_STYLE),
    exportOpts: { format: 'srt', includeTimestamps: false, includeSpeakers: false, title: '', outputName: '', projectId: null },
    burnOpts: { crf: 20, preset: 'medium', outputName: '' },
    prefs: { defaultModel: null, volume: 0.8, language: 'zh' },
    history: { past: [], future: [] },
    editBurst: null,
    currentTime: 0,
    playing: false,
    volume: 0.8,
    muted: false,
    simTime: 0,
    mediaEl: null,
    wave: null,
    jobs: { transcribe: null, correct: null, burn: null, export: null },
    jobModal: null,
    jobModalTimer: null,
    pendingReview: null,
    reviewFilter: 'changed',
    lastAI: null,
    lastBurn: null,
    lastExport: null,
    aiUndo: null,
    downloads: {},
    modelsPollTimer: null,
    modelPrevStates: {},
    autoTranscribe: null,
    record: null,
    recordTimer: null,
    picking: false,
    saveState: 'saved',
    lastSavedAt: null,
    saveTimer: null,
    saveUiTimer: null,
    meta: null,
    deleteConfirm: null,
    reviewOpen: false,
    drawerOpen: false,
    routeArg: null,
    navTick: 0,
    lastModalFocus: null,
    styleSample: null,
    tipTimer: null,
    tipEl: null
  };
  var NS = 'weiwei.v1.';
  var DEMO = null;
  var LS = {
    get: function (key, fb) {
      try { var raw = localStorage.getItem(NS + key); return raw == null ? fb : JSON.parse(raw); } catch (e) { return fb; }
    },
    set: function (key, val) {
      try { localStorage.setItem(NS + key, JSON.stringify(val)); } catch (e) {}
    },
    del: function (key) { try { localStorage.removeItem(NS + key); } catch (e) {} },
    clear: function () {
      try {
        Object.keys(localStorage).filter(function (k) { return k.indexOf(NS) === 0; }).forEach(function (k) { localStorage.removeItem(k); });
      } catch (e) {}
    }
  };

  /* ----------------------------------------------------------- API helpers -- */
  function ApiError(message, opts) {
    this.name = 'ApiError';
    this.message = message || '操作失败';
    this.code = (opts && opts.code) || '';
    this.status = (opts && opts.status) || 0;
    this.cancelled = !!(opts && opts.cancelled);
    this.raw = opts && opts.raw;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function rawFetch(path, opts) {
    opts = opts || {};
    var ctrl = new AbortController();
    var timeout = opts.timeout || 12000;
    var timer = setTimeout(function () { ctrl.abort(); }, timeout);
    var init = { method: opts.method || 'GET', headers: {}, signal: ctrl.signal };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    return fetch(path, init).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var msg = (data && (data.error || data.message)) || ('请求失败（HTTP ' + res.status + '）');
          if (data && data.cancelled) throw new ApiError('已取消', { cancelled: true, status: res.status, raw: data });
          throw new ApiError(msg, { status: res.status, code: data && data.code, raw: data });
        }
        if (data && data.ok === false) {
          if (data.cancelled) throw new ApiError('已取消', { cancelled: true, status: res.status, raw: data });
          throw new ApiError(data.error || '操作失败', { status: res.status, code: data.code, raw: data });
        }
        return data;
      });
    }).catch(function (err) {
      if (err instanceof ApiError) throw err;
      if (err && err.name === 'AbortError') throw new ApiError('本机服务响应超时，请稍后重试', { code: 'timeout' });
      throw new ApiError('无法连接本机服务，请确认 WeiweiSub 已启动', { code: 'network' });
    }).finally(function () { clearTimeout(timer); });
  }

  function api(path, body, opts) {
    opts = opts || {};
    var init = { method: body === undefined ? 'GET' : (opts.method || 'POST'), timeout: opts.timeout || 15000 };
    if (body !== undefined) init.body = body;
    if (S.demo) return demoApi(path, init.method, body, opts);
    return rawFetch(path, init);
  }

  function healthFetch() {
    return rawFetch('/api/health', { timeout: 3800 });
  }

  /* ------------------------------------------------ demo backend (mock) ----- */
  /* --------------------------------------------- storage path helpers (v1.1) -- */
  function driveOf(path) { var m = String(path || '').match(/^([A-Za-z]:)/); return m ? m[1].toUpperCase() : ''; }
  function trimPath(p) { return String(p == null ? '' : p).trim(); }
  function isAbsPath(p) { p = trimPath(p); return /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p); }
  function normCmpPath(p) { return trimPath(p).replace(/[\\/]+$/, '').toLowerCase(); }
  function canCustomPaths() { return !!(S.health && S.health.capabilities && S.health.capabilities.customPaths === true); }
  function storageTarget(key) { return STORAGE_TARGETS.find(function (t) { return t.key === key; }) || null; }
  function targetLabel(key) { var t = storageTarget(key); return t ? t.label : key; }
  function targetShort(key) { var t = storageTarget(key); return t ? t.short : key; }
  function currentStorage() { return S.storageSettings && S.storageSettings.storage ? S.storageSettings.storage : null; }
  function storageThreshold() { var st = currentStorage(); return (st && Number(st.lowSpaceThresholdBytes)) || STORAGE_DEFAULT_THRESHOLD; }
  function storageWarnings() { var st = currentStorage(); return st && Array.isArray(st.warnings) ? st.warnings : []; }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function storageAlertInfo() {
    var st = currentStorage();
    if (!st) return null;
    var warnings = Array.isArray(st.warnings) ? st.warnings : [];
    if (!warnings.length) return null;
    var drives = [], targets = [];
    warnings.forEach(function (w) {
      var d = driveOf(w.path);
      if (!d) { STORAGE_KEY_ORDER.forEach(function (k) { if (k === w.target && st[k]) d = driveOf(st[k]); }); }
      if (d && drives.indexOf(d) < 0) drives.push(d);
      if (w.target && targets.indexOf(w.target) < 0) targets.push(w.target);
    });
    var minFree = 0;
    warnings.forEach(function (w) {
      var f = Number(w.freeBytes);
      if (!(f > 0) && st.freeBytes && st.freeBytes[w.target] != null) f = Number(st.freeBytes[w.target]);
      if (f > 0) minFree = minFree ? Math.min(minFree, f) : f;
    });
    var threshold = Number(st.lowSpaceThresholdBytes) || STORAGE_DEFAULT_THRESHOLD;
    var suggested = st.suggested || {};
    var root = trimPath(suggested.root || '');
    var rootUsable = !!root && drives.indexOf(driveOf(root)) < 0;
    var canMigrateAll = STORAGE_KEY_ORDER.every(function (k) { return !!trimPath(suggested[k] || ''); });
    return {
      warnings: warnings, drives: drives, targets: targets,
      targetsShort: targets.map(targetShort),
      minFree: minFree, threshold: threshold, suggested: suggested,
      root: root, rootDrive: driveOf(root), rootUsable: rootUsable,
      canMigrateAll: canMigrateAll,
      critical: minFree > 0 && minFree < STORAGE_CRITICAL_BYTES
    };
  }
  function storageNoticeSig(info) {
    if (!info) return '';
    var sig = info.warnings.map(function (w) { return (w.target || '') + '@' + driveOf(w.path || ''); }).sort().join(',');
    return sig + '|' + (info.root || '') + '|' + Math.floor(info.minFree / 1073741824) + '|' + (info.targets || []).join(',');
  }
  function storageNoticeDismissed(info) {
    if (!info) return false;
    var saved = LS.get('storageNoticeDismiss', null);
    return !!(saved && saved.sig === storageNoticeSig(info) && saved.date === todayKey());
  }
  function modelSpaceInfo() {
    var st = S.storage || {};
    var set = currentStorage() || {};
    var dir = trimPath(st.modelsDir || set.modelsDir || (S.health && S.health.paths && S.health.paths.modelsDir) || '');
    var free = st.freeBytes != null ? Number(st.freeBytes) : (set.freeBytes && set.freeBytes.modelsDir != null ? Number(set.freeBytes.modelsDir) : null);
    var total = st.totalBytes != null ? Number(st.totalBytes) : (set.totalBytes && set.totalBytes.modelsDir != null ? Number(set.totalBytes.modelsDir) : null);
    var threshold = Number(set.lowSpaceThresholdBytes) || STORAGE_DEFAULT_THRESHOLD;
    var warnList = Array.isArray(set.warnings) ? set.warnings : [];
    var warning = st.warning || warnList.find(function (w) { return w.target === 'modelsDir'; }) || null;
    var low = st.lowSpace === true || !!warning || (free != null && free < threshold);
    if (!low) warning = null;
    return { dir: dir, free: free, total: total, low: low, warning: warning, threshold: threshold, drive: driveOf(dir) };
  }
  function modelWarningText() {
    var m = modelSpaceInfo();
    if (m.warning && m.warning.message) return m.warning.message;
    if (m.low) return '模型目录所在磁盘' + (m.drive ? '（' + m.drive + '）' : '') + '可用空间仅 ' + (m.free != null ? fmtBytes(m.free) : '不足') + '，低于建议值 ' + fmtBytes(m.threshold) + '。下载或迁移大模型前，建议更改模型存储位置。';
    return '';
  }

  /* ------------------------------------------------ demo backend (mock) ----- */
  function initDemo() {
    var defaults = clone(window.WW_DEMO.STORAGE_DEFAULTS);
    var saved = LS.get('storageSettings', null);
    var base = { modelsDir: defaults.modelsDir, mediaDir: defaults.mediaDir, exportsDir: defaults.exportsDir, videosDir: defaults.videosDir };
    DEMO = {
      models: clone(window.WW_DEMO.MODELS),
      qwen: clone(window.WW_DEMO.QWEN),
      storage: clone(window.WW_DEMO.STORAGE),
      jobs: {},
      jobSeq: 0,
      downloads: {},
      record: null,
      drives: window.WW_DEMO.makeDrives(!!S.demoLowSpace),
      storageDefaults: defaults,
      storageConfig: saved && saved.dirs ? Object.assign({}, base, saved.dirs) : base,
      staleExportBytes: saved && Number(saved.staleExportBytes) ? Number(saved.staleExportBytes) : 0,
      lowSpaceThreshold: window.WW_DEMO.LOW_SPACE_THRESHOLD_BYTES
    };
  }
  function demoPersistStorage() {
    LS.set('storageSettings', { dirs: clone(DEMO.storageConfig), staleExportBytes: DEMO.staleExportBytes || 0 });
  }
  function demoDrive(path) {
    var d = driveOf(path);
    return (DEMO.drives[d]) || { totalBytes: 137438953472, freeBytes: 107374182400 };
  }
  function demoStoragePaths() {
    var defs = DEMO.storageDefaults, cfg = DEMO.storageConfig;
    return { dataDir: defs.dataDir, modelsDir: cfg.modelsDir, mediaDir: cfg.mediaDir, exportsDir: cfg.exportsDir, videosDir: cfg.videosDir };
  }
  function demoHealth() {
    var h = clone(window.WW_DEMO.HEALTH);
    h.paths = Object.assign({}, h.paths || {}, demoStoragePaths());
    h.capabilities = Object.assign({}, h.capabilities || {}, { customPaths: true });
    return h;
  }
  function demoUsage() {
    var ready = DEMO.models.filter(isModelReady);
    var exportSum = (S.exports || []).reduce(function (a, e) { return a + (Number(e.sizeBytes) || 0); }, 0);
    var exportsNow = Math.max(0, exportSum - (DEMO.staleExportBytes || 0));
    var videosNow = (S.lastBurn && S.lastBurn.sizeBytes) ? Number(S.lastBurn.sizeBytes) : 0;
    return { models: ready.reduce(function (a, m) { return a + (Number(m.sizeBytes) || 0); }, 0), media: 0, exports: exportsNow, videos: videosNow };
  }
  function demoStorageSnapshot() {
    var cfg = DEMO.storageConfig, defs = DEMO.storageDefaults, threshold = DEMO.lowSpaceThreshold;
    var usage = demoUsage();
    var freeBytes = { dataDir: demoDrive(defs.dataDir).freeBytes };
    var totalBytes = { dataDir: demoDrive(defs.dataDir).totalBytes };
    var custom = {};
    var warnings = [];
    STORAGE_KEY_ORDER.forEach(function (k) {
      var t = storageTarget(k);
      var info = demoDrive(cfg[k]);
      freeBytes[k] = info.freeBytes;
      totalBytes[k] = info.totalBytes;
      custom[k] = normCmpPath(cfg[k]) !== normCmpPath(defs[k]);
      if (info.freeBytes < threshold) {
        var drive = driveOf(cfg[k]);
        var advice = k === 'modelsDir' ? '下载/迁移大模型前建议改到其他磁盘。' : k === 'mediaDir' ? '长时间录音前建议改到其他磁盘。' : k === 'exportsDir' ? '批量导出前建议改到其他磁盘。' : '烧录长视频前建议改到其他磁盘。';
        warnings.push({
          code: 'low_space', target: k, path: cfg[k], freeBytes: info.freeBytes,
          message: (t ? t.short : k) + '目录所在磁盘（' + drive + '）可用空间仅 ' + fmtBytes(info.freeBytes) + '，低于建议值 ' + fmtBytes(threshold) + '，' + advice
        });
      }
    });
    var storage = {
      dataDir: defs.dataDir, dataDirDefault: defs.dataDir,
      modelsDir: cfg.modelsDir, modelsDirDefault: defs.modelsDir, modelsDirCustom: custom.modelsDir,
      mediaDir: cfg.mediaDir, mediaDirDefault: defs.mediaDir, mediaDirCustom: custom.mediaDir,
      exportsDir: cfg.exportsDir, exportsDirDefault: defs.exportsDir, exportsDirCustom: custom.exportsDir,
      videosDir: cfg.videosDir, videosDirDefault: defs.videosDir, videosDirCustom: custom.videosDir,
      locked: { modelsDir: false, mediaDir: false, exportsDir: false, videosDir: false },
      freeBytes: freeBytes, totalBytes: totalBytes, usageBytes: usage,
      lowSpaceThresholdBytes: threshold, warnings: warnings,
      suggested: clone(window.WW_DEMO.STORAGE_SUGGESTED),
      canMigrate: !demoStorageBusy()
    };
    return { storage: storage, defaults: { modelsDir: defs.modelsDir, mediaDir: defs.mediaDir, exportsDir: defs.exportsDir, videosDir: defs.videosDir } };
  }
  function demoStorageBusy() {
    if (S.record) return true;
    if (['transcribe', 'correct', 'burn', 'export'].some(function (t) { return S.jobs[t] && S.jobs[t].status === 'running'; })) return true;
    if (DEMO.models.some(function (m) { return m.state === 'downloading' || m.state === 'verifying'; })) return true;
    if (Object.keys(DEMO.downloads || {}).length) return true;
    return false;
  }
  function demoApplyStorage(body) {
    body = body || {};
    if (demoStorageBusy()) throw new ApiError('当前有任务正在运行，请等待完成或取消后再更改存储位置', { status: 409, code: 'busy' });
    var cfg = DEMO.storageConfig, defs = DEMO.storageDefaults;
    var old = Object.assign({}, cfg);
    var oldUsage = demoUsage();
    var next = Object.assign({}, cfg);
    var changed = [];
    STORAGE_KEY_ORDER.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(body, k)) return;
      var v = body[k];
      if (v === '' || v == null) v = defs[k];
      v = trimPath(v);
      if (v && !isAbsPath(v)) throw new ApiError('路径必须是绝对路径（例如 D:\\WeiweiSub\\' + (k === 'mediaDir' ? 'recordings' : k.replace('Dir', '')) + '）：' + v, { status: 400, code: 'bad_path' });
      if (!v) v = defs[k];
      if (normCmpPath(v) !== normCmpPath(next[k])) { next[k] = v; changed.push(k); }
    });
    for (var i = 0; i < STORAGE_KEY_ORDER.length; i++) {
      for (var j = i + 1; j < STORAGE_KEY_ORDER.length; j++) {
        var a = STORAGE_KEY_ORDER[i], b = STORAGE_KEY_ORDER[j];
        if (normCmpPath(next[a]) === normCmpPath(next[b])) {
          throw new ApiError('存储目录不能重叠：' + targetLabel(a) + ' 与 ' + targetLabel(b) + ' 不能指向同一位置', { status: 400, code: 'overlap' });
        }
      }
    }
    if (!changed.length) {
      var same = demoStorageSnapshot();
      return { ok: true, storage: same.storage, migrated: { models: 0, exports: 0, videos: 0, movedBytes: 0 }, message: '存储位置已更新' };
    }
    var migrate = body.migrate || {};
    var readyBefore = DEMO.models.filter(isModelReady);
    var migrated = { models: 0, exports: 0, videos: 0, movedBytes: 0 };
    var destNeed = {};
    function addNeed(srcDir, destDir, bytes) {
      if (!(bytes > 0)) return;
      var sd = driveOf(srcDir), dd = driveOf(destDir);
      if (dd && dd !== sd) destNeed[dd] = (destNeed[dd] || 0) + bytes + 268435456;
    }
    if (changed.indexOf('modelsDir') >= 0 && migrate.models) {
      migrated.models = readyBefore.length;
      migrated.movedBytes += oldUsage.models;
      addNeed(old.modelsDir, next.modelsDir, oldUsage.models);
    }
    if (changed.indexOf('exportsDir') >= 0 && migrate.exports) {
      var exFiles = (S.exports || []).filter(function (e) { return e && e.path && old.exportsDir && normCmpPath(e.path).indexOf(normCmpPath(old.exportsDir)) === 0; }).length;
      migrated.exports = exFiles || (oldUsage.exports > 0 ? 1 : 0);
      migrated.movedBytes += oldUsage.exports;
      addNeed(old.exportsDir, next.exportsDir, oldUsage.exports);
    }
    if (changed.indexOf('videosDir') >= 0 && migrate.videos) {
      var vCount = (S.lastBurn && S.lastBurn.outputPath && old.videosDir && normCmpPath(S.lastBurn.outputPath).indexOf(normCmpPath(old.videosDir)) === 0) ? 1 : 0;
      migrated.videos = vCount;
      migrated.movedBytes += oldUsage.videos;
      addNeed(old.videosDir, next.videosDir, oldUsage.videos);
    }
    Object.keys(destNeed).forEach(function (dd) {
      var free = demoDrive(dd + '\\').freeBytes;
      if (free < destNeed[dd]) {
        throw new ApiError('目标磁盘（' + dd + '）可用空间不足：需要约 ' + fmtBytes(destNeed[dd]) + '，可用 ' + fmtBytes(free) + '。请选择空间更充足的磁盘。', {
          status: 409, code: 'insufficient_space', raw: { ok: false, code: 'insufficient_space', details: { neededBytes: destNeed[dd], freeBytes: free, target: dd } }
        });
      }
    });
    // 应用：模型不迁移 → 新目录为空，模型视为未下载
    if (changed.indexOf('modelsDir') >= 0 && !migrate.models) {
      DEMO.models.forEach(function (m) { m.state = 'missing'; m.downloaded = false; m.progress = 0; m.error = ''; m.default = false; });
      LS.set('models', DEMO.models);
      if (S.prefs.defaultModel) { S.prefs.defaultModel = null; savePrefs(); }
    }
    if (changed.indexOf('exportsDir') >= 0) {
      if (migrate.exports) DEMO.staleExportBytes = 0;
      else DEMO.staleExportBytes = (S.exports || []).reduce(function (a, e) { return a + (Number(e.sizeBytes) || 0); }, 0);
    }
    DEMO.storageConfig = next;
    demoPersistStorage();
    var snap = demoStorageSnapshot();
    return { ok: true, storage: snap.storage, migrated: migrated, message: '存储位置已更新' };
  }

  function demoJob(type, opts) {
    DEMO.jobSeq += 1;
    var id = 'demo_' + type + '_' + DEMO.jobSeq + '_' + Date.now().toString(36).slice(-4);
    var job = {
      id: id, type: type, state: 'running', stage: opts.stages[0].stage, progress: 0,
      message: typeof opts.message === 'function' ? opts.message(0) : (opts.stages[0].msg || '处理中…'),
      error: null, result: null, modelId: opts.modelId || null,
      createdAt: Date.now(), updatedAt: Date.now()
    };
    DEMO.jobs[id] = job;
    var started = Date.now();
    var total = opts.durationMs || 3000;
    job.timer = setInterval(function () {
      if (job.state !== 'running') { clearInterval(job.timer); return; }
      var p = Math.min(1, (Date.now() - started) / total);
      if (p >= 1) {
        job.progress = 1;
        job.stage = 'done';
        job.message = '完成';
        job.state = 'done';
        job.result = opts.result();
        job.updatedAt = Date.now();
        clearInterval(job.timer);
        return;
      }
      var st = opts.stages[0];
      for (var i = 0; i < opts.stages.length; i++) { if (p >= opts.stages[i].at) st = opts.stages[i]; }
      job.stage = st.stage;
      job.progress = Math.min(0.985, p);
      job.message = typeof opts.message === 'function' ? opts.message(p) : (st.msg || '处理中…');
      job.updatedAt = Date.now();
    }, 90);
    job.cancel = function () {
      if (job.state === 'running') {
        job.state = 'cancelled';
        job.message = '已取消';
        job.updatedAt = Date.now();
        clearInterval(job.timer);
      }
    };
    return id;
  }

  function demoModelsSnapshot() {
    var list = DEMO.models.map(function (m) { return Object.assign({}, m); });
    var used = list.filter(function (m) { return m.downloaded || m.state === 'ready'; }).reduce(function (a, m) { return a + m.sizeBytes; }, 0);
    var dir = DEMO.storageConfig.modelsDir;
    var drive = demoDrive(dir);
    var threshold = DEMO.lowSpaceThreshold;
    var low = drive.freeBytes < threshold;
    var warning = low ? {
      code: 'low_space', target: 'modelsDir', path: dir, freeBytes: drive.freeBytes,
      message: '模型目录所在磁盘（' + driveOf(dir) + '）可用空间仅 ' + fmtBytes(drive.freeBytes) + '，低于建议值 ' + fmtBytes(threshold) + '，下载/迁移大模型前建议改到其他磁盘。'
    } : null;
    return {
      ok: true,
      models: list,
      qwen: Object.assign({}, DEMO.qwen),
      storage: {
        modelsBytes: used, freeBytes: drive.freeBytes, totalBytes: drive.totalBytes,
        modelsDir: dir, lowSpace: low, warning: warning
      }
    };
  }

  function demoStartDownload(id) {
    var m = DEMO.models.find(function (x) { return x.id === id; });
    if (!m) return { ok: false, error: '未找到该模型', code: 'model_not_found' };
    if (m.state === 'ready' || m.state === 'downloading' || m.state === 'verifying') {
      return { ok: true, jobId: 'dl_' + id, modelId: id };
    }
    var dir = DEMO.storageConfig.modelsDir;
    var need = (Number(m.sizeBytes) || 0) + 268435456;
    var free = demoDrive(dir).freeBytes;
    if (free < need) {
      throw new ApiError('模型目录所在磁盘（' + driveOf(dir) + '）可用空间不足：需要约 ' + fmtBytes(need) + '，可用 ' + fmtBytes(free) + '。请到「设置 → 存储与路径」更改模型位置后重试。', {
        status: 409, code: 'insufficient_space', raw: { ok: false, code: 'insufficient_space', details: { neededBytes: need, freeBytes: free } }
      });
    }
    var failThis = S.demoFailOnce;
    if (failThis) S.demoFailOnce = false;
    m.state = 'downloading';
    m.progress = 0;
    m.error = '';
    m.downloaded = false;
    if (DEMO.downloads[id]) clearInterval(DEMO.downloads[id]);
    var started = Date.now();
    var total = 4200 + Math.random() * 900;
    DEMO.downloads[id] = setInterval(function () {
      if (m.state !== 'downloading' && m.state !== 'verifying') { clearInterval(DEMO.downloads[id]); delete DEMO.downloads[id]; return; }
      var p = Math.min(1, (Date.now() - started) / total);
      if (failThis && p >= 0.54) {
        clearInterval(DEMO.downloads[id]); delete DEMO.downloads[id];
        m.state = 'error'; m.progress = 0.54; m.error = '下载中断，请检查网络后重试'; m.downloaded = false;
        return;
      }
      if (p >= 0.94 && m.state === 'downloading') { m.state = 'verifying'; m.progress = 0.94; }
      if (p >= 1) {
        clearInterval(DEMO.downloads[id]); delete DEMO.downloads[id];
        m.state = 'ready'; m.progress = 1; m.downloaded = true; m.error = '';
        m.default = true;
        DEMO.models.forEach(function (x) { if (x.id !== id) x.default = false; });
        return;
      }
      m.progress = Math.min(0.995, p);
    }, 130);
    return { ok: true, jobId: 'dl_' + id, modelId: id };
  }

  function demoCancelDownload(id) {
    var m = DEMO.models.find(function (x) { return x.id === id; });
    if (DEMO.downloads[id]) { clearInterval(DEMO.downloads[id]); delete DEMO.downloads[id]; }
    if (m && (m.state === 'downloading' || m.state === 'verifying')) {
      m.state = 'missing'; m.progress = 0; m.downloaded = false; m.error = '';
    }
    return { ok: true };
  }

  function demoRemoveModel(id) {
    var m = DEMO.models.find(function (x) { return x.id === id; });
    if (!m) return { ok: true };
    demoCancelDownload(id);
    m.state = 'missing'; m.progress = 0; m.downloaded = false; m.error = ''; m.default = false;
    return { ok: true };
  }

  function demoApi(path, method, body) {
    var url = path.split('?')[0];
    var qs = {};
    var qi = path.indexOf('?');
    if (qi >= 0) {
      path.slice(qi + 1).split('&').forEach(function (kv) {
        var p = kv.split('=');
        qs[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
      });
    }
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          if (url === '/api/health') return resolve(demoHealth());
          if (url === '/api/settings') {
            var snapS = demoStorageSnapshot();
            return resolve({ ok: true, storage: snapS.storage, defaults: snapS.defaults });
          }
          if (url === '/api/settings/storage') return resolve(demoApplyStorage(body || {}));
          if (url === '/api/system/pick-folder') return resolve({ ok: false, cancelled: true });
          if (url === '/api/models') return resolve(demoModelsSnapshot());
          if (url === '/api/models/download') return resolve(demoStartDownload(body && body.id));
          if (url === '/api/models/cancel') return resolve(demoCancelDownload(body && body.id));
          if (url === '/api/models/remove') return resolve(demoRemoveModel(body && body.id));
          if (url === '/api/job') {
            var job = DEMO.jobs[qs.id];
            if (!job) return reject(new ApiError('任务不存在或已结束', { status: 404, code: 'job_not_found' }));
            return resolve(clone({ id: job.id, type: job.type, state: job.state, stage: job.stage, progress: job.progress, message: job.message, error: job.error, result: job.result, modelId: job.modelId, createdAt: job.createdAt, updatedAt: job.updatedAt }));
          }
          if (url === '/api/job/cancel') {
            var j2 = DEMO.jobs[body && body.id];
            if (j2 && j2.cancel) j2.cancel();
            return resolve({ ok: true });
          }
          if (url === '/api/media/pick') return resolve({ ok: true, media: clone(window.WW_DEMO.PICK_MEDIA) });
          if (url === '/api/media/waveform') {
            var cues = S.project ? S.project.cues : [];
            var dur = S.project && S.project.media ? S.project.media.durationMs : 30000;
            return resolve({ ok: true, peaks: window.WW_DEMO.genPeaks(cues, dur, (body && body.buckets) || 420), durationMs: dur });
          }
          if (url === '/api/media/inspect') return resolve({ ok: true, media: clone(S.project ? S.project.media : window.WW_DEMO.PICK_MEDIA) });
          if (url === '/api/transcribe') {
            var proj = S.project;
            var cueSet = window.WW_DEMO.cuesForProject(proj);
            var modelId = body.modelId || 'sensevoice';
            var lang = body.language || 'auto';
            var durT = proj && proj.media ? proj.media.durationMs : 0;
            var jobId = demoJob('transcribe', {
              durationMs: 4300,
              stages: [
                { at: 0, stage: 'extract', msg: '正在抽取音频…' },
                { at: 0.14, stage: 'vad', msg: '正在检测语音片段…' },
                { at: 0.3, stage: 'asr', msg: '正在识别语音…' },
                { at: 0.86, stage: 'merge', msg: '正在整理字幕时间轴…' }
              ],
              message: function (p) {
                if (p < 0.14) return '正在抽取音频…';
                if (p < 0.3) return '正在检测语音片段，已找到 ' + Math.max(1, Math.round((p - 0.14) / 0.16 * cueSet.length)) + ' 个语音段';
                if (p < 0.86) return '正在识别语音 ' + Math.min(cueSet.length, Math.max(1, Math.round((p - 0.3) / 0.56 * cueSet.length))) + ' / ' + cueSet.length + ' 段';
                return '正在整理字幕时间轴…';
              },
              modelId: modelId,
              result: function () {
                return {
                  cues: clone(cueSet), language: lang === 'auto' ? 'zh' : lang, modelId: modelId, durationMs: durT,
                  stats: { speechMs: cueSet.reduce(function (a, c) { return a + (c.end - c.start); }, 0), segments: cueSet.length, elapsedMs: 4300 }
                };
              }
            });
            return resolve({ ok: true, jobId: jobId });
          }
          if (url === '/api/llm/correct') {
            var cuesIn = (body && body.cues) || [];
            var projId = S.project ? S.project.id : null;
            var map = (window.WW_DEMO.CORRECTIONS[projId] || {});
            var corrections = cuesIn.map(function (c) {
              var before = c.text || '';
              var after = map[c.id] != null ? map[c.id] : before;
              return { id: c.id, before: before, after: after, changed: after !== before };
            });
            var changedCount = corrections.filter(function (c) { return c.changed; }).length;
            var jobId2 = demoJob('correct', {
              durationMs: 2800,
              stages: [
                { at: 0, stage: 'prepare', msg: '正在准备校对…' },
                { at: 0.18, stage: 'correct', msg: 'Qwen 正在逐条校对…' },
                { at: 0.94, stage: 'done', msg: '正在生成修改对照…' }
              ],
              message: function (p) {
                if (p < 0.18) return '正在准备校对…';
                if (p < 0.94) return 'Qwen 正在逐条校对 ' + Math.min(cuesIn.length, Math.max(1, Math.round((p - 0.18) / 0.76 * cuesIn.length))) + ' / ' + cuesIn.length + ' 条';
                return '正在生成修改对照…';
              },
              result: function () { return { corrections: corrections, changedCount: changedCount }; }
            });
            return resolve({ ok: true, jobId: jobId2 });
          }
          if (url === '/api/burn') {
            var outName = sanitizeName(body.outputName || stripExt(S.project && S.project.media ? S.project.media.name : 'output')) + '.mp4';
            var size = Math.round(((S.project && S.project.media ? S.project.media.sizeBytes : 12000000) * 0.97) + 180000);
            var jobId3 = demoJob('burn', {
              durationMs: 5600,
              stages: [
                { at: 0, stage: 'prepare', msg: '正在准备素材与样式…' },
                { at: 0.08, stage: 'burn', msg: '正在烧录字幕…' },
                { at: 0.97, stage: 'done', msg: '正在封装输出文件…' }
              ],
              message: function (p) {
                if (p < 0.08) return '正在准备素材与样式…';
                if (p < 0.97) return '正在烧录字幕 ' + Math.round(Math.min(1, p) * 100) + '%';
                return '正在封装输出文件…';
              },
              result: function () {
                return { outputPath: DEMO.storageConfig.videosDir + '\\' + outName, fileName: outName, sizeBytes: size, shareUri: null };
              }
            });
            return resolve({ ok: true, jobId: jobId3 });
          }
          if (url === '/api/export') {
            var fmt = body.format || 'srt';
            var base = sanitizeName(body.outputName || 'subtitle');
            var fname = base + '.' + fmt;
            var size2 = 400 + ((body.cues || []).reduce(function (a, c) { return a + (c.text || '').length * 3 + 42; }, 0));
            var jobId4 = demoJob('export', {
              durationMs: 900,
              stages: [{ at: 0, stage: 'export', msg: '正在生成 ' + fmt.toUpperCase() + ' 文件…' }],
              message: function () { return '正在生成 ' + fmt.toUpperCase() + ' 文件…'; },
              result: function () {
                return { outputPath: DEMO.storageConfig.exportsDir + '\\' + fname, fileName: fname, sizeBytes: size2, shareUri: null };
              }
            });
            return resolve({ ok: true, jobId: jobId4 });
          }
          if (url === '/api/file') return resolve('');
          if (url === '/api/record/start') {
            DEMO.record = { startedAt: Date.now() };
            return resolve({ ok: true });
          }
          if (url === '/api/record/stop') {
            var elapsed = DEMO.record ? Math.max(1200, Date.now() - DEMO.record.startedAt) : 12000;
            DEMO.record = null;
            var d = new Date();
            return resolve({
              ok: true,
              media: {
                path: DEMO.storageConfig.mediaDir + '\\录音_' + d.getHours() + pad2(d.getMinutes()) + '.wav',
                name: '录音_' + d.getHours() + pad2(d.getMinutes()) + '.wav',
                kind: 'audio', sizeBytes: Math.round(elapsed * 32),
                durationMs: elapsed, width: 0, height: 0, hasVideo: false, hasAudio: true, ext: 'wav'
              }
            });
          }
          if (url === '/api/system/open' || url === '/api/system/share') return resolve({ ok: true });
          if (url === '/api/quit') return resolve({ ok: true });
          return reject(new ApiError('演示模式未实现的接口：' + url, { status: 404, code: 'demo_unhandled' }));
        } catch (e) {
          reject(e instanceof ApiError ? e : new ApiError(e.message || '演示模式处理失败'));
        }
      }, 30);
    });
  }

  /* -------------------------------------------------------------- toasts --- */
  var toastSeq = 0;
  var toastActions = {};
  function toast(msg, opts) {
    opts = opts || {};
    var root = $('#toast-root');
    if (!root) return;
    var id = 't' + (++toastSeq);
    var type = opts.type || 'success';
    var iconName = type === 'error' ? 'alert-circle' : type === 'ai' ? 'sparkles' : type === 'info' ? 'info' : type === 'warn' ? 'alert-triangle' : 'check-circle';
    var el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.dataset.toastId = id;
    el.innerHTML = '<span class="toast-ico">' + I(iconName) + '</span><span class="toast-msg">' + esc(msg) + '</span>' +
      (opts.action ? '<button class="toast-act" type="button" data-act="toast-action" data-toast="' + id + '">' + esc(opts.action.label) + '</button>' : '') +
      '<button class="toast-x" type="button" data-act="toast-close" data-toast="' + id + '" aria-label="关闭通知">' + I('x') + '</button>';
    root.appendChild(el);
    if (opts.action) toastActions[id] = opts.action.fn;
    while (root.children.length > 4) { root.removeChild(root.firstElementChild); }
    var dur = opts.duration || (type === 'error' ? 6200 : 4200);
    el._timer = setTimeout(function () { dismissToast(id); }, dur);
    requestAnimationFrame(function () { el.classList.add('is-in'); });
    return id;
  }
  function dismissToast(id) {
    var root = $('#toast-root');
    if (!root) return;
    var el = root.querySelector('[data-toast-id="' + id + '"]');
    if (!el) return;
    clearTimeout(el._timer);
    el.classList.remove('is-in');
    el.classList.add('is-out');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
    delete toastActions[id];
  }

  /* ------------------------------------------------------------- tooltips -- */
  function showTip(el) {
    var text = el && el.getAttribute('data-tip');
    if (!text) return;
    var root = $('#tooltip-root');
    if (!root) return;
    root.innerHTML = '<div class="tip">' + esc(text) + '</div>';
    var tip = root.firstElementChild;
    root.classList.add('is-on');
    var r = el.getBoundingClientRect();
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var left = r.left + r.width / 2 - tw / 2;
    left = clamp(left, 8, window.innerWidth - tw - 8);
    var top = r.top - th - 8;
    if (top < 6) top = r.bottom + 8;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    S.tipEl = el;
  }
  function hideTip() {
    clearTimeout(S.tipTimer);
    var root = $('#tooltip-root');
    if (root) { root.classList.remove('is-on'); root.innerHTML = ''; }
    S.tipEl = null;
  }
  function initTooltips() {
    document.addEventListener('pointerover', function (e) {
      var el = e.target.closest && e.target.closest('[data-tip]');
      if (!el || el === S.tipEl) return;
      clearTimeout(S.tipTimer);
      S.tipTimer = setTimeout(function () { showTip(el); }, 380);
    });
    document.addEventListener('pointerout', function (e) {
      var el = e.target.closest && e.target.closest('[data-tip]');
      if (!el) return;
      if (e.relatedTarget && el.contains(e.relatedTarget)) return;
      hideTip();
    });
    document.addEventListener('pointerdown', hideTip, true);
    document.addEventListener('focusin', function (e) {
      var el = e.target.closest && e.target.closest('[data-tip]');
      if (el && !e.target.matches('input, textarea')) { clearTimeout(S.tipTimer); S.tipTimer = setTimeout(function () { showTip(el); }, 300); }
    });
    document.addEventListener('focusout', hideTip);
    window.addEventListener('scroll', hideTip, true);
    window.addEventListener('resize', hideTip);
  }

  /* ----------------------------------------------------------- popover menu -- */
  var menuState = { open: false, items: [], active: -1, cleanup: null };
  function closeMenu() {
    var root = $('#popover-root');
    if (root) root.innerHTML = '';
    menuState.open = false;
    menuState.items = [];
    menuState.active = -1;
    if (menuState.cleanup) { menuState.cleanup(); menuState.cleanup = null; }
  }
  function showMenu(opts) {
    closeMenu();
    var root = $('#popover-root');
    if (!root) return;
    var items = opts.items || [];
    var anchor = opts.anchor || null;
    var align = opts.align || 'start';
    var width = opts.width || 252;
    var html = '<div class="menu ' + (opts.className || '') + '" role="menu" tabindex="-1" style="width:' + width + 'px">';
    if (opts.header) html += '<div class="menu-head">' + esc(opts.header) + '</div>';
    html += '<div class="menu-list">';
    items.forEach(function (it, i) {
      if (it.sep) { html += '<div class="menu-sep"></div>'; return; }
      var active = opts.selected != null && it.value === opts.selected;
      html += '<button type="button" class="menu-item' + (active ? ' is-selected' : '') + (it.danger ? ' is-danger' : '') + '" role="menuitem" data-menu-idx="' + i + '"' + (it.disabled ? ' disabled aria-disabled="true"' : '') + '>' +
        (it.icon ? '<span class="menu-ico">' + I(it.icon) + '</span>' : '') +
        '<span class="menu-text"><span class="menu-label">' + esc(it.label) + (it.badge ? ' <span class="menu-badge">' + esc(it.badge) + '</span>' : '') + '</span>' +
        (it.desc ? '<span class="menu-desc">' + esc(it.desc) + '</span>' : '') + '</span>' +
        (active ? '<span class="menu-check">' + I('check') + '</span>' : (it.meta ? '<span class="menu-meta mono">' + esc(it.meta) + '</span>' : '')) +
        '</button>';
    });
    html += '</div>';
    if (opts.footer) {
      html += '<div class="menu-foot"><button type="button" class="menu-foot-btn" data-menu-foot="1">' + (opts.footer.icon ? I(opts.footer.icon) : '') + '<span>' + esc(opts.footer.label) + '</span>' + I('chevron-right') + '</button></div>';
    }
    html += '</div>';
    root.innerHTML = html;
    var menu = root.firstElementChild;
    var r = anchor ? anchor.getBoundingClientRect() : { left: opts.x || 0, bottom: (opts.y || 0), top: (opts.y || 0), right: opts.x || 0, width: 0, height: 0 };
    var mw = menu.offsetWidth, mh = menu.offsetHeight;
    var left, top;
    if (opts.x != null && opts.y != null) {
      left = opts.x; top = opts.y;
      if (left + mw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - mw - 8);
      if (top + mh > window.innerHeight - 8) top = Math.max(8, window.innerHeight - mh - 8);
    } else {
      left = align === 'end' ? r.right - mw : r.left;
      left = clamp(left, 8, Math.max(8, window.innerWidth - mw - 8));
      top = r.bottom + 6;
      if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    }
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menuState.open = true;
    menuState.items = items;
    menuState.active = -1;

    function onDocDown(e) {
      if (!root.contains(e.target)) closeMenu();
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var enabled = items.map(function (it, i) { return it.disabled || it.sep ? -1 : i; }).filter(function (i) { return i >= 0; });
        if (!enabled.length) return;
        var cur = enabled.indexOf(menuState.active);
        cur = e.key === 'ArrowDown' ? (cur + 1) % enabled.length : (cur - 1 + enabled.length) % enabled.length;
        menuState.active = enabled[cur];
        $$('.menu-item', menu).forEach(function (b) { b.classList.toggle('is-active', +b.dataset.menuIdx === menuState.active); });
        var ab = menu.querySelector('[data-menu-idx="' + menuState.active + '"]');
        if (ab) ab.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (menuState.active >= 0) {
          e.preventDefault();
          var it = items[menuState.active];
          if (it && !it.disabled) { closeMenu(); pickMenuItem(it); }
        }
      }
    }
    function pickMenuItem(it) {
      if (it.action) it.action();
      else if (opts.onPick) opts.onPick(it.value, it);
    }
    menu.addEventListener('click', function (e) {
      var foot = e.target.closest('[data-menu-foot]');
      if (foot) { closeMenu(); if (opts.footer && opts.footer.action) opts.footer.action(); return; }
      var btn = e.target.closest('.menu-item');
      if (!btn || btn.disabled) return;
      var it = items[+btn.dataset.menuIdx];
      if (!it) return;
      closeMenu();
      pickMenuItem(it);
    });
    setTimeout(function () {
      document.addEventListener('pointerdown', onDocDown, true);
      document.addEventListener('keydown', onKey, true);
      menu.focus({ preventScroll: true });
    }, 0);
    menuState.cleanup = function () {
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
    if (opts.focusFirst) {
      var first = menu.querySelector('.menu-item:not([disabled])');
      if (first) first.focus({ preventScroll: true });
    }
  }

  /* --------------------------------------------------------------- modals -- */
  function openModal(opts) {
    var root = $('#modal-root');
    if (!root) return;
    S.lastModalFocus = document.activeElement;
    root.innerHTML = '<div class="modal-backdrop' + (opts.className ? ' ' + opts.className : '') + '" data-modal-backdrop="1">' +
      '<div class="modal-card ' + (opts.cardClass || '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">' +
      opts.html + '</div></div>';
    var backdrop = root.firstElementChild;
    var card = backdrop.querySelector('.modal-card');
    S.modalDismissible = opts.dismissible !== false;
    S.modalOnClose = opts.onClose || null;
    requestAnimationFrame(function () { backdrop.classList.add('is-in'); });
    var focusTarget = card.querySelector('[autofocus]') || card.querySelector('.modal-close') || card;
    setTimeout(function () { try { focusTarget.focus({ preventScroll: true }); } catch (e) {} }, 40);
    backdrop.addEventListener('mousedown', function (e) {
      if (e.target === backdrop && S.modalDismissible) closeModal();
    });
  }
  function closeModal() {
    var root = $('#modal-root');
    if (!root || !root.firstElementChild) return;
    if (S.jobModalTimer) { clearInterval(S.jobModalTimer); S.jobModalTimer = null; }
    S.jobModal = null;
    var backdrop = root.firstElementChild;
    backdrop.classList.remove('is-in');
    backdrop.classList.add('is-out');
    var cb = S.modalOnClose; S.modalOnClose = null;
    setTimeout(function () {
      if (root.firstElementChild === backdrop) root.innerHTML = '';
      if (S.lastModalFocus && S.lastModalFocus.focus) { try { S.lastModalFocus.focus({ preventScroll: true }); } catch (e) {} }
      if (cb) cb();
    }, 140);
  }
  function modalIsOpen() { var r = $('#modal-root'); return !!(r && r.firstElementChild); }
  function openConfirm(opts) {
    S.confirmAction = opts.onConfirm || null;
    openModal({
      cardClass: 'modal-sm' + (opts.danger ? ' is-danger' : ''),
      html:
        '<div class="confirm-body">' +
        '<div class="confirm-ico ' + (opts.danger ? 'danger' : '') + '">' + I(opts.icon || (opts.danger ? 'alert-triangle' : 'info')) + '</div>' +
        '<h3 class="modal-title" id="modal-title">' + esc(opts.title || '确认操作') + '</h3>' +
        '<p class="confirm-msg">' + (opts.html || esc(opts.message || '')) + '</p>' +
        '</div>' +
        '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">' + esc(opts.cancelText || '取消') + '</button>' +
        '<button type="button" class="btn ' + (opts.danger ? 'btn-danger-solid' : 'btn-primary') + '" data-act="confirm-yes" data-confirm="' + (opts.confirmKey || '') + '">' + esc(opts.confirmText || '确认') + '</button>' +
        '</div>',
      dismissible: true
    });
  }

  /* --------------------------------------------------------- window / host -- */
  function winAction(action) {
    if (S.demo && !S.backendDown) {
      if (action === 'close') toast('演示模式：窗口控制不会真正关闭应用', { type: 'info' });
      return;
    }
    if (S.offline) return;
    try {
      if (window.__weiwei && typeof window.__weiwei.win === 'function') {
        window.__weiwei.win(action);
        return;
      }
    } catch (e) {}
    if (S.demo) { if (action === 'close') toast('演示模式：窗口控制不会真正关闭应用', { type: 'info' }); return; }
    if (action === 'drag') return;
    rawFetch('/api/window/action', { method: 'POST', body: { action: action }, timeout: 2500 }).catch(function () {});
  }
  function applyHostHints() {
    var boot = window.__WEIWEI_BOOT__ || window.__WEIWEI_HOST__ || null;
    var h = document.documentElement;
    var isHost = !!(window.__weiwei && window.__weiwei.isDesktop) || !!(boot && boot.platform);
    if (isHost) document.body.classList.add('is-host');
    if (boot && boot.platform) h.setAttribute('data-platform', boot.platform);
  }

  /* ------------------------------------------------------- DOM / shell ----- */
  function setRouteActive(route) {
    $$('.nav-item[data-route]').forEach(function (a) {
      var on = a.dataset.route === route;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $$('.tab[data-tab]').forEach(function (a) {
      var more = route === 'export' || route === 'models' || route === 'settings';
      var key = a.dataset.tab;
      var on = key === route || (key === 'more' && more);
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var page = $('#m-page');
    if (page) page.textContent = (ROUTES[route] || ROUTES.home).name;
    document.title = (ROUTES[route] ? ROUTES[route].name + ' · ' : '') + 'WeiweiSub';
  }
  function saveIndicatorHtml() {
    if (S.saveState === 'saving') return '<span class="save-state is-saving"><i class="spinner"></i> 保存中…</span>';
    return '<span class="save-state"><span class="save-check">' + I('check') + '</span> 已自动保存' + (S.lastSavedAt ? ' · ' + fmtSavedTime(S.lastSavedAt) : '') + '</span>';
  }
  function updateChrome() {
    setRouteActive(S.route);
    var isDemo = S.demo;
    var demoPill = isDemo ? '<span class="pill-demo" data-tip="演示模式：数据仅保存在本机浏览器，不会上传"><i class="dot"></i>演示模式</span>' : '';
    var demoPillMobile = isDemo ? '<span class="pill-demo pill-demo-sm" data-tip="演示模式"><i class="dot"></i>演示</span>' : '';
    var mPill = $('#m-demo-pill'); if (mPill) mPill.innerHTML = demoPillMobile;
    var center = $('#titlebar-center');
    if (center) {
      if (S.project) {
        center.innerHTML = demoPill +
          '<button type="button" class="tb-project" data-act="go" data-route="studio" data-tip="返回字幕工作台">' + I('captions') + '<span class="tb-project-name">' + esc(S.project.title) + '</span></button>' +
          '<span class="tb-divider"></span>' + saveIndicatorHtml();
      } else {
        center.innerHTML = demoPill + '<span class="tb-idle">' + I('sparkles') + ' 从一段声音开始</span>';
      }
    }
    renderSideFoot();
  }
  function renderSideFoot() {
    var el = $('#side-foot');
    if (!el) return;
    var ready = readyModels();
    var def = effectiveDefaultModel();
    var qReady = !!(S.qwen && S.qwen.ready);
    var pips = S.models.length ? S.models.map(function (m) {
      return '<i class="' + (m.downloaded || m.state === 'ready' ? 'on' : '') + '"></i>';
    }).join('') : '';
    var used = usedModelsBytes();
    var ms = modelSpaceInfo();
    var freeTxt = ms.free != null ? ((ms.drive ? ms.drive + ' ' : '') + '可用 ' + fmtBytes(ms.free)) : '可用 —';
    el.innerHTML =
      '<button type="button" class="qwen-mini" data-act="go" data-route="models">' +
        '<span class="qwen-ico">' + I('sparkles') + '</span>' +
        '<span class="qwen-mini-txt"><b>' + (S.qwen ? esc(S.qwen.name || 'Qwen') : 'Qwen') + ' 校对</b><small>' + (qReady ? '本地就绪 · 随安装包内置' : '当前不可用') + '</small></span>' +
        '<span class="qwen-mini-arrow">' + I('chevron-right') + '</span>' +
      '</button>' +
      '<button type="button" class="storage-mini' + (ms.low ? ' is-low' : '') + '" data-act="go" data-route="settings" data-tip="' + (ms.low ? '磁盘空间偏低 · 点击管理存储位置' : '管理存储位置与路径') + '" aria-label="存储与路径：' + esc(freeTxt) + '">' +
        '<div class="sm-head"><span>识别模型</span><span class="mono">' + (ready.length ? fmtBytes(used) : '未下载') + '</span></div>' +
        '<div class="sm-pips">' + (pips || '<i></i><i></i><i></i>') + '<span class="sm-free">' + esc(freeTxt) + '</span></div>' +
        (ms.low ? '<div class="sm-warn">' + I('alert-triangle') + ' 空间偏低 · 去设置迁移</div>' : '') +
      '</button>' +
      '<div class="side-version"><span>WeiweiSub</span><span class="mono">v' + esc((S.health && S.health.version) || '1.0.0') + '</span><span class="sv-mode">' + (S.demo ? '演示模式' : '本机模式') + '</span></div>';
    var badge = $('#nav-cue-count');
    if (badge) {
      var n = S.project && S.project.cues ? S.project.cues.length : 0;
      badge.hidden = !n;
      badge.textContent = n;
    }
    var mdot = $('#nav-models-dot');
    if (mdot) {
      var activeDl = S.models.some(function (m) { return m.state === 'downloading' || m.state === 'verifying'; });
      var missing = S.models.length > 0 && ready.length === 0;
      mdot.hidden = !(activeDl || missing);
      mdot.className = 'nav-dot' + (activeDl ? ' is-busy' : ' is-warn');
    }
  }
  function renderBanner() {
    var el = $('#banner-root');
    if (!el) return;
    if (!S.backendDown || S.demoExplicit || S.offline) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="conn-banner" role="status">' +
      '<span class="cb-ico">' + I('wifi-off') + '</span>' +
      '<div class="cb-txt"><b>未检测到本机服务，已自动切换到演示模式。</b><span>当前展示的是内置演示项目，所有操作仅在浏览器本地模拟。</span></div>' +
      '<div class="cb-actions"><button type="button" class="btn btn-sm btn-secondary" data-act="retry-connect">' + I('refresh') + ' 重试连接</button><button type="button" class="btn btn-sm btn-ghost" data-act="show-offline">查看原因</button></div>' +
      '</div>';
  }
  function renderOffline() {
    var root = $('#offline-root');
    if (!root) return;
    if (!S.offline) { root.innerHTML = ''; document.body.classList.remove('is-offline'); return; }
    document.body.classList.add('is-offline');
    root.innerHTML = '<div class="offline-screen" role="dialog" aria-modal="true" aria-labelledby="offline-title">' +
      '<div class="offline-aurora"></div>' +
      '<div class="offline-top"><img src="assets/logo-mark.svg" alt="" width="30" height="30"><span class="wordmark"><span class="wm-a">Weiwei</span><span class="wm-b">Sub</span></span><span class="offline-tag">字幕工作台</span></div>' +
      '<div class="offline-card">' +
        '<div class="offline-ico">' + I('wifi-off') + '</div>' +
        '<p class="eyebrow">CONNECTION LOST</p>' +
        '<h1 id="offline-title">暂时连不上本机服务</h1>' +
        '<p class="offline-desc">界面已经就绪，但没有收到本机服务的响应。WeiweiSub 的识别、校对与烧录都由本机应用提供，请确认你是通过应用窗口打开的。</p>' +
        '<ul class="offline-steps">' +
          '<li><span class="os-n">01</span><div><b>通过 WeiweiSub 应用启动</b><span>Windows 桌面端或 Android 端会自动启动本机服务；直接打开网页无法使用真实能力。</span></div></li>' +
          '<li><span class="os-n">02</span><div><b>确认应用没有被安全软件拦截</b><span>本机服务仅监听 127.0.0.1 的随机端口，不会访问外部网络。</span></div></li>' +
          '<li><span class="os-n">03</span><div><b>重试连接，或先体验演示模式</b><span>演示模式内置完整项目与模拟任务，所有界面和交互都可以直接体验。</span></div></li>' +
        '</ul>' +
        '<div class="offline-actions">' +
          '<button type="button" class="btn btn-primary btn-lg" data-act="offline-retry"' + (S.offlineBusy ? ' disabled' : '') + '>' + (S.offlineBusy ? '<i class="spinner"></i> 正在重试…' : I('refresh') + ' 重试连接') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-lg" data-act="offline-demo">' + I('play') + ' 继续使用演示模式</button>' +
        '</div>' +
        '<details class="offline-detail"><summary>技术细节</summary><div class="offline-code mono"><span>GET /api/health</span><span>' + esc(S.offlineErr || '无法连接本机服务（network error）') + '</span></div></details>' +
        '<p class="offline-foot"><span class="dot"></span> 所有数据仅保存在本机 · 不上传、不联网</p>' +
      '</div>' +
      '</div>';
  }
  function openDrawer() {
    S.drawerOpen = true;
    renderDrawer();
    document.body.classList.add('drawer-open');
  }
  function closeDrawer() {
    S.drawerOpen = false;
    var root = $('#drawer-root');
    if (root) root.innerHTML = '';
    document.body.classList.remove('drawer-open');
  }
  function renderDrawer() {
    var root = $('#drawer-root');
    if (!root) return;
    if (!S.drawerOpen) { root.innerHTML = ''; return; }
    var ready = readyModels();
    var nav = Object.keys(ROUTES).map(function (key) {
      var r = ROUTES[key];
      return '<a class="drawer-link' + (S.route === key ? ' is-active' : '') + '" href="#/' + key + '" data-drawer-close="1">' + I(r.icon) + '<span>' + r.name + '</span>' + (key === 'studio' && S.project && S.project.cues.length ? '<span class="drawer-count mono">' + S.project.cues.length + '</span>' : '') + I('chevron-right', 'drawer-chev') + '</a>';
    }).join('');
    root.innerHTML = '<div class="drawer-backdrop" data-act="close-drawer"></div>' +
      '<aside class="drawer" role="dialog" aria-modal="true" aria-label="导航菜单">' +
        '<div class="drawer-head"><a class="m-brand" href="#/home" data-drawer-close="1"><img src="assets/logo-mark.svg" alt="" width="28" height="28"><span class="wordmark"><span class="wm-a">Weiwei</span><span class="wm-b">Sub</span></span></a><button type="button" class="icon-btn" data-act="close-drawer" aria-label="关闭菜单">' + I('x') + '</button></div>' +
        (S.project ? '<button type="button" class="drawer-project" data-act="go" data-route="studio" data-drawer-close="1"><span class="dp-ico">' + I('captions') + '</span><span class="dp-txt"><small>当前项目</small><b>' + esc(S.project.title) + '</b></span>' + I('chevron-right') + '</button>' : '') +
        '<nav class="drawer-nav">' + nav + '</nav>' +
        '<div class="drawer-status">' +
          '<div class="ds-row"><span class="qwen-ico sm">' + I('sparkles') + '</span><div><b>' + (S.qwen ? esc(S.qwen.name) : 'Qwen') + '</b><small>' + (S.qwen && S.qwen.ready ? '本地校对就绪 · 随安装包内置' : '当前不可用') + '</small></div></div>' +
          '<div class="ds-row' + (modelSpaceInfo().low ? ' is-low' : '') + '"><span class="ds-ico">' + I('cube') + '</span><div><b>识别模型 ' + ready.length + ' / ' + (S.models.length || 3) + ' 已就绪' + (modelSpaceInfo().low ? ' · 空间偏低' : '') + '</b><small>' + (ready.length ? '已占用 ' + fmtBytes(usedModelsBytes()) : '尚未下载识别模型') + (modelSpaceInfo().free != null ? ' · ' + esc(modelSpaceInfo().drive || '') + ' 可用 ' + fmtBytes(modelSpaceInfo().free) : '') + '</small></div></div>' +
          (S.demo ? '<div class="ds-note">' + I('info') + ' 演示模式：数据仅保存在此浏览器</div>' : '') +
        '</div>' +
        '<div class="drawer-foot"><span>WeiweiSub v' + esc((S.health && S.health.version) || '1.0.0') + '</span><span>本地离线运行</span></div>' +
      '</aside>';
  }

  /* -------------------------------------------------------- model helpers -- */
  function isModelReady(m) { return !!(m && (m.downloaded || m.state === 'ready')); }
  function readyModels() { return (S.models || []).filter(isModelReady); }
  function modelById(id) { return (S.models || []).find(function (m) { return m.id === id; }) || null; }
  function modelName(id) { var m = modelById(id); return m ? m.name : (id || '未指定模型'); }
  function modelIcon(m) {
    if (!m) return 'cube';
    if (m.id === 'sensevoice') return 'audio-lines';
    if (m.id === 'paraformer') return 'type';
    if (m.id === 'whisper-base') return 'globe';
    return 'cube';
  }
  function recommendedModelForDownload() {
    var ready = readyModels();
    if (ready.length) return ready[0];
    var want = (S.health && S.health.defaultModelId) || 'sensevoice';
    return S.models.find(function (m) { return m.id === want; }) || S.models[0] || null;
  }
  function effectiveDefaultModel() {
    var ready = readyModels();
    if (!ready.length) return null;
    var pref = S.prefs.defaultModel;
    if (pref) { var pm = ready.find(function (m) { return m.id === pref; }); if (pm) return pm; }
    var hId = S.health && S.health.defaultModelId;
    return ready.find(function (m) { return m.id === hId; }) || ready.find(function (m) { return m.default; }) || ready[0];
  }
  function effectiveDefaultId() { var m = effectiveDefaultModel(); return m ? m.id : null; }
  function normalizeModel(m) {
    var out = Object.assign({}, m);
    out.languages = Array.isArray(out.languages) ? out.languages : [];
    out.tags = Array.isArray(out.tags) ? out.tags : [];
    out.state = out.state || (out.downloaded ? 'ready' : 'missing');
    out.downloaded = !!(out.downloaded || out.state === 'ready');
    out.progress = clamp(Number(out.progress) || 0, 0, 1);
    out.sizeBytes = Number(out.sizeBytes) || 0;
    out.default = !!out.default;
    out.error = out.error || '';
    return out;
  }
  function normalizeStyle(st) {
    var out = Object.assign({}, DEFAULT_STYLE, st || {});
    out.font = FONT_STACKS[out.font] ? out.font : 'sans';
    out.fontSize = clamp(Math.round(Number(out.fontSize) || 46), 28, 72);
    out.bold = !!out.bold;
    out.textColor = normalizeHex(out.textColor) || '#FFFFFF';
    out.outlineColor = normalizeHex(out.outlineColor) || '#0B0D12';
    out.outlineWidth = clamp(Number(out.outlineWidth) || 0, 0, 8);
    out.shadow = clamp(Math.round(Number(out.shadow) || 0), 0, 3);
    out.textOpacity = clamp(Number(out.textOpacity), 0.2, 1);
    if (isNaN(out.textOpacity)) out.textOpacity = 1;
    out.bgEnabled = !!out.bgEnabled;
    out.bgColor = normalizeHex(out.bgColor) || '#000000';
    out.bgOpacity = clamp(Number(out.bgOpacity), 0, 1);
    if (isNaN(out.bgOpacity)) out.bgOpacity = 0.55;
    out.position = ['bottom', 'top', 'center'].indexOf(out.position) >= 0 ? out.position : 'bottom';
    out.marginV = clamp(Math.round(Number(out.marginV) || 56), 20, 140);
    out.align = ['left', 'center', 'right'].indexOf(out.align) >= 0 ? out.align : 'center';
    out.maxWidth = clamp(Math.round(Number(out.maxWidth) || 84), 60, 100);
    out.lineHeight = clamp(Number(out.lineHeight) || 1.25, 1.05, 1.6);
    return out;
  }
  function normalizeMedia(m) {
    var out = Object.assign({}, m || {});
    out.name = out.name || (out.path ? String(out.path).split(/[\\/]/).pop() : '未命名素材');
    out.kind = out.kind || (out.hasVideo === false ? 'audio' : 'video');
    out.ext = out.ext || (out.name.match(/\.([a-zA-Z0-9]+)$/) || [])[1] || '';
    out.durationMs = Math.max(0, Math.round(Number(out.durationMs) || 0));
    out.sizeBytes = Number(out.sizeBytes) || 0;
    if (out.hasVideo == null) out.hasVideo = out.kind !== 'audio';
    if (out.hasAudio == null) out.hasAudio = true;
    return out;
  }
  function normalizeCues(cues) {
    if (!Array.isArray(cues)) return [];
    return cues.map(function (c, i) {
      var out = {
        id: c.id || ('c' + (i + 1)),
        start: Math.max(0, Math.round(Number(c.start) || 0)),
        end: Math.max(0, Math.round(Number(c.end) || 0)),
        text: String(c.text == null ? '' : c.text)
      };
      if (c.speaker) out.speaker = String(c.speaker);
      if (c.aiChanged) out.aiChanged = true;
      if (out.end <= out.start) out.end = out.start + 400;
      return out;
    });
  }
  function normalizeProject(p) {
    if (!p) return null;
    p.media = normalizeMedia(p.media || {});
    p.cues = normalizeCues(p.cues || []);
    p.style = normalizeStyle(p.style || null);
    p.title = p.title || stripExt(p.media.name) || '未命名项目';
    p.createdAt = p.createdAt || Date.now();
    p.updatedAt = p.updatedAt || Date.now();
    if (!p.selectedId || !p.cues.some(function (c) { return c.id === p.selectedId; })) p.selectedId = p.cues[0] ? p.cues[0].id : null;
    return p;
  }
  function cleanCueForApi(c) {
    var out = { id: c.id, start: Math.round(c.start), end: Math.round(c.end), text: c.text || '' };
    if (c.speaker) out.speaker = c.speaker;
    return out;
  }
  function modelReadyVersions() { return readyModels().map(function (m) { return m.id + ':' + m.state; }).join('|'); }

  /* ------------------------------------------------- project / persistence -- */
  function findProject(id) {
    if (!id) return null;
    if (S.project && S.project.id === id) return S.project;
    return S.projects.find(function (p) { return p.id === id; }) || null;
  }
  function persistProjectsArray() {
    try { LS.set('projects', S.projects); } catch (e) {}
  }
  function persistProjectNow(silent) {
    if (S.project) {
      S.project.style = clone(S.style);
      S.project.updatedAt = Date.now();
      var i = S.projects.findIndex(function (p) { return p.id === S.project.id; });
      if (i >= 0) S.projects[i] = S.project; else S.projects.unshift(S.project);
      S.projects.sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
      if (S.projects.length > 8) S.projects = S.projects.slice(0, 8);
      LS.set('projects', S.projects);
      LS.set('currentProjectId', S.project.id);
      LS.set('style', S.style);
    } else {
      LS.set('currentProjectId', null);
      LS.set('style', S.style);
    }
    S.lastSavedAt = Date.now();
  }
  function saveIndicatorHtml2() { return saveIndicatorHtml(); }
  function updateSaveIndicator() {
    $$('.js-save-state').forEach(function (el) { el.innerHTML = saveIndicatorHtml(); });
    var tb = $('#titlebar-center');
    if (tb) {
      var st = tb.querySelector('.save-state');
      if (st) st.outerHTML = saveIndicatorHtml();
    }
  }
  function autosave(immediate) {
    if (!S.project && !S.style) return;
    S.saveState = 'saving';
    updateSaveIndicator();
    clearTimeout(S.saveTimer);
    var write = function () {
      persistProjectNow();
      S.saveState = 'saved';
      S.lastSavedAt = Date.now();
      updateSaveIndicator();
    };
    if (immediate) write();
    else S.saveTimer = setTimeout(write, 420);
  }
  function savePrefs() { LS.set('prefs', S.prefs); }
  function saveStyleNow(silent) {
    if (S.project) { S.project.style = clone(S.style); }
    LS.set('style', S.style);
    autosave(true);
    if (!silent) toast('样式已保存，将用于烧录与 ASS 导出', { type: 'success' });
  }
  function resetHistory() { S.history = { past: [], future: [] }; S.editBurst = null; updateHistoryButtons(); }

  function loadPersistent() {
    S.prefs = Object.assign({ defaultModel: null, volume: 0.8, language: 'zh' }, LS.get('prefs', {}) || {});
    S.volume = clamp(Number(S.prefs.volume), 0, 1);
    if (isNaN(S.volume)) S.volume = 0.8;
    S.muted = false;
    S.exportOpts = Object.assign({ format: 'srt', includeTimestamps: false, includeSpeakers: false, title: '', outputName: '', projectId: null }, LS.get('exportOpts', {}) || {});
    S.burnOpts = Object.assign({ crf: 20, preset: 'medium', outputName: '', projectId: null }, LS.get('burnOpts', {}) || {});
    var projectsRaw = LS.get('projects', null);
    var exportsRaw = LS.get('exports', null);
    if (S.demo) {
      if (!Array.isArray(projectsRaw)) {
        if (S.emptySeed) { projectsRaw = []; LS.set('projects', []); }
        else { projectsRaw = window.WW_DEMO.makeProjects(); LS.set('projects', projectsRaw); }
      }
      S.projects = projectsRaw.map(normalizeProject);
      S.exports = Array.isArray(exportsRaw) ? exportsRaw : (S.emptySeed ? [] : clone(window.WW_DEMO.DEMO_EXPORTS));
      if (!Array.isArray(exportsRaw)) LS.set('exports', S.exports);
      var savedModels = LS.get('models', null);
      if (Array.isArray(savedModels) && savedModels.length) {
        DEMO.models = savedModels.map(function (m) { return Object.assign({}, (window.WW_DEMO.MODELS.find(function (x) { return x.id === m.id; }) || {}), m); });
      }
      DEMO.models.forEach(function (m) {
        if (m.state === 'downloading' || m.state === 'verifying' || m.state === 'error') {
          m.state = m.downloaded ? 'ready' : 'missing'; m.progress = m.downloaded ? 1 : 0; m.error = '';
        }
        m = normalizeModel(m);
      });
      DEMO.models = DEMO.models.map(normalizeModel);
      S.health = demoHealth();
      S.qwen = clone(DEMO.qwen);
      S.models = clone(DEMO.models);
      S.storage = demoModelsSnapshot().storage;
      S.modelsLoaded = true;
    } else {
      S.projects = Array.isArray(projectsRaw) ? projectsRaw.map(normalizeProject) : [];
      S.exports = Array.isArray(exportsRaw) ? exportsRaw : [];
    }
    var curId = LS.get('currentProjectId', null);
    S.project = S.projects.find(function (p) { return p.id === curId; }) || S.projects[0] || null;
    if (S.project) {
      S.project = normalizeProject(S.project);
      S.style = clone(S.project.style);
      var sc = selectedCue();
      S.currentTime = sc ? sc.start : 0;
    } else {
      S.style = normalizeStyle(LS.get('style', DEFAULT_STYLE));
      S.currentTime = 0;
    }
    S.lastSavedAt = Date.now();
    S.saveState = 'saved';
    S.lastBurn = LS.get('lastBurn', null);
    S.lastExport = null;
    S.lastAI = null; S.pendingReview = null; S.aiUndo = null; S.autoTranscribe = null;
    resetHistory();
    updateModelPrevStates();
  }
  function updateModelPrevStates() {
    S.modelPrevStates = {};
    (S.models || []).forEach(function (m) { S.modelPrevStates[m.id] = m.state; });
  }

  function ensureProjectOpts() {
    if (!S.project) return;
    var p = S.project;
    var base = sanitizeName(stripExt(p.media && p.media.name || p.title)) || 'subtitle';
    if (S.exportOpts.projectId !== p.id) {
      S.exportOpts = {
        format: S.exportOpts.format || 'srt',
        includeTimestamps: !!S.exportOpts.includeTimestamps,
        includeSpeakers: !!S.exportOpts.includeSpeakers,
        title: p.title,
        outputName: base + '_字幕',
        projectId: p.id
      };
      LS.set('exportOpts', S.exportOpts);
    }
    if (S.burnOpts.projectId !== p.id) {
      S.burnOpts = {
        crf: clamp(Number(S.burnOpts.crf) || 20, 16, 28),
        preset: S.burnOpts.preset || 'medium',
        outputName: base + '_字幕版',
        projectId: p.id
      };
      LS.set('burnOpts', S.burnOpts);
    }
  }
  function defaultBurnName() {
    var p = S.project;
    if (!p) return 'output_字幕版';
    return (sanitizeName(stripExt(p.media && p.media.name || p.title)) || 'output') + '_字幕版';
  }
  function defaultExportBase() {
    var p = S.project;
    if (!p) return 'subtitle';
    return (sanitizeName(stripExt(p.media && p.media.name || p.title)) || 'subtitle') + '_字幕';
  }

  /* ------------------------------------------------------------- selection -- */
  function currentCues() { return (S.project && S.project.cues) || []; }
  function selectedCue() {
    if (!S.project) return null;
    return S.project.cues.find(function (c) { return c.id === S.project.selectedId; }) || null;
  }
  function cueById(id) { return currentCues().find(function (c) { return c.id === id; }) || null; }
  function cueAt(ms) {
    var cues = currentCues();
    if (!cues.length) return null;
    var sel = selectedCue();
    if (sel && ms >= sel.start && ms < sel.end) return sel;
    for (var i = 0; i < cues.length; i++) { if (ms >= cues[i].start && ms < cues[i].end) return cues[i]; }
    return null;
  }
  function getDuration() { return (S.project && S.project.media && S.project.media.durationMs) || 0; }
  function overlayCue() {
    var c = cueAt(S.currentTime);
    if (!c && !S.playing) c = selectedCue();
    return c;
  }
  function stylePreviewText() {
    if (S.styleSample && S.styleSample.trim()) return S.styleSample;
    var c = selectedCue() || currentCues()[0];
    return c && c.text ? c.text : '这座城市在夜里，才慢慢醒来。';
  }

  /* ----------------------------------------------------------- playback ----- */
  function seekTo(ms, opts) {
    opts = opts || {};
    var dur = getDuration();
    S.currentTime = clamp(Math.round(ms), 0, Math.max(0, dur));
    if (S.mediaEl && !S.demo) { try { S.mediaEl.currentTime = S.currentTime / 1000; } catch (e) {} }
    updateTransport();
    renderSubtitleOverlay();
    if (S.wave) S.wave.paint();
  }
  function togglePlay() {
    if (!S.project || !S.project.media) return;
    if (S.playing) { pausePlayback(); return; }
    var dur = getDuration();
    if (S.currentTime >= dur - 40) { S.currentTime = 0; if (S.mediaEl && !S.demo) { try { S.mediaEl.currentTime = 0; } catch (e) {} } }
    S.playing = true;
    if (S.mediaEl && !S.demo) {
      try {
        S.mediaEl.volume = S.muted ? 0 : S.volume;
        var pr = S.mediaEl.play();
        if (pr && pr.catch) pr.catch(function (err) {
          S.playing = false; stopTick(); updateTransport();
          toast('无法播放预览：' + (err && err.message ? err.message : '请检查媒体文件是否存在'), { type: 'error' });
        });
      } catch (e) { S.playing = false; toast('无法播放预览', { type: 'error' }); }
    }
    startTick();
    updateTransport();
  }
  function pausePlayback() {
    S.playing = false;
    stopTick();
    if (S.mediaEl && !S.demo) { try { S.mediaEl.pause(); } catch (e) {} }
    updateTransport();
  }
  function startTick() {
    stopTick();
    S.lastTick = performance.now();
    var loop = function (now) {
      if (!S.playing) { S.tickId = null; return; }
      var dt = Math.min(120, now - (S.lastTick || now));
      S.lastTick = now;
      if (S.mediaEl && !S.demo) {
        S.currentTime = clamp(S.mediaEl.currentTime * 1000, 0, getDuration());
      } else {
        S.currentTime = Math.min(getDuration(), S.currentTime + dt);
        if (S.currentTime >= getDuration()) {
          S.currentTime = getDuration();
          S.playing = false;
          applyTimeUI();
          S.tickId = null;
          return;
        }
      }
      applyTimeUI();
      S.tickId = requestAnimationFrame(loop);
    };
    S.tickId = requestAnimationFrame(loop);
  }
  function stopTick() {
    if (S.tickId) { cancelAnimationFrame(S.tickId); S.tickId = null; }
  }
  function applyTimeUI() {
    var cur = fmtClock(S.currentTime), dur = fmtClock(getDuration());
    $$('.js-time-cur').forEach(function (e) { e.textContent = cur; });
    $$('.js-time-dur').forEach(function (e) { e.textContent = dur; });
    var seek = $('#seek-range');
    if (seek && !S.seekDragging) {
      var max = Math.max(1, getDuration());
      seek.max = String(max);
      seek.value = String(Math.round(clamp(S.currentTime, 0, max)));
      setRangeFill(seek);
    }
    $$('.js-play-btn').forEach(function (b) {
      b.innerHTML = I(S.playing ? 'pause' : 'play');
      b.setAttribute('aria-label', S.playing ? '暂停' : '播放');
      b.classList.toggle('is-playing', S.playing);
    });
    var stage = $('#stage');
    if (stage) stage.classList.toggle('is-playing', S.playing);
    if (S.wave) S.wave.paint();
    renderSubtitleOverlay();
  }
  function updateTransport() {
    var cur = fmtClock(S.currentTime), dur = fmtClock(getDuration());
    $$('.js-time-cur').forEach(function (e) { e.textContent = cur; });
    $$('.js-time-dur').forEach(function (e) { e.textContent = dur; });
    var seek = $('#seek-range');
    if (seek && !S.seekDragging) {
      var max = Math.max(1, getDuration());
      seek.max = String(max);
      seek.value = String(Math.round(clamp(S.currentTime, 0, max)));
      setRangeFill(seek);
    }
    $$('.js-play-btn').forEach(function (b) {
      b.innerHTML = I(S.playing ? 'pause' : 'play');
      b.setAttribute('aria-label', S.playing ? '暂停' : '播放');
      b.classList.toggle('is-playing', S.playing);
    });
    var vol = $('#vol-range');
    if (vol) { vol.value = String(Math.round((S.muted ? 0 : S.volume) * 100)); setRangeFill(vol); }
    $$('.js-vol-btn').forEach(function (b) {
      b.innerHTML = I(S.muted || S.volume === 0 ? 'volume-x' : 'volume');
      b.setAttribute('aria-label', S.muted ? '取消静音' : '静音');
    });
    var stage = $('#stage');
    if (stage) stage.classList.toggle('is-playing', S.playing);
    if (S.wave) S.wave.paint();
  }
  function setRangeFill(el) {
    if (!el) return;
    var min = Number(el.min) || 0, max = Number(el.max) || 100, v = Number(el.value) || 0;
    var pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--p', clamp(pct, 0, 100) + '%');
  }
  function setVolume(v) {
    S.volume = clamp(v, 0, 1);
    S.muted = false;
    S.prefs.volume = S.volume;
    savePrefs();
    if (S.mediaEl && !S.demo) { try { S.mediaEl.volume = S.volume; S.mediaEl.muted = false; } catch (e) {} }
    updateTransport();
  }
  function toggleMute() {
    S.muted = !S.muted;
    if (S.mediaEl && !S.demo) { try { S.mediaEl.muted = S.muted; S.mediaEl.volume = S.volume; } catch (e) {} }
    updateTransport();
  }
  function selectAdjacentCue(dir) {
    var cues = currentCues();
    if (!cues.length) return;
    var idx = cues.findIndex(function (c) { return c.id === (S.project && S.project.selectedId); });
    if (idx < 0) idx = dir > 0 ? -1 : 0;
    var next = clamp(idx + dir, 0, cues.length - 1);
    if (cues[next]) selectCue(cues[next].id, { seek: true });
  }

  /* --------------------------------------------------------------- waveform -- */
  function ensurePeaks() {
    if (!S.project) return [];
    if (!Array.isArray(S.project.peaks) || !S.project.peaks.length) {
      S.project.peaks = window.WW_DEMO.genPeaks(S.project.cues || [], getDuration(), 420);
    }
    return S.project.peaks;
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function initWave() {
    if (S.wave) { try { S.wave.destroy(); } catch (e) {} S.wave = null; }
    var canvas = $('#wave-canvas');
    if (!canvas || !S.project) return;
    var ctx = canvas.getContext('2d');
    var base = document.createElement('canvas');
    var dpr = 1, W = 0, H = 0;
    var ro = null;

    function layout() {
      var rect = canvas.getBoundingClientRect();
      W = Math.max(120, Math.round(rect.width));
      H = Math.max(64, Math.round(rect.height));
      dpr = Math.min(2.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      base.width = canvas.width; base.height = canvas.height;
      drawBase();
    }
    function drawBase() {
      var bctx = base.getContext('2d');
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.clearRect(0, 0, W, H);
      var dur = Math.max(1, getDuration());
      var cues = currentCues();
      var top = 8, bottom = H - 20, mid = (top + bottom) / 2;
      // cue blocks
      cues.forEach(function (c) {
        var x1 = (c.start / dur) * W, x2 = (c.end / dur) * W;
        var w = Math.max(3, x2 - x1);
        var sel = c.id === S.project.selectedId;
        var y = top + 1, h = bottom - top - 2;
        rr(bctx, x1, y, w, h, 6);
        if (c.aiChanged) bctx.fillStyle = sel ? 'rgba(255,184,107,.14)' : 'rgba(255,184,107,.07)';
        else bctx.fillStyle = sel ? 'rgba(94,234,212,.11)' : 'rgba(255,255,255,.035)';
        bctx.fill();
        bctx.lineWidth = 1;
        bctx.strokeStyle = sel ? 'rgba(94,234,212,.55)' : (c.aiChanged ? 'rgba(255,184,107,.38)' : 'rgba(255,255,255,.07)');
        bctx.stroke();
      });
      // baseline
      bctx.strokeStyle = 'rgba(255,255,255,.06)';
      bctx.lineWidth = 1;
      bctx.beginPath(); bctx.moveTo(0, mid); bctx.lineTo(W, mid); bctx.stroke();
      // ticks
      bctx.font = '10px "Cascadia Mono", Consolas, "SF Mono", monospace';
      bctx.fillStyle = 'rgba(148,160,180,.68)';
      bctx.textBaseline = 'alphabetic';
      for (var i = 0; i <= 4; i++) {
        var tx = (i / 4) * (W - 1);
        bctx.textAlign = i === 0 ? 'left' : (i === 4 ? 'right' : 'center');
        bctx.fillText(fmtClock((i / 4) * dur), tx, H - 4);
        bctx.strokeStyle = 'rgba(255,255,255,.12)';
        bctx.beginPath(); bctx.moveTo(tx, H - 21); bctx.lineTo(tx, H - 17); bctx.stroke();
      }
    }
    function paint() {
      if (!ctx || !W) return;
      var dur = Math.max(1, getDuration());
      var peaks = ensurePeaks();
      var px = clamp((S.currentTime / dur) * W, 0, W);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var top = 11, bottom = H - 23, mid = (top + bottom) / 2;
      var ampMax = (bottom - top) / 2;
      var bars = Math.min(peaks.length, Math.max(72, Math.round(W / 2.35)));
      var step = W / bars;
      var bw = clamp(step * 0.56, 1.2, 4.4);
      var grad = ctx.createLinearGradient(0, 0, Math.max(2, px), 0);
      grad.addColorStop(0, '#5EEAD4');
      grad.addColorStop(0.65, '#7FE3E6');
      grad.addColorStop(1, '#9FAEFF');
      for (var i = 0; i < bars; i++) {
        var i0 = Math.floor((i / bars) * peaks.length);
        var i1 = Math.max(i0 + 1, Math.floor(((i + 1) / bars) * peaks.length));
        var sum = 0, cnt = 0;
        for (var k = i0; k < i1 && k < peaks.length; k++) { sum += peaks[k]; cnt++; }
        var amp = cnt ? sum / cnt : 0.1;
        var h = Math.max(2.4, Math.min(1, amp) * ampMax * 1.92);
        var x = i * step + (step - bw) / 2;
        var y = mid - h / 2;
        var played = x + bw / 2 <= px;
        rr(ctx, x, y, bw, h, Math.min(bw / 2, 2.4));
        if (played) ctx.fillStyle = grad;
        else ctx.fillStyle = 'rgba(150,166,190,.38)';
        ctx.fill();
      }
      // playhead
      if (px > 0 || S.currentTime > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(190,255,246,.92)';
        ctx.lineWidth = 1.5;
        ctx.shadowColor = 'rgba(94,234,212,.9)';
        ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.moveTo(px, 4); ctx.lineTo(px, H - 17); ctx.stroke();
        ctx.restore();
        ctx.beginPath(); ctx.arc(px, H - 17, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#EAFFFB'; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = '#5EEAD4'; ctx.stroke();
      }
      canvas.setAttribute('aria-valuenow', String(Math.round(S.currentTime)));
      canvas.setAttribute('aria-valuemax', String(Math.round(dur)));
    }
    function timeFromEvent(e) {
      var rect = canvas.getBoundingClientRect();
      var x = clamp(e.clientX - rect.left, 0, rect.width);
      return (x / Math.max(1, rect.width)) * getDuration();
    }
    var dragging = false;
    function onDown(e) {
      if (e.button != null && e.button !== 0) return;
      dragging = true;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      seekTo(timeFromEvent(e));
      e.preventDefault();
    }
    function onMove(e) {
      if (!dragging) return;
      seekTo(timeFromEvent(e));
    }
    function onUp(e) {
      if (!dragging) return;
      dragging = false;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) {}
    }
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); seekTo(S.currentTime - 500); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); seekTo(S.currentTime + 500); }
      else if (e.key === 'Home') { e.preventDefault(); seekTo(0); }
      else if (e.key === 'End') { e.preventDefault(); seekTo(getDuration()); }
    });
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { layout(); paint(); });
      ro.observe(canvas);
    } else {
      window.addEventListener('resize', layout);
    }
    layout();
    updateTransport();
    S.wave = {
      build: function () { drawBase(); paint(); },
      paint: paint,
      destroy: function () {
        if (ro) { try { ro.disconnect(); } catch (e) {} }
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
      }
    };
  }

  /* ---------------------------------------------------------- subtitle render */
  function renderSubtitleOverlay() {
    $$('.stage-sub').forEach(function (el) {
      var stage = el.closest('.stage');
      if (!stage) return;
      var mode = el.dataset.subMode || 'studio';
      var text = '';
      if (mode === 'style') text = stylePreviewText();
      else if (mode === 'mini') {
        var c0 = selectedCue() || currentCues()[0];
        text = c0 ? c0.text : '把声音，变成字幕。';
      } else {
        var c = overlayCue();
        text = c ? c.text : '';
      }
      var w = stage.clientWidth || 600;
      var h = stage.clientHeight || Math.round(w * 9 / 16);
      // Burn-in uses a 1080p design canvas: font = style.fontSize * videoHeight / 1080.
      // Scale the preview by stageHeight / 1080 too (the old mobile 760 reference made
      // preview subtitles ~42% larger than the burnt result).
      var ref = 1080;
      var scale = Math.max(0.05, (h || w * 9 / 16) / ref);
      var st = S.style;
      var fontPx = Math.max(6, st.fontSize * scale);
      var mv = Math.max(0, st.marginV * scale);
      var outline = st.outlineWidth * scale;
      var shadowOff = Math.max(0, (st.shadow || 0) * scale);
      var textOpacity = st.textOpacity == null ? 1 : st.textOpacity;
      var key = [mode, text, w, h, st.font, st.fontSize, st.bold, st.textColor, st.outlineColor, st.outlineWidth, st.shadow, textOpacity, st.bgEnabled, st.bgColor, st.bgOpacity, st.position, st.marginV, st.align, st.maxWidth, st.lineHeight].join('|');
      if (el.dataset.subKey === key) return;
      el.dataset.subKey = key;
      if (!text) { el.style.display = 'none'; return; }
      el.style.display = 'flex';
      el.className = 'stage-sub pos-' + st.position + ' align-' + st.align;
      el.style.cssText = 'position:absolute;left:0;right:0;padding:0 4.5%;display:flex;z-index:4;pointer-events:none;justify-content:' +
        (st.align === 'left' ? 'flex-start' : st.align === 'right' ? 'flex-end' : 'center') + ';' +
        (st.position === 'top' ? 'top:' + mv.toFixed(2) + 'px;' : st.position === 'center' ? 'top:50%;transform:translateY(-50%);' : 'bottom:' + mv.toFixed(2) + 'px;');
      if (!el.firstElementChild) el.innerHTML = '<div class="sub-box"><span class="sub-text"></span></div>';
      var box = el.querySelector('.sub-box');
      var textEl = el.querySelector('.sub-text');
      box.style.maxWidth = Math.max(40, (w * st.maxWidth) / 100).toFixed(1) + 'px';
      box.style.textAlign = st.align;
      box.style.background = st.bgEnabled ? hexToRgba(st.bgColor, st.bgOpacity) : 'transparent';
      // ASS BorderStyle=3 draws a square box with uniform padding (= font * 0.14);
      // mirror that instead of the old mismatched rounded pill.
      // Match ASS: padding = 0.14em, min 3px on the 1080p design canvas (= 0.55 CSS px
      // on a 199px-tall mobile stage).
      var boxPad = st.bgEnabled ? Math.max(0.55, 0.14 * fontPx) : 0;
      box.style.padding = boxPad ? boxPad.toFixed(2) + 'px' : '0';
      box.style.borderRadius = '0';
      textEl.textContent = text;
      // libass outlines expand OUTWARD from the glyph. -webkit-text-stroke is centred
      // and (on older WebViews) ignores paint-order, which made the preview look like a
      // black blob inside the letters. Emulate the outward outline with a ring of hard
      // text-shadows, plus the same down-right shadow the ASS style uses.
      var shadows = [];
      function addRing(radius, color) {
        if (radius <= 0.05) return;
        var n = 20;
        for (var ri = 0; ri < n; ri++) {
          var ang = Math.PI * 2 * ri / n;
          shadows.push((Math.cos(ang) * radius).toFixed(2) + 'px ' + (Math.sin(ang) * radius).toFixed(2) + 'px 0 ' + color);
        }
      }
      if (!st.bgEnabled) {
        addRing(outline, st.outlineColor);
        if (shadowOff > 0.05) shadows.push(shadowOff.toFixed(2) + 'px ' + shadowOff.toFixed(2) + 'px 0 rgba(0,0,0,.55)');
      }
      textEl.style.cssText = 'display:inline-block;font-family:' + FONT_STACKS[st.font] + ';font-size:' + fontPx.toFixed(2) + 'px;font-weight:' + (st.bold ? '700' : '500') + ';line-height:' + st.lineHeight + ';color:' + hexToRgba(st.textColor, textOpacity) + ';white-space:pre-wrap;word-break:break-word;' +
        (shadows.length ? 'text-shadow:' + shadows.join(',') + ';' : '');
    });
  }

  /* ---------------------------------------------------- stage / art helpers -- */
  function titleCardHtml(project) {
    if (!project) return '';
    var tp = titleParts(project.title);
    return '<div class="stage-titlecard"><span class="stc-kicker">WEIWEI ORIGINAL</span><span class="stc-main">' + esc(tp.main) + '</span>' + (tp.sub ? '<span class="stc-sub">' + esc(tp.sub) + '</span>' : '') + '</div>';
  }
  function sceneArtHtml(project, opts) {
    opts = opts || {};
    return '<div class="stage-art art-scene"><div class="art-scene-bg"></div><div class="art-grain"></div><div class="art-vignette"></div>' +
      (opts.titlecard && project ? titleCardHtml(project) : '') + '</div>';
  }
  function kitchenArtHtml(project, opts) {
    opts = opts || {};
    return '<div class="stage-art art-kitchen"><div class="ak-glow"></div><div class="ak-steam"><i></i><i></i><i></i><i></i></div><div class="ak-leaf"></div><div class="art-grain"></div><div class="art-vignette"></div>' +
      (opts.titlecard && project ? titleCardHtml(project) : '') + '</div>';
  }
  function audioArtHtml(project) {
    var tp = project ? titleParts(project.title) : { main: '音频预览', sub: '本地音频' };
    var bars = '';
    for (var i = 0; i < 52; i++) {
      var h = 14 + 74 * Math.abs(Math.sin(i * 0.47 + 0.8)) * (0.5 + 0.5 * Math.abs(Math.sin(i * 0.21 + 0.3)));
      bars += '<i style="height:' + Math.round(h) + '%;--i:' + i + '"></i>';
    }
    return '<div class="stage-art art-audio"><div class="audio-art">' +
      '<div class="aa-rings"><i></i><i></i><i></i></div>' +
      '<div class="aa-kicker">WEIWEI AUDIO</div>' +
      '<div class="aa-title">' + esc(tp.main) + '</div>' +
      '<div class="aa-sub">' + esc(tp.sub || '本地音频') + ' · 音频节目</div>' +
      '<div class="aa-bars">' + bars + '</div>' +
      '</div><div class="art-grain"></div><div class="art-vignette"></div></div>';
  }
  /**
   * Preview playback uses the H.264 proxy when the original is 10-bit/HEVC/HDR
   * (WebView on many phones shows a black frame for those); ASR, waveform, export
   * and burn-in keep using the untouched original path.
   */
  function mediaPlayPath(media) {
    if (!media) return '';
    return media.previewPath || media.path || '';
  }
  /**
   * The stage used CSS aspect-ratio, which old Android WebViews (Chrome 83 on the
   * test emulator, and some ColorOS builds) do not support — the stage then had
   * height 0 and previews looked empty. A padding-top box works everywhere and lets
   * us follow the source aspect ratio, so the 1080p-based subtitle scale is truly
   * WYSIWYG for both landscape and portrait videos.
   */
  function stagePadStyle(media) {
    var w = media && Number(media.width) || 0;
    var h = media && Number(media.height) || 0;
    var pct = (w > 0 && h > 0) ? (h / w * 100) : 56.25;
    pct = clamp(pct, 32, 200);
    return ' style="padding-top:' + pct.toFixed(4) + '%"';
  }
  function stageInnerFor(project, opts) {
    opts = opts || {};
    var mode = opts.mode || 'studio';
    if (project && !S.demo && project.media && project.media.hasVideo && mode !== 'mini') {
      var url = '/media?path=' + encodeURIComponent(mediaPlayPath(project.media));
      if (mode === 'style') {
        return '<video class="stage-media" id="style-media" src="' + url + '" muted loop autoplay playsinline preload="metadata"></video>';
      }
      return '<video class="stage-media" id="stage-media" src="' + url + '" playsinline preload="metadata"></video>';
    }
    if (mode === 'mini') {
      return sceneArtHtml(project, { titlecard: false });
    }
    if (project && project.media && project.media.kind === 'audio' && mode === 'studio') {
      var audioTag = (!S.demo && project.media.path) ? '<audio id="stage-media" src="/media?path=' + encodeURIComponent(project.media.path) + '" preload="metadata"></audio>' : '';
      return audioArtHtml(project) + audioTag;
    }
    if (project && project.cover === 'kitchen' && S.demo) return kitchenArtHtml(project, { titlecard: true });
    return sceneArtHtml(project, { titlecard: !!project && mode !== 'style' });
  }
  function projectCoverHtml(p) {
    if (p.cover === 'kitchen') return '<div class="cover-art cover-kitchen"><div class="ck-glow"></div><div class="ck-steam"><i></i><i></i><i></i></div></div>';
    if (p.media && p.media.kind === 'audio') {
      return '<div class="cover-art cover-radio"><div class="cr-glow"></div><div class="cr-rings"><i></i><i></i><i></i></div><div class="cr-title">' + esc(titleParts(p.title).main) + '</div></div>';
    }
    return '<div class="cover-art cover-scene"><div class="cover-scene-bg"></div><div class="cover-shade"></div><div class="cover-title">' + esc(titleParts(p.title).main) + '</div></div>';
  }
  function heroBarsHtml() {
    var out = '';
    for (var i = 0; i < 42; i++) {
      var h = 14 + 80 * Math.abs(Math.sin(i * 0.44 + 1.1)) * (0.52 + 0.48 * Math.abs(Math.sin(i * 0.19 + 0.5)));
      out += '<i style="height:' + Math.round(h) + '%;--i:' + i + '"></i>';
    }
    return out;
  }

  /* ----------------------------------------------------------- media / pick -- */
  function normalizePickedMedia(res) {
    if (!res || !res.media) throw new ApiError('未选择媒体文件');
    return normalizeMedia(res.media);
  }
  function createProjectFromMedia(media) {
    var base = stripExt(media.name || '未命名项目').replace(/[_]+/g, ' ').trim() || '未命名项目';
    var title = base.length > 30 ? base.slice(0, 30) : base;
    var cover = media.kind === 'audio' ? 'radio' : (media.name && /厨房|美食|菜|面|food|kitchen/i.test(media.name) ? 'kitchen' : 'city');
    var proj = normalizeProject({
      id: uid('proj'),
      title: title,
      cover: cover,
      source: S.demo ? 'demo' : 'real',
      media: media,
      cues: [],
      selectedId: null,
      style: clone(S.style || DEFAULT_STYLE),
      modelId: (effectiveDefaultModel() || {}).id || (S.health && S.health.defaultModelId) || 'sensevoice',
      language: (S.project && S.project.language) || S.prefs.language || 'zh',
      peaks: null,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    if (S.demo) proj.peaks = window.WW_DEMO.genPeaks(window.WW_DEMO.cuesForProject(proj), proj.media.durationMs, 420);
    S.projects.unshift(proj);
    S.project = proj;
    S.style = clone(proj.style);
    S.currentTime = 0; S.playing = false;
    S.lastAI = null; S.pendingReview = null; S.lastBurn = null; S.lastExport = null; S.aiUndo = null;
    S.jobs.transcribe = null;
    resetHistory();
    ensureProjectOpts();
    persistProjectNow();
    S.saveState = 'saved';
    S.lastSavedAt = Date.now();
    updateChrome();
    if (!S.demo) fetchWaveformFor(proj);
    return proj;
  }
  async function fetchWaveformFor(proj) {
    if (S.demo || !proj || !proj.media || !proj.media.path) return;
    if (Array.isArray(proj.peaks) && proj.peaks.length) return;
    try {
      var res = await api('/api/media/waveform', { path: proj.media.path, buckets: 420 });
      if (res && Array.isArray(res.peaks) && res.peaks.length) {
        proj.peaks = res.peaks.map(function (v) { return clamp(Number(v) || 0, 0, 1); });
        if (S.project && S.project.id === proj.id) { if (S.wave) S.wave.build(); }
        persistProjectsArray();
      }
    } catch (e) { /* 波形失败不阻塞：自动使用合成波形 */ }
  }
  async function pickMedia() {
    if (S.picking) return;
    S.picking = true;
    document.body.classList.add('is-picking');
    $$('[data-act="pick-media"]').forEach(function (b) { b.classList.add('is-busy'); b.setAttribute('aria-busy', 'true'); });
    try {
      if (S.demo) await sleep(420);
      var res = await api('/api/media/pick', { kind: 'media' }, { timeout: 600000 });
      var media = normalizePickedMedia(res);
      var proj = createProjectFromMedia(media);
      closeDrawer();
      if (S.route === 'studio') renderStudio(); else navigate('studio');
      toast('已导入「' + media.name + '」，点击“开始识别”生成字幕', { type: 'success' });
    } catch (e) {
      if (!(e && e.cancelled)) toast((e && e.message) || '导入素材失败', { type: 'error' });
    } finally {
      S.picking = false;
      document.body.classList.remove('is-picking');
      $$('[data-act="pick-media"]').forEach(function (b) { b.classList.remove('is-busy'); b.removeAttribute('aria-busy'); });
    }
  }
  function switchProject(id) {
    if (S.project && S.project.id === id) { closeDrawer(); navigate('studio'); return; }
    pausePlayback();
    if (S.project) persistProjectNow();
    var p = S.projects.find(function (x) { return x.id === id; });
    if (!p) { toast('项目不存在或已被删除', { type: 'error' }); return; }
    S.project = normalizeProject(p);
    S.style = clone(S.project.style);
    var sc = selectedCue();
    S.currentTime = sc ? sc.start : 0;
    S.playing = false; S.mediaEl = null;
    S.editBurst = null; S.lastAI = null; S.pendingReview = null; S.lastBurn = null; S.lastExport = null; S.aiUndo = null;
    resetHistory();
    ensureProjectOpts();
    LS.set('currentProjectId', S.project.id);
    LS.set('style', S.style);
    S.saveState = 'saved'; S.lastSavedAt = Date.now();
    closeDrawer();
    updateChrome();
    if (S.route !== 'studio') navigate('studio'); else renderStudio();
  }
  function deleteProject(id) {
    var p = S.projects.find(function (x) { return x.id === id; });
    if (!p) return;
    var wasCurrent = S.project && S.project.id === id;
    if (wasCurrent) pausePlayback();
    S.projects = S.projects.filter(function (x) { return x.id !== id; });
    persistProjectsArray();
    if (wasCurrent) {
      S.project = S.projects[0] || null;
      if (S.project) {
        S.style = clone(S.project.style);
        var sc = selectedCue(); S.currentTime = sc ? sc.start : 0;
        LS.set('currentProjectId', S.project.id);
        ensureProjectOpts();
      } else {
        LS.set('currentProjectId', null);
        S.currentTime = 0;
        S.style = normalizeStyle(LS.get('style', DEFAULT_STYLE));
      }
      S.lastAI = null; S.pendingReview = null; S.lastBurn = null; S.lastExport = null;
      resetHistory();
      updateChrome();
      if (S.route === 'studio' || S.route === 'style' || S.route === 'burn' || S.route === 'export') { renderView({ resetScroll: true }); }
      else renderView();
    } else {
      updateChrome();
      if (S.route === 'home') renderView();
    }
    toast('已删除项目「' + p.title + '」', { type: 'info', duration: 3000 });
  }
  function openProjectMenu(anchor, id) {
    var p = S.projects.find(function (x) { return x.id === id; });
    if (!p) return;
    showMenu({
      anchor: anchor, width: 210, header: p.title,
      items: [
        { value: 'open', label: '打开项目', icon: 'captions', desc: '进入字幕工作台' },
        { value: 'rename', label: '重命名', icon: 'pencil' },
        { sep: true },
        { value: 'delete', label: '删除项目', icon: 'trash', danger: true, desc: '仅删除本地草稿记录' }
      ],
      onPick: function (v) {
        if (v === 'open') switchProject(id);
        else if (v === 'rename') openRenameModal(id);
        else if (v === 'delete') {
          openConfirm({
            title: '删除项目草稿？', danger: true, icon: 'trash', confirmText: '删除项目',
            message: '「' + p.title + '」的字幕草稿、样式与本地记录将被删除；已导出的文件与原始素材不受影响。',
            onConfirm: function () { deleteProject(id); }
          });
        }
      }
    });
  }
  function openRenameModal(id) {
    var p = findProject(id) || S.project;
    if (!p) return;
    openModal({
      cardClass: 'modal-sm',
      html:
        '<div class="modal-head"><div><p class="eyebrow">RENAME</p><h3 class="modal-title" id="modal-title">重命名项目</h3></div><button type="button" class="icon-btn modal-close" data-act="close-modal" aria-label="关闭">' + I('x') + '</button></div>' +
        '<div class="modal-body"><label class="field-label" for="rename-input">项目名称</label><input id="rename-input" class="input input-lg" type="text" maxlength="40" value="' + esc(p.title) + '" autofocus placeholder="给项目起个名字"></div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-act="close-modal">取消</button><button type="button" class="btn btn-primary" data-act="rename-save" data-id="' + esc(p.id) + '">保存名称</button></div>',
      dismissible: true
    });
  }
  function saveRename(id) {
    var input = $('#rename-input');
    var val = input ? input.value.trim() : '';
    if (!val) { toast('项目名称不能为空', { type: 'warn' }); if (input) input.focus(); return; }
    var p = findProject(id);
    if (!p) { closeModal(); return; }
    var oldTitle = p.title;
    p.title = val.slice(0, 40);
    p.updatedAt = Date.now();
    if (S.project && S.project.id === p.id) autosave(true); else persistProjectsArray();
    var ex = S.exportOpts;
    if (ex && ex.projectId === p.id && (!ex.title || ex.title === oldTitle)) { ex.title = p.title; LS.set('exportOpts', ex); }
    closeModal();
    if (S.route === 'studio' && S.project && S.project.id === p.id) {
      var t = $('#studio-title'); if (t) t.textContent = p.title;
      updateChrome();
      updateStudioMeta();
    } else if (S.route === 'home' || S.route === 'settings' || S.route === 'burn' || S.route === 'export') {
      renderView({ keepScroll: true });
    } else {
      updateChrome();
    }
    toast('项目已重命名为「' + p.title + '」', { type: 'success', duration: 2600 });
  }

  /* ------------------------------------------------------------- recording -- */
  function recordModalHtml() {
    var elapsed = S.record ? Date.now() - S.record.startedAt : 0;
    var bars = '';
    for (var i = 0; i < 32; i++) bars += '<i style="--i:' + i + '"></i>';
    return '<div class="record-modal">' +
      '<div class="rec-top"><span class="rec-live"><i class="rec-dot"></i> 正在录音</span><span class="rec-badge">本地麦克风</span></div>' +
      '<h3 class="modal-title" id="modal-title">' + (S.record && S.record.stopping ? '正在保存录音…' : '对着麦克风，说点什么') + '</h3>' +
      '<p class="rec-sub">录音会保存在本机，结束后可直接进入字幕识别。</p>' +
      '<div class="rec-bars" id="rec-bars">' + bars + '</div>' +
      '<div class="rec-time mono" id="rec-time">' + fmtCueTime(elapsed) + '</div>' +
      '<div class="rec-actions">' +
        '<button type="button" class="btn btn-ghost" data-act="record-cancel"' + (S.record && S.record.stopping ? ' disabled' : '') + '>取消</button>' +
        '<button type="button" class="btn btn-primary btn-lg rec-stop" data-act="record-stop"' + (S.record && S.record.stopping ? ' disabled' : '') + '>' + I('stop') + ' 停止并保存</button>' +
      '</div>' +
      '<p class="rec-note">' + I('info') + ' 录音仅用于本机识别；如需更换设备或降噪，可稍后导入音频文件。</p>' +
      '</div>';
  }
  function openRecordModal() {
    openModal({ cardClass: 'record-card', dismissible: false, html: recordModalHtml(), onClose: function () { stopRecordTimer(); } });
    stopRecordTimer();
    S.recordTimer = setInterval(function () {
      if (!S.record) return;
      var t = $('#rec-time'); if (t) t.textContent = fmtCueTime(Date.now() - S.record.startedAt);
    }, 100);
  }
  function stopRecordTimer() {
    if (S.recordTimer) { clearInterval(S.recordTimer); S.recordTimer = null; }
  }
  async function startRecording() {
    if (!(S.health && S.health.capabilities && S.health.capabilities.record)) { toast('当前设备暂不支持录音', { type: 'warn' }); return; }
    if (S.record) return;
    pausePlayback();
    try {
      if (S.demo) await sleep(160);
      await api('/api/record/start', {});
      S.record = { startedAt: Date.now(), stopping: false };
      openRecordModal();
    } catch (e) {
      toast((e && e.message) || '无法开始录音，请检查麦克风权限', { type: 'error' });
    }
  }
  async function stopRecording(discard) {
    if (!S.record || S.record.stopping) return;
    S.record.stopping = true;
    stopRecordTimer();
    var card = $('#modal-root .record-card');
    if (card) card.innerHTML = recordModalHtml();
    try {
      var res = await api('/api/record/stop', {});
      S.record = null;
      closeModal();
      if (discard) { toast('已取消本次录音', { type: 'info' }); return; }
      if (!res || !res.media) throw new ApiError('录音保存失败，未返回音频文件');
      var proj = createProjectFromMedia(normalizeMedia(res.media));
      if (S.route === 'studio') renderStudio(); else navigate('studio');
      toast('录音已保存为「' + proj.media.name + '」，点击“开始识别”生成字幕', { type: 'success' });
    } catch (e) {
      S.record = null;
      closeModal();
      toast((e && e.message) || '录音保存失败', { type: 'error' });
    }
  }

  /* ---------------------------------------------------------- cue editing --- */
  function snapshotCues() {
    return { cues: clone(currentCues()), selectedId: S.project ? S.project.selectedId : null };
  }
  function pushHistory() {
    if (!S.project) return;
    S.history.past.push(snapshotCues());
    if (S.history.past.length > 80) S.history.past.shift();
    S.history.future = [];
    S.editBurst = null;
    updateHistoryButtons();
  }
  function applySnapshot(snap) {
    if (!S.project || !snap) return;
    S.project.cues = normalizeCues(snap.cues);
    S.project.selectedId = snap.selectedId;
    if (!S.project.cues.some(function (c) { return c.id === S.project.selectedId; })) {
      S.project.selectedId = S.project.cues[0] ? S.project.cues[0].id : null;
    }
  }
  function undo(focusText) {
    if (S.route !== 'studio' || !S.project || !S.history.past.length) return;
    var cur = snapshotCues();
    var prev = S.history.past.pop();
    S.history.future.push(cur);
    applySnapshot(prev);
    S.lastAI = null;
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    updateHistoryButtons();
    if (focusText) focusCueEditor(true);
  }
  function redo(focusText) {
    if (S.route !== 'studio' || !S.project || !S.history.future.length) return;
    var cur = snapshotCues();
    var next = S.history.future.pop();
    S.history.past.push(cur);
    applySnapshot(next);
    S.lastAI = null;
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    updateHistoryButtons();
    if (focusText) focusCueEditor(true);
  }
  function updateHistoryButtons() {
    var canUndo = S.history.past.length > 0, canRedo = S.history.future.length > 0;
    $$('[data-act="undo"]').forEach(function (b) { b.disabled = !canUndo; b.classList.toggle('is-off', !canUndo); });
    $$('[data-act="redo"]').forEach(function (b) { b.disabled = !canRedo; b.classList.toggle('is-off', !canRedo); });
  }
  function refreshCueUI(opts) {
    opts = opts || {};
    if (S.route !== 'studio' || !S.project) return;
    renderCueList({ scrollSelected: opts.scrollSelected !== false });
    renderCueEditor();
    renderAiBanner();
    if (S.wave) S.wave.build();
    renderSubtitleOverlay();
    updateTransport();
    updateHistoryButtons();
    updateStudioMeta();
    updateChrome();
    if (opts.focusText) focusCueEditor(!!opts.selectText);
  }
  function afterCueMutation(opts) {
    opts = opts || {};
    refreshCueUI({ scrollSelected: opts.scrollSelected !== false, focusText: opts.focusText, selectText: opts.selectText });
    autosave(!!opts.immediate);
  }
  function focusCueEditor(selectAll) {
    var ta = $('#cue-text');
    if (!ta) return;
    ta.focus({ preventScroll: true });
    try {
      if (selectAll) ta.select();
      else { var len = ta.value.length; ta.setSelectionRange(len, len); }
    } catch (e) {}
  }
  function selectCue(id, opts) {
    opts = opts || {};
    if (!S.project) return;
    var c = cueById(id);
    if (!c) return;
    S.project.selectedId = c.id;
    S.editBurst = null;
    if (opts.seek !== false) {
      S.currentTime = c.start;
      if (S.mediaEl && !S.demo) { try { S.mediaEl.currentTime = c.start / 1000; } catch (e) {} }
    }
    updateCueSelectionUI();
    scrollCueIntoView(c.id);
    renderCueEditor();
    if (S.wave) S.wave.build();
    renderSubtitleOverlay();
    updateTransport();
    autosave(false);
  }
  function updateCueSelectionUI() {
    var selId = S.project ? S.project.selectedId : null;
    $$('.cue-row').forEach(function (r) {
      var on = r.dataset.cueId === selId;
      r.classList.toggle('is-selected', on);
      r.setAttribute('aria-selected', on ? 'true' : 'false');
    });
  }
  function scrollCueIntoView(id) {
    var list = $('#cue-list');
    if (!list) return;
    var row = list.querySelector('.cue-row[data-cue-id="' + id + '"]');
    if (!row) return;
    var lr = list.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (r.top < lr.top + 6) list.scrollTop -= (lr.top + 6 - r.top);
    else if (r.bottom > lr.bottom - 6) list.scrollTop += (r.bottom - lr.bottom + 6);
  }
  function onCueTextInput(el) {
    var cue = selectedCue();
    if (!cue) return;
    var now = Date.now();
    if (!S.editBurst || S.editBurst.cueId !== cue.id || now - S.editBurst.at > 1500) {
      pushHistory();
      S.editBurst = { cueId: cue.id, at: now };
    } else {
      S.editBurst.at = now;
    }
    cue.text = el.value;
    if (cue.aiChanged) { cue.aiChanged = false; renderCueList({ scrollSelected: false }); renderAiBanner(); }
    var row = document.querySelector('.cue-row[data-cue-id="' + cue.id + '"] .cue-text');
    if (row) row.textContent = cue.text || '（空字幕）';
    var durEl = $('#cue-editor .editor-dur');
    if (durEl) durEl.innerHTML = I('clock') + ' 时长 ' + ((cue.end - cue.start) / 1000).toFixed(1) + ' 秒 · ' + Array.from(cue.text || '').length + ' 字';
    renderSubtitleOverlay();
    updateStudioMeta();
    autosave(false);
  }
  function cueBounds(cue) {
    var cues = currentCues();
    var idx = cues.indexOf(cue);
    var prev = idx > 0 ? cues[idx - 1] : null;
    var next = idx >= 0 && idx < cues.length - 1 ? cues[idx + 1] : null;
    return { idx: idx, prev: prev, next: next };
  }
  function setCueTime(edge, rawMs) {
    var cue = selectedCue();
    if (!cue) return false;
    var dur = Math.max(getDuration(), 1000);
    var ms = Math.round(Number(rawMs));
    if (isNaN(ms)) ms = cue[edge];
    var b = cueBounds(cue);
    if (edge === 'start') {
      var hi = Math.max(0, cue.end - 120);
      var lo = b.prev ? Math.min(b.prev.end, hi) : 0;
      ms = clamp(ms, Math.max(0, lo), hi);
      if (b.prev && b.prev.end <= hi) ms = Math.max(ms, b.prev.end);
    } else {
      var lo2 = cue.start + 120;
      var hi2 = Math.min(dur, b.next ? Math.max(lo2, b.next.start) : dur);
      ms = clamp(ms, lo2, Math.max(lo2, hi2));
    }
    if (ms === cue[edge]) { renderCueEditor(); return false; }
    pushHistory();
    cue[edge] = ms;
    if (edge === 'start') { S.currentTime = ms; if (S.mediaEl && !S.demo) { try { S.mediaEl.currentTime = ms / 1000; } catch (e) {} } }
    afterCueMutation({ immediate: false });
    return true;
  }
  function nudgeCue(edge, delta) {
    var cue = selectedCue();
    if (!cue) return;
    setCueTime(edge, cue[edge] + delta);
  }
  function addCue() {
    if (!S.project || !S.project.media) return;
    var dur = getDuration();
    if (dur < 400) { toast('素材时长过短，无法添加字幕', { type: 'warn' }); return; }
    var start = clamp(Math.round(S.currentTime), 0, Math.max(0, dur - 300));
    var hit = cueAt(start);
    if (hit && hit.start <= start) start = Math.min(dur - 300, hit.end + 100);
    if (start < 0) start = 0;
    var end = Math.min(dur, start + 1800);
    if (end - start < 320) { end = Math.min(dur, start + 800); }
    if (end - start < 200) { return; }
    pushHistory();
    var speaker = (selectedCue() && selectedCue().speaker) || 'S1';
    var cue = { id: uid('c'), start: start, end: end, text: '', speaker: speaker };
    S.project.cues.push(cue);
    S.project.cues.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    S.project.selectedId = cue.id;
    S.currentTime = start;
    if (S.mediaEl && !S.demo) { try { S.mediaEl.currentTime = start / 1000; } catch (e) {} }
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    focusCueEditor(true);
  }
  function deleteSelectedCue() {
    var cue = selectedCue();
    if (!cue) return;
    var cues = currentCues();
    var idx = cues.indexOf(cue);
    pushHistory();
    cues.splice(idx, 1);
    var next = cues[idx] || cues[idx - 1] || null;
    S.project.selectedId = next ? next.id : null;
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    toast('已删除字幕', { type: 'info', duration: 3200, action: { label: '撤销', fn: function () { undo(); } } });
  }
  function splitSelectedCue() {
    var cue = selectedCue();
    if (!cue) { toast('请先选择一条字幕', { type: 'info', duration: 2200 }); return; }
    if (cue.end - cue.start < 500) { toast('这条字幕太短，无法拆分', { type: 'warn', duration: 2600 }); return; }
    var t = Math.round(S.currentTime);
    if (t <= cue.start + 120 || t >= cue.end - 120) t = Math.round(cue.start + (cue.end - cue.start) * 0.5);
    t = Math.round(t / 10) * 10;
    var chars = Array.from(cue.text || '');
    var ratio = (t - cue.start) / Math.max(1, cue.end - cue.start);
    var firstText, secondText;
    if (chars.length >= 2) {
      var cut = clamp(Math.round(chars.length * ratio), 1, chars.length - 1);
      firstText = chars.slice(0, cut).join('');
      secondText = chars.slice(cut).join('');
    } else { firstText = chars.join(''); secondText = ''; }
    pushHistory();
    var oldEnd = cue.end;
    cue.end = t;
    cue.text = firstText;
    cue.aiChanged = false;
    var ncue = { id: uid('c'), start: t, end: oldEnd, text: secondText, speaker: cue.speaker || 'S1' };
    if (chars.length >= 2 && cue.aiChanged) ncue.aiChanged = true;
    var cues = currentCues();
    cues.splice(cues.indexOf(cue) + 1, 0, ncue);
    S.project.selectedId = ncue.id;
    S.currentTime = t;
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    toast('已在播放头处拆分为 2 条字幕', { type: 'info', duration: 2400 });
  }
  function mergeSelectedCue() {
    var cue = selectedCue();
    if (!cue) { toast('请先选择一条字幕', { type: 'info', duration: 2200 }); return; }
    var cues = currentCues();
    var idx = cues.indexOf(cue);
    var next = cues[idx + 1];
    if (!next) { toast('没有可合并的下一条字幕', { type: 'info', duration: 2200 }); return; }
    pushHistory();
    var a = cue.text || '', b = next.text || '';
    var join = '';
    if (a && b) join = /[，。！？；：,.!?;:…、]$/.test(a) ? '' : '，';
    cue.text = a + join + b;
    cue.end = next.end;
    cue.aiChanged = !!(cue.aiChanged || next.aiChanged);
    cues.splice(idx + 1, 1);
    S.project.selectedId = cue.id;
    S.editBurst = null;
    refreshCueUI({ scrollSelected: true });
    autosave(false);
    toast('已与下一条字幕合并', { type: 'info', duration: 2400 });
  }
  function focusNextCueEditor() {
    var cue = selectedCue() || currentCues()[0];
    if (!cue) { toast('还没有字幕，点击“添加”新建一条', { type: 'info', duration: 2200 }); return; }
    if (!selectedCue()) selectCue(cue.id, { seek: true });
    focusCueEditor(true);
  }

  /* ----------------------------------------------------------- model polling -- */
  function hasActiveDownloads() {
    return (S.models || []).some(function (m) { return m.state === 'downloading' || m.state === 'verifying'; });
  }
  function stopModelsPolling() {
    if (S.modelsPollTimer) { clearInterval(S.modelsPollTimer); S.modelsPollTimer = null; }
  }
  function ensureModelsPolling() {
    if (!hasActiveDownloads() || S.modelsPollTimer) return;
    S.modelsPollTimer = setInterval(function () {
      if (!hasActiveDownloads()) { stopModelsPolling(); return; }
      refreshModels({ silent: true });
    }, 420);
  }
  function refreshModels(opts) {
    opts = opts || {};
    return api('/api/models').then(function (data) {
      var prev = S.modelPrevStates;
      var list = (data.models || []).map(normalizeModel);
      S.models = list;
      S.qwen = data.qwen || S.qwen;
      S.storage = data.storage || S.storage;
      S.modelsLoaded = true; S.modelsError = '';
      if (S.demo) { LS.set('models', DEMO.models); if (data.qwen) DEMO.qwen = clone(data.qwen); }
      var trans = [];
      list.forEach(function (m) {
        if (prev[m.id] && prev[m.id] !== m.state && m.state === 'ready') trans.push(m);
      });
      S.modelPrevStates = {};
      list.forEach(function (m) { S.modelPrevStates[m.id] = m.state; });
      updateChrome();
      if (opts.noRender) { /* caller handles re-render */ }
      else if (S.route === 'models' || S.route === 'home' || S.route === 'settings') rerenderKeepScroll();
      else if (S.route === 'studio') {
        if ($('#transcribe-bar')) { renderTranscribeBar(); renderAiBanner(); updateStudioMeta(); updateAiButton(); }
        else renderStudioEmpty();
      }
      if (hasActiveDownloads()) ensureModelsPolling(); else stopModelsPolling();
      trans.forEach(function (m) {
        toast(m.name + ' 下载完成，可以开始识别了', { type: 'success', duration: 3600 });
        if (S.autoTranscribe && S.autoTranscribe.modelId === m.id) {
          var at = S.autoTranscribe; S.autoTranscribe = null;
          if (at.projectId || S.project) setTimeout(function () { startTranscribe(at.projectId || (S.project && S.project.id)); }, 260);
        }
      });
      if (S.autoTranscribe) {
        var target = S.models.find(function (m) { return m.id === S.autoTranscribe.modelId; });
        if (target && target.state === 'error') { S.autoTranscribe = null; }
      }
      return data;
    }).catch(function (e) {
      if (!opts.silent) toast(e.message || '获取模型状态失败', { type: 'error' });
      return null;
    });
  }
  var mountedHooks = {};
  async function startModelDownload(id, opts) {
    opts = opts || {};
    var m = modelById(id);
    if (!m) { toast('未找到该模型', { type: 'error' }); return; }
    if (opts.auto) {
      S.autoTranscribe = { modelId: id, projectId: S.project ? S.project.id : null };
    }
    try {
      await api('/api/models/download', { id: id });
      await refreshModels({ silent: true });
      if (S.route === 'studio') renderTranscribeBar();
      ensureModelsPolling();
      if (!hasActiveDownloads()) {
        setTimeout(function () { refreshModels({ silent: true }).then(function () { ensureModelsPolling(); if (S.route === 'studio') renderTranscribeBar(); }); }, 650);
      }
      if (!opts.auto) toast('开始下载 ' + m.name + '（' + fmtBytes(m.sizeBytes) + '）', { type: 'info', duration: 2600 });
    } catch (e) {
      S.autoTranscribe = null;
      if (e && e.code === 'insufficient_space') {
        await refreshModels({ silent: true });
        openSpaceErrorModal(e);
        if (S.route === 'studio') renderTranscribeBar();
        return;
      }
      toast((e && e.message) || '启动下载失败', { type: 'error' });
      if (S.route === 'studio') renderTranscribeBar();
    }
  }
  async function cancelModelDownload(id) {
    try {
      await api('/api/models/cancel', { id: id });
      await refreshModels({ silent: true });
      stopModelsPolling();
      if (S.autoTranscribe && S.autoTranscribe.modelId === id) { S.autoTranscribe = null; toast('已取消下载，并取消自动识别', { type: 'info' }); }
      else toast('已取消下载', { type: 'info', duration: 2400 });
    } catch (e) { toast((e && e.message) || '取消下载失败', { type: 'error' }); }
  }
  function removeModel(id) {
    var m = modelById(id);
    if (!m) return;
    openConfirm({
      title: '删除已下载的模型？', danger: true, icon: 'trash', confirmText: '删除模型',
      message: '将删除「' + m.name + '」及其 ' + fmtBytes(m.sizeBytes) + ' 本地文件。下次使用需要重新下载，已保存的项目与字幕不受影响。',
      onConfirm: async function () {
        try {
          await api('/api/models/remove', { id: id });
          if (S.prefs.defaultModel === id) { S.prefs.defaultModel = null; savePrefs(); }
          if (S.autoTranscribe && S.autoTranscribe.modelId === id) S.autoTranscribe = null;
          await refreshModels({ silent: true });
          toast('已删除 ' + m.name + '，释放 ' + fmtBytes(m.sizeBytes), { type: 'success' });
        } catch (e) { toast((e && e.message) || '删除模型失败', { type: 'error' }); }
      }
    });
  }
  function setDefaultModel(id) {
    var m = modelById(id);
    if (!m || !isModelReady(m)) { toast('请先下载该模型', { type: 'warn' }); return; }
    S.prefs.defaultModel = id;
    savePrefs();
    updateChrome();
    if (S.route === 'models' || S.route === 'settings') rerenderKeepScroll();
    else if (S.route === 'studio') renderTranscribeBar();
    else if (S.route === 'home') rerenderKeepScroll();
    toast('已将 ' + m.name + ' 设为默认识别模型', { type: 'success', duration: 2600 });
  }
  async function refreshModelsManual() {
    await refreshModels({ silent: false });
    if (S.route === 'models') rerenderKeepScroll();
    toast('模型状态已刷新', { type: 'info', duration: 1800 });
  }

  /* ------------------------------------- storage settings / migration flows -- */
  function storageSettingsLoadingShow() {
    if (S.route === 'settings' || S.route === 'home' || S.route === 'models') rerenderKeepScroll();
  }
  async function loadStorageSettings(opts) {
    opts = opts || {};
    if (!canCustomPaths()) return null;
    if (S.settingsLoading && S.settingsPromise && !opts.force) return S.settingsPromise;
    S.settingsLoading = true;
    S.settingsError = '';
    var p = api('/api/settings', undefined, { timeout: 9000 }).then(function (data) {
      S.settingsLoading = false;
      if (data && data.storage) {
        S.storageSettings = { storage: data.storage, defaults: data.defaults || {} };
        S.settingsLoaded = true;
        S.settingsError = '';
      } else {
        S.settingsError = '存储设置数据格式异常';
        S.settingsLoaded = false;
      }
      updateChrome();
      return S.storageSettings;
    }).catch(function (e) {
      S.settingsLoading = false;
      S.settingsLoaded = false;
      S.settingsError = (e && e.message) || '读取存储设置失败';
      if (!opts.silent) toast('读取存储设置失败：' + S.settingsError, { type: 'error' });
      return null;
    });
    S.settingsPromise = p;
    return p;
  }
  async function refreshHealthState() {
    try {
      var h = S.demo ? await api('/api/health') : await healthFetch();
      if (h && h.ok !== false) S.health = Object.assign({}, S.health || {}, h);
    } catch (e) {}
  }
  function remapPrefixPath(path, oldPrefix, newPrefix) {
    if (!path || !oldPrefix || !newPrefix) return path;
    var p = String(path), op = normCmpPath(oldPrefix), np = trimPath(newPrefix).replace(/[\\/]+$/, '');
    var lowP = p.toLowerCase();
    if (lowP === op) return np;
    if (lowP.indexOf(op + '\\') === 0 || lowP.indexOf(op + '/') === 0) return np + p.slice(trimPath(oldPrefix).replace(/[\\/]+$/, '').length);
    return path;
  }
  function remapExportPaths(oldDir, newDir) {
    if (!oldDir || !newDir || normCmpPath(oldDir) === normCmpPath(newDir)) return 0;
    var n = 0;
    (S.exports || []).forEach(function (ex) {
      if (ex && ex.path) {
        var np = remapPrefixPath(ex.path, oldDir, newDir);
        if (np !== ex.path) { ex.path = np; n++; }
      }
    });
    if (S.lastExport && S.lastExport.item && S.lastExport.item.path) {
      var lp = remapPrefixPath(S.lastExport.item.path, oldDir, newDir);
      if (lp !== S.lastExport.item.path) { S.lastExport.item.path = lp; n++; }
    }
    if (n) LS.set('exports', S.exports);
    return n;
  }
  function remapLastBurnPath(oldDir, newDir) {
    if (!S.lastBurn || !oldDir || !newDir || normCmpPath(oldDir) === normCmpPath(newDir)) return 0;
    var n = 0;
    if (S.lastBurn.outputPath) {
      var np = remapPrefixPath(S.lastBurn.outputPath, oldDir, newDir);
      if (np !== S.lastBurn.outputPath) { S.lastBurn.outputPath = np; n++; }
    }
    if (n) { LS.set('lastBurn', S.lastBurn); if (S.lastBurn.projectId) { var pr = findProject(S.lastBurn.projectId); if (pr) { pr.lastBurn = S.lastBurn; } } }
    return n;
  }
  async function refreshAfterStorageChange() {
    var jobs = [
      loadStorageSettings({ force: true, silent: true }),
      refreshModels({ silent: true, noRender: true }),
      refreshHealthState()
    ];
    await Promise.allSettled(jobs);
    var st = currentStorage();
    if (st) {
      S.health = S.health || {};
      S.health.paths = Object.assign({}, S.health.paths || {}, {
        dataDir: st.dataDir || (S.health.paths && S.health.paths.dataDir),
        modelsDir: st.modelsDir, mediaDir: st.mediaDir, exportsDir: st.exportsDir, videosDir: st.videosDir
      });
      if (!S.storage || !S.storage.modelsDir) {
        var wm = (st.warnings || []).find(function (w) { return w.target === 'modelsDir'; }) || null;
        S.storage = Object.assign({}, S.storage || {}, {
          modelsDir: st.modelsDir,
          freeBytes: st.freeBytes ? st.freeBytes.modelsDir : null,
          totalBytes: st.totalBytes ? st.totalBytes.modelsDir : null,
          lowSpace: !!wm,
          warning: wm
        });
      }
      if (S.prefs.defaultModel && !isModelReady(modelById(S.prefs.defaultModel))) {
        S.prefs.defaultModel = null;
        savePrefs();
      }
    }
    updateChrome();
  }
  async function applyStorageSuccess(res, ctx) {
    var old = ctx.oldStorage || {};
    var newSt = (res && res.storage) || (S.storageSettings && S.storageSettings.storage) || {};
    if (S.storageSettings && res && res.storage) S.storageSettings.storage = res.storage;
    var migrated = (res && res.migrated) || {};
    var moved = ctx.moved || {};
    var exportsChanged = old.exportsDir && newSt.exportsDir && normCmpPath(old.exportsDir) !== normCmpPath(newSt.exportsDir);
    var videosChanged = old.videosDir && newSt.videosDir && normCmpPath(old.videosDir) !== normCmpPath(newSt.videosDir);
    var remappedExports = 0, remappedVideos = 0;
    if (exportsChanged && moved.exports && (migrated.exports || 0) > 0) remappedExports = remapExportPaths(old.exportsDir, newSt.exportsDir);
    if (videosChanged) {
      if (moved.videos && (migrated.videos || 0) > 0) remappedVideos = remapLastBurnPath(old.videosDir, newSt.videosDir);
      else if (!moved.videos) { S.lastBurn = null; LS.del('lastBurn'); if (S.project) S.project.lastBurn = null; }
    }
    await refreshAfterStorageChange();
    var movedTotal = Number(migrated.movedBytes) || 0;
    var parts = [];
    if (migrated.models) parts.push('模型 ' + migrated.models + ' 个');
    if (migrated.exports) parts.push('导出 ' + migrated.exports + ' 个');
    if (migrated.videos) parts.push('视频 ' + migrated.videos + ' 个');
    var msg;
    if (parts.length) msg = '已迁移 ' + parts.join('、') + (movedTotal ? ' · 共 ' + fmtBytes(movedTotal) : '');
    else if (ctx.kind === 'restore') msg = '已恢复默认存储位置';
    else if (ctx.kind === 'migrateAll') msg = '已迁移到推荐位置';
    else msg = '存储位置已更新' + ((ctx.kind === 'change' && ctx.key === 'modelsDir' && ctx.moved && ctx.moved.models === false) ? '（旧模型保留在原位置）' : '');
    S.lastStorageResult = { at: Date.now(), message: msg, migrated: migrated, movedBytes: movedTotal, remappedExports: remappedExports, remappedVideos: remappedVideos };
    if (storageWarnings().length) S.lastStorageResult = null;
    if (S.route === 'settings' || S.route === 'models' || S.route === 'home' || S.route === 'export' || S.route === 'burn') rerenderKeepScroll();
    else updateChrome();
    var suffix = '';
    if (parts.length) suffix = ' · 新任务将写入新位置';
    else if (ctx.kind === 'change' && ctx.key === 'modelsDir' && ctx.moved && ctx.moved.models === false) suffix = ' · 旧模型仍在原磁盘，需重新下载或迁移';
    else if (ctx.kind === 'restore' || ctx.kind === 'migrateAll' || ctx.kind === 'change') suffix = ' · 新任务将写入新位置';
    toast(msg + suffix, { type: 'success', duration: 4800 });
  }
  async function refreshStorageManual() {
    if (S.storageBusy) return;
    if (!canCustomPaths()) { toast('当前平台由系统管理存储位置', { type: 'info' }); return; }
    S.storageBusy = true;
    S.settingsError = '';
    await loadStorageSettings({ force: true, silent: true });
    await Promise.allSettled([refreshModels({ silent: true, noRender: true }), refreshHealthState()]);
    S.storageBusy = false;
    if (S.route === 'settings' || S.route === 'models' || S.route === 'home') rerenderKeepScroll();
    else updateChrome();
    if (S.settingsError) toast('刷新失败：' + S.settingsError, { type: 'error' });
    else toast('存储状态已更新', { type: 'info', duration: 2000 });
  }
  async function retryStorageSettings() {
    S.settingsError = '';
    S.storageSettings = null;
    S.settingsLoaded = false;
    S.settingsPromise = null;
    if (S.route === 'settings') rerenderKeepScroll();
    await loadStorageSettings({ force: true, silent: true });
    if (S.route === 'settings') rerenderKeepScroll();
    if (S.settingsError) toast('读取存储设置失败：' + S.settingsError, { type: 'error' });
    else toast('已读取存储设置', { type: 'info', duration: 1800 });
  }
  function dismissStorageResult() {
    S.lastStorageResult = null;
    rerenderKeepScroll();
  }
  function dismissStorageNotice() {
    var info = storageAlertInfo();
    if (!info) return;
    LS.set('storageNoticeDismiss', { sig: storageNoticeSig(info), date: todayKey(), at: Date.now() });
    rerenderKeepScroll();
  }
  function candidatePathError(key, val) {
    val = trimPath(val);
    if (!val) return '请选择或输入一个文件夹路径';
    if (!isAbsPath(val)) return '请输入绝对路径，例如 D:\\WeiweiSub\\models（支持盘符路径或 \\\\服务器\\共享 的 UNC 路径）';
    var st = currentStorage() || {};
    for (var i = 0; i < STORAGE_KEY_ORDER.length; i++) {
      var k = STORAGE_KEY_ORDER[i];
      if (k === key) continue;
      if (st[k] && normCmpPath(st[k]) === normCmpPath(val)) return '不能与其他存储目录相同（' + targetLabel(k) + '），请选择独立目录';
    }
    return '';
  }
  function freeForPath(path) {
    var st = currentStorage() || {};
    var d = driveOf(path);
    if (!d) return null;
    if (S.demo && DEMO && DEMO.drives) {
      var dd = demoDrive(path);
      return { free: dd.freeBytes, total: dd.totalBytes, drive: d };
    }
    var free = null, total = null;
    STORAGE_KEY_ORDER.forEach(function (k) {
      if (driveOf(st[k]) !== d) return;
      if (st.freeBytes && st.freeBytes[k] != null) free = free == null ? Number(st.freeBytes[k]) : Math.max(free, Number(st.freeBytes[k]));
      if (st.totalBytes && st.totalBytes[k] != null) total = total == null ? Number(st.totalBytes[k]) : Math.max(total, Number(st.totalBytes[k]));
    });
    if (d === driveOf(st.dataDir) && st.freeBytes && st.freeBytes.dataDir != null) {
      free = free == null ? Number(st.freeBytes.dataDir) : Math.max(free, Number(st.freeBytes.dataDir));
    }
    return free != null ? { free: free, total: total, drive: d } : null;
  }
  function suggestedPathFor(key) {
    var st = currentStorage() || {};
    var sug = st.suggested || {};
    return trimPath(sug[key] || st[key] || '');
  }
  function demoFolderPresets(key) {
    var SUG = window.WW_DEMO.STORAGE_SUGGESTED, DEF = window.WW_DEMO.STORAGE_DEFAULTS;
    var second = { modelsDir: 'D:\\AI\\Models\\WeiweiSub', mediaDir: 'D:\\Recordings\\WeiweiSub', exportsDir: 'D:\\Documents\\WeiweiSub', videosDir: 'D:\\Videos\\WeiweiSub' };
    var third = { modelsDir: 'E:\\WeiweiSub\\models', mediaDir: 'E:\\WeiweiSub\\recordings', exportsDir: 'E:\\WeiweiSub\\exports', videosDir: 'E:\\WeiweiSub\\videos' };
    var list = [
      { path: SUG[key], label: '推荐位置', desc: '由系统按可用空间推荐' },
      { path: second[key], label: 'D 盘独立目录', desc: '与 WeiweiSub 主目录分开存放' },
      { path: third[key], label: 'E 盘备用目录', desc: '另一块磁盘，空间充足' },
      { path: DEF[key], label: '默认位置', desc: '系统盘 C: · 当前空间偏低' }
    ];
    var seen = {};
    return list.filter(function (p) { if (!p.path) return false; var k = normCmpPath(p.path); if (seen[k]) return false; seen[k] = 1; return true; });
  }
  function openDemoFolderPicker(key) {
    var presets = demoFolderPresets(key);
    var cur = currentStorage() ? currentStorage()[key] : '';
    var pick = presets.find(function (p) { return normCmpPath(p.path) !== normCmpPath(cur); }) || presets[0];
    S.pickerFlow = { key: key, mode: 'demo', draft: pick ? pick.path : '', error: '', reason: '', allowSwitch: false };
    openModal({ cardClass: 'picker-card', html: pickerHtml(), dismissible: true, onClose: function () { S.pickerFlow = null; } });
  }
  function openManualPathPicker(key, opts) {
    opts = opts || {};
    S.pickerFlow = {
      key: key || 'modelsDir', mode: 'manual',
      draft: opts.prefill || suggestedPathFor(key || 'modelsDir'),
      error: opts.initialError || '', reason: opts.reason || '',
      allowSwitch: opts.allowSwitch !== false
    };
    openModal({ cardClass: 'picker-card', html: pickerHtml(), dismissible: true, onClose: function () { S.pickerFlow = null; } });
  }
  async function openModelDirFlow() {
    if (S.storageBusy || S.pickingFolder || S.storageFlow) return;
    if (!canCustomPaths()) { navigate('settings'); return; }
    if (!S.storageSettings || S.settingsError || !currentStorage()) await loadStorageSettings({ silent: true });
    if (currentStorage() && !S.settingsError) { startChangeLocation('modelsDir'); return; }
    if (S.route !== 'settings') navigate('settings');
    toast(S.settingsError ? '无法读取存储设置，请到设置页重试' : '请先在设置中检查存储位置', { type: 'warn' });
  }
  async function startChangeLocation(key) {
    if (S.storageBusy || S.pickingFolder || S.storageFlow) return;
    var t = storageTarget(key);
    if (!t) return;
    if (!canCustomPaths()) { navigate('settings'); return; }
    if (!S.storageSettings || S.settingsError || !currentStorage()) {
      await loadStorageSettings({ silent: true });
    }
    var st = currentStorage();
    if (!st) {
      toast(S.settingsError || '无法读取存储设置，请稍后重试', { type: 'error' });
      if (S.route !== 'settings') navigate('settings');
      return;
    }
    if (st.locked && st.locked[key]) { toast(t.label + '已被启动参数锁定，无法更改', { type: 'warn' }); return; }
    if (S.demo) { openDemoFolderPicker(key); return; }
    S.pickingFolder = true;
    try {
      var res = await api('/api/system/pick-folder', { title: '选择' + t.label, startPath: st[key] || '' }, { timeout: 600000 });
      S.pickingFolder = false;
      if (!res || res.ok === false) {
        if (res && res.cancelled) return;
        throw new ApiError((res && res.error) || '文件夹选择器不可用');
      }
      proceedWithPickedPath(key, res.path);
    } catch (e) {
      S.pickingFolder = false;
      if (e && e.cancelled) return;
      if (e && e.code === 'picker_busy') { toast(e.message || '文件夹选择器已打开，请先完成当前选择', { type: 'error' }); return; }
      openManualPathPicker(key, { reason: (e && e.message) || '当前无法打开系统文件夹选择器' });
    }
  }
  function proceedWithPickedPath(key, path) {
    var st = currentStorage();
    if (!st) return;
    var val = trimPath(path);
    var err = candidatePathError(key, val);
    if (err) { openManualPathPicker(key, { prefill: val, initialError: err }); return; }
    if (normCmpPath(val) === normCmpPath(st[key] || '')) { toast('新位置与当前位置相同，无需更改', { type: 'info' }); return; }
    openChangeConfirm(key, val);
  }
  function openChangeConfirm(key, newPath) {
    var st = currentStorage();
    if (!st) return;
    S.storageFlow = {
      kind: 'change', key: key, newPath: newPath,
      migrate: key !== 'mediaDir', migrateToggle: key !== 'mediaDir', busy: false,
      error: '', errorTitle: '', errorDetail: '', errorCode: '',
      oldStorage: clone(st)
    };
    openModal({ cardClass: 'storage-flow-card', html: storageFlowHtml(), dismissible: true, onClose: function () { if (S.storageFlow && !S.storageFlow.busy) S.storageFlow = null; } });
  }
  function openRestoreDefaultConfirm(key) {
    var st = currentStorage();
    if (!st) return;
    var def = st[key + 'Default'] || ((S.storageSettings && S.storageSettings.defaults) || {})[key] || '';
    S.storageFlow = {
      kind: 'restore', key: key, newPath: def, migrate: false, busy: false,
      error: '', errorTitle: '', errorDetail: '', errorCode: '',
      oldStorage: clone(st)
    };
    openModal({ cardClass: 'storage-flow-card', html: storageFlowHtml(), dismissible: true, onClose: function () { if (S.storageFlow && !S.storageFlow.busy) S.storageFlow = null; } });
  }
  function openMigrateAllConfirm() {
    var st = currentStorage();
    if (!st) return;
    var sug = clone(st.suggested || {});
    if (!STORAGE_KEY_ORDER.every(function (k) { return !!trimPath(sug[k] || ''); })) {
      toast('未检测到完整的推荐位置，请手动更改存储位置', { type: 'warn' });
      return;
    }
    S.storageFlow = {
      kind: 'migrateAll', key: null, newPath: '', suggested: sug, migrate: true, busy: false,
      error: '', errorTitle: '', errorDetail: '', errorCode: '',
      oldStorage: clone(st)
    };
    openModal({ cardClass: 'storage-flow-card', html: storageFlowHtml(), dismissible: true, onClose: function () { if (S.storageFlow && !S.storageFlow.busy) S.storageFlow = null; } });
  }
  function openStorageAdviceModal() {
    var info = storageAlertInfo();
    if (!info) return;
    openModal({ cardClass: 'advice-card', html: storageAdviceHtml(), dismissible: true });
  }
  function openSpaceErrorModal(e) {
    S.spaceError = {
      message: (e && e.message) || '模型目录所在磁盘可用空间不足，请更改模型存储位置后重试。',
      details: (e && e.raw && e.raw.details) || {},
      code: (e && e.code) || ''
    };
    openModal({ cardClass: 'space-error-card', html: spaceErrorHtml(), dismissible: true, onClose: function () { S.spaceError = null; } });
  }
  function spaceErrorHtml() {
    var e = S.spaceError || {};
    var d = e.details || {};
    var grid = '';
    if (d.neededBytes != null || d.freeBytes != null) {
      grid = '<div class="space-error-grid">' +
        (d.neededBytes != null ? '<div><span>本次需要</span><b class="mono">' + fmtBytes(d.neededBytes) + '</b></div>' : '') +
        (d.freeBytes != null ? '<div><span>当前可用</span><b class="mono is-low">' + fmtBytes(d.freeBytes) + '</b></div>' : '') +
        '</div>';
    }
    return '<div class="space-error-head">' +
        '<div class="se-ico">' + I('alert-triangle') + '</div>' +
        '<div><p class="eyebrow">INSUFFICIENT SPACE</p><h3 class="modal-title" id="modal-title">存储空间不足</h3></div>' +
        '<button type="button" class="icon-btn modal-close" data-act="close-modal" aria-label="关闭">' + I('x') + '</button>' +
      '</div>' +
      '<div class="space-error-body">' +
        '<p class="space-error-msg">' + esc(e.message) + '</p>' +
        grid +
        '<div class="flow-note">' + I('info') + '<span>可以更改模型存储位置（例如 <span class="mono">D:\\WeiweiSub\\models</span>），更改完成后重新下载模型即可。</span></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">稍后再说</button>' +
        '<button type="button" class="btn btn-primary" data-act="space-error-change">' + I('folder-open') + ' 更改模型目录</button>' +
      '</div>';
  }
  function pickerHtml() {
    var f = S.pickerFlow || {};
    var key = f.key || 'modelsDir';
    var t = storageTarget(key) || STORAGE_TARGETS[0];
    var isDemo = f.mode === 'demo';
    var presets = isDemo ? demoFolderPresets(key) : [];
    var current = currentStorage() ? currentStorage()[key] : '';
    var threshold = storageThreshold();
    var presetsHtml = '';
    if (isDemo) {
      presetsHtml = '<div class="picker-list">' + presets.map(function (p) {
        var dr = demoDrive(p.path);
        var low = dr.freeBytes < threshold;
        var sel = normCmpPath(p.path) === normCmpPath(f.draft || '');
        return '<button type="button" class="picker-item' + (sel ? ' is-sel' : '') + (low ? ' is-low' : '') + '" data-act="picker-preset" data-path="' + esc(p.path) + '" role="option" aria-selected="' + (sel ? 'true' : 'false') + '">' +
          '<span class="pi-ico">' + I('folder') + '</span>' +
          '<span class="pi-main"><span class="pi-label">' + esc(p.label) + (p.path === (window.WW_DEMO.STORAGE_SUGGESTED[key] || '') ? '<span class="sbadge is-mint">推荐</span>' : '') + (low ? '<span class="sbadge is-low">空间偏低</span>' : '') + '</span><span class="pi-path mono" title="' + esc(p.path) + '">' + esc(p.path) + '</span><span class="pi-free">' + esc(driveOf(p.path)) + ' 可用 ' + fmtBytes(dr.freeBytes) + ' · ' + esc(p.desc) + '</span></span>' +
          '<span class="pi-check">' + (sel ? I('check') : '') + '</span>' +
          '</button>';
      }).join('') + '</div>';
    }
    var targetSwitch = '';
    if (f.allowSwitch && !isDemo) {
      targetSwitch = '<div class="picker-targets" role="tablist" aria-label="选择要更改的目录">' + STORAGE_TARGETS.map(function (x) {
        var locked = currentStorage() && currentStorage().locked && currentStorage().locked[x.key];
        return '<button type="button" class="picker-target' + (x.key === key ? ' is-on' : '') + '" data-act="picker-key" data-key="' + x.key + '" role="tab" aria-selected="' + (x.key === key ? 'true' : 'false') + '"' + (locked ? ' disabled' : '') + '>' + I(x.icon) + ' ' + esc(x.short) + '</button>';
      }).join('') + '</div>';
    }
    var title = isDemo ? ('选择' + t.label) : ('手动输入' + t.label);
    var sub = isDemo ? '选择一个文件夹作为新的' + t.label + '；下一步会确认是否迁移旧文件。' : '请输入一个绝对路径作为新的' + t.label + '；下一步会确认是否迁移旧文件。';
    var reasonHtml = f.reason ? '<div class="picker-reason">' + I('info') + '<span>系统文件夹选择器不可用：' + esc(f.reason) + '。你可以直接手动输入绝对路径继续。</span></div>' : '';
    var errorHtml = f.error ? '<div class="flow-error" role="alert">' + I('alert-circle') + '<div><b>路径不可用</b><span>' + esc(f.error) + '</span></div></div>' : '';
    return '<div class="picker-head">' +
        '<div><p class="eyebrow">' + (isDemo ? 'CHOOSE FOLDER' : 'MANUAL PATH') + '</p><h3 class="modal-title" id="modal-title">' + esc(title) + '</h3><p class="picker-sub">' + esc(sub) + '</p></div>' +
        '<button type="button" class="icon-btn modal-close" data-act="picker-close" aria-label="关闭">' + I('x') + '</button>' +
      '</div>' +
      '<div class="picker-body">' +
        reasonHtml + targetSwitch + presetsHtml +
        '<div class="picker-custom">' +
          '<label class="picker-custom-label" for="picker-path-input">' + (isDemo ? '手动输入路径' : '文件夹绝对路径') + '</label>' +
          '<div class="picker-input-wrap"><span class="pi-ico">' + I('folder') + '</span><input id="picker-path-input" class="input mono picker-input" type="text" spellcheck="false" autocomplete="off" value="' + esc(f.draft || '') + '" placeholder="例如 D:\\WeiweiSub\\' + (key === 'modelsDir' ? 'models' : key === 'mediaDir' ? 'recordings' : key === 'exportsDir' ? 'exports' : 'videos') + '" data-act="picker-input" aria-describedby="picker-hint"></div>' +
          '<div class="picker-hint" id="picker-hint">' + I('info') + ' 请输入绝对路径（盘符如 D:\\...，或 UNC 共享 \\\\server\\share）；保存后立即生效，路径由后端校验。</div>' +
        '</div>' +
        errorHtml +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-act="picker-close">取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="picker-confirm">' + I('arrow-right') + ' 下一步：确认位置</button>' +
      '</div>';
  }
  function pickerKeySwitch(key) {
    var f = S.pickerFlow;
    if (!f) return;
    f.key = key;
    f.draft = suggestedPathFor(key);
    f.error = '';
    rerenderPickerModal();
  }
  function pickerPresetSelect(path) {
    var f = S.pickerFlow;
    if (!f) return;
    f.draft = path;
    f.error = '';
    rerenderPickerModal();
  }
  function pickerConfirm() {
    var f = S.pickerFlow;
    if (!f) return;
    var inp = $('#picker-path-input');
    var val = trimPath(inp ? inp.value : f.draft);
    f.draft = val;
    var err = candidatePathError(f.key, val);
    if (!err) {
      var st = currentStorage() || {};
      if (st[f.key] && normCmpPath(val) === normCmpPath(st[f.key])) err = '新位置与当前位置相同，请选择或输入其他目录';
    }
    if (err) { f.error = err; rerenderPickerModal(); var ii = $('#picker-path-input'); if (ii) { try { ii.focus(); } catch (e) {} } return; }
    var key = f.key;
    S.pickerFlow = null;
    closeModal();
    openChangeConfirm(key, val);
  }
  function closePickerFlow() { S.pickerFlow = null; closeModal(); }
  function rerenderPickerModal() {
    var card = $('#modal-root .picker-card');
    if (card && S.pickerFlow) card.innerHTML = pickerHtml();
  }
  function closeStorageFlow() {
    if (S.storageFlow && S.storageFlow.busy) return;
    S.storageFlow = null;
    closeModal();
    if (S.route === 'settings') rerenderKeepScroll();
  }
  function rerenderStorageFlowModal() {
    var f = S.storageFlow;
    if (!f) return;
    S.modalDismissible = !f.busy;
    var card = $('#modal-root .storage-flow-card');
    if (card) card.innerHTML = storageFlowHtml();
  }
  function toggleStorageMigrate() {
    var f = S.storageFlow;
    if (!f || f.busy || !f.migrateToggle) return;
    f.migrate = !f.migrate;
    f.error = '';
    rerenderStorageFlowModal();
  }
  function demoTargetFree(drive, st) {
    if (!drive) return null;
    if (S.demo && DEMO && DEMO.drives) { var d = DEMO.drives[drive]; return d ? d.freeBytes : null; }
    var f = st && st.freeBytes ? st.freeBytes : null;
    if (!f) return null;
    var best = null;
    STORAGE_KEY_ORDER.forEach(function (k) { if (driveOf(st[k]) === drive && f[k] != null) best = best == null ? Number(f[k]) : Math.max(best, Number(f[k])); });
    if (driveOf(st.dataDir) === drive && f.dataDir != null) best = best == null ? Number(f.dataDir) : Math.max(best, Number(f.dataDir));
    return best;
  }
  function storageFlowHtml() {
    var f = S.storageFlow;
    if (!f) return '';
    var st = currentStorage() || {};
    var threshold = storageThreshold();
    var errHtml = '';
    if (f.error) {
      errHtml = '<div class="flow-error" role="alert">' + I('alert-circle') + '<div><b>' + esc(f.errorTitle || '操作失败') + '</b><span>' + esc(f.error) + '</span>' + (f.errorDetail ? '<small>' + esc(f.errorDetail) + '</small>' : '') + '</div></div>';
    }
    var head = '', body = '', foot = '', title = '', eyebrow = '', sub = '';
    if (f.kind === 'restore') {
      var t = storageTarget(f.key);
      var oldPath = st[f.key] || '';
      var newPath = f.newPath || (st[f.key + 'Default'] || '');
      var defInfo = freeForPath(newPath);
      var defLow = defInfo && defInfo.free != null && defInfo.free < threshold;
      eyebrow = 'RESTORE DEFAULT'; title = '恢复默认' + (t ? t.label : '位置');
      sub = '恢复后将把该目录改回安装时的默认位置；不会自动迁移现有文件。';
      body = '<div class="path-move">' +
          '<div class="pm-box is-old"><span class="pm-tag">当前位置</span><span class="pm-path mono" title="' + esc(oldPath) + '">' + esc(oldPath) + '</span><span class="pm-drive">' + esc(driveOf(oldPath)) + ' 可用 ' + (demoTargetFree(driveOf(oldPath), st) != null ? fmtBytes(demoTargetFree(driveOf(oldPath), st)) : '—') + '</span></div>' +
          '<span class="pm-arrow">' + I('arrow-right') + '</span>' +
          '<div class="pm-box is-new' + (defLow ? ' is-low' : '') + '"><span class="pm-tag">默认位置</span><span class="pm-path mono" title="' + esc(newPath) + '">' + esc(newPath) + '</span><span class="pm-drive">' + esc(driveOf(newPath)) + ' 可用 ' + (defInfo && defInfo.free != null ? fmtBytes(defInfo.free) : '—') + (defLow ? ' · <span class="sbadge is-low">空间偏低</span>' : '') + '</span></div>' +
        '</div>' +
        '<div class="flow-note">' + I('info') + '<span>恢复默认只更改目录，<b>不会迁移现有文件</b>；旧目录中的文件保留在原处，新任务写入默认位置。' + (f.key === 'modelsDir' ? '模型目录恢复默认后，模型中心会显示未下载（旧模型仍在原位置）。' : '') + '</span></div>' +
        (defLow ? '<div class="flow-warn">' + I('alert-triangle') + '<span>默认位置位于 ' + esc(driveOf(newPath)) + '，当前可用仅 ' + fmtBytes(defInfo.free) + '（低于建议值 ' + fmtBytes(threshold) + '）。恢复后模型、导出与视频仍会写入该盘，可能再次出现空间不足；建议保留在其他磁盘。</span></div>' : '');
      foot = '<button type="button" class="btn btn-ghost" data-act="storage-flow-close"' + (f.busy ? ' disabled' : '') + '>取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="storage-flow-submit"' + (f.busy ? ' disabled' : '') + '>' + (f.busy ? '<i class="spinner"></i> 正在恢复…' : I('undo') + ' 恢复默认位置') + '</button>';
      head = '<div class="storage-flow-head"><div><p class="eyebrow">' + eyebrow + '</p><h3 class="modal-title" id="modal-title">' + esc(title) + '</h3><p class="storage-flow-sub">' + esc(sub) + '</p></div><button type="button" class="icon-btn modal-close" data-act="storage-flow-close" aria-label="关闭"' + (f.busy ? ' disabled' : '') + '>' + I('x') + '</button></div>';
    } else if (f.kind === 'migrateAll') {
      var sug = f.suggested || {};
      var targets = STORAGE_KEY_ORDER.map(function (k) {
        var x = storageTarget(k);
        return { key: k, label: x ? x.label : k, oldPath: st[k] || '', newPath: sug[k] || '', short: x ? x.short : k };
      });
      var totalEst = 0, countEst = [];
      var readyCount = readyModels().length;
      var usage = st.usageBytes || {};
      if (normCmpPath(st.modelsDir) !== normCmpPath(sug.modelsDir || '') && readyCount > 0) { totalEst += Number(usage.models) || 0; countEst.push('模型 ' + readyCount + ' 个'); }
      if (normCmpPath(st.exportsDir) !== normCmpPath(sug.exportsDir || '') && (Number(usage.exports) || 0) > 0) { totalEst += Number(usage.exports) || 0; countEst.push('导出文件 ' + fmtBytes(Number(usage.exports))); }
      if (normCmpPath(st.videosDir) !== normCmpPath(sug.videosDir || '') && (Number(usage.videos) || 0) > 0) { totalEst += Number(usage.videos) || 0; countEst.push('视频 ' + fmtBytes(Number(usage.videos))); }
      eyebrow = 'MIGRATE TO SUGGESTED'; title = '迁移到推荐位置';
      sub = '将模型、导出与视频迁移到系统按可用空间推荐的位置；录音目录只更改新录音位置，旧录音不迁移。';
      body = '<div class="mig-head"><span class="mig-ico">' + I('storage') + '</span><div><b>推荐根目录</b><span class="mono">' + esc(sug.root || '') + '</span></div><span class="sbadge is-mint">推荐</span></div>' +
        '<div class="mig-list">' + targets.map(function (t) {
          var changed = normCmpPath(t.oldPath) !== normCmpPath(t.newPath);
          var mig = t.key === 'mediaDir' ? '不迁移旧录音' : (t.key === 'modelsDir' ? '迁移模型' : t.key === 'exportsDir' ? '迁移导出' : '迁移视频');
          return '<div class="mig-row' + (changed ? '' : ' is-same') + '">' +
            '<span class="mig-ico">' + I((storageTarget(t.key) || {}).icon || 'folder') + '</span>' +
            '<div class="mig-main"><span class="mig-label">' + esc(t.label) + (changed ? '' : '<span class="sbadge">已是推荐位置</span>') + '</span>' +
            '<span class="mig-from mono">' + esc(t.oldPath) + '</span>' +
            '<span class="mig-arrow">' + I('arrow-right') + ' <span class="mono">' + esc(t.newPath) + '</span></span></div>' +
            '<span class="sbadge ' + (t.key === 'mediaDir' ? '' : 'is-mint') + '">' + mig + '</span>' +
            '</div>';
        }).join('') + '</div>' +
        '<div class="flow-note">' + I('info') + '<span>' + (countEst.length ? '将迁移：' + esc(countEst.join('、')) + '，共约 ' + fmtBytes(totalEst) + '。' : '文件已位于推荐位置，本操作只会更新目录设置。') + ' 迁移期间请保持应用开启，不要关闭窗口。</span></div>' +
        '<div class="flow-note is-warn">' + I('alert-triangle') + '<span>录音目录不会迁移：旧录音保留在原处，新录音写入新位置。' + (countEst.length ? '若迁移中途失败，部分文件可能已移动，设置不会切换。' : '') + '</span></div>';
      foot = '<button type="button" class="btn btn-ghost" data-act="storage-flow-close"' + (f.busy ? ' disabled' : '') + '>取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="storage-flow-submit"' + (f.busy ? ' disabled' : '') + '>' + (f.busy ? '<i class="spinner"></i> 正在迁移…' : I('storage') + ' 迁移到推荐位置') + '</button>';
      head = '<div class="storage-flow-head"><div><p class="eyebrow">' + eyebrow + '</p><h3 class="modal-title" id="modal-title">' + esc(title) + '</h3><p class="storage-flow-sub">' + esc(sub) + '</p></div><button type="button" class="icon-btn modal-close" data-act="storage-flow-close" aria-label="关闭"' + (f.busy ? ' disabled' : '') + '>' + I('x') + '</button></div>';
    } else {
      var t2 = storageTarget(f.key) || STORAGE_TARGETS[0];
      var oldP = st[f.key] || '';
      var newP = f.newPath || '';
      var oldInfo = freeForPath(oldP);
      var newInfo = freeForPath(newP);
      var newLow = !!(newInfo && newInfo.free != null && newInfo.free < threshold);
      var oldFreeTxt = oldInfo && oldInfo.free != null ? fmtBytes(oldInfo.free) : (demoTargetFree(driveOf(oldP), st) != null ? fmtBytes(demoTargetFree(driveOf(oldP), st)) : '—');
      var newFreeTxt = newInfo && newInfo.free != null ? fmtBytes(newInfo.free) : '';
      var readyCount2 = readyModels().length;
      var usage = st.usageBytes || {};
      var migInfo = '';
      if (f.key === 'modelsDir') migInfo = readyCount2 ? ('将迁移已下载的 ' + readyCount2 + ' 个模型（约 ' + fmtBytes(Number(usage.models) || 0) + '）') : '当前模型目录没有已下载的模型';
      else if (f.key === 'exportsDir') migInfo = (Number(usage.exports) || 0) > 0 ? ('将迁移现有导出文件（约 ' + fmtBytes(Number(usage.exports)) + '）') : '当前没有需要迁移的导出文件';
      else if (f.key === 'videosDir') migInfo = (Number(usage.videos) || 0) > 0 ? ('将迁移现有烧录视频（约 ' + fmtBytes(Number(usage.videos)) + '）') : '当前没有需要迁移的烧录视频';
      eyebrow = 'CHANGE STORAGE'; title = '确认更改' + t2.label;
      sub = t2.desc + '。';
      body = '<div class="path-move">' +
          '<div class="pm-box is-old"><span class="pm-tag">当前位置</span><span class="pm-path mono" title="' + esc(oldP) + '">' + esc(oldP) + '</span><span class="pm-drive">' + esc(driveOf(oldP)) + ' 可用 ' + esc(oldFreeTxt) + '</span></div>' +
          '<span class="pm-arrow">' + I('arrow-right') + '</span>' +
          '<div class="pm-box is-new' + (newLow ? ' is-low' : '') + '"><span class="pm-tag">新位置</span><span class="pm-path mono" title="' + esc(newP) + '">' + esc(newP) + '</span><span class="pm-drive">' + esc(driveOf(newP)) + ' ' + (newFreeTxt ? '可用 ' + esc(newFreeTxt) : '空间由后端校验') + (newLow ? ' · <span class="sbadge is-low">空间偏低</span>' : '') + '</span></div>' +
        '</div>';
      if (t2.migratable) {
        body += '<div class="flow-migrate">' +
          '<button type="button" class="check-row' + (f.migrate ? ' is-checked' : '') + '" role="checkbox" aria-checked="' + (f.migrate ? 'true' : 'false') + '" data-act="storage-toggle-migrate"' + (f.busy ? ' disabled' : '') + '>' +
            '<span class="check-box">' + (f.migrate ? I('check') : '') + '</span>' +
            '<span class="check-txt"><b>同时迁移旧目录中的文件</b><small>' + esc(migInfo) + ' · ' + (f.migrate ? '旧文件会移动到新位置' : '不迁移：旧文件保留在原处，新任务写入新位置') + '</small></span>' +
          '</button>' +
          (!f.migrate && f.key === 'modelsDir' ? '<div class="flow-warn">' + I('alert-triangle') + '<span>不迁移模型：旧模型仍留在原磁盘，<b>不会出现在模型中心</b>（将显示未下载），需要重新下载或之后再迁移。</span></div>' : '') +
          (!f.migrate && f.key !== 'modelsDir' ? '<div class="flow-note">' + I('info') + '<span>不迁移：旧' + (f.key === 'exportsDir' ? '导出文件' : '烧录视频') + '仍保留在原目录；本应用里已有的历史记录不会丢失，新文件写入新位置。</span></div>' : '') +
          '</div>';
      } else {
        body += '<div class="flow-note">' + I('info') + '<span>录音不迁移：已有录音保留在原目录，<b>新录音</b>将保存到新位置。旧项目仍可正常打开与播放。</span></div>';
      }
      body += (newLow ? '<div class="flow-warn">' + I('alert-triangle') + '<span>目标磁盘（' + esc(driveOf(newP)) + '）可用空间偏低（' + fmtBytes(newInfo.free) + '，低于建议值 ' + fmtBytes(threshold) + '）。' + (f.migrate ? '迁移可能因空间不足失败，建议选择空间更充足的磁盘。' : '新文件写入后可能再次出现空间不足。') + '</span></div>' : '');
      var btnLabel = f.migrate ? (f.key === 'exportsDir' || f.key === 'videosDir' ? '迁移并更改' : '迁移并更改') : (f.key === 'mediaDir' ? '确认更改' : '仅更改位置');
      foot = '<button type="button" class="btn btn-ghost" data-act="storage-flow-close"' + (f.busy ? ' disabled' : '') + '>取消</button>' +
        '<button type="button" class="btn btn-primary" data-act="storage-flow-submit"' + (f.busy ? ' disabled' : '') + '>' + (f.busy ? '<i class="spinner"></i> 正在' + (f.migrate ? '迁移' : '更改') + '…' : (f.migrate ? I('storage') : I('check')) + ' ' + btnLabel) + '</button>';
      head = '<div class="storage-flow-head"><div><p class="eyebrow">' + eyebrow + '</p><h3 class="modal-title" id="modal-title">' + esc(title) + '</h3><p class="storage-flow-sub">' + esc(sub) + '</p></div><button type="button" class="icon-btn modal-close" data-act="storage-flow-close" aria-label="关闭"' + (f.busy ? ' disabled' : '') + '>' + I('x') + '</button></div>';
    }
    return head + '<div class="storage-flow-body">' + body + errHtml + '</div>' + '<div class="storage-flow-foot modal-foot">' + foot + '</div>';
  }
  function storageAdviceHtml() {
    var info = storageAlertInfo();
    if (!info) return '';
    var st = currentStorage() || {};
    var sug = info.suggested || {};
    var rows = STORAGE_KEY_ORDER.map(function (k) {
      var t = storageTarget(k); var oldP = st[k] || ''; var newP = sug[k] || '';
      var changed = normCmpPath(oldP) !== normCmpPath(newP);
      return '<div class="advice-row' + (changed ? '' : ' is-same') + '">' +
        '<div class="ar-label"><span class="ar-ico">' + I(t ? t.icon : 'folder') + '</span><div><b>' + esc(t ? t.label : k) + '</b><span class="mono" title="' + esc(oldP) + '">' + esc(oldP) + '</span></div></div>' +
        '<div class="ar-dest">' + (changed ? '<span class="ar-arrow">' + I('arrow-right') + '</span><span class="mono">' + esc(newP) + '</span>' : '<span class="sbadge">已是推荐位置</span>') + '</div>' +
        '<span class="sbadge ' + (k === 'mediaDir' ? '' : 'is-mint') + '">' + (k === 'mediaDir' ? '仅新录音' : '迁移') + '</span>' +
        '</div>';
    }).join('');
    var readyCount = readyModels().length;
    var usage = st.usageBytes || {};
    var migratableBytes = 0;
    if (normCmpPath(st.modelsDir) !== normCmpPath(sug.modelsDir || '')) migratableBytes += Number(usage.models) || 0;
    if (normCmpPath(st.exportsDir) !== normCmpPath(sug.exportsDir || '')) migratableBytes += Number(usage.exports) || 0;
    if (normCmpPath(st.videosDir) !== normCmpPath(sug.videosDir || '')) migratableBytes += Number(usage.videos) || 0;
    return '<div class="advice-head"><div><p class="eyebrow">STORAGE ADVICE</p><h3 class="modal-title" id="modal-title">存储建议</h3><p class="advice-sub">把大体积数据迁移到空间充足的磁盘，应用与配置仍留在原位。</p></div><button type="button" class="icon-btn modal-close" data-act="close-modal" aria-label="关闭">' + I('x') + '</button></div>' +
      '<div class="advice-body">' +
        '<div class="advice-warn">' + I('alert-triangle') + '<div><b>' + esc(info.drives.join('、')) + ' 可用空间偏低：' + fmtBytes(info.minFree) + '</b><span>低于建议值 ' + fmtBytes(info.threshold) + '。受影响目录：' + esc(info.targets.map(targetLabel).join('、')) + '。</span>' +
          (info.warnings[0] && info.warnings[0].message ? '<small>' + esc(info.warnings[0].message) + '</small>' : '') + '</div></div>' +
        '<div class="advice-suggest">' +
          '<div class="as-head"><span>推荐位置</span><span class="sbadge is-mint">' + I('sparkles') + ' 由系统按可用空间推荐</span><b class="mono">' + esc(info.root || '—') + '</b></div>' +
          '<div class="advice-rows">' + rows + '</div>' +
          '<div class="advice-note">' + I('info') + '<span>模型、导出与视频将迁移旧文件；录音目录不迁移，旧录音保留原处，新录音写入新位置。迁移期间请保持应用开启。</span></div>' +
          '<div class="advice-est">' + I('check-circle') + '<span>迁移后预计释放 ' + esc(info.drives.join('、')) + ' 约 <b>' + fmtBytes(migratableBytes) + '</b>' + (readyCount ? '（含 ' + readyCount + ' 个模型）' : '') + '；即使不迁移，也可以只改目录让新任务写入其他磁盘。</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<button type="button" class="btn btn-ghost" data-act="close-modal">关闭</button>' +
        (info.canMigrateAll ? '<button type="button" class="btn btn-primary" data-act="storage-migrate-all">' + I('storage') + ' 迁移到推荐位置</button>' : '<button type="button" class="btn btn-secondary" data-act="storage-manual">' + I('pencil') + ' 手动输入路径</button>') +
      '</div>';
  }
  async function submitStorageFlow() {
    var f = S.storageFlow;
    if (!f || f.busy) return;
    var st = currentStorage();
    if (!st) return;
    var payload = {};
    var ctx = { kind: f.kind, key: f.key, oldStorage: clone(st), moved: {} };
    if (f.kind === 'change') {
      payload[f.key] = f.newPath;
      if (f.key !== 'mediaDir') {
        var mk = (storageTarget(f.key) || {}).migrateKey;
        payload.migrate = {};
        payload.migrate[mk] = !!f.migrate;
        ctx.moved[mk] = !!f.migrate;
      }
    } else if (f.kind === 'restore') {
      payload[f.key] = '';
    } else if (f.kind === 'migrateAll') {
      var sg = f.suggested || {};
      STORAGE_KEY_ORDER.forEach(function (k) { if (sg[k]) payload[k] = sg[k]; });
      payload.migrate = { models: true, exports: true, videos: true };
      ctx.moved = { models: true, exports: true, videos: true };
    }
    f.busy = true; f.error = ''; f.errorTitle = ''; f.errorDetail = ''; f.errorCode = '';
    rerenderStorageFlowModal();
    try {
      var res = await api('/api/settings/storage', payload, { timeout: 1800000 });
      S.storageFlow = null;
      S.modalDismissible = true;
      closeModal();
      await applyStorageSuccess(res || {}, ctx);
    } catch (e) {
      var f2 = S.storageFlow || f;
      f2.busy = false; f2.errorCode = (e && e.code) || '';
      f2.error = (e && e.message) || '操作失败';
      var d = (e && e.raw && e.raw.details) || {};
      if (f2.errorCode === 'busy') {
        f2.errorTitle = '当前有任务正在运行';
        f2.errorDetail = '请等待识别、校对、烧录、导出或模型下载完成（或取消）后再更改存储位置。';
      } else if (f2.errorCode === 'insufficient_space') {
        f2.errorTitle = '目标磁盘空间不足';
        f2.errorDetail = (d.neededBytes != null || d.freeBytes != null) ? ('需要约 ' + fmtBytes(d.neededBytes || 0) + '，当前可用 ' + fmtBytes(d.freeBytes || 0) + (d.target ? '（' + d.target + '）' : '') + '。请改用空间更充足的磁盘，或取消勾选“同时迁移旧目录中的文件”。') : '请改用空间更充足的磁盘，或取消勾选“同时迁移旧目录中的文件”。';
      } else if (f2.errorCode === 'migrate_failed') {
        f2.errorTitle = '迁移未完成，设置未切换';
        var mm = d.migrated || {};
        f2.errorDetail = '部分文件可能已移动（模型 ' + (mm.models || 0) + '、导出 ' + (mm.exports || 0) + '、视频 ' + (mm.videos || 0) + '）。请检查磁盘空间与目录权限后重试；如仍失败，可先取消勾选迁移，仅更改位置。';
      } else if (e && e.status === 400) {
        f2.errorTitle = '路径不可用';
      } else if (e && e.code === 'network') {
        f2.errorTitle = '无法连接本机服务';
      } else {
        f2.errorTitle = '操作失败';
      }
      rerenderStorageFlowModal();
      var card = $('#modal-root .storage-flow-card');
      if (card) { var er = card.querySelector('.flow-error'); if (er && er.scrollIntoView) { try { er.scrollIntoView({ block: 'nearest' }); } catch (e2) {} } }
    }
  }

  /* ---------------------------------------------------------------- jobs ---- */
  function persistPending() {
    if (S.demo) return;
    var out = {};
    ['transcribe', 'correct', 'burn', 'export'].forEach(function (t) {
      var rec = S.jobs[t];
      if (rec && rec.status === 'running' && rec.jobId) {
        out[t] = { jobId: rec.jobId, projectId: rec.projectId, projectTitle: rec.projectTitle || '', modelId: rec.modelId || '', language: rec.language || '', outputName: rec.payload && rec.payload.outputName || '', format: rec.format || '', job: rec.job || null, startedAt: rec.startedAt || Date.now() };
      }
    });
    if (Object.keys(out).length) LS.set('pending', out); else LS.del('pending');
  }
  function clearPending(type) {
    if (S.demo) return;
    var p = LS.get('pending', null);
    if (p && p[type]) { delete p[type]; if (Object.keys(p).length) LS.set('pending', p); else LS.del('pending'); }
  }
  function closeJobModalIf(type) {
    if (S.jobModal === type) closeModal();
  }
  function jobModalHtml(type) {
    var rec = S.jobs[type];
    if (!rec) return '';
    var title = JOB_TITLES[type] || { title: '处理中', eyebrow: 'PROCESSING', msg: '' };
    if (rec.status === 'error') {
      var isQwen = type === 'correct';
      return '<div class="job-visual err ' + (isQwen ? 'qwen' : '') + '"><span class="jv-ico">' + I('alert-triangle') + '</span></div>' +
        '<div class="job-head"><p class="eyebrow">' + (isQwen ? 'QWEN PROOFREAD' : type === 'transcribe' ? 'LOCAL TRANSCRIBE' : 'BURN-IN') + '</p><h3 class="modal-title" id="modal-title">' + (isQwen ? '校对没有完成' : '识别没有完成') + '</h3><p class="job-msg" id="job-msg">' + esc(rec.error || '任务执行失败，请稍后重试') + '</p></div>' +
        '<div class="job-error-note">' + I('info') + ' 素材与草稿未受影响，可以直接重试。</div>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-act="close-modal">关闭</button><button type="button" class="btn btn-primary" data-act="retry-job" data-job="' + type + '">' + I('refresh') + ' 重试</button></div>';
    }
    var job = rec.job || { stage: 'extract', progress: 0, message: '处理中…' };
    var steps = STAGE_STEPS[type] || [];
    var order = STAGE_ORDER[type] || [];
    var curIdx = order.indexOf(job.stage);
    if (curIdx < 0) curIdx = 0;
    var stepsHtml = steps.map(function (st, i) {
      var on = i < curIdx || job.stage === 'done';
      var active = i === curIdx && job.state === 'running';
      return '<div class="jstep' + (on ? ' is-done' : '') + (active ? ' is-active' : '') + '"><span class="jstep-dot">' + (on ? I('check') : '<i></i>') + '</span><span>' + st.label + '</span></div>';
    }).join('');
    var isQwen = type === 'correct';
    var pct = Math.round((job.progress || 0) * 100);
    return '<div class="job-visual ' + (isQwen ? 'qwen' : '') + '"><span class="jv-ico">' + I(isQwen ? 'sparkles' : 'audio-lines') + '</span><span class="jv-ring r1"></span><span class="jv-ring r2"></span><span class="jv-ring r3"></span></div>' +
      '<div class="job-head"><p class="eyebrow">' + title.eyebrow + '</p><h3 class="modal-title" id="modal-title">' + title.title + '</h3><p class="job-msg" id="job-msg">' + esc(job.message || title.msg) + '</p></div>' +
      '<div class="job-progress"><div class="job-bar"><i id="job-fill" style="width:' + pct + '%"></i></div><div class="job-meta"><span id="job-pct" class="mono">' + pct + '%</span><span id="job-elapsed" class="mono">已用时 00:00</span></div></div>' +
      '<div class="job-steps" id="job-steps">' + stepsHtml + '</div>' +
      '<div class="job-actions"><span class="job-tip">' + I('info') + ' ' + (isQwen ? '只修改错别字与标点，不改变原意与时间轴' : '任务在后台继续运行，关闭此窗口不会中断') + '</span><button type="button" class="btn btn-ghost" data-act="close-job-modal" data-job="' + type + '">后台运行</button><button type="button" class="btn btn-secondary" data-act="cancel-job" data-job="' + type + '"' + (rec.cancelling ? ' disabled' : '') + '>' + (rec.cancelling ? '<i class="spinner"></i> 正在取消…' : '取消' + (type === 'transcribe' ? '识别' : type === 'correct' ? '校对' : '任务')) + '</button></div>';
  }
  function openJobModal(type) {
    var rec = S.jobs[type];
    if (!rec) return;
    S.jobModal = type;
    openModal({
      cardClass: 'job-card ' + (type === 'correct' ? 'is-qwen' : ''),
      dismissible: true,
      html: jobModalHtml(type),
      onClose: function () {
        if (S.route === 'studio') { renderTranscribeBar(); renderAiBanner(); }
      }
    });
    if (S.jobModalTimer) { clearInterval(S.jobModalTimer); S.jobModalTimer = null; }
    S.jobModalTimer = setInterval(function () {
      if (S.jobModal !== type) return;
      var r = S.jobs[type];
      if (!r) return;
      if (r.status === 'running' && r.job) {
        var card = $('#modal-root .job-card');
        if (!card) return;
        var pct = Math.round((r.job.progress || 0) * 100);
        var fill = $('#job-fill'), pctEl = $('#job-pct'), msgEl = $('#job-msg'), elEl = $('#job-elapsed');
        if (fill) fill.style.width = pct + '%';
        if (pctEl) pctEl.textContent = pct + '%';
        if (msgEl) msgEl.textContent = r.job.message || '处理中…';
        if (elEl) elEl.textContent = '已用时 ' + fmtClock(Date.now() - (r.startedAt || Date.now()));
        var order = STAGE_ORDER[type] || [];
        var curIdx = order.indexOf(r.job.stage);
        if (curIdx < 0) curIdx = 0;
        $$('.jstep', card).forEach(function (el, i) {
          el.classList.toggle('is-done', i < curIdx);
          el.classList.toggle('is-active', i === curIdx);
          var d = el.querySelector('.jstep-dot');
          if (d) d.innerHTML = i < curIdx ? I('check') : '<i></i>';
        });
      }
    }, 250);
  }
  function updateJobModal() {
    var type = S.jobModal;
    if (!type) return;
    var rec = S.jobs[type];
    var card = $('#modal-root .job-card');
    if (!card || !rec) return;
    if (rec.status === 'error') {
      if (S.jobModalTimer) { clearInterval(S.jobModalTimer); S.jobModalTimer = null; }
      card.innerHTML = jobModalHtml(type);
      var btn = card.querySelector('.modal-foot .btn-primary');
      if (btn) btn.focus();
    }
  }
  async function cancelJob(type) {
    var rec = S.jobs[type];
    if (!rec || rec.status !== 'running' || rec.cancelling) return;
    rec.cancelling = true;
    if (S.jobModal === type) updateJobModal();
    if (S.route === 'studio' || S.route === 'burn') rerenderKeepScroll();
    try {
      if (rec.jobId) await api('/api/job/cancel', { id: rec.jobId });
      else if (S.demo) { /* will cancel as soon as jobId arrives */ }
      else await api('/api/job/cancel', { id: rec.jobId || '' });
    } catch (e) {
      rec.cancelling = false;
      toast((e && e.message) || '取消失败', { type: 'error' });
      if (S.jobModal === type) updateJobModal();
      if (S.route === 'studio' || S.route === 'burn') rerenderKeepScroll();
      return;
    }
    toast('正在取消任务…', { type: 'info', duration: 1600 });
  }

  /* ------------------------------------------------------------ transcribe --- */
  async function startTranscribe(projectId) {
    var proj = projectId ? findProject(projectId) : S.project;
    if (!proj || !proj.media || !proj.media.path) { toast('请先导入一段音视频', { type: 'warn' }); return; }
    if (S.jobs.transcribe && S.jobs.transcribe.status === 'running') {
      if (S.jobModal !== 'transcribe') openJobModal('transcribe');
      return;
    }
    var ready = readyModels();
    if (!ready.length) {
      var recModel = recommendedModelForDownload();
      if (!recModel) { toast('尚未下载识别模型，请先前往模型中心', { type: 'warn' }); return; }
      S.autoTranscribe = { modelId: recModel.id, projectId: proj.id };
      if (isModelReady(recModel)) { /* race: will retry below */ }
      if (recModel.state === 'downloading' || recModel.state === 'verifying') {
        toast('模型仍在下载中，完成后会自动开始识别', { type: 'info', duration: 2800 });
        if (S.route === 'studio') renderTranscribeBar();
        return;
      }
      toast('识别模型尚未下载，正在下载，完成后自动开始识别', { type: 'info', duration: 3200 });
      await startModelDownload(recModel.id, { auto: true });
      if (S.route === 'studio') renderTranscribeBar();
      return;
    }
    var modelId = (proj.modelId && ready.some(function (m) { return m.id === proj.modelId; })) ? proj.modelId : effectiveDefaultId();
    if (!modelId) { toast('尚未下载识别模型', { type: 'warn' }); return; }
    var language = proj.language || 'auto';
    proj.modelId = modelId;
    pausePlayback();
    S.autoTranscribe = null;
    var jobRecord = {
      status: 'running', jobId: null, projectId: proj.id, modelId: modelId, language: language,
      job: { state: 'running', stage: 'extract', progress: 0, message: '正在准备识别…' },
      startedAt: Date.now(), cancelling: false
    };
    S.jobs.transcribe = jobRecord;
    if (S.route === 'studio') {
      renderTranscribeBar();
      if (S.jobModal !== 'transcribe') openJobModal('transcribe');
    }
    try {
      var res = await api('/api/transcribe', { path: proj.media.path, modelId: modelId, language: language, maxChars: 18 });
      if (!res || !res.jobId) throw new ApiError('识别任务创建失败：未返回任务编号');
      jobRecord.jobId = res.jobId;
      persistPending();
      if (jobRecord.cancelling) { try { await api('/api/job/cancel', { id: res.jobId }); } catch (e) {} }
      pollTranscribe(jobRecord);
    } catch (e) {
      S.jobs.transcribe = { status: 'error', error: (e && e.message) || '识别任务创建失败', projectId: proj.id, job: { state: 'error', error: (e && e.message) || '' } };
      if (S.jobModal === 'transcribe') updateJobModal();
      if (S.route === 'studio') renderTranscribeBar();
      toast(S.jobs.transcribe.error, { type: 'error' });
    }
  }
  function pollTranscribe(rec) {
    async function tick() {
      if (S.jobs.transcribe !== rec) return;
      try {
        var job = await api('/api/job?id=' + encodeURIComponent(rec.jobId));
        if (S.jobs.transcribe !== rec) return;
        rec.job = job;
        rec.pollErrors = 0;
        if (job.state === 'done') { finishTranscribe(rec, job); return; }
        if (job.state === 'error') {
          clearPending('transcribe');
          S.jobs.transcribe = { status: 'error', error: job.error || job.message || '识别失败', projectId: rec.projectId, job: job };
          updateJobModal();
          if (S.route === 'studio') renderTranscribeBar();
          toast('识别失败：' + (job.error || job.message || '未知错误'), { type: 'error' });
          return;
        }
        if (job.state === 'cancelled') {
          clearPending('transcribe');
          S.jobs.transcribe = null;
          closeJobModalIf('transcribe');
          if (S.route === 'studio') renderTranscribeBar();
          toast('已取消识别', { type: 'info', duration: 2600 });
          return;
        }
        if (S.route === 'studio') renderTranscribeBar();
        if (S.jobModal === 'transcribe') updateJobModal();
        setTimeout(tick, 400);
      } catch (e) {
        rec.pollErrors = (rec.pollErrors || 0) + 1;
        if (rec.pollErrors <= 4) { setTimeout(tick, 750); return; }
        clearPending('transcribe');
        S.jobs.transcribe = { status: 'error', error: '任务状态获取失败：' + ((e && e.message) || '网络错误'), projectId: rec.projectId, job: rec.job };
        updateJobModal();
        if (S.route === 'studio') renderTranscribeBar();
        toast(S.jobs.transcribe.error, { type: 'error' });
      }
    }
    tick();
  }
  function finishTranscribe(rec, job) {
    clearPending('transcribe');
    var result = job.result || {};
    var proj = findProject(rec.projectId);
    if (!proj) {
      S.jobs.transcribe = null;
      closeJobModalIf('transcribe');
      toast('识别完成，但对应项目已被删除', { type: 'warn' });
      return;
    }
    var cues = normalizeCues(result.cues || []);
    var isCurrent = S.project && S.project.id === proj.id;
    if (isCurrent) { pushHistory(); pausePlayback(); }
    if (isCurrent && !cues.length) {
      // 保留旧字幕？识别无结果时给出提示但不覆盖旧字幕
      S.jobs.transcribe = null;
      closeJobModalIf('transcribe');
      if (S.route === 'studio') { renderTranscribeBar(); renderCueEditor(); updateStudioMeta(); }
      toast('识别完成，但没有检测到语音内容，请检查音频或语言设置', { type: 'warn', duration: 5000 });
      return;
    }
    proj.cues = cues;
    proj.selectedId = cues[0] ? cues[0].id : null;
    proj.modelId = result.modelId || rec.modelId || proj.modelId;
    proj.language = result.language || rec.language || proj.language;
    proj.updatedAt = Date.now();
    if (S.demo) proj.peaks = window.WW_DEMO.genPeaks(cues, proj.media.durationMs, 420);
    S.jobs.transcribe = null;
    S.jobModal = null;
    closeModal();
    S.lastAI = null; S.pendingReview = null; S.aiUndo = null;
    if (isCurrent) {
      S.currentTime = cues[0] ? cues[0].start : 0;
      S.playing = false;
      S.editBurst = null;
      if (S.route === 'studio') renderStudio();
      else { persistProjectNow(); updateChrome(); }
      autosave(true);
      toast('识别完成 · 共 ' + cues.length + ' 条字幕' + (result.stats && result.stats.elapsedMs ? '（用时 ' + fmtMs(result.stats.elapsedMs) + '）' : ''), { type: 'success', duration: 3600 });
    } else {
      LS.set('projects', S.projects);
      updateChrome();
      toast('「' + proj.title + '」识别完成 · 共 ' + cues.length + ' 条字幕', { type: 'success', duration: 3600 });
    }
  }

  /* ---------------------------------------------------------- AI correct ---- */
  async function startCorrect() {
    var proj = S.project;
    if (!proj) return;
    if (S.jobs.correct && S.jobs.correct.status === 'running') {
      if (S.jobModal !== 'correct') openJobModal('correct');
      return;
    }
    if (!proj.cues.length) { toast('还没有可校对的字幕，先识别或添加一条', { type: 'warn' }); return; }
    if (!(S.qwen && S.qwen.ready)) { toast('Qwen 纠错模型不可用，无法进行校对', { type: 'error' }); return; }
    pausePlayback();
    S.pendingReview = null;
    S.reviewFilter = 'changed';
    var rec = {
      status: 'running', jobId: null, projectId: proj.id,
      job: { state: 'running', stage: 'prepare', progress: 0, message: '正在准备校对…' },
      startedAt: Date.now(), cancelling: false
    };
    S.jobs.correct = rec;
    if (S.jobModal) closeModal();
    openJobModal('correct');
    try {
      var res = await api('/api/llm/correct', { cues: proj.cues.map(function (c) { return { id: c.id, text: c.text }; }), level: 'standard' });
      if (!res || !res.jobId) throw new ApiError('校对任务创建失败：未返回任务编号');
      rec.jobId = res.jobId;
      persistPending();
      if (rec.cancelling) { try { await api('/api/job/cancel', { id: res.jobId }); } catch (e) {} }
      pollCorrect(rec);
    } catch (e) {
      S.jobs.correct = { status: 'error', error: (e && e.message) || '校对任务创建失败', projectId: proj.id, job: { state: 'error', error: (e && e.message) || '' } };
      if (S.jobModal === 'correct') updateJobModal();
      if (S.route === 'studio') renderTranscribeBar();
      toast(S.jobs.correct.error, { type: 'error' });
    }
  }
  function pollCorrect(rec) {
    async function tick() {
      if (S.jobs.correct !== rec) return;
      try {
        var job = await api('/api/job?id=' + encodeURIComponent(rec.jobId));
        if (S.jobs.correct !== rec) return;
        rec.job = job;
        rec.pollErrors = 0;
        if (job.state === 'done') { finishCorrect(rec, job); return; }
        if (job.state === 'error') {
          clearPending('correct');
          S.jobs.correct = { status: 'error', error: job.error || job.message || '校对失败', projectId: rec.projectId, job: job };
          updateJobModal();
          if (S.route === 'studio') renderTranscribeBar();
          toast('校对失败：' + (job.error || job.message || '未知错误'), { type: 'error' });
          return;
        }
        if (job.state === 'cancelled') {
          clearPending('correct');
          S.jobs.correct = null;
          closeJobModalIf('correct');
          if (S.route === 'studio') renderTranscribeBar();
          toast('已取消校对', { type: 'info', duration: 2600 });
          return;
        }
        if (S.route === 'studio') renderTranscribeBar();
        if (S.jobModal === 'correct') updateJobModal();
        setTimeout(tick, 400);
      } catch (e) {
        rec.pollErrors = (rec.pollErrors || 0) + 1;
        if (rec.pollErrors <= 4) { setTimeout(tick, 750); return; }
        clearPending('correct');
        S.jobs.correct = { status: 'error', error: '任务状态获取失败：' + ((e && e.message) || '网络错误'), projectId: rec.projectId, job: rec.job };
        updateJobModal();
        if (S.route === 'studio') renderTranscribeBar();
        toast(S.jobs.correct.error, { type: 'error' });
      }
    }
    tick();
  }
  function finishCorrect(rec, job) {
    clearPending('correct');
    var result = job.result || { corrections: [], changedCount: 0 };
    S.jobs.correct = null;
    closeJobModalIf('correct');
    S.pendingReview = { projectId: rec.projectId, result: result, at: Date.now() };
    S.reviewFilter = 'changed';
    if (S.route === 'studio' && S.project && S.project.id === rec.projectId) {
      openReviewModal();
      renderAiBanner();
    } else {
      toast('AI 校对完成，回到字幕工作台查看修改对照', { type: 'ai', duration: 4200 });
    }
    if (S.route === 'studio') renderTranscribeBar();
  }
  function diffChars(a, b) {
    var A = Array.from(String(a || '')), B = Array.from(String(b || ''));
    var n = A.length, m = B.length;
    if (n * m > 60000) return { before: [{ t: 'same', s: A.join('') }], after: [{ t: 'same', s: B.join('') }] };
    var dp = [];
    for (var i = 0; i <= n; i++) { dp.push(new Array(m + 1).fill(0)); }
    for (var i2 = n - 1; i2 >= 0; i2--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i2][j] = A[i2] === B[j] ? dp[i2 + 1][j + 1] + 1 : Math.max(dp[i2 + 1][j], dp[i2][j + 1]);
      }
    }
    var i3 = 0, j3 = 0, before = [], after = [];
    function push(arr, t, s) { if (!s) return; var last = arr[arr.length - 1]; if (last && last.t === t) last.s += s; else arr.push({ t: t, s: s }); }
    while (i3 < n && j3 < m) {
      if (A[i3] === B[j3]) { push(before, 'same', A[i3]); push(after, 'same', B[j3]); i3++; j3++; }
      else if (dp[i3 + 1][j3] >= dp[i3][j3 + 1]) { push(before, 'del', A[i3]); i3++; }
      else { push(after, 'ins', B[j3]); j3++; }
    }
    while (i3 < n) { push(before, 'del', A[i3]); i3++; }
    while (j3 < m) { push(after, 'ins', B[j3]); j3++; }
    return { before: before, after: after };
  }
  function diffHtml(parts, side) {
    return parts.map(function (p) {
      if (p.t === 'same') return '<span>' + esc(p.s) + '</span>';
      if (side === 'before' && p.t === 'del') return '<mark class="d-del">' + esc(p.s) + '</mark>';
      if (side === 'after' && p.t === 'ins') return '<mark class="d-ins">' + esc(p.s) + '</mark>';
      return '';
    }).join('');
  }
  function reviewModalHtml() {
    var pr = S.pendingReview;
    if (!pr) return '';
    var proj = findProject(pr.projectId);
    var cues = proj ? proj.cues : [];
    var corrections = (pr.result && pr.result.corrections) || [];
    var changed = corrections.filter(function (c) { return c.changed; });
    var changedCount = changed.length;
    var filter = S.reviewFilter || 'changed';
    var shown = filter === 'all' ? corrections : changed;
    var cueIndex = {};
    cues.forEach(function (c, i) { cueIndex[c.id] = i; });
    var listHtml = '';
    if (!corrections.length) {
      listHtml = '<div class="review-empty">' + I('check-circle') + '<b>没有需要校对的内容</b><span>当前项目还没有字幕。</span></div>';
    } else if (!shown.length) {
      listHtml = '<div class="review-empty">' + I('check-circle') + '<b>没有发现需要修改的地方</b><span>Qwen 检查了全部 ' + corrections.length + ' 条字幕，未发现明显的错别字或标点问题。</span></div>';
    } else {
      listHtml = shown.map(function (c) {
        var cue = cues.find(function (x) { return x.id === c.id; });
        var idx = cueIndex[c.id] != null ? cueIndex[c.id] + 1 : 0;
        if (!c.changed) {
          return '<div class="diff-item is-same"><div class="diff-meta"><span class="diff-idx mono">' + pad2(idx) + '</span><span class="diff-time mono">' + (cue ? fmtCueTime(cue.start) + ' → ' + fmtCueTime(cue.end) : '') + '</span><span class="diff-ok">' + I('check') + ' 无需修改</span></div><div class="diff-same-text">' + esc(c.after || c.before) + '</div></div>';
        }
        var d = diffChars(c.before, c.after);
        return '<div class="diff-item is-changed" data-cue-id="' + esc(c.id) + '">' +
          '<div class="diff-meta"><span class="diff-idx mono">' + pad2(idx) + '</span><span class="diff-time mono">' + (cue ? fmtCueTime(cue.start) + ' → ' + fmtCueTime(cue.end) : '') + '</span><span class="diff-changed">' + I('sparkles') + ' 已修改</span></div>' +
          '<div class="diff-grid">' +
            '<div class="diff-col diff-before"><span class="diff-tag">原字幕</span><p>' + diffHtml(d.before, 'before') + '</p></div>' +
            '<div class="diff-arrow">' + I('arrow-right') + '</div>' +
            '<div class="diff-col diff-after"><span class="diff-tag">Qwen 校对后</span><p>' + diffHtml(d.after, 'after') + '</p></div>' +
          '</div></div>';
      }).join('');
    }
    return '<div class="review-head">' +
        '<div class="review-title-wrap"><span class="review-ico">' + I('sparkles') + '</span><div><p class="eyebrow">QWEN PROOFREAD · 本地校对</p><h3 class="modal-title" id="modal-title">AI 校对结果</h3><p class="review-sub">' + (proj ? '「' + esc(proj.title) + '」' : '当前项目') + ' · 共检查 ' + corrections.length + ' 条，发现 <b>' + changedCount + '</b> 处可改进</p></div></div>' +
        '<button type="button" class="icon-btn modal-close" data-act="close-review" aria-label="关闭">' + I('x') + '</button>' +
      '</div>' +
      '<div class="review-bar">' +
        '<div class="review-stats"><span class="rev-stat"><b>' + corrections.length + '</b> 条已检查</span><span class="rev-stat ok"><b>' + (corrections.length - changedCount) + '</b> 条保持原样</span><span class="rev-stat ai"><b>' + changedCount + '</b> 处修改</span></div>' +
        '<div class="seg seg-sm review-filter" role="tablist" aria-label="筛选校对结果"><button type="button" class="' + (filter === 'changed' ? 'is-active' : '') + '" data-act="review-filter" data-filter="changed">仅看修改 (' + changedCount + ')</button><button type="button" class="' + (filter === 'all' ? 'is-active' : '') + '" data-act="review-filter" data-filter="all">全部字幕 (' + corrections.length + ')</button></div>' +
      '</div>' +
      '<div class="review-body">' + listHtml + '</div>' +
      '<div class="review-foot"><div class="review-note">' + I('info') + ' 仅修改文本，不改动时间轴；应用后可在工作台撤销。</div><div class="review-actions">' +
        (changedCount > 0
          ? '<button type="button" class="btn btn-ghost" data-act="discard-review">放弃修改</button><button type="button" class="btn btn-amber btn-lg" data-act="apply-review">' + I('sparkles') + ' 应用 ' + changedCount + ' 处修改</button>'
          : '<button type="button" class="btn btn-primary" data-act="discard-review">知道了</button>') +
      '</div></div>';
  }
  function openReviewModal() {
    if (!S.pendingReview) return;
    if (!S.project || S.project.id !== S.pendingReview.projectId) { toast('请先打开对应项目查看校对结果', { type: 'warn' }); return; }
    openModal({ cardClass: 'review-card', dismissible: true, html: reviewModalHtml(), onClose: function () { if (S.route === 'studio') renderAiBanner(); } });
    setTimeout(function () { var b = $('#modal-root .review-card .review-actions .btn-amber, #modal-root .review-card .review-actions .btn-primary'); if (b) { try { b.focus({ preventScroll: true }); } catch (e) {} } }, 80);
  }
  function rerenderReviewModal() {
    var card = $('#modal-root .review-card');
    if (card) card.innerHTML = reviewModalHtml();
  }
  function discardReview() {
    S.pendingReview = null;
    S.reviewFilter = 'changed';
    closeModal();
    if (S.route === 'studio') { renderAiBanner(); renderTranscribeBar(); }
    toast('已放弃本次校对结果', { type: 'info', duration: 2400 });
  }
  function applyReview() {
    var pr = S.pendingReview;
    if (!pr) return;
    var proj = findProject(pr.projectId);
    if (!proj) { S.pendingReview = null; closeModal(); return; }
    var isCurrent = S.project && S.project.id === proj.id;
    if (isCurrent) { pausePlayback(); pushHistory(); }
    var corrections = (pr.result && pr.result.corrections) || [];
    var changed = corrections.filter(function (c) { return c.changed; });
    var before = {}, appliedIds = [], skipped = 0;
    changed.forEach(function (c) {
      var cue = proj.cues.find(function (x) { return x.id === c.id; });
      if (!cue) return;
      if (cue.text === c.before) {
        before[c.id] = cue.text;
        cue.text = c.after;
        cue.aiChanged = true;
        appliedIds.push(c.id);
      } else if (cue.text === c.after) {
        cue.aiChanged = true;
        appliedIds.push(c.id);
      } else {
        skipped += 1;
      }
    });
    S.lastAI = appliedIds.length ? { projectId: proj.id, changedIds: appliedIds, before: before } : null;
    S.pendingReview = null;
    S.reviewFilter = 'changed';
    closeModal();
    if (isCurrent) {
      S.editBurst = null;
      refreshCueUI({ scrollSelected: true });
      autosave(true);
      if (appliedIds.length) {
        toast('已应用 ' + appliedIds.length + ' 处修改' + (skipped ? '，' + skipped + ' 处因文本已改动而跳过' : '') + ' · 可随时撤销', { type: 'ai', duration: 5200, action: { label: '撤销', fn: undoAI } });
      } else {
        toast('没有可应用的修改（文本可能已被手动改动）', { type: 'info', duration: 3200 });
      }
    } else {
      LS.set('projects', S.projects);
      toast('已应用 ' + appliedIds.length + ' 处修改', { type: 'ai' });
    }
    updateChrome();
  }
  function undoAI() {
    var last = S.lastAI;
    if (!last) { toast('没有可撤销的 AI 修改', { type: 'info' }); return; }
    var proj = findProject(last.projectId);
    if (!proj) { S.lastAI = null; return; }
    var isCurrent = S.project && S.project.id === proj.id;
    if (isCurrent) { pausePlayback(); pushHistory(); }
    Object.keys(last.before || {}).forEach(function (id) {
      var c = proj.cues.find(function (x) { return x.id === id; });
      if (c) { c.text = last.before[id]; c.aiChanged = false; }
    });
    (last.changedIds || []).forEach(function (id) {
      if (!last.before || !(id in last.before)) {
        var c = proj.cues.find(function (x) { return x.id === id; });
        if (c) c.aiChanged = false;
      }
    });
    S.lastAI = null;
    if (isCurrent) {
      S.editBurst = null;
      refreshCueUI({ scrollSelected: true });
      autosave(true);
    } else { LS.set('projects', S.projects); }
    toast('已撤销 AI 修改', { type: 'info', duration: 2600 });
  }

  /* --------------------------------------------------------------- burn ----- */
  async function startBurn() {
    var p = S.project;
    if (!p || !p.media) { toast('请先导入音视频素材', { type: 'warn' }); return; }
    if (!p.cues.length) { toast('还没有字幕，先识别或添加字幕', { type: 'warn' }); return; }
    if (!p.media.hasVideo) { toast('仅支持含视频轨的文件，音频素材请使用“导出”', { type: 'error' }); return; }
    if (S.jobs.burn && S.jobs.burn.status === 'running') return;
    ensureProjectOpts();
    var crf = clamp(Math.round(Number(S.burnOpts.crf) || 20), 16, 28);
    var preset = ['fast', 'medium', 'slow'].indexOf(S.burnOpts.preset) >= 0 ? S.burnOpts.preset : 'medium';
    var outputName = sanitizeName(S.burnOpts.outputName || defaultBurnName()) || defaultBurnName();
    var payload = {
      media: p.media.path,
      cues: p.cues.map(cleanCueForApi),
      style: clone(S.style),
      crf: crf, preset: preset, outputName: outputName
    };
    var rec = {
      status: 'running', jobId: null, projectId: p.id, projectTitle: p.title,
      job: { state: 'running', stage: 'prepare', progress: 0, message: '正在准备烧录…' },
      startedAt: Date.now(), cancelling: false,
      payload: { outputName: outputName, crf: crf, preset: preset, media: p.media.name }
    };
    S.jobs.burn = rec;
    S.lastBurn = null;
    renderBurnPage();
    try {
      var res = await api('/api/burn', payload);
      if (!res || !res.jobId) throw new ApiError('烧录任务创建失败：未返回任务编号');
      rec.jobId = res.jobId;
      persistPending();
      if (rec.cancelling) { try { await api('/api/job/cancel', { id: res.jobId }); } catch (e) {} }
      pollBurn(rec);
    } catch (e) {
      S.jobs.burn = { status: 'error', error: (e && e.message) || '烧录任务创建失败', projectId: p.id };
      renderBurnPage();
      toast(S.jobs.burn.error, { type: 'error' });
    }
  }
  function pollBurn(rec) {
    async function tick() {
      if (S.jobs.burn !== rec) return;
      try {
        var job = await api('/api/job?id=' + encodeURIComponent(rec.jobId));
        if (S.jobs.burn !== rec) return;
        rec.job = job;
        rec.pollErrors = 0;
        if (job.state === 'done') {
          var result = job.result || {};
          clearPending('burn');
          S.jobs.burn = null;
          S.lastBurn = Object.assign({ projectId: rec.projectId, projectTitle: rec.projectTitle, outputName: rec.payload.outputName, mediaName: rec.payload.media, crf: rec.payload.crf, preset: rec.payload.preset }, result);
          LS.set('lastBurn', S.lastBurn);
          if (S.route === 'burn') renderBurnPage();
          else { updateChrome(); }
          toast('烧录完成 · ' + (result.fileName || '输出文件已生成'), { type: 'success', duration: 4600, action: { label: '打开文件夹', fn: function () { openFolderOf(S.lastBurn && S.lastBurn.outputPath); } } });
          return;
        }
        if (job.state === 'error') {
          clearPending('burn');
          S.jobs.burn = { status: 'error', error: job.error || job.message || '烧录失败', projectId: rec.projectId };
          if (S.route === 'burn') renderBurnPage(); else updateChrome();
          toast('烧录失败：' + (job.error || job.message || '未知错误'), { type: 'error' });
          return;
        }
        if (job.state === 'cancelled') {
          clearPending('burn');
          S.jobs.burn = null;
          if (S.route === 'burn') renderBurnPage();
          toast('已取消烧录', { type: 'info', duration: 2600 });
          return;
        }
        if (S.route === 'burn') { updateBurnProgress(); } else updateChrome();
        setTimeout(tick, 400);
      } catch (e) {
        rec.pollErrors = (rec.pollErrors || 0) + 1;
        if (rec.pollErrors <= 4) { setTimeout(tick, 750); return; }
        clearPending('burn');
        S.jobs.burn = { status: 'error', error: '任务状态获取失败：' + ((e && e.message) || '网络错误'), projectId: rec.projectId };
        if (S.route === 'burn') renderBurnPage();
        toast(S.jobs.burn.error, { type: 'error' });
      }
    }
    tick();
  }
  function updateBurnProgress() {
    var rec = S.jobs.burn;
    if (!rec || rec.status !== 'running' || !rec.job) return;
    var pct = Math.round((rec.job.progress || 0) * 100);
    var fill = $('#burn-fill'), pctEl = $('#burn-pct'), msgEl = $('#burn-msg'), elEl = $('#burn-elapsed');
    if (fill) fill.style.width = pct + '%';
    if (pctEl) pctEl.textContent = pct + '%';
    if (msgEl) msgEl.textContent = rec.job.message || '正在烧录…';
    if (elEl) elEl.textContent = '已用时 ' + fmtClock(Date.now() - (rec.startedAt || Date.now()));
    var order = STAGE_ORDER.burn || [];
    var curIdx = order.indexOf(rec.job.stage);
    if (curIdx < 0) curIdx = 0;
    $$('#burn-steps .jstep').forEach(function (el, i) {
      el.classList.toggle('is-done', i < curIdx || rec.job.stage === 'done');
      el.classList.toggle('is-active', i === curIdx && rec.job.state === 'running');
      var d = el.querySelector('.jstep-dot');
      if (d) d.innerHTML = (i < curIdx || rec.job.stage === 'done') ? I('check') : '<i></i>';
    });
    var canc = $('[data-act="cancel-job"][data-job="burn"]');
    if (canc && rec.cancelling) { canc.disabled = true; canc.innerHTML = '<i class="spinner"></i> 正在取消…'; }
  }
  function resetBurn() {
    S.lastBurn = null;
    S.jobs.burn = null;
    LS.del('lastBurn');
    renderBurnPage();
  }

  /* -------------------------------------------------------------- export ---- */
  function buildAss(cues, style, title, opts) {
    opts = opts || {};
    var fontMap = { sans: 'Microsoft YaHei', serif: 'SimSun', round: 'YouYuan', mono: 'Consolas' };
    function assColor(hex, alpha) {
      var h = String(hex || '#000000').replace('#', '');
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var r = h.slice(0, 2), g = h.slice(2, 4), b = h.slice(4, 6);
      var a = ('0' + Math.round(clamp(alpha == null ? 0 : alpha, 0, 1) * 255).toString(16).toUpperCase()).slice(-2);
      return '&H' + a + (b + g + r).toUpperCase();
    }
    var alignment = style.position === 'top' ? (style.align === 'left' ? 7 : style.align === 'right' ? 9 : 8)
      : style.position === 'center' ? (style.align === 'left' ? 4 : style.align === 'right' ? 6 : 5)
      : (style.align === 'left' ? 1 : style.align === 'right' ? 3 : 2);
    var outlineAlpha = style.bgEnabled ? (1 - style.bgOpacity) : 0;
    var outlineColour = style.bgEnabled ? assColor(style.bgColor, outlineAlpha) : assColor(style.outlineColor, 0);
    var primary = assColor(style.textColor, 0);
    var back = assColor('#000000', 0.55);
    var styleLine = 'Style: Default,' + (fontMap[style.font] || 'Microsoft YaHei') + ',' + style.fontSize + ',' + primary + ',' + primary + ',' + outlineColour + ',' + back + ',' +
      (style.bold ? '-1' : '0') + ',0,0,0,100,100,0,0,' + (style.bgEnabled ? '3' : '1') + ',' + (style.bgEnabled ? '4' : style.outlineWidth) + ',' + style.shadow + ',' + alignment + ',60,60,' + style.marginV + ',1';
    var prefix = opts.includeSpeakers ? '' : '';
    var events = cues.map(function (c) {
      var txt = String(c.text || '').replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
      if (opts.includeSpeakers && c.speaker) txt = c.speaker + ': ' + txt;
      return 'Dialogue: 0,' + fmtAss(c.start) + ',' + fmtAss(c.end) + ',Default,,' + (style.align === 'center' ? '60' : '0') + ',0,0,,' + txt;
    }).join('\n');
    return '[Script Info]\n; Generated by WeiweiSub\nTitle: ' + String(title || 'WeiweiSub').replace(/\r?\n/g, ' ') + '\nScriptType: v4.00+\nPlayResX: 1920\nPlayResY: 1080\nWrapStyle: 0\nScaledBorderAndShadow: yes\nYCbCr Matrix: TV.709\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n' + styleLine + '\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n' + events + '\n';
  }
  function buildExportText(format, cues, style, opts) {
    format = format || 'srt';
    cues = cues || [];
    style = normalizeStyle(style || S.style);
    opts = opts || {};
    var title = opts.title || (S.project ? S.project.title : 'WeiweiSub 字幕');
    var speakers = !!opts.includeSpeakers;
    function pref(c) { return speakers && c.speaker ? c.speaker + ': ' : ''; }
    function textOf(c) { return pref(c) + (c.text || ''); }
    if (format === 'srt') {
      return cues.map(function (c, i) {
        return (i + 1) + '\n' + fmtSrt(c.start) + ' --> ' + fmtSrt(c.end) + '\n' + textOf(c) + '\n';
      }).join('\n').replace(/\n+$/, '\n');
    }
    if (format === 'vtt') {
      return 'WEBVTT' + (title ? '\nNOTE ' + title : '') + '\n\n' + cues.map(function (c, i) {
        return (i + 1) + '\n' + fmtVtt(c.start) + ' --> ' + fmtVtt(c.end) + '\n' + textOf(c) + '\n';
      }).join('\n');
    }
    if (format === 'txt') {
      return cues.map(function (c) {
        var line = textOf(c);
        if (opts.includeTimestamps) line = '[' + fmtClock(c.start) + '] ' + line;
        return line;
      }).join('\n') + '\n';
    }
    if (format === 'lrc') {
      return '[ti:' + title + ']\n' + cues.map(function (c) { return fmtLrc(c.start) + textOf(c); }).join('\n') + '\n';
    }
    if (format === 'ass') return buildAss(cues, style, title, opts);
    return '';
  }
  function currentExportFormat() {
    var f = S.exportOpts.format || 'srt';
    return FORMATS.some(function (x) { return x.id === f; }) ? f : 'srt';
  }
  function currentExportText() {
    ensureProjectOpts();
    return buildExportText(currentExportFormat(), currentCues(), S.style, S.exportOpts);
  }
  function previewHtmlFor(format, text) {
    var lines = String(text || '').split('\n');
    return lines.map(function (line) {
      if (format === 'srt' || format === 'vtt') {
        if (/^\d+$/.test(line)) return '<span class="pv-num">' + esc(line) + '</span>';
        if (line.indexOf('-->') >= 0) {
          var idx = line.indexOf('-->');
          return '<span class="pv-time">' + esc(line.slice(0, idx)) + '</span><span class="pv-arrow">--&gt;</span><span class="pv-time">' + esc(line.slice(idx + 3)) + '</span>';
        }
        if (format === 'vtt' && /^WEBVTT|^NOTE/.test(line)) return '<span class="pv-hl">' + esc(line) + '</span>';
        return '<span class="pv-text">' + esc(line) + '</span>';
      }
      if (format === 'lrc') {
        if (/^\[(ti|ar|al|by|offset|re|ve):/.test(line)) return '<span class="pv-hl">' + esc(line) + '</span>';
        var m = line.match(/^(\[\d{2}:\d{2}\.\d{2}\])(.*)$/);
        if (m) return '<span class="pv-time">' + esc(m[1]) + '</span><span class="pv-text">' + esc(m[2]) + '</span>';
        return '<span class="pv-text">' + esc(line) + '</span>';
      }
      if (format === 'ass') {
        if (/^\[/.test(line)) return '<span class="pv-hl">' + esc(line) + '</span>';
        if (/^;/.test(line)) return '<span class="pv-dim">' + esc(line) + '</span>';
        var km = line.match(/^(Format|Style|Dialogue|Title|PlayResX|PlayResY|ScriptType|WrapStyle|ScaledBorderAndShadow|YCbCr Matrix):(.*)$/);
        if (km) {
          if (km[1] === 'Dialogue') {
            var parts = km[2].split(',');
            if (parts.length >= 10) {
              var head = parts.slice(0, 9).join(',');
              var tail = parts.slice(9).join(',');
              return '<span class="pv-key">Dialogue:</span><span class="pv-dim">' + esc(head) + '</span><span class="pv-comma">,</span><span class="pv-text">' + esc(tail) + '</span>';
            }
          }
          return '<span class="pv-key">' + esc(km[1]) + ':</span><span class="pv-text">' + esc(km[2]) + '</span>';
        }
        return '<span class="pv-text">' + esc(line) + '</span>';
      }
      // txt
      var tm = line.match(/^(\[\d{2}:\d{2}\])(.*)$/);
      if (tm) return '<span class="pv-time">' + esc(tm[1]) + '</span><span class="pv-text">' + esc(tm[2]) + '</span>';
      return '<span class="pv-text">' + esc(line) + '</span>';
    }).join('\n');
  }
  async function copyRaw(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) {}
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.left = '-9999px'; ta.style.top = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) {}
      document.body.removeChild(ta);
      return ok;
    } catch (e3) { return false; }
  }
  async function copyPreviewText() {
    var text = currentExportText();
    if (!text || !text.trim()) { toast('当前没有可复制的文本', { type: 'warn' }); return; }
    var ok = await copyRaw(text);
    if (ok) toast('已复制当前预览的本地文本', { type: 'success', duration: 2600 });
    else toast('复制失败，请手动选择预览内容复制', { type: 'error' });
  }
  function addRecentExport(result, format) {
    var fname = result.fileName || ('export.' + format);
    var item = { fileName: fname, format: format || (fname.split('.').pop() || 'srt'), path: result.outputPath || '', sizeBytes: result.sizeBytes || 0, at: Date.now() };
    S.exports = [item].concat((S.exports || []).filter(function (x) { return x.path !== item.path || x.fileName !== item.fileName; })).slice(0, 10);
    LS.set('exports', S.exports);
    return item;
  }
  async function startExport() {
    var p = S.project;
    if (!p) { toast('请先导入素材并生成字幕', { type: 'warn' }); return; }
    if (!p.cues.length) { toast('还没有可导出的字幕，先识别或添加字幕', { type: 'warn' }); return; }
    if (S.jobs.export && S.jobs.export.status === 'running') return;
    ensureProjectOpts();
    var format = currentExportFormat();
    var base = sanitizeName(S.exportOpts.outputName || defaultExportBase()) || defaultExportBase();
    var payload = {
      format: format,
      cues: p.cues.map(cleanCueForApi),
      style: clone(S.style),
      title: S.exportOpts.title || p.title,
      includeTimestamps: !!S.exportOpts.includeTimestamps,
      includeSpeakers: !!S.exportOpts.includeSpeakers,
      outputName: base
    };
    var rec = { status: 'running', projectId: p.id, projectTitle: p.title, format: format, jobId: null, job: { state: 'running', stage: 'export', progress: 0, message: '正在生成…' }, startedAt: Date.now(), outputName: base };
    S.jobs.export = rec;
    S.lastExport = null;
    if (S.route === 'export') renderExportPage();
    try {
      var res = await api('/api/export', payload);
      if (!res || !res.jobId) throw new ApiError('导出任务创建失败：未返回任务编号');
      rec.jobId = res.jobId;
      persistPending();
      pollExport(rec, payload);
    } catch (e) {
      S.jobs.export = null;
      if (S.route === 'export') renderExportPage();
      toast((e && e.message) || '导出失败', { type: 'error' });
    }
  }
  function pollExport(rec, payload) {
    async function tick() {
      if (S.jobs.export !== rec) return;
      try {
        var job = await api('/api/job?id=' + encodeURIComponent(rec.jobId));
        if (S.jobs.export !== rec) return;
        if (job.state === 'done') {
          clearPending('export');
          var result = job.result || {};
          var item = addRecentExport(result, rec.format);
          S.jobs.export = null;
          S.lastExport = { item: item, result: result, at: Date.now() };
          if (S.route === 'export') renderExportPage();
          else updateChrome();
          toast('已导出 ' + (item.fileName || '字幕文件') + ' · ' + fmtBytes(item.sizeBytes), { type: 'success', duration: 4600, action: { label: '打开文件夹', fn: function () { openFolderOf(item.path); } } });
          return;
        }
        if (job.state === 'error') {
          clearPending('export');
          S.jobs.export = null;
          if (S.route === 'export') renderExportPage();
          toast('导出失败：' + (job.error || job.message || '未知错误'), { type: 'error' });
          return;
        }
        if (job.state === 'cancelled') {
          clearPending('export');
          S.jobs.export = null;
          if (S.route === 'export') renderExportPage();
          toast('已取消导出', { type: 'info' });
          return;
        }
        setTimeout(tick, 320);
      } catch (e) {
        rec.pollErrors = (rec.pollErrors || 0) + 1;
        if (rec.pollErrors <= 4) { setTimeout(tick, 700); return; }
        clearPending('export');
        S.jobs.export = null;
        if (S.route === 'export') renderExportPage();
        toast('导出状态获取失败：' + ((e && e.message) || '网络错误'), { type: 'error' });
      }
    }
    tick();
  }
  function defaultExportBaseName() { return sanitizeName(S.exportOpts.outputName || defaultExportBase()) || defaultExportBase(); }

  /* ------------------------------------------------------- system open/share */
  function dirOf(path) {
    if (!path) return '';
    var s = String(path).replace(/[\\/]+$/, '');
    var i = Math.max(s.lastIndexOf('\\'), s.lastIndexOf('/'));
    return i > 0 ? s.slice(0, i) : s;
  }
  function shortPath(path) {
    var s = String(path || '');
    return s.length > 46 ? '…' + s.slice(-44) : s;
  }
  async function openPath(path, kind) {
    if (!path) { toast('路径为空', { type: 'warn' }); return; }
    if (S.demo) { toast('演示模式：已模拟' + (kind === 'folder' ? '打开文件夹' : '打开文件') + ' · ' + shortPath(path), { type: 'info', duration: 3200 }); return; }
    try {
      await api('/api/system/open', { path: path });
    } catch (e) { toast((e && e.message) || '无法打开路径', { type: 'error' }); }
  }
  function openFolderOf(path) {
    if (!path) { toast('没有可打开的目录', { type: 'warn' }); return; }
    var dir = /[\\/][^\\/]*\.[a-zA-Z0-9]{1,5}$/.test(String(path)) ? dirOf(path) : path;
    openPath(dir, 'folder');
  }
  async function sharePath(path) {
    if (!path) return;
    if (S.demo) { toast('演示模式：已模拟系统分享', { type: 'info', duration: 2600 }); return; }
    try { await api('/api/system/share', { path: path }); } catch (e) { toast((e && e.message) || '系统分享不可用', { type: 'error' }); }
  }
  async function copyPath(path) {
    var ok = await copyRaw(String(path || ''));
    if (ok) toast('路径已复制到剪贴板', { type: 'success', duration: 2200 });
    else toast('复制失败，请手动选择路径', { type: 'error' });
  }

  /* ------------------------------------------------------------- retry etc. -- */
  async function retryConnect() {
    if (S.offlineBusy) return;
    S.offlineBusy = true;
    if (S.offline) renderOffline();
    try {
      await healthFetch();
      var q = new URLSearchParams(location.search);
      q.delete('offline'); q.delete('demo');
      var qs = q.toString();
      location.href = location.pathname + (qs ? '?' + qs : '') + location.hash;
    } catch (e) {
      S.offlineBusy = false;
      S.offlineErr = (e && e.message) || '无法连接本机服务';
      if (S.offline) renderOffline(); else renderBanner();
      toast('仍无法连接本机服务，请确认 WeiweiSub 应用已启动', { type: 'error', duration: 4600 });
    }
  }
  function showOfflineScreen() {
    S.offline = true;
    S.offlineErr = S.backendErr || '无法连接本机服务（network error）';
    S.offlineBusy = false;
    renderOffline();
  }
  function continueDemo() {
    S.offline = false;
    if (!S.demo) {
      S.demo = true; S.autoDemo = true; S.backendDown = true;
      NS = 'weiwei.demo.v1.';
      initDemo();
      loadPersistent();
      S.route = parseRoute();
      renderView({ resetScroll: true });
    }
    renderOffline();
    renderBanner();
    updateChrome();
    toast('已进入演示模式：数据仅保存在本机浏览器', { type: 'info', duration: 3400 });
  }
  function resetLocalData() {
    var hadJob = ['transcribe', 'correct', 'burn', 'export'].some(function (t) { return S.jobs[t] && S.jobs[t].status === 'running'; });
    openConfirm({
      title: '清除本地数据？', danger: true, icon: 'trash', confirmText: '清除并重新载入',
      message: '将删除本机保存的项目草稿、字幕样式、导出记录与偏好设置' + (hadJob ? '，并中断正在进行的任务' : '') + '。已下载的模型与已导出的文件不会被删除，存储位置设置也不会改变。' + (S.demo ? ' 演示模式下，清除后会恢复初始演示项目与默认存储位置。' : ''),
      onConfirm: function () {
        try { LS.clear(); } catch (e) {}
        S.offline = false;
        location.reload();
      }
    });
  }

  /* ============================================================ RENDER: HOME */
  function readyChipsHtml() {
    var chips = [];
    var def = effectiveDefaultModel();
    var recModel = recommendedModelForDownload();
    var qReady = !!(S.qwen && S.qwen.ready);
    var ff = S.health && S.health.ffmpeg;
    if (S.modelsError && !S.models.length) {
      chips.push('<button type="button" class="ready-chip is-warn" data-act="go" data-route="models"><span class="rc-ico">' + I('alert-triangle') + '</span><span><b>模型状态未知</b><small>点击前往模型中心重试</small></span></button>');
    } else if (def) {
      chips.push('<button type="button" class="ready-chip is-ok" data-act="go" data-route="models"><span class="rc-ico">' + I(modelIcon(def)) + '</span><span><b>' + esc(def.name) + '</b><small><i class="dot mint"></i> 识别就绪</small></span></button>');
    } else if (recModel) {
      var dl = recModel.state === 'downloading' || recModel.state === 'verifying';
      chips.push('<button type="button" class="ready-chip ' + (dl ? 'is-busy' : 'is-warn') + '" data-act="go" data-route="models"><span class="rc-ico">' + I('download') + '</span><span><b>' + esc(recModel.name) + '</b><small>' + (dl ? '正在下载 ' + Math.round((recModel.progress || 0) * 100) + '%' : '尚未下载 · 去模型中心') + '</small></span></button>');
    } else {
      chips.push('<button type="button" class="ready-chip is-warn" data-act="go" data-route="models"><span class="rc-ico">' + I('cube') + '</span><span><b>识别模型</b><small>前往模型中心查看</small></span></button>');
    }
    chips.push('<button type="button" class="ready-chip ' + (qReady ? 'is-amber' : 'is-warn') + '" data-act="go" data-route="models"><span class="rc-ico">' + I('sparkles') + '</span><span><b>Qwen 校对</b><small>' + (qReady ? '<i class="dot amber"></i> 本地就绪 · 随包内置' : '当前不可用') + '</small></span></button>');
    if (ff) {
      chips.push('<button type="button" class="ready-chip ' + (ff.available ? 'is-peri' : 'is-warn') + '" data-act="go" data-route="burn"><span class="rc-ico">' + I('film') + '</span><span><b>FFmpeg' + (ff.version ? ' ' + esc(shortFfVersion(ff.version)) : '') + '</b><small>' + (ff.available ? '<i class="dot peri"></i> 烧录可用' : '不可用 · 无法烧录') + '</small></span></button>');
    }
    return chips.join('');
  }
  function projectCardHtml(p) {
    var isCur = !!(S.project && S.project.id === p.id);
    var kind = p.media && p.media.kind === 'audio' ? 'audio' : 'video';
    return '<article class="proj-card' + (isCur ? ' is-current' : '') + '">' +
      '<button type="button" class="proj-open" data-act="open-project" data-id="' + esc(p.id) + '" aria-label="打开项目：' + esc(p.title) + '">' +
        '<div class="proj-cover">' + projectCoverHtml(p) +
          '<div class="pc-top"><span class="pc-kind">' + I(kind === 'audio' ? 'music' : 'film') + ' ' + (kind === 'audio' ? '音频' : '视频') + '</span>' + (isCur ? '<span class="pc-current">' + I('check') + ' 当前项目</span>' : '') + '</div>' +
          '<span class="pc-duration mono">' + fmtClock(p.media.durationMs) + '</span>' +
        '</div>' +
        '<div class="proj-body">' +
          '<div class="proj-title">' + esc(p.title) + '</div>' +
          '<div class="proj-meta"><span>' + p.cues.length + ' 条字幕</span><span class="pm-dot"></span><span>' + esc(modelName(p.modelId)) + '</span><span class="pm-dot"></span><span>' + fmtRelative(p.updatedAt) + '</span></div>' +
          '<div class="proj-foot"><span class="proj-open-tip">继续编辑 ' + I('arrow-right') + '</span><span class="proj-style-dot" style="background:' + esc(p.style.textColor) + '"></span></div>' +
        '</div>' +
      '</button>' +
      '<button type="button" class="proj-more icon-btn sm" data-act="project-menu" data-id="' + esc(p.id) + '" data-tip="项目操作" aria-label="项目操作">' + I('more') + '</button>' +
    '</article>';
  }
  function homeSpaceBannerHtml() {
    var info = storageAlertInfo();
    if (!info || storageNoticeDismissed(info)) return '';
    var driveTxt = info.drives.join('、');
    var targetTxt = info.targetsShort.join(' / ');
    var rootTxt = info.rootUsable ? ('，建议迁移到 ' + info.root) : '，建议尽快更改存储位置';
    return '<div class="home-space-banner' + (info.critical ? ' is-critical' : '') + '" role="status">' +
      '<span class="hsb-ico">' + I('alert-triangle') + '</span>' +
      '<div class="hsb-txt"><b>' + esc(driveTxt) + ' 可用仅 ' + fmtBytes(info.minFree) + '</b><span>' + esc(targetTxt) + '仍在 ' + esc(driveTxt) + rootTxt + '。</span></div>' +
      '<div class="hsb-actions"><button type="button" class="btn btn-sm btn-amber" data-act="go" data-route="settings">' + I('storage') + ' 去迁移</button><button type="button" class="btn btn-sm btn-ghost" data-act="dismiss-space-notice">稍后</button></div>' +
      '</div>';
  }
  function renderHome() {
    var view = $('#view');
    if (!view) return;
    var projects = (S.projects || []).slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
    var canRecord = !!(S.health && S.health.capabilities && S.health.capabilities.record);
    var cards;
    if (projects.length) {
      cards = '<div class="proj-grid">' + projects.slice(0, 6).map(projectCardHtml).join('') + '</div>';
    } else {
      cards = '<div class="empty-recent panel"><div class="er-art"><span class="er-ring"></span><span class="er-ico">' + I('captions') + '</span></div><div class="er-copy"><b>还没有项目</b><span>导入一段音视频，或直接录一段音。识别后的字幕草稿会自动保存在这里，下次打开可以继续编辑。</span></div><div class="er-actions"><button type="button" class="btn btn-primary" data-act="pick-media">' + I('upload') + ' 导入第一段素材</button>' + (canRecord ? '<button type="button" class="btn btn-secondary" data-act="record-start">' + I('mic') + ' 直接录音</button>' : '') + '</div></div>';
    }
    var html =
      '<div class="page home-page" data-page="home">' +
        '<section class="home-greet">' +
          '<div class="hg-left">' +
            '<p class="eyebrow"><span class="eb-line"></span> ' + todayLabel() + ' <span class="eb-sep">/</span> 本地工作台</p>' +
            '<h1 class="home-hi">' + greeting() + '，<span class="hi-dim">欢迎回来</span></h1>' +
            '<p class="home-sub">本机离线运行，你的音视频与字幕不会离开这台设备。</p>' +
          '</div>' +
          '<div class="home-ready" aria-label="运行环境状态">' + readyChipsHtml() + '</div>' +
        '</section>' +
        homeSpaceBannerHtml() +

        '<section class="hero panel">' +
          '<div class="hero-aurora"></div><div class="hero-grid-bg"></div><div class="hero-grain"></div>' +
          '<div class="hero-copy">' +
            '<div class="hero-kicker"><span class="hk-pill">' + I('sparkles') + ' 本地 AI 字幕流水线</span><span class="hk-note">无需联网 · 无需账号</span></div>' +
            '<h2 class="hero-title"><span>把声音，</span><br><span>变成<em>字幕</em>。</span></h2>' +
            '<p class="hero-desc">导入一段音视频，SenseVoice 在本机完成识别；Qwen 逐条校对，样式实时预览，最后一键烧录成片，或导出 SRT / VTT / ASS / TXT / LRC。</p>' +
            '<div class="hero-actions">' +
              '<button type="button" class="btn btn-primary btn-lg" data-act="pick-media">' + I('upload') + ' 导入音视频</button>' +
              (canRecord ? '<button type="button" class="btn btn-secondary btn-lg" data-act="record-start">' + I('mic') + ' 开始录音</button>' : '') +
              '<button type="button" class="btn btn-ghost btn-lg" data-act="go" data-route="studio">进入工作台 ' + I('arrow-right') + '</button>' +
            '</div>' +
            '<div class="hero-formats"><span>' + I('film') + ' MP4 · MOV · MKV</span><span>' + I('music') + ' MP3 · WAV · M4A</span><span>' + I('shield') + ' 全程本地处理</span></div>' +
          '</div>' +
          '<div class="hero-visual" aria-hidden="true">' +
            '<div class="hv-glow"></div>' +
            '<div class="hero-frame">' +
              '<div class="hf-art"></div><div class="hf-shade"></div>' +
              '<div class="hf-top"><span class="hf-live"><i></i> 实时预览</span><span class="hf-time mono">00:12.4 / 01:04</span></div>' +
              '<div class="hf-ep"><span>城市漫游</span> · 第 12 期</div>' +
              '<div class="hf-sub">把声音，变成字幕。</div>' +
              '<div class="hf-wave">' + heroBarsHtml() + '</div>' +
            '</div>' +
            '<div class="hero-float hero-float-a"><span class="hf-ico mint">' + I('check') + '</span><div><b>识别完成</b><small>10 条字幕 · 本地 4.3 秒</small></div></div>' +
            '<div class="hero-float hero-float-b"><span class="hf-ico amber">' + I('sparkles') + '</span><div><b>Qwen 校对</b><small>修正 3 处 · 文本不出设备</small></div></div>' +
          '</div>' +
        '</section>' +

        '<section class="home-section">' +
          '<div class="section-head"><div><h2>继续创作</h2><span class="section-sub">最近项目自动保存在本机，随时接着改</span></div><div class="section-actions"><button type="button" class="btn btn-sm btn-secondary" data-act="pick-media">' + I('plus') + ' 新建项目</button></div></div>' +
          cards +
        '</section>' +

        '<section class="feature-strip panel">' +
          '<div class="feat"><span class="feat-ico mint">' + I('shield') + '</span><div><b>本机离线识别</b><p>SenseVoice 在本机完成转写，素材与字幕不上传。</p></div></div>' +
          '<div class="feat"><span class="feat-ico amber">' + I('sparkles') + '</span><div><b>Qwen 逐条校对</b><p>修正错别字与标点，修改前后对照、可撤销。</p></div></div>' +
          '<div class="feat"><span class="feat-ico peri">' + I('palette') + '</span><div><b>样式实时预览</b><p>字体、描边、底框与位置所见即所得。</p></div></div>' +
          '<div class="feat"><span class="feat-ico mint">' + I('flame') + '</span><div><b>一键烧录成片</b><p>FFmpeg 本地压入字幕，多格式导出带走。</p></div></div>' +
        '</section>' +
      '</div>';
    view.innerHTML = html;
  }

  /* ========================================================== RENDER: STUDIO */
  function getCurrentModelId() {
    var ready = readyModels();
    if (!ready.length) return null;
    if (S.project && S.project.modelId && ready.some(function (m) { return m.id === S.project.modelId; })) return S.project.modelId;
    return effectiveDefaultId();
  }
  function modelTriggerHtml(opts) {
    opts = opts || {};
    var curId = getCurrentModelId();
    var cur = curId ? modelById(curId) : null;
    var rec = recommendedModelForDownload();
    var label = cur ? cur.name : (rec ? rec.name : '选择模型');
    var sub = cur ? '本地 · 已就绪' : (rec ? '尚未下载' : '无可用模型');
    return '<button type="button" class="sel-trigger' + (opts.plain ? ' sel-plain' : '') + '" data-act="open-model-select" aria-haspopup="menu"><span class="sel-ico">' + I(cur ? modelIcon(cur) : (rec ? modelIcon(rec) : 'cube')) + '</span><span class="sel-main"><b>' + esc(label) + '</b><small>' + sub + '</small></span>' + I('chevron-down', 'sel-chev') + '</button>';
  }
  function languageTriggerHtml() {
    var lang = (S.project && S.project.language) || S.prefs.language || 'zh';
    return '<button type="button" class="sel-trigger sel-sm" data-act="open-language-select" aria-haspopup="menu"><span class="sel-ico">' + I('globe') + '</span><span class="sel-main"><b>' + esc(LANG_LABELS[lang] || '自动检测') + '</b></span>' + I('chevron-down', 'sel-chev') + '</button>';
  }
  function openModelSelect(anchor) {
    var ready = readyModels();
    var curId = getCurrentModelId();
    var items = (S.models || []).map(function (m) {
      var r = isModelReady(m);
      var st = r ? '已就绪' : (m.state === 'downloading' || m.state === 'verifying') ? ('下载中 ' + Math.round((m.progress || 0) * 100) + '%') : m.state === 'error' ? '下载失败' : '未下载';
      return {
        value: m.id, label: m.name, desc: m.subtitle + ' · ' + fmtBytes(m.sizeBytes), icon: modelIcon(m),
        disabled: !r, badge: (m.tags && m.tags[0]) || '',
        meta: r ? (m.id === curId ? '当前' : '可选择') : st
      };
    });
    if (!items.length) items = [{ value: '', label: '暂无模型数据', desc: '请前往模型中心刷新状态', icon: 'cube', disabled: true }];
    showMenu({
      anchor: anchor, width: 304, header: '选择识别模型', selected: curId, items: items,
      footer: { label: '管理模型与下载', icon: 'cube', action: function () { navigate('models'); } },
      onPick: function (id) {
        if (!id) return;
        if (S.project) {
          S.project.modelId = id;
          autosave(false);
          renderTranscribeBar();
          updateChrome();
        } else {
          S.prefs.defaultModel = id;
          savePrefs();
          renderStudioEmpty();
          updateChrome();
        }
        toast('已切换识别模型：' + modelName(id), { type: 'info', duration: 2000 });
      }
    });
  }
  function openLanguageSelect(anchor) {
    var lang = (S.project && S.project.language) || S.prefs.language || 'zh';
    showMenu({
      anchor: anchor, width: 240, header: '识别语言', selected: lang,
      items: LANGUAGE_OPTIONS.map(function (o) { return { value: o.value, label: o.label, desc: o.desc, icon: 'globe' }; }),
      onPick: function (v) {
        if (S.project) { S.project.language = v; autosave(false); renderTranscribeBar(); }
        else { S.prefs.language = v; savePrefs(); renderStudioEmpty(); }
        toast('识别语言：' + (LANG_LABELS[v] || v), { type: 'info', duration: 1800 });
      }
    });
  }
  function openDefaultModelMenu(anchor) {
    var ready = readyModels();
    if (!ready.length) { toast('尚未下载任何识别模型，请先前往模型中心下载', { type: 'warn' }); return; }
    var cur = effectiveDefaultId();
    showMenu({
      anchor: anchor, width: 300, header: '默认识别模型', selected: cur,
      items: ready.map(function (m) { return { value: m.id, label: m.name, desc: m.subtitle + ' · ' + fmtBytes(m.sizeBytes), icon: modelIcon(m) }; }),
      footer: { label: '管理模型与下载', icon: 'cube', action: function () { navigate('models'); } },
      onPick: function (id) { setDefaultModel(id); }
    });
  }
  function updateAiButton() {
    var btn = document.querySelector('[data-act="ai-correct"]');
    if (!btn) return;
    var rec = S.jobs.correct && S.project && S.jobs.correct.projectId === S.project.id ? S.jobs.correct : null;
    var label = btn.querySelector('.js-ai-label');
    if (rec && rec.status === 'running') {
      var pct = Math.round(((rec.job && rec.job.progress) || 0) * 100);
      if (label) label.textContent = '校对中 ' + pct + '%';
      btn.classList.add('is-running');
      btn.disabled = false;
    } else {
      if (label) label.textContent = 'AI 校对';
      btn.classList.remove('is-running');
      btn.disabled = !(S.project && S.project.cues.length);
    }
    var qOff = !(S.qwen && S.qwen.ready);
    btn.classList.toggle('is-qwen-off', qOff);
    btn.setAttribute('data-tip', qOff ? 'Qwen 校对模型当前不可用' : '使用 Qwen 校对全部字幕（仅修改文本）');
  }
  function renderTranscribeBar() {
    var el = $('#transcribe-bar');
    if (!el || !S.project) return;
    var p = S.project;
    var ready = readyModels();
    var jobRec = S.jobs.transcribe && S.jobs.transcribe.projectId === p.id ? S.jobs.transcribe : null;
    var running = !!(jobRec && jobRec.status === 'running');
    var recModel = recommendedModelForDownload();
    var html = '';
    if (running) {
      var job = jobRec.job || {};
      var pct = Math.round((job.progress || 0) * 100);
      html = '<div class="tb-row">' +
        '<div class="tb-model"><span class="tb-label">识别中</span><div class="tb-running-inline"><span class="spinner"></span><b>' + esc(modelName(jobRec.modelId)) + '</b><span class="tb-run-pct mono">' + pct + '%</span></div></div>' +
        '<div class="tb-lang"><span class="tb-label">语言</span><span class="tb-static">' + esc(LANG_LABELS[jobRec.language] || jobRec.language || '自动检测') + '</span></div>' +
        '<div class="tb-actions"><button type="button" class="btn btn-sm btn-secondary" data-act="view-job" data-job="transcribe">' + I('audio-lines') + ' 查看进度</button><button type="button" class="btn btn-sm btn-ghost" data-act="cancel-job" data-job="transcribe"' + (jobRec.cancelling ? ' disabled' : '') + '>' + (jobRec.cancelling ? '正在取消…' : '取消') + '</button></div>' +
        '</div><div class="tb-status"><div class="job-bar"><i style="width:' + pct + '%"></i></div><span class="tb-status-txt">' + esc(job.message || '正在识别字幕…') + '</span></div>';
    } else if (!ready.length && recModel) {
      var state = recModel.state || 'missing';
      var pct2 = Math.round((recModel.progress || 0) * 100);
      var armed = !!(S.autoTranscribe && S.autoTranscribe.modelId === recModel.id);
      var dlActive = state === 'downloading' || state === 'verifying';
      var dlHtml = '';
      if (dlActive) {
        dlHtml = '<div class="tb-dl"><div class="tb-dl-info"><div class="tb-dl-title">' + I('download') + ' 正在下载 ' + esc(recModel.name) + ' <span class="mono">' + pct2 + '%</span></div><div class="tb-dl-sub">' + (state === 'verifying' ? '正在校验模型完整性…' : '下载完成后即可离线识别') + (armed ? ' · 完成后将自动开始识别' : '') + '</div><div class="job-bar sm"><i style="width:' + pct2 + '%"></i></div></div><div class="tb-dl-actions">' + (armed ? '<span class="tb-armed">' + I('check') + ' 已排队</span>' : '<button type="button" class="btn btn-sm btn-secondary" data-act="queue-transcribe" data-id="' + esc(recModel.id) + '">完成后自动识别</button>') + '<button type="button" class="btn btn-sm btn-ghost" data-act="cancel-model" data-id="' + esc(recModel.id) + '">取消下载</button></div></div>';
      } else if (state === 'error') {
        dlHtml = '<div class="tb-dl is-err"><div class="tb-dl-info"><div class="tb-dl-title">' + I('alert-triangle') + ' ' + esc(recModel.name) + ' 下载失败</div><div class="tb-dl-sub">' + esc(recModel.error || '网络中断，请检查网络后重试') + '</div></div><div class="tb-dl-actions"><button type="button" class="btn btn-sm btn-primary" data-act="download-model" data-id="' + esc(recModel.id) + '" data-auto="1">' + I('refresh') + ' 重试下载并识别</button><button type="button" class="btn btn-sm btn-ghost" data-act="go" data-route="models">模型中心</button></div></div>';
      } else {
        dlHtml = '<div class="tb-dl"><div class="tb-dl-info"><div class="tb-dl-title">' + I('download') + ' 尚未下载识别模型</div><div class="tb-dl-sub">推荐 ' + esc(recModel.name) + ' · ' + fmtBytes(recModel.sizeBytes) + ' · 下载一次即可离线使用</div></div><div class="tb-dl-actions"><button type="button" class="btn btn-sm btn-primary" data-act="download-model" data-id="' + esc(recModel.id) + '" data-auto="1">' + I('download') + ' 下载并开始识别</button><button type="button" class="btn btn-sm btn-ghost" data-act="go" data-route="models">模型中心</button></div></div>';
      }
      html = '<div class="tb-row"><div class="tb-model"><span class="tb-label">识别模型</span>' + modelTriggerHtml() + '</div><div class="tb-lang"><span class="tb-label">语言</span>' + languageTriggerHtml() + '</div><div class="tb-actions"><button type="button" class="btn btn-sm btn-secondary" data-act="go" data-route="models">' + I('cube') + ' 管理模型</button></div></div><div class="tb-status-wrap">' + dlHtml + '</div>';
    } else {
      var cuesN = p.cues.length;
      html = '<div class="tb-row">' +
        '<div class="tb-model"><span class="tb-label">识别模型</span>' + modelTriggerHtml() + '</div>' +
        '<div class="tb-lang"><span class="tb-label">语言</span>' + languageTriggerHtml() + '</div>' +
        '<div class="tb-actions">' +
          (cuesN ? '<span class="tb-replace-note" data-tip="重新识别会替换当前字幕，可撤销">将替换 ' + cuesN + ' 条</span>' : '') +
          '<button type="button" class="btn btn-primary btn-start" data-act="start-transcribe">' + I('audio-lines') + ' ' + (cuesN ? '重新识别' : '开始识别') + '</button>' +
        '</div></div>' +
        (S.autoTranscribe && S.autoTranscribe.projectId === p.id ? '<div class="tb-status"><span class="tb-status-txt">' + I('download') + ' 等待模型下载完成后自动开始识别…</span></div>' : '');
    }
    el.innerHTML = html;
    updateAiButton();
  }
  function renderAiBanner() {
    var el = $('#ai-banner');
    if (!el || !S.project) return;
    var p = S.project;
    var html = '';
    if (S.pendingReview && S.pendingReview.projectId === p.id) {
      var ch = ((S.pendingReview.result && S.pendingReview.result.corrections) || []).filter(function (c) { return c.changed; }).length;
      html = '<div class="ai-banner is-pending"><span class="ab-ico">' + I('sparkles') + '</span><span class="ab-txt"><b>Qwen 校对结果待查看</b><small>发现 ' + ch + ' 处可改进，尚未应用</small></span><button type="button" class="btn btn-sm btn-amber" data-act="open-review">查看结果</button></div>';
    } else if (S.lastAI && S.lastAI.projectId === p.id) {
      html = '<div class="ai-banner"><span class="ab-ico">' + I('sparkles') + '</span><span class="ab-txt"><b>Qwen 已修改 ' + S.lastAI.changedIds.length + ' 条字幕</b><small>仅改文本，未动时间轴 · 带琥珀标记</small></span><button type="button" class="btn btn-sm btn-ghost" data-act="undo-ai">' + I('undo') + ' 撤销</button></div>';
    }
    el.innerHTML = html;
  }
  function renderCueList(opts) {
    opts = opts || {};
    var list = $('#cue-list');
    if (!list || !S.project) return;
    var cues = S.project.cues;
    if (!cues.length) {
      list.innerHTML = '<div class="cue-empty"><div class="ce-ico">' + I('captions') + '</div><b>还没有字幕</b><p>选择模型后点击“开始识别”，或手动添加一条字幕。</p><div class="ce-actions"><button type="button" class="btn btn-sm btn-primary" data-act="start-transcribe">' + I('audio-lines') + ' 开始识别</button><button type="button" class="btn btn-sm btn-secondary" data-act="add-cue">' + I('plus') + ' 添加字幕</button></div></div>';
    } else {
      list.innerHTML = cues.map(function (c, i) {
        var sel = c.id === S.project.selectedId;
        return '<div class="cue-row' + (sel ? ' is-selected' : '') + (c.aiChanged ? ' is-ai' : '') + '" role="option" tabindex="0" aria-selected="' + (sel ? 'true' : 'false') + '" data-act="select-cue" data-cue-id="' + esc(c.id) + '">' +
          '<span class="cue-idx mono">' + pad2(i + 1) + '</span>' +
          '<div class="cue-main"><div class="cue-top"><span class="cue-time mono">' + fmtCueTime(c.start) + ' <i>→</i> ' + fmtCueTime(c.end) + '</span>' + (c.aiChanged ? '<span class="cue-badge ai">' + I('sparkles') + ' AI 已改</span>' : '') + '</div><div class="cue-text">' + (esc(c.text) || '（空字幕）') + '</div></div>' +
          '<span class="cue-chev">' + I('chevron-right') + '</span>' +
          '</div>';
      }).join('');
    }
    updateHistoryButtons();
    updateStudioMeta();
    if (opts.scrollSelected !== false && S.project.selectedId) scrollCueIntoView(S.project.selectedId);
  }
  function renderCueEditor() {
    var el = $('#cue-editor');
    if (!el || !S.project) return;
    var cue = selectedCue();
    if (!cue) {
      el.innerHTML = '<div class="editor-empty">' + I('pencil') + '<b>选择一条字幕进行编辑</b><span>可修改文本、微调起止时间，或使用拆分 / 合并。</span><div class="editor-kbd"><span><kbd>Enter</kbd> 编辑</span><span><kbd>↑</kbd><kbd>↓</kbd> 切换</span><span><kbd>S</kbd> 拆分</span></div></div>';
      return;
    }
    var idx = S.project.cues.indexOf(cue);
    var canSplit = cue.end - cue.start >= 500;
    var canMerge = idx < S.project.cues.length - 1;
    el.innerHTML = '<div class="editor-head">' +
        '<div class="editor-title"><span class="editor-kicker">编辑字幕</span><b>第 ' + (idx + 1) + ' 条</b>' + (cue.aiChanged ? '<span class="cue-badge ai">' + I('sparkles') + ' AI 已改</span>' : '') + '</div>' +
        '<div class="editor-tools">' +
          '<button type="button" class="icon-btn sm" data-act="split-cue" data-tip="在播放头处拆分 (S)" aria-label="拆分字幕"' + (canSplit ? '' : ' disabled') + '>' + I('split') + '</button>' +
          '<button type="button" class="icon-btn sm" data-act="merge-cue" data-tip="与下一条合并 (M)" aria-label="合并下一条"' + (canMerge ? '' : ' disabled') + '>' + I('merge') + '</button>' +
          '<button type="button" class="icon-btn sm danger" data-act="delete-cue" data-tip="删除字幕 (Delete)" aria-label="删除字幕">' + I('trash') + '</button>' +
        '</div></div>' +
      '<textarea id="cue-text" class="textarea cue-textarea" data-bind="cue-text" rows="2" maxlength="500" placeholder="输入这一句字幕…" aria-label="字幕文本" spellcheck="false">' + esc(cue.text) + '</textarea>' +
      '<div class="time-grid">' +
        '<div class="time-field"><label for="cue-start">开始时间 <span>START</span></label><div class="time-ctl"><button type="button" class="tstep" data-act="nudge" data-edge="start" data-delta="-50" aria-label="开始时间提前 50 毫秒" data-tip="提前 50ms">' + I('minus') + '</button><input id="cue-start" class="input mono time-input" type="text" inputmode="decimal" data-bind="cue-time" data-edge="start" value="' + fmtCueTime(cue.start) + '" aria-label="开始时间，格式 分:秒.百分秒"><button type="button" class="tstep" data-act="nudge" data-edge="start" data-delta="50" aria-label="开始时间延后 50 毫秒" data-tip="延后 50ms">' + I('plus') + '</button></div></div>' +
        '<div class="time-field"><label for="cue-end">结束时间 <span>END</span></label><div class="time-ctl"><button type="button" class="tstep" data-act="nudge" data-edge="end" data-delta="-50" aria-label="结束时间提前 50 毫秒" data-tip="提前 50ms">' + I('minus') + '</button><input id="cue-end" class="input mono time-input" type="text" inputmode="decimal" data-bind="cue-time" data-edge="end" value="' + fmtCueTime(cue.end) + '" aria-label="结束时间，格式 分:秒.百分秒"><button type="button" class="tstep" data-act="nudge" data-edge="end" data-delta="50" aria-label="结束时间延后 50 毫秒" data-tip="延后 50ms">' + I('plus') + '</button></div></div>' +
      '</div>' +
      '<div class="editor-foot"><span class="editor-dur">' + I('clock') + ' 时长 ' + ((cue.end - cue.start) / 1000).toFixed(1) + ' 秒 · ' + Array.from(cue.text || '').length + ' 字</span><span class="editor-pos">' + I('info') + ' 实时预览 · 自动保存</span></div>';
  }
  function updateStudioMeta() {
    if (!S.project || S.route !== 'studio') return;
    var meta = $('#studio-meta');
    if (meta) {
      var model = modelName(getCurrentModelId() || S.project.modelId);
      meta.innerHTML = '<span>' + S.project.cues.length + ' 条字幕</span><span class="meta-sep">·</span><span>时长 ' + fmtClock(getDuration()) + '</span><span class="meta-sep">·</span><span>' + esc(model) + '</span><span class="meta-sep meta-sep-opt">·</span><span class="meta-opt">1080p 画布</span><span class="meta-sep">·</span><span class="js-save-state">' + saveIndicatorHtml() + '</span>';
    }
    var cc = $('#cue-count'); if (cc) cc.textContent = String(S.project.cues.length);
    var badge = $('#nav-cue-count');
    if (badge) { badge.hidden = !S.project.cues.length; badge.textContent = String(S.project.cues.length); }
  }
  function showStageError() {
    var el = $('#stage-error');
    if (el) el.hidden = false;
    var stage = $('#stage');
    if (stage) stage.classList.add('is-error');
    if (!S.mediaErrorShown) {
      S.mediaErrorShown = true;
      toast('预览加载失败：媒体文件可能已被移动或无法解码', { type: 'error', duration: 5000 });
    }
  }
  function bindStudioMedia() {
    S.mediaEl = null;
    if (!S.project || S.demo) return;
    var el = $('#stage-media');
    if (!el) return;
    var isVideo = el.tagName === 'VIDEO';
    S.mediaEl = el;
    try { el.volume = S.muted ? 0 : S.volume; el.muted = S.muted; } catch (e) {}
    var dur = getDuration();
    function syncTime() {
      var total = isFinite(el.duration) && el.duration ? el.duration * 1000 : dur;
      var target = clamp(S.currentTime, 0, Math.max(0, total - 40)) / 1000;
      try { if (Math.abs(el.currentTime - target) > 0.12) el.currentTime = target; } catch (e) {}
      updateTransport();
      renderSubtitleOverlay();
    }
    el.addEventListener('loadedmetadata', function () {
      // 10-bit / HEVC sources on older WebViews report metadata (readyState=4)
      // but videoWidth=0 and never draw a frame. Trigger the proxy on demand too,
      // in case the project was created before proxy support existed.
      if (isVideo && el.videoWidth === 0 && S.project && S.project.media && !S.project.media.previewPath) {
        ensurePreviewProxy();
        return;
      }
      syncTime();
      if (S.playing) { try { el.play().catch(function () {}); } catch (e) {} }
    });
    el.addEventListener('play', function () {
      if (!S.playing) { S.playing = true; startTick(); }
      updateTransport();
    });
    el.addEventListener('pause', function () {
      if (S.playing) { S.playing = false; stopTick(); updateTransport(); }
    });
    el.addEventListener('ended', function () {
      S.playing = false; S.currentTime = getDuration(); stopTick(); updateTransport(); renderSubtitleOverlay();
    });
    el.addEventListener('error', function () {
      if (S.project && S.project.media && !S.project.media.previewPath) { ensurePreviewProxy(); return; }
      if (S.proxyBusy && S.proxyBusy.path === (S.project && S.project.media && S.project.media.path)) return;
      showStageError();
    });
    el.addEventListener('timeupdate', function () {
      if (!S.playing) { S.currentTime = clamp(el.currentTime * 1000, 0, getDuration()); applyTimeUI(); }
    });
    if (el.readyState >= 1) syncTime();
  }
  function cleanupStudio() {
    pausePlayback();
    stopTick();
    if (S.wave) { try { S.wave.destroy(); } catch (e) {} S.wave = null; }
    S.mediaEl = null;
    S.seekDragging = false;
    S.mediaErrorShown = false;
  }
  function updateProxyOverlay() {
    var busy = S.proxyBusy;
    $$('.stage-proxy').forEach(function (el) {
      if (!busy) { el.hidden = true; el.classList.remove('is-error'); return; }
      el.hidden = false;
      el.classList.toggle('is-error', !!busy.error);
      var txt = el.querySelector('.sp-txt');
      if (txt) txt.textContent = busy.error || busy.message || '正在生成兼容预览…';
    });
  }
  function applyPreviewProxy(path, generated) {
    if (!S.project || !S.project.media) return;
    var changed = path !== S.project.media.path;
    S.project.media.previewPath = path;
    S.proxyBusy = null;
    updateProxyOverlay();
    try { persistProjectNow(); } catch (e) {}
    if (changed && (S.route === 'studio' || S.route === 'style')) {
      try { rerenderKeepScroll(); } catch (e) {}
    }
    if (generated) {
      toast('已生成兼容预览：10-bit/HDR/HEVC 原片现在可以正常预览；烧录仍使用原片', { type: 'success', duration: 4200 });
    }
  }
  /**
   * One-time preview compatibility: ask the backend whether the source can be
   * played directly by WebView. Plain H.264 resolves instantly (previewPath=path);
   * 10-bit/HEVC/HDR runs a background "preview" job and shows progress in the
   * stage; when it finishes the stage reloads with the H.264 proxy. The original
   * file is never modified and is still what ASR/burn use.
   */
  async function ensurePreviewProxy() {
    var p = S.project;
    if (!p || !p.media || !p.media.hasVideo || S.demo) return;
    if (p.media.previewPath) return;
    var path = p.media.path;
    if (!path) return;
    if (S.proxyBusy && S.proxyBusy.path === path && !S.proxyBusy.error) return;
    S.proxyBusy = { path: path, projectId: p.id, progress: 0, message: '正在检查预览兼容性…', error: '' };
    updateProxyOverlay();
    try {
      var res = await api('/api/media/preview', { path: path });
      if (res && res.previewPath && !res.jobId) {
        if (!S.project || !S.project.media || S.project.media.path !== path) { S.proxyBusy = null; updateProxyOverlay(); return; }
        applyPreviewProxy(res.previewPath, false);
        return;
      }
      if (!res || !res.jobId) throw new ApiError('无法启动兼容预览');
      var jobId = res.jobId;
      while (S.proxyBusy && S.proxyBusy.path === path) {
        await new Promise(function (r) { setTimeout(r, 650); });
        var job = await api('/api/job?id=' + encodeURIComponent(jobId));
        if (!S.proxyBusy || S.proxyBusy.path !== path) return;
        if (job.state === 'done') {
          var r = job.result || {};
          if (!r.previewPath) throw new ApiError('兼容预览未返回路径');
          if (!S.project || !S.project.media || S.project.media.path !== path) { S.proxyBusy = null; updateProxyOverlay(); return; }
          applyPreviewProxy(r.previewPath, true);
          return;
        }
        if (job.state === 'error' || job.state === 'cancelled') {
          throw new ApiError(job.error || job.message || '兼容预览生成失败');
        }
        S.proxyBusy.progress = Number(job.progress) || 0;
        S.proxyBusy.message = job.message || '正在生成兼容预览…';
        updateProxyOverlay();
      }
    } catch (e) {
      if (!S.proxyBusy || S.proxyBusy.path !== path) return;
      S.proxyBusy.error = '无法生成兼容预览：' + ((e && e.message) || '未知错误') + '（可点「重新加载预览」重试，或先用其他播放器播放原片）';
      S.proxyBusy.message = S.proxyBusy.error;
      updateProxyOverlay();
      toast('兼容预览生成失败：' + ((e && e.message) || '未知错误'), { type: 'error', duration: 5200 });
    }
  }
  function afterStudioRender() {
    if (!S.project) return;
    initWave();
    bindStudioMedia();
    updateProxyOverlay();
    ensurePreviewProxy();
    renderCueList({ scrollSelected: true });
    renderCueEditor();
    renderTranscribeBar();
    renderAiBanner();
    updateHistoryButtons();
    updateStudioMeta();
    updateAiButton();
    updateTransport();
    renderSubtitleOverlay();
  }
  function stageTopPills(media) {
    var res = media.hasVideo ? (media.width ? media.width + ' × ' + media.height : '16:9') : '音频';
    return '<div class="stage-top"><span class="stage-pill">' + I('eye') + ' 预览</span><span class="stage-pill stage-pill-r">' + esc(res) + '</span></div>';
  }
  function renderStudio() {
    cleanupStudio();
    var view = $('#view');
    var p = S.project;
    if (!p || !p.media) { renderStudioEmpty(); return; }
    var media = p.media;
    var stageInner = stageInnerFor(p, { mode: 'studio' });
    var html =
      '<div class="page studio-page" data-page="studio">' +
        '<div class="page-head studio-head">' +
          '<div class="head-left">' +
            '<p class="eyebrow"><span class="eb-line"></span> 字幕工作台 <span class="eb-sep">/</span> STUDIO</p>' +
            '<div class="studio-title-row"><h1 class="page-title" id="studio-title">' + esc(p.title) + '</h1><button type="button" class="icon-btn sm" data-act="rename-project" data-tip="重命名项目" aria-label="重命名项目">' + I('pencil') + '</button></div>' +
            '<div class="studio-meta" id="studio-meta"></div>' +
          '</div>' +
          '<div class="head-actions">' +
            '<button type="button" class="btn btn-amber" data-act="ai-correct">' + I('sparkles') + ' <span class="js-ai-label">AI 校对</span><span class="btn-badge">Qwen</span></button>' +
            '<button type="button" class="btn btn-secondary" data-act="go" data-route="burn">' + I('flame') + ' 烧录</button>' +
            '<button type="button" class="btn btn-secondary" data-act="go" data-route="export">' + I('download') + ' 导出</button>' +
          '</div>' +
        '</div>' +
        '<div class="studio-grid">' +
          '<div class="studio-left">' +
            '<div class="preview-card panel">' +
              '<div class="stage' + (media.kind === 'audio' ? ' is-audio' : '') + '" id="stage"' + stagePadStyle(media) + '>' + stageInner +
                stageTopPills(media) +
                '<div class="stage-sub" data-sub-mode="studio"></div>' +
                '<div class="stage-proxy" id="stage-proxy" hidden><span class="sp-spin"></span><span class="sp-txt"></span></div>' +
                '<button type="button" class="stage-bigplay" data-act="toggle-play" aria-label="播放预览">' + I('play') + '</button>' +
                '<div class="stage-error" id="stage-error" hidden><span class="se-ico">' + I('alert-triangle') + '</span><b>无法加载预览</b><p>媒体文件可能已被移动或无法解码，可以重新导入素材。</p><button type="button" class="btn btn-sm btn-secondary" data-act="reload-preview">' + I('refresh') + ' 重新加载预览</button></div>' +
              '</div>' +
              '<div class="transport">' +
                '<div class="tr-left">' +
                  '<button type="button" class="tr-btn tr-play js-play-btn" data-act="toggle-play" aria-label="播放">' + I('play') + '</button>' +
                  '<button type="button" class="tr-btn" data-act="prev-cue" aria-label="上一条字幕" data-tip="上一条字幕 (↑)">' + I('prev') + '</button>' +
                  '<button type="button" class="tr-btn" data-act="next-cue" aria-label="下一条字幕" data-tip="下一条字幕 (↓)">' + I('next') + '</button>' +
                  '<span class="tr-time mono"><span class="js-time-cur">' + fmtClock(S.currentTime) + '</span><span class="tr-slash">/</span><span class="js-time-dur">' + fmtClock(getDuration()) + '</span></span>' +
                '</div>' +
                '<div class="tr-seek"><input id="seek-range" class="range seek-range" type="range" min="0" max="' + Math.max(1, getDuration()) + '" step="10" value="' + Math.round(S.currentTime) + '" data-bind="seek" aria-label="播放进度"></div>' +
                '<div class="tr-right">' +
                  '<button type="button" class="tr-btn js-vol-btn" data-act="toggle-mute" aria-label="静音" data-tip="静音 / 取消静音">' + I('volume') + '</button>' +
                  '<div class="tr-vol"><input id="vol-range" class="range vol-range" type="range" min="0" max="100" step="1" value="' + Math.round(S.volume * 100) + '" data-bind="volume" aria-label="音量"></div>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<div class="wave-panel panel">' +
              '<div class="wave-head"><div class="wave-title">' + I('audio-lines') + ' 波形时间轴 <span class="wave-sub">点击或拖动定位播放头</span></div><div class="wave-legend"><span><i class="lg-dot mint"></i> 字幕区间</span><span><i class="lg-dot amber"></i> AI 已改</span></div></div>' +
              '<canvas id="wave-canvas" class="wave-canvas" height="96" tabindex="0" role="slider" aria-label="波形时间轴，点击定位；方向键微调播放头" aria-valuemin="0" aria-valuemax="' + Math.round(getDuration()) + '" aria-valuenow="' + Math.round(S.currentTime) + '"></canvas>' +
            '</div>' +
            '<div class="transcribe-bar panel" id="transcribe-bar"></div>' +
          '</div>' +
          '<aside class="cue-panel panel">' +
            '<div class="cue-head"><div class="cue-head-l"><span class="cue-title">字幕条</span><span class="cue-count" id="cue-count">' + p.cues.length + '</span></div><div class="cue-tools">' +
              '<button type="button" class="icon-btn sm" data-act="undo" data-tip="撤销 (Ctrl+Z)" aria-label="撤销">' + I('undo') + '</button>' +
              '<button type="button" class="icon-btn sm" data-act="redo" data-tip="重做 (Ctrl+Y)" aria-label="重做">' + I('redo') + '</button>' +
              '<button type="button" class="btn btn-sm btn-secondary cue-add" data-act="add-cue" data-tip="在播放头处添加一条字幕">' + I('plus') + ' 添加</button>' +
            '</div></div>' +
            '<div id="ai-banner"></div>' +
            '<div class="cue-list" id="cue-list" role="listbox" aria-label="字幕列表"></div>' +
            '<div class="cue-editor" id="cue-editor"></div>' +
          '</aside>' +
        '</div>' +
        '<div class="studio-hints"><span><kbd>空格</kbd> 播放 / 暂停</span><span><kbd>←</kbd><kbd>→</kbd> 前后 1 秒</span><span><kbd>↑</kbd><kbd>↓</kbd> 切换字幕</span><span><kbd>Enter</kbd> 编辑</span><span><kbd>S</kbd> 拆分</span><span><kbd>M</kbd> 合并</span><span><kbd>Del</kbd> 删除</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> 撤销</span></div>' +
      '</div>';
    view.innerHTML = html;
    afterStudioRender();
  }
  function renderStudioEmpty() {
    cleanupStudio();
    var view = $('#view');
    if (!view) return;
    var ready = readyModels();
    var recModel = recommendedModelForDownload();
    var dlActive = recModel && (recModel.state === 'downloading' || recModel.state === 'verifying');
    var err = recModel && recModel.state === 'error';
    var statusHtml = '';
    if (ready.length) {
      statusHtml = '<div class="oc-ready">' + ready.map(function (m) { return '<span class="oc-chip">' + I(modelIcon(m)) + ' ' + esc(m.name) + ' <i class="dot mint"></i></span>'; }).join('') + '</div>';
    } else if (recModel) {
      if (dlActive) {
        var pctD = Math.round((recModel.progress || 0) * 100);
        statusHtml = '<div class="oc-dl"><div class="oc-dl-top"><span>' + I('download') + ' 正在下载 ' + esc(recModel.name) + '</span><span class="mono">' + pctD + '%</span></div><div class="job-bar sm"><i style="width:' + pctD + '%"></i></div><div class="oc-dl-sub">' + (recModel.state === 'verifying' ? '正在校验模型完整性…' : '下载完成后即可离线识别') + '</div></div>';
      } else if (err) {
        statusHtml = '<div class="oc-err">' + I('alert-triangle') + ' <span>' + esc(recModel.error || '模型下载失败') + '</span><button type="button" class="link-btn" data-act="download-model" data-id="' + esc(recModel.id) + '">重试</button></div>';
      } else {
        statusHtml = '<div class="oc-dl-cta"><div><b>尚未下载识别模型</b><span>' + esc(recModel.name) + ' · ' + fmtBytes(recModel.sizeBytes) + ' · 下载一次即可离线使用</span></div><button type="button" class="btn btn-sm btn-primary" data-act="download-model" data-id="' + esc(recModel.id) + '">' + I('download') + ' 下载模型</button></div>';
      }
    } else {
      statusHtml = '<div class="oc-err">' + I('alert-triangle') + ' <span>尚未获取模型列表</span><button type="button" class="link-btn" data-act="go" data-route="models">前往模型中心</button></div>';
    }
    var canRecord = !!(S.health && S.health.capabilities && S.health.capabilities.record);
    view.innerHTML =
      '<div class="page studio-empty-page" data-page="studio">' +
        '<div class="page-head"><div><p class="eyebrow"><span class="eb-line"></span> 字幕工作台 <span class="eb-sep">/</span> STUDIO</p><h1 class="page-title">从一段声音开始，<span class="grad">剩下的交给本机 AI</span>。</h1><p class="page-sub">导入音视频或直接录音，SenseVoice 会在本机把语音转成字幕；再用 Qwen 校对、调整样式，最后烧录成片。</p></div><div class="head-actions"><button type="button" class="btn btn-secondary" data-act="go" data-route="models">' + I('cube') + ' 模型中心</button><button type="button" class="btn btn-secondary" data-act="go" data-route="settings">' + I('keyboard') + ' 快捷键</button></div></div>' +
        '<div class="onboard panel">' +
          '<div class="onboard-aurora"></div><div class="onboard-grain"></div>' +
          '<div class="onboard-copy">' +
            '<div class="onboard-kicker"><span class="hk-pill">' + I('sparkles') + ' 开始创作</span><span class="hk-note">第一步 · 导入素材</span></div>' +
            '<h2>把素材拖进来，<br>或者直接录一段。</h2>' +
            '<p>支持 MP4 / MOV / MKV 视频与 MP3 / WAV / M4A 音频。素材只在本机读取，识别、校对、烧录全程离线完成。</p>' +
            '<div class="onboard-actions">' +
              '<button type="button" class="btn btn-primary btn-lg" data-act="pick-media">' + I('upload') + ' 导入音视频</button>' +
              (canRecord ? '<button type="button" class="btn btn-secondary btn-lg" data-act="record-start">' + I('mic') + ' 开始录音</button>' : '') +
              '<button type="button" class="btn btn-ghost btn-lg" data-act="go" data-route="models">' + I('cube') + ' 管理模型</button>' +
            '</div>' +
            '<div class="onboard-steps">' +
              '<div><span>01</span><b>导入素材</b><small>视频 / 音频均可</small></div>' +
              '<div><span>02</span><b>本地识别</b><small>SenseVoice 离线转写</small></div>' +
              '<div><span>03</span><b>校对与样式</b><small>Qwen 校对 · 实时预览</small></div>' +
              '<div><span>04</span><b>烧录或导出</b><small>MP4 / SRT / ASS</small></div>' +
            '</div>' +
          '</div>' +
          '<div class="onboard-panel">' +
            '<div class="onboard-card">' +
              '<div class="oc-head"><span class="oc-ico">' + I('audio-lines') + '</span><div><b>识别设置</b><small>导入素材后即可开始识别</small></div><span class="oc-step">STEP 1</span></div>' +
              '<div class="oc-field"><label>识别模型</label>' + modelTriggerHtml() + '</div>' +
              '<div class="oc-field"><label>识别语言</label>' + languageTriggerHtml() + '</div>' +
              '<div class="oc-field"><label>模型状态</label>' + statusHtml + '</div>' +
              '<button type="button" class="btn btn-primary btn-lg oc-start" disabled data-tip="请先导入一段音视频或录音">' + I('sparkles') + ' 开始识别</button>' +
              '<div class="oc-note">' + I('shield') + ' 识别全程在本机完成，素材不会离开设备。</div>' +
            '</div>' +
            '<div class="onboard-foot"><span class="onboard-qwen">' + I('sparkles') + ' Qwen 校对随安装包内置</span><span>' + I('film') + ' FFmpeg 本地烧录</span><span>' + I('lock') + ' 无账号 · 无上传</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="onboard-tips"><div class="ot"><span class="ot-ico">' + I('audio-lines') + '</span><div><b>波形与字幕时间轴</b><span>导入后可逐条微调时间，点击波形或拖动播放头快速定位。</span></div></div><div class="ot"><span class="ot-ico amber">' + I('sparkles') + '</span><div><b>Qwen 逐条校对</b><span>修正错别字与标点，修改前后逐字对照，应用后可一键撤销。</span></div></div><div class="ot"><span class="ot-ico peri">' + I('palette') + '</span><div><b>所见即所得的样式</b><span>字体、描边、底框与位置实时预览，烧录结果与预览一致。</span></div></div></div>' +
      '</div>';
    updateChrome();
  }

  /* =========================================================== RENDER: STYLE */
  var FONT_LABELS = { sans: '现代黑体', serif: '人文宋体', round: '圆润', mono: '等宽' };
  var POS_LABELS = { bottom: '底部', top: '顶部', center: '居中' };
  var ALIGN_LABELS = { left: '左对齐', center: '居中', right: '右对齐' };
  var PRESET_LABELS = { classic: '经典白字', gold: '电影暗金', lime: '清爽青柠', box: '黑底字幕', title: '顶部标题' };
  function styleMatches(a, b) {
    return ['font', 'fontSize', 'bold', 'textColor', 'outlineColor', 'outlineWidth', 'shadow', 'bgEnabled', 'bgColor', 'position', 'marginV', 'align', 'maxWidth', 'lineHeight'].every(function (k) { return a[k] === b[k]; }) && Math.abs((a.bgOpacity || 0) - (b.bgOpacity || 0)) < 0.02 && Math.abs((a.textOpacity == null ? 1 : a.textOpacity) - (b.textOpacity == null ? 1 : b.textOpacity)) < 0.02;
  }
  function currentPresetId() {
    for (var i = 0; i < PRESETS.length; i++) { if (styleMatches(S.style, normalizeStyle(PRESETS[i].style))) return PRESETS[i].id; }
    return null;
  }
  function styleSummaryText() {
    var st = S.style;
    return st.fontSize + 'px · ' + POS_LABELS[st.position] + ' · ' + ALIGN_LABELS[st.align] + ' · 描边 ' + st.outlineWidth + ' · ' + FONT_LABELS[st.font];
  }
  function styleValueLabel(key) {
    var st = S.style;
    if (key === 'fontSize') return st.fontSize + ' px';
    if (key === 'outlineWidth') return st.outlineWidth + ' px';
    if (key === 'marginV') return st.marginV + ' px';
    if (key === 'maxWidth') return st.maxWidth + '%';
    if (key === 'lineHeight') return Number(st.lineHeight).toFixed(2);
    if (key === 'bgOpacity') return Math.round(st.bgOpacity * 100) + '%';
    if (key === 'textOpacity') return Math.round((st.textOpacity == null ? 1 : st.textOpacity) * 100) + '%';
    return String(st[key]);
  }
  function sampleStyleCss(p) {
    var st = p.style;
    return 'font-family:' + FONT_STACKS[st.font] + ';color:' + hexToRgba(st.textColor, st.textOpacity == null ? 1 : st.textOpacity) + ';font-weight:' + (st.bold ? 700 : 500) + ';-webkit-text-stroke:' + Math.min(2.2, st.outlineWidth * 0.45) + 'px ' + st.outlineColor + ';paint-order:stroke fill;background:' + (st.bgEnabled ? hexToRgba(st.bgColor, st.bgOpacity) : 'transparent') + ';padding:' + (st.bgEnabled ? '2px 9px' : '0') + ';border-radius:5px;';
  }
  function swatchRow(key, palette) {
    var cur = String(S.style[key] || '').toUpperCase();
    return '<div class="swatches" role="group" aria-label="' + esc(key) + ' 预设颜色">' + palette.map(function (c) {
      var on = c.toUpperCase() === cur;
      return '<button type="button" class="swatch' + (on ? ' is-active' : '') + '" style="--sw:' + c + '" data-act="set-style-color" data-key="' + key + '" data-color="' + c + '" title="' + c + '" aria-label="颜色 ' + c + '" aria-pressed="' + (on ? 'true' : 'false') + '"><i></i>' + (on ? '<span class="sw-check">' + I('check') + '</span>' : '') + '</button>';
    }).join('') + '</div>';
  }
  function hexField(key, label) {
    var cur = S.style[key];
    return '<div class="hex-field"><span class="hex-label">自定义</span><span class="hex-hash">#</span><input class="input mono hex-input" type="text" maxlength="7" value="' + esc(String(cur).replace('#', '')) + '" data-bind="style-hex" data-key="' + key + '" aria-label="' + esc(label) + '十六进制色值" spellcheck="false"><span class="hex-preview" style="background:' + esc(cur) + '"></span></div>';
  }
  function sliderRow(o) {
    var pct = ((Number(S.style[o.key]) - o.min) / (o.max - o.min)) * 100;
    if (o.key === 'bgOpacity') pct = S.style.bgOpacity * 100;
    if (o.key === 'textOpacity') pct = (S.style.textOpacity == null ? 1 : S.style.textOpacity) * 100;
    return '<div class="ctrl-slider"><div class="ctrl-row"><label for="sl-' + o.key + '">' + o.label + '</label><output class="ctrl-val mono" data-val="' + o.key + '">' + o.valueText + '</output></div>' +
      '<input id="sl-' + o.key + '" class="range" type="range" min="' + o.min + '" max="' + o.max + '" step="' + o.step + '" value="' + o.value + '" data-bind="style-range" data-key="' + o.key + '" style="--p:' + clamp(pct, 0, 100) + '%" aria-label="' + o.label + '">' +
      '<div class="slider-ends"><span>' + o.ends[0] + '</span><span>' + o.ends[1] + '</span></div></div>';
  }
  function styleControlsHtml() {
    var st = S.style;
    var fonts = FONT_OPTIONS.map(function (f) {
      var on = st.font === f.value;
      return '<button type="button" class="font-tile' + (on ? ' is-active' : '') + '" data-act="set-style" data-key="font" data-value="' + f.value + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="ft-sample" style="font-family:' + esc(f.family) + '">' + f.sample + '<em>Aa</em></span><span class="ft-name">' + f.label + '</span><span class="ft-desc">' + f.desc + '</span>' + (on ? '<span class="ft-check">' + I('check') + '</span>' : '') + '</button>';
    }).join('');
    var posSeg = [{ v: 'bottom', l: '底部', i: 'corner-down-right' }, { v: 'top', l: '顶部', i: 'corner-up-left' }, { v: 'center', l: '居中', i: 'align-center' }].map(function (p) {
      return '<button type="button" class="' + (st.position === p.v ? 'is-active' : '') + '" data-act="set-style" data-key="position" data-value="' + p.v + '">' + I(p.i) + ' ' + p.l + '</button>';
    }).join('');
    var alignSeg = [{ v: 'left', i: 'align-left', l: '左对齐' }, { v: 'center', i: 'align-center', l: '居中' }, { v: 'right', i: 'align-right', l: '右对齐' }].map(function (a) {
      return '<button type="button" class="' + (st.align === a.v ? 'is-active' : '') + '" data-act="set-style" data-key="align" data-value="' + a.v + '" aria-label="' + a.l + '" data-tip="' + a.l + '">' + I(a.i) + '</button>';
    }).join('');
    var shadowSeg = [0, 1, 2, 3].map(function (n) {
      return '<button type="button" class="' + (st.shadow === n ? 'is-active' : '') + '" data-act="set-style" data-key="shadow" data-value="' + n + '">' + ['无', '轻', '中', '强'][n] + '</button>';
    }).join('');
    return '<div class="controls panel">' +
      '<div class="ctrl-head"><div><b>样式参数</b><span>修改即时生效，并随项目自动保存</span></div><span class="live-tag"><i></i> 实时</span></div>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">字体</span><span class="cs-sub">FONT FAMILY</span></div><div class="font-grid">' + fonts + '</div></section>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">字号与字重</span><span class="cs-sub">SIZE &amp; WEIGHT</span></div>' +
        sliderRow({ key: 'fontSize', label: '字号', min: 28, max: 72, step: 1, value: st.fontSize, valueText: st.fontSize + ' px', ends: ['28', '72'] }) +
        sliderRow({ key: 'textOpacity', label: '文字不透明度', min: 50, max: 100, step: 1, value: Math.round((st.textOpacity == null ? 1 : st.textOpacity) * 100), valueText: Math.round((st.textOpacity == null ? 1 : st.textOpacity) * 100) + '%', ends: ['50%', '100%'] }) +
        '<div class="ctrl-row ctrl-row-switch"><div><label>加粗</label><small>增强字幕在亮背景下的可读性</small></div><button type="button" class="switch' + (st.bold ? ' is-on' : '') + '" role="switch" aria-checked="' + (st.bold ? 'true' : 'false') + '" aria-label="加粗" data-act="toggle-style" data-key="bold"><span></span></button></div>' +
      '</section>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">颜色</span><span class="cs-sub">COLOR</span></div>' +
        '<div class="ctrl-sub"><div class="ctrl-row"><label>文字颜色</label><span class="mono ctrl-color-val" data-color-val="textColor">' + esc(st.textColor) + '</span></div>' + swatchRow('textColor', TEXT_SWATCHES) + hexField('textColor', '文字颜色') + '</div>' +
        '<div class="ctrl-sub"><div class="ctrl-row"><label>描边颜色</label><span class="mono ctrl-color-val" data-color-val="outlineColor">' + esc(st.outlineColor) + '</span></div>' + swatchRow('outlineColor', OUTLINE_SWATCHES) + hexField('outlineColor', '描边颜色') + '</div>' +
      '</section>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">描边与阴影</span><span class="cs-sub">STROKE &amp; SHADOW</span></div>' +
        sliderRow({ key: 'outlineWidth', label: '描边粗细', min: 0, max: 8, step: 1, value: st.outlineWidth, valueText: st.outlineWidth + ' px', ends: ['无描边', '8 px'] }) +
        '<div class="ctrl-row ctrl-row-seg"><label>阴影强度</label><div class="seg seg-sm" role="group" aria-label="阴影强度">' + shadowSeg + '</div></div>' +
      '</section>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">字幕底框</span><span class="cs-sub">BACKGROUND BOX</span></div>' +
        '<div class="ctrl-row ctrl-row-switch"><div><label>启用底框</label><small>在字幕后方加一层半透明底色</small></div><button type="button" class="switch' + (st.bgEnabled ? ' is-on' : '') + '" role="switch" aria-checked="' + (st.bgEnabled ? 'true' : 'false') + '" aria-label="启用底框" data-act="toggle-style" data-key="bgEnabled"><span></span></button></div>' +
        (st.bgEnabled ?
          '<div class="ctrl-sub"><div class="ctrl-row"><label>底框颜色</label><span class="mono ctrl-color-val" data-color-val="bgColor">' + esc(st.bgColor) + '</span></div>' + swatchRow('bgColor', BG_SWATCHES) + hexField('bgColor', '底框颜色') + '</div>' +
          sliderRow({ key: 'bgOpacity', label: '底框不透明度', min: 0, max: 100, step: 1, value: Math.round(st.bgOpacity * 100), valueText: Math.round(st.bgOpacity * 100) + '%', ends: ['透明', '不透明'] })
          : '') +
      '</section>' +
      '<section class="ctrl-sec"><div class="ctrl-sec-head"><span class="cs-title">位置与布局</span><span class="cs-sub">LAYOUT</span></div>' +
        '<div class="ctrl-row ctrl-row-seg"><label>垂直位置</label><div class="seg" role="group" aria-label="垂直位置">' + posSeg + '</div></div>' +
        sliderRow({ key: 'marginV', label: '垂直边距', min: 20, max: 140, step: 1, value: st.marginV, valueText: st.marginV + ' px', ends: ['20', '140'] }) +
        '<div class="ctrl-row ctrl-row-seg"><label>水平对齐</label><div class="seg seg-icons" role="group" aria-label="水平对齐">' + alignSeg + '</div></div>' +
        sliderRow({ key: 'maxWidth', label: '最大宽度', min: 60, max: 100, step: 1, value: st.maxWidth, valueText: st.maxWidth + '%', ends: ['60%', '100%'] }) +
        sliderRow({ key: 'lineHeight', label: '行高', min: 1.1, max: 1.6, step: 0.05, value: st.lineHeight, valueText: Number(st.lineHeight).toFixed(2), ends: ['1.10', '1.60'] }) +
      '</section>' +
      '<div class="ctrl-foot">' + I('info') + ' 样式随项目自动保存；烧录与 ASS 导出都会使用当前样式。</div>' +
      '</div>';
  }
  function renderStylePage() {
    var view = $('#view');
    if (!view) return;
    var p = S.project;
    var st = S.style;
    var isRealVideo = p && !S.demo && p.media && p.media.hasVideo;
    var inner;
    if (isRealVideo) inner = stageInnerFor(p, { mode: 'style' });
    else if (p && p.cover === 'kitchen' && S.demo) inner = kitchenArtHtml(p, { titlecard: false });
    else inner = sceneArtHtml(p, { titlecard: false });
    var presetId = currentPresetId();
    var presetsHtml = PRESETS.map(function (pr) {
      var on = presetId === pr.id;
      return '<button type="button" class="preset-card' + (on ? ' is-active' : '') + '" data-act="apply-preset" data-preset="' + pr.id + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="pc-stage"><span class="pc-sample" style="' + esc(sampleStyleCss(pr)) + '">' + pr.sample + '</span></span><span class="pc-name">' + pr.name + '</span><span class="pc-desc">' + pr.desc + '</span>' + (on ? '<span class="pc-check">' + I('check') + '</span>' : '') + '</button>';
    }).join('');
    var sampleVal = S.styleSample != null ? S.styleSample : '';
    var sampleHint = selectedCue() || currentCues()[0] ? '当前使用选中字幕' : '当前使用示例文本';
    view.innerHTML =
      '<div class="page style-page" data-page="style">' +
        '<div class="page-head">' +
          '<div><p class="eyebrow"><span class="eb-line"></span> 字幕样式 <span class="eb-sep">/</span> STYLE</p><h1 class="page-title">为每一句，找到它的<span class="grad">语气</span>。</h1><p class="page-sub">调整会实时同步到预览与烧录结果；样式随项目自动保存，ASS 导出也会沿用。</p></div>' +
          '<div class="head-actions"><button type="button" class="btn btn-secondary" data-act="reset-style">' + I('refresh') + ' 恢复默认</button><button type="button" class="btn btn-primary" data-act="save-style">' + I('save') + ' 保存样式</button></div>' +
        '</div>' +
        '<div class="style-grid">' +
          '<div class="style-left">' +
            '<div class="preview-card panel">' +
              '<div class="stage stage-style" id="style-stage"' + stagePadStyle(p && p.media) + '>' + inner +
                '<div class="stage-top"><span class="stage-pill">' + I('eye') + ' 实时预览</span><span class="stage-pill stage-pill-r">1080p 画布 · ' + (p ? fmtClock(getDuration()) : '示例') + '</span></div>' +
                '<div class="stage-sub" data-sub-mode="style"></div>' +
                '<div class="stage-proxy" id="stage-proxy" hidden><span class="sp-spin"></span><span class="sp-txt"></span></div>' +
                '<div class="stage-style-tag">' + I('palette') + ' 样式实时渲染</div>' +
              '</div>' +
              '<div class="style-preview-bar">' +
                '<div class="spb-field"><label for="style-sample">预览文本</label><input id="style-sample" class="input" type="text" maxlength="80" value="' + esc(sampleVal) + '" data-bind="style-sample" placeholder="留空则使用选中字幕 / 示例文本" autocomplete="off"></div>' +
                '<div class="spb-right"><span class="spb-hint">' + (sampleVal ? '自定义预览文本' : sampleHint) + '</span><span class="spb-summary mono" id="style-summary">' + styleSummaryText() + '</span></div>' +
              '</div>' +
            '</div>' +
            '<div class="style-presets panel">' +
              '<div class="sp-head"><div><b>风格预设</b><span>一键切换，仍可继续微调</span></div><button type="button" class="link-btn" data-act="reset-style">' + I('refresh') + ' 恢复默认</button></div>' +
              '<div class="preset-row">' + presetsHtml + '</div>' +
            '</div>' +
            '<div class="style-next"><button type="button" class="btn btn-secondary" data-act="go" data-route="studio">' + I('captions') + ' 返回字幕工作台</button><button type="button" class="btn btn-secondary" data-act="go" data-route="burn">' + I('flame') + ' 前往烧录</button><button type="button" class="btn btn-secondary" data-act="go" data-route="export">' + I('download') + ' 导出字幕</button></div>' +
          '</div>' +
          '<div class="style-right">' + styleControlsHtml() + '</div>' +
        '</div>' +
      '</div>';
    setTimeout(function () { renderSubtitleOverlay(); setRangeFills(); }, 0);
    renderSubtitleOverlay();
    updateProxyOverlay();
    ensurePreviewProxy();
  }
  function setRangeFills() {
    $$('input.range').forEach(function (el) { setRangeFill(el); });
  }
  function updateStyleSummary() {
    var el = $('#style-summary'); if (el) el.textContent = styleSummaryText();
  }
  function onStyleRangeInput(el) {
    var key = el.dataset.key;
    var v = Number(el.value);
    if (key === 'bgOpacity') S.style.bgOpacity = clamp(v / 100, 0, 1);
    else if (key === 'textOpacity') S.style.textOpacity = clamp(v / 100, 0.2, 1);
    else if (key === 'lineHeight') S.style.lineHeight = clamp(v, 1.05, 1.6);
    else if (key === 'shadow') S.style.shadow = clamp(Math.round(v), 0, 3);
    else S.style[key] = Math.round(v);
    S.style = normalizeStyle(S.style);
    var out = document.querySelector('[data-val="' + key + '"]');
    if (out) out.textContent = styleValueLabel(key);
    setRangeFill(el);
    renderSubtitleOverlay();
    updateStyleSummary();
    autosave(false);
  }
  function onStyleHex(el) {
    var key = el.dataset.key;
    var hex = normalizeHex(el.value);
    if (!hex) {
      toast('请输入有效的颜色值，例如 #5EEAD4', { type: 'warn', duration: 2600 });
      el.value = String(S.style[key] || '').replace('#', '');
      return;
    }
    S.style[key] = hex;
    S.style = normalizeStyle(S.style);
    saveStyleNow(true);
    rerenderKeepScroll();
  }
  function applyPreset(id) {
    var pr = PRESETS.find(function (x) { return x.id === id; });
    if (!pr) return;
    var old = clone(S.style);
    S.style = normalizeStyle(clone(pr.style));
    saveStyleNow(true);
    rerenderKeepScroll();
    toast('已应用预设「' + pr.name + '」', { type: 'info', duration: 2400, action: { label: '撤销', fn: function () { S.style = old; saveStyleNow(true); rerenderKeepScroll(); } } });
  }
  function resetStyle() {
    if (styleMatches(S.style, normalizeStyle(DEFAULT_STYLE))) { toast('当前已是默认样式', { type: 'info', duration: 1800 }); return; }
    var old = clone(S.style);
    S.style = clone(DEFAULT_STYLE);
    saveStyleNow(true);
    rerenderKeepScroll();
    toast('已恢复默认样式', { type: 'info', duration: 2800, action: { label: '撤销', fn: function () { S.style = old; saveStyleNow(true); rerenderKeepScroll(); } } });
  }
  function saveStyleAndToast() {
    S.style = normalizeStyle(S.style);
    saveStyleNow(false);
  }

  /* ============================================================ RENDER: BURN */
  function guidePanel(icon, title, desc, actions, tone) {
    return '<div class="guide-panel panel' + (tone ? ' guide-' + tone : '') + '"><div class="gp-art"><span class="gp-ring"></span><span class="gp-ico">' + I(icon) + '</span></div><h2>' + title + '</h2><p>' + desc + '</p><div class="gp-actions">' + actions + '</div></div>';
  }
  function estimateBurnTime() {
    var dur = getDuration() || 30000;
    var preset = S.burnOpts.preset || 'medium';
    var factor = preset === 'slow' ? 2.0 : preset === 'fast' ? 0.9 : 1.35;
    return fmtClock(Math.max(10, Math.round((dur / 1000) * factor)) * 1000);
  }
  function styleMiniSummary(st) {
    return FONT_LABELS[st.font] + ' ' + st.fontSize + 'px · ' + POS_LABELS[st.position] + ' · 描边 ' + st.outlineWidth + (st.bgEnabled ? ' · 底框' : '');
  }
  function burnSummaryHtml() {
    var p = S.project;
    if (!p) return '';
    var st = S.style;
    var miniArt = (p.cover === 'kitchen' && S.demo) ? kitchenArtHtml(p, { titlecard: false }) : sceneArtHtml(p, { titlecard: false });
    return '<aside class="burn-summary panel">' +
      '<div class="bs-head"><h3>烧录概览</h3><button type="button" class="link-btn" data-act="go" data-route="style">' + I('palette') + ' 修改样式</button></div>' +
      '<div class="mini-stage stage" data-sub-ref="mini"' + stagePadStyle(p && p.media) + '>' + miniArt + '<div class="stage-sub" data-sub-mode="mini"></div><div class="mini-tag"><i></i> 样式预览</div></div>' +
      '<div class="bs-title">' + esc(p.title) + '</div>' +
      '<div class="bs-rows">' +
        '<div class="bs-row"><span>素材</span><b class="mono" title="' + esc(p.media.name) + '">' + esc(p.media.name) + '</b></div>' +
        '<div class="bs-row"><span>时长</span><b class="mono">' + fmtClock(p.media.durationMs) + '</b></div>' +
        '<div class="bs-row"><span>分辨率</span><b class="mono">' + (p.media.width ? p.media.width + ' × ' + p.media.height : '—') + '</b></div>' +
        '<div class="bs-row"><span>字幕</span><b>' + p.cues.length + ' 条</b></div>' +
        '<div class="bs-row"><span>样式</span><b>' + esc(styleMiniSummary(st)) + '</b></div>' +
        '<div class="bs-row"><span>输出</span><b>MP4 · H.264 + AAC</b></div>' +
      '</div>' +
      '<div class="bs-note">' + I('shield') + ' 本地处理，不上传素材；原始文件不会被修改</div>' +
      '</aside>';
  }
  function burnFormHtml() {
    ensureProjectOpts();
    var o = S.burnOpts;
    var outName = o.outputName || defaultBurnName();
    var crf = clamp(Math.round(Number(o.crf) || 20), 16, 28);
    var preset = ['fast', 'medium', 'slow'].indexOf(o.preset) >= 0 ? o.preset : 'medium';
    var outDir = (S.health && S.health.paths && S.health.paths.videosDir) || (S.demo ? window.WW_DEMO.PATHS.videosDir : '视频目录');
    return '<section class="burn-form panel">' +
      '<div class="panel-head"><div><h3>输出设置</h3><span>烧录不会修改原始文件，结果另存为新文件</span></div><span class="chip mint">' + I('film') + ' FFmpeg 本地转码</span></div>' +
      '<div class="field"><label for="burn-name">输出文件名</label><div class="input-affix"><input id="burn-name" class="input" type="text" maxlength="64" value="' + esc(outName) + '" data-bind="burn-name" placeholder="输入文件名" spellcheck="false"><span class="input-suffix mono">.mp4</span></div></div>' +
      '<div class="field"><label>保存位置</label><div class="path-hint">' + I('folder') + '<span class="mono">' + esc(outDir) + '</span><span class="ph-tag">视频目录</span></div></div>' +
      '<div class="field"><div class="field-head"><label for="burn-crf">画质（CRF）</label><output class="mono field-out" data-val="burn-crf">' + crf + ' · ' + (crf <= 18 ? '高画质' : crf <= 22 ? '均衡' : crf <= 25 ? '较小体积' : '小体积') + '</output></div><input id="burn-crf" class="range" type="range" min="16" max="28" step="1" value="' + crf + '" data-bind="burn-crf" aria-label="CRF 画质" style="--p:' + (((crf - 16) / 12) * 100) + '%"><div class="slider-ends"><span>16 高画质</span><span>20 均衡</span><span>24 小体积</span><span>28 最小</span></div></div>' +
      '<div class="field"><label>编码预设</label><div class="seg seg-wide" role="group" aria-label="编码预设">' + [{ v: 'fast', l: '快速', d: 'fast' }, { v: 'medium', l: '均衡', d: 'medium' }, { v: 'slow', l: '高压缩', d: 'slow' }].map(function (x) { return '<button type="button" class="' + (preset === x.v ? 'is-active' : '') + '" data-act="set-burn-preset" data-preset="' + x.v + '"><b>' + x.l + '</b><small class="mono">' + x.d + '</small></button>'; }).join('') + '</div></div>' +
      '<div class="burn-start-row"><div class="burn-est">' + I('clock') + ' 预计耗时约 <b id="burn-est">' + estimateBurnTime() + '</b> · 输出 H.264 + AAC 的 MP4</div><button type="button" class="btn btn-primary btn-lg btn-burn" data-act="start-burn">' + I('flame') + ' 开始烧录</button></div>' +
      '<div class="burn-tip">' + I('info') + ' 烧录期间可以切到其他页面，任务会在后台继续；关闭应用会中断烧录。</div>' +
      '</section>';
  }
  function burnProgressHtml() {
    var rec = S.jobs.burn;
    if (!rec) return '';
    var job = rec.job || {};
    var pct = Math.round((job.progress || 0) * 100);
    var order = STAGE_ORDER.burn || [];
    var curIdx = order.indexOf(job.stage);
    if (curIdx < 0) curIdx = 0;
    return '<section class="burn-progress-card panel" id="burn-progress">' +
      '<div class="bp-head"><div class="bp-ico">' + I('flame') + '</div><div class="bp-title"><p class="eyebrow">FFMPEG BURN-IN</p><h3>正在烧录字幕</h3><p class="bp-sub" id="burn-msg">' + esc(job.message || '正在准备烧录…') + '</p></div><div class="bp-pct"><b class="mono" id="burn-pct">' + pct + '%</b><span class="mono" id="burn-elapsed">已用时 00:00</span></div></div>' +
      '<div class="job-bar lg"><i id="burn-fill" style="width:' + pct + '%"></i></div>' +
      '<div class="job-steps" id="burn-steps">' + STAGE_STEPS.burn.map(function (st, i) { var on = i < curIdx || job.stage === 'done'; var active = i === curIdx && job.state === 'running'; return '<div class="jstep' + (on ? ' is-done' : '') + (active ? ' is-active' : '') + '"><span class="jstep-dot">' + (on ? I('check') : '<i></i>') + '</span><span>' + st.label + '</span></div>'; }).join('') + '</div>' +
      '<div class="bp-foot"><span class="bp-note">' + I('info') + ' 烧录期间可切换到其他页面，任务会继续运行。</span><button type="button" class="btn btn-secondary" data-act="cancel-job" data-job="burn"' + (rec.cancelling ? ' disabled' : '') + '>' + (rec.cancelling ? '<i class="spinner"></i> 正在取消…' : I('x') + ' 取消烧录') + '</button></div>' +
      '<div class="bp-out"><span>' + I('file') + ' ' + esc((rec.payload && rec.payload.outputName) || 'output') + '.mp4</span><span class="mono">' + esc((S.health && S.health.paths && S.health.paths.videosDir) || window.WW_DEMO.PATHS.videosDir) + '</span></div>' +
      '</section>';
  }
  function burnResultHtml(last) {
    var share = !!(S.health && S.health.capabilities && S.health.capabilities.share);
    return '<section class="burn-result-card panel">' +
      '<div class="br-glow"></div>' +
      '<div class="br-top"><span class="br-ico">' + I('check') + '</span><div><p class="eyebrow">BURN COMPLETE</p><h3>字幕已烧录完成</h3><p class="br-sub">' + esc(last.projectTitle || '项目') + ' 的成片已经保存到视频目录，原始素材未被修改。</p></div></div>' +
      '<div class="br-file"><span class="br-file-ico">' + I('film') + '</span><div class="br-file-main"><b>' + esc(last.fileName || 'output.mp4') + '</b><span class="mono">' + esc(last.outputPath || '') + '</span></div><div class="br-file-meta"><span class="mono">' + fmtBytes(last.sizeBytes || 0) + '</span><span class="chip">CRF ' + (last.crf || 20) + ' · ' + (last.preset || 'medium') + '</span>' + (last.encoderLabel ? '<span class="chip chip-enc">' + esc(last.encoderLabel) + '</span>' : '') + (last.burnMs ? '<span class="chip">' + (last.burnMs / 1000).toFixed(1) + ' s' + (last.speedX ? ' · ' + Number(last.speedX).toFixed(2) + '×' : '') + '</span>' : '') + '</div></div>' +
      '<div class="br-actions"><button type="button" class="btn btn-primary" data-act="open-file" data-path="' + esc(last.outputPath || '') + '">' + I('play') + ' 打开成片</button><button type="button" class="btn btn-secondary" data-act="open-folder" data-path="' + esc(last.outputPath || '') + '">' + I('folder-open') + ' 打开所在文件夹</button>' + (share ? '<button type="button" class="btn btn-secondary" data-act="share-file" data-path="' + esc(last.outputPath || '') + '">' + I('share') + ' 分享</button>' : '') + '<button type="button" class="btn btn-ghost" data-act="burn-again">' + I('refresh') + ' 再烧录一次</button></div>' +
      '<div class="br-note">' + I('info') + ' 如果对样式不满意，可以回到样式页调整后重新烧录；或直接导出字幕文件。</div>' +
      '</section>';
  }
  function renderBurnPage() {
    var view = $('#view');
    if (!view) return;
    var p = S.project;
    var running = !!(S.jobs.burn && S.jobs.burn.status === 'running');
    var errJob = S.jobs.burn && S.jobs.burn.status === 'error' ? S.jobs.burn : null;
    var last = S.lastBurn;
    var head = '<div class="page-head"><div><p class="eyebrow"><span class="eb-line"></span> 烧录 <span class="eb-sep">/</span> BURN</p><h1 class="page-title">把字幕，<span class="grad">烧进画面里</span>。</h1><p class="page-sub">FFmpeg 本地转码，把当前样式直接渲染进视频画面，输出可直接分享的 MP4 成片。</p></div><div class="head-actions"><button type="button" class="btn btn-secondary" data-act="go" data-route="style">' + I('palette') + ' 字幕样式</button><button type="button" class="btn btn-secondary" data-act="go" data-route="studio">' + I('captions') + ' 字幕工作台</button></div></div>';
    var html = '<div class="page burn-page" data-page="burn">' + head;
    if (!p || !p.media) {
      html += guidePanel('flame', '还没有可烧录的项目', '先导入一段视频并识别字幕，再回来把字幕烧进画面。<br>素材与字幕都保存在本机，烧录不会修改原始文件。', '<button type="button" class="btn btn-primary btn-lg" data-act="pick-media">' + I('upload') + ' 导入视频素材</button><button type="button" class="btn btn-secondary btn-lg" data-act="go" data-route="studio">' + I('captions') + ' 打开字幕工作台</button>');
      html += '</div>';
      view.innerHTML = html;
      updateChrome();
      return;
    }
    if (!p.media.hasVideo) {
      html += guidePanel('music', '当前素材仅含音频，无法烧录', '烧录需要把字幕压进视频画面。音频素材可以直接导出 SRT / TXT 等字幕文件，或换一个带视频轨的素材。<br><span class="mono gp-path">' + esc(p.media.name) + '</span>', '<button type="button" class="btn btn-primary btn-lg" data-act="go" data-route="export">' + I('download') + ' 去导出字幕</button><button type="button" class="btn btn-secondary btn-lg" data-act="pick-media">' + I('upload') + ' 更换为视频素材</button>', 'warn');
      html += '</div>';
      view.innerHTML = html;
      updateChrome();
      renderSubtitleOverlay();
      return;
    }
    if (!p.cues.length) {
      html += guidePanel('captions', '还没有字幕可以烧录', '先在工作台识别或添加字幕，再回来把字幕烧进画面。', '<button type="button" class="btn btn-primary btn-lg" data-act="go" data-route="studio">' + I('captions') + ' 去字幕工作台</button><button type="button" class="btn btn-secondary btn-lg" data-act="pick-media">' + I('upload') + ' 更换素材</button>');
      html += '</div>';
      view.innerHTML = html;
      updateChrome();
      return;
    }
    var main;
    if (running) main = burnProgressHtml();
    else if (last && last.projectId === p.id) main = burnResultHtml(last);
    else if (errJob) main = '<section class="burn-error-card panel"><div class="be-top"><span class="be-ico">' + I('alert-triangle') + '</span><div><p class="eyebrow">BURN FAILED</p><h3>烧录没有完成</h3><p class="be-sub">' + esc(errJob.error || '烧录失败，请稍后重试') + '</p></div></div><div class="be-note">' + I('info') + ' 原始素材与草稿未受影响。可以检查磁盘空间与 FFmpeg 状态后重试，或先导出字幕文件。</div><div class="be-actions"><button type="button" class="btn btn-primary" data-act="start-burn">' + I('refresh') + ' 重新烧录</button><button type="button" class="btn btn-secondary" data-act="go" data-route="export">' + I('download') + ' 改为导出字幕</button><button type="button" class="btn btn-ghost" data-act="go" data-route="studio">' + I('captions') + ' 返回工作台</button></div></section>';
    else main = burnFormHtml();
    html += '<div class="burn-grid"><div class="burn-main">' + main + '<div class="burn-tips"><span>' + I('film') + ' 硬字幕已渲染进画面，无需播放器额外加载</span><span>' + I('share') + ' 输出 MP4 可直接分享到社交平台</span><span>' + I('lock') + ' 全程本地处理</span></div></div>' + burnSummaryHtml() + '</div>';
    html += '</div>';
    view.innerHTML = html;
    renderSubtitleOverlay();
    updateChrome();
  }
  function burnAgain() {
    S.lastBurn = null;
    S.jobs.burn = null;
    LS.del('lastBurn');
    renderBurnPage();
  }

  /* ========================================================== RENDER: EXPORT */
  function checkRow(key, title, desc, checked, disabled) {
    return '<button type="button" class="check-row' + (checked ? ' is-checked' : '') + (disabled ? ' is-disabled' : '') + '" role="checkbox" aria-checked="' + (checked ? 'true' : 'false') + '" data-act="toggle-export-opt" data-opt="' + key + '"' + (disabled ? ' aria-disabled="true"' : '') + '><span class="check-box">' + (checked ? I('check') : '') + '</span><span class="check-txt"><b>' + title + '</b><small>' + desc + '</small></span></button>';
  }
  function exportSuccessHtml(last) {
    if (!last || !last.item) return '';
    return '<div class="export-success"><span class="es-ico">' + I('check') + '</span><div class="es-txt"><b>已导出 ' + esc(last.item.fileName) + '</b><span class="mono">' + esc(last.item.path) + '</span></div><button type="button" class="btn btn-sm btn-secondary" data-act="open-folder" data-path="' + esc(last.item.path) + '">' + I('folder-open') + ' 打开文件夹</button></div>';
  }
  function recentExportsHtml() {
    var list = S.exports || [];
    var rows = list.length ? '<div class="re-list">' + list.map(function (e) {
      return '<div class="re-item"><span class="re-badge mono">' + esc(String(e.format || '').toUpperCase()) + '</span><div class="re-main"><b>' + esc(e.fileName) + '</b><span class="mono" title="' + esc(e.path) + '">' + esc(e.path) + '</span></div><span class="re-meta"><span>' + fmtBytes(e.sizeBytes || 0) + '</span><span>' + fmtRelative(e.at) + '</span></span><div class="re-actions"><button type="button" class="icon-btn sm" data-act="open-file" data-path="' + esc(e.path) + '" data-tip="打开文件" aria-label="打开文件">' + I('play') + '</button><button type="button" class="icon-btn sm" data-act="open-folder" data-path="' + esc(e.path) + '" data-tip="打开所在文件夹" aria-label="打开所在文件夹">' + I('folder-open') + '</button></div></div>';
    }).join('') + '</div>' : '<div class="re-empty">' + I('file-text') + '<span>还没有导出记录。选择格式后点击“导出”，文件会保存到本机导出目录。</span></div>';
    return '<section class="recent-exports panel"><div class="panel-head"><div><h3>最近导出</h3><span>最多保留 10 条记录，文件保存在导出目录</span></div></div>' + rows + '</section>';
  }
  function renderExportPage() {
    ensureProjectOpts();
    var view = $('#view');
    if (!view) return;
    var p = S.project;
    var head = '<div class="page-head"><div><p class="eyebrow"><span class="eb-line"></span> 导出 <span class="eb-sep">/</span> EXPORT</p><h1 class="page-title">带走你的<span class="grad">字幕</span>。</h1><p class="page-sub">五种格式，本地生成；SRT 适合剪辑软件，TXT 适合文案整理，ASS 保留完整样式。</p></div><div class="head-actions"><button type="button" class="btn btn-secondary" data-act="go" data-route="studio">' + I('captions') + ' 返回字幕工作台</button></div></div>';
    var html = '<div class="page export-page" data-page="export">' + head;
    if (!p || !p.cues.length) {
      html += guidePanel('download', '还没有可以导出的字幕', '先在字幕工作台识别或添加字幕，再回来选择 SRT、VTT、ASS、TXT 或 LRC 格式导出。', '<button type="button" class="btn btn-primary btn-lg" data-act="go" data-route="studio">' + I('captions') + ' 去字幕工作台</button><button type="button" class="btn btn-secondary btn-lg" data-act="pick-media">' + I('upload') + ' 导入素材</button>');
      html += '</div>';
      view.innerHTML = html;
      updateChrome();
      return;
    }
    var fmt = currentExportFormat();
    var opts = S.exportOpts;
    var text = buildExportText(fmt, p.cues, S.style, opts);
    var baseName = sanitizeName(opts.outputName || defaultExportBase()) || defaultExportBase();
    var fileName = baseName + '.' + fmt;
    var liveBytes = new Blob([text]).size;
    var exporting = !!(S.jobs.export && S.jobs.export.status === 'running');
    var outDir = (S.health && S.health.paths && S.health.paths.exportsDir) || (S.demo ? window.WW_DEMO.PATHS.exportsDir : '导出目录');
    var fmtCards = FORMATS.map(function (f) {
      var on = f.id === fmt;
      return '<button type="button" class="fmt-card' + (on ? ' is-active' : '') + '" data-act="set-format" data-format="' + f.id + '" aria-pressed="' + (on ? 'true' : 'false') + '"><span class="fc-top"><span class="fc-ext mono">.' + f.id + '</span>' + (on ? '<span class="fc-check">' + I('check') + '</span>' : '') + '</span><span class="fc-name">' + f.name + ' <small>' + f.label + '</small></span><span class="fc-desc">' + f.desc + '</span></button>';
    }).join('');
    html += '<div class="export-grid">' +
      '<div class="export-left">' +
        '<section class="fmt-panel panel"><div class="panel-head"><div><h3>选择格式</h3><span>本地实时生成预览，导出时由本机服务写入文件</span></div><span class="chip">' + p.cues.length + ' 条字幕</span></div><div class="fmt-grid">' + fmtCards + '</div></section>' +
        '<section class="export-opts panel"><div class="panel-head"><div><h3>导出选项</h3><span>选项随项目记住，下次打开保持不变</span></div></div>' +
          '<div class="field"><label for="exp-name">文件名称</label><div class="input-affix"><input id="exp-name" class="input" type="text" maxlength="64" value="' + esc(baseName) + '" data-bind="export-name" placeholder="输入文件名" spellcheck="false"><span class="input-suffix mono">.' + fmt + '</span></div></div>' +
          '<div class="field"><label for="exp-title">字幕标题 <span class="field-hint">用于 VTT 备注、ASS 标题与 LRC 标签</span></label><input id="exp-title" class="input" type="text" maxlength="80" value="' + esc(opts.title || p.title) + '" data-bind="export-title" placeholder="字幕标题" spellcheck="false"></div>' +
          '<div class="check-list">' +
            checkRow('includeTimestamps', 'TXT 包含时间戳', '在每行纯文本前加上 [mm:ss] 时间标记；仅对 TXT 生效', !!opts.includeTimestamps, fmt !== 'txt') +
            checkRow('includeSpeakers', '标注说话人', '在字幕文本前加上说话人前缀（如 S1: ），五种格式均生效', !!opts.includeSpeakers, false) +
          '</div>' +
          '<div class="export-actions"><button type="button" class="btn btn-primary btn-lg" data-act="start-export"' + (exporting ? ' disabled' : '') + '>' + (exporting ? '<i class="spinner"></i> 正在导出…' : I('download') + ' 导出 ' + fmt.toUpperCase() + ' 文件') + '</button><button type="button" class="btn btn-secondary btn-lg" data-act="copy-text">' + I('copy') + ' 复制纯文本</button></div>' +
          '<div class="export-hint">' + I('folder') + ' 导出位置：<span class="mono">' + esc(outDir) + '</span></div>' +
        '</section>' +
        recentExportsHtml() +
      '</div>' +
      '<aside class="export-right">' +
        '<div class="preview-panel panel">' +
          '<div class="pv-head"><div class="pv-file"><span class="pv-dot"></span><b class="mono" id="pv-filename">' + esc(fileName) + '</b><span class="chip">' + fmt.toUpperCase() + '</span></div><div class="pv-actions"><button type="button" class="icon-btn sm" data-act="copy-text" data-tip="复制预览内容" aria-label="复制预览内容">' + I('copy') + '</button></div></div>' +
          '<div class="pv-meta"><span id="pv-count">' + p.cues.length + ' 条字幕</span><span class="meta-sep">·</span><span id="pv-lines">' + text.split('\n').length + ' 行</span><span class="meta-sep">·</span><span id="pv-size">' + fmtBytes(liveBytes) + '</span><span class="pv-live"><i></i> 本地实时生成</span></div>' +
          '<pre class="pv-code mono" id="export-preview" tabindex="0" aria-label="导出内容预览">' + previewHtmlFor(fmt, text) + '</pre>' +
          '<div class="pv-foot"><span>' + I('lock') + ' 预览在本机生成，不会上传</span><span class="mono">UTF-8 · ' + esc(fmt.toUpperCase()) + '</span></div>' +
        '</div>' +
        exportSuccessHtml(S.lastExport) +
      '</aside>' +
    '</div>';
    html += '</div>';
    view.innerHTML = html;
    updateChrome();
  }
  function updateExportPreviewLive() {
    if (S.route !== 'export' || !S.project) return;
    var fmt = currentExportFormat();
    var text = currentExportText();
    var pre = $('#export-preview');
    if (pre) pre.innerHTML = previewHtmlFor(fmt, text);
    var baseName = sanitizeName(S.exportOpts.outputName || defaultExportBase()) || defaultExportBase();
    var fn = $('#pv-filename');
    if (fn) fn.textContent = baseName + '.' + fmt;
    var lines = $('#pv-lines'), size = $('#pv-size');
    if (lines) lines.textContent = text.split('\n').length + ' 行';
    if (size) size.textContent = fmtBytes(new Blob([text]).size);
  }

  /* ========================================================== RENDER: MODELS */
  function modelsLoadingHtml() {
    return '<div class="models-skeleton"><div class="sk-line wide"></div><div class="sk-grid"><div class="sk-card"></div><div class="sk-card"></div><div class="sk-card"></div></div></div>';
  }
  function modelCardHtml(m) {
    var defId = effectiveDefaultId();
    var isDef = defId === m.id && isModelReady(m);
    var pct = Math.round((m.progress || 0) * 100);
    var state = m.state || (m.downloaded ? 'ready' : 'missing');
    var langs = (m.languages || []).map(function (l) { return '<span class="lang-chip">' + esc(LANG_SHORT[l] || l) + '</span>'; }).join('');
    var tags = (m.tags || []).map(function (t, i) { return '<span class="mc-tag' + (i === 0 ? ' is-main' : '') + '">' + esc(t) + '</span>'; }).join('');
    var stateArea = '';
    if (state === 'ready') {
      stateArea = '<div class="mc-ready-row"><span class="state-chip is-ready">' + I('check') + ' 已下载</span><div class="mc-actions">' + (isDef ? '<span class="mc-default-chip">' + I('check') + ' 当前默认</span>' : '<button type="button" class="btn btn-sm btn-secondary" data-act="set-default-model" data-id="' + esc(m.id) + '">设为默认</button>') + '<button type="button" class="btn btn-ghost btn-sm mc-del-btn" data-act="remove-model" data-id="' + esc(m.id) + '" aria-label="删除已下载的模型">' + I('trash') + ' 删除模型</button></div></div>';
    } else if (state === 'downloading' || state === 'verifying') {
      stateArea = '<div class="mc-dl"><div class="mc-dl-top"><span>' + (state === 'verifying' ? I('shield') + ' 正在校验完整性…' : I('download') + ' 正在下载 ' + pct + '%') + '</span><button type="button" class="link-btn" data-act="cancel-model" data-id="' + esc(m.id) + '">取消</button></div><div class="job-bar"><i style="width:' + pct + '%"></i></div><div class="mc-dl-sub">' + (state === 'verifying' ? '校验 SHA-256，确保文件完整可用' : fmtBytes(m.sizeBytes * (m.progress || 0)) + ' / ' + fmtBytes(m.sizeBytes) + ' · 完成后自动校验') + '</div></div>';
    } else if (state === 'error') {
      stateArea = '<div class="mc-err">' + I('alert-triangle') + '<span>' + esc(m.error || '下载失败，请检查网络连接后重试') + '</span></div><div class="mc-actions"><button type="button" class="btn btn-primary btn-sm" data-act="download-model" data-id="' + esc(m.id) + '">' + I('refresh') + ' 重试下载</button><button type="button" class="btn btn-ghost btn-sm" data-act="cancel-model" data-id="' + esc(m.id) + '">忽略</button></div>';
    } else {
      stateArea = '<button type="button" class="btn btn-primary mc-dl-btn" data-act="download-model" data-id="' + esc(m.id) + '">' + I('download') + ' 下载模型<span class="mc-dl-size mono">' + fmtBytes(m.sizeBytes) + '</span></button>';
    }
    return '<article class="model-card panel' + (isDef ? ' is-default' : '') + ' state-' + esc(state) + '">' +
      '<div class="mc-top"><span class="mc-ico">' + I(modelIcon(m)) + '</span><div class="mc-tags">' + tags + '</div>' + (isDef ? '<span class="mc-default-badge">' + I('check') + ' 默认</span>' : '') + '</div>' +
      '<h3 class="mc-name">' + esc(m.name) + '</h3>' +
      '<div class="mc-sub">' + esc(m.subtitle || '') + '</div>' +
      '<p class="mc-desc">' + esc(m.description || '') + '</p>' +
      '<div class="mc-langs">' + langs + '</div>' +
      '<div class="mc-meta"><span>' + I('storage') + '<span class="mc-meta-text">' + fmtBytes(m.sizeBytes) + '</span></span><span>' + I('link') + '<span class="mc-meta-text">来源 ' + esc(m.source || 'hf-mirror.com') + '</span></span></div>' +
      '<div class="mc-state">' + stateArea + '</div>' +
      '</article>';
  }
  function downloadManagerHtml() {
    var active = (S.models || []).filter(function (m) { return m.state === 'downloading' || m.state === 'verifying'; });
    if (!active.length) {
      return '<div class="dl-manager panel is-idle"><div class="dlm-left"><span class="dlm-ico">' + I('download') + '</span><div><b>下载管理</b><span>当前没有进行中的下载 · 默认源 hf-mirror.com，失败自动回退 huggingface.co</span></div></div><span class="dlm-idle">' + I('check-circle') + ' 状态已同步</span></div>';
    }
    return '<div class="dl-manager panel"><div class="dlm-left"><span class="dlm-ico is-active">' + I('download') + '</span><div><b>下载管理 <span class="dlm-count">' + active.length + ' 个进行中</span></b><span>关闭页面不会中断下载，可在模型卡片中取消</span></div></div><div class="dlm-rows">' + active.map(function (m) {
      var pct = Math.round((m.progress || 0) * 100);
      return '<div class="dlm-row"><div class="dlm-row-top"><span class="dlm-name">' + esc(m.name) + '<small>' + (m.state === 'verifying' ? '正在校验完整性' : '正在下载') + '</small></span><span class="mono dlm-pct">' + pct + '%</span><button type="button" class="link-btn" data-act="cancel-model" data-id="' + esc(m.id) + '">取消</button></div><div class="job-bar sm"><i style="width:' + pct + '%"></i></div></div>';
    }).join('') + '</div></div>';
  }
  function renderModelsPage() {
    var view = $('#view');
    if (!view) return;
    var ready = readyModels();
    var def = effectiveDefaultModel();
    var q = S.qwen || { ready: false, name: 'Qwen3.5-0.8B', bundled: true, sizeBytes: 792000000, description: '本地错别字与标点修正，随安装包内置。' };
    var used = usedModelsBytes();
    var ms = modelSpaceInfo();
    var free = ms.free != null ? ms.free : 0;
    var modelDir = ms.dir;
    var low = ms.low;
    var totalSize = (S.models || []).reduce(function (a, m) { return a + m.sizeBytes; }, 0) || 1;
    var segs = (S.models || []).map(function (m) {
      return '<i class="' + (isModelReady(m) ? 'is-on' : '') + '" style="flex:' + Math.max(1, m.sizeBytes) + ' 1 0" title="' + esc(m.name) + ' · ' + fmtBytes(m.sizeBytes) + '"></i>';
    }).join('');
    var modelCards = (S.models || []).length ? S.models.map(modelCardHtml).join('') : '';
    var errBanner = S.modelsError ? '<div class="models-error">' + I('alert-triangle') + '<div><b>获取模型状态失败</b><span>' + esc(S.modelsError) + '</span></div><button type="button" class="btn btn-sm btn-secondary" data-act="refresh-models">' + I('refresh') + ' 重试</button></div>' : '';
    var spaceBanner = low ? '<div class="space-banner' + (ms.free != null && ms.free < STORAGE_CRITICAL_BYTES ? ' is-critical' : '') + '" role="status">' +
        '<span class="sb-ico">' + I('alert-triangle') + '</span>' +
        '<div class="sb-txt"><b>模型目录所在磁盘' + (ms.drive ? '（' + esc(ms.drive) + '）' : '') + '可用空间偏低</b><span>' + esc(modelWarningText()) + '</span></div>' +
        '<div class="sb-actions"><button type="button" class="btn btn-sm btn-amber" data-act="change-model-dir">' + I('folder-open') + ' 更改模型目录</button><button type="button" class="btn btn-sm btn-ghost" data-act="go" data-route="settings">存储设置</button></div>' +
      '</div>' : '';
    var scFreeTxt = free ? fmtBytes(free) : '—';
    var scPath = '<div class="sc-path"><span class="scp-ico">' + I('folder') + '</span><div class="scp-main"><span>模型目录' + (low ? ' · 空间偏低' : '') + '</span><b class="mono" title="' + esc(modelDir) + '">' + esc(modelDir || '—') + '</b></div><button type="button" class="link-btn" data-act="change-model-dir">' + I('pencil') + ' 更改</button></div>';
    var scStorage = '<div class="storage-card panel' + (low ? ' is-low' : '') + '"><div class="sc-head"><span class="sc-ico">' + I('storage') + '</span><div><b>存储空间</b><span>识别模型占用与所在磁盘可用空间</span></div>' + (low ? '<span class="sbadge is-low">' + I('alert-triangle') + ' 空间偏低</span>' : '') + '</div><div class="sc-bar">' + (segs || '<i></i>') + '</div><div class="sc-stats"><div><span>已下载</span><b>' + ready.length + ' / ' + ((S.models || []).length || 3) + '</b></div><div><span>模型占用</span><b class="mono">' + fmtBytes(used) + '</b></div><div><span>' + (ms.drive ? esc(ms.drive) + ' 可用' : '可用空间') + '</span><b class="mono' + (low ? ' is-low' : '') + '">' + scFreeTxt + '</b></div></div>' + scPath + '<div class="sc-note">' + I('info') + ' 删除模型可释放空间，不影响项目与字幕；Qwen 内置占用 ' + fmtBytes(q.sizeBytes || 792000000) + ' 随包提供。' + (low ? ' 建议尽快更改模型目录到空间充足的磁盘。' : '') + '</div></div>';
    view.innerHTML =
      '<div class="page models-page" data-page="models">' +
        '<div class="page-head">' +
          '<div><p class="eyebrow"><span class="eb-line"></span> 模型中心 <span class="eb-sep">/</span> MODELS</p><h1 class="page-title">模型都在本机，<span class="grad">数据不出门</span>。</h1><p class="page-sub">识别模型按需下载，下载一次即可离线使用；Qwen 校对模型随安装包内置，无需额外下载。网络只用于下载模型本身。</p></div>' +
          '<div class="head-actions"><button type="button" class="btn btn-secondary" data-act="refresh-models">' + I('refresh') + ' 刷新状态</button></div>' +
        '</div>' +
        spaceBanner +
        '<div class="model-overview">' +
          '<div class="qwen-hero panel"><div class="qh-glow"></div><div class="qh-left"><span class="qh-ico">' + I('sparkles') + '</span><div class="qh-main"><div class="qh-kicker">QWEN · 本地校对引擎</div><h2>' + esc(q.name || 'Qwen3.5-0.8B') + ' <span class="chip amber">随安装包内置</span></h2><p>' + esc(q.description || '本地错别字与标点修正，随安装包内置，无需下载。') + '</p><div class="qh-tags"><span>' + I('cpu') + ' 本地 CPU 推理</span><span>' + I('lock') + ' 文本不出设备</span><span>' + I('storage') + ' 约 ' + fmtBytes(q.sizeBytes || 792000000) + '（内置）</span><span>' + I('zap') + ' 无额外下载</span></div></div></div><div class="qh-right"><div class="qh-status ' + (q.ready ? 'is-ok' : 'is-off') + '"><span class="qh-ring">' + I(q.ready ? 'check' : 'alert-triangle') + '</span><b>' + (q.ready ? '已就绪' : '当前不可用') + '</b><small>' + (q.ready ? '无需下载 · 可直接校对' : '当前设备暂不支持') + '</small></div></div></div>' +
          scStorage +
        '</div>' +
        downloadManagerHtml() +
        errBanner +
        '<div class="section-head models-section-head"><div><h2>语音识别模型</h2><span class="section-sub">按需下载 · 支持断点续传与完整性校验 · 下载后可完全离线使用</span></div><span class="models-hint">' + I('shield') + ' 模型文件保存在本机，不会上传任何音频</span></div>' +
        (modelCards ? '<div class="model-grid">' + modelCards + '</div>' : modelsLoadingHtml()) +
        '<div class="models-note"><div class="mn-item"><span class="mn-ico">' + I('download') + '</span><div><b>下载与校验</b><span>模型默认从 hf-mirror.com 下载，失败自动回退 huggingface.co；下载完成后校验 SHA-256，校验通过才可使用。</span></div></div><div class="mn-item"><span class="mn-ico">' + I('cpu') + '</span><div><b>识别引擎</b><span>sherpa-onnx + ONNX Runtime 本机推理，支持 SenseVoice / Paraformer / Whisper 三种识别模型，按素材语言自由切换。</span></div></div><div class="mn-item"><span class="mn-ico amber">' + I('sparkles') + '</span><div><b>Qwen 校对</b><span>Qwen3.5-0.8B 随安装包内置，只修正错别字、标点与明显口误，不改变原意与时间轴。</span></div></div></div>' +
      '</div>';
    updateChrome();
  }

  /* ======================================================== RENDER: SETTINGS */
  function pathRow(label, path) {
    if (!path) return '';
    return '<div class="path-row"><div class="pr-label"><span>' + label + '</span><span class="mono pr-path" title="' + esc(path) + '">' + esc(path) + '</span></div><button type="button" class="icon-btn sm" data-act="copy-path" data-path="' + esc(path) + '" data-tip="复制路径" aria-label="复制' + label + '">' + I('copy') + '</button></div>';
  }
  function shortcutRows() {
    var rows = [
      [{ k: 'Space', l: '播放 / 暂停' }],
      [{ k: '←', l: '后退 1 秒' }, { k: '→', l: '前进 1 秒' }],
      [{ k: '↑', l: '上一条字幕' }, { k: '↓', l: '下一条字幕' }],
      [{ k: 'Enter', l: '编辑选中字幕' }],
      [{ k: 'S', l: '在播放头处拆分' }],
      [{ k: 'M', l: '与下一条合并' }],
      [{ k: 'Delete', l: '删除选中字幕' }],
      [{ k: 'Ctrl / ⌘ + Z', l: '撤销字幕修改' }],
      [{ k: 'Ctrl / ⌘ + Y', l: '重做字幕修改' }],
      [{ k: 'Esc', l: '关闭弹层 / 退出输入' }]
    ];
    return rows.map(function (row) {
      var keysHtml = function (k) {
        return '<span class="kbd-keys">' + k.split(' / ').map(function (part) { return part.split(' + ').map(function (x) { return '<kbd>' + esc(x) + '</kbd>'; }).join('<span class="kbd-plus">+</span>'); }).join('<span class="kbd-or">/</span>') + '</span>';
      };
      if (row.length > 1) {
        return '<div class="kbd-row is-pair">' + row.map(function (it) { return '<div class="kbd-pair"><span class="kbd-label">' + it.l + '</span>' + keysHtml(it.k) + '</div>'; }).join('') + '</div>';
      }
      return '<div class="kbd-row"><span class="kbd-label">' + row[0].l + '</span>' + keysHtml(row[0].k) + '</div>';
    }).join('');
  }
  function storagePathRows() {
    var paths = (S.health && S.health.paths) || (S.demo ? window.WW_DEMO.PATHS : {});
    var st = currentStorage();
    var src = st ? {
      dataDir: st.dataDir || paths.dataDir, modelsDir: st.modelsDir || paths.modelsDir,
      mediaDir: st.mediaDir || paths.mediaDir, exportsDir: st.exportsDir || paths.exportsDir, videosDir: st.videosDir || paths.videosDir
    } : paths;
    return (src.dataDir ? pathRow('应用数据 / 配置', src.dataDir) : '') +
      (src.modelsDir ? pathRow('模型目录', src.modelsDir) : '') +
      (src.mediaDir ? pathRow('录音目录', src.mediaDir) : '') +
      (src.exportsDir ? pathRow('导出目录', src.exportsDir) : '') +
      (src.videosDir ? pathRow('视频目录', src.videosDir) : '') +
      (!src.dataDir && !src.modelsDir ? '<div class="set-empty">' + I('info') + ' <span>当前未获取到路径信息（演示模式下为模拟路径）</span></div>' : '');
  }
  function storageFixedHtml(st) {
    var dataDir = (st && st.dataDir) || (S.health && S.health.paths && S.health.paths.dataDir) || '';
    return '<div class="storage-fixed">' +
      '<div class="sf-item"><span class="sf-ico">' + I('lock') + '</span><div class="sf-main"><b>应用数据 / 配置 <span class="sbadge is-locked">不可改</span></b><span class="mono sf-path" title="' + esc(dataDir || '%LOCALAPPDATA%\\WeiweiSub') + '">' + esc(dataDir || '%LOCALAPPDATA%\\WeiweiSub') + '</span><small>settings.json、日志、WebView2 profile 与缓存；体积小，随应用固定（保证升级 / 卸载安全）。</small></div></div>' +
      '<div class="sf-item"><span class="sf-ico">' + I('cube') + '</span><div class="sf-main"><b>安装目录与内置组件 <span class="sbadge is-locked">不可改</span></b><span class="mono sf-path">安装时选择（默认 %LOCALAPPDATA%\\Programs\\WeiweiSub）</span><small>WeiweiSub.exe、web、FFmpeg、sherpa-onnx / ONNX Runtime 与内置 Qwen；随安装位置固定。</small></div></div>' +
      '</div>';
  }
  function storageRowHtml(t, st) {
    var key = t.key;
    var path = st[key] || '';
    var defPath = st[key + 'Default'] || '';
    var custom = st[key + 'Custom'] != null ? !!st[key + 'Custom'] : (normCmpPath(path) !== normCmpPath(defPath));
    var free = st.freeBytes && st.freeBytes[key] != null ? Number(st.freeBytes[key]) : null;
    var total = st.totalBytes && st.totalBytes[key] != null ? Number(st.totalBytes[key]) : null;
    var usage = st.usageBytes && st.usageBytes[t.usageKey] != null ? Number(st.usageBytes[t.usageKey]) : null;
    var threshold = Number(st.lowSpaceThresholdBytes) || STORAGE_DEFAULT_THRESHOLD;
    var warnObj = (st.warnings || []).find(function (w) { return w.target === key; }) || null;
    var low = !!warnObj || (free != null && free < threshold);
    var locked = !!(st.locked && st.locked[key]);
    var drive = driveOf(path);
    var freeTxt = free != null ? ((drive ? drive + ' ' : '') + '可用 ' + fmtBytes(free)) : '可用空间未知';
    var usageTxt = usage != null ? fmtBytes(usage) : '—';
    var pct = (free != null && total) ? Math.max(0, Math.min(100, Math.round((total - free) / total * 100))) : null;
    var meter = pct != null ? '<span class="srow-meter" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' : '';
    return '<div class="srow' + (low ? ' is-low' : '') + (custom ? ' is-custom' : '') + (locked ? ' is-locked' : '') + '" data-storage-row="' + key + '">' +
      '<span class="srow-ico' + (low ? ' is-low' : '') + '">' + I(t.icon) + '</span>' +
      '<div class="srow-main">' +
        '<div class="srow-top"><span class="srow-label">' + esc(t.label) + '</span>' +
          '<span class="sbadge ' + (custom ? 'is-custom' : 'is-default') + '">' + (custom ? '自定义' : '默认') + '</span>' +
          (low ? '<span class="sbadge is-low">' + I('alert-triangle') + ' 空间不足</span>' : '') +
          (locked ? '<span class="sbadge is-locked">' + I('lock') + ' 已锁定</span>' : '') +
        '</div>' +
        '<div class="srow-path mono" title="' + esc(path) + '"><span class="srow-path-txt">' + esc(path) + '</span><button type="button" class="srow-copy" data-act="copy-path" data-path="' + esc(path) + '" data-tip="复制路径" aria-label="复制路径">' + I('copy') + '</button></div>' +
        '<div class="srow-meta"><span class="srow-desc">' + esc(t.desc) + '</span><span class="srow-dot"></span><span class="srow-free' + (low ? ' is-low' : '') + '">' + I('storage') + ' ' + esc(freeTxt) + '</span><span class="srow-dot"></span><span class="srow-usage">目录占用 ' + esc(usageTxt) + '</span></div>' +
        meter +
      '</div>' +
      '<div class="srow-actions">' +
        (locked ? '<span class="srow-locked-note">' + I('lock') + ' 由启动参数锁定</span>' :
          '<button type="button" class="btn btn-sm btn-secondary" data-act="storage-change" data-key="' + key + '"' + (S.storageBusy ? ' disabled' : '') + '>' + I('folder-open') + ' 更改位置</button>' +
          (custom ? '<button type="button" class="btn btn-sm btn-ghost" data-act="storage-restore" data-key="' + key + '"' + (S.storageBusy ? ' disabled' : '') + '>恢复默认</button>' : '')) +
      '</div>' +
    '</div>';
  }
  function storageManagerHtml() {
    var can = canCustomPaths();
    var android = S.health && S.health.platform === 'android';
    var chipTxt = can ? 'Windows · 可自定义' : (android ? 'Android · 系统管理' : '只读');
    var head = '<div class="storage-head"><div class="set-head"><span class="set-ico">' + I('storage') + '</span><div><h3>存储与路径</h3><span>大体积数据放哪里，由你决定；应用配置与安装目录保持固定</span></div></div><div class="storage-head-r"><span class="chip' + (can ? '' : ' amber') + '">' + esc(chipTxt) + '</span>' + (can ? '<button type="button" class="btn btn-sm btn-secondary" data-act="refresh-storage"' + (S.storageBusy ? ' disabled' : '') + '>' + I('refresh') + ' 重新检查</button>' : '') + '</div></div>';
    if (!can) {
      var note = android ? 'Android 由系统管理：模型在应用私有目录，导出 / 视频在 Downloads/WeiweiSub、Movies/WeiweiSub；请在系统设置中管理存储。' : '当前后端暂不支持更改存储位置（需要 WeiweiSub 1.1+）；以下是当前使用的路径。';
      return '<section class="set-card storage-manager panel" id="storage-manager">' + head +
        '<div class="readonly-note">' + I('info') + '<span>' + esc(note) + '</span></div>' +
        '<div class="path-list readonly-paths">' + storagePathRows() + '</div>' + storageFixedHtml(null) + '</section>';
    }
    if (S.settingsError && !S.storageSettings) {
      return '<section class="set-card storage-manager panel" id="storage-manager">' + head +
        '<div class="storage-error" role="alert">' + I('alert-triangle') + '<div><b>无法读取存储设置</b><span>' + esc(S.settingsError) + '。当前仅展示运行环境中的路径，暂时无法更改位置。</span></div><button type="button" class="btn btn-sm btn-primary" data-act="retry-storage-settings">' + I('refresh') + ' 重试</button></div>' +
        '<div class="path-list readonly-paths">' + storagePathRows() + '</div>' + storageFixedHtml(null) + '</section>';
    }
    if (!S.storageSettings || !currentStorage()) {
      return '<section class="set-card storage-manager panel" id="storage-manager">' + head +
        '<div class="storage-loading" aria-label="正在读取存储设置"><div class="sk-row"><i></i><span></span></div><div class="sk-row"><i></i><span></span></div><div class="sk-row"><i></i><span></span></div><div class="sk-row"><i></i><span></span></div></div>' +
        '<div class="storage-foot-note">' + I('info') + ' 正在读取存储位置与磁盘空间…</div></section>';
    }
    var st = currentStorage();
    var info = storageAlertInfo();
    var successHtml = '';
    if (S.lastStorageResult && !info) {
      var r = S.lastStorageResult;
      successHtml = '<div class="storage-success" role="status"><span class="ss-ico">' + I('check') + '</span><div class="ss-txt"><b>' + esc(r.message) + '</b><span>新任务将写入新位置' + (r.remappedExports ? '；已同步更新 ' + r.remappedExports + ' 条最近导出的路径' : '') + '。</span></div><button type="button" class="icon-btn sm ss-x" data-act="dismiss-storage-result" aria-label="关闭提示">' + I('x') + '</button></div>';
    }
    var alertHtml = info ? '<div class="space-alert' + (info.critical ? ' is-critical' : '') + '" role="status">' +
        '<span class="sa-ico">' + I('alert-triangle') + '</span>' +
        '<div class="sa-main"><div class="sa-title"><b>' + esc(info.drives.join('、')) + ' 磁盘空间偏低</b><span class="sa-free">' + esc(info.drives.join('、')) + ' 可用 ' + fmtBytes(info.minFree) + '</span><span class="sa-dot"></span><span>建议值 ≥ ' + fmtBytes(info.threshold) + '</span></div>' +
        '<p>' + esc(info.targets.map(targetLabel).join('、')) + '当前位于 ' + esc(info.drives.join('、')) + '，剩余空间不足。' + (info.rootUsable ? '建议迁移到系统推荐位置 <b class="mono">' + esc(info.root) + '</b>。' : '未检测到空间充足的推荐磁盘，请手动更改位置。') + '</p></div>' +
        '<div class="sa-actions">' +
          (info.canMigrateAll ? '<button type="button" class="btn btn-primary btn-sm" data-act="storage-migrate-all"' + (S.storageBusy ? ' disabled' : '') + '>' + I('storage') + ' 迁移到推荐位置</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-act="storage-advice">查看建议</button>' +
        '</div>' +
      '</div>' : '';
    var rows = STORAGE_TARGETS.map(function (t) { return storageRowHtml(t, st); }).join('');
    return '<section class="set-card storage-manager panel' + (info ? ' has-alert' : '') + '" id="storage-manager">' + head + successHtml + alertHtml +
      '<div class="storage-rows">' + rows + '</div>' + storageFixedHtml(st) +
      '<div class="storage-foot-note">' + I('info') + '<span>仅以上四个大体积目录可更改；路径须为绝对路径；更改立即生效，迁移期间请保持应用开启。<button type="button" class="link-btn" data-act="storage-manual">' + I('pencil') + ' 手动输入路径</button></span></div>' +
      '</section>';
  }
  function renderSettingsPage() {
    var view = $('#view');
    if (!view) return;
    var h = S.health || {};
    var paths = h.paths || (S.demo ? window.WW_DEMO.PATHS : {});
    var q = S.qwen || { ready: false, name: 'Qwen3.5-0.8B', bundled: true, sizeBytes: 792000000 };
    var def = effectiveDefaultModel();
    var platformName = h.platform === 'android' ? 'Android' : h.platform === 'windows' ? 'Windows' : (h.platform || '本机');
    var ready = readyModels();
    var modeName = S.demo ? (S.backendDown ? '演示模式（未连接本机服务）' : '演示模式') : '本机服务';
    var modelSel = def
      ? '<button type="button" class="sel-trigger" data-act="open-default-model-select" aria-haspopup="menu"><span class="sel-ico">' + I(modelIcon(def)) + '</span><span class="sel-main"><b>' + esc(def.name) + '</b><small>' + esc(def.subtitle || '') + '</small></span>' + I('chevron-down', 'sel-chev') + '</button>'
      : '<div class="set-empty">' + I('alert-circle') + ' <span>尚未下载识别模型</span><button type="button" class="link-btn" data-act="go" data-route="models">去模型中心下载</button></div>';
    var licenses = [
      { n: 'sherpa-onnx', l: 'Apache-2.0', d: '本地语音识别推理框架（VAD + 离线 ASR 管线）', i: 'audio-lines' },
      { n: 'ONNX Runtime', l: 'MIT', d: '跨平台神经网络推理引擎', i: 'cpu' },
      { n: 'Qwen3.5-0.8B', l: 'Apache-2.0', d: '本地错别字与标点校对模型（ONNX Runtime GenAI）', i: 'sparkles' },
      { n: 'FFmpeg', l: 'LGPL-2.1+ / GPL（以随包构建为准）', d: '音视频解码、音频抽取与字幕烧录', i: 'film' },
      { n: 'Silero VAD', l: 'MIT', d: '语音活动检测，用于切分语音片段', i: 'activity' },
      { n: 'WebView2 / Android WebView', l: 'Microsoft / Google 条款', d: '界面宿主与渲染引擎', i: 'layers' }
    ];
    var licenseRows = licenses.map(function (x) {
      return '<div class="lic-row"><span class="lic-ico">' + I(x.i === 'activity' ? 'audio-lines' : x.i) + '</span><div class="lic-main"><b>' + x.n + '</b><span>' + x.d + '</span></div><span class="lic-tag mono">' + x.l + '</span></div>';
    }).join('');
    view.innerHTML =
      '<div class="page settings-page" data-page="settings">' +
        '<div class="page-head"><div><p class="eyebrow"><span class="eb-line"></span> 设置 <span class="eb-sep">/</span> SETTINGS</p><h1 class="page-title">把工作台，调成<span class="grad">顺手的样子</span>。</h1><p class="page-sub">应用信息、模型与存储、快捷键和本地数据都在这里。所有设置仅保存在本机；大体积目录可更改位置并迁移。</p></div><div class="head-actions"><span class="pill-soft">' + I('lock') + ' 数据仅保存在本机</span></div></div>' +
        storageManagerHtml() +
        '<div class="settings-grid">' +
          '<div class="settings-col">' +
            '<section class="set-card panel"><div class="set-head"><span class="set-ico">' + I('cube') + '</span><div><h3>应用信息</h3><span>当前运行的应用与平台</span></div></div>' +
              '<div class="app-id"><img src="assets/logo-mark.svg" alt="" width="46" height="46"><div><b>WeiweiSub</b><span>把声音，变成字幕。</span></div><span class="ver-chip mono">v' + esc(h.version || '1.0.0') + '</span></div>' +
              '<div class="kv-list">' +
                '<div class="kv"><span>应用版本</span><b class="mono">' + esc(h.version || '1.0.0') + '</b></div>' +
                '<div class="kv"><span>运行平台</span><b>' + esc(platformName) + '<small class="kv-note">' + (h.platform === 'windows' ? 'WebView2 宿主' : h.platform === 'android' ? 'Android WebView 宿主' : '本机服务') + '</small></b></div>' +
                '<div class="kv"><span>运行模式</span><b>' + esc(modeName) + (S.demo ? '' : '<small class="kv-note">127.0.0.1 随机端口</small>') + '</b></div>' +
                '<div class="kv"><span>界面主题</span><b>午夜墨色 · Midnight Ink<small class="kv-note">仅深色</small></b></div>' +
                '<div class="kv"><span>FFmpeg</span><b>' + (h.ffmpeg && h.ffmpeg.available ? '可用' + (h.ffmpeg.version ? ' · ' + esc(shortFfVersion(h.ffmpeg.version)) : '') : '不可用') + '</b></div>' +
                '<div class="kv"><span>录音能力</span><b>' + (h.capabilities && h.capabilities.record ? '支持' : '当前平台不支持') + '</b></div>' +
              '</div>' +
            '</section>' +
            '<section class="set-card panel"><div class="set-head"><span class="set-ico amber">' + I('sparkles') + '</span><div><h3>模型与 AI</h3><span>识别模型与本地校对引擎</span></div><button type="button" class="link-btn" data-act="go" data-route="models">模型中心 ' + I('chevron-right') + '</button></div>' +
              '<div class="set-field"><label>默认识别模型</label>' + modelSel + '<span class="set-hint">' + (ready.length ? '共 ' + ready.length + ' 个识别模型已下载；切换后新任务将使用该默认值。' : '还没有已下载的识别模型，请先前往模型中心。') + '</span></div>' +
              '<div class="qwen-row"><span class="qwen-ico sm">' + I('sparkles') + '</span><div class="qr-main"><b>' + esc(q.name || 'Qwen3.5-0.8B') + ' <span class="chip amber">随安装包内置</span></b><span>' + (q.ready ? '本地校对已就绪 · 仅在点击“AI 校对”时运行 · 文本不出设备' : '当前设备暂不支持 Qwen 校对；识别与烧录不受影响') + '</span></div><span class="state-chip ' + (q.ready ? 'is-ready' : 'is-off') + '">' + (q.ready ? '已就绪' : '不可用') + '</span></div>' +
            '</section>' +
            '<section class="set-card panel"><div class="set-head"><span class="set-ico danger">' + I('trash') + '</span><div><h3>数据与隐私</h3><span>本地数据与重置</span></div></div>' +
              '<p class="set-p">项目草稿、字幕样式、导出记录与偏好设置只保存在本机浏览器存储（localStorage）中；WeiweiSub 不接账号、不做云端同步、不上传任何素材或字幕。</p>' +
              '<div class="privacy-points"><span>' + I('shield') + ' 素材与字幕全程本机处理</span><span>' + I('lock') + ' 仅模型下载会访问网络</span><span>' + I('file-text') + ' 导出的文件保存在本机目录</span></div>' +
              '<div class="danger-zone"><div><b>清除本地数据</b><span>删除项目草稿、样式、导出记录与偏好设置；不会删除已下载的模型、已导出的文件，也不会更改上面的存储位置设置。' + (S.demo ? ' 演示模式下会恢复初始演示项目与默认存储位置。' : '') + '</span></div><button type="button" class="btn btn-danger-soft" data-act="reset-data">' + I('trash') + ' 清除本地数据</button></div>' +
            '</section>' +
          '</div>' +
          '<div class="settings-col">' +
            '<section class="set-card panel"><div class="set-head"><span class="set-ico">' + I('keyboard') + '</span><div><h3>键盘快捷键</h3><span>工作台内的快捷操作</span></div><span class="chip">Studio</span></div>' +
              '<div class="kbd-list">' + shortcutRows() + '</div>' +
              '<div class="set-note">' + I('info') + ' 在文本输入框中，空格与方向键用于文本编辑；Ctrl / ⌘ + Z、Y 仍作用于字幕级撤销与重做。</div>' +
            '</section>' +
            '<section class="set-card panel"><div class="set-head"><span class="set-ico">' + I('palette') + '</span><div><h3>界面主题</h3><span>午夜墨色 · Midnight Ink</span></div><span class="chip">仅深色</span></div>' +
              '<div class="theme-preview"><div class="tp-main"><span class="tp-aurora"></span><span class="tp-title">把声音，变成字幕。</span><span class="tp-line"></span><span class="tp-line short"></span><span class="tp-sub">字幕工作台</span></div><div class="tp-side"><i></i><i></i><i></i><i></i></div></div>' +
              '<div class="theme-swatches"><span><i style="background:#07090D"></i><b>午夜墨</b><small>#07090D</small></span><span><i style="background:#11151E"></i><b>面板</b><small>#11151E</small></span><span><i style="background:#5EEAD4"></i><b>薄荷</b><small>#5EEAD4</small></span><span><i style="background:#7C8CFF"></i><b>长春花</b><small>#7C8CFF</small></span><span><i style="background:#FFB86B"></i><b>琥珀</b><small>#FFB86B</small></span></div>' +
              '<div class="set-note">' + I('lock') + ' WeiweiSub 仅提供深色主题：为暗光环境与长时间剪辑设计；琥珀色保留给 AI 校对与提示。当前不支持切换浅色。</div>' +
            '</section>' +
          '</div>' +
        '</div>' +
        '<section class="set-card panel licenses"><div class="set-head"><span class="set-ico">' + I('file-text') + '</span><div><h3>关于与开源许可</h3><span>WeiweiSub 建立在以下开源项目之上</span></div><span class="chip">v' + esc(h.version || '1.0.0') + '</span></div><div class="lic-grid">' + licenseRows + '</div><div class="set-note">' + I('info') + ' 完整许可文本与第三方声明随安装包附带。WeiweiSub 为本地离线工具，不提供云服务，也不含任何第三方统计或广告 SDK。</div></section>' +
        '<div class="settings-foot"><img src="assets/logo-mark.svg" alt="" width="20" height="20"><span>WeiweiSub · 把声音，变成字幕。</span><span class="sf-dot"></span><span>本地离线运行</span><span class="sf-dot"></span><span class="mono">v' + esc(h.version || '1.0.0') + '</span></div>' +
      '</div>';
    updateChrome();
  }

  /* =============================================================== ROUTING */
  var ROUTE_LIST = ['home', 'studio', 'style', 'burn', 'export', 'models', 'settings'];
  function parseRoute() {
    var h = (location.hash || '').replace(/^#\/?/, '').split('?')[0].split('/')[0].trim();
    return ROUTE_LIST.indexOf(h) >= 0 ? h : 'home';
  }
  function navigate(route) {
    if (ROUTE_LIST.indexOf(route) < 0) route = 'home';
    closeMenu(); closeDrawer();
    if (parseRoute() === route) {
      if (S.route !== route) { S.route = route; renderView({ resetScroll: true }); }
      return;
    }
    location.hash = '#/' + route;
  }
  function rerenderKeepScroll() {
    var view = $('#view');
    if (!view) return;
    var st = view.scrollTop;
    renderView();
    view.scrollTop = st;
  }
  function renderView(opts) {
    opts = opts || {};
    var view = $('#view');
    if (!view) return;
    var prevScroll = view.scrollTop;
    if (S.route !== 'studio') cleanupStudio();
    if (S.route === 'home') renderHome();
    else if (S.route === 'studio') { if (S.project && S.project.media) renderStudio(); else renderStudioEmpty(); }
    else if (S.route === 'style') renderStylePage();
    else if (S.route === 'burn') renderBurnPage();
    else if (S.route === 'export') renderExportPage();
    else if (S.route === 'models') renderModelsPage();
    else if (S.route === 'settings') renderSettingsPage();
    else { renderHome(); }
    if (opts.keepScroll) view.scrollTop = prevScroll; else view.scrollTop = 0;
    updateChrome();
    renderBanner();
    renderOffline();
    setRangeFills();
    if ((S.route === 'settings' || S.route === 'home' || S.route === 'models') && canCustomPaths() && !S.settingsLoaded && !S.settingsError && !S.settingsLoading) {
      loadStorageSettings({ silent: true }).then(function (r) {
        if (r && (S.route === 'settings' || S.route === 'home' || S.route === 'models')) rerenderKeepScroll();
      });
    }
  }

  /* =============================================================== ACTIONS */
  function handleAction(act, el, e) {
    var d = el.dataset || {};
    switch (act) {
      case 'go': {
        var r = d.route || 'home';
        closeMenu();
        navigate(r);
        break;
      }
      case 'open-drawer': openDrawer(); break;
      case 'close-drawer': closeDrawer(); break;
      case 'pick-media': pickMedia(); break;
      case 'record-start': startRecording(); break;
      case 'record-stop': stopRecording(false); break;
      case 'record-cancel': stopRecording(true); break;
      case 'open-project': closeMenu(); switchProject(d.id); break;
      case 'project-menu': openProjectMenu(el, d.id); break;
      case 'rename-project': openRenameModal(S.project ? S.project.id : null); break;
      case 'rename-save': saveRename(d.id); break;
      case 'open-model-select': openModelSelect(el); break;
      case 'open-language-select': openLanguageSelect(el); break;
      case 'open-default-model-select': openDefaultModelMenu(el); break;
      case 'start-transcribe': {
        if (S.jobs.transcribe && S.jobs.transcribe.status === 'running') { openJobModal('transcribe'); break; }
        var p = S.project;
        if (!p || !p.media) { toast('请先导入一段音视频', { type: 'warn' }); break; }
        if (!readyModels().length) { startTranscribe(); break; }
        if (p.cues.length) {
          openConfirm({
            title: '重新识别字幕？', icon: 'refresh', confirmText: '重新识别',
            message: '将使用当前识别模型重新转写，现有 ' + p.cues.length + ' 条字幕及其 AI 标记会被新结果替换。识别完成后仍可撤销恢复。',
            onConfirm: function () { startTranscribe(); }
          });
        } else startTranscribe();
        break;
      }
      case 'queue-transcribe': {
        S.autoTranscribe = { modelId: d.id, projectId: S.project ? S.project.id : null };
        toast('已排队：模型下载完成后自动开始识别', { type: 'info', duration: 2800 });
        renderTranscribeBar();
        break;
      }
      case 'download-model': startModelDownload(d.id, { auto: d.auto === '1' }); break;
      case 'cancel-model': cancelModelDownload(d.id); break;
      case 'remove-model': removeModel(d.id); break;
      case 'set-default-model': setDefaultModel(d.id); break;
      case 'refresh-models': refreshModelsManual(); break;
      case 'view-job': if (S.jobs[d.job]) openJobModal(d.job); break;
      case 'cancel-job': cancelJob(d.job); break;
      case 'close-job-modal': closeModal(); break;
      case 'retry-job': {
        var type = d.job;
        closeModal();
        setTimeout(function () {
          if (type === 'transcribe') startTranscribe();
          else if (type === 'correct') startCorrect();
        }, 220);
        break;
      }
      case 'select-cue': selectCue(d.cueId, { seek: true }); break;
      case 'add-cue': addCue(); break;
      case 'delete-cue': deleteSelectedCue(); break;
      case 'split-cue': splitSelectedCue(); break;
      case 'merge-cue': mergeSelectedCue(); break;
      case 'nudge': nudgeCue(d.edge, Number(d.delta) || 0); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'ai-correct': {
        if (S.jobs.correct && S.jobs.correct.status === 'running') { openJobModal('correct'); break; }
        startCorrect();
        break;
      }
      case 'open-review': openReviewModal(); break;
      case 'review-filter': S.reviewFilter = d.filter || 'changed'; rerenderReviewModal(); break;
      case 'close-review': closeModal(); break;
      case 'discard-review': discardReview(); break;
      case 'apply-review': applyReview(); break;
      case 'undo-ai': undoAI(); break;
      case 'toggle-play': togglePlay(); break;
      case 'prev-cue': selectAdjacentCue(-1); break;
      case 'next-cue': selectAdjacentCue(1); break;
      case 'toggle-mute': toggleMute(); break;
      case 'reload-preview': renderStudio(); break;
      case 'apply-preset': applyPreset(d.preset); break;
      case 'set-style': {
        var key = d.key, val = d.value;
        if (key === 'shadow') val = Number(val);
        S.style[key] = val;
        S.style = normalizeStyle(S.style);
        saveStyleNow(true);
        rerenderKeepScroll();
        break;
      }
      case 'set-style-color': {
        S.style[d.key] = d.color;
        S.style = normalizeStyle(S.style);
        saveStyleNow(true);
        rerenderKeepScroll();
        break;
      }
      case 'toggle-style': {
        S.style[d.key] = !S.style[d.key];
        S.style = normalizeStyle(S.style);
        saveStyleNow(true);
        rerenderKeepScroll();
        break;
      }
      case 'reset-style': resetStyle(); break;
      case 'save-style': saveStyleAndToast(); break;
      case 'set-burn-preset': {
        S.burnOpts.preset = d.preset;
        LS.set('burnOpts', S.burnOpts);
        rerenderKeepScroll();
        break;
      }
      case 'start-burn': startBurn(); break;
      case 'burn-again': burnAgain(); break;
      case 'start-export': startExport(); break;
      case 'set-format': {
        S.exportOpts.format = d.format;
        S.exportOpts.projectId = S.project ? S.project.id : null;
        LS.set('exportOpts', S.exportOpts);
        S.lastExport = null;
        rerenderKeepScroll();
        break;
      }
      case 'toggle-export-opt': {
        var opt = d.opt;
        if (opt === 'includeTimestamps' && currentExportFormat() !== 'txt') {
          toast('时间戳选项仅对 TXT 格式生效，请先切换到 TXT', { type: 'info', duration: 2800 });
          break;
        }
        S.exportOpts[opt] = !S.exportOpts[opt];
        LS.set('exportOpts', S.exportOpts);
        rerenderKeepScroll();
        break;
      }
      case 'copy-text': copyPreviewText(); break;
      case 'copy-path': copyPath(d.path); break;
      case 'open-file': openPath(d.path, 'file'); break;
      case 'open-folder': openFolderOf(d.path); break;
      case 'share-file': sharePath(d.path); break;
      case 'reset-data': resetLocalData(); break;
      case 'retry-connect': retryConnect(); break;
      case 'show-offline': showOfflineScreen(); break;
      case 'offline-retry': retryConnect(); break;
      case 'offline-demo': continueDemo(); break;
      case 'toast-close': dismissToast(d.toast); break;
      case 'toast-action': {
        var fn = toastActions[d.toast];
        dismissToast(d.toast);
        if (fn) { try { fn(); } catch (err) { toast('操作失败', { type: 'error' }); } }
        break;
      }
      case 'dismiss-space-notice': dismissStorageNotice(); break;
      case 'storage-change': startChangeLocation(d.key); break;
      case 'storage-restore': openRestoreDefaultConfirm(d.key); break;
      case 'storage-migrate-all': openMigrateAllConfirm(); break;
      case 'storage-advice': openStorageAdviceModal(); break;
      case 'storage-manual': {
        var w0 = storageWarnings()[0];
        openManualPathPicker((w0 && w0.target) || 'modelsDir', { allowSwitch: true });
        break;
      }
      case 'storage-flow-close': closeStorageFlow(); break;
      case 'storage-flow-submit': submitStorageFlow(); break;
      case 'storage-toggle-migrate': toggleStorageMigrate(); break;
      case 'picker-close': closePickerFlow(); break;
      case 'picker-confirm': pickerConfirm(); break;
      case 'picker-preset': pickerPresetSelect(d.path); break;
      case 'picker-key': pickerKeySwitch(d.key); break;
      case 'change-model-dir': openModelDirFlow(); break;
      case 'space-error-change': closeModal(); setTimeout(function () { openModelDirFlow(); }, 180); break;
      case 'refresh-storage': refreshStorageManual(); break;
      case 'retry-storage-settings': retryStorageSettings(); break;
      case 'dismiss-storage-result': dismissStorageResult(); break;
      case 'close-modal': closeModal(); break;
      case 'confirm-yes': {
        var cb = S.confirmAction;
        S.confirmAction = null;
        closeModal();
        if (cb) { try { cb(); } catch (err) { toast('操作失败', { type: 'error' }); } }
        break;
      }
      default: break;
    }
  }
  function handleInput(el) {
    var bind = el.dataset.bind;
    if (bind === 'cue-text') { onCueTextInput(el); return; }
    if (bind === 'style-range') { onStyleRangeInput(el); return; }
    if (bind === 'style-sample') { S.styleSample = el.value; renderSubtitleOverlay(); return; }
    if (bind === 'burn-crf') {
      S.burnOpts.crf = clamp(Math.round(Number(el.value) || 20), 16, 28);
      LS.set('burnOpts', S.burnOpts);
      var out = document.querySelector('[data-val="burn-crf"]');
      if (out) out.textContent = S.burnOpts.crf + ' · ' + (S.burnOpts.crf <= 18 ? '高画质' : S.burnOpts.crf <= 22 ? '均衡' : S.burnOpts.crf <= 25 ? '较小体积' : '小体积');
      var est = $('#burn-est'); if (est) est.textContent = estimateBurnTime();
      setRangeFill(el);
      return;
    }
    if (bind === 'burn-name') { S.burnOpts.outputName = el.value; LS.set('burnOpts', S.burnOpts); return; }
    if (bind === 'export-name') { S.exportOpts.outputName = el.value; LS.set('exportOpts', S.exportOpts); updateExportPreviewLive(); return; }
    if (bind === 'export-title') { S.exportOpts.title = el.value; LS.set('exportOpts', S.exportOpts); updateExportPreviewLive(); return; }
    if (bind === 'seek') { seekTo(Number(el.value)); setRangeFill(el); return; }
    if (bind === 'volume') { setVolume(Number(el.value) / 100); setRangeFill(el); return; }
  }
  function handleChange(el) {
    var bind = el.dataset.bind;
    if (bind === 'cue-time') {
      var edge = el.dataset.edge;
      var cue = selectedCue();
      if (!cue) return;
      var ms = parseTimeInput(el.value);
      if (ms == null) {
        toast('时间格式无效，请输入如 00:12.40', { type: 'warn', duration: 2600 });
        el.value = fmtCueTime(cue[edge]);
        return;
      }
      setCueTime(edge, ms);
      var after = selectedCue();
      if (after && after[edge] !== ms) toast('已按相邻字幕边界校正为 ' + fmtCueTime(after[edge]), { type: 'info', duration: 2400 });
      return;
    }
    if (bind === 'style-hex') { onStyleHex(el); return; }
    if (bind === 'seek') { S.seekDragging = false; updateTransport(); return; }
  }

  /* =============================================================== KEYBOARD */
  function isTypingEl(el) {
    if (!el || !el.tagName) return false;
    return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
  }
  function onGlobalKeydown(e) {
    if (e.key === 'Escape') {
      if (menuState.open) return;
      if (modalIsOpen()) {
        if (S.modalDismissible) { e.preventDefault(); closeModal(); }
        return;
      }
      if (S.drawerOpen) { e.preventDefault(); closeDrawer(); return; }
      if (isTypingEl(document.activeElement)) { try { document.activeElement.blur(); } catch (err) {} }
      return;
    }
    if (modalIsOpen() && e.key === 'Enter' && document.activeElement && document.activeElement.id === 'picker-path-input') {
      e.preventDefault();
      pickerConfirm();
      return;
    }
    if (S.offline || modalIsOpen()) return;
    var mod = e.ctrlKey || e.metaKey;
    var target = e.target;
    if (mod && (e.key === 'z' || e.key === 'Z')) {
      if (S.route !== 'studio' || !S.project) return;
      if (isTypingEl(target) && target.id !== 'cue-text') return;
      e.preventDefault();
      if (e.shiftKey) redo(true); else undo(true);
      return;
    }
    if (mod && (e.key === 'y' || e.key === 'Y')) {
      if (S.route !== 'studio' || !S.project) return;
      if (isTypingEl(target) && target.id !== 'cue-text') return;
      e.preventDefault();
      redo(true);
      return;
    }
    if (isTypingEl(target)) return;
    if (S.route !== 'studio' || !S.project) return;
    var row = target.closest && target.closest('.cue-row');
    if (row && e.key === 'Enter') {
      e.preventDefault();
      selectCue(row.dataset.cueId, { seek: true });
      focusCueEditor(true);
      return;
    }
    var interactive = target.closest && target.closest('button, a, [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="tab"]');
    if (interactive) return;
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekTo(Math.max(0, S.currentTime - 1000));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekTo(Math.min(getDuration(), S.currentTime + 1000));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectAdjacentCue(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectAdjacentCue(1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      focusNextCueEditor();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelectedCue();
    } else if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      splitSelectedCue();
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      mergeSelectedCue();
    }
  }

  /* ========================================================= GLOBAL EVENTS */
  function initTitlebar() {
    var tb = $('#titlebar');
    if (!tb) return;
    tb.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (e.target.closest && e.target.closest('button, a, input, .win-controls')) return;
      if (window.__weiwei && typeof window.__weiwei.win === 'function') {
        try { window.__weiwei.win('drag'); } catch (err) {}
      }
    });
    tb.addEventListener('dblclick', function (e) {
      if (e.target.closest && e.target.closest('button, a, input, .win-controls')) return;
      winAction('toggleMaximize');
    });
    $$('.win-btn').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        winAction(b.dataset.win);
      });
    });
  }
  function initGlobalEvents() {
    document.addEventListener('click', function (e) {
      var closeLink = e.target.closest && e.target.closest('[data-drawer-close]');
      if (closeLink) closeDrawer();
      var el = e.target.closest && e.target.closest('[data-act]');
      if (!el) return;
      if (el.disabled) return;
      e.preventDefault();
      try { handleAction(el.dataset.act, el, e); }
      catch (err) { console.error(err); toast((err && err.message) || '操作失败', { type: 'error' }); }
      if (e.detail > 0) {
        var b = el.closest('button');
        if (b && !modalIsOpen()) { try { b.blur(); } catch (err2) {} }
      }
    });
    document.addEventListener('input', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-bind]') : null;
      if (!el) return;
      try { handleInput(el); } catch (err) { console.error(err); }
    });
    document.addEventListener('change', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-bind]') : null;
      if (!el) return;
      try { handleChange(el); } catch (err) { console.error(err); }
    });
    document.addEventListener('keydown', onGlobalKeydown);
    window.addEventListener('hashchange', function () {
      if (!S.booted) return;
      var r = parseRoute();
      if (r === S.route) return;
      if (modalIsOpen()) closeModal();
      closeMenu(); closeDrawer();
      S.route = r;
      renderView({ resetScroll: true });
    });
    document.addEventListener('contextmenu', function (e) {
      var row = e.target.closest && e.target.closest('.cue-row');
      if (!row || S.route !== 'studio' || !S.project || modalIsOpen()) return;
      e.preventDefault();
      var id = row.dataset.cueId;
      if (S.project.selectedId !== id) selectCue(id, { seek: false });
      var cue = selectedCue();
      if (!cue) return;
      var cues = currentCues();
      var idx = cues.indexOf(cue);
      showMenu({
        x: e.clientX, y: e.clientY, width: 224,
        items: [
          { value: 'play', label: '从此处播放', icon: 'play' },
          { value: 'edit', label: '编辑文本', icon: 'pencil' },
          { sep: true },
          { value: 'split', label: '在播放头处拆分', icon: 'split', disabled: cue.end - cue.start < 500, meta: 'S' },
          { value: 'merge', label: '与下一条合并', icon: 'merge', disabled: idx >= cues.length - 1, meta: 'M' },
          { value: 'copy', label: '复制字幕文本', icon: 'copy' },
          { sep: true },
          { value: 'delete', label: '删除字幕', icon: 'trash', danger: true, meta: 'Del' }
        ],
        onPick: function (v) {
          if (v === 'play') { selectCue(id, { seek: true }); if (!S.playing) togglePlay(); }
          else if (v === 'edit') { selectCue(id, { seek: true }); focusCueEditor(true); }
          else if (v === 'split') splitSelectedCue();
          else if (v === 'merge') mergeSelectedCue();
          else if (v === 'copy') { copyRaw(cue.text || '').then(function (ok) { toast(ok ? '已复制字幕文本' : '复制失败', { type: ok ? 'success' : 'error', duration: 2200 }); }); }
          else if (v === 'delete') deleteSelectedCue();
        }
      });
    }, false);
    document.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.id === 'seek-range') S.seekDragging = true;
    }, true);
    window.addEventListener('pointerup', function () {
      if (S.seekDragging) { S.seekDragging = false; updateTransport(); }
    });
    window.addEventListener('resize', debounce(function () {
      if (S.booted && (S.route === 'studio' || S.route === 'style' || S.route === 'burn')) renderSubtitleOverlay();
    }, 120));
    window.addEventListener('beforeunload', function () {
      if (S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; try { persistProjectNow(); } catch (e) {} }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && S.saveTimer) { clearTimeout(S.saveTimer); S.saveTimer = null; S.saveState = 'saved'; try { persistProjectNow(); updateSaveIndicator(); } catch (e) {} }
    });
  }

  /* ============================================================= BOOT / INIT */
  function restorePending() {
    if (S.demo) return;
    var p = LS.get('pending', null);
    if (!p) return;
    if (p.transcribe && p.transcribe.jobId && findProject(p.transcribe.projectId)) {
      var r = { status: 'running', jobId: p.transcribe.jobId, projectId: p.transcribe.projectId, modelId: p.transcribe.modelId || '', language: p.transcribe.language || 'auto', job: p.transcribe.job || { state: 'running', stage: 'extract', progress: 0, message: '正在恢复识别任务…' }, startedAt: p.transcribe.startedAt || Date.now(), cancelling: false };
      S.jobs.transcribe = r;
      pollTranscribe(r);
    } else if (p.transcribe) clearPending('transcribe');
    if (p.correct && p.correct.jobId && findProject(p.correct.projectId)) {
      var r2 = { status: 'running', jobId: p.correct.jobId, projectId: p.correct.projectId, job: p.correct.job || { state: 'running', stage: 'prepare', progress: 0, message: '正在恢复校对任务…' }, startedAt: p.correct.startedAt || Date.now(), cancelling: false };
      S.jobs.correct = r2;
      pollCorrect(r2);
    } else if (p.correct) clearPending('correct');
    if (p.burn && p.burn.jobId) {
      var r3 = { status: 'running', jobId: p.burn.jobId, projectId: p.burn.projectId, projectTitle: p.burn.projectTitle || '', job: p.burn.job || { state: 'running', stage: 'prepare', progress: 0, message: '正在恢复烧录任务…' }, startedAt: p.burn.startedAt || Date.now(), cancelling: false, payload: { outputName: p.burn.outputName || 'output', crf: 20, preset: 'medium', media: '' } };
      S.jobs.burn = r3;
      pollBurn(r3);
    } else if (p.burn) clearPending('burn');
    if (p.export && p.export.jobId) {
      var r4 = { status: 'running', jobId: p.export.jobId, projectId: p.export.projectId, format: p.export.format || 'srt', job: p.export.job || { state: 'running', stage: 'export', progress: 0, message: '正在恢复导出任务…' }, startedAt: p.export.startedAt || Date.now() };
      S.jobs.export = r4;
      pollExport(r4, {});
    } else if (p.export) clearPending('export');
  }
  function finishBoot() {
    S.booted = true;
    document.body.classList.remove('is-booting');
    document.documentElement.classList.remove('no-js');
    document.body.classList.toggle('is-demo', S.demo);
    document.body.classList.toggle('is-fallback', !!S.backendDown);
    var plat = (S.health && S.health.platform) || (window.__WEIWEI_BOOT__ && window.__WEIWEI_BOOT__.platform) || 'windows';
    document.body.classList.toggle('platform-android', plat === 'android');
    document.body.classList.toggle('platform-windows', plat !== 'android');
    S.route = parseRoute();
    if (S.project) {
      S.project = normalizeProject(S.project);
      if (!S.project.selectedId && S.project.cues[0]) S.project.selectedId = S.project.cues[0].id;
      S.style = normalizeStyle(S.project.style || S.style);
      if (S.currentTime == null) { var sc = selectedCue(); S.currentTime = sc ? sc.start : 0; }
    }
    renderView({ resetScroll: true });
    updateChrome();
    if (S.route === 'studio' && S.jobs.transcribe && S.jobs.transcribe.status === 'running') openJobModal('transcribe');
    else if (S.route === 'studio' && S.jobs.correct && S.jobs.correct.status === 'running') openJobModal('correct');
  }
  async function boot() {
    applyHostHints();
    var q = new URLSearchParams(location.search);
    S.emptySeed = q.get('empty') === '1';
    S.demoFailOnce = q.get('demoFail') === '1';
    S.demoLowSpace = q.get('demoLowSpace') === '1';
    var demoParam = q.get('demo') === '1';
    var offlineParam = q.get('offline') === '1';
    S.route = parseRoute();
    if (!location.hash) { try { history.replaceState(null, '', location.pathname + location.search + '#/home'); } catch (e) { location.hash = '#/home'; } }
    if (offlineParam) {
      S.demo = true; S.demoExplicit = false; S.autoDemo = false; S.backendDown = true; S.offline = true;
      S.offlineErr = '尚未连接本机服务（离线预览）';
      NS = 'weiwei.demo.v1.';
      window.WEIWEI_DEMO = true;
      initDemo();
      loadPersistent();
      await loadStorageSettings({ silent: true });
      finishBoot();
      return;
    }
    if (demoParam) {
      S.demo = true; S.demoExplicit = true; S.autoDemo = false; S.backendDown = false;
      NS = 'weiwei.demo.v1.';
      window.WEIWEI_DEMO = true;
      initDemo();
      loadPersistent();
      await loadStorageSettings({ silent: true });
      finishBoot();
      return;
    }
    try {
      var h = await healthFetch();
      S.health = h || {};
      S.demo = false; S.demoExplicit = false; S.autoDemo = false; S.backendDown = false;
      window.WEIWEI_DEMO = false;
      NS = 'weiwei.v1.';
      initModeRealData();
      loadPersistent();
      S.health = h || {};
      S.qwen = h.qwen || S.qwen || null;
      try {
        var md = await api('/api/models');
        S.models = (md.models || []).map(normalizeModel);
        S.qwen = md.qwen || S.qwen;
        S.storage = md.storage || null;
        S.modelsLoaded = true; S.modelsError = '';
        updateModelPrevStates();
      } catch (me) {
        S.modelsLoaded = true;
        S.modelsError = (me && me.message) || '获取模型列表失败';
      }
      if (canCustomPaths()) await loadStorageSettings({ silent: true });
      restorePending();
      finishBoot();
    } catch (err) {
      S.demo = true; S.demoExplicit = false; S.autoDemo = true; S.backendDown = true;
      S.backendErr = (err && err.message) || '无法连接本机服务';
      NS = 'weiwei.demo.v1.';
      window.WEIWEI_DEMO = true;
      initDemo();
      loadPersistent();
      await loadStorageSettings({ silent: true });
      finishBoot();
    }
  }
  function initModeRealData() {
    S.models = []; S.modelsLoaded = false; S.modelsError = ''; S.qwen = null; S.storage = null;
    S.settingsLoaded = false; S.settingsLoading = false; S.settingsError = ''; S.settingsPromise = null;
    S.storageSettings = null; S.storageFlow = null; S.pickerFlow = null; S.lastStorageResult = null;
    S.storageBusy = false; S.pickingFolder = false;
    S.jobs = { transcribe: null, correct: null, burn: null, export: null };
    S.lastBurn = null; S.lastExport = null; S.pendingReview = null; S.lastAI = null; S.autoTranscribe = null;
    DEMO = null;
  }
  function init() {
    initTooltips();
    initTitlebar();
    initGlobalEvents();
    boot().catch(function (err) {
      console.error(err);
      document.body.classList.remove('is-booting');
      var view = $('#view');
      if (view) view.innerHTML = '<div class="guide-panel panel" style="margin:40px auto;max-width:560px"><div class="gp-art"><span class="gp-ico">' + I('alert-triangle') + '</span></div><h2>界面初始化失败</h2><p>' + esc((err && err.message) || '未知错误') + '</p><div class="gp-actions"><button type="button" class="btn btn-primary" onclick="location.reload()">重新载入</button></div></div>';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
