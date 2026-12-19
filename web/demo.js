/*
 * WeiweiSub · 演示数据（demo.js）
 * 仅在演示模式下使用：?demo=1，或 /api/health 不可达时自动回退。
 * 所有数据均为本地模拟，不发起任何外部网络请求。
 */
(function () {
  'use strict';

  var VERSION = '1.1.0';

  var PATHS = {
    dataDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub',
    modelsDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub\\models',
    mediaDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub\\media',
    exportsDir: 'C:\\Users\\weiwei\\Documents\\WeiweiSub',
    videosDir: 'C:\\Users\\weiwei\\Videos\\WeiweiSub'
  };

  var HEALTH = {
    ok: true,
    app: 'WeiweiSub',
    version: VERSION,
    platform: 'windows',
    capabilities: { asr: true, qwen: true, ffmpeg: true, record: true, share: false, customPaths: true },
    ffmpeg: { available: true, version: '7.1' },
    qwen: { ready: true, name: 'Qwen3.5-0.8B', bundled: true, sizeBytes: 792000000 },
    paths: PATHS,
    defaultModelId: 'sensevoice'
  };

  /* 存储路径演示数据：C: 可用约 4.8 GB（低于 8 GiB 建议值），推荐迁移到 D:\WeiweiSub。
   * ?demoLowSpace=1 时把 C: 可用压到约 0.3 GB，用于演示 insufficient_space 错误。 */
  var STORAGE_DEFAULTS = {
    dataDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub',
    modelsDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub\\models',
    mediaDir: 'C:\\Users\\weiwei\\AppData\\Local\\WeiweiSub\\media',
    exportsDir: 'C:\\Users\\weiwei\\Documents\\WeiweiSub',
    videosDir: 'C:\\Users\\weiwei\\Videos\\WeiweiSub'
  };
  var STORAGE_SUGGESTED = {
    root: 'D:\\WeiweiSub',
    modelsDir: 'D:\\WeiweiSub\\models',
    mediaDir: 'D:\\WeiweiSub\\recordings',
    exportsDir: 'D:\\WeiweiSub\\exports',
    videosDir: 'D:\\WeiweiSub\\videos'
  };
  var LOW_SPACE_THRESHOLD_BYTES = 8589934592;
  function makeDrives(low) {
    return {
      'C:': { totalBytes: 128849018880, freeBytes: low ? 320000000 : 5154000000 },
      'D:': { totalBytes: 549755813888, freeBytes: 459500000000 },
      'E:': { totalBytes: 137438953472, freeBytes: 103000000000 }
    };
  }

  var STYLES = {
    classic: {
      font: 'sans', fontSize: 46, bold: true,
      textColor: '#FFFFFF', outlineColor: '#0B0D12', outlineWidth: 4,
      shadow: 1, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.55,
      position: 'bottom', marginV: 56, align: 'center', maxWidth: 84, lineHeight: 1.25
    },
    gold: {
      font: 'serif', fontSize: 46, bold: true,
      textColor: '#F6E7C8', outlineColor: '#1A1206', outlineWidth: 3,
      shadow: 2, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.6,
      position: 'bottom', marginV: 64, align: 'center', maxWidth: 80, lineHeight: 1.3
    },
    lime: {
      font: 'round', fontSize: 48, bold: true,
      textColor: '#EAFFF5', outlineColor: '#0C3B32', outlineWidth: 3,
      shadow: 0, bgEnabled: false, bgColor: '#052A24', bgOpacity: 0.5,
      position: 'bottom', marginV: 60, align: 'center', maxWidth: 84, lineHeight: 1.28
    },
    box: {
      font: 'sans', fontSize: 42, bold: false,
      textColor: '#F7F8FA', outlineColor: '#000000', outlineWidth: 0,
      shadow: 0, bgEnabled: true, bgColor: '#05070B', bgOpacity: 0.72,
      position: 'bottom', marginV: 46, align: 'center', maxWidth: 82, lineHeight: 1.35
    },
    title: {
      font: 'sans', fontSize: 62, bold: true,
      textColor: '#FFF3E2', outlineColor: '#1A1206', outlineWidth: 2,
      shadow: 1, bgEnabled: false, bgColor: '#000000', bgOpacity: 0.5,
      position: 'top', marginV: 48, align: 'center', maxWidth: 86, lineHeight: 1.2
    }
  };

  function cue(id, start, end, text, speaker, aiChanged) {
    var c = { id: id, start: start, end: end, text: text, speaker: speaker || 'S1' };
    if (aiChanged) c.aiChanged = true;
    return c;
  }

  /* 城市漫游 · 第 12 期 —— 演示主项目（约 10 条中文字幕；含 3 处典型 ASR 错别字，供 Qwen 校对演示） */
  var CITY_CUES = [
    cue('c1', 800, 4200, '晚上好，欢迎来到《城市漫游》第十二期。'),
    cue('c2', 5000, 9300, '今天我们不赶路，只在夜色里慢慢走一走。'),
    cue('c3', 10400, 15200, '从地铁口出来，风里有一点烤栗子的甜香。'),
    cue('c4', 16400, 20800, '街角的旧书店还亮着灯，老板正在收十书架。'),
    cue('c5', 22000, 26400, '再往前走，是一家开了二十年的面馆。'),
    cue('c6', 27600, 32600, '热气从门口涌出来，把玻璃窗蒙成一片雾。'),
    cue('c7', 33800, 38400, '我点了一碗阳春面，坐在靠窗的位置。'),
    cue('c8', 39600, 44800, '隔壁桌的两位老人，正聊着年青时在这里工作的日子。'),
    cue('c9', 46000, 50800, '原来一座城市的记忆，就藏在这些不起眼的小店里'),
    cue('c10', 52000, 58600, '夜深了，路灯把影子拉得很长，我们下期再见。')
  ];

  var RADIO_CUES = [
    cue('r1', 1200, 5200, '这里是深夜电台，我是今晚的讲述者。'),
    cue('r2', 6000, 11200, '窗外的雨下了一整晚，城市好像慢了下来。'),
    cue('r3', 12400, 17600, '你有没有过这样的时刻，只想安静地听完一首歌。'),
    cue('r4', 18800, 24200, '今天想和你分享的，是一封听众寄来的信。'),
    cue('r5', 25400, 30600, '她说，长大以后才明白，温柔也是一种力量。'),
    cue('r6', 31800, 38000, '愿今晚的你，睡个好觉，明天见。')
  ];

  var KITCHEN_CUES = [
    cue('k1', 600, 3800, '周末的早晨，从一碗葱油拌面开始。'),
    cue('k2', 4600, 8600, '小葱洗净晾干，切成三段，葱白和葱绿分开。'),
    cue('k3', 9800, 14200, '冷油下锅，小火慢慢熬，直到葱段变得焦黄。'),
    cue('k4', 15400, 19800, '两勺生抽、半勺老抽、一小撮糖，调成酱汁。'),
    cue('k5', 21000, 26400, '面煮好沥干，趁热拌匀，香气一下就出来了。')
  ];

  /* 新导入素材 / 录音的通用演示字幕 */
  var ALT_CUES = [
    cue('a1', 600, 4000, '晚上十一点，街角的便利店还亮着灯。'),
    cue('a2', 4800, 9200, '店员正在给关东煮添汤，热气轻轻往上冒。'),
    cue('a3', 10200, 14600, '我买了一杯热豆浆，在窗边坐了一会儿。'),
    cue('a4', 15600, 20400, '城市慢下来的时候，这些小角落反而更让人安心。'),
    cue('a5', 21400, 26000, '门口的风铃响了一下，有人推门进来。'),
    cue('a6', 26800, 31600, '又是一个平常的夜晚，晚安。')
  ];

  /* 演示用 Qwen 校对结果：cueId -> 修正后的文本。未列出的视为无需修改。 */
  var CORRECTIONS = {
    'proj_citywalk12': {
      c4: '街角的旧书店还亮着灯，老板正在收拾书架。',
      c8: '隔壁桌的两位老人，正聊着年轻时在这里工作的日子。',
      c9: '原来一座城市的记忆，就藏在这些不起眼的小店里。'
    },
    'proj_radio11': {},
    'proj_kitchen': {}
  };

  var MODELS = [
    {
      id: 'sensevoice',
      name: 'SenseVoice Small',
      subtitle: '主模型 · 中英日韩粤',
      description: '多语种识别，速度快、准确稳，适合大多数视频与口播。',
      languages: ['zh', 'en', 'ja', 'ko', 'yue'],
      tags: ['主模型', '推荐'],
      sizeBytes: 237000000,
      downloaded: true,
      state: 'ready',
      progress: 1,
      default: true,
      source: 'hf-mirror.com/csukuangfj/sherpa-onnx-sense-voice'
    },
    {
      id: 'paraformer',
      name: 'Paraformer 中文',
      subtitle: '中文专用 · 中英',
      description: '中文识别更稳，适合纯中文口播、课程与访谈。',
      languages: ['zh', 'en'],
      tags: ['中文优化'],
      sizeBytes: 217000000,
      downloaded: false,
      state: 'missing',
      progress: 0,
      default: false,
      source: 'hf-mirror.com/csukuangfj/sherpa-onnx-paraformer-zh'
    },
    {
      id: 'whisper-base',
      name: 'Whisper Base',
      subtitle: '多语种 · 轻量',
      description: '体积更小，适合中英混说、夹杂外语的素材。',
      languages: ['zh', 'en', 'ja', 'ko', 'yue'],
      tags: ['多语种', '轻量'],
      sizeBytes: 153000000,
      downloaded: false,
      state: 'missing',
      progress: 0,
      default: false,
      source: 'hf-mirror.com/csukuangfj/sherpa-onnx-whisper-base'
    }
  ];

  var QWEN = {
    ready: true,
    name: 'Qwen3.5-0.8B',
    bundled: true,
    sizeBytes: 792000000,
    description: '本地错别字与标点修正，随安装包内置，无需下载。'
  };

  var STORAGE = { modelsBytes: 237000000, freeBytes: 137438953472 };

  var DEMO_EXPORTS = [
    {
      fileName: '城市漫游_第12期.srt',
      format: 'srt',
      path: PATHS.exportsDir + '\\城市漫游_第12期.srt',
      sizeBytes: 1280,
      at: Date.now() - 26 * 60 * 1000
    },
    {
      fileName: '深夜电台_第11期.txt',
      format: 'txt',
      path: PATHS.exportsDir + '\\深夜电台_第11期.txt',
      sizeBytes: 512,
      at: Date.now() - 26 * 60 * 60 * 1000
    }
  ];

  var PICK_MEDIA = {
    path: 'C:\\Users\\weiwei\\Videos\\夜晚的便利店_片段.mp4',
    name: '夜晚的便利店_片段.mp4',
    kind: 'video',
    sizeBytes: 48200000,
    durationMs: 34200,
    width: 1920,
    height: 1080,
    hasVideo: true,
    hasAudio: true,
    ext: 'mp4'
  };

  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  /* 根据字幕区间合成“像语音”的波形峰值（0..1），确定性可复现 */
  function genPeaks(cues, durationMs, buckets) {
    buckets = buckets || 420;
    var arr = [];
    var dur = Math.max(1000, durationMs || 30000);
    for (var i = 0; i < buckets; i++) {
      var t = ((i + 0.5) / buckets) * dur;
      var amp = 0.045 + 0.05 * hash(i * 3.17 + 9.2) + 0.025 * Math.abs(Math.sin(i * 0.47));
      for (var j = 0; j < cues.length; j++) {
        var c = cues[j];
        var lead = 240;
        if (t >= c.start - lead && t <= c.end + lead) {
          var envIn = Math.min(1, Math.max(0, (t - (c.start - lead)) / 460));
          var envOut = Math.min(1, Math.max(0, ((c.end + lead) - t) / 460));
          var env = Math.min(envIn, envOut);
          var speech = 0.34 + 0.46 * Math.abs(Math.sin((t - c.start) / 118 + c.start * 0.013)) * (0.58 + 0.42 * hash(i * 7.31 + c.start));
          amp = Math.max(amp, env * speech);
        }
      }
      arr.push(Math.max(0.03, Math.min(1, Math.round(amp * 1000) / 1000)));
    }
    return arr;
  }

  function baseProject(o) {
    o.createdAt = o.createdAt || Date.now();
    o.updatedAt = o.updatedAt || Date.now();
    o.selectedId = o.selectedId || (o.cues[0] ? o.cues[0].id : null);
    return o;
  }

  function makeProjects() {
    var now = Date.now();
    return [
      baseProject({
        id: 'proj_citywalk12',
        title: '城市漫游 · 第 12 期',
        cover: 'city',
        source: 'demo',
        media: {
          path: 'C:\\Users\\weiwei\\Videos\\城市漫游_第12期.mp4',
          name: '城市漫游_第12期.mp4',
          kind: 'video',
          sizeBytes: 84300000,
          durationMs: 64800,
          width: 1920,
          height: 1080,
          hasVideo: true,
          hasAudio: true,
          ext: 'mp4'
        },
        cues: CITY_CUES.map(function (c) { return Object.assign({}, c); }),
        selectedId: 'c1',
        style: Object.assign({}, STYLES.classic),
        modelId: 'sensevoice',
        language: 'zh',
        peaks: genPeaks(CITY_CUES, 64800, 420),
        updatedAt: now - 3 * 60 * 1000,
        createdAt: now - 26 * 60 * 60 * 1000
      }),
      baseProject({
        id: 'proj_kitchen',
        title: '周末厨房 · 葱油拌面',
        cover: 'kitchen',
        source: 'demo',
        media: {
          path: 'C:\\Users\\weiwei\\Videos\\周末厨房_葱油拌面.mp4',
          name: '周末厨房_葱油拌面.mp4',
          kind: 'video',
          sizeBytes: 42800000,
          durationMs: 28400,
          width: 1920,
          height: 1080,
          hasVideo: true,
          hasAudio: true,
          ext: 'mp4'
        },
        cues: KITCHEN_CUES.map(function (c) { return Object.assign({}, c); }),
        selectedId: 'k1',
        style: Object.assign({}, STYLES.lime),
        modelId: 'sensevoice',
        language: 'zh',
        peaks: genPeaks(KITCHEN_CUES, 28400, 420),
        updatedAt: now - 2 * 60 * 60 * 1000,
        createdAt: now - 2 * 24 * 60 * 60 * 1000
      }),
      baseProject({
        id: 'proj_radio11',
        title: '深夜电台 · 第 11 期',
        cover: 'radio',
        source: 'demo',
        media: {
          path: 'C:\\Users\\weiwei\\Music\\深夜电台_第11期.wav',
          name: '深夜电台_第11期.wav',
          kind: 'audio',
          sizeBytes: 12400000,
          durationMs: 42600,
          width: 0,
          height: 0,
          hasVideo: false,
          hasAudio: true,
          ext: 'wav'
        },
        cues: RADIO_CUES.map(function (c) { return Object.assign({}, c); }),
        selectedId: 'r1',
        style: Object.assign({}, STYLES.gold),
        modelId: 'sensevoice',
        language: 'zh',
        peaks: genPeaks(RADIO_CUES, 42600, 420),
        updatedAt: now - 26 * 60 * 60 * 1000,
        createdAt: now - 3 * 24 * 60 * 60 * 1000
      })
    ];
  }

  function cuesForProject(project) {
    if (!project) return ALT_CUES.map(function (c) { return Object.assign({}, c); });
    if (project.id === 'proj_citywalk12') return CITY_CUES.map(function (c) { return Object.assign({}, c); });
    if (project.id === 'proj_kitchen') return KITCHEN_CUES.map(function (c) { return Object.assign({}, c); });
    if (project.id === 'proj_radio11') return RADIO_CUES.map(function (c) { return Object.assign({}, c); });
    var dur = project.media && project.media.durationMs ? project.media.durationMs : 34200;
    return ALT_CUES.filter(function (c) { return c.start < dur - 500; }).map(function (c) {
      var copy = Object.assign({}, c);
      copy.end = Math.min(copy.end, Math.max(copy.start + 600, dur - 400));
      return copy;
    });
  }

  window.WW_DEMO = {
    VERSION: VERSION,
    PATHS: PATHS,
    HEALTH: HEALTH,
    STYLES: STYLES,
    CORRECTIONS: CORRECTIONS,
    MODELS: MODELS,
    QWEN: QWEN,
    STORAGE: STORAGE,
    DEMO_EXPORTS: DEMO_EXPORTS,
    STORAGE_DEFAULTS: STORAGE_DEFAULTS,
    STORAGE_SUGGESTED: STORAGE_SUGGESTED,
    LOW_SPACE_THRESHOLD_BYTES: LOW_SPACE_THRESHOLD_BYTES,
    makeDrives: makeDrives,
    PICK_MEDIA: PICK_MEDIA,
    makeProjects: makeProjects,
    cuesForProject: cuesForProject,
    genPeaks: genPeaks
  };
})();
