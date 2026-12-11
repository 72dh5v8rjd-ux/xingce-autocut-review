const macLocal = document.documentElement?.hasAttribute?.("data-mac-local") === true;
const windowsLocal = document.documentElement?.hasAttribute?.("data-windows-local") === true;
const localFileBrowser = windowsLocal ? "文件资源管理器" : "Finder";
const macViews = new Set(["new", "plans", "batch", "queue", "test-dashboard", "push"]);
let workspaceMode = { multiEditor: false };
let workspaceModeError = "";
const AUTOCUT_RELEASE_VERSION = "0.9.6";
const MAX_EXPORT_DURATION_SECONDS = 299;
const DEFAULT_BATCH_EDITORS = [
  { name: "ZCH", fullName: "占朝辉" },
  { name: "ZSS", fullName: "郑闪闪" },
  { name: "LY", fullName: "赖莹" },
  { name: "CXY", fullName: "陈湘杨" },
  { name: "YZB", fullName: "杨振标" },
];
const defaultBatchEditors = () => DEFAULT_BATCH_EDITORS.map(({name}) => ({name, folder_b:"", preset:""}));

const state = {
  view: macLocal ? "" : "plans",
  resourceStatus: {},
  editorSettings: null,
  watermarkLayouts: null,
  system: null,
  plans: [],
  tags: [],
  planId: null,
  plan: null,
  matrix: null,
  selectedCombo: null,
  matrixFilter: "all",
  planDurationPage: 0,
  bulkSelectMode: false,
  bulkSelectedComboIds: new Set(),
  batches: [],
  events: [],
  watermarkAssets: [],
  watermarkTemplate: null,
  watermarkPresets: { items: [], last_used_id: "", last_used: null },
  folderTarget: null,
  folderCurrent: "",
  pickerMode: "folder",
  watermarkTarget: null,
  wizard: null,
  batchEditor: null,
  busy: false,
  cBridge: null,
  cPlanMeta: null,
  bgmLibrary: { category: "all", query: "", offset: 0, total: 0, items: [], stats: null, settings: null },
  bgmComponent: null,
  materialPicker: null,
  overlengthPicker: null,
  workflowPreferences: { folders: { a: "", b: "", c: "", d: "" }, next_start_sequence: "" },
  folderScanTimers: {},
  folderHistory: { a: [], b: [], c: [], d: [] },
  folderHistoryPicker: null,
  activeWatermarkLayer: null,
  watermarkGesture: null,
};

const cBridgeBase = "";
const workflowLogic = window.AutoCutWorkflow;
if (!workflowLogic) throw new Error("AutoCut 工作流模块未加载，请重新解压完整安装包。");

function priorityPresetMeta(wizard = state.wizard) {
  const groups = enabledSourceSegments(wizard).map(key => shellSourceLabel(key,wizard));
  const first = groups[0] || "A";
  const second = groups[1] || "B";
  const afterFirst = groups.slice(1).join("、");
  const tail = groups.slice(2);
  const tailRandom = tail.length ? `${tail.join("、")} 随机，` : "";
  const solo = macSoloWizard() || wizard?.priority_preset === "full_coverage";
  return {
  ...(solo ? { full_coverage: {
    title: "全量覆盖",
    description: "优先让每组已选素材都出现，再补齐剩余的不重复组合。",
    recommended: true,
  } } : {}),
  a_first: {
    title: `${first} 优先覆盖`,
    description: `固定 ${first}1，先完成 ${first}1 的全部覆盖；${afterFirst ? `${afterFirst} 随机，` : ""}再进入 ${first}2。`,
    recommended: !solo,
  },
  b_first: {
    title: `固定 ${first}，覆盖 ${second}`,
    description: `固定 ${first}1，让 ${second} 组素材都出现；${tailRandom}再进入 ${first}2。`,
  },
  random: {
    title: "随机不重复",
    description: `从 ${groups.join("、")} 的所有组合中随机排序，单个计划内不重复。`,
  },
  ab_unique_tail_random: {
    title: `${first}+${second} 配对不重复${tail.length ? `，${tail.join("/")} 随机` : ""}`,
    description: `每个 ${first}+${second} 配对只生成一次${tail.length ? `，${tail.join("、")} 随机匹配` : ""}。`,
  },
  custom_fixed: {
    title: "自定义固定组，其余随机",
    description: "按第一个固定组均分并分块展示，后续各组从全部勾选视频随机搭配；组合不重复，超时替换保留该行所有固定视频。",
  },
  };
}

function fixedGroupIndices(wizard = state.wizard) {
  const fixed = new Set(wizard?.fixed_groups || ["a"]);
  return enabledSourceSegments(wizard).flatMap((key, index) => fixed.has(key) ? [index] : []);
}

function fixedGroupSummary(wizard = state.wizard) {
  const groups = enabledSourceSegments(wizard).filter(key => (wizard.fixed_groups || ["a"]).includes(key));
  return groups.length ? `固定 ${groups.map(key => shellSourceLabel(key, wizard)).join("、")} 组，以第一个固定组 ${shellSourceLabel(groups[0], wizard)} 的全部已选视频平均分段安排；后续各组从全部勾选范围随机搭配，数量足够时每条都会轮到，组合不重复。默认组合数＝第一个固定组素材数 × 未固定组最多素材数（全部固定时倍率为 1），可自定义增加至全部已选素材的不重复组合上限；超时替换只调整未固定组。` : "所有组随机，超时替换可调整所有组。";
}

function priorityPresetText(text) {
  return escapeHtml(text).replace(/\b[E-H]\b/g, '<span class="priority-extra-group">$&</span>');
}

const watermarkPresetMeta = {
  none: { title: "不添加", description: "保持原画面，不增加水印。" },
  compliance: { title: "备案标准版", description: "顶部、右侧、底部备案及剪辑师缩写。" },
  editor: { title: "剪辑师署名", description: "在右下角显示剪辑师姓名或缩写。" },
  sticker: { title: "动态贴纸版", description: "从素材库选择 GIF、APNG 或静态贴纸。" },
  custom: { title: "自定义方案", description: "自由组合文字、贴纸和视频覆层。" },
};

const watermarkMeta = {
  text: { title: "文字与备案信息", description: "支持横排、竖排、背景条、描边和阴影。" },
  datetime: { title: "日期时间", description: "使用本次计划预览时间。" },
  image: { title: "静态贴纸", description: "PNG、JPG、WEBP 或 BMP。" },
  animated: { title: "动态贴纸", description: "GIF 或 APNG，会循环到成片结束。" },
  video: { title: "视频透明覆层", description: "默认静音循环，可覆盖全画面。" },
};

const statusLabels = {
  not_target: "未纳入目标",
  pending: "目标内待生成",
  queued: "队列中",
  processing: "处理中",
  generated: "已生成",
  failed: "失败",
  unpublished: "未发布",
  published: "已发布",
  tested: "已完成测试",
  ignored: "已忽略",
  draft: "草稿",
  generating: "生成中",
  in_progress: "进行中",
  completed: "已完成",
  completed_with_errors: "完成，有失败",
};

function cloneWatermarkLayers(layers) {
  return (layers || []).map((layer) => ({
    ...layer,
    id: `wm-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  }));
}

function cloneDefaultWatermarkLayers() {
  return cloneWatermarkLayers(state.watermarkTemplate?.layers || []);
}

function normalizeWatermarkIdentity(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 240);
}

function watermarkAnchorSide(position) {
  const value = String(position || "");
  if (value.includes("left")) return "left";
  if (value.includes("right")) return "right";
  if (value.includes("top")) return "top";
  if (value.includes("bottom")) return "bottom";
  return "center";
}

function watermarkSemanticRole(layer) {
  const role = normalizeWatermarkIdentity(layer?.role);
  if (role) return role;
  const name = normalizeWatermarkIdentity(layer?.name);
  if (name.includes("剪辑师") || name.includes("editor")) return "editor_initials";
  if (name.includes("顶部") || name.includes("top filing")) return "top_filing";
  if (name.includes("底部") || name.includes("bottom filing")) return "bottom_filing";
  if (["image", "animated", "video"].includes(String(layer?.type || ""))) {
    const side = watermarkAnchorSide(layer?.position);
    if (side === "left" || side === "right") return `${side}_sticker`;
  }
  return "";
}

function watermarkIdentityBase(layer) {
  const semanticRole = watermarkSemanticRole(layer);
  if (semanticRole) return `role:${semanticRole}`;
  const type = normalizeWatermarkIdentity(layer?.type) || "unknown";
  const name = normalizeWatermarkIdentity(layer?.name);
  if (name) return `name:${type}:${name}`;
  const assetId = Number(layer?.asset_id || 0);
  if (assetId) return `asset:${type}:${assetId}:${watermarkAnchorSide(layer?.position)}`;
  const text = normalizeWatermarkIdentity(layer?.text);
  if (text) return `text:${type}:${text}`;
  return `fallback:${type}:${watermarkAnchorSide(layer?.position)}`;
}

function watermarkOffsetList(layers) {
  const occurrences = new Map();
  return (layers || []).map((layer, index) => {
    const base = watermarkIdentityBase(layer);
    const occurrence = occurrences.get(base) || 0;
    occurrences.set(base, occurrence + 1);
    return {
      layout_key: `${base}#${occurrence}`,
      semantic_role: watermarkSemanticRole(layer),
      role: String(layer.role || ""),
      name: String(layer.name || ""),
      type: String(layer.type || ""),
      asset_id: Math.max(0, Math.round(Number(layer.asset_id) || 0)),
      identity_text: String(layer.text || "").trim().slice(0, 240),
      position: String(layer.position || ""),
      offset_x: Math.max(-4000, Math.min(4000, Math.round(Number(layer.offset_x) || 0))),
      offset_y: Math.max(-4000, Math.min(4000, Math.round(Number(layer.offset_y) || 0))),
      font_size: Math.max(1, Math.min(400, Math.round(Number(layer.font_size) || 1))),
      size_pct: Math.max(1, Math.min(200, Math.round(Number(layer.size_pct) || 1))),
      margin: Math.max(0, Math.min(2000, Math.round(Number(layer.margin) || 0))),
      transparency: Math.max(0, Math.min(100, Math.round(Number(layer.transparency) || 0))),
      line_spacing: Math.max(-500, Math.min(1000, Math.round(Number(layer.line_spacing) || 0))),
      direction: String(layer.direction || ""),
      text_align: String(layer.text_align || ""),
      original_index: index,
    };
  });
}

function hasWatermarkLayoutIdentity(item) {
  return Boolean(item && (
    item.layout_key || item.semantic_role || item.role || item.name
    || item.asset_id || item.identity_text || item.type || item.position
  ));
}

function applyWatermarkLayout(layer, stored) {
  if (!stored) return { ...layer };
  const merged = { ...layer };
  for (const field of ["offset_x", "offset_y", "font_size", "size_pct", "margin", "transparency", "line_spacing"]) {
    if (stored[field] !== undefined && Number.isFinite(Number(stored[field]))) {
      merged[field] = Number(stored[field]);
    }
  }
  for (const field of ["position", "direction", "text_align"]) {
    if (stored[field]) merged[field] = stored[field];
  }
  return merged;
}

function applyWatermarkOffsets(layers, offsets) {
  const source = Array.isArray(offsets) ? offsets : [];
  const modern = source.some(hasWatermarkLayoutIdentity);
  if (!modern) {
    return (layers || []).map((layer, index) => applyWatermarkLayout(layer, source[index]));
  }
  const current = watermarkOffsetList(layers);
  const used = new Set();
  return (layers || []).map((layer, index) => {
    const identity = current[index];
    const candidates = source.map((item, storedIndex) => ({ item, storedIndex }))
      .filter(({ storedIndex }) => !used.has(storedIndex));
    let match = candidates.find(({ item }) => item.layout_key && item.layout_key === identity.layout_key);
    if (!match && identity.semantic_role) {
      match = candidates.find(({ item }) => item.semantic_role === identity.semantic_role);
    }
    if (!match && identity.role) {
      match = candidates.find(({ item }) => item.role === identity.role);
    }
    if (!match && identity.name) {
      match = candidates.find(({ item }) => item.type === identity.type && item.name === identity.name);
    }
    if (!match && identity.asset_id) {
      match = candidates.find(({ item }) => (
        Number(item.asset_id || 0) === identity.asset_id
        && item.type === identity.type
        && watermarkAnchorSide(item.position) === watermarkAnchorSide(identity.position)
      ));
    }
    if (!match && identity.identity_text) {
      match = candidates.find(({ item }) => (
        item.type === identity.type && item.identity_text === identity.identity_text
      ));
    }
    if (match) used.add(match.storedIndex);
    return applyWatermarkLayout(layer, match?.item);
  });
}

function mergeWatermarkLayoutSettings(template, presets, layouts) {
  const mergedTemplate = {
    ...(template || { name: "默认水印", auto_apply: false, layers: [] }),
    layers: applyWatermarkOffsets(template?.layers || [], layouts?.template_offsets || []),
  };
  const storedPresets = layouts?.presets || {};
  const items = (presets?.items || []).map((preset) => {
    const stored = storedPresets[preset.id]
      || Object.values(storedPresets).find((item) => item?.name && item.name === preset.name);
    return {
      ...preset,
      layers: applyWatermarkOffsets(preset.layers || [], stored?.offsets || []),
    };
  });
  const lastUsedId = presets?.last_used_id || presets?.last_used?.id || "";
  const lastUsed = items.find((item) => item.id === lastUsedId)
    || items.find((item) => item.name === presets?.last_used?.name)
    || null;
  return {
    template: mergedTemplate,
    presets: { ...(presets || {}), items, last_used_id: lastUsed?.id || lastUsedId, last_used: lastUsed },
  };
}

function newMusicTrack() {
  return {
    path: "",
    name: "",
    artist: "",
    duration: 0,
    segments: [],
    preview_segment: "a",
    volume: 25,
    fade_in: 0.5,
    fade_out: 0.5,
  };
}

function workflowPreferencesWithReservedSequence(plans, preferences) {
  return {
    ...(preferences || {}),
    folders: preferences?.folders || {},
    next_start_sequence: workflowLogic.computeNextStartSequence(plans, preferences),
  };
}


const SOURCE_KEYS = [..."abcdefghijklmnopqrstuvwxyz"];
function shellSourceMode() { return false; }
function shellSourceLabel(segment, wizard = state.wizard) {
  const index = SOURCE_KEYS.indexOf(String(segment).toLowerCase());
  if (shellSourceMode(wizard) && wizard.finished_source_present !== false) return index === 0 ? '素材完工' : SOURCE_KEYS[index - 1]?.toUpperCase() || String(segment).toUpperCase();
  return String(segment).toUpperCase();
}
function shellSourceTitle(segment, wizard = state.wizard) {
  const label = shellSourceLabel(segment, wizard);
  return label === '素材完工' ? label : '素材组 ' + label;
}
function shellMaterialLabel(value, segment, wizard = state.wizard) {
  const raw=String(value || String(segment).toUpperCase());
  if(!shellSourceMode(wizard))return raw;
  const prefix=String(segment).toUpperCase();
  return raw.startsWith(prefix) && /^\d*$/.test(raw.slice(prefix.length)) ? shellSourceLabel(segment,wizard)+raw.slice(prefix.length) : raw;
}
function sourceSegments(wizard = state.wizard) {
  const count = wizard?.source_group_count ?? Math.max(4, SOURCE_KEYS.findLastIndex(key => wizard?.['folder_' + key]) + 1);
  return SOURCE_KEYS.slice(0,count);
}
function enabledSourceSegments(wizard = state.wizard) {
  return sourceSegments(wizard).filter(key => wizard?.['folder_' + key]);
}
function sourceEdges(wizard = state.wizard) {
  const segments = enabledSourceSegments(wizard);
  return segments.slice(1).map((key,index) => [segments[index]+key, shellSourceLabel(segments[index],wizard) + ' → ' + shellSourceLabel(key,wizard)]);
}
function sourceGroupPayload(wizard = state.wizard) {
  return enabledSourceSegments(wizard).map(key => ({key,label:shellSourceLabel(key,wizard),folder:wizard['folder_'+key],selected_materials:selectedMaterialPaths(key,wizard)}));
}
function addSourceGroup() {
  const w=state.wizard; const count=sourceSegments(w).length;
  if(count>=SOURCE_KEYS.length) return;
  w.source_group_count=count+1; const key=SOURCE_KEYS[count];
  w['folder_'+key]=macSoloWizard() ? '' : state.workflowPreferences?.folders?.[key] || ''; w['scan'+key.toUpperCase()]=null;
  void rememberSourceGroupCount(w);
  if (w['folder_'+key]) scheduleWizardFolderScan(key, 0);
  w.preview=null; w.preview_has_overrides=false; renderWizard();
}
function removeSourceGroup(segment) {
  const w=state.wizard; const segments=sourceSegments(w); const index=segments.indexOf(segment);
  if(index<0) return;
  if(shellSourceMode(w) && segment === "a") w.finished_source_present=false;
  // Invalidate every pending response before moving group identities.
  SOURCE_KEYS.forEach(key => {clearTimeout(state.folderScanTimers[key]); delete state.folderScanTimers[key]; invalidateWizardSourceScan(key);});
  const previousTransitions={...(w.transitions||{})};
  const records=segments.map(key => ({folder:w['folder_'+key],scan:w['scan'+key.toUpperCase()],selection:w.materialSelections?.[key],error:w.materialScanErrors?.[key],missing:w.materialSelectionMissing?.[key]}));
  records.splice(index,1); w.source_group_count=records.length;
  w.materialSelectionMissing ||= {};
  SOURCE_KEYS.forEach((key,i) => {
    w['folder_'+key]=records[i]?.folder || ''; w['scan'+key.toUpperCase()]=records[i]?.scan || null;
    if(w['scan'+key.toUpperCase()]?.items) w['scan'+key.toUpperCase()]={...w['scan'+key.toUpperCase()],items:w['scan'+key.toUpperCase()].items.map((item,j)=>({...item,label:key.toUpperCase()+(j+1)}))};
    w.materialSelections[key]=records[i]?.selection ?? null; w.materialScanErrors[key]=records[i]?.error || '';
    w.materialSelectionMissing[key]=records[i]?.missing || null;
  });
  const remap = key => {const old=segments.indexOf(key); return old===index ? null : old>index ? SOURCE_KEYS[old-1] : key;};
  void rememberSourceGroupCount(w);
  w.fixed_groups = (w.fixed_groups || ["a"]).map(remap).filter(Boolean);
  (w.watermarks||[]).forEach(layer=>{if(layer.segment_scope!=='all') layer.segment_scope=remap(layer.segment_scope)||'all';});
  (w.music_tracks||[]).forEach(track=>{track.segments=(track.segments||[]).map(remap).filter(Boolean); track.preview_segment=remap(track.preview_segment)||'a';});
  w.previewSegment=remap(w.previewSegment)||'a';
  w.transitions=Object.fromEntries(SOURCE_KEYS.slice(1).map((key,i)=>{
    const leftOld=i>=index ? i+1 : i; const rightOld=i+1>=index ? i+2 : i+1;
    const setting=rightOld===leftOld+1 ? previousTransitions[segments[leftOld]+segments[rightOld]] : null;
    return [SOURCE_KEYS[i]+key,setting ? {...setting} : {type:'none',duration:0.8}];
  }));
  w.preview=null; w.preview_has_overrides=false; w.excluded_combinations=[]; invalidatePreparedC(); closeFolderHistory(); renderWizard();
}

function rememberedSourceGroupCount(preferences) {
  const count = Number(preferences?.source_group_count);
  return Number.isInteger(count) && count >= 0 && count <= SOURCE_KEYS.length
    ? count : Math.max(macLocal ? 2 : 4, SOURCE_KEYS.findLastIndex(key => preferences?.folders?.[key]) + 1);
}

let workflowPreferenceWritePending = Promise.resolve();
let batchWorking = false;
function saveWorkflowPreference(path, body) {
  const pending = workflowPreferenceWritePending.catch(() => {}).then(() => cBridgeApi(path, {method: "POST", body}));
  workflowPreferenceWritePending = pending;
  return pending;
}
async function rememberSourceGroupCount(wizard = state.wizard) {
  if(shellSourceMode(wizard)) return;
  const count = sourceSegments(wizard).length;
  state.workflowPreferences = {...state.workflowPreferences, source_group_count: count};
  try {
    const folders = macSoloWizard() ? Object.fromEntries(SOURCE_KEYS.map(key => [key, wizard["folder_" + key] || ""])) : null;
    if (folders) state.workflowPreferences = {...state.workflowPreferences, folders};
    await saveWorkflowPreference("/api/cbridge/workflow/preferences", {source_group_count: count, ...(folders ? {folders} : {})});
  } catch (error) { toast(`素材组数量保存失败：${error.message}`, "error", 6000); }
}

function newWizard(solo = macLocal) {
  state.activeWatermarkLayer = null;
  state.watermarkGesture = null;
  const lastSaved = solo ? null : state.watermarkPresets?.last_used;
  const useDefaultWatermark = Boolean(state.watermarkTemplate?.auto_apply);
  const rememberedFolders = state.workflowPreferences?.folders || {};
  const initials = solo ? soloInitials(state.workflowPreferences?.editor_initials) : "";
  return {
    source_group_count: rememberedSourceGroupCount(state.workflowPreferences),
    ...Object.fromEntries(SOURCE_KEYS.map(key => ["folder_"+key, rememberedFolders[key] || ""])),
    step: 1,
    material_mode: "original",
    creation_request_id: globalThis.crypto?.randomUUID?.() || `plan-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    creation_result_pending: false,
    starion_auto_ui: solo ? newSoloStarionOutput() : { phase: "idle", enabled: false, touched: false, categories: [], video_types: [], category_index: "", product_index: "", type_index: "", connection_key: null },
    name: "",
    editor_initials: initials,
    start_sequence: state.resourceStatus.plans?.phase === "ready" ? state.workflowPreferences?.next_start_sequence || "" : "",
    notes: "",
    folder_a: rememberedFolders.a || "",
    folder_b: rememberedFolders.b || "",
    folder_c: rememberedFolders.c || "",
    folder_d: rememberedFolders.d || "",
    scanA: null,
    scanB: null,
    scanC: null,
    scanD: null,
    materialSelections: { a: null, b: null, c: null, d: null },
    materialSelectionMissing: {},
    source_counts_initialized: false,
    materialScanErrors: { a: "", b: "", c: "", d: "" },
    materialScanning: { a: false, b: false, c: false, d: false },
    materialScanVersions: { a: 0, b: 0, c: 0, d: 0 },
    excluded_combinations: [],
    preparedC: null,
    music_tracks: [newMusicTrack(), newMusicTrack()],
    active_music_slot: 0,
    original_audio_volume: 100,
    music_overlap_seconds: 0.5,
    jianying_opened_at: 0,
    targetMode: "all",
    target_count: 1,
    first_batch_count: 1,
    priority_preset: solo ? "full_coverage" : "a_first",
    fixed_groups: ["a"],
    confirm_summary_expanded: false,
    transition_type: "none",
    transition_duration: 0.8,
    transitions: Object.fromEntries(SOURCE_KEYS.slice(1).map((key,i)=>[SOURCE_KEYS[i]+key,{type:"none",duration:0.8}])),
    watermarkPreset: solo ? "compliance" : lastSaved ? "saved" : useDefaultWatermark ? "compliance" : "none",
    watermarks: solo ? rememberedSoloWatermarks("compliance") ?? soloComplianceWatermarks() : lastSaved
      ? cloneWatermarkLayers(lastSaved.layers)
      : useDefaultWatermark ? cloneDefaultWatermarkLayers() : [],
    watermarkSchemeId: lastSaved?.id || "",
    watermarkSchemeName: lastSaved?.name || "",
    previewSegment: "a",
    resolution: "1080x1920",
    output_format: "mp4",
    output_dir: "",
    preview: null,
    preview_has_overrides: false,
    preview_locked: false,
    preview_loading: false,
  };
}

const SOLO_DRAFT_CHECKPOINT = "autocut.soloDraftCheckpoint";

const soloDraftStorage = {
  database: null,
  writes: Promise.resolve(),
  savedId: null,
  tracked: false,
  warned: false,
  revision: 0,
};

function readSoloDraftCheckpoint() {
  try { return JSON.parse(localStorage.getItem(SOLO_DRAFT_CHECKPOINT) || "null"); }
  catch { return null; }
}

function checkpointSoloDraft(snapshot) {
  const checkpoint = readSoloDraftCheckpoint();
  if (checkpoint?.closed === snapshot.creation_request_id) return;
  const prior = checkpoint?.draft;
  if (prior && prior.creation_request_id !== snapshot.creation_request_id && prior.creation_request_id !== soloDraftStorage.savedId) return;
  const scanKeys = SOURCE_KEYS.map(key => "scan" + key.toUpperCase());
  const scanSize = scanKeys.reduce((count, key) => count + (snapshot[key]?.items?.length || 0), 0);
  const complete = (snapshot.preview?.planned?.length || 0) <= 100 && scanSize <= 500;
  const draft = { ...snapshot };
  if (!complete) {
    delete draft.preview;
    for (const key of scanKeys) delete draft[key];
  }
  try {
    localStorage.setItem(SOLO_DRAFT_CHECKPOINT, JSON.stringify({ hasPreview: Boolean(snapshot.preview), draft }));
  } catch {
    // IndexedDB still stores the full draft if the synchronous checkpoint cannot fit.
  }
}

function soloDraftDatabase() {
  if (!soloDraftStorage.database) {
    soloDraftStorage.database = new Promise((resolve, reject) => {
      const request = indexedDB.open("AutoCutSoloDraft", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("drafts");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {
      soloDraftStorage.database = null;
      throw error;
    });
  }
  return soloDraftStorage.database;
}

async function readSoloDraft() {
  await soloDraftStorage.writes;
  const db = await soloDraftDatabase();
  const draft = await new Promise((resolve, reject) => {
    const request = db.transaction("drafts").objectStore("drafts").get("active");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  soloDraftStorage.savedId = draft?.creation_request_id || null;
  const checkpoint = readSoloDraftCheckpoint();
  const saved = checkpoint?.draft;
  const useCheckpoint = saved && (!draft || saved.creation_request_id === draft.creation_request_id) &&
    saved.draft_revision > (draft?.draft_revision || 0);
  const restored = useCheckpoint ? { ...draft, ...saved } : draft;
  if (useCheckpoint) {
    if (!checkpoint.hasPreview) restored.preview = null;
    for (const key of SOURCE_KEYS) {
      if (restored["folder_" + key] !== draft?.["folder_" + key] && !Object.hasOwn(saved, "scan" + key.toUpperCase())) restored["scan" + key.toUpperCase()] = null;
    }
  }
  soloDraftStorage.revision = restored?.draft_revision || 0;
  return restored && typeof restored.creation_request_id === "string" && [1, 3, 4, 5].includes(restored.step) ? restored : null;
}

function writeSoloDraft(snapshot) {
  const save = soloDraftStorage.writes.then(async () => {
    const db = await soloDraftDatabase();
    const removedId = soloDraftStorage.savedId;
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("drafts", "readwrite");
      const store = transaction.objectStore("drafts");
      const request = store.get("active");
      let conflict = false;
      request.onsuccess = () => {
        const existingId = request.result?.creation_request_id || null;
        if (existingId !== soloDraftStorage.savedId) {
          conflict = true;
          transaction.abort();
        } else if (snapshot) {
          store.put(snapshot, "active");
        } else {
          store.delete("active");
        }
      };
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(new Error(conflict ? "另一个工作台页面已新建或提交草稿。请重新打开单人剪辑后继续。" : "草稿未能写入浏览器存储。"));
    });
    const checkpointId = readSoloDraftCheckpoint()?.draft?.creation_request_id;
    if (!snapshot && (!removedId || checkpointId === removedId)) {
      try { localStorage.setItem(SOLO_DRAFT_CHECKPOINT, JSON.stringify({ closed: removedId || checkpointId })); } catch {}
    }
    soloDraftStorage.savedId = snapshot?.creation_request_id || null;
    soloDraftStorage.warned = false;
  });
  soloDraftStorage.writes = save.catch(error => {
    if (!soloDraftStorage.warned) toast(error.message || "无法保存单人剪辑草稿，请检查浏览器存储。", "error", 7000);
    soloDraftStorage.warned = true;
  });
  return save;
}

function saveSoloDraft(wizard = state.wizard) {
  if (!macSoloWizard() || !soloDraftStorage.tracked || !wizard || wizard !== state.wizard) return Promise.resolve();
  const preview = wizard.preview && { ...wizard.preview };
  if (preview) {
    delete preview.analysis;
    delete preview.batch_analysis;
    if (preview.planned) delete preview.preview;
  }
  const revision = soloDraftStorage.revision = Math.max(Date.now() * 1000, soloDraftStorage.revision + 1);
  const snapshot = { ...wizard, preview, preparedC: null, draft_revision: revision };
  checkpointSoloDraft(snapshot);
  return writeSoloDraft(structuredClone(snapshot));
}

function recordSoloDraftEdit() {
  if (!macSoloWizard() || !state.wizard) return;
  rememberSoloWatermarks(state.wizard);
  soloDraftStorage.tracked = true;
  void saveSoloDraft().catch(() => {});
}

async function enterSoloWizard() {
  if (!state.busy && state.view !== "new") await navigate("new");
}

async function startNewSoloDraft(button) {
  const current = state.wizard;
  if (!macSoloWizard() || state.busy || current.preview_loading || current.creation_result_pending || soloWizardNavigation === current) return;
  const hasDraft = soloDraftStorage.tracked;
  if (hasDraft && !await showSoloEditorDialog({
    title: "新建剪辑",
    description: "新建后将清除当前未完成的剪辑草稿。已创建的计划和原始素材会保留。",
    confirmLabel: "确认新建",
    returnFocus: button,
  })) return;
  if (!macSoloWizard() || state.wizard !== current) return;
  if (hasDraft) {
    rememberSoloWatermarks(current);
    soloDraftStorage.tracked = false;
    try {
      await writeSoloDraft(null);
    } catch (error) {
      soloDraftStorage.tracked = true;
      throw error;
    }
  }
  if (!macSoloWizard() || state.wizard !== current) return;
  state.wizard = newWizard();
  renderWizard(false);
  void scanRememberedWizardFolders();
  window.scrollTo(0, 0);
  document.querySelector('[data-wizard="name"]')?.focus({ preventScroll: true });
}

async function restoreSoloWizard(draft) {
  draft = window.AutoCutBrowserFolders.migrateExampleDraft(draft);
  const defaults = newWizard();
  const wizard = state.wizard = {
    ...defaults, ...draft,
    music_tracks: defaults.music_tracks,
    original_audio_volume: defaults.original_audio_volume,
    music_overlap_seconds: defaults.music_overlap_seconds,
    transition_type: defaults.transition_type,
    transition_duration: defaults.transition_duration,
    transitions: defaults.transitions,
    preview_view: "first",
    preview_locked: false,
    materialScanning: {}, materialScanVersions: {},
    preview_loading: false,
    preparedC: null,
  };
  wizard.starion_auto_ui = newSoloStarionOutput(draft.starion_auto_ui);
  wizard.solo_plan_started_ms = draft.solo_plan_started_ms ?? null;
  wizard.solo_first_batch_edited ??= wizard.source_counts_initialized &&
    wizard.first_batch_count !== Math.min(20, wizard.preview?.theoretical_count ?? theoreticalCombinationCount(wizard));
  if (wizard.watermarkPreset === "compliance") {
    const names = ["顶部备案", "右侧备案", "底部备案"];
    wizard.watermarks = wizard.watermarks.filter(layer => layer.role !== "editor_initials")
      .map((layer, index) => ({ ...layer, name: names[index] || layer.name }));
  }
  soloDraftStorage.tracked = true;
  if (wizard.creation_result_pending) {
    const receipt = await cBridgeApi("/api/cbridge/direct/creation-requests/" + encodeURIComponent(wizard.creation_request_id), { timeoutMs: 5000 }).catch(() => null);
    if (receipt?.state === "ready" && receipt.request_id === wizard.creation_request_id && Number(receipt.plan_id) > 0) {
      await writeSoloDraft(null).catch(() => {});
      soloDraftStorage.tracked = false;
      state.wizard = newWizard();
      state.planId = Number(receipt.plan_id);
      localStorage.setItem("autocut.planId", String(state.planId));
      await navigate("plans");
      return;
    }
    if (receipt?.state === "not_found" && receipt.request_id === wizard.creation_request_id) wizard.creation_result_pending = false;
  }
  const recoverPreview = !wizard.preview && wizard.step !== 1;
  wizard.preview_loading = recoverPreview;
  state.view = "new";
  setNav();
  renderWizard();
  if (wizard.step === 1) void scanRememberedWizardFolders();
  if (!recoverPreview) return;
  try {
    await scanWizardSources();
  } catch (error) {
    wizard.step = 1;
    toast(error.message, "error");
  } finally {
    wizard.preview_loading = false;
    if (state.view === "new" && state.wizard === wizard) renderWizard();
  }
}

const STARION_AUTO_PREFERENCE_KEY = "autocut.starionAutoPreferences";
const SOLO_STARION_CATEGORY_KEY = "autocut.soloStarionCategory";

function readSoloStarionCategories() {
  try { return JSON.parse(localStorage.getItem(SOLO_STARION_CATEGORY_KEY) || "{}") || {}; }
  catch { return {}; }
}

const SOLO_PRODUCT_CATEGORIES = [
  { name: "面部护理", children: [
    { name: "小树美玻色因素颜霜" },
    { name: "3.0小树美山茶花唇部精华油" },
    { name: "小树美防晒乳" },
    { name: "小树美日夜唇精华" },
    { name: "小树美唇油2.0" },
  ] },
  ...["身体护理", "面部彩妆", "头部护理", "手部护理", "竞品爆款视频拆解"].map(name => ({ name })),
];
const SOLO_VIDEO_TYPES = ["AI剧情", "长沙剧情", "外采剧情", "实拍剧情", "一镜到底", "产品开头", "人物开头", "AI开头口播"].map(name => ({ name }));

function newSoloStarionOutput(previous) {
  const auto = {
    phase: "ready", enabled: previous?.enabled ?? true, touched: previous?.touched ?? false,
    categories: SOLO_PRODUCT_CATEGORIES, video_types: SOLO_VIDEO_TYPES,
    category_index: "", product_index: "", type_index: "",
  };
  const saved = readSoloStarionCategories();
  const choice = previous ? starionAutoChoice(previous) : saved.fixed || Object.values(saved).at(-1);
  const byName = item => item?.name ? { name: item.name } : null;
  restoreStarionAutoChoice(auto, {
    parent: byName(choice?.parent),
    product: byName(choice?.product),
    type: previous ? byName(choice?.type) : null,
  });
  return auto;
}

function rememberSoloStarionCategory(auto) {
  const { parent, product } = starionAutoChoice(auto);
  if (!parent || !product) return;
  try {
    const categories = readSoloStarionCategories();
    localStorage.setItem(SOLO_STARION_CATEGORY_KEY, JSON.stringify({ ...categories, fixed: { parent, product } }));
  } catch {}
}
function readStarionAutoPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(STARION_AUTO_PREFERENCE_KEY) || "{}");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}
function starionAutoChoice(auto) {
  const parent = auto.category_index === "" ? null : auto.categories[Number(auto.category_index)];
  const product = auto.product_index === "" ? null : parent?.children?.[Number(auto.product_index)];
  const type = auto.type_index === "" ? null : auto.video_types[Number(auto.type_index)];
  const identity = item => item?.name ? {name: item.name, ...(item.id !== undefined && item.id !== null ? {id: item.id} : {})} : null;
  return {enabled: auto.enabled, parent: identity(parent), product: identity(product), type: identity(type)};
}
function restoreStarionAutoChoice(auto, choice) {
  const indexOf = (items, saved) => {
    if (!saved?.name) return "";
    const matches = (items || []).map((item, index) => ({item, index})).filter(({item}) =>
      item.name === saved.name && (saved.id === undefined || String(item.id) === String(saved.id)));
    return matches.length === 1 ? String(matches[0].index) : "";
  };
  auto.category_index = indexOf(auto.categories, choice?.parent);
  const parent = auto.categories[Number(auto.category_index)];
  auto.product_index = auto.category_index === "" ? "" : indexOf(parent?.children, choice?.product);
  auto.type_index = indexOf(auto.video_types, choice?.type);
}
// Persist only choices used by a successfully created plan, never credentials or directory indexes.
function rememberStarionAutoChoice(w) {
  const auto = w?.starion_auto_ui;
  if (auto?.phase !== "ready" || !auto.connection_key) return;
  const saved = readStarionAutoPreferences();
  const previous = saved[auto.connection_key];
  const choice = starionAutoChoice(auto);
  saved[auto.connection_key] = choice.parent && choice.product && choice.type
    ? choice : {...previous, enabled: auto.enabled};
  try { localStorage.setItem(STARION_AUTO_PREFERENCE_KEY, JSON.stringify(saved)); } catch {}
}

// Directory data and choices belong to this new-plan draft; redraws never refetch.
async function loadStarionAutoCatalog(w = state.wizard, force = false) {
  const auto = w?.starion_auto_ui;
  if (!auto || auto.phase === "loading" || (!force && auto.phase !== "idle")) return;
  const previousKey = auto.connection_key;
  const draftChoice = starionAutoChoice(auto);
  auto.phase = "loading";
  const redraw = () => {
    if (state.wizard !== w || !["new", "batch"].includes(state.view)) return;
    if (state.view === "batch") { renderBatchEditor(); return; }
    const viewport = captureWizardViewport();
    renderWizard();
    restoreWizardViewport(viewport);
  };
  redraw();
  try {
    const [status, catalog] = await Promise.all([
      cBridgeApi("/api/starion/background/status", { timeoutMs: 8000, cache: "no-store" }),
      cBridgeApi("/api/starion/background/catalog", { timeoutMs: 8000, cache: "no-store" }),
    ]);
    if (!status?.ready) throw new Error("NOT_READY");
    if (!Array.isArray(catalog?.categories) || !catalog.categories.length || !Array.isArray(catalog?.video_types) || !catalog.video_types.length || (typeof catalog.connection_key !== "string" || !catalog.connection_key)) throw new Error("CATALOG_UNAVAILABLE");
    auto.categories = catalog.categories;
    auto.video_types = catalog.video_types;
    auto.connection_key = catalog.connection_key;
    const saved = readStarionAutoPreferences();
    const lastUsed = catalog.last_auto_settings;
    const migrated = lastUsed?.enabled === true && Array.isArray(lastUsed.category_path) && lastUsed.category_path.length === 2 && lastUsed.category_path.every(name => typeof name === "string" && name) && typeof lastUsed.video_type === "string" && lastUsed.video_type
      ? {enabled: true, parent: {name: lastUsed.category_path[0]}, product: {name: lastUsed.category_path[1]}, type: {name: lastUsed.video_type}} : null;
    const remembered = Object.prototype.hasOwnProperty.call(saved, auto.connection_key) ? saved[auto.connection_key] : migrated;
    restoreStarionAutoChoice(auto, previousKey === auto.connection_key ? draftChoice : remembered);
    auto.phase = "ready";
    if (!auto.touched) auto.enabled = wizardSourceStep(w) && (typeof remembered?.enabled === "boolean" ? remembered.enabled : true);
  } catch {
    auto.phase = "error";
    auto.connection_key = null;
    if (!auto.touched) auto.enabled = false;
  }
  redraw();
}

function starionAutoPayload(w = state.wizard) {
  const auto = w?.starion_auto_ui;
  if (!auto?.enabled) return { enabled: false };
  const solo = macSoloWizard() && w === state.wizard;
  if (!solo && (auto.phase !== "ready" || !auto.connection_key)) throw new Error("当前星策会话不可用，无法读取推送目录。可关闭自动推送后继续导出。");
  const { parent, product, type } = starionAutoChoice(auto);
  if (solo && (!parent || !product)) throw new Error("请选择产品分类。");
  if (solo && !type) throw new Error("请选择视频类型。");
  if (!parent || !product || !type) throw new Error("请选择产品分类的两层目录和视频类型，或关闭自动推送后继续纯导出。");
  return { enabled: true, category_path: [parent.name, product.name], video_type: type.name,
    ...(solo ? {} : { connection_key: auto.connection_key }) };
}

function renderStarionAutoSettings(w) {
  const auto = w.starion_auto_ui;
  if (!auto) return "";
  const parent = auto.category_index === "" ? null : auto.categories[Number(auto.category_index)];
  const options = (items, selected) => '<option value="">请选择</option>' + (items || []).map((item, index) => `<option value="${index}" ${String(index) === selected ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("");
  return `<div class="card-flat" style="flex:1 1 520px;min-width:0;padding:12px 16px;background:var(--panel-soft);border:1px solid var(--border,#dfe4ed);border-radius:12px">
    <label style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-starion-auto="enabled" ${auto.enabled ? "checked" : ""}>导出完成后自动推送到星策</label>
    <p class="field-help" style="margin:4px 0;font-size:12px">本批全部成片导出成功后，按本计划所选分类与视频类型自动推送。</p>
    <p class="field-help" role="status">${auto.phase === "loading" ? "正在读取后台连接和完整目录…" : auto.phase === "ready" ? "后台已连接。请确认两层产品分类和视频类型；有效的上次选择会自动带出。" : "当前星策会话不可用。可重新读取推送目录，或关闭自动推送后继续导出。"}</p>
    ${auto.enabled ? `<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px"><div class="field" style="flex:1 1 140px;min-width:0"><label>产品分类 · 第一级</label><select class="select" data-starion-auto="category_index" ${auto.phase !== "ready" ? "disabled" : ""}>${options(auto.categories, auto.category_index)}</select></div><div class="field" style="flex:1 1 140px;min-width:0"><label>产品分类 · 产品</label><select class="select" data-starion-auto="product_index" ${!parent || auto.phase !== "ready" ? "disabled" : ""}>${options(parent?.children, auto.product_index)}</select></div><div class="field" style="flex:1 1 160px;min-width:0"><label>视频类型</label><select class="select" data-starion-auto="type_index" ${auto.phase !== "ready" ? "disabled" : ""}>${options(auto.video_types, auto.type_index)}</select></div></div>` : ""}
    <button type="button" class="button ghost" data-action="retry-starion-auto" ${auto.phase === "loading" ? "disabled" : ""}>${auto.phase === "loading" ? "读取中…" : "重新读取后台目录"}</button>
  </div>`;
}

const WIZARD_EXPORT_OPTIONS = {
  resolution: { id: "wizardResolution", label: "输出分辨率", items: [
    ["1080x1920", "1080 × 1920"], ["720x1280", "720 × 1280"], ["original", "以素材 A 为基准"],
  ] },
  output_format: { id: "wizardOutputFormat", label: "输出格式", items: [
    ["mp4", "MP4 · H.264（推荐）"], ["mov", "MOV · H.264"],
  ] },
};

function renderSoloPicker({ id, kind, label, selected, content, required = false }) {
  return `<div class="field">
    <span id="${id}Label" class="solo-field-label">${label}${required ? '<span class="required" aria-hidden="true"> *</span>' : ""}</span>
    <details class="solo-catalog-picker" data-solo-catalog="${kind}">
      <summary id="${id}" class="input solo-catalog-trigger" aria-labelledby="${id}Label ${id}Value">
        <span id="${id}Value" class="solo-catalog-value ${selected ? "" : "is-placeholder"}" title="${escapeAttr(selected)}">${escapeHtml(selected || "请选择")}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div class="solo-catalog-menu ${kind === "category" ? "is-cascade" : ""}">${content}</div>
    </details>
  </div>`;
}

function renderSoloPickerOptions(items, selected, action, attributes = "") {
  return items.map(([value, label]) =>
    `<button type="button" class="solo-catalog-option" data-action="${action}" data-value="${escapeAttr(value)}" ${attributes} aria-pressed="${value === selected}">${escapeHtml(label)}</button>`
  ).join("");
}

function renderSoloCatalogPicker(auto, kind) {
  const { parent, product, type } = starionAutoChoice(auto);
  if (kind === "category") {
    return renderSoloPicker({
      id: "soloProductCategory", kind, label: "产品分类",
      selected: product && parent ? `${parent.name} / ${product.name}` : "", required: true,
      content: `<div class="solo-catalog-list" aria-label="一级产品分类">
        ${auto.categories.map((item, index) => `<button type="button" class="solo-catalog-option" data-action="solo-category-parent" data-value="${index}">${escapeHtml(item.name)} <span aria-hidden="true">›</span></button>`).join("")}
      </div><div class="solo-catalog-list" data-solo-products aria-label="二级产品分类"></div>`,
    });
  }
  return renderSoloPicker({
    id: "soloVideoType", kind, label: "视频类型", selected: type?.name, required: true,
    content: `<div class="solo-catalog-list" aria-label="视频类型">
      ${renderSoloPickerOptions(auto.video_types.map((item, index) => [String(index), item.name]), auto.type_index, "solo-video-type")}
    </div>`,
  });
}

function renderSoloProducts(picker, parentIndex) {
  const auto = state.wizard.starion_auto_ui;
  const parent = auto.categories[parentIndex];
  if (!parent) return;
  picker.querySelectorAll('[data-action="solo-category-parent"]').forEach(button => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.value) === parentIndex));
  });
  const products = picker.querySelector("[data-solo-products]");
  products.innerHTML = renderSoloPickerOptions(
    (parent.children || []).map((item, index) => [String(index), item.name]),
    String(parentIndex) === auto.category_index ? auto.product_index : "",
    "solo-category-product", `data-parent="${parentIndex}"`,
  ) || '<p class="muted solo-catalog-empty">该分类下暂无产品选项</p>';
  products.scrollTop = 0;
}

function selectSoloCatalogOption(button) {
  const w = state.wizard;
  const auto = w.starion_auto_ui;
  const picker = button.closest("[data-solo-catalog]");
  const { action, value } = button.dataset;
  const kind = picker.dataset.soloCatalog;
  if (action === "solo-category-parent") {
    renderSoloProducts(picker, Number(value));
    positionSoloPicker(picker);
    if (button.matches(":focus-visible")) picker.querySelector('[data-action="solo-category-product"]')?.focus();
    return;
  }
  if (action === "solo-category-product") {
    const parent = Number(button.dataset.parent);
    if (!auto.categories[parent]?.children?.[Number(value)]) return;
    auto.category_index = String(parent);
    auto.product_index = value;
    rememberSoloStarionCategory(auto);
    auto.touched = true;
  } else if (action === "solo-video-type") {
    auto.type_index = value;
    auto.touched = true;
  } else {
    w[kind] = value;
    if (kind === "resolution") invalidatePreparedC();
  }
  picker.open = false;
  renderWizard();
  recordSoloDraftEdit();
  document.querySelector(`[data-solo-catalog="${kind}"] summary`)?.focus({ preventScroll: true });
}

function renderSoloAutoOutput(w) {
  const auto = w.starion_auto_ui;
  return `<div class="solo-auto-output">
    <label class="solo-push-toggle"><input type="checkbox" data-starion-auto="enabled" ${auto.enabled ? "checked" : ""}>自动推送到星策成片</label>
    ${auto.enabled ? `<div class="form-grid solo-catalog-fields">${renderSoloCatalogPicker(auto, "category")}${renderSoloCatalogPicker(auto, "type")}</div>` : ""}
  </div>`;
}

function renderStarionAutoConfirmation(w) {
  const solo = macSoloWizard();
  if (!w.starion_auto_ui?.enabled) return solo ? "" : '<div class="recommendation span-2">星策自动推送：关闭，本计划仅导出成片。</div>';
  try {
    const auto = starionAutoPayload(w);
    return `<div class="${solo ? "solo-confirm-push" : "recommendation span-2"}"><strong>星策自动推送：${escapeHtml(auto.category_path.join(" → "))} · ${escapeHtml(auto.video_type)}</strong>${solo ? "" : "<br>本批全部成片导出成功后，按以上设置自动推送到星策。"}</div>`;
  } catch {
    return `<div class="recommendation span-2" role="alert">自动推送配置尚未完整，请返回${macSoloWizard() ? "第一步的「输出设置」" : "「选择素材」"}选择两层分类与视频类型，或关闭自动推送。</div>`;
  }
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function formatDetailedDuration(seconds) {
  const raw = Math.max(0, Number(seconds) || 0);
  const total = Math.ceil(raw);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}分${String(rest).padStart(2, "0")}秒（${Math.ceil(raw * 1000) / 1000}秒）`;
}

function formatSoloDuration(seconds) {
  const whole = Math.floor(seconds);
  const minute = Math.floor(whole / 60);
  const second = whole % 60;
  return `${minute}分${String(second).padStart(2, "0")}秒（${whole} 秒）`;
}

function formatDate(value) {
  return value ? String(value).replace("T", " ") : "—";
}

const transitionMeta = {
  none: { title: "不添加", description: "直接切换", preview: "none" },
  backstage: { title: "后台切换", description: "暗场切换画面", preview: "backstage" },
  pushin: { title: "推近", description: "向前推进切换", preview: "pushin" },
  blur: { title: "横移模糊", description: "横向运动模糊", preview: "blur" },
  glare: { title: "眩光", description: "亮光闪过切换", preview: "glare" },
};

function transitionPreview(type) {
  return `<span class="transition-visual ${transitionMeta[type]?.preview || "none"}">
    <i class="transition-shot shot-a">A</i><i class="transition-shot shot-b">B</i><i class="transition-flare"></i>
  </span>`;
}

function transitionEdgeEditor(edge, label) {
  const setting = state.wizard.transitions[edge] ||= {type:"none",duration:0.8};
  return `<div class="transition-edge-card">
    <div class="transition-edge-head">
      <div><strong>${label}</strong><span>单独选择是否添加以及使用哪一种效果</span></div>
      <label>转场时长
        <input class="input transition-duration" type="number" min="0.1" max="3" step="0.1"
          data-transition-duration="${edge}" value="${Number(setting.duration || 0.8).toFixed(1)}" ${setting.type === "none" ? "disabled" : ""}>
        <em>秒</em>
      </label>
    </div>
    <div class="transition-choice-grid">
      ${Object.entries(transitionMeta).map(([type, meta]) => `
        <button class="transition-choice ${setting.type === type ? "selected" : ""}"
          data-action="select-edge-transition" data-edge="${edge}" data-transition="${type}">
          ${transitionPreview(type)}
          <strong>${meta.title}</strong><small>${meta.description}</small>
        </button>`).join("")}
    </div>
  </div>`;
}

function transitionSection() {
  const w = state.wizard;
  return `<div class="span-2 transition-section">
    <div class="section-heading">
      <div><h3>分段转场设置</h3><p>相邻素材组之间可以分别设计；默认时长 0.8 秒，选择“不添加”就是直接拼接。</p></div>
      <span class="status-badge processing">动态效果预览</span>
    </div>
    <div class="transition-edge-list">
      ${sourceEdges(w).map(([edge,label])=>transitionEdgeEditor(edge,label)).join("")}
    </div>
    <p class="transition-help">预览卡片用于展示运动方向；最终转场会在一次成片导出时直接应用，不创建中间视频。</p>
  </div>`;
}

function transitionSummary() {
  const w = state.wizard;
  const edges = sourceEdges(w);
  return edges.map(([edge, label]) => {
    const setting = w.transitions[edge] || {type:"none",duration:0.8};
    return `${label}：${transitionMeta[setting.type]?.title || "不添加"}${setting.type === "none" ? "" : ` ${Number(setting.duration).toFixed(1)}秒`}`;
  }).join("；");
}

function transitionInfoPanel() {
  const w = state.wizard;
  const edges = sourceEdges(w);
  return `<div class="confirm-transition-panel">
    <strong>转场信息</strong>
    <div class="confirm-transition-list">
      ${edges.map(([edge, label]) => {
        const setting = w.transitions[edge] || {type:"none",duration:0.8};
        const enabled = setting.type !== "none";
        const detail = enabled
          ? `${transitionMeta[setting.type]?.title || "转场"} · ${Number(setting.duration || 0.8).toFixed(1)} 秒`
          : "不添加";
        return `<div><span>${label}</span><b class="${enabled ? "enabled" : "disabled"}">${escapeHtml(detail)}</b></div>`;
      }).join("")}
    </div>
  </div>`;
}

const RESOURCE_TIMEOUT_MS = 12000;
const RESPONSE_DIAGNOSTIC_KEY = "autocut.response-diagnostics.v2";
const diagnosticRouteWords = new Set("api cbridge health system plans combinations batches queue config scan direct creation-requests workflow sequence-state preferences folder-history settings watermark-assets watermark-template watermark-presets watermark layouts presets tags status pause resume target regenerate video audio music bgm tracks library fonts recovery diagnostics response lifecycle shutdown platforms export publish matrix next batch :id :value".split(" "));
const diagnosticPhases = new Set("api.read api.write create.preflight create.scan create.submit create.resume create.receipt plans.list plans.detail plans.matrix upstream.read route.handle".split(" "));
let pendingResponseDiagnostics = [];
let flushingResponseDiagnostics = false;
function safeClientDiagnostic(event) {
  if (!event || typeof event !== "object") return null;
  const path = String(event.endpoint || "").split("?")[0];
  if (!/^\/(?:api\/|health$)/.test(path)) return null;
  const mime = String(event.content_type || "").split(";")[0].trim().toLowerCase();
  const codes = "RESPONSE_INVALID RESPONSE_SHAPE_INVALID REQUEST_TIMEOUT REQUEST_INTERRUPTED HTTP_ERROR UPSTREAM_RESPONSE_INVALID UPSTREAM_RESPONSE_SHAPE_INVALID UPSTREAM_UNAVAILABLE UPSTREAM_TIMEOUT CREATION_UNCERTAIN CREATION_ID_INVALID INTERNAL_RESPONSE_ERROR HANDLER_FAILED EMPTY_RESPONSE".split(" ");
  return {at:Number.isFinite(Date.parse(String(event.at || ""))) ? new Date(event.at).toISOString() : new Date().toISOString(),endpoint:path.split("/").map(part => !part || diagnosticRouteWords.has(part) ? part : /^\d+$/.test(part) ? ":id" : ":value").join("/").slice(0,180),
    phase:diagnosticPhases.has(event.phase) ? event.phase : "api.read",stage:["request","response-body","handler"].includes(event.stage) ? event.stage : "response-body",
    method:["GET","POST","PUT","PATCH","DELETE","HEAD"].includes(event.method) ? event.method : "GET",status:Number.isInteger(event.status) && event.status >= 100 && event.status <= 599 ? event.status : 0,
    content_type:["application/json","text/html","text/plain","application/problem+json"].includes(mime) ? mime : mime ? "other" : "",code:codes.includes(event.code) ? event.code : "HTTP_ERROR",
    request_id:/^[a-zA-Z0-9_-]{1,160}$/.test(String(event.request_id || "")) ? event.request_id : "",elapsed_ms:Math.max(0,Math.min(3600000,Math.round(Number(event.elapsed_ms) || 0)))};
}
try { const saved = JSON.parse(localStorage.getItem(RESPONSE_DIAGNOSTIC_KEY) || "[]"); if (Array.isArray(saved)) pendingResponseDiagnostics = saved.slice(-32).map(safeClientDiagnostic).filter(Boolean); } catch {}
function persistResponseDiagnostics() { try { localStorage.setItem(RESPONSE_DIAGNOSTIC_KEY,JSON.stringify(pendingResponseDiagnostics)); } catch {} }
async function flushResponseDiagnostics() {
  if (flushingResponseDiagnostics || !pendingResponseDiagnostics.length) return;
  flushingResponseDiagnostics = true;
  try {
    // At most 32 metadata-only events, four per bounded POST. Keep unsent events
    // across restart when the same service that failed cannot receive diagnostics.
    for (let sent = 0; pendingResponseDiagnostics.length && sent < 32; sent += 4) {
      const batch = pendingResponseDiagnostics.slice(0,4);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(),2000);
      try {
        const response = await fetch("/api/diagnostics/response",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({events:batch}),signal:controller.signal,keepalive:true});
        if (!response.ok || (await response.json())?.recorded !== true) break;
        for (const event of batch) { const index = pendingResponseDiagnostics.indexOf(event); if (index >= 0) pendingResponseDiagnostics.splice(index,1); }
        persistResponseDiagnostics();
      } catch { break; } finally { clearTimeout(timer); }
    }
  } finally { flushingResponseDiagnostics = false; }
}

function requestFailure(path, method, options, message, response, code) {
  const error = new Error(message);
  const requestId = options.diagnosticRequestId || (options.body && typeof options.body === "object" ? options.body.creation_request_id || "" : "");
  const diagnostic = safeClientDiagnostic({endpoint:path,method,status:response?.status || 0,content_type:response?.headers?.get?.("content-type") || "",code,request_id:requestId,
    phase:options.diagnosticPhase,stage:options.diagnosticStage || (response ? "response-body" : "request"),elapsed_ms:Date.now() - (options.diagnosticStarted || Date.now())});
  error.requestUncertain = method === "POST" && path === "/api/cbridge/direct/plans";
  error.responseDiagnostic = diagnostic;
  state.lastResponseDiagnostic = diagnostic;
  if (diagnostic) { pendingResponseDiagnostics.push(diagnostic); pendingResponseDiagnostics = pendingResponseDiagnostics.slice(-32); persistResponseDiagnostics(); void flushResponseDiagnostics(); }
  return error;
}

function requireResource(key) {
  const status = state.resourceStatus[key];
  if (status && status.phase !== "ready") throw new Error(bootstrapResources[key].label + "尚未恢复，请先点击对应的重试；当前草稿已保留。");
}

const macDemoSessions = { queue: null, push: null };

function isPublicSnapshot() {
  const module = state.view === "plans" ? "queue" : state.view;
  return (module === "queue" || module === "push") && !macDemoSessions[module];
}
function snapshotDisabled() {
  return isPublicSnapshot() ? 'disabled title="真实记录为只读。打开模拟数据可体验操作。"' : '';
}

function macDemoPath(path) {
  const section = state.view === "plans" ? "queue" : state.view;
  const token = macDemoSessions[section];
  if (!token) return null;
  const routes = section === "push"
    ? /^\/api\/starion\/push\/plans(?:\/|$)/
    : /^\/api\/(?:batches|plans|automation)(?:[/?]|$)|^\/api\/cbridge\/(?:direct\/(?:status|plans)|plans)(?:[/?]|$)|^\/api\/combinations\/\d+\/output$/;
  return routes.test(path) ? `/api/demo/${token}${path}` : null;
}

function macDemoToggle(section) {
  if (!macLocal || windowsLocal) return "";
  return `<label class="workspace-mode-switch mac-demo-toggle">
    <input type="checkbox" role="switch" data-demo-section="${section}" aria-label="模拟数据" ${macDemoSessions[section] ? "checked" : ""}>
    <i aria-hidden="true"></i><span>模拟数据</span>
  </label>`;
}

async function requestJson(path, options = {}, bridge = false) {
  const method = String(options.method || "GET").toUpperCase();
  options = {...options,diagnosticStarted:Date.now(),diagnosticPhase:options.diagnosticPhase || (method === "GET" ? "api.read" : "api.write"),
    diagnosticRequestId:options.body?.creation_request_id || options.diagnosticRequestId || globalThis.crypto?.randomUUID?.() || `read-${Date.now()}-${Math.random().toString(16).slice(2)}`};
  if (method !== "GET") {
    if (path.includes("watermark-presets") || path.includes("/layouts/presets/")) requireResource("watermarkPresets");
    if (path === "/api/settings/watermark-template") requireResource("watermarkTemplate");
    if (path === "/api/cbridge/watermark/layouts") requireResource("watermarkLayouts");
  }
  const { timeoutMs = method === "GET" ? RESOURCE_TIMEOUT_MS : 120000, diagnosticStarted, diagnosticPhase, diagnosticRequestId, ...requestOptions } = options;
  const controller = new AbortController();
  const config = { ...requestOptions, signal: controller.signal, headers: { Accept:"application/json", "x-autocut-phase":diagnosticPhase,"x-autocut-request-id":diagnosticRequestId, ...(options.headers || {}) } };
  if (config.body && typeof config.body !== "string") {
    config.headers["Content-Type"] = "application/json";
    config.body = JSON.stringify(config.body);
  }
  let timer, response, timedOut = false;
  const failure = (message, code, uncertain) => Object.assign(new Error(message),{responseCode:code,...(uncertain === undefined ? {} : {requestUncertain:uncertain})});
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(failure("请求超时，当前内容已保留，请重试。","REQUEST_TIMEOUT"));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([timeout, (async () => {
      response = await fetch(macDemoPath(path) || (bridge ? cBridgeBase : "") + path, config);
      if ([204,205].includes(response.status)) { void flushResponseDiagnostics(); return {}; }
      let payload;
      try { payload = await response.json(); }
      catch {
        const message=path==="/health" ? "计划服务暂未返回有效状态，当前草稿已保留，请稍后重试。" : method==="POST"&&path==="/api/cbridge/direct/plans" ? "创建结果暂未读取，正在核对这条计划。" : "这项数据暂未读取，请稍后重试刷新。";
        throw failure(message,"RESPONSE_INVALID");
      }
      if (!response.ok) {
        const reason = typeof payload?.error === "string" ? payload.error : "";
        const readable = /[\u4e00-\u9fff]/.test(reason) && !/Traceback|Exception|Error:|sqlite|\n\s+at\s/i.test(reason);
        const error=failure(readable ? reason : "这项内容暂时无法读取，请稍后重试。",String(payload?.code||"HTTP_ERROR"),method==="POST"&&path==="/api/cbridge/direct/plans"&&response.status>=500);
        throw error;
      }
      if (payload === null || typeof payload !== "object") throw failure("服务返回数据格式异常，当前内容已保留，请重试。","RESPONSE_SHAPE_INVALID");
      void flushResponseDiagnostics();
      return payload;
    })()]);
  } catch (error) {
    const code = timedOut ? "REQUEST_TIMEOUT" : error.responseCode || "REQUEST_INTERRUPTED";
    const message = timedOut ? "请求超时，当前内容已保留，请重试。" : error.responseCode ? error.message : "本地服务暂时无法通信，请检查启动状态后重试。";
    const reported = requestFailure(path,method,options,message,response,code);
    if (error.requestUncertain !== undefined) reported.requestUncertain = error.requestUncertain;
    throw reported;
  } finally { clearTimeout(timer); }
}

async function api(path, options = {}) { return requestJson(path, options); }
async function cBridgeApi(path, options = {}) { return requestJson(path, options, true); }

function sleep(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function nextVisualFrame() {
  return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
}

function beginButtonFeedback(button) {
  if (!button || button.disabled || button.dataset.actionPending === "1") return false;
  button.dataset.actionPending = "1";
  button.classList.add("is-pending");
  button.setAttribute("aria-busy", "true");
  return true;
}

function endButtonFeedback(button) {
  if (!button) return;
  window.setTimeout(() => {
    button.classList.remove("is-pending");
    button.removeAttribute("aria-busy");
    delete button.dataset.actionPending;
  }, 90);
}

function invalidatePreparedC() {
  if (!state.wizard) return;
  state.wizard.preparedC = null;
}

function seededShuffle(items, seedText) {
  let seed = 2166136261;
  for (const character of seedText) {
    seed ^= character.charCodeAt(0);
    seed = Math.imul(seed, 16777619);
  }
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const swapIndex = Math.abs(seed) % (index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function combinationSeed(wizard) {
  return [
    wizard.name || "", wizard.start_sequence || "",
    wizard.folder_a || "", wizard.folder_b || "",
    ...SOURCE_KEYS.slice(2).map(key=>wizard["folder_"+key] || ""),
  ].join("|");
}

function seededRepeatingChoices(items, count, seedText) {
  if (!items.length || count <= 0) return Array(Math.max(0, count)).fill(null);
  const choices = Array.from({ length: count }, (_, index) => items[index % items.length]);
  return seededShuffle(choices, seedText);
}

function theoreticalCombinationCount(wizard) {
  return workflowLogic.combinationCount(enabledSourceSegments(wizard).map(key=>selectedMaterialItems(key,wizard)),wizard.priority_preset,fixedGroupIndices(wizard));
}
function availableCombinationCount(wizard) {
  return workflowLogic.combinationCapacity(enabledSourceSegments(wizard).map(key=>selectedMaterialItems(key,wizard)),wizard.priority_preset,fixedGroupIndices(wizard));
}
function buildThreePartPreview(wizard) {
  const segments=enabledSourceSegments(wizard);
  const sourceItems=segments.map(key=>selectedMaterialItems(key,wizard));
  const theoretical=theoreticalCombinationCount(wizard);
  const capacity=availableCombinationCount(wizard);
  const excluded=new Set((wizard.excluded_combinations||[]).map(item=>item.occurrence_id).filter(Boolean));
  const targetCount=Math.max(1,Math.min(Number(wizard.target_count)||1,capacity));
  const firstBatchCount=Math.max(0,Math.min(Number(wizard.first_batch_count)||0,targetCount));
  const combinations=workflowLogic.buildCombinations({sourceItems,preset:wizard.priority_preset,fixedGroups:fixedGroupIndices(wizard),seed:combinationSeed(wizard),limit:Math.min(capacity,targetCount+excluded.size),firstBatchCount});
  const planned=[];
  for(const item of combinations) {
    const occurrence_id=JSON.stringify(SOURCE_KEYS.map(key=>materialPathKey(materialItemPath(item[key],key,wizard))));
    if(excluded.has(occurrence_id)) continue;
    const row={occurrence_id,sequence:planned.length+1,customized:false};
    SOURCE_KEYS.forEach(key=>{
      const material=item[key]; const index=segments.indexOf(key); const pool=sourceItems[index]||[];
      row[key]=material ? material.label || key.toUpperCase()+(pool.indexOf(material)+1) : '';
      row[key+'_name']=material?.display_name || material?.file_name || material?.name || '';
      row[key+'_path']=materialItemPath(material,key,wizard);
      row[key+'_duration']=Number(material?.duration||0);
    });
    planned.push(row); if(planned.length>=targetCount) break;
  }
  const preview=planned.slice(0,firstBatchCount); const coverage={};
  segments.forEach((key,i)=>{coverage[key]=new Set(preview.map(row=>row[key+'_path'])).size;coverage[key+'_total']=sourceItems[i].length;});
  return {is_three_part:segments.length>=3,is_four_part:segments.length>=4,theoretical_count:wizard.priority_preset==='custom_fixed'?theoretical:Math.max(0,theoretical-excluded.size),available_count:Math.max(0,capacity-excluded.size),target_count:planned.length,first_batch_count:firstBatchCount,coverage,recommendation:{message:priorityPresetMeta(wizard)[wizard.priority_preset]?.description||''},planned,preview,basis:previewBasis(wizard)};
}

function previewBasis(wizard) {
  return JSON.stringify([wizard.priority_preset, wizard.priority_preset === "custom_fixed" ? fixedGroupIndices(wizard) : null, ...["a", "b", "c", "d", "e", "f", "g", "h"].map(segment => (
    selectedMaterialItems(segment, wizard).map(item => materialPathKey(materialItemPath(item, segment, wizard)))
  ))]);
}

function plannedPreviewRows(wizard = state.wizard) {
  return wizard?.preview?.planned || wizard?.preview?.preview || [];
}

function currentBatchPreviewRows(wizard = state.wizard) {
  return plannedPreviewRows(wizard).slice(0, Math.max(0, Number(wizard.first_batch_count) || 0));
}

function synchronizePreview(wizard = state.wizard) {
  const preview = wizard.preview;
  if (!preview) return;
  const rows = plannedPreviewRows(wizard);
  rows.forEach((row, index) => { row.sequence = index + 1; });
  const analysis = workflowLogic.analyzeDuplicates(rows, wizard.priority_preset);
  const batchAnalysis = workflowLogic.analyzeDuplicates(currentBatchPreviewRows(wizard), wizard.priority_preset);
  const visibleAnalysis = !wizard.preview_view || wizard.preview_view === "first" ? batchAnalysis : analysis;
  // Derived flags are reset on every scan so resolving a duplicate clears red.
  rows.forEach((row, index) => {
    const duplicate = visibleAnalysis.byIndex.get(index);
    row.duplicate_of = duplicate ? rows[duplicate.firstIndex].sequence : null;
    row.duplicate_segment = duplicate ? row.last_modified_segment || "" : "";
  });
  // If the edited row is the first occurrence, it still needs a red material
  // marker even though the later occurrence carries the actionable duplicate badge.
  visibleAnalysis.duplicates.forEach(({index, firstIndex}) => {
    if (!rows[firstIndex].duplicate_of) rows[firstIndex].duplicate_of = rows[index].sequence;
    for (const position of [index, firstIndex]) {
      if (rows[position].last_modified_segment) rows[position].duplicate_segment = rows[position].last_modified_segment;
    }
  });
  preview.planned = rows;
  preview.analysis = analysis;
  preview.batch_analysis = batchAnalysis;
  wizard.target_count = rows.length;
  wizard.first_batch_count = Math.max(0, Math.min(Number(wizard.first_batch_count) || 0, rows.length));
  preview.target_count = wizard.target_count;
  preview.first_batch_count = wizard.first_batch_count;
  preview.preview = rows.slice(0, wizard.first_batch_count);
  preview.coverage ||= {};
  for (const segment of ["a", "b", "c", "d", "e", "f", "g", "h"]) preview.coverage[segment] = new Set(preview.preview.map(row => row[`${segment}_path`]).filter(Boolean)).size;
}

function visiblePreviewEntries(wizard = state.wizard) {
  return plannedPreviewRows(wizard).map((row, index) => ({row, index})).filter(({row, index}) => (
    wizard.preview_view === "all" || (wizard.preview_view === "duplicates" ? Boolean(row.duplicate_of || row.duplicate_segment) : index < Number(wizard.first_batch_count || 0))
  ));
}

function removePreviewOccurrences(indices, { allowEmpty = false } = {}) {
  const wizard = state.wizard;
  const rows = plannedPreviewRows(wizard);
  const removed = new Set(indices);
  if (!allowEmpty && removed.size >= rows.length) throw new Error("当前只剩一条组合，不能全部删除。");
  const firstBatch = Number(wizard.first_batch_count || 0);
  const remainingRows = rows.filter((row, index) => !removed.has(index));
  const removedFromFirstBatch = [...removed].filter(index => index >= 0 && index < firstBatch).length;
  wizard.excluded_combinations ||= [];
  rows.forEach((row, index) => {
    row.occurrence_id ||= `manual:${index}:${workflowLogic.combinationKey(row, "random")}`;
    if (removed.has(index)) wizard.excluded_combinations.push({occurrence_id: row.occurrence_id});
  });
  wizard.first_batch_count = Math.max(0, firstBatch - removedFromFirstBatch);
  if (macSoloWizard() && removedFromFirstBatch) wizard.solo_first_batch_edited = true;
  wizard.preview.planned = remainingRows;
  wizard.preview_has_overrides = true;
  synchronizePreview(wizard);
}

function deduplicatePreview() {
  const wizard = state.wizard;
  const rows = plannedPreviewRows(wizard);
  const analysis = workflowLogic.analyzeDuplicates(rows, wizard.priority_preset);
  if (!analysis.duplicateCount) { toast("当前全部组合唯一，无需去重。", "success"); return; }
  const retained = [...new Set(analysis.duplicates.map(item => rows[item.firstIndex].sequence))];
  const deleted = analysis.duplicates.map(item => rows[item.index].sequence);
  if (!window.confirm(`一键去重：保留首次出现的组合。\n保留序号：${retained.join("、")}（以及其他唯一行）\n删除序号：${deleted.join("、")}\n\n只移出当前计划，不会删除原始素材。是否继续？`)) return;
  removePreviewOccurrences(analysis.duplicates.map(item => item.index));
  renderWizard();
  toast(`已移除 ${deleted.length} 条重复组合，保留 ${wizard.target_count} 条唯一组合。`, "success");
}

function previewRowDuration(item) {
  return SOURCE_KEYS.reduce(
    (total, segment) => total + Math.max(0, Number(item?.[`${segment}_duration`] || 0)),
    0,
  );
}

function previewDurationStatus(item, limit = MAX_EXPORT_DURATION_SECONDS) {
  const seconds = previewRowDuration(item);
  const segments = SOURCE_KEYS.filter(segment => item?.[`${segment}_path`]);
  const known = segments.length > 0 && segments.every(segment => {
    const duration = Number(item[`${segment}_duration`]);
    return Number.isFinite(duration) && duration > 0;
  });
  const exceeded = known && seconds > limit;
  return { seconds, known, exceeded };
}

function durationCheckSummary(rows, title = "成片时长检查") {
  const statuses = (rows || []).map(row => previewDurationStatus(row));
  const passed = statuses.filter((item) => item.known && !item.exceeded).length;
  const exceeded = statuses.filter((item) => item.exceeded).length;
  const unknown = statuses.filter((item) => !item.known).length;
  return `<div class="duration-check-summary ${exceeded ? "has-overdue" : "all-clear"}">
    <div class="duration-check-icon">${exceeded ? "×" : "✓"}</div>
    <div><strong>${title}</strong><p>共 ${statuses.length} 条，${passed} 条未超过 4分59秒，${exceeded} 条超过 4分59秒${unknown ? `，${unknown} 条暂未读取时长` : ""}。</p></div>
  </div>`;
}

function renderSoloCombinationDuration(status) {
  const tone = status.exceeded ? "exceeded" : status.known ? "passed" : "unknown";
  const caption = status.exceeded ? "超长" : status.known ? "通过" : "时长待确认";
  const nearLimit = status.exceeded && Math.floor(status.seconds) === MAX_EXPORT_DURATION_SECONDS;
  return `<div class="solo-combination-metrics ${tone}">
    <span class="solo-combination-status" ${nearLimit ? 'title="时长按整秒展示，原始时长超过 299 秒"' : ""}>${caption}</span>
    ${status.known ? `<span class="solo-combination-time">${formatSoloDuration(status.seconds)}</span>` : ""}
  </div>`;
}

function previewDurationBadge(item, rowIndex) {
  const status = previewDurationStatus(item);
  if (!status.known) return `<div class="preview-duration unknown"><i>!</i><span>时长读取中</span>
    <button class="preview-delete-combination" data-action="delete-preview-combination" data-row-index="${rowIndex}" title="从本次计划中删除这条组合">删除</button></div>`;
  return `<div class="preview-duration ${status.exceeded ? "exceeded" : "passed"}">
    <i>${status.exceeded ? "×" : "✓"}</i>
    <span>${formatDetailedDuration(status.seconds)}</span>
    <button class="preview-delete-combination" data-action="delete-preview-combination" data-row-index="${rowIndex}" title="从本次计划中删除这条组合">删除</button>
  </div>`;
}

function deletePreviewCombination(rowIndex) {
  const wizard = state.wizard;
  const preview = wizard?.preview;
  const rows = preview?.planned || preview?.preview || [];
  const row = rows[rowIndex];
  if (!row) throw new Error("没有找到要删除的组合。");
  if ((preview.planned || rows).length <= 1 || Number(preview.available_count ?? preview.theoretical_count ?? 0) <= 1) {
    throw new Error("当前只剩一条组合，不能全部删除。");
  }
  removePreviewOccurrences([rowIndex]);
  renderWizard();
  toast(`已删除这条待生成组合，目标数量同步为 ${wizard.target_count} 条；原始素材未删除。`, "success");
}

function overlengthEntries(picker = state.overlengthPicker) {
  if (!picker) return [];
  const rows = plannedPreviewRows(picker.wizard);
  const entries = picker.scopeIndices.map(index => ({ row: rows[index], index })).filter(entry => entry.row);
  return entries
    .filter(({ row }) => previewDurationStatus(row).exceeded);
}

function closeOverlengthPicker() {
  if (state.overlengthPicker) state.overlengthPicker.cancelled = true;
  const modal = document.getElementById("overlengthPickerModal");
  modal?.remove();
  state.overlengthPicker = null;
  if (modal) (document.querySelector('[data-action="open-overlength-picker"]:not(:disabled)') || document.getElementById("soloDurationTitle"))?.focus();
}

function syncOverlengthSelection() {
  const picker = state.overlengthPicker;
  if (!picker) return;
  const entries = overlengthEntries(picker);
  const available = new Set(entries.map(entry => entry.index));
  picker.selected = new Set([...picker.selected].filter(index => available.has(index)));
  const all = document.getElementById("overlengthSelectAll");
  if (all) {
    all.checked = entries.length > 0 && picker.selected.size === entries.length;
    all.indeterminate = picker.selected.size > 0 && picker.selected.size < entries.length;
    all.disabled = picker.busy || picker.loading || !entries.length;
  }
  const count = document.getElementById("overlengthSelectionCount");
  if (count) {
    count.querySelector("strong").textContent = picker.selected.size;
    count.querySelector("[data-overlength-total]").textContent = entries.length;
  }
  const replace = document.getElementById("replaceOverlengthButton");
  if (replace) replace.disabled = picker.busy || picker.loading || !picker.selected.size;
  const remove = document.getElementById("deleteOverlengthButton");
  if (remove) remove.disabled = picker.busy || picker.loading || !picker.selected.size;
}

function renderOverlengthPicker() {
  const picker = state.overlengthPicker;
  const backdrop = document.getElementById("overlengthPickerModal");
  if (!picker || !backdrop) return;
  const hadFocus = backdrop.contains(document.activeElement);
  const focusedId = hadFocus ? document.activeElement?.id : "";
  const entries = overlengthEntries(picker), pageSize = 40;
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  picker.page = Math.max(0, Math.min(picker.page, pageCount - 1));
  const page = entries.slice(picker.page * pageSize, (picker.page + 1) * pageSize);
  const template = document.createElement("template");
  template.innerHTML = `
    <div class="modal overlength-modal" role="dialog" aria-modal="true" aria-labelledby="overlengthTitle" aria-describedby="overlengthDescription" aria-busy="${picker.busy || picker.loading}">
      <div class="modal-header">
        <div><h2 id="overlengthTitle">处理超长组合</h2>
          <p id="overlengthDescription">勾选组合后，可批量替换或删除所选组合。</p>
        </div>
        <button type="button" class="icon-button" id="overlengthClose" data-action="close-overlength-picker" aria-label="${picker.busy ? "取消处理并关闭" : "关闭"}">×</button>
      </div>
      <div class="overlength-message" data-tone="${picker.messageTone || ""}" role="status">${escapeHtml(picker.message || (picker.loading ? "正在读取组合时长…" : ""))}</div>
      <div class="overlength-list">
        ${page.map(({row, index}) => `<label class="overlength-row ${picker.selected.has(index) ? "is-selected" : ""}">
            <input type="checkbox" data-overlength-index="${index}" ${picker.selected.has(index) ? "checked" : ""} ${picker.busy || picker.loading ? "disabled" : ""} aria-label="选择第${row.sequence}条组合">
            <strong>第 ${String(row.sequence).padStart(2, "0")} 条</strong>
            <span class="overlength-materials">
              ${SOURCE_KEYS.filter(key => row[key + "_path"]).map(key => {
                const name = row[key + "_name"] || "";
                const duration = formatDuration(row[key + "_duration"]);
                return `<span class="overlength-material" title="${escapeAttr(`${name} · ${duration}`)}"><b>${escapeHtml(row[key] || key.toUpperCase())}</b><span>${escapeHtml(name)}</span><small>${duration}</small></span>`;
              }).join("")}
            </span>
            <span class="overlength-duration">${(macSoloWizard() ? formatSoloDuration : formatDetailedDuration)(previewRowDuration(row))}</span>
          </label>`).join("") || `<div class="overlength-empty">${picker.loading ? "" : "当前范围没有已确认超过 4分59秒的组合。"}</div>`}
      </div>
      <div class="modal-footer overlength-footer">
        <div class="overlength-selection">
          <label class="source-select-all"><input type="checkbox" id="overlengthSelectAll"><span>全选</span></label>
          <span class="solo-source-selection" id="overlengthSelectionCount" aria-live="polite">已选择<strong>0</strong>/<span data-overlength-total>0</span></span>
        </div>
        <div class="spacer"></div>
        ${pageCount > 1 ? `<div class="overlength-pages"><button class="button ghost" data-action="overlength-page" data-delta="-1" ${picker.page === 0 || picker.busy ? "disabled" : ""}>上一页</button><span>${picker.page + 1} / ${pageCount}</span><button class="button ghost" data-action="overlength-page" data-delta="1" ${picker.page + 1 >= pageCount || picker.busy ? "disabled" : ""}>下一页</button></div>` : ""}
        <button type="button" class="button danger" id="deleteOverlengthButton" data-action="delete-overlength" disabled>删除</button>
        <button type="button" class="button primary" id="replaceOverlengthButton" data-action="replace-overlength" disabled>${picker.busy ? "正在替换…" : "一键替换素材"}</button>
      </div>
    </div>`;
  patchContent(backdrop, template.content);
  syncOverlengthSelection();
  if (hadFocus) {
    const focused = focusedId ? document.getElementById(focusedId) : null;
    (focused && !focused.disabled ? focused : backdrop.querySelector('[data-action="close-overlength-picker"]'))?.focus();
  }
}

async function openOverlengthPicker() {
  const wizard = state.wizard;
  if (!wizard?.preview || wizard.step !== 5) return;
  closeOverlengthPicker();
  const picker = { wizard, rows: plannedPreviewRows(wizard), scope: wizard.preview_view || "first", scopeIndices: visiblePreviewEntries(wizard).map(entry => entry.index), selected: new Set(), page: 0, busy: false, loading: true, cancelled: false, message: "" };
  state.overlengthPicker = picker;
  const backdrop = document.createElement("div");
  backdrop.id = "overlengthPickerModal";
  backdrop.className = "modal-backdrop";
  document.body.appendChild(backdrop);
  renderOverlengthPicker();
  backdrop.querySelector('[data-action="close-overlength-picker"]')?.focus();
  try { await ensurePreviewDurations(); }
  catch (error) { picker.message = `部分时长未能读取：${error.message}。这里只显示时长已经确认的超时长组合。`; }
  finally {
    picker.loading = false;
    if (state.overlengthPicker === picker && state.wizard === wizard) {
      const unknown = visiblePreviewEntries({ ...wizard, preview_view: picker.scope }).filter(({row}) => !previewDurationStatus(row).known).length;
      if (unknown && !picker.message) picker.message = `${unknown} 条组合时长尚未读全，暂未纳入此列表。`;
      picker.selected = new Set(overlengthEntries(picker).map(({ index }) => index));
      renderOverlengthPicker();
    }
  }
}

function showSoloEditorDialog({ title, description, details = [], confirmLabel, returnFocus = document.activeElement }) {
  const dialog = document.createElement("dialog");
  dialog.className = "modal solo-draft-dialog solo-editor-dialog";
  dialog.setAttribute("aria-labelledby", "soloEditorDialogTitle");
  dialog.setAttribute("aria-describedby", "soloEditorDialogDescription");
  dialog.innerHTML = `
    <form method="dialog">
      <div class="modal-header">
        <h2 id="soloEditorDialogTitle">${escapeHtml(title)}</h2>
        <button type="submit" class="icon-button" value="cancel" aria-label="关闭">×</button>
      </div>
      <div class="solo-editor-dialog-content">
        <p id="soloEditorDialogDescription">${escapeHtml(description)}</p>
        ${details.filter(Boolean).map(detail => `<p class="muted">${escapeHtml(detail)}</p>`).join("")}
      </div>
      <div class="modal-footer">
        <div class="spacer"></div>
        <button type="submit" class="button ghost" value="cancel" autofocus>取消</button>
        <button type="submit" class="button danger" value="confirm">${escapeHtml(confirmLabel)}</button>
      </div>
    </form>`;
  document.body.appendChild(dialog);
  return new Promise(resolve => {
    dialog.addEventListener("close", () => {
      const confirmed = dialog.returnValue === "confirm";
      dialog.remove();
      if (!confirmed && returnFocus?.isConnected) {
        const picker = returnFocus.closest("[data-solo-catalog]");
        if (picker) picker.open = true;
        returnFocus.focus({ preventScroll: true });
      }
      resolve(confirmed);
    }, { once: true });
    dialog.showModal();
  });
}

async function deleteOverlengthSelection() {
  const picker = state.overlengthPicker;
  if (!picker || picker.busy || picker.loading || !picker.selected.size) return;
  const wizard = picker.wizard;
  const rows = plannedPreviewRows(wizard);
  if (state.wizard !== wizard || rows !== picker.rows) throw new Error("组合清单已变化，请关闭后重新打开超时长列表。");
  const selected = new Set(overlengthEntries(picker).filter(entry => picker.selected.has(entry.index)).map(entry => entry.index));
  if (!selected.size) { syncOverlengthSelection(); return; }
  const emptiesPlan = selected.size === rows.length;
  const affected = `将从当前计划中删除所选的 ${selected.size} 条组合，保留原始素材文件。`;
  const emptyDetail = emptiesPlan ? "删除后计划为空，请返回上一步重新设置组合。" : "";
  const confirmed = macSoloWizard()
    ? await showSoloEditorDialog({ confirmLabel: "确认删除", title: "删除所选组合", description: affected, details: [emptyDetail], returnFocus: document.getElementById("deleteOverlengthButton") })
    : window.confirm(`${affected}\n${emptyDetail}`);
  if (!confirmed) return;
  if (state.overlengthPicker !== picker || state.wizard !== wizard || plannedPreviewRows(wizard) !== rows) throw new Error("组合清单已变化，本次未删除，请重新打开后再操作。");
  // The modal stores a snapshot of the opened scope. Preserve its surviving
  // rows by mapping old indices, rather than pulling other rows into the scope.
  const indexMap = new Map();
  let nextIndex = 0;
  rows.forEach((row, index) => { if (!selected.has(index)) indexMap.set(index, nextIndex++); });
  const scopeIndices = picker.scopeIndices.filter(index => indexMap.has(index)).map(index => indexMap.get(index));
  removePreviewOccurrences([...selected], { allowEmpty: true });
  invalidatePreparedC();
  picker.rows = plannedPreviewRows(wizard);
  picker.scopeIndices = scopeIndices;
  picker.selected.clear();
  picker.messageTone = "";
  picker.message = `已删除 ${selected.size} 条组合，计划剩余 ${wizard.target_count} 条，本批 ${wizard.first_batch_count} 条。${emptiesPlan ? "请关闭弹窗并返回上一步重新设置组合。" : ""}`;
  renderWizard();
  renderOverlengthPicker();
  toast(`已删除 ${selected.size} 条计划组合，原始素材保留。`, "success");
}

async function replaceOverlengthSelection() {
  const picker = state.overlengthPicker;
  if (!picker || picker.busy || picker.loading || !picker.selected.size) return;
  const wizard = picker.wizard;
  if (state.wizard !== wizard || plannedPreviewRows(wizard) !== picker.rows) {
    picker.message = "组合清单已变化，请关闭后重新打开超时长列表。";
    picker.messageTone = "warning";
    renderOverlengthPicker();
    return;
  }
  picker.busy = true;
  picker.message = "";
  picker.messageTone = "";
  renderOverlengthPicker();
  await nextVisualFrame();
  try {
    const segments = enabledSourceSegments(wizard);
    await Promise.all(segments.map(segment => ensureMaterialDurations(selectedMaterialItems(segment, wizard), segment)));
    if (picker.cancelled || state.overlengthPicker !== picker) return;
    const sourceItems = segments.map(segment => selectedMaterialItems(segment, wizard).map((item, index) => ({
      ...item, file_path: materialItemPath(item, segment, wizard), label: item.label || `${segment.toUpperCase()}${index + 1}`,
    })));
    const result = await workflowLogic.repairOverlengthCombinations({
      rows: picker.rows, selectedIndices: [...picker.selected], sourceItems,
      preset: wizard.priority_preset, fixedGroups: fixedGroupIndices(wizard), seed: combinationSeed(wizard), maxSeconds: MAX_EXPORT_DURATION_SECONDS,
      yieldControl: () => new Promise(resolve => setTimeout(resolve, 0)),
      isCancelled: () => picker.cancelled || state.overlengthPicker !== picker || state.wizard !== wizard,
    });
    if (result.cancelled || picker.cancelled || state.overlengthPicker !== picker) return;
    if (state.wizard !== wizard || plannedPreviewRows(wizard) !== picker.rows) throw new Error("组合清单已变化，本次结果未应用，请重新打开后重试。");
    wizard.preview.planned = result.rows;
    wizard.preview_has_overrides = true;
    invalidatePreparedC();
    synchronizePreview(wizard);
    picker.rows = result.rows;
    const replaced = result.replacedIndices.length;
    picker.selected = new Set(result.unresolved.map(item => item.index));
    picker.message = "";
    if (result.unresolved.length) {
      const reasons = new Map();
      for (const { reason } of result.unresolved) reasons.set(reason, (reasons.get(reason) || 0) + 1);
      const details = [...reasons].map(([reason, count]) => reasons.size > 1 ? `${count} 条：${reason}` : reason);
      picker.message = [`已替换 ${replaced} 条，仍有 ${result.unresolved.length} 条未能完成。`, ...details].join("\n");
      picker.messageTone = "warning";
    } else {
      picker.message = `已替换 ${replaced} 条，所选组合均不超过 4分59秒。`;
    }
    renderWizard();
  } catch (error) {
    picker.message = `素材替换失败。${error.message}`;
    picker.messageTone = "warning";
  } finally {
    picker.busy = false;
    if (state.overlengthPicker === picker) renderOverlengthPicker();
  }
}

async function ensurePreviewDurations(rows = macSoloWizard() ? currentBatchPreviewRows() : plannedPreviewRows()) {
  const missing = new Map();
  for (const row of rows) {
    for (const segment of SOURCE_KEYS) {
      const path = row[`${segment}_path`];
      const duration = Number(row[`${segment}_duration`]);
      if (!path || (Number.isFinite(duration) && duration > 0)) continue;
      if (!missing.has(path)) missing.set(path, []);
      missing.get(path).push({ row, segment });
    }
  }
  if (!missing.size) return;
  const paths = [...missing.keys()];
  for (let offset = 0; offset < paths.length; offset += 5000) {
    const result = await cBridgeApi("/api/cbridge/video-durations", {
      method: "POST",
      body: { paths: paths.slice(offset, offset + 5000) },
    });
    for (const item of result.items || []) {
      const duration = Number(item.duration);
      if (!Number.isFinite(duration) || duration <= 0) continue;
      for (const { row, segment } of missing.get(item.path) || []) {
        if (row[`${segment}_path`] === item.path) row[`${segment}_duration`] = duration;
      }
    }
  }
}

async function retrySoloConfirmationDurations(w) {
  if (w.preview_loading || state.busy) return;
  const rows = currentBatchPreviewRows(w);
  const folders = new Set();
  for (const row of rows) {
    for (const segment of SOURCE_KEYS) {
      const duration = Number(row[`${segment}_duration`]);
      if (row[`${segment}_path`] && (!Number.isFinite(duration) || duration <= 0) && w[`folder_${segment}`]) {
        folders.add(w[`folder_${segment}`]);
      }
    }
  }
  w.preview_loading = true;
  renderWizard();
  try {
    await Promise.all([...folders].map(path => api("/api/scan", { method: "POST", body: { path } })));
    await ensurePreviewDurations(rows);
  } finally {
    w.preview_loading = false;
    if (macSoloWizard() && state.wizard === w) renderWizard();
  }
}

function allMaterialItemsForSegment(segment, wizard = state.wizard) {
  const key = `scan${segment.toUpperCase()}`;
  return wizard?.[key]?.items || [];
}

function materialItemPath(item, segment = "", wizard = state.wizard) {
  const direct = item?.file_path || item?.path || "";
  if (direct || !item || !segment) return direct;
  const folder = wizard?.[`folder_${segment.toLowerCase()}`] || "";
  const name = item.file_name || item.name || "";
  return folder && name ? `${folder.replace(/[\\/]$/, "")}\\${name}` : "";
}

function materialPathKey(value) {
  return workflowLogic.normalizeMaterialPath(value);
}

function selectedMaterialPaths(segment, wizard = state.wizard) {
  const items = allMaterialItemsForSegment(segment, wizard);
  const saved = wizard?.materialSelections?.[segment];
  if (!Array.isArray(saved)) return items.map((item) => materialItemPath(item, segment, wizard)).filter(Boolean);
  const available = new Set(items.map((item) => materialPathKey(materialItemPath(item, segment, wizard))));
  return saved.filter((path) => available.has(materialPathKey(path)));
}

function selectedMaterialItems(segment, wizard = state.wizard) {
  const selected = new Set(selectedMaterialPaths(segment, wizard).map(materialPathKey));
  const seen = new Set();
  return allMaterialItemsForSegment(segment, wizard)
    .filter((item) => {
      const key = materialPathKey(materialItemPath(item, segment, wizard));
      if (!selected.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function materialItemsForSegment(segment) {
  return selectedMaterialItems(segment);
}

function reconcileMaterialSelection(segment, reset = false) {
  const wizard = state.wizard;
  if (!wizard.materialSelections) wizard.materialSelections = { a: null, b: null, c: null, d: null };
  if (reset) delete wizard.materialSelectionMissing?.[segment];
  if (reset || !Array.isArray(wizard.materialSelections[segment])) {
    // null means all videos from the latest scan, including newly read files.
    wizard.materialSelections[segment] = null;
  }
  // Explicit selections retain their intent across incomplete scans. Readers
  // project them onto the current scan; the next-step check reports missing files.
}

async function ensureMaterialDurations(items, segment) {
  const missing = items.filter((item) => !Number(item.duration || 0));
  const paths = [...new Set(missing.map((item) => materialItemPath(item, segment)).filter(Boolean))];
  if (!paths.length) return;
  const result = await cBridgeApi("/api/cbridge/video-durations", {
    method: "POST",
    body: { paths },
  });
  const durations = new Map((result.items || []).map((item) => [materialPathKey(item.path), Number(item.duration || 0)]));
  items.forEach((item) => {
    if (!Number(item.duration || 0)) item.duration = durations.get(materialPathKey(materialItemPath(item, segment))) || 0;
  });
}

function refreshPickerDurationLabels(backdrop, items) {
  if (!backdrop?.isConnected) return;
  backdrop.querySelectorAll("[data-item-index]").forEach((button) => {
    const item = items[Number(button.dataset.itemIndex)];
    const label = button.querySelector(".material-duration");
    if (item && label) label.textContent = `时长：${formatDuration(item.duration)}`;
  });
}

function previewCombinationKey(item, replacementSegment = "", replacementPath = "") {
  const segments = ["b_first", "ab_unique_tail_random"].includes(state.wizard?.priority_preset)
    ? ["a", "b"]
    : ["a", "b", "c", "d", "e", "f", "g", "h"];
  return segments
    .map((segment) => segment === replacementSegment ? replacementPath : (item[`${segment}_path`] || ""))
    .join("\u0001");
}

function previewMaterialButton(item, segment, rowIndex) {
  const label = shellMaterialLabel(item[segment],segment);
  const name = item[`${segment}_name`] || "";
  const opening = !macSoloWizard() && segment === enabledSourceSegments()[0] ? openingMaterialColor(item[`${segment}_path`], segment) : null;
  return `<button class="preview-material ${opening ? "opening-color" : ""} ${item.customized ? "customized" : ""} ${item.duplicate_segment === segment ? "duplicate-material" : ""}" ${opening ? `style="--opening-bg:${opening.background};--opening-border:${opening.border};--opening-ink:${opening.ink}"` : ""}
    data-action="open-material-picker" data-row-index="${rowIndex}" data-segment="${segment}"
    aria-label="替换第 ${item.sequence} 条的 ${escapeAttr(label)}：${escapeAttr(name)}" title="${escapeAttr(name)} · 点击替换这一段素材">
    <strong>${escapeHtml(label)}</strong><small>${escapeHtml(name)}</small><em>点击替换</em>
  </button>`;
}

function openingMaterialColor(path, segment = "a", wizard = state.wizard) {
  const colors = wizard.opening_colors ||= {};
  const remember = value => { const key = materialPathKey(value); if (key && colors[key] === undefined) colors[key] = Object.keys(colors).length; };
  allMaterialItemsForSegment(segment, wizard).forEach(item => remember(materialItemPath(item, segment, wizard)));
  remember(path);
  const index = colors[materialPathKey(path)] || 0;
  const palette = [
    ["#eaf2ff", "#93b8f5", "#254c84"], ["#e9f7ee", "#91c9a8", "#256344"],
    ["#f2edff", "#b8a2e5", "#60448c"], ["#fff2e4", "#e9b77c", "#8a5521"],
    ["#ffedf4", "#e9a4c1", "#88415f"], ["#e7f7fa", "#89c8d3", "#25616d"],
  ];
  if (index < palette.length) { const [background, border, ink] = palette[index]; return {background, border, ink}; }
  const hue = ((index - 6) * 137.508 + 46) % 360;
  return {background:`hsl(${hue.toFixed(2)} 68% 94%)`, border:`hsl(${hue.toFixed(2)} 46% 68%)`, ink:`hsl(${hue.toFixed(2)} 42% 28%)`};
}

function closeMaterialPicker() {
  const picker = state.materialPicker;
  document.getElementById("materialPickerModal")?.remove();
  state.materialPicker = null;
  if (picker && macSoloWizard()) document.querySelector(`[data-action="open-material-picker"][data-row-index="${picker.rowIndex}"][data-segment="${picker.segment}"]`)?.focus({ preventScroll: true });
}

async function openMaterialPicker(rowIndex, segment) {
  const row = plannedPreviewRows()[rowIndex];
  const items = materialItemsForSegment(segment);
  if (!row || !items.length) throw new Error(`${shellSourceTitle(segment)} 中没有可替换的视频。`);
  closeMaterialPicker();
  state.materialPicker = { rowIndex, segment };
  const currentPath = row[`${segment}_path`] || "";
  const backdrop = document.createElement("div");
  backdrop.id = "materialPickerModal";
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal material-picker-modal" role="dialog" aria-modal="true" aria-labelledby="replaceMaterialTitle">
      <div class="modal-header">
        <div><h2 id="replaceMaterialTitle">替换第 ${String(row.sequence).padStart(2, "0")} 条的${shellSourceTitle(segment)}</h2>
          <p>这里只显示最开始选择的${shellSourceTitle(segment)} 文件夹，点击一个视频即可替换。</p></div>
        <button class="icon-button" data-action="close-material-picker" aria-label="关闭素材替换">×</button>
      </div>
      <div class="material-picker-list">
        ${items.map((item, index) => {
          const path = materialItemPath(item, segment);
          const name = item.file_name || item.name || path.split(/[\\/]/).pop() || `素材 ${index + 1}`;
          const active = path === currentPath;
          return `<button class="material-picker-item ${active ? "selected" : ""}"
            data-action="choose-preview-material" data-item-index="${index}">
            <video muted preload="metadata" data-browser-media="${escapeAttr(path)}" src="${escapeAttr(window.AutoCutBrowserFolders.video(path))}"></video>
            <span><strong>${escapeHtml(name)}</strong><small>${active ? "当前正在使用" : `${shellSourceTitle(segment)} · 第 ${index + 1} 条`}</small><small class="material-duration">${Number(item.duration || 0) ? `时长：${formatDuration(item.duration)}` : "时长读取中…"}</small></span>
            <em>${active ? "当前素材" : "选择替换"}</em>
          </button>`;
        }).join("")}
      </div>
      <div class="modal-footer"><div class="spacer"></div><button class="button ghost" data-action="close-material-picker">取消</button></div>
    </div>`;
  document.body.appendChild(backdrop);
  if (macSoloWizard()) backdrop.querySelector('[data-action="close-material-picker"]')?.focus();
  void ensureMaterialDurations(items, segment)
    .then(() => {
      if (state.materialPicker?.rowIndex === rowIndex && state.materialPicker?.segment === segment) {
        refreshPickerDurationLabels(backdrop, items);
      }
    })
    .catch((error) => toast(error.message || "素材时长读取失败。", "error"));
}

function closeSourceMaterialPicker() {
  const picker = state.sourceMaterialPicker;
  document.getElementById("sourceMaterialPickerModal")?.remove();
  state.sourceMaterialPicker = null;
  if (picker && macSoloWizard()) document.querySelector(`[data-action="open-source-material-picker"][data-segment="${picker.segment}"]`)?.focus({ preventScroll: true });
}

function syncSourceSelectAll() {
  const picker = state.sourceMaterialPicker;
  const checkbox = document.getElementById("sourcePickerSelectAll");
  if (!picker || !checkbox) return;
  const total = allMaterialItemsForSegment(picker.segment).length;
  const selection = workflowLogic.selectionState(total, picker.draft.size);
  checkbox.checked = selection.checked;
  checkbox.indeterminate = selection.indeterminate;
  const count = document.getElementById("sourcePickerSelectedCount");
  if (count) count.textContent = String(picker.draft.size);
}

function renderSourcePickerChoices() {
  const picker = state.sourceMaterialPicker;
  if (!picker) return;
  const items = allMaterialItemsForSegment(picker.segment);
  document.querySelectorAll("#sourceMaterialPickerModal [data-action=\"toggle-source-material\"]").forEach((button) => {
    const item = items[Number(button.dataset.itemIndex)];
    const active = picker.draft.has(materialPathKey(materialItemPath(item, picker.segment)));
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
    const badge = button.querySelector("em");
    if (badge) badge.textContent = active ? "✓ 已选择" : "选择";
  });
  syncSourceSelectAll();
}

async function openSourceMaterialPicker(segment) {
  const wizard = state.wizard;
  const folder = wizard?.[`folder_${segment}`];
  if (!folder) throw new Error(`请先选择${shellSourceTitle(segment)} 的文件夹。`);
  if (!wizard?.[`scan${segment.toUpperCase()}`]) {
    closeSourceMaterialPicker();
    const loadingBackdrop = document.createElement("div");
    loadingBackdrop.id = "sourceMaterialPickerModal";
    loadingBackdrop.className = "modal-backdrop";
    loadingBackdrop.innerHTML = `<div class="modal material-picker-modal"><div class="wizard-loading-panel picker-loading"><span class="loading-spinner"></span><div><strong>正在读取${shellSourceTitle(segment)}</strong><p>选择窗口已打开，视频列表和时长会立即补充。</p></div></div></div>`;
    document.body.appendChild(loadingBackdrop);
    await nextVisualFrame();
    try {
      await scanSingleWizardSource(segment, true);
    } finally {
      loadingBackdrop.remove();
    }
  }
  const items = allMaterialItemsForSegment(segment);
  if (!items.length) throw new Error(`${shellSourceTitle(segment)} 中没有可选择的视频。`);
  reconcileMaterialSelection(segment);
  const selected = new Set(selectedMaterialPaths(segment).map(materialPathKey));
  state.sourceMaterialPicker = { segment, draft: selected };
  const backdrop = document.createElement("div");
  backdrop.id = "sourceMaterialPickerModal";
  backdrop.className = "modal-backdrop";
  backdrop.innerHTML = `
    <div class="modal material-picker-modal" role="dialog" aria-modal="true" aria-labelledby="sourceMaterialTitle">
      <div class="modal-header">
        <div><h2 id="sourceMaterialTitle">选择${shellSourceTitle(segment)} 要使用的视频</h2>
          <p>全选会跟随最新扫描加入视频；只选部分时保留你的选择。未勾选的视频不会进入最终导出。</p></div>
        <button class="icon-button" data-action="close-source-material-picker" aria-label="关闭视频选择">×</button>
      </div>
      <div class="source-picker-toolbar">
        <label class="source-select-all"><input type="checkbox" id="sourcePickerSelectAll"> <span>全选视频</span></label>
      </div>
      <div class="material-picker-list">
        ${items.map((item, index) => {
          const path = materialItemPath(item, segment);
          const name = item.file_name || item.name || path.split(/[\\/]/).pop() || `素材 ${index + 1}`;
          const active = selected.has(materialPathKey(path));
          return `<div class="browser-material-option"><button class="material-picker-item source-material-choice ${active ? "selected" : ""}"
            data-action="toggle-source-material" data-item-index="${index}" aria-pressed="${active}">
            <video muted preload="none" poster="${escapeAttr(window.AutoCutBrowserFolders.poster(path))}" data-browser-media="${escapeAttr(path)}" src="${escapeAttr(window.AutoCutBrowserFolders.video(path))}"></video>
            <span><strong>${escapeHtml(name)}</strong><small>${shellSourceTitle(segment)} · 第 ${index + 1} 条</small><small class="material-duration">${Number(item.duration || 0) ? `时长：${formatDuration(item.duration)}` : "时长读取中…"}</small></span>
            <em>${active ? "✓ 已选择" : "选择"}</em>
          </button><button type="button" class="push-clip-play browser-material-play" data-action="preview-browser-material" data-path="${escapeAttr(path)}" data-name="${escapeAttr(name)}" aria-label="播放 ${escapeAttr(name)}"><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></button></div>`;
        }).join("")}
      </div>
      <div class="modal-footer">
        <span class="source-picker-count">已选择 <b id="sourcePickerSelectedCount">${selected.size}</b> / ${items.length} 条</span>
        <div class="spacer"></div>
        <button class="button ghost" data-action="close-source-material-picker">取消</button>
        <button class="button primary" data-action="confirm-source-material-picker">确定</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  syncSourceSelectAll();
  if (macSoloWizard()) backdrop.querySelector("#sourcePickerSelectAll")?.focus();
  void ensureMaterialDurations(items, segment)
    .then(() => {
      if (state.sourceMaterialPicker?.segment === segment) refreshPickerDurationLabels(backdrop, items);
    })
    .catch((error) => toast(error.message || "素材时长读取失败。", "error"));
}

function toggleSourceMaterial(itemIndex, button) {
  const picker = state.sourceMaterialPicker;
  if (!picker) return;
  const item = allMaterialItemsForSegment(picker.segment)[itemIndex];
  const path = materialItemPath(item, picker.segment);
  if (!path) return;
  const key = materialPathKey(path);
  if (picker.draft.has(key)) picker.draft.delete(key); else picker.draft.add(key);
  const active = picker.draft.has(key);
  button.classList.toggle("selected", active);
  button.setAttribute("aria-pressed", String(active));
  button.querySelector("em").textContent = active ? "✓ 已选择" : "选择";
  syncSourceSelectAll();
}

async function confirmSourceMaterialPicker() {
  const picker = state.sourceMaterialPicker;
  if (!picker) return;
  if (!picker.draft.size) throw new Error(`${shellSourceTitle(picker.segment)} 至少要选择一个视频。`);
  const segment = picker.segment;
  const allPaths = allMaterialItemsForSegment(segment)
    .map((item) => materialItemPath(item, segment)).filter(Boolean);
  const selectedPaths = allPaths
    .filter((path) => picker.draft.has(materialPathKey(path)));
  state.wizard.materialSelections[segment] = selectedPaths.length === allPaths.length ? null : selectedPaths;
  delete state.wizard.materialSelectionMissing?.[segment];
  state.wizard.materialScanErrors[segment] = "";
  state.wizard.preview = null;
  state.wizard.preview_has_overrides = false;
  closeSourceMaterialPicker();
  renderWizard();
  toast(`${shellSourceTitle(segment)} 已选择 ${selectedMaterialPaths(segment).length} 条视频。`, "success");
}

async function choosePreviewMaterial(itemIndex) {
  const picker = state.materialPicker;
  if (!picker) return;
  const rows = plannedPreviewRows();
  const row = rows[picker.rowIndex];
  const items = materialItemsForSegment(picker.segment);
  const selected = items[itemIndex];
  if (!row || !selected) throw new Error("没有找到要替换的素材。");
  const segment = picker.segment;
  const old = {
    label: row[segment],
    name: row[`${segment}_name`],
    path: row[`${segment}_path`],
    duration: row[`${segment}_duration`],
  };
  const selectedPath = materialItemPath(selected, segment);
  if (!selectedPath) throw new Error("这个素材的文件路径无效。");
  if (materialPathKey(selectedPath) === materialPathKey(old.path)) {
    closeMaterialPicker();
    return;
  }
  const keySegments = ["b_first", "ab_unique_tail_random"].includes(state.wizard.priority_preset)
    ? ["a", "b"]
    : ["a", "b", "c", "d", "e", "f", "g", "h"];
  const planned = state.wizard.preview.planned || rows;
  const plannedIndex = planned.indexOf(row);
  if (plannedIndex < 0) throw new Error("当前组合已变更，请重新打开替换窗口。");
  const replacement = workflowLogic.replacePreviewRow(
    planned,
    plannedIndex,
    segment,
    {
      label: selected.label || `${segment.toUpperCase()}${itemIndex + 1}`,
      name: selected.file_name || selected.name || "",
      path: selectedPath,
      duration: Number(selected.duration || 0),
    },
    state.wizard.preview_locked,
    keySegments,
  );
  const duplicateIndex = replacement.duplicateIndex;
  state.wizard.preview_has_overrides = true;
  synchronizePreview();
  closeMaterialPicker();
  renderWizard();
  if (state.wizard.preview_locked && duplicateIndex >= 0 && plannedIndex < Number(state.wizard.first_batch_count || 0) && duplicateIndex < Number(state.wizard.first_batch_count || 0)) {
    toast(`第 ${String(row.sequence).padStart(2, "0")} 条已替换；当前与第 ${String(planned[duplicateIndex].sequence).padStart(2, "0")} 条重复，其他组合保持不变。`, "error", 5200);
  } else {
    toast(`第 ${String(row.sequence).padStart(2, "0")} 条的${shellSourceTitle(segment)} 已替换。`, "success");
  }
  await ensurePreviewDurations();
  renderWizard();
}

function showCBridgeProgress(message, progress = 0) {
  let backdrop = document.getElementById("cBridgeProgress");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "cBridgeProgress";
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal c-bridge-modal">
        <div class="modal-header"><div><h2>正在准备剪辑素材</h2><p>正在加入背景音乐，并准备可选的 B+C 中间素材。</p></div></div>
        <div class="c-bridge-progress-body">
          <strong id="cBridgeProgressMessage"></strong>
          <div class="progress-track"><div class="progress-bar" id="cBridgeProgressBar"></div></div>
          <p>处理中请不要关闭 AutoCut。已完成的结果会缓存，相同设置无需重复处理。</p>
        </div>
      </div>`;
    document.body.appendChild(backdrop);
  }
  document.getElementById("cBridgeProgressMessage").textContent = message;
  document.getElementById("cBridgeProgressBar").style.width = `${Math.max(0, Math.min(100, progress))}%`;
}

function hideCBridgeProgress() {
  document.getElementById("cBridgeProgress")?.remove();
}

async function prepareMediaAssets() {
  const w = state.wizard;
  if (!w.folder_c && !hasSelectedMusic()) return null;
  showCBridgeProgress("正在连接素材与音乐辅助模块…", 0);
  try {
    const health = await cBridgeApi("/health");
    if (!health.ok) throw new Error("辅助模块没有找到 FFmpeg/FFprobe。");
    let job = await cBridgeApi("/api/cbridge/prepare", {
      method: "POST",
      body: {
        folder_a: w.folder_a,
        folder_b: w.folder_b,
        folder_c: w.folder_c,
        transition_type: w.transition_type,
        transition_duration: w.transition_duration,
        resolution: w.resolution,
        music: hasSelectedMusic() ? musicPayload() : {},
      },
    });
    while (!["completed", "failed"].includes(job.status)) {
      showCBridgeProgress(job.message || "正在准备背景音乐与素材…", job.progress || 0);
      await sleep(850);
      job = await cBridgeApi(`/api/cbridge/jobs/${job.id}`);
    }
    if (job.status === "failed") throw new Error(job.error || "背景音乐或素材准备失败。");
    w.preparedC = job.result;
    showCBridgeProgress("背景音乐与素材已准备完成。", 100);
    await sleep(350);
    return job.result;
  } finally {
    hideCBridgeProgress();
  }
}

const visibleToasts = new Map();
function toast(message, type = "info", timeout = 3600) {
  const stack = document.getElementById("toastStack");
  const key=type+"\n"+message;
  const prior=visibleToasts.get(key);
  if(prior&&prior.element.parentNode===stack){
    clearTimeout(prior.timer);
    prior.timer=window.setTimeout(()=>{prior.element.remove();visibleToasts.delete(key);},timeout);
    return;
  }
  if (macSoloWizard() && type === "success") {
    for (const [key, entry] of visibleToasts) {
      if (!entry.element.classList.contains("success")) continue;
      clearTimeout(entry.timer);
      entry.element.remove();
      visibleToasts.delete(key);
    }
  }
  const element = document.createElement("div");
  element.className = `toast ${type}`;
  element.setAttribute("role", type === "error" ? "alert" : "status");
  element.textContent = message;
  stack.appendChild(element);
  const entry={element,timer:window.setTimeout(()=>{element.remove();visibleToasts.delete(key);},timeout)};
  visibleToasts.set(key,entry);
}

function setPage(title, subtitle) {
  document.getElementById("pageTitle").textContent = title;
  document.getElementById("pageSubtitle").textContent = subtitle;
  const newDraftButton = document.getElementById("soloNewButton");
  newDraftButton.hidden = !macSoloWizard();
  newDraftButton.disabled = Boolean(state.wizard?.preview_loading || state.wizard?.creation_result_pending);
}

function setNav() {
  const activeView = state.view === "plans" ? "queue" : state.view;
  document.querySelectorAll("#navList [data-view]").forEach(item => {
    const active = item.dataset.view === activeView;
    item.classList.toggle("active", active);
    if (active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

// Reconcile existing elements so polling and asynchronous scans retain scroll,
// focused inputs, and playing videos. Keyed rows survive insertions and removals.
function patchContent(parent, next, preserveInputs = false) {
  const key = node => node.nodeType === 1 ? node.id || node.getAttribute("data-combo-id") || node.getAttribute("data-batch-id") || node.getAttribute("data-event-id") || "" : "";
  const compatible = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && key(a) === key(b);
  let cursor = parent.firstChild;
  for (const desired of [...next.childNodes]) {
    let existing = cursor;
    if (!existing || !compatible(existing, desired)) {
      existing = key(desired) ? [...parent.childNodes].find(node => compatible(node, desired)) : null;
      if (existing) parent.insertBefore(existing, cursor);
      else { parent.insertBefore(desired.cloneNode(true), cursor); continue; }
    }
    if (existing.nodeType === 3 || existing.nodeType === 8) {
      if (existing.nodeValue !== desired.nodeValue) existing.nodeValue = desired.nodeValue;
    } else {
      const editing = (preserveInputs || existing === document.activeElement) && ["INPUT", "TEXTAREA", "SELECT"].includes(existing.tagName);
      for (const attr of [...existing.attributes]) {
        if (!desired.hasAttribute(attr.name) && !(editing && ["value", "checked", "selected"].includes(attr.name))) existing.removeAttribute(attr.name);
      }
      for (const attr of [...desired.attributes]) {
        if (!(editing && ["value", "checked", "selected"].includes(attr.name)) && existing.getAttribute(attr.name) !== attr.value) existing.setAttribute(attr.name, attr.value);
      }
      if (!editing) {
        if (existing.tagName === "INPUT" && existing.type !== "file") {
          if (existing.value !== desired.value) existing.value = desired.value;
          if (existing.checked !== desired.checked) existing.checked = desired.checked;
        }
        if (existing.tagName === "TEXTAREA" && existing.value !== desired.value) existing.value = desired.value;
        patchContent(existing, desired, preserveInputs);
      }
    }
    cursor = existing.nextSibling;
  }
  while (cursor) { const nextSibling = cursor.nextSibling; cursor.remove(); cursor = nextSibling; }
}

function main(html, preserveInputs = false) {
  const container = document.getElementById("mainContent");
  if (macLocal && state.view === "test-dashboard") {
    container.innerHTML = html;
    if (container.dataset) container.dataset.renderView = state.view;
  } else if (container.dataset?.renderView === state.view && document.createElement) {
    const template = document.createElement("template");
    template.innerHTML = html;
    patchContent(container, template.content, preserveInputs);
  } else {
    container.innerHTML = html;
    if (container.dataset) container.dataset.renderView = state.view;
  }
}

function captureWizardViewport() {
  const active = document.activeElement;
  const focus = active instanceof HTMLElement ? {
    layerIndex: active.dataset?.layerIndex,
    layerField: active.dataset?.layerField,
    wizard: active.dataset?.wizard,
    wizardNumber: active.dataset?.wizardNumber,
    transitionDuration: active.dataset?.transitionDuration,
    selectionStart: typeof active.selectionStart === "number" ? active.selectionStart : null,
    selectionEnd: typeof active.selectionEnd === "number" ? active.selectionEnd : null,
  } : null;
  return {
    windowX: window.scrollX,
    windowY: window.scrollY,
    layerListY: document.querySelector(".layer-list")?.scrollTop || 0,
    previewListY: document.querySelector(".preview-list")?.scrollTop || 0,
    previewListX: document.querySelector(".preview-list")?.scrollLeft || 0,
    focus,
  };
}

function restoreWizardViewport(snapshot) {
  if (!snapshot) return;
  const applyScroll = () => {
    window.scrollTo(snapshot.windowX, snapshot.windowY);
    const layerList = document.querySelector(".layer-list");
    if (layerList) layerList.scrollTop = snapshot.layerListY;
    const previewList = document.querySelector(".preview-list");
    if (previewList) {
      previewList.scrollTop = snapshot.previewListY || 0;
      previewList.scrollLeft = snapshot.previewListX || 0;
    }
  };
  applyScroll();
  requestAnimationFrame(() => {
    let target = null;
    const focus = snapshot.focus || {};
    if (focus.layerIndex !== undefined && focus.layerField !== undefined) {
      target = document.querySelector(`[data-layer-index="${focus.layerIndex}"][data-layer-field="${focus.layerField}"]`);
    } else if (focus.wizard !== undefined) {
      target = document.querySelector(`[data-wizard="${focus.wizard}"]`);
    } else if (focus.wizardNumber !== undefined) {
      target = document.querySelector(`[data-wizard-number="${focus.wizardNumber}"]`);
    } else if (focus.transitionDuration !== undefined) {
      target = document.querySelector(`[data-transition-duration="${focus.transitionDuration}"]`);
    }
    if (target) {
      target.focus({ preventScroll: true });
      if (focus.selectionStart !== null && typeof target.setSelectionRange === "function") {
        target.setSelectionRange(focus.selectionStart, focus.selectionEnd);
      }
    }
    applyScroll();
    requestAnimationFrame(applyScroll);
  });
}

const bootstrapResources = {
  system: { label: "工作台连接", path: "/api/system" },
  plans: { label: "计划清单", path: "/api/plans", array: true },
  tags: { label: "平台标签", path: "/api/tags?type=platform", array: true },
  watermarkAssets: { label: "贴纸素材库", path: "/api/watermark-assets", array: true },
  watermarkTemplate: { label: "默认水印模板", path: "/api/settings/watermark-template", field: "layers", arrayField: true },
  watermarkPresets: { label: "水印方案", path: "/api/settings/watermark-presets", field: "items", arrayField: true },
  watermarkLayouts: { label: "水印布局", path: "/api/cbridge/watermark/layouts", bridge: true, field: "presets" },
  workflowPreferences: { label: "新建计划偏好", path: "/api/cbridge/workflow/preferences", bridge: true, field: "folders" },
  folderHistory: { label: "素材文件夹历史", path: "/api/cbridge/workflow/folder-history", bridge: true, field: "folders" },
};
const resourceRequests = new Map();

function renderRecoveryStatus() {
  const node = document.getElementById("resourceRecovery");
  if (!node) return;
  const pending = Object.entries(state.resourceStatus).filter(([, status]) => status.phase !== "ready");
  const missingAssets = state.watermarkAssets.filter((asset) => asset.available === false);
  node.hidden = !pending.length && !missingAssets.length;
  node.innerHTML = pending.map(([key, status]) => '<div class="recovery-item"><span><strong>' + bootstrapResources[key].label + '</strong> · ' + (status.phase === "loading" ? "正在恢复…" : escapeHtml(status.error) + "（待恢复，已保留现有内容）") + '</span><button class="button ghost" data-action="retry-resource" data-resource="' + key + '" ' + (status.phase === "loading" ? "disabled" : "") + '>重试</button></div>').join("") + (missingAssets.length ? '<div class="recovery-item"><span><strong>贴纸文件待补齐</strong> · ' + missingAssets.map((asset) => escapeHtml(asset.name)).join('、') + '。请在系统设置的水印素材库重新导入，并在原图层选择补齐的素材；原记录与方案已保留。</span><button class="button ghost" data-action="retry-resource" data-resource="watermarkAssets">重新检查</button></div>' : "");
}

function loadBootstrapResource(key, background = false) {
  if (resourceRequests.has(key)) return resourceRequests.get(key);
  const resource = bootstrapResources[key];
  if (!background) state.resourceStatus[key] = { ...state.resourceStatus[key], phase: "loading", error: "" };
  renderRecoveryStatus();
  const task = (async () => {
    try {
      const value = await (resource.bridge ? cBridgeApi : api)(resource.path);
      if ((!resource.array && Array.isArray(value)) || (resource.array && !Array.isArray(value)) || (resource.field && (!value[resource.field] || typeof value[resource.field] !== "object" || (resource.arrayField && !Array.isArray(value[resource.field]))))) throw new Error("服务返回数据格式异常，请重试。");
      if (key === "folderHistory") state.folderHistory = value.folders;
      else state[key] = value;
      state.resourceStatus[key] = key === "plans" && state.resourceStatus[key]?.detailError
        ? { ...state.resourceStatus[key], loaded: true }
        : { phase: "ready", error: "", loaded: true };
      if (key === "plans") {
        const remembered = state.planId || Number(localStorage.getItem("autocut.planId"));
        state.planId = value.some((plan) => plan.id === remembered) ? remembered : value[0]?.id || null;
      }
      if (state.resourceStatus.plans?.phase === "ready" && state.resourceStatus.workflowPreferences?.phase === "ready") state.workflowPreferences = workflowPreferencesWithReservedSequence(state.plans, state.workflowPreferences);
      if (state.watermarkLayouts) {
        const merged = mergeWatermarkLayoutSettings(state.watermarkTemplate, state.watermarkPresets, state.watermarkLayouts);
        if (state.watermarkTemplate) state.watermarkTemplate = merged.template;
        if (state.resourceStatus.watermarkPresets?.loaded) state.watermarkPresets = merged.presets;
      }
      return true;
    } catch (error) {
      state.resourceStatus[key] = { ...state.resourceStatus[key], phase: "failed", error: error.message };
      return false;
    } finally {
      resourceRequests.delete(key);
      renderRecoveryStatus();
    }
  })();
  resourceRequests.set(key, task);
  return task;
}

let recoveryPending = null;
let lastHealthCheck = 0;
function recoverConnectionResources(force = false) {
  if (recoveryPending) return recoveryPending;
  if (state.view === "exited" || (document.hidden && !force)) return Promise.resolve();
  const failed = Object.keys(bootstrapResources).filter(key => state.resourceStatus[key]?.phase === "failed");
  if (!force && !failed.length && Date.now() - lastHealthCheck < 15000) return Promise.resolve();
  lastHealthCheck = Date.now();
  const keys = [...new Set(["system", ...failed, ...(force && !macLocal ? ["folderHistory", "workflowPreferences"] : [])])];
  let recovered = false;
  recoveryPending = Promise.allSettled(keys.map(async key => {
    const wasFailed = state.resourceStatus[key]?.phase === "failed";
    if (await loadBootstrapResource(key, true)) recovered ||= wasFailed;
  })).then(async () => {
    const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    if (recovered && !editing) await refreshRecoveredView();
  }).finally(() => { recoveryPending = null; });
  return recoveryPending;
}

window.addEventListener?.("online", () => { void recoverConnectionResources(true); });
window.addEventListener?.("focus", () => { void recoverConnectionResources(true); });

async function refreshRecoveredView() {
  if (state.view === "new") {
    const viewport = captureWizardViewport();
    renderWizard();
    restoreWizardViewport(viewport);
  } else if (state.view === "plans") {
    try { await loadPlanView(true); }
    catch (error) { toast("当前页面读取失败：" + error.message + "，可点击刷新重试。", "error", 6000); }
  } else if (state.view === "push") {
    if (macLocal) await renderMacPush();
    else await window.AutoCutPush?.refresh?.();
  } else {
    try { await renderView(); }
    catch (error) { toast("当前页面读取失败：" + error.message + "，可点击刷新重试。", "error", 6000); }
  }
}

async function bootstrap() {
  if (macLocal && readWorkbenchExit()) {
    renderWorkbenchExit();
    return;
  }
  if (macLocal) {
    await window.AutoCutBrowserFolders.ready;
    try { workspaceMode = await api("/api/workspace-mode"); } catch (error) { workspaceModeError = error.message; }
    await Promise.allSettled(Object.keys(bootstrapResources).filter(key => key !== "tags").map(key => loadBootstrapResource(key)));
    if (state.view !== "exited") await navigate("new");
    return;
  }
  if (!state.wizard) state.wizard = newWizard();
  const initialDraft = JSON.stringify(state.wizard);
  await Promise.allSettled(Object.keys(bootstrapResources).map(async (key) => {
    await loadBootstrapResource(key);
    if (key === "plans" || state.view === "new") await refreshRecoveredView();
  }));
  if (JSON.stringify(state.wizard) === initialDraft) {
    const w = state.wizard;
    const folders = state.workflowPreferences.folders || {};
    for (const segment of ["a", "b", "c", "d", "e", "f", "g", "h"]) w["folder_" + segment] = folders[segment] || "";
    w.source_group_count = rememberedSourceGroupCount(state.workflowPreferences);
    w.start_sequence = state.resourceStatus.plans?.phase === "ready" ? state.workflowPreferences.next_start_sequence || "" : "";
    const saved = state.watermarkPresets?.last_used;
    if (saved || state.watermarkTemplate?.auto_apply) {
      w.watermarkPreset = saved ? "saved" : "compliance";
      w.watermarks = cloneWatermarkLayers(saved?.layers || state.watermarkTemplate.layers);
      w.watermarkSchemeId = saved?.id || "";
      w.watermarkSchemeName = saved?.name || "";
    }
  }
  if (state.resourceStatus.plans?.phase === "ready" && !state.planId) state.view = "new";
  setNav();
  await refreshRecoveredView();
  if (state.view === "new") void scanRememberedWizardFolders();
}

async function navigate(view) {
  if (macLocal && (!macViews.has(view) || (view === "batch" && !workspaceMode.multiEditor))) view = "new";
  if (batchWorking && state.view === "batch" && view !== "batch") {
    toast("批量计划正在处理，请等待当前操作结束。", "error");
    return;
  }
  if (state.view === "test-dashboard" && view !== state.view) macQianchuanPanelOpen = false;
  if(state.view === "push") {
    if (macLocal) { macPushView.request++; macPushView.planId = null; macPushView.detail = null; }
    else window.AutoCutPush?.destroy?.();
  }
  if (macLocal && view === "push") { macPushView.filter = "all"; macPushView.query = ""; }
  planViewRequest += 1;
  queueViewRequest += 1;
  if (macSoloWizard() && view !== "new") await saveSoloDraft().catch(() => {});
  let newDraft = null;
  if (view === "batch" && !state.batchEditor) {
    try { state.batchEditor = JSON.parse(localStorage.getItem("autocut.batchEditor") || "null"); } catch {}
    if (!state.batchEditor) {
      const configured = await fetchEditorSettings().catch(() => null);
      state.batchEditor = batchFromEditorSettings(configured) || { folder_a: "", output_dir: "", editors: defaultBatchEditors(), prepared: false };
    }
    if (state.batchEditor.prepared && state.batchEditor.skipSaved === undefined && state.batchEditor.skipRows === undefined && Array.isArray(state.batchEditor.editors) && state.batchEditor.editors.length && state.batchEditor.editors.every(editor => editor.status === 'done')) state.batchEditor.skipSaved = true;
    if (!state.batchEditor.prepared) {
      state.wizard = state.batchEditor.settings || newWizard(false);
      state.batchEditor.settings = state.wizard;
      state.wizard.step = 2;
      void loadStarionAutoCatalog(state.wizard);
    }
  }
  if (view === "batch" && !state.batchEditor.prepared) state.wizard = state.batchEditor.settings;
  if (view === "new" && state.view !== "new" && (macLocal || !state.wizard?.creation_result_pending)) {
    if (macLocal) {
      const saved = await readSoloDraft().catch(() => {
        toast("无法读取上次的剪辑草稿，请检查浏览器存储。", "error", 7000);
        return null;
      });
      if (saved) return restoreSoloWizard(saved);
    }
    if (state.resourceStatus.plans?.phase === "ready") state.workflowPreferences = workflowPreferencesWithReservedSequence(state.plans, state.workflowPreferences);
    state.wizard = newWizard();
    if (macLocal) soloDraftStorage.tracked = false;
    newDraft = state.wizard;
  }
  state.view = view;
  setNav();
  await renderView();
  if (view === "batch" && state.batchEditor?.cloudMode && !state.batchEditor.prepared) void loadCloudBatchPage(1);
  if (newDraft) {
    void scanRememberedWizardFolders();
    const initialSequence = newDraft.start_sequence;
    void refreshSequenceState().then(() => {
      if (state.view === "new" && state.wizard === newDraft && newDraft.step === 1 && newDraft.start_sequence === initialSequence) {
        const input = document.querySelector('[data-wizard="start_sequence"]');
        if (input && document.activeElement === input) return;
        newDraft.start_sequence = state.workflowPreferences.next_start_sequence;
        if (input) input.value = formatExportSequence(newDraft.start_sequence);
      }
    });
  }
}

async function renderView() {
  setNav();
  if (state.view === "push" && macLocal) return renderMacPush();
  if (state.view === "push") { setPage("星策推送", "建立推送计划，使用本人浏览器上传成片"); const container=document.getElementById("mainContent"); container.dataset.renderView="push"; return window.AutoCutPush.render(container); }
  if (state.view === "new") return renderWizard();
  if (state.view === "batch") return renderBatchEditor();
  if (state.view === "plans") return loadPlanView();
  if (state.view === "test-dashboard") return renderTestDashboard();
  if (state.view === "materials") return renderMaterials();
  if (state.view === "queue") return renderQueue();
  if (state.view === "knowledge") return renderKnowledge();
  if (state.view === "settings") return renderSettings();
  if (state.view === "editor-settings") return renderEditorSettings();
}

function macSoloWizard() { return macLocal && state.view === "new"; }
function wizardSourceStep(wizard = state.wizard) { return wizard?.step === 2 || (macSoloWizard() && wizard?.step === 1); }
const SOLO_WIZARD_STEPS = [1, 3, 4, 5];
let soloWizardNavigation = null;

function wizardSteps() {
  const solo = macSoloWizard();
  const labels = solo ? ["素材组", "生成范围", "输出设置", "确认生成"] : ["计划信息", "选择素材", "生成范围", "剪辑设置", "确认创建"];
  const current = solo ? SOLO_WIZARD_STEPS.indexOf(state.wizard.step) + 1 : state.wizard.step;
  const steps = labels.map((label, index) => {
    const number = index + 1;
    const active = number === current;
    const completed = number < current;
    const className = active ? "active" : completed ? "done" : "";
    const marker = completed && solo
      ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4 10-10"/></svg>'
      : completed ? "✓" : number;
    const content = `<b aria-hidden="true">${marker}</b><span>${label}</span>`;
    return solo
      ? `<button type="button" class="step-chip ${className}" data-action="wizard-step" data-step="${SOLO_WIZARD_STEPS[index]}" ${active ? 'aria-current="step"' : completed ? 'aria-describedby="completedSoloStep"' : ""} ${state.wizard.preview_loading ? "disabled" : ""}>${content}</button>`
      : `<div class="step-chip ${className}">${content}</div>`;
  }).join("");
  return solo ? `<nav class="wizard-steps mac-solo-steps" aria-label="单人剪辑步骤">${steps}<span id="completedSoloStep" hidden>已完成</span></nav>` : `<div class="wizard-steps">${steps}</div>`;
}

async function moveSoloWizard(target) {
  const w = state.wizard;
  if (!SOLO_WIZARD_STEPS.includes(target) || w.step === target || w.preview_loading || state.busy || soloWizardNavigation === w) return;
  soloWizardNavigation = w;
  try {
    if (target < w.step) {
      w.step = target;
      renderWizard();
    } else {
      while (macSoloWizard() && state.wizard === w && w.step < target) {
        if (await wizardNext() === false) return false;
      }
    }
  } finally {
    if (soloWizardNavigation === w) soloWizardNavigation = null;
  }
}

function watermarkPositionChoices(bottomCorners = false) {
  const positions = {
    top_left: "左上",
    top_center: "顶部居中",
    top_right: "右上",
    left_center: "左侧居中",
    center: "画面居中",
    right_center: "右侧居中",
    bottom_left: "左下",
    bottom_center: "底部居中",
    bottom_right: "右下",
  };
  return Object.entries(positions)
    .filter(([value]) => !bottomCorners || value === "bottom_left" || value === "bottom_right");
}

function watermarkPositionOptions(selected) {
  return watermarkPositionChoices().map(([value, label]) => `<option value="${value}" ${selected === value ? "selected" : ""}>${label}</option>`)
    .join("");
}

function newWatermarkLayer(type, overrides = {}) {
  return {
    id: `wm-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    role: "",
    name: watermarkMeta[type]?.title || "水印图层",
    type,
    enabled: true,
    text: type === "datetime" ? "" : "视频水印",
    position: "top_right",
    transparency: 20,
    offset_x: 0,
    offset_y: 0,
    font_size: 34,
    color: "white",
    margin: 0,
    size_pct: 16,
    file: "",
    asset_id: 0,
    direction: "horizontal",
    box: false,
    background: "black",
    background_transparency: 45,
    border_width: 1,
    shadow: true,
    fit: "sticker",
    text_align: "center",
    line_spacing: -6,
    segment_scope: "all",
    ...overrides,
  };
}

const SOLO_REMEMBERED_WATERMARKS = new Set(["custom", "compliance", "editor", "sticker"]);

function rememberedSoloWatermarks(preset) {
  try {
    const layers = JSON.parse(localStorage.getItem("autocut.solo.watermarks." + preset) || "null");
    if (!Array.isArray(layers)) return null;
    return cloneWatermarkLayers(layers).map(layer => preset === "custom" ? layer : { ...layer, enabled: false });
  } catch { return null; }
}

function rememberSoloWatermarks(wizard) {
  const preset = wizard.watermarkPreset;
  if (wizard.step !== 4 || !SOLO_REMEMBERED_WATERMARKS.has(preset)) return;
  try {
    const key = "autocut.solo.watermarks." + preset;
    const layers = wizard.watermarks.map(({ id, enabled, ...layer }) =>
      preset === "custom" ? { ...layer, enabled } : layer);
    const value = JSON.stringify(layers);
    if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
  } catch {
    // The active draft retains its current watermark layers.
  }
}

function applyWatermarkPreset(key) {
  const wizard = state.wizard;
  const solo = macSoloWizard();
  if (solo && wizard.watermarkPreset === key) return;
  if (solo) rememberSoloWatermarks(wizard);
  const remembered = solo && SOLO_REMEMBERED_WATERMARKS.has(key) ? rememberedSoloWatermarks(key) : null;
  const firstSticker = state.watermarkAssets.find((asset) => asset.asset_type !== "video");
  state.activeWatermarkLayer = null;
  wizard.watermarkPreset = key;
  wizard.watermarkSchemeId = "";
  wizard.watermarkSchemeName = "";
  if (remembered) {
    wizard.watermarks = remembered;
  } else if (key === "none") {
    wizard.watermarks = [];
  } else if (key === "compliance") {
    wizard.watermarks = solo ? soloComplianceWatermarks() : cloneDefaultWatermarkLayers();
  } else if (key === "editor") {
    wizard.watermarks = [
      newWatermarkLayer("text", {
        role: "editor_initials",
        name: "剪辑师缩写",
        text: solo ? soloInitials(wizard.editor_initials) : "LYX",
        enabled: !solo,
        position: "bottom_right",
        font_size: 28,
        transparency: 20,
      }),
    ];
  } else if (key === "sticker") {
    wizard.watermarks = [
      newWatermarkLayer(firstSticker?.asset_type === "animated" ? "animated" : "image", {
        name: "动态贴纸",
        asset_id: firstSticker?.id || 0,
        file: firstSticker?.file_path || "",
        enabled: !solo,
        position: "top_left",
        size_pct: 14,
        transparency: 10,
      }),
    ];
  } else if (key === "custom") {
    wizard.watermarks = [];
  }
}

function savedWatermarkPresetOptions() {
  const items = state.watermarkPresets?.items || [];
  if (!items.length) return '<option value="">还没有保存的方案</option>';
  return `
    <option value="">请选择已保存方案</option>
    ${items.map((item) => `
      <option value="${escapeAttr(item.id)}" ${state.wizard.watermarkSchemeId === item.id ? "selected" : ""}>
        ${escapeHtml(item.name)} · ${item.layers.length} 个图层
      </option>`).join("")}`;
}

function applySavedWatermarkPreset(presetId) {
  const preset = (state.watermarkPresets?.items || []).find((item) => item.id === presetId);
  if (!preset) throw new Error("请选择一个已保存的水印方案。");
  state.wizard.watermarkPreset = "saved";
  state.wizard.watermarkSchemeId = preset.id;
  state.wizard.watermarkSchemeName = preset.name;
  state.wizard.watermarks = cloneWatermarkLayers(preset.layers);
  state.activeWatermarkLayer = null;
}

function watermarkAssetChoices(layer) {
  return [["0", "请选择素材"], ...state.watermarkAssets
    .filter(asset => layer.type === "video" ? asset.asset_type === "video" : asset.asset_type !== "video")
    .map(asset => [
      String(asset.id),
      `${asset.name}${asset.available === false ? "（文件缺失，需重新导入）" : ""} · ${asset.asset_type === "animated" ? "动态" : asset.asset_type === "video" ? "视频" : "静态"}`,
    ])];
}

function renderWatermarkDropdown(index, field, label, options, value) {
  const id = `watermark-field-${index}-${field}`;
  const selected = String(value ?? (field === "asset_id" ? 0 : ""));
  const attributes = `data-layer-index="${index}" data-layer-field="${field}"`;
  if (macSoloWizard()) return renderSoloPicker({
    id, kind: "watermark-field", label, selected: options.find(([key]) => key === selected)?.[1] || options[0]?.[1],
    content: `<div class="solo-catalog-list" aria-label="${label}">${renderSoloPickerOptions(options, selected, "solo-watermark-option", attributes)}</div>`,
  });
  return `<div class="field"><label for="${id}">${label}</label>
    <select id="${id}" class="select" ${attributes}>${options.map(([key, name]) => `<option value="${escapeAttr(key)}" ${selected === key ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select></div>`;
}

function setWatermarkLayerField(index, field, value) {
  const layer = state.wizard.watermarks[index];
  layer[field] = value;
  if (macSoloWizard() && field === "enabled" && value) state.activeWatermarkLayer = index;
  if (field === "asset_id") {
    const asset = state.watermarkAssets.find(item => item.id === Number(value));
    layer.file = asset?.file_path || "";
    if (asset) layer.type = asset.asset_type === "animated" ? "animated" : asset.asset_type === "video" ? "video" : "image";
  }
}

const SOLO_WATERMARK_PRESETS = {
  ...watermarkPresetMeta,
  compliance: { title: "备案标准版", description: "顶部、右侧、底部备案" },
  editor: { title: "剪辑师署名", description: "左下角或右下角显示剪辑师姓名缩写" },
  sticker: { title: "动态贴纸", description: "GIF、APNG或静态贴纸" },
  custom: { ...watermarkPresetMeta.custom, title: "自定义" },
};

function hasFixedSoloWatermarkLayers(w = state.wizard) {
  return macSoloWizard() && ["compliance", "editor", "sticker"].includes(w.watermarkPreset);
}

const WATERMARK_TEXT_COLORS = {white:"白色",black:"黑色",red:"红色",yellow:"黄色",green:"绿色",blue:"蓝色",cyan:"青色",magenta:"紫红",orange:"橙色"};

function watermarkLayerCard(layer, index) {
  const solo = macSoloWizard();
  const active = state.activeWatermarkLayer === index;
  const name = escapeHtml(layer.name || watermarkMeta[layer.type]?.title || watermarkMeta.text.title);
  const meta = watermarkMeta[layer.type] || watermarkMeta.text;
  const fields = ["text", "datetime"].includes(layer.type) ? `
    <div class="field span-2">
      <label ${layer.type === "datetime" ? "" : `for="watermark-field-${index}-text"`}>${layer.type === "datetime" ? "日期时间" : "显示文字"}</label>
      ${layer.type === "datetime"
        ? '<div class="path-code">使用本次计划预览时间（YYYY-MM-DD HH:mm:ss）</div>'
        : `<textarea class="textarea compact" id="watermark-field-${index}-text" data-layer-index="${index}" data-layer-field="text">${escapeHtml(layer.text)}</textarea>`}
    </div>
    ${renderWatermarkDropdown(index, "direction", "文字方向", [["horizontal", "横排"], ["vertical", "竖排"]], layer.direction)}
    <div class="field">
      <label for="watermark-field-${index}-font_size">字号</label>
      <input type="number" min="1" max="160" class="input" id="watermark-field-${index}-font_size" data-layer-index="${index}" data-layer-field="font_size" data-number value="${layer.font_size}">
    </div>
    ${renderWatermarkDropdown(index, "text_align", "文字对齐", [["left", "左对齐"], ["center", "居中"], ["right", "右对齐"]], layer.text_align)}
    <div class="field">
      <label for="watermark-field-${index}-line_spacing">行距（像素）</label>
      <input type="number" min="-80" max="80" class="input" id="watermark-field-${index}-line_spacing" data-layer-index="${index}" data-layer-field="line_spacing" data-number value="${layer.line_spacing ?? 0}">
    </div>
    ${renderWatermarkDropdown(index, "color", "文字颜色", Object.entries(WATERMARK_TEXT_COLORS), layer.color)}
    <div class="field">
      <label class="switch-label"><input type="checkbox" data-layer-index="${index}" data-layer-field="box" ${layer.box ? "checked" : ""}>使用半透明背景条</label>
    </div>` : `
    <div class="span-2 watermark-asset-controls">
      ${renderWatermarkDropdown(index, "asset_id", "水印素材", watermarkAssetChoices(layer), layer.asset_id)}
      <button class="button ghost" data-action="import-watermark-asset" data-layer-index="${index}">导入素材</button>
    </div>
    <div class="field">
      <label for="watermark-field-${index}-size_pct">画面宽度（%）</label>
      <input type="number" min="1" max="100" class="input" id="watermark-field-${index}-size_pct" data-layer-index="${index}" data-layer-field="size_pct" data-number value="${layer.size_pct}">
    </div>
    ${layer.type === "video" ? `
    ${renderWatermarkDropdown(index, "fit", "视频适配", [["cover", "覆盖全画面"], ["contain", "完整显示"], ["sticker", "局部贴纸"]], layer.fit)}` : ""}`;
  return `
    <section class="watermark-card ${layer.enabled ? "enabled" : ""} ${active ? "active-edit" : ""}" data-watermark-card-index="${index}">
      <div class="watermark-head">
        ${solo ? `<button type="button" class="watermark-layer-select" data-action="edit-watermark-layer" data-layer-index="${index}" aria-expanded="${active}" aria-controls="soloLayerFields${index}">
          <strong>${name}</strong>
        </button>` : `<div><strong>${name}</strong><p>${meta.description}</p></div>`}
        <div class="layer-actions">
          <label class="switch-label"><input type="checkbox" data-layer-index="${index}" data-layer-field="enabled" ${layer.enabled ? "checked" : ""}>启用</label>
          ${hasFixedSoloWatermarkLayers() ? "" : `<button class="mini-action danger" data-action="remove-watermark-layer" data-layer-index="${index}">删除</button>`}
        </div>
      </div>
      <div class="watermark-fields" ${solo ? `id="soloLayerFields${index}" ${active ? "" : "hidden"}` : ""}>
        ${solo ? `<p class="field-help span-2">${meta.description}</p>` : ""}
        ${fields}
        ${renderWatermarkDropdown(index, "position", "位置", watermarkPositionChoices(solo && state.wizard.watermarkPreset === "editor"), layer.position)}
        <div class="field">
          <label for="watermark-field-${index}-transparency">透明度（%）</label>
          <input type="number" min="0" max="99" class="input" id="watermark-field-${index}-transparency" data-layer-index="${index}" data-layer-field="transparency" data-number value="${layer.transparency}">
        </div>
        <div class="field">
          <label for="watermark-field-${index}-offset_x">X 轴偏移（像素）</label>
          <input type="number" min="-4000" max="4000" step="1" class="input" id="watermark-field-${index}-offset_x" data-layer-index="${index}" data-layer-field="offset_x" data-number value="${Number(layer.offset_x || 0)}">
          <span class="field-help">正数向右，负数向左</span>
        </div>
        <div class="field">
          <label for="watermark-field-${index}-offset_y">Y 轴偏移（像素）</label>
          <input type="number" min="-4000" max="4000" step="1" class="input" id="watermark-field-${index}-offset_y" data-layer-index="${index}" data-layer-field="offset_y" data-number value="${Number(layer.offset_y || 0)}">
          <span class="field-help">正数向下，负数向上</span>
        </div>
        ${renderWatermarkDropdown(index, "segment_scope", "覆盖段落", [["all", enabledSourceSegments().map(key => shellSourceLabel(key)).join(" + ") + " 全程"], ...enabledSourceSegments().map(key => [key, `仅 ${shellSourceLabel(key)} 段`])], layer.segment_scope)}
        <div class="field">
          <label for="watermark-field-${index}-margin">距画面边缘（像素）</label>
          <input type="number" min="0" max="500" class="input" id="watermark-field-${index}-margin" data-layer-index="${index}" data-layer-field="margin" data-number value="${layer.margin}">
        </div>
      </div>
    </section>`;
}

function watermarkSummary(watermarks) {
  const enabled = (Array.isArray(watermarks) ? watermarks : Object.values(watermarks || {}))
    .filter((item) => item.enabled);
  return enabled.length ? `${enabled.length} 个图层` : "无水印";
}

function availableMusicSegments() {
  return enabledSourceSegments();
}

function currentPlanSegments() {
  const meta=state.cPlanMeta || {};
  let groups=meta.source_groups;
  if (!groups && meta.source_groups_json) { try { groups=JSON.parse(meta.source_groups_json); } catch {} }
  return Array.isArray(groups) && groups.length ? groups.map(group=>group.key) : SOURCE_KEYS.filter(key=>meta["folder_"+key]);
}

function currentPlanHasC() {
  return Boolean(state.cPlanMeta?.folder_c);
}

function currentPlanHasD() {
  return Boolean(state.cPlanMeta?.folder_d);
}

function currentPlanUsesDirectExport() {
  return Boolean(Number(state.cPlanMeta?.direct_export || 0));
}

function currentPlanHasMusic() {
  if (!state.cPlanMeta?.music_json) return false;
  try {
    const music = JSON.parse(state.cPlanMeta.music_json);
    return Boolean(music?.path || music?.tracks?.some((track) => track?.path));
  } catch { return false; }
}

function musicTrack(slot) {
  return state.wizard?.music_tracks?.[Number(slot)] || newMusicTrack();
}

function selectedMusicTracks() {
  return (state.wizard?.music_tracks || []).filter((track) => track?.path);
}

function hasSelectedMusic() {
  return selectedMusicTracks().length > 0;
}

function occupiedMusicSegments(exceptSlot = -1) {
  const occupied = new Map();
  (state.wizard?.music_tracks || []).forEach((track, slot) => {
    if (slot === Number(exceptSlot) || !track?.path) return;
    (track.segments || []).forEach((segment) => occupied.set(segment, slot));
  });
  return occupied;
}

function musicPayload() {
  const w = state.wizard;
  return {
    tracks: (w.music_tracks || []).filter((track) => track.path).map((track) => ({
      path: track.path,
      name: track.name,
      artist: track.artist,
      segments: [...(track.segments || [])],
      volume: Number(track.volume || 0),
      fade_in: Number(track.fade_in || 0),
      fade_out: Number(track.fade_out || 0),
    })),
    original_volume: Number(w.original_audio_volume || 0),
    overlap_seconds: Number(w.music_overlap_seconds || 0),
  };
}

function musicScopeText(slot) {
  const available = availableMusicSegments();
  const selected = (musicTrack(slot).segments || []).filter((item) => available.includes(item));
  if (selected.length === available.length) return `整条成片（${available.map((item) => item.toUpperCase()).join("+")}）`;
  return selected.length ? `仅 ${selected.map((item) => item.toUpperCase()).join("、")} 段` : "尚未选择片段";
}

function musicMixSummary(slot) {
  const w = state.wizard;
  const original = Math.max(0, Math.min(100, Number(w.original_audio_volume) || 0));
  const music = Math.max(0, Math.min(100, Number(musicTrack(slot).volume) || 0));
  const originalText = original === 0 ? "原声关闭" : original === 100 ? "原声完整保留" : `原声 ${original}%`;
  return `${originalText} + BGM ${Number(slot) + 1} ${music}%`;
}

function musicAuditionSegments(slot) {
  const available = availableMusicSegments();
  const selected = (musicTrack(slot).segments || []).filter((item) => available.includes(item));
  return selected.length ? selected : available;
}

function musicAuditionSource(segment) {
  return selectedSourcePreview(segment);
}

function selectedSourcePreview(segment) {
  if (!segment || !enabledSourceSegments().includes(segment)) return "";
  const path = selectedMaterialPaths(segment)[0];
  return window.AutoCutBrowserFolders.video(path);
}

function replacePreviewSource(media, source) {
  if (!media || media.getAttribute?.("src") === (source || null)) return;
  media.pause?.();
  if (source) media.src = source;
  else { media.removeAttribute?.("src"); media.load?.(); }
}

function syncMixPreviewSource(slot) {
  const original = document.getElementById(`mixPreviewOriginal${slot}`);
  const segments = musicAuditionSegments(slot);
  const segment = musicTrack(slot).preview_segment;
  const source = musicAuditionSource(segments.includes(segment) ? segment : segments[0]);
  if (original && original.getAttribute?.("src") !== (source || null)) {
    stopMixPreview(slot, true);
    replacePreviewSource(original, source);
  }
}

function syncWizardPreviewMedia() {
  [0, 1].forEach(slot => {
    if (state.wizard?.step !== 4) stopMixPreview(slot, false);
    syncMixPreviewSource(slot);
  });
  const canvas = document.querySelector(".canvas-source");
  if (canvas && (state.wizard?.step !== 4 || canvas.getAttribute("src") !== selectedSourcePreview(state.wizard.previewSegment))) {
    canvas.pause();
    replacePreviewSource(canvas, "");
  }
}

function updateMixPreviewVolumes(slot = 0) {
  const original = document.getElementById(`mixPreviewOriginal${slot}`);
  const music = document.getElementById(`mixPreviewMusic${slot}`);
  if (original) original.volume = Math.max(0, Math.min(1, Number(state.wizard.original_audio_volume || 0) / 100));
  if (music) music.volume = Math.max(0, Math.min(1, Number(musicTrack(slot).volume || 0) / 100));
  const summary = musicMixSummary(slot);
  const summaryElement = document.getElementById(`musicMixSummary${slot}`);
  if (summaryElement) summaryElement.textContent = summary;
  const status = document.getElementById(`mixAuditionStatus${slot}`);
  if (status && !original?.paused) status.textContent = `正在试听 · ${summary}`;
}

function stopMixPreview(slot = 0, reset = false) {
  const original = document.getElementById(`mixPreviewOriginal${slot}`);
  const music = document.getElementById(`mixPreviewMusic${slot}`);
  original?.pause?.();
  music?.pause?.();
  if (reset) {
    if (original) original.currentTime = 0;
    if (music) music.currentTime = 0;
  }
  const status = document.getElementById(`mixAuditionStatus${slot}`);
  if (status) status.textContent = `试听已停止 · ${musicMixSummary(slot)}`;
}

async function startMixPreview(slot = 0) {
  [0, 1].filter((item) => item !== Number(slot)).forEach((item) => stopMixPreview(item, false));
  const track = musicTrack(slot);
  const segments = musicAuditionSegments(slot);
  const requestedSegment = document.getElementById(`musicAuditionSegment${slot}`)?.value || track.preview_segment;
  const segment = segments.includes(requestedSegment) ? requestedSegment : segments[0];
  track.preview_segment = segment;
  const source = musicAuditionSource(segment);
  stopMixPreview(slot, true);
  if (!source) {
    replacePreviewSource(document.getElementById(`mixPreviewOriginal${slot}`), "");
    throw new Error(`素材 ${String(segment || "").toUpperCase()} 没有可试听的视频。`);
  }
  const original = document.getElementById(`mixPreviewOriginal${slot}`);
  const music = document.getElementById(`mixPreviewMusic${slot}`);
  if (!original || !music) throw new Error("混音试听播放器没有准备好。请重新进入剪辑设置。");
  original.pause();
  music.pause();
  original.src = source;
  original.currentTime = 0;
  music.currentTime = 0;
  original.muted = false;
  updateMixPreviewVolumes(slot);
  original.onended = () => stopMixPreview(slot, true);
  await Promise.all([original.play(), music.play()]);
  const status = document.getElementById(`mixAuditionStatus${slot}`);
  if (status) status.textContent = `正在试听 ${shellSourceLabel(segment)} 段 · ${musicMixSummary(slot)}`;
}

function musicSlotCard(slot) {
  const track = musicTrack(slot);
  const auditionSegments = musicAuditionSegments(slot);
  const selectedMusic = track.path ? `
    <div class="music-selected">
      <div class="music-selected-main">
        <span class="music-note">♫</span>
        <div><strong>${escapeHtml(track.name || "剪映音乐")}</strong><small>${track.artist ? `${escapeHtml(track.artist)} · ` : ""}${formatDuration(track.duration)} · ${musicScopeText(slot)}</small></div>
      </div>
      <audio controls preload="metadata" src="${cBridgeBase}/api/cbridge/audio?path=${encodeURIComponent(track.path)}"></audio>
      <div class="music-selected-actions">
        <button class="button ghost" data-action="open-music-scope" data-music-slot="${slot}">设置使用片段</button>
        <button class="button ghost danger-text" data-action="remove-music" data-music-slot="${slot}">移除音乐</button>
      </div>
    </div>` : `
    <div class="music-empty">
      <span class="music-note">♫</span>
      <div><strong>还没有选择第 ${slot + 1} 首 BGM</strong><p>可从同一个音乐库中选择，并单独设置 A、B、C、D 使用片段。</p></div>
      <button class="button primary" data-action="open-bgm-library" data-music-slot="${slot}">选择音乐</button>
    </div>`;
  return `
    <div class="music-slot-card">
      <div class="music-slot-heading"><span class="music-slot-index">${slot + 1}</span><div><strong>第 ${slot + 1} 首 BGM</strong><small>${track.path ? musicScopeText(slot) : "未添加"}</small></div></div>
      ${selectedMusic}
      ${track.path ? `
        <div class="music-controls music-controls-track">
          <div class="field"><label>音乐音量（%）</label><input type="number" min="0" max="100" class="input" data-music-slot="${slot}" data-music-field="volume" value="${track.volume}"></div>
          <div class="field"><label>淡入（秒）</label><input type="number" min="0" max="10" step="0.1" class="input" data-music-slot="${slot}" data-music-field="fade_in" value="${track.fade_in}"></div>
          <div class="field"><label>淡出（秒）</label><input type="number" min="0" max="10" step="0.1" class="input" data-music-slot="${slot}" data-music-field="fade_out" value="${track.fade_out}"></div>
        </div>
        <div class="music-mix-presets">
          <button class="button soft" data-action="set-mix-preset" data-music-slot="${slot}" data-original="100" data-music="25">保留原声</button>
          <button class="button soft" data-action="set-mix-preset" data-music-slot="${slot}" data-original="45" data-music="40">突出 BGM</button>
          <button class="button soft" data-action="set-mix-preset" data-music-slot="${slot}" data-original="0" data-music="50">只听 BGM</button>
          <strong id="musicMixSummary${slot}">${musicMixSummary(slot)}</strong>
        </div>
        <div class="music-audition-panel">
          <div class="music-audition-head">
            <div><strong>导出前实时试听</strong><p>同步播放所选素材原声和第 ${slot + 1} 首 BGM。</p></div>
            <div class="music-audition-actions">
              <select class="select" id="musicAuditionSegment${slot}" data-music-slot="${slot}" data-music-field="preview_segment">
                ${auditionSegments.map((segment) => `<option value="${segment}" ${track.preview_segment === segment ? "selected" : ""}>试听 ${shellSourceLabel(segment)} 段</option>`).join("")}
              </select>
              <button class="button primary" data-action="start-mix-preview" data-music-slot="${slot}">▶ 开始试听</button>
              <button class="button ghost" data-action="stop-mix-preview" data-music-slot="${slot}">停止</button>
            </div>
          </div>
          <video id="mixPreviewOriginal${slot}" class="mix-preview-video" src="${escapeAttr(musicAuditionSource(auditionSegments.includes(track.preview_segment) ? track.preview_segment : auditionSegments[0]))}" playsinline preload="metadata"></video>
          <audio id="mixPreviewMusic${slot}" src="${cBridgeBase}/api/cbridge/audio?path=${encodeURIComponent(track.path)}" preload="metadata" loop></audio>
          <div class="mix-audition-status" id="mixAuditionStatus${slot}">尚未试听 · ${musicMixSummary(slot)}</div>
        </div>` : ""}
    </div>`;
}

function musicSection() {
  const w = state.wizard;
  const selectedCount = selectedMusicTracks().length;
  return `
    <section class="span-2 music-section">
      <div class="section-heading">
        <div><h3>我的 BGM 库</h3><p>最多使用两首音乐，每首可自由选择 A、B、C、D；同一素材片段不会被重复分配。</p></div>
        <span class="status-badge ${selectedCount ? "generated" : "pending"}">${selectedCount ? `已选择 ${selectedCount} 首 BGM` : "未添加"}</span>
      </div>
      <div class="bgm-benefits">
        <div><b>自动同步</b><span>批量读取剪映本机音乐</span></div>
        <div><b>名称恢复</b><span>自动匹配歌名与作者</span></div>
        <div><b>快速复用</b><span>搜索、收藏和最近使用</span></div>
      </div>
      <div class="music-toolbar">
        <button class="button primary" data-action="open-bgm-library" data-music-slot="${musicTrack(0).path && !musicTrack(1).path ? 1 : 0}">打开我的 BGM 库</button>
        ${macLocal ? '<button class="button soft" data-action="import-local-bgm">导入本地音乐</button>' : '<button class="button soft" data-action="sync-bgm-library">同步剪映音乐</button>'}
        <button class="button ghost" data-action="open-jianying">打开剪映音乐库</button>
        <span>选择过的音乐会保存到 AutoCut，避免被剪映清理后丢失。</span>
      </div>
      <div class="music-global-controls">
        <div class="field"><label>原视频音量（全局 %）</label><input type="number" min="0" max="100" class="input" data-wizard-number="original_audio_volume" value="${w.original_audio_volume}"></div>
        <div class="field"><label>BGM 交叉重叠（秒）</label><input type="number" min="0" max="10" step="0.1" class="input" data-wizard-number="music_overlap_seconds" value="${w.music_overlap_seconds}"><small>只在两首音乐的交界处重叠并交叉淡化</small></div>
      </div>
      <div class="music-slots">${musicSlotCard(0)}${musicSlotCard(1)}</div>
    </section>`;
}

function ensureMusicPickerModal() {
  let modal = document.getElementById("jianyingMusicModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "jianyingMusicModal";
  modal.className = "modal-backdrop hidden";
  modal.innerHTML = `
    <div class="modal music-picker-modal">
      <div class="modal-header"><div><h2>我的 BGM 库</h2><p id="jianyingMusicHint">按歌名搜索，直接选择，不需要逐首试听。</p></div><button class="icon-button" data-action="close-music-picker">×</button></div>
      <div class="bgm-library-tools">
        <div class="bgm-search"><input class="input" id="bgmLibrarySearch" placeholder="搜索歌名、作者或专辑"><button class="button primary" data-action="search-bgm-library">搜索</button></div>
        <div class="bgm-filter-tabs">
          <button class="button soft active" data-action="filter-bgm-library" data-category="all">全部</button>
          <button class="button soft" data-action="filter-bgm-library" data-category="named">已有名称</button>
          <button class="button soft" data-action="filter-bgm-library" data-category="favorites">我的收藏</button>
          <button class="button soft" data-action="filter-bgm-library" data-category="recent">最近使用</button>
          <button class="button soft" data-action="filter-bgm-library" data-category="unnamed">待识别</button>
        </div>
        <div class="bgm-library-summary" id="bgmLibrarySummary"></div>
      </div>
      <div class="music-picker-list" id="jianyingMusicList"></div>
      <div class="bgm-recognition-panel" ${macLocal ? "hidden" : ""}>
        <div><strong>后台自动识曲（旧版 AudD 方案）</strong><p>剪映没有保留歌名的老音乐，可交给 AudD 自动识别。识曲时会上传约 12 秒音频片段。<a href="https://dashboard.audd.io/" target="_blank" rel="noopener">获取 Token</a></p></div>
        <div class="bgm-token-row">
          <input class="input" id="bgmAuddToken" type="password" placeholder="粘贴 AudD API Token">
          <label><input type="checkbox" id="bgmAutoRecognize" checked> 同步后自动识曲</label>
          <label class="bgm-limit-label"><span>每批数量</span><input class="input bgm-limit" id="bgmBatchLimit" type="number" min="1" max="300" value="50" title="每批识别数量"></label>
          <button class="button soft" data-action="save-bgm-recognition-settings">保存设置</button>
          <button class="button primary" data-action="start-bgm-recognition">开始识曲</button>
        </div>
        <div class="muted" id="bgmRecognitionStatus">未配置时不会上传任何音频。</div>
      </div>
      <div class="modal-footer">${macLocal ? '<button class="button soft" data-action="import-local-bgm">导入本地音乐</button>' : '<button class="button soft" data-action="sync-bgm-library">重新同步剪映</button>'}<div class="spacer"></div><button class="button ghost" data-action="close-music-picker">关闭</button></div>
    </div>`;
  document.body.appendChild(modal);
  return modal;
}

function bgmMetadataBadge(item) {
  if (item.metadata_source === "recognized") return '<span class="bgm-source recognized">自动识曲</span>';
  if (item.metadata_source === "jianying") return '<span class="bgm-source jianying">剪映名称</span>';
  if (item.metadata_source === "embedded") return '<span class="bgm-source embedded">音频标签</span>';
  if (item.metadata_source === "manual") return '<span class="bgm-source manual">手动命名</span>';
  return '<span class="bgm-source unknown">待识别</span>';
}

function renderBgmLibrary(result) {
  const list = document.getElementById("jianyingMusicList");
  const summary = document.getElementById("bgmLibrarySummary");
  if (!list || !summary) return;
  const stats = result.stats || {};
  summary.innerHTML = `<span>共 <b>${stats.total || 0}</b> 首</span><span>已有名称 <b>${stats.named || 0}</b></span><span>待识别 <b>${stats.unnamed || 0}</b></span><span>收藏 <b>${stats.favorites || 0}</b></span>`;
  list.innerHTML = (result.items || []).map((item) => `
    <article class="music-picker-item ${item.available ? "" : "missing"}">
      <button class="bgm-favorite ${item.favorite ? "active" : ""}" data-action="toggle-bgm-favorite" data-id="${item.id}" data-favorite="${item.favorite ? "0" : "1"}" title="${item.favorite ? "取消收藏" : "收藏"}">★</button>
      <div class="bgm-track-info">
        <strong>${escapeHtml(item.name)}</strong>
        <span>${item.artist ? `${escapeHtml(item.artist)} · ` : ""}${item.duration ? `${formatDuration(item.duration)} · ` : ""}${escapeHtml(formatDate(item.downloaded_at))}</span>
        ${bgmMetadataBadge(item)}
      </div>
      <audio controls preload="none" src="${cBridgeBase}/api/cbridge/bgm/tracks/${item.id}/audio"></audio>
      <div class="bgm-row-actions">
        ${item.title ? "" : `<button class="button ghost" data-action="rename-bgm-track" data-id="${item.id}">命名</button>`}
        <button class="button primary" data-action="choose-bgm-track" data-id="${item.id}" ${item.available ? "" : "disabled"}>使用这首</button>
      </div>
    </article>`).join("") || '<div class="music-picker-empty"><strong>没有符合条件的音乐</strong><p>可以重新同步剪映，或更换搜索关键词。</p></div>';
}

async function loadBgmLibrary() {
  const library = state.bgmLibrary;
  const params = new URLSearchParams({ query: library.query, category: library.category, limit: "100", offset: "0" });
  const result = await cBridgeApi(`/api/cbridge/bgm/library?${params}`);
  state.bgmLibrary = { ...library, ...result, items: result.items || [] };
  renderBgmLibrary(result);
  document.querySelectorAll("[data-action='filter-bgm-library']").forEach((button) => {
    button.classList.toggle("active", button.dataset.category === state.bgmLibrary.category);
  });
}

async function loadBgmRecognitionSettings() {
  const settings = await cBridgeApi("/api/cbridge/bgm/settings");
  state.bgmLibrary.settings = settings;
  const token = document.getElementById("bgmAuddToken");
  const auto = document.getElementById("bgmAutoRecognize");
  const limit = document.getElementById("bgmBatchLimit");
  if (token) token.placeholder = settings.token_configured ? `已配置 ${settings.token_hint}；留空表示不修改` : "粘贴 AudD API Token";
  if (auto) auto.checked = Boolean(settings.auto_recognize);
  if (limit) limit.value = settings.batch_limit || 50;
  const status = document.getElementById("bgmRecognitionStatus");
  if (status) status.textContent = settings.token_configured ? "识曲服务已配置，可以在后台批量补全歌名。" : "尚未配置识曲 Token；当前只使用剪映本机保留的名称，不会上传音频。";
}

function setBgmSyncButtons(running) {
  document.querySelectorAll('[data-action="sync-bgm-library"], [data-action="sync-bgm-component"]').forEach((button) => {
    if (running && !button.dataset.bgmIdleText) button.dataset.bgmIdleText = button.textContent;
    button.disabled = running;
    button.textContent = running ? "正在扫描音乐…" : button.dataset.bgmIdleText || button.textContent;
    if (!running) delete button.dataset.bgmIdleText;
  });
}

async function syncBgmLibrary(showSuccess = true) {
  const result = await cBridgeApi("/api/cbridge/bgm/sync", { method: "POST", body: {} });
  state.bgmSyncReport = result;
  setBgmSyncButtons(Boolean(result.running));
  if (showSuccess) toast(result.message || `同步完成：共 ${result.total || 0} 首，已有名称 ${result.named || 0} 首。`, result.running ? "info" : ["partial","not_found","empty","failed"].includes(result.state) ? "error" : "success", 6500);
  const modal = document.getElementById("jianyingMusicModal");
  if (result.running) void pollBgmComponent();
  else if (modal && !modal.classList.contains("hidden")) await loadBgmLibrary();
  return result;
}

async function pollBgmComponent() {
  if (state.bgmPolling) return state.bgmPolling;
  state.bgmPolling = (async () => {
  for (let attempt = 0; attempt < 900; attempt += 1) {
    const status = await cBridgeApi("/api/cbridge/bgm/component");
    state.bgmComponent = status;
    setBgmSyncButtons(Boolean(status.running));
    const message = document.getElementById("bgmComponentMessage");
    if (message) message.textContent = status.message || "正在同步…";
    if (!status.running) {
      state.bgmSyncReport = status;
      const counters = document.querySelectorAll(".bgm-component-summary strong");
      [status.stats?.total, status.stats?.named, status.stats?.unnamed].forEach((value, index) => { if (counters[index]) counters[index].textContent = String(value || 0); });
      const modal = document.getElementById("jianyingMusicModal");
      if (modal && !modal.classList.contains("hidden")) await loadBgmLibrary();
      toast(status.message || "剪映 BGM 名称同步完成。", status.error || ["partial","not_found","empty","failed"].includes(status.state) || /^本地同步失败/.test(status.message || "") ? "error" : "success", 7500);
      return;
    }
    await sleep(1000);
  }
  throw new Error("音乐扫描仍未结束，请稍后查看本机组件状态。");
  })();
  try { await state.bgmPolling; }
  catch (error) { toast(`音乐扫描状态读取失败：${error.message}`, "error", 7500); }
  finally { state.bgmPolling = null; setBgmSyncButtons(false); }
}

async function openJianyingMusicPicker() {
  const modal = ensureMusicPickerModal();
  modal.classList.remove("hidden");
  const list = document.getElementById("jianyingMusicList");
  const hint = document.getElementById("jianyingMusicHint");
  list.innerHTML = '<div class="loading-card">正在建立可搜索的剪映音乐索引…</div>';
  hint.textContent = "正在同步剪映已经下载到本机的音乐…";
  if (macLocal) { await loadBgmLibrary(); hint.textContent = "选择已导入的音乐，或导入本地音乐文件。"; return; }
  const sync = await syncBgmLibrary(false);
  await Promise.all([loadBgmLibrary(), loadBgmRecognitionSettings()]);
  hint.textContent = sync.running || ["partial","not_found","empty","failed"].includes(sync.state) ? sync.message : "可以按歌名、作者或专辑搜索；收藏和最近使用会长期保留。";
}

async function pollBgmRecognition() {
  const statusElement = document.getElementById("bgmRecognitionStatus");
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const status = await cBridgeApi("/api/cbridge/bgm/recognition/status");
    if (statusElement) statusElement.textContent = status.message || "正在后台识曲…";
    if (!status.running) {
      await loadBgmLibrary();
      if (status.total) toast(status.message, status.matched ? "success" : "error", 7000);
      return;
    }
    await sleep(1500);
  }
}

function openMusicScopeModal(slot = 0) {
  slot = Number(slot);
  const available = availableMusicSegments();
  const track = musicTrack(slot);
  const selected = new Set(track.segments || []);
  const occupied = occupiedMusicSegments(slot);
  const assignable = available.filter((item) => !occupied.has(item));
  document.getElementById("musicScopeModal")?.remove();
  const modal = document.createElement("div");
  modal.id = "musicScopeModal";
  modal.className = "modal-backdrop";
  modal.dataset.musicSlot = String(slot);
  modal.innerHTML = `
    <div class="modal music-scope-modal">
      <div class="modal-header"><div><h2>第 ${slot + 1} 首 BGM 加入哪些片段？</h2><p>同一片段只能分配给一首 BGM；两首音乐交界处会按“交叉重叠时长”同时淡出、淡入。</p></div><button class="icon-button" data-action="close-music-scope">×</button></div>
      <div class="music-scope-body">
        <label class="music-scope-all"><input type="checkbox" id="musicScopeAll" ${assignable.length && assignable.every((item) => selected.has(item)) ? "checked" : ""}> <span><strong>选择全部可用片段</strong><small>已被另一首 BGM 使用的片段不会重复选择</small></span></label>
        <div class="music-scope-grid">
          ${available.map((item) => {
            const owner = occupied.get(item);
            const disabled = owner !== undefined;
            return `<label class="${disabled ? "disabled" : ""}"><input type="checkbox" data-music-segment="${item}" ${selected.has(item) ? "checked" : ""} ${disabled ? "disabled" : ""}> <span><strong>素材 ${item.toUpperCase()}</strong><small>${disabled ? `已被第 ${owner + 1} 首 BGM 使用` : `在 ${shellSourceLabel(item)} 片段中加入第 ${slot + 1} 首 BGM`}</small></span></label>`;
          }).join("")}
        </div>
      </div>
      <div class="modal-footer"><button class="button ghost" data-action="close-music-scope">取消</button><div class="spacer"></div><button class="button primary" data-action="save-music-scope">确认使用片段</button></div>
    </div>`;
  document.body.appendChild(modal);
}

function wizardPreviewDateTime(w = state.wizard) {
  return window.previewExport.wizardPreviewDateTime(w);
}

function watermarkPreviewTextSize(fontSize, spacing) {
  const size = Math.max(0.5, Number(fontSize || 24) / 3.2);
  const lineHeight = Math.max(size, size * 1.8 + Number(spacing || 0) / 3.2);
  const unit = value => macSoloWizard() ? `${value * 100 / 310}cqw` : `${value}px`;
  return { size: unit(size), lineHeight: unit(lineHeight) };
}

function watermarkPreviewLayer(layer, index, segment = state.wizard.previewSegment) {
  if (!layer.enabled) return "";
  if (layer.segment_scope !== "all" && layer.segment_scope !== segment) return "";
  const alpha = Math.max(0.01, (100 - Number(layer.transparency || 0)) / 100);
  const position = `wm-pos-${layer.position || "top_right"}`;
  const active = state.activeWatermarkLayer === index ? "is-active" : "";
  const [canvasWidth, canvasHeight] = state.wizard.resolution === "720x1280"
    ? [720, 1280]
    : [1080, 1920];
  const margin = Math.max(0, Math.min(500, Number(layer.margin || 0)));
  const offsetX = Math.max(-4000, Math.min(4000, Number(layer.offset_x || 0)));
  const offsetY = Math.max(-4000, Math.min(4000, Number(layer.offset_y || 0)));
  const edgeStyle = `--wm-margin-x:${margin / canvasWidth * 100}%;--wm-margin-y:${margin / canvasHeight * 100}%;--wm-offset-x:${offsetX / canvasWidth * 100}%;--wm-offset-y:${offsetY / canvasHeight * 100}%;`;
  if (["text", "datetime"].includes(layer.type)) {
    const value = layer.type === "datetime" ? wizardPreviewDateTime() : layer.text;
    const textSize = watermarkPreviewTextSize(layer.font_size, layer.line_spacing);
    const displayValue = layer.direction === "vertical"
      ? [...value.replaceAll("\n", "")].map(escapeHtml).join("<br>")
      : escapeHtml(value).replaceAll("\n", "<br>");
    const color = Object.hasOwn(WATERMARK_TEXT_COLORS, layer.color) ? layer.color : "white";
    const style = `${edgeStyle}opacity:${alpha};color:${color};font-size:${textSize.size};line-height:${textSize.lineHeight};text-align:${layer.text_align || "left"};`;
    return `<div class="canvas-layer canvas-editable-layer canvas-text ${position} ${active} ${layer.batch_default ? "batch-default-watermark" : ""} ${layer.direction === "vertical" ? "vertical" : ""} ${layer.box ? "boxed" : ""}"
      data-watermark-layer-index="${index}" data-watermark-kind="text" style="${style}" title="拖动调整位置；拖动右下角调整字号">
      <span class="canvas-layer-content">${displayValue}</span><i class="canvas-resize-handle" title="拖动缩放"></i>
    </div>`;
  }
  const asset = state.watermarkAssets.find((item) => item.id === Number(layer.asset_id));
  if (!asset) return `<div class="canvas-layer canvas-editable-layer canvas-placeholder ${position} ${active}"
    data-watermark-layer-index="${index}" data-watermark-kind="media" style="${edgeStyle}">请选择素材</div>`;
  if (asset.available === false) return `<div class="canvas-layer canvas-editable-layer canvas-placeholder ${position} ${active}"
    data-watermark-layer-index="${index}" data-watermark-kind="media" style="${edgeStyle}">${escapeHtml(asset.name)}：文件缺失，请重新导入</div>`;
  const full = layer.type === "video" && ["cover", "contain"].includes(layer.fit);
  const style = full ? "" : `${edgeStyle}width:${Math.max(1, Math.min(100, Number(layer.size_pct || 16)))}%;`;
  const resizeHandle = full ? "" : '<i class="canvas-resize-handle" title="拖动缩放"></i>';
  if (layer.type === "video") {
    return `<div class="canvas-layer canvas-editable-layer canvas-media ${position} ${active} ${full ? "canvas-full" : ""}"
      data-watermark-layer-index="${index}" data-watermark-kind="media" style="${style}" title="拖动调整位置；拖动右下角调整大小">
      <video class="canvas-media-content" style="opacity:${alpha};object-fit:${layer.fit};" src="${asset.preview_url}" muted ${macSoloWizard() ? 'preload="metadata"' : "autoplay"} loop playsinline></video>${resizeHandle}
    </div>`;
  }
  return `<div class="canvas-layer canvas-editable-layer canvas-media ${position} ${active}"
    data-watermark-layer-index="${index}" data-watermark-kind="media" style="${style}" title="拖动调整位置；拖动右下角调整大小">
    <img class="canvas-media-content" style="opacity:${alpha};" src="${asset.preview_url}" alt="${escapeAttr(asset.name)}">${resizeHandle}
  </div>`;
}

function previewRenderFingerprint(w) {
  return window.previewExport.previewFingerprint(w.watermarks, w.resolution, state.watermarkAssets.map(asset => ({ id: asset.id, preview_url: asset.preview_url, available: asset.available, name: asset.name })), w.preview_datetime_value);
}

async function ensureWizardPreviewRender() {
  const w = state.wizard;
  if (!(w.watermarks || []).some(layer => layer.enabled)) {
    delete w.preview_render;
    delete w.preview_render_fingerprint;
    delete w.preview_render_canvas_width;
    return undefined;
  }
  if (!window.previewExport) throw new Error("预览导出模块没有加载，请刷新页面后重试。");
  wizardPreviewDateTime(w);
  const fingerprint = previewRenderFingerprint(w);
  let canvas = document.querySelector(".watermark-studio .preview-canvas");
  const visibleWidth = canvas?.getBoundingClientRect().width;
  if (w.preview_render && w.preview_render_fingerprint === fingerprint && (!visibleWidth || Math.abs(visibleWidth - w.preview_render_canvas_width) < 0.1)) return w.preview_render;
  let fallback;
  if (!canvas) {
    fallback = document.createElement("div");
    fallback.className = "preview-canvas";
    Object.assign(fallback.style, { position: "fixed", left: "-20000px", top: "0", width: "310px", height: (310 * 16 / 9) + "px", pointerEvents: "none" });
    document.body.appendChild(fallback);
    canvas = fallback;
  }
  try {
    const result = await window.previewExport.capturePreview({ watermarks: w.watermarks, resolution: w.resolution, canvas, renderLayer: watermarkPreviewLayer });
    if (fingerprint !== previewRenderFingerprint(w)) throw new Error("图层在捕捉期间发生变化，请再次点击继续。");
    w.preview_render = result;
    w.preview_render_fingerprint = fingerprint;
    w.preview_render_canvas_width = canvas.getBoundingClientRect().width;
    return result;
  } finally { fallback?.remove(); }
}

function watermarkPlayerIcon(icon, content) {
  return `<svg data-player-icon="${icon}" aria-hidden="true" viewBox="0 0 24 24">${content}</svg>`;
}

function renderWatermarkPlayback(w) {
  const rates = [0.5, 0.75, 1, 1.25, 1.5, 2].map(rate => [String(rate), `${rate}x`]);
  const rate = String(w.watermarkPlaybackRate || 1);
  const speed = renderSoloPicker({
    id: "soloPreviewRate", kind: "watermark-rate", label: "预览播放倍速", selected: `${rate}x`,
    content: `<div class="solo-catalog-list" aria-label="预览播放倍速">${renderSoloPickerOptions(rates, rate, "solo-watermark-rate")}</div>`,
  });
  return `<div class="watermark-playback">
    <input type="range" min="0" max="1" value="0" step="0.01" aria-label="预览播放进度" data-watermark-seek disabled>
    <div class="watermark-player-actions">
      <button type="button" data-action="toggle-watermark-playback" aria-label="播放" title="播放" data-playing="false">
        ${watermarkPlayerIcon("play", '<path fill="currentColor" d="M7 4v16l13-8z"/>')}
        ${watermarkPlayerIcon("pause", '<path fill="currentColor" d="M6 5h4v14H6zm8 0h4v14h-4z"/>')}
      </button>
      <span class="watermark-time"><span data-watermark-time>00:00</span><span aria-hidden="true"> / </span><span data-watermark-duration>00:00</span></span>
      <div class="watermark-speed">${speed}</div>
      <div class="watermark-volume">
        <button type="button" data-action="toggle-watermark-mute" aria-label="静音" title="静音" data-muted="false">
          ${watermarkPlayerIcon("speaker", '<path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3z"/><path d="M15 9a5 5 0 0 1 0 6m2-8a8 8 0 0 1 0 10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>')}
          ${watermarkPlayerIcon("muted", '<path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3z"/><path d="m16 10 5 5m0-5-5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>')}
        </button>
        <div class="watermark-volume-panel"><input type="range" min="0" max="1" value="1" step="0.01" aria-label="预览音量" data-watermark-volume></div>
      </div>
      <button type="button" data-action="fullscreen-watermark-preview" aria-label="全屏" title="全屏" data-fullscreen="false">
        ${watermarkPlayerIcon("expand", '<path d="M9 4H4v5m11-5h5v5m0 6v5h-5m-11-5v5h5" fill="none" stroke="currentColor" stroke-width="2.4"/>')}
        ${watermarkPlayerIcon("collapse", '<path d="M4 9h5V4m11 5h-5V4m0 16v-5h5m-11 5v-5H4" fill="none" stroke="currentColor" stroke-width="2.4"/>')}
      </button>
    </div>
  </div>`;
}

function watermarkPreview() {
  const w = state.wizard;
  const solo = macSoloWizard();
  const source = selectedSourcePreview(w.previewSegment || "a");
  const background = source
    ? `<video class="canvas-source" src="${escapeAttr(source)}" ${solo ? 'preload="metadata"' : "muted autoplay loop"} playsinline></video>`
    : '<div class="canvas-empty"><strong>9:16 即时预览</strong><span>当前素材组没有已选视频，请返回素材选择。</span></div>';
  const segments = `<div class="preview-segment-switch" aria-label="切换预览片段">
    ${enabledSourceSegments().map(key=>`<button type="button" class="${w.previewSegment === key ? "active" : ""}" data-action="preview-watermark-segment" data-segment="${key}" aria-pressed="${w.previewSegment === key}">预览 ${shellSourceLabel(key)} 段</button>`).join("")}
  </div>`;
  return `
    <div class="watermark-preview">
      ${solo ? "<h3>画面预览</h3>" : ""}
      <div class="watermark-player">
        <div class="preview-canvas">
          ${background}
          <div class="safe-guide safe-top"></div>
          <div class="safe-guide safe-bottom"></div>
          ${w.watermarks.map((layer, index) => watermarkPreviewLayer(layer, index)).join("")}
        </div>
        ${solo && source ? renderWatermarkPlayback(w) : ""}
      </div>
      ${segments}
      <div class="preview-note">可直接点击图层后拖动位置；拖动右下角控制点可缩放，并与右侧 X/Y、字号或贴纸尺寸同步。虚线为平台安全区参考。</div>
    </div>`;
}

function syncSoloWatermarkPlayback(alignOverlay = false) {
  const player = document.querySelector(".mac-solo-watermark .watermark-player");
  const video = player?.querySelector(".canvas-source");
  if (!video) return;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const seek = player.querySelector("[data-watermark-seek]");
  seek.max = duration || 1;
  seek.value = video.currentTime;
  seek.disabled = !duration;
  seek.style.setProperty("--played", `${duration ? video.currentTime * 100 / duration : 0}%`);
  player.querySelector("[data-watermark-time]").textContent = formatDuration(video.currentTime);
  player.querySelector("[data-watermark-duration]").textContent = formatDuration(duration);
  const w = state.wizard;
  const rate = w.watermarkPlaybackRate || 1;
  if (video.playbackRate !== rate) video.playbackRate = rate;
  const volume = w.watermarkPlaybackVolume ?? 1;
  if (video.volume !== volume) video.volume = volume;
  if (video.muted !== Boolean(w.watermarkPlaybackMuted)) video.muted = Boolean(w.watermarkPlaybackMuted);
  const muted = video.muted || !video.volume;
  player.querySelector("[data-watermark-volume]").value = muted ? 0 : video.volume;
  const playing = !video.paused && !video.ended;
  const fullscreen = document.fullscreenElement === player;
  for (const [action, flag, on, off] of [
    ["toggle-watermark-playback", "playing", "暂停", "播放"],
    ["toggle-watermark-mute", "muted", "取消静音", "静音"],
    ["fullscreen-watermark-preview", "fullscreen", "退出全屏", "全屏"],
  ]) {
    const button = player.querySelector(`[data-action="${action}"]`);
    const active = { playing, muted, fullscreen }[flag];
    button.dataset[flag] = active;
    button.title = active ? on : off;
    button.setAttribute("aria-label", button.title);
  }
  player.querySelectorAll("video.canvas-media-content").forEach(overlay => {
    overlay.playbackRate = video.playbackRate;
    if (alignOverlay && Number.isFinite(overlay.duration) && overlay.duration > 0) overlay.currentTime = video.currentTime % overlay.duration;
    if (video.paused || video.ended) overlay.pause();
    else if (overlay.paused) void overlay.play().catch(() => {});
  });
}

for (const event of ["loadedmetadata", "durationchange", "timeupdate", "play", "pause", "ended", "seeked", "ratechange"]) {
  document.addEventListener(event, ({ target }) => {
    if (target.matches?.(".mac-solo-watermark .canvas-source")) syncSoloWatermarkPlayback(event === "seeked");
    else if (event === "loadedmetadata" && target.matches?.(".mac-solo-watermark video.canvas-media-content")) syncSoloWatermarkPlayback(true);
  }, true);
}
document.addEventListener("fullscreenchange", () => syncSoloWatermarkPlayback());

function renderExportFields(w) {
  const settings = Object.entries(WIZARD_EXPORT_OPTIONS).map(([kind, { id, label, items }]) => {
    const selected = items.find(([value]) => value === w[kind]) || items[0];
    if (macSoloWizard()) return renderSoloPicker({
      id, kind, label, selected: selected[1],
      content: `<div class="solo-catalog-list" aria-label="${label}">${renderSoloPickerOptions(items, selected[0], "solo-export-option")}</div>`,
    });
    return `<div class="field">
      <label for="${id}">${label}</label>
      <select class="select" id="${id}" data-wizard="${kind}">
        ${items.map(([value, name]) => `<option value="${value}" ${value === selected[0] ? "selected" : ""}>${name}</option>`).join("")}
      </select>
    </div>`;
  }).join("");
  return `${settings}
  <div class="field span-2">
    <label for="wizardOutputDir">导出保存位置 <span class="optional">（留空使用默认位置）</span></label>
    <div class="input-row">
      <input class="input" id="wizardOutputDir" aria-describedby="wizardOutputHint" data-wizard="output_dir" value="${escapeAttr(w.output_dir)}" placeholder="默认保存到本机“导出视频”文件夹">
      <button class="button ghost" data-action="browse-folder" data-target="output_dir">选择文件夹</button>
    </div>
    <p class="hint" id="wizardOutputHint">自动按“创建日期 / 计划名称＋编号”分文件夹保存，同一计划继续生成时仍保存到原计划文件夹。</p>
  </div>`;
}

function wizardSourceContent(w) {
  return `${macSoloWizard() ? "" : `<div class="starion-auto-toolbar" style="display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;margin-bottom:18px">${renderStarionAutoSettings(w)}</div>`}
      <div class="source-group-toolbar"><span>当前 ${sourceSegments(w).length} / ${SOURCE_KEYS.length} 组</span><button type="button" class="button soft" data-action="add-source-group" ${sourceSegments(w).length>=SOURCE_KEYS.length?`disabled title="最多同时使用 ${SOURCE_KEYS.length} 组素材"`:''}>＋ 添加素材组</button>${sourceSegments(w).length>=SOURCE_KEYS.length?`<span role="status">已达 ${SOURCE_KEYS.length} 组上限</span>`:''}</div>
      <div class="source-grid dynamic-source-grid">${sourceSegments(w).map(key=>sourceCard(key.toUpperCase(),w['folder_'+key],w['scan'+key.toUpperCase()],true)).join('')}</div>
      ${enabledSourceSegments(w).length<2?'<div class="recommendation" role="status">请至少选择两组素材后继续。</div>':''}`;
}
const MAX_PLAN_COMBINATIONS = 100000;
const SOLO_COMBINATION_LIMIT_MESSAGE = "单个计划最多支持 100,000 条组合，请返回「素材组」减少已选视频，或更换组合优先级。";

function soloFirstBatchLimit(w) {
  const overrides = w.preview && w.preview_has_overrides && w.preview.basis === previewBasis(w);
  const excluded = new Set((w.excluded_combinations || []).map(item => item.occurrence_id).filter(Boolean));
  const available = overrides && w.priority_preset !== "custom_fixed"
    ? plannedPreviewRows(w).length
    : availableCombinationCount(w) - excluded.size;
  return Math.max(0, Math.min(MAX_PLAN_COMBINATIONS, available));
}

function renderWizardPriority(w, presets) {
  return `<section class="span-2 wizard-priority" aria-labelledby="wizardPriorityTitle">
    <h3 id="wizardPriorityTitle">组合优先级</h3>
    <div class="choice-grid">
      ${Object.entries(presets).map(([key, meta]) => `
        <button class="choice-card ${w.priority_preset === key ? "selected" : ""}" type="button" data-action="select-preset" data-preset="${key}" aria-pressed="${w.priority_preset === key}" ${w.preview_loading && macSoloWizard() ? "disabled" : ""}>
          <div class="choice-card-heading">
            <strong>${priorityPresetText(meta.title)}</strong>
            ${meta.recommended ? '<span class="recommend-tag">推荐</span>' : ""}
          </div>
          <p>${priorityPresetText(meta.description)}</p>
        </button>`).join("")}
    </div>
    ${w.priority_preset === "custom_fixed" ? `<div class="fixed-groups-panel">
      <strong>选择要固定的文件夹</strong>
      <div class="fixed-groups-options">
        ${enabledSourceSegments(w).map(key => `<label><input type="checkbox" data-fixed-group="${key}" ${(w.fixed_groups || ["a"]).includes(key) ? "checked" : ""} ${w.preview_loading && macSoloWizard() ? "disabled" : ""}><span>${escapeHtml(shellSourceTitle(key, w))}${macSoloWizard() ? ` <small>已选 ${selectedMaterialItems(key, w).length}</small>` : ""}</span></label>`).join("")}
      </div>
      <p>${escapeHtml(fixedGroupSummary(w))}</p>
    </div>` : ""}
  </section>`;
}

function renderSoloGenerationRange(w, presets) {
  const max = w.preview_loading ? 0 : soloFirstBatchLimit(w);
  return `<div class="solo-range-fields">
    <div class="solo-range-card">
      <div class="solo-range-label" id="soloTheoreticalLabel">理论组合数量</div>
      <output aria-labelledby="soloTheoreticalLabel" id="soloTheoreticalCount">${w.preview_loading ? "—" : theoreticalCombinationCount(w).toLocaleString("zh-CN")}</output>
    </div>
    <div class="solo-range-card solo-first-batch">
      <label class="solo-range-label" for="soloFirstBatchCount">首批生成</label>
      <div class="solo-batch-input">
        <input id="soloFirstBatchCount" type="number" inputmode="numeric" step="1" min="1" max="${max}" required class="input" data-wizard-number="first_batch_count" aria-describedby="soloFirstBatchLimit soloFirstBatchError" value="${escapeAttr(w.first_batch_count ?? "")}" ${w.preview_loading ? "disabled" : ""}>
        <span aria-hidden="true">条</span>
      </div>
      <p class="field-help" id="soloFirstBatchLimit">${w.preview_loading ? "正在计算组合…" : max ? `填写 1–${max.toLocaleString("zh-CN")} 条` : "当前没有可生成的组合"}</p>
      <p class="solo-number-warning" id="soloFirstBatchError" role="alert" hidden></p>
    </div>
  </div>
  ${renderWizardPriority(w, presets)}
  <p class="recommendation solo-priority-explanation" role="status">${priorityPresetText(presets[w.priority_preset]?.description || "")}</p>`;
}

function renderSavedWatermarkSchemes(w) {
  return `<div class="watermark-scheme-group">
      <div class="field">
        <label for="watermarkSchemeSelect">已保存的水印方案</label>
        <select class="select" id="watermarkSchemeSelect" data-wizard="watermarkSchemeId">
          ${savedWatermarkPresetOptions()}
        </select>
      </div>
      <button class="button ghost" data-action="apply-saved-watermark-preset" ${w.watermarkSchemeId ? "" : "disabled"}>应用方案</button>
      <button class="button danger" data-action="delete-watermark-preset" ${w.watermarkSchemeId ? "" : "disabled"}>删除方案</button>
    </div>`;
}

function renderWatermarkSchemeControls(w) {
  return `<div class="watermark-scheme-panel">
    ${renderSavedWatermarkSchemes(w)}
    <div class="watermark-scheme-group">
      <div class="field">
        <label for="watermarkSchemeName">保存当前设置为方案</label>
        <input class="input" id="watermarkSchemeName" data-wizard="watermarkSchemeName" value="${escapeAttr(w.watermarkSchemeName)}" placeholder="例如：小树剪辑版">
      </div>
      <button class="button primary" data-action="save-watermark-preset">保存当前方案</button>
    </div>
  </div>
  <p class="scheme-help">保存后会记住为“上次使用”，下次新建计划将自动读取。相同名称再次保存会更新原方案。</p>`;
}

function renderSoloSavedWatermarkSchemes(w) {
  const items = state.watermarkPresets?.items || [];
  if (!items.length) return '<p class="solo-scheme-empty">还没有保存的方案</p>';
  return `<ul class="solo-scheme-list">${items.map((item) => {
    const active = w.watermarkPreset === "saved" && w.watermarkSchemeId === item.id;
    return `<li class="solo-scheme-row ${active ? "is-selected" : ""}">
      <div class="solo-scheme-choice">
        <strong>${escapeHtml(item.name)}</strong><small>${item.layers.length} 个图层${active ? " · 已应用" : ""}</small>
      </div>
      <button type="button" class="button ghost small-button" data-action="apply-saved-watermark-preset" data-preset-id="${escapeAttr(item.id)}">应用方案</button>
      <button type="button" class="button ghost small-button solo-scheme-delete" data-action="delete-watermark-preset" data-preset-id="${escapeAttr(item.id)}" aria-label="删除${escapeAttr(item.name)}">删除</button>
    </li>`;
  }).join("")}</ul>`;
}

function renderSoloWatermarkSchemeMenu(w) {
  return `<div class="solo-watermark-actions">
    <details class="solo-catalog-picker solo-watermark-manage" data-solo-catalog="watermark-schemes">
      <summary class="button" id="soloWatermarkManage">已保存的水印方案
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </summary>
      <div class="solo-catalog-menu solo-watermark-scheme-menu">${renderSoloSavedWatermarkSchemes(w)}</div>
    </details>
    <button type="button" class="button primary" id="soloWatermarkSave" data-action="open-solo-watermark-save">保存当前方案</button>
  </div>`;
}

async function saveWatermarkPreset(w, name, solo) {
  if (!name) throw new Error("请填写水印方案名称。");
  const offsets = watermarkOffsetList(w.watermarks);
  state.watermarkPresets = await api("/api/settings/watermark-presets", {
    method: "POST",
    body: { id: solo ? undefined : w.watermarkSchemeId, create_only: solo || undefined, name, layers: w.watermarks },
  });
  const saved = state.watermarkPresets.last_used;
  try {
    const layoutSettings = await cBridgeApi("/api/cbridge/watermark/layouts", {
      method: "POST",
      body: { kind: "preset", id: saved?.id || w.watermarkSchemeId, name: saved?.name || name, offsets },
    });
    state.watermarkPresets = mergeWatermarkLayoutSettings(state.watermarkTemplate, state.watermarkPresets, layoutSettings).presets;
  } catch (error) {
    toast(`水印方案已保存，但布局保存失败：${error.message}。恢复后请手动再次保存。`, "error", 7000);
  }
  w.watermarkSchemeId = saved?.id || "";
  w.watermarkSchemeName = saved?.name || name;
  w.watermarkPreset = "saved";
  if (state.wizard === w && state.view === "new") {
    renderWizard();
    if (solo) recordSoloDraftEdit();
  }
  toast(solo ? "水印方案已保存。" : "水印方案已保存，下次新建计划会自动读取。", "success");
}

function openSoloWatermarkSave(w) {
  if (document.getElementById("soloWatermarkSaveDialog")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "soloWatermarkSaveDialog";
  dialog.className = "modal solo-draft-dialog";
  dialog.setAttribute("aria-labelledby", "soloWatermarkSaveTitle");
  dialog.innerHTML = `
      <div class="modal-header">
        <h2 id="soloWatermarkSaveTitle">保存当前方案</h2>
        <button type="button" class="icon-button" data-close-save aria-label="关闭">×</button>
      </div>
    <form autocomplete="off">
      <div class="field solo-watermark-save-field">
        <label for="soloWatermarkSchemeName">方案名称</label>
        <input class="input" id="soloWatermarkSchemeName" autocomplete="off" value="${escapeAttr(w.watermarkSchemeName)}" placeholder="例如：小树剪辑版" aria-describedby="soloWatermarkSaveHint" autofocus required>
        <p class="hint" id="soloWatermarkSaveHint">${w.watermarks.length} 个图层</p>
        <p class="solo-batch-error" role="alert" hidden></p>
      </div>
      <div class="modal-footer">
        <div class="spacer"></div>
        <button type="button" class="button ghost" data-cancel>取消</button>
        <button type="submit" class="button primary">保存方案</button>
      </div>
    </form>`;
  const form = dialog.querySelector("form");
  const input = form.querySelector("input");
  const cancel = form.querySelector("[data-cancel]");
  const close = dialog.querySelector("[data-close-save]");
  const submit = form.querySelector('[type="submit"]');
  const feedback = form.querySelector('[role="alert"]');
  [close, cancel].forEach(button => button.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("cancel", event => { if (submit.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    dialog.remove();
    document.getElementById("soloWatermarkSave")?.focus({ preventScroll: true });
  }, { once: true });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const name = input.value.trim();
    if (!name || state.watermarkPresets?.items?.some(item => item.name.trim() === name)) {
      feedback.textContent = name ? "已经有同名方案，请换一个名称。" : "请填写水印方案名称。";
      feedback.hidden = false;
      input.focus();
      return;
    }
    feedback.hidden = true;
    submit.disabled = close.disabled = cancel.disabled = input.readOnly = true;
    submit.textContent = "正在保存…";
    try {
      await saveWatermarkPreset(w, name, true);
      dialog.close();
    } catch (error) {
      feedback.textContent = error.message;
      feedback.hidden = false;
    } finally {
      submit.disabled = close.disabled = cancel.disabled = input.readOnly = false;
      submit.textContent = "保存方案";
    }
  });
  document.body.appendChild(dialog);
  dialog.showModal();
  input.select();
}

function renderWatermarkStudio(w, solo) {
  const presets = solo ? SOLO_WATERMARK_PRESETS : watermarkPresetMeta;
  const fixed = hasFixedSoloWatermarkLayers(w);
  const heading = w.watermarkPreset === "none" ? "不添加图层" : presets[w.watermarkPreset]?.title || "自定义";
  const count = fixed ? `${w.watermarks.filter(layer => layer.enabled).length}/${w.watermarks.length}` : w.watermarks.length;
  return `${solo ? `<div class="solo-watermark-signature field">
    <label for="soloWatermarkSignature">成片署名</label>
    <input id="soloWatermarkSignature" class="input" data-wizard="editor_initials" maxlength="12" pattern="[A-Za-z0-9]{0,12}" value="${escapeAttr(w.editor_initials)}" placeholder="如 LY（选填）">
  </div>` : ""}
  <div class="watermark-preset-grid">
    ${Object.entries(presets).map(([key, meta]) => `
      <button type="button" class="watermark-preset ${w.watermarkPreset === key ? "selected" : ""}" data-action="select-watermark-preset" data-preset="${key}" aria-pressed="${w.watermarkPreset === key}">
        <strong>${meta.title}</strong><span>${meta.description}</span>
      </button>`).join("")}
  </div>
  ${solo ? "" : renderWatermarkSchemeControls(w)}
  <div class="watermark-studio">
    ${watermarkPreview()}
    <div class="layer-editor">
      <div class="layer-toolbar">
        <div>${solo ? `<h3>${heading}</h3><span class="watermark-layer-count">${count}</span>` : `<strong>图层</strong><span>${w.watermarks.length}/12</span>`}</div>
        <div ${fixed ? "hidden" : ""}>
          <button class="button soft" data-action="add-watermark-layer" data-layer-type="text" ${w.watermarks.length >= 12 ? "disabled" : ""}>＋文字</button>
          <button class="button soft" data-action="add-watermark-layer" data-layer-type="image" ${w.watermarks.length >= 12 ? "disabled" : ""}>＋贴纸</button>
          <button class="button soft" data-action="add-watermark-layer" data-layer-type="video" ${w.watermarks.length >= 12 ? "disabled" : ""}>＋视频覆层</button>
        </div>
      </div>
      <div class="layer-list">
        ${w.watermarks.map(watermarkLayerCard).join("") || `
          <div class="layer-empty">
            <strong>当前不添加水印</strong>
            <span>选择上方方案，或手动增加一个图层。</span>
          </div>`}
      </div>
    </div>
  </div>`;
}


function soloConfirmationState(w) {
  const rows = currentBatchPreviewRows(w);
  const durations = rows.map(row => previewDurationStatus(row));
  const passed = durations.filter(status => status.known && !status.exceeded).length;
  const exceeded = durations.filter(status => status.exceeded).length;
  const unknown = rows.length - passed - exceeded;
  const duplicates = w.preview?.batch_analysis?.duplicateCount || 0;
  return { rows, durations, passed, exceeded, unknown, duplicates };
}

function renderSoloConfirmation(w, check) {
  const { rows, durations, passed, exceeded, unknown, duplicates } = check;
  const stateClass = exceeded ? "has-overdue" : unknown || !rows.length || w.preview_loading ? "is-pending" : "all-clear";
  const summary = !rows.length ? "本批暂无组合"
    : w.preview_loading ? "正在检查本批组合时长…"
    : `${passed} 条通过${exceeded ? ` · ${exceeded} 条超长` : ""}${unknown ? ` · ${unknown} 条待确认` : ""}`;
  return `<div class="solo-confirm-content">
    <section class="duration-check-summary ${stateClass}" aria-labelledby="soloDurationTitle">
      <div class="duration-check-icon" aria-hidden="true">${exceeded ? "!" : stateClass === "all-clear" ? "✓" : "–"}</div>
      <div class="solo-duration-copy">
        <h3 id="soloDurationTitle" tabindex="-1">本批成片时长检查</h3>
        <p><span role="status">${summary}</span><span class="solo-duration-limit">最长 ${MAX_EXPORT_DURATION_SECONDS} 秒（4分59秒）</span></p>
      </div>
      <div class="solo-duration-actions">
        <button type="button" class="button ghost" data-action="open-overlength-picker" ${!exceeded || w.preview_loading ? "disabled" : ""}>处理超长组合（${exceeded}）</button>
        ${unknown && !w.preview_loading ? '<button type="button" class="button ghost" data-action="retry-solo-durations">重新读取时长</button>' : ""}
      </div>
    </section>
    ${renderStarionAutoConfirmation(w)}
    <section class="solo-confirm-preview" aria-labelledby="soloPreviewTitle">
      <div class="preview-heading-row">
        <h3 id="soloPreviewTitle" tabindex="-1">首批组合顺序预览</h3>
        <span class="solo-preview-total">${rows.length} 条组合</span>
      </div>
      ${duplicates ? '<p class="solo-confirm-duplicates" role="alert">首批有重复组合，请点击素材替换，或删除重复项。</p>' : ""}
      ${rows.length ? `<ol class="preview-list solo-combination-list">
        ${rows.map((item, index) => {
          const keys = SOURCE_KEYS.filter(key => item[key + "_path"]);
          return `<li class="preview-row dynamic-preview-row ${durations[index].exceeded ? "is-overlong" : ""}">
          <span class="index" aria-label="第 ${item.sequence} 条">${String(item.sequence).padStart(2, "0")}${item.duplicate_of ? `<small class="duplicate-reference">与第 ${item.duplicate_of} 条重复</small>` : ""}</span>
          <div class="preview-materials" style="--solo-material-columns:${Math.max(1, Math.min(6, keys.length))}" tabindex="0" aria-label="第 ${item.sequence} 条组合素材">${keys.map((key, i) => `<span class="solo-material-slot">${i % 6 ? '<span class="join" aria-hidden="true">＋</span>' : ""}${previewMaterialButton(item, key, index)}</span>`).join("")}</div>
          ${renderSoloCombinationDuration(durations[index])}
          <div class="solo-combination-actions">
            <button type="button" class="button ghost preview-delete-combination" data-action="delete-preview-combination" data-row-index="${index}" aria-label="删除第 ${item.sequence} 条组合" title="从本次计划中删除这条组合">删除</button>
          </div>
        </li>`;
        }).join("")}
      </ol>` : '<p class="solo-confirm-empty">请返回「生成范围」设置首批生成数量。</p>'}
    </section>
  </div>`;
}

function renderWizard(keepViewport = true) {
  syncWizardPreviewMedia();
  const previousStep = Number(document.querySelector(".wizard-shell")?.dataset.wizardStep || 0);
  const preserveStep = [4, 5].includes(state.wizard?.step);
  const viewport = keepViewport && preserveStep && previousStep === state.wizard?.step ? captureWizardViewport() : null;
  setPage(macLocal ? "单人剪辑" : "新建剪辑计划", "一次定义范围，多天持续生成");
  const w = state.wizard;
  const solo = macSoloWizard();
  const usesLocalMedia = solo && sourceSegments(w).some(key => window.AutoCutBrowserFolders.isLocal(w["folder_" + key]));
  if (solo && w.step === 1 && w.solo_plan_started_ms === undefined) w.solo_plan_started_ms = Date.now();
  const presets = priorityPresetMeta(w);
  let confirmCheck = null;
  let title = "";
  let subtitle = "";
  let content = "";
  if (w.step === 1) {
    title = "先给这次剪辑工作取个名字";
    subtitle = "计划会持续记录组合覆盖率和每一次生成批次。";
    content = `
      <div class="form-grid plan-info-grid">
        <div class="field">
          <label>计划名称 <span class="required">*</span></label>
          <input class="input" data-wizard="name" value="${escapeAttr(w.name)}" placeholder="例如：夏季素材 A+B 完整测试">
        </div>
        <div class="field">
          <label>成片起始序号 <span class="required">*</span></label>
          <input type="number" min="1" max="999999999" class="input" data-wizard="start_sequence" value="${escapeAttr(w.start_sequence)}" placeholder="例如：5084">
          <span class="field-help">接续已生成和已加入队列的最大序号；只为本批占号，未生成的组合不提前占号。你也可以直接修改。</span>
        </div>
        <div class="field span-2">
          <label>计划备注 <span class="optional">（选填）</span></label>
          <textarea class="textarea" data-wizard="notes" placeholder="记录这次计划的目标或背景">${escapeHtml(w.notes)}</textarea>
        </div>

        <div class="recommendation span-2">视频生成后，还可以给每个具体组合添加一个或多个平台标签。</div>
      </div>`;
    if (macSoloWizard()) {
      title = "选择素材组";
      subtitle = "";
      content = `<div class="mac-solo-plan-info">
        <label><span>计划名称 <span class="required" aria-hidden="true">*</span></span>
          <input class="input" data-wizard="name" required value="${escapeAttr(w.name)}" placeholder="为这次剪辑取名">
        </label>
        <label><span>成片起始序号 <span class="required" aria-hidden="true">*</span></span>
          <input type="text" inputmode="numeric" autocomplete="off" maxlength="9" class="input" data-wizard="start_sequence" required aria-describedby="soloStartSequenceError" value="${escapeAttr(formatExportSequence(w.start_sequence))}" placeholder="例如：0001">
          <span class="solo-number-warning" id="soloStartSequenceError" role="alert" hidden></span>
        </label>
      </div>${wizardSourceContent(w)}
      <section class="solo-output-settings" aria-labelledby="soloOutputTitle">
        <h3 id="soloOutputTitle">输出设置</h3>
        ${renderSoloAutoOutput(w)}
        <div class="form-grid solo-export-fields">${renderExportFields(w)}</div>
      </section>`;
    }
  } else if (w.step === 2) {
    title = "选择拼接素材组";
    subtitle = `按 ${sourceSegments(w).map(key=>shellSourceLabel(key,w)).join(" → ")} 的顺序拼接，最多 ${SOURCE_KEYS.length} 组；至少选择两组素材。`;
    content = wizardSourceContent(w);
  } else if (w.step === 3) {
    const p = w.preview;
    title = macSoloWizard() ? "生成范围" : "决定生成多少，以及先生成哪些";
    subtitle = macSoloWizard() ? "" : "全部组合可以保留，本次只生成你指定的数量。";
    content = macSoloWizard() ? renderSoloGenerationRange(w, presets) : `
      ${w.preview_loading ? '<div class="wizard-loading-panel"><span class="loading-spinner"></span><div><strong>正在读取素材并计算组合</strong><p>页面已经进入下一步，数量和预览会在后台补充。</p></div></div>' : ""}
      <div class="number-summary">
        <div class="number-card"><span>理论组合</span><strong>${p?.theoretical_count ?? "—"}</strong></div>
        <div class="number-card"><span>计划目标</span><strong>${p?.target_count ?? w.target_count}</strong></div>
        <div class="number-card"><span>首批生成</span><strong>${p?.first_batch_count ?? w.first_batch_count}</strong></div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>计划目标</label>
          <select class="select" data-wizard="targetMode">
            <option value="all" ${w.targetMode === "all" ? "selected" : ""}>保留全部理论组合</option>
            <option value="custom" ${w.targetMode === "custom" ? "selected" : ""}>自定义目标数量</option>
          </select>
        </div>
        <div class="field">
          <label>目标数量</label>
          <div class="input-row target-count-row">
            <input type="number" min="1" max="${p?.available_count || p?.theoretical_count || 100000}" class="input" data-wizard-number="target_count" value="${w.target_count}" ${w.targetMode === "all" ? "disabled" : ""}>
            <button type="button" class="button soft small-button target-count-sync" data-action="sync-first-batch" aria-label="同步首批生成数量" title="将创建后首批生成数量设为当前目标数量">同步</button>
          </div>
        </div>
        <div class="field">
          <label>创建后首批生成</label>
          <input type="number" min="0" max="${w.priority_preset === 'custom_fixed' ? (p?.available_count || w.target_count) : w.target_count}" class="input" data-wizard-number="first_batch_count" value="${w.first_batch_count}">
        </div>
        <div class="field">
          <label>首批覆盖预览</label>
          <div class="path-code">${enabledSourceSegments(w).map(key=>`${shellSourceLabel(key)}：${p?.coverage?.[key]??0}/${p?.coverage?.[key+"_total"]??0}`).join("　")}</div>
        </div>
        ${renderWizardPriority(w, presets)}
      </div>
      <div class="recommendation">${priorityPresetText(w.target_count > 100000 ? p?.recommendation?.message || "组合数量较多，请选择自定义目标数量（最多 100000 条）后继续。" : presets[w.priority_preset]?.description || "")}</div>
      <div style="margin-top:14px"><button class="button soft" data-action="refresh-preview">重新计算预览</button></div>`;
  } else if (w.step === 4) {
    title = solo ? "一键水印与贴纸" : "设置拼接、输出、音乐、水印与贴纸";
    subtitle = solo ? "" : "可以从剪映音乐库选择 BGM，再设置加入整条成片或指定片段。";
    if (solo) {
      const segments = enabledSourceSegments(w);
      if (!segments.includes(w.previewSegment)) w.previewSegment = segments[0] || "a";
      if (!w.watermarks[state.activeWatermarkLayer]) state.activeWatermarkLayer = null;
      content = renderWatermarkStudio(w, true);
    } else {
      content = `<div class="form-grid">
        ${renderExportFields(w)}
        ${transitionSection()}
        ${musicSection()}
        <div class="span-2 watermark-section">
          <div class="section-heading">
            <div><h3>一键水印与贴纸</h3><p>备案信息、剪辑师署名、GIF 动态贴纸和视频透明覆层。</p></div>
            <span class="status-badge pending">${watermarkSummary(w.watermarks)}</span>
          </div>
          ${renderWatermarkStudio(w, false)}
        </div>
      </div>
      <div class="recommendation">${enabledSourceSegments(w).map(key=>shellSourceLabel(key,w)).join(" + ")} 在同一次编码中完成，不制作中间视频。 转场、水印和可选 BGM 会在同一次处理中完成。透明度数值越大，水印越淡。</div>`;
    }
  } else if (solo) {
    synchronizePreview(w);
    confirmCheck = soloConfirmationState(w);
    title = "确认剪辑计划";
    content = renderSoloConfirmation(w, confirmCheck);
  } else {
    const p = w.preview;
    synchronizePreview(w);
    const duplicateAnalysis = p?.analysis || workflowLogic.analyzeDuplicates([], w.priority_preset);
    const batchAnalysis = p?.batch_analysis || workflowLogic.analyzeDuplicates([], w.priority_preset);
    const visibleEntries = visiblePreviewEntries(w);
    const startSequence = Math.max(1, Number(w.start_sequence) || 1);
    const endSequence = startSequence + Math.max(0, Number(w.first_batch_count) || 0) - 1;
    title = "确认剪辑计划";
    subtitle = w.first_batch_count > 0 ? "创建后会保存全部组合台账，并立即启动首批生成。" : "创建后会保存全部组合台账，之后可手动开始生成。";
    content = `
      <div class="form-grid confirm-plan-grid ${w.confirm_summary_expanded ? "summary-expanded" : "summary-collapsed"}">
        <div class="span-2 confirm-summary">
          <button type="button" class="confirm-summary-toggle" data-action="toggle-confirm-summary" aria-expanded="${w.confirm_summary_expanded ? "true" : "false"}" aria-controls="confirmPlanSummary"><span>计划与剪辑设置 <small>${escapeHtml(w.name)} · ${w.target_count} 条组合</small></span><b>${w.confirm_summary_expanded ? "收起 ▴" : "展开查看 ▾"}</b></button>
          <div class="form-grid confirm-summary-details" id="confirmPlanSummary" ${w.confirm_summary_expanded ? "" : "hidden"}>
        <div class="card-flat info-card">
          <h3>${escapeHtml(w.name)}</h3>
          <p>${enabledSourceSegments(w).map(key=>`${shellSourceLabel(key)}：${escapeHtml(w["folder_"+key])}`).join("<br>")}</p>
        </div>
        <div class="card-flat info-card">
          <h3>${priorityPresetText(presets[w.priority_preset].title)}</h3>
          ${w.priority_preset === "custom_fixed" ? `<p>${escapeHtml(fixedGroupSummary(w))}</p>` : ""}
          <p>理论 ${p?.theoretical_count ?? "—"} 条 · 计划保留 ${w.target_count} 条 · 本批生成 ${w.first_batch_count} 条<br>${w.first_batch_count > 0 ? `本批成片序号：${startSequence}—${endSequence}` : "本批不生成，暂不占用成片序号"}<br>剩余组合保留，继续生成时再检查并分配编号。<br>${w.resolution}${macSoloWizard() ? "" : `<br>BGM：${selectedMusicTracks().length ? selectedMusicTracks().map((track, slot) => `${slot + 1}. ${escapeHtml(track.name)} · ${musicScopeText((w.music_tracks || []).indexOf(track))}`).join("；") : "未添加"}<br>交叉重叠：${Number(w.music_overlap_seconds || 0)} 秒`}<br>水印：${watermarkSummary(w.watermarks)}</p>
          ${batchAnalysis.duplicateCount ? `<p class="duplicate-warning" role="alert">本批有 ${batchAnalysis.duplicateCount} 条重复组合，请替换、删除或一键去重后生成。</p>` : ""}
          ${macSoloWizard() ? "" : transitionInfoPanel()}
        </div>
          </div>
        </div>
        ${renderStarionAutoConfirmation(w)}
        <div class="span-2">${durationCheckSummary(currentBatchPreviewRows(w), "本批成片时长检查")}</div>
        <div class="span-2 confirm-preview">
          <div class="preview-heading-row">
            <div><h3>${w.preview_view === "all" ? "全部计划组合" : w.preview_view === "duplicates" ? "重复待处理组合" : "首批组合顺序预览"}</h3><p>锁定后，替换素材只修改当前这一条。</p></div>
            <button class="combination-lock-button ${w.preview_locked ? "is-locked" : ""}" data-action="toggle-combination-lock" aria-pressed="${w.preview_locked ? "true" : "false"}">
              <span>${w.preview_locked ? "🔒" : "🔓"}</span>${w.preview_locked ? "已锁定组合" : "锁定当前组合"}
            </button>
          </div>
          <div class="dedup-toolbar" role="status">
            <span>全计划：总行数 <b>${duplicateAnalysis.totalCount}</b> · 唯一数 <b>${duplicateAnalysis.uniqueCount}</b> · 重复待处理 <b>${duplicateAnalysis.duplicateCount}</b></span>
            <div class="preview-view-controls">
              ${[["first", "首批"], ["all", "查看全计划"], ["duplicates", "仅重复"]].map(([view, label]) => `<button class="button ${((w.preview_view || "first") === view) ? "soft" : "ghost"}" data-action="set-preview-view" data-preview-view="${view}" aria-pressed="${((w.preview_view || "first") === view) ? "true" : "false"}">${label}</button>`).join("")}
              <button class="button ghost" data-action="deduplicate-preview" ${duplicateAnalysis.duplicateCount ? "" : "disabled"}>一键去重</button>
              <button class="button ghost" data-action="open-overlength-picker">超长组合（${visibleEntries.filter(({row}) => previewDurationStatus(row).exceeded).length}）</button>
            </div>
          </div>
          <p class="muted">本批 ${w.first_batch_count} 条 · 重复待处理 ${batchAnalysis.duplicateCount} 条。${duplicateAnalysis.duplicateCount ? "全计划另有重复提示，可切换查看；本批以外的组合不会阻止这次生成。" : "未生成的组合不提前占号。"}</p>
          ${w.preview_loading ? '<div class="wizard-loading-panel compact"><span class="loading-spinner"></span><div><strong>正在生成组合预览</strong><p>素材时长会在列表出现后继续补充。</p></div></div>' : ""}
          <div class="preview-list">
            ${visibleEntries.map(({row: item, index: rowIndex}) => `
              <div class="preview-row dynamic-preview-row">
                <span class="index">${String(item.sequence).padStart(2, "0")}${item.duplicate_of ? `<span class="duplicate-badge" title="与第 ${item.duplicate_of} 条重复">重复</span><small class="duplicate-reference">与第${item.duplicate_of}条重复</small>` : ""}</span>
                <div class="preview-materials">${SOURCE_KEYS.filter(key=>item[key+"_path"]).map((key,i)=>`${i?'<span class="join">＋</span>':""}${previewMaterialButton(item,key,rowIndex)}`).join("")}</div>
                ${previewDurationBadge(item, rowIndex)}
              </div>`).join("") || `<div class="preview-row"><span>${!plannedPreviewRows(w).length ? "计划中的组合已全部移除，请返回上一步重新设置组合。" : w.preview_view === "duplicates" ? "没有重复组合。" : "没有首批组合，可切换查看全计划。计划创建后可手动开始。"}</span></div>`}
          </div>
        </div>
      </div>`;
  }
  main(`
    <div class="wizard-shell ${!solo && w.step === 5 && !w.confirm_summary_expanded ? "confirm-compact" : ""} ${solo ? `mac-solo-wizard ${({1:"mac-solo-start",3:"mac-solo-range",4:"mac-solo-watermark",5:"mac-solo-confirm"})[w.step] || ""}` : ""}" data-wizard-step="${w.step}">
      ${wizardSteps()}
      <section class="card wizard-card">
        <div class="wizard-title"><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ""}${solo && w.step === 4 ? renderSoloWatermarkSchemeMenu(w) : ""}</div>
        <div class="wizard-content">${content}</div>
        <div class="wizard-footer">
          ${!macSoloWizard() || w.step !== 1 ? `<button class="button ghost" data-action="wizard-back" ${w.step === 1 ? "disabled" : ""}>上一步</button>` : ""}
          <div class="spacer"></div>
          ${w.step < 5
            ? `<button class="button primary large" data-action="wizard-next" ${w.preview_loading ? "disabled" : ""}>${w.preview_loading ? "正在准备…" : "下一步"}</button>`
            : usesLocalMedia
              ? `<span class="browser-native-note">正式导出请在 Mac 工作台重新选择素材。</span><a class="button primary large browser-native-action" href="http://127.0.0.1:8767/" target="_blank" rel="noopener">打开本机工作台</a>`
              : `<button class="button primary large" data-action="create-plan" ${w.preview_loading || !plannedPreviewRows(w).length || (confirmCheck && (!confirmCheck.rows.length || confirmCheck.exceeded || confirmCheck.unknown || confirmCheck.duplicates)) ? "disabled" : ""}>${w.preview_loading ? "正在准备…" : solo || w.first_batch_count > 0 ? "创建计划并开始" : "创建计划"}</button>`}
        </div>
      </section>
    </div>`);
  if (solo && w.step === 4) syncSoloWatermarkPlayback();
  if (previousStep !== w.step) window.scrollTo?.(0, 0);
  restoreWizardViewport(viewport);
  if (wizardSourceStep(w) && w.starion_auto_ui?.phase === "idle") void loadStarionAutoCatalog(w);
  void saveSoloDraft(w).catch(() => {});
}

function sourceCard(key, path, scan, optional = false) {
  const segment = key.toLowerCase();
  const selectedCount = scan ? selectedMaterialItems(segment).length : 0;
  const scanError = state.wizard?.materialScanErrors?.[segment] || "";
  if (macSoloWizard()) {
    const scanning = state.wizard.materialScanning?.[segment];
    return `<article class="source-card solo-source-card" data-solo-source="${segment}">
      <header class="solo-source-heading">
        <h3>${shellSourceTitle(segment)}</h3>
        <button type="button" class="source-remove-button" data-action="remove-source-group" data-segment="${segment}" aria-label="移除${shellSourceTitle(segment)}" title="移除素材组">×</button>
      </header>
      <div class="solo-source-location">
        <button type="button" class="button source-secondary-action" data-action="browse-folder" data-target="folder_${segment}"><svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>选择文件夹</button>
        <button type="button" class="button source-quiet-action" data-action="clear-wizard-source" data-segment="${segment}" ${path ? "" : "disabled"}>清空</button>
        <button type="button" class="button source-quiet-action" data-action="rescan-wizard-source" data-segment="${segment}" ${!path || scanning ? "disabled" : ""}>扫描</button>
        <button type="button" class="button source-secondary-action" data-action="open-folder-history" data-segment="${segment}">历史记录</button>
      </div>
      <div class="solo-folder-path-row">
        <div class="solo-folder-path-display">
          <input type="text" class="input solo-folder-path" data-solo-folder-input="${segment}"
            aria-label="${escapeAttr(shellSourceTitle(segment))}文件夹地址" autocomplete="off" spellcheck="false"
            value="${escapeAttr(path)}" placeholder="粘贴文件夹地址" ${path ? `title="${escapeAttr(path)}"` : ""}>
        </div>
        <button type="button" class="button soft" data-action="open-solo-folder-path" data-segment="${segment}" aria-label="打开${escapeAttr(shellSourceTitle(segment))}文件夹地址">打开</button>
        ${path ? `<button type="button" class="button source-quiet-action" data-action="copy-solo-folder-path" data-segment="${segment}" aria-label="复制${escapeAttr(shellSourceTitle(segment))}路径">复制</button>` : ""}
      </div>
      ${scanning || scanError || scan ? `<div class="scan-result ${scanError && !scanning ? "has-error" : ""}" role="status">${scanning ? "正在读取素材…" : scanError ? escapeHtml(scanError) : `已读取 ${scan.count} 条${scan.count ? `，第一条为：${escapeHtml(scan.items[0]?.file_name || "")}` : ""}`}</div>` : ""}
      ${path ? `<div class="solo-source-actions">
        <button type="button" class="button source-secondary-action" data-action="open-source-material-picker" data-segment="${segment}" ${scanning ? "disabled" : ""}><svg class="ui-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/></svg>选择视频</button>
        ${scan ? `<span class="solo-source-selection">已选 <strong>${selectedCount}</strong>/${scan.count} 条</span>` : ""}
      </div>` : ""}
    </article>`;
  }
  return `
    <div class="source-card">
      <button class="source-remove-button" data-action="remove-source-group" data-segment="${segment}" aria-label="移除${escapeAttr(shellSourceTitle(segment))}" title="移除整张素材卡片">×</button>
      <div class="source-head"><h3>${escapeHtml(shellSourceTitle(segment))}${optional ? '<small class="optional-group">可选</small>' : ""}</h3><span class="source-badge">${scan ? `${scan.count} 条视频` : optional && !path ? "可留空" : "未扫描"}</span></div>
      <div class="field">
        <div class="source-folder-label"><label>${shellSourceMode() && segment === "a" && state.wizard.finished_source_present !== false ? "成品文件夹" : "主机文件夹"}</label><button class="folder-history-trigger" data-action="open-folder-history" data-segment="${segment}" aria-label="${escapeAttr(shellSourceTitle(segment))} 历史记录">历史记录</button><button class="folder-history-trigger" data-action="rescan-wizard-source" data-segment="${segment}" aria-label="扫描${escapeAttr(shellSourceTitle(segment))}" ${!path || state.wizard?.materialScanning?.[segment] ? 'disabled' : ''} aria-busy="${Boolean(state.wizard?.materialScanning?.[segment])}">${state.wizard?.materialScanning?.[segment] ? '扫描中…' : '扫描'}</button></div>
        <div class="input-row">
          <input class="input" data-wizard="folder_${key.toLowerCase()}" value="${escapeAttr(path)}" title="${escapeAttr(path)}" placeholder="${macLocal ? '文件夹路径' : '选择包含视频的文件夹'}">
          ${true ? `<button class="source-clear-button" data-action="clear-wizard-source" data-segment="${segment}" aria-label="清空${escapeAttr(shellSourceTitle(segment))} 文件夹" title="清空当前文件夹，保留历史记录" ${path ? "" : "disabled"}>×</button>` : ""}
          <button class="button ghost" data-action="browse-folder" data-target="folder_${key.toLowerCase()}">选择</button>
        </div>
      </div>
      <div class="scan-result ${scanError ? "has-error" : ""}" role="status">${state.wizard?.materialScanning?.[segment] ? "正在读取素材…" : scanError ? `! ${escapeHtml(scanError)}` : scan
        ? `✓ 已读取 ${scan.count} 条，第一条：${escapeHtml(scan.items[0]?.file_name || "")}`
        : ""}</div>
      ${path ? `<div class="source-selection-row">
        <span>${scan ? `已选 <b>${selectedCount}</b> / ${scan.count} 条` : "扫描后可挑选视频"}</span>
        <button class="button soft" data-action="open-source-material-picker" data-segment="${segment}">${scan ? "选择视频" : "扫描并选择"}</button>
      </div>` : ""}
    </div>`;
}

async function loadFolderHistory() {
  const result = await cBridgeApi("/api/cbridge/workflow/folder-history");
  state.folderHistory = result.folders || { a: [], b: [], c: [], d: [] };
}

async function rememberMaterialFolder(segment, path) {
  if(shellSourceMode()) return;
  try {
    const result = await saveWorkflowPreference("/api/cbridge/workflow/folder-history", { segment, path, source_group_count: sourceSegments().length });
    state.folderHistory = result.folders;
    state.workflowPreferences = {...state.workflowPreferences, folders: {...state.workflowPreferences?.folders, [segment]: path}};
  } catch (error) {
    toast(`素材已读取，但历史记录保存失败：${error.message}`, "error", 6000);
  }
}

function closeFolderHistory() {
  const picker = state.folderHistoryPicker;
  document.getElementById("folderHistoryModal")?.remove();
  state.folderHistoryPicker = null;
  if (picker && macSoloWizard()) document.querySelector(`[data-action="open-folder-history"][data-segment="${picker.segment}"]`)?.focus({ preventScroll: true });
}

function renderFolderHistoryItems() {
  const picker = state.folderHistoryPicker;
  const list = document.getElementById("folderHistoryList");
  if (!picker || !list) return;
  if (picker.loading) {
    list.innerHTML = '<div class="folder-history-empty" role="status">正在读取历史记录…</div>';
    return;
  }
  if (picker.error) {
    list.innerHTML = `<div class="folder-history-empty" role="alert">${escapeHtml(picker.error)}<br><button class="button ghost" data-action="retry-folder-history">重新读取</button></div>`;
    return;
  }
  const query = picker.query.trim().toLowerCase();
  const items = (state.folderHistory[picker.segment] || []).filter(item => item.path.toLowerCase().includes(query));
  list.innerHTML = items.length ? items.map(item => {
    const name = item.path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || item.path;
    const active = state.wizard?.[`folder_${picker.segment}`] === item.path;
    return `<button class="folder-history-item ${active ? "selected" : ""}" data-action="choose-folder-history" data-history-path="${escapeAttr(item.path)}">
      <span class="folder-history-name">${escapeHtml(name)}${active ? '<em>当前使用</em>' : ""}</span>
      <span class="folder-history-path">${escapeHtml(item.path)}</span>
    </button>`;
  }).join("") : `<div class="folder-history-empty">${query ? "没有找到匹配的文件夹，请换个关键词。" : "暂无历史记录。选择并成功读取素材文件夹后，会自动保存在这里。"}</div>`;
}

async function openFolderHistory(segment) {
  if (!SOURCE_KEYS.includes(segment)) return;
  closeFolderHistory();
  const picker = { segment, query: "", loading: true, error: "" };
  state.folderHistoryPicker = picker;
  const modal = document.createElement("div");
  modal.id = "folderHistoryModal";
  modal.className = "modal-backdrop";
  modal.innerHTML = `<div class="modal folder-history-modal" role="dialog" aria-modal="true" aria-labelledby="folderHistoryTitle">
    <div class="modal-header"><div><h2 id="folderHistoryTitle">${shellSourceTitle(segment)} · 历史记录</h2><p>按最近使用排序，点击文件夹即可重新引用。</p></div><button class="icon-button" data-action="close-folder-history" aria-label="关闭历史记录">×</button></div>
    <div class="folder-history-search"><input class="input" id="folderHistorySearch" type="search" placeholder="搜索文件夹名称或完整路径" aria-label="搜索历史文件夹"></div>
    <div class="folder-history-list" id="folderHistoryList"></div>
    <div class="modal-footer"><div class="spacer"></div><button class="button ghost" data-action="close-folder-history">取消</button></div>
  </div>`;
  document.body.appendChild(modal);
  renderFolderHistoryItems();
  document.getElementById("folderHistorySearch").focus();
  try {
    await loadFolderHistory();
  } catch (error) {
    picker.error = `历史记录读取失败：${error.message}`;
  } finally {
    picker.loading = false;
    if (state.folderHistoryPicker === picker) renderFolderHistoryItems();
  }
}

function chooseFolderHistory(path) {
  const segment = state.folderHistoryPicker?.segment;
  const w = state.wizard;
  if (!segment || !w) return;
  clearTimeout(state.folderScanTimers[segment]);
  invalidateWizardSourceScan(segment);
  w[`folder_${segment}`] = path;
  w[`scan${segment.toUpperCase()}`] = null;
  w.materialSelections[segment] = null;
  delete w.materialSelectionMissing?.[segment];
  w.materialScanErrors[segment] = "";
  w.excluded_combinations = [];
  w.preview = null;
  invalidatePreparedC();
  closeFolderHistory();
  renderWizard();
  scheduleWizardFolderScan(segment, 0);
}

function invalidateWizardSourceScan(segment) {
  const w = state.wizard;
  w.materialScanVersions ||= {};
  w.materialScanning ||= {};
  w.materialScanVersions[segment] = (w.materialScanVersions[segment] || 0) + 1;
  w.materialScanning[segment] = false;
  return w.materialScanVersions[segment];
}

function clearWizardSource(segment) {
  if (!SOURCE_KEYS.includes(segment) || !state.wizard) return;
  const w = state.wizard;
  clearTimeout(state.folderScanTimers[segment]);
  delete state.folderScanTimers[segment];
  invalidateWizardSourceScan(segment);
  w[`folder_${segment}`] = "";
  w[`scan${segment.toUpperCase()}`] = null;
  w.materialSelections ||= {};
  w.materialSelections[segment] = null;
  delete w.materialSelectionMissing?.[segment];
  w.materialScanErrors ||= {};
  w.materialScanErrors[segment] = "";
  w.preview = null;
  w.preview_has_overrides = false;
  w.excluded_combinations = [];
  invalidatePreparedC();
  if (macSoloWizard()) void rememberSourceGroupCount(w);
  renderWizard();
  toast(`${shellSourceTitle(segment)} 已清空，历史记录保留。`, "success");
}

async function scanSingleWizardSource(segment, preserveSelection = true, requestOptions = {}) {
  const {rememberFolder = true, requireComplete = false, ...scanRequestOptions} = requestOptions;
  const w = state.wizard;
  const folder = w[`folder_${segment}`];
  if (!folder) return null;
  const selectionAtStart = w.materialSelections?.[segment];
  const version = invalidateWizardSourceScan(segment);
  const current = () => state.wizard === w && w[`folder_${segment}`] === folder && w.materialScanVersions[segment] === version;
  w.materialScanning[segment] = true;
  if (state.view === "new" && wizardSourceStep(w)) renderWizard();
  try {
    const result = await api("/api/scan", { ...scanRequestOptions, method: "POST", body: { path: folder } });
    if (!current()) return null;
    if (!result || !Array.isArray(result.items) || !Number.isFinite(Number(result.count))) throw new Error("素材扫描返回了无效结果，请重新扫描。");
    if (requireComplete && (!Number.isInteger(Number(result.count)) || Number(result.count) !== result.items.length || result.items.some(item=>!item || typeof item !== 'object' || !(item.file_name || item.name || item.file_path || item.path)))) throw new Error("素材扫描返回了无效结果，请重新扫描。");
    if (!result.count && shellSourceLabel(segment,w) !== '素材完工') throw new Error(`${shellSourceTitle(segment)} 的文件夹中没有可用视频。`);
    w[`scan${segment.toUpperCase()}`] = result;
    w.materialScanErrors[segment] = "";
    // A pending folder scan must not replace a choice confirmed after it began.
    reconcileMaterialSelection(segment, !preserveSelection && w.materialSelections?.[segment] === selectionAtStart);
    invalidatePreparedC();
    if (rememberFolder) await rememberMaterialFolder(segment, folder);
    else void rememberMaterialFolder(segment, folder);
    return result;
  } catch (error) {
    if (!current()) return null;
    throw error;
  } finally {
    if (current()) w.materialScanning[segment] = false;
  }
}

async function rescanWizardSource(segment) {
  const w = state.wizard;
  if (!sourceSegments(w).includes(segment) || !w?.['folder_' + segment]) throw new Error('请先选择该素材组的文件夹。');
  if (w.materialScanning?.[segment]) return null;
  clearTimeout(state.folderScanTimers[segment]);
  delete state.folderScanTimers[segment];
  const folder = w['folder_' + segment];
  // An explicit scan reselects every file on success in solo editing.
  const pending = scanSingleWizardSource(segment, !macSoloWizard(), {cache:'no-store', timeoutMs:30000, diagnosticPhase:'source.rescan', rememberFolder:false, requireComplete:true});
  const version = w.materialScanVersions[segment];
  const current = () => state.wizard === w && w['folder_' + segment] === folder && w.materialScanVersions[segment] === version;
  try {
    const result = await pending;
    if (!result || !current()) return null;
    w.preview = null;
    w.preview_has_overrides = false;
    toast(`${shellSourceTitle(segment)} 扫描完成，已读取 ${result.count} 条视频。`, 'success');
    return result;
  } catch (error) {
    if (!current()) return null;
    w.materialScanErrors[segment] = error.message || '扫描失败，请重试。';
    throw error;
  } finally {
    if (current() && state.view === 'new' && wizardSourceStep(w)) renderWizard();
  }
}

function scheduleWizardFolderScan(segment, delay = 500) {
  clearTimeout(state.folderScanTimers[segment]);
  invalidateWizardSourceScan(segment);
  const wizard = state.wizard;
  const expectedPath = String(state.wizard?.[`folder_${segment}`] || "").trim();
  if (!expectedPath) {
    state.wizard.materialScanErrors[segment] = "";
    if (state.view === "new" && wizardSourceStep()) renderWizard();
    return;
  }
  state.folderScanTimers[segment] = setTimeout(async () => {
    if (state.wizard !== wizard || String(state.wizard?.[`folder_${segment}`] || "").trim() !== expectedPath) return;
    try {
      await scanSingleWizardSource(segment, false);
    } catch (error) {
      if (state.wizard !== wizard || String(state.wizard?.[`folder_${segment}`] || "").trim() !== expectedPath) return;
      state.wizard[`scan${segment.toUpperCase()}`] = null;
      state.wizard.materialScanErrors[segment] = error.message || "文件夹读取失败";
    }
    if (state.view === "new" && wizardSourceStep()) renderWizard();
  }, delay);
}

async function scanRememberedWizardFolders() {
  const wizard = state.wizard;
  const jobs = sourceSegments(wizard).filter((segment) => wizard[`folder_${segment}`]).map(async (segment) => {
    const expectedPath = wizard[`folder_${segment}`];
    try {
      await scanSingleWizardSource(segment, true);
    } catch (error) {
      if (state.wizard !== wizard || wizard[`folder_${segment}`] !== expectedPath) return;
      wizard[`scan${segment.toUpperCase()}`] = null;
      wizard.materialScanErrors[segment] = error.message || "文件夹读取失败";
    }
  });
  await Promise.all(jobs);
  if (state.view === "new" && wizardSourceStep()) renderWizard();
}

async function scanWizardSources() {
  const w = state.wizard;
  const segments=enabledSourceSegments(w);
  if(segments.length<2) throw new Error("请至少选择两组素材。");
  if(segments.some((key,i)=>SOURCE_KEYS[i]!==key)) throw new Error("请为中间的素材组选择文件夹，或用卡片右上角 × 移除空组。");
  w.materialSelectionMissing ||= {};
  const snapshots=segments.map(segment=>{
    const folder=w['folder_'+segment];
    const selected=Array.isArray(w.materialSelections?.[segment]) ? w.materialSelections[segment] : selectedMaterialPaths(segment,w);
    const pending=w.materialSelectionMissing[segment];
    const paths=[...selected,...(pending?.folder===folder ? pending.paths : [])];
    return {segment,folder,version:invalidateWizardSourceScan(segment),selectedPaths:[...new Map(paths.map(path=>[materialPathKey(path),path])).values()]};
  });
  const current=()=>state.wizard===w && snapshots.every(({segment,folder,version})=>w['folder_'+segment]===folder && w.materialScanVersions[segment]===version);
  const scans=await Promise.all(snapshots.map(({folder})=>api('/api/scan',{method:'POST',body:{path:folder}})));
  if(!current()) throw new Error("素材路径已变更，请重新确认素材组后继续。");
  const missingMessages=[];
  for(let i=0;i<segments.length;i+=1){
    const segment=segments[i],scan=scans[i];
    if(!scan||!Array.isArray(scan.items)||!Number.isFinite(Number(scan.count))) throw new Error("素材扫描返回了无效结果，请重新扫描。");
    if(!scan.count) throw new Error('素材组 '+segment.toUpperCase()+' 必须至少包含一个视频。');
    w['scan'+segment.toUpperCase()]=scan; reconcileMaterialSelection(segment);
    const available=new Set(scan.items.map(item=>materialPathKey(materialItemPath(item,segment,w))));
    const missing=snapshots[i].selectedPaths.filter(path=>!available.has(materialPathKey(path)));
    if(missing.length){
      w.materialSelectionMissing[segment]={folder:w['folder_'+segment],paths:missing};
      const names=missing.slice(0,5).map(path=>path.split(/[\\/]/).pop()).join("、");
      const message=`${shellSourceTitle(segment)} 有 ${missing.length} 条已选视频本次未读到：${names}${missing.length>5?"等":""}。请检查文件是否仍在原文件夹；如已移除，请重新选择要使用的视频后继续。`;
      w.materialScanErrors[segment]=message;
      missingMessages.push(message);
      continue;
    }
    delete w.materialSelectionMissing[segment];
    w.materialScanErrors[segment]="";
    if(!selectedMaterialItems(segment).length) throw new Error('素材组 '+segment.toUpperCase()+' 至少要选择一个视频。');
    await rememberMaterialFolder(segment,w['folder_'+segment]);
  }
  if(missingMessages.length){
    w.preview=null; w.preview_has_overrides=false;
    throw new Error(missingMessages.join("\n"));
  }
  if(!current()) throw new Error("素材路径已变更，请重新确认素材组后继续。");
  w.preparedC = null;
  const theoretical = theoreticalCombinationCount(w);
  const initializeCounts = !w.source_counts_initialized && !w.preview;
  if (w.targetMode === "all" || initializeCounts) w.target_count = theoretical;
  w.target_count = Math.max(1, Math.min(w.target_count, availableCombinationCount(w)));
  if (macSoloWizard()) {
    if (!w.solo_first_batch_edited) w.first_batch_count = Math.min(20, theoretical);
  } else if (initializeCounts) {
    w.first_batch_count = Math.min(w.target_count, selectedMaterialItems("a").length);
  }
  w.first_batch_count = Math.max(0, Math.min(w.first_batch_count, w.target_count));
  w.source_counts_initialized = true;
  await refreshWizardPreview();
}

async function refreshWizardPreview() {
  const w = state.wizard;
  if (!w.folder_a || !w.folder_b) return;
  const solo = macSoloWizard();
  if (solo && !(w.preview && w.preview_has_overrides && w.preview.basis === previewBasis(w))) {
    const theoretical = theoreticalCombinationCount(w);
    const extendFixed = w.priority_preset === "custom_fixed" && w.first_batch_count > theoretical;
    w.targetMode = extendFixed ? "custom" : "all";
    w.target_count = extendFixed ? w.first_batch_count : theoretical;
  }
  if (w.priority_preset === 'custom_fixed') {
    const capacity = Math.max(0,availableCombinationCount(w)-new Set((w.excluded_combinations||[]).map(item=>item.occurrence_id).filter(Boolean)).size);
    if (Number(w.first_batch_count) > Number(w.target_count)) {
      if (Number(w.first_batch_count) > capacity) throw new Error(`当前所选素材最多有 ${capacity} 条不重复组合，请减少本批数量或增加素材。`);
      w.target_count = Number(w.first_batch_count);
      w.targetMode = 'custom';
    }
    if (Number(w.target_count) > capacity) throw new Error(`当前所选素材最多有 ${capacity} 条不重复组合，请减少目标数量或增加素材。`);
  }
  if (w.preview && w.preview_has_overrides && (!w.preview.basis || w.preview.basis === previewBasis(w))) {
    const requested = Math.max(1, Number(w.target_count) || 1);
    if (w.targetMode === "custom" && requested !== Number(w.preview.target_count)) {
      const rows = plannedPreviewRows(w);
      const keys = new Set();
      if (requested < rows.length) {
        w.preview.planned = rows.slice(0, requested);
      } else if (requested > rows.length) {
        rows.forEach(row => keys.add(workflowLogic.combinationKey(row, w.priority_preset)));
        const occurrences = new Set(rows.map(row => row.occurrence_id));
        const candidates = buildThreePartPreview({...w, target_count: Math.min(availableCombinationCount(w), requested + rows.length + (w.excluded_combinations || []).length)}).planned;
        for (const candidate of candidates) {
          if (rows.length >= requested) break;
          const key = workflowLogic.combinationKey(candidate, w.priority_preset);
          if (occurrences.has(candidate.occurrence_id) || keys.has(key)) continue;
          rows.push(candidate);
          occurrences.add(candidate.occurrence_id);
          keys.add(key);
        }
      }
    }
    if (w.priority_preset === 'custom_fixed') w.preview.planned = workflowLogic.balanceFixedRows(plannedPreviewRows(w), {
      sourceItems: enabledSourceSegments(w).map(key=>selectedMaterialItems(key,w)), fixedGroups: fixedGroupIndices(w), count: w.first_batch_count,
    });
    synchronizePreview(w);
    return;
  }
  const theoretical = theoreticalCombinationCount(w);
  if (w.targetMode === "all") w.target_count = theoretical;
  const capacity = availableCombinationCount(w);
  w.target_count = Math.max(1, Math.min(Number(w.target_count) || 1, capacity));
  w.first_batch_count = Math.max(0, Math.min(Number(w.first_batch_count) || 0, w.target_count));
  if (enabledSourceSegments(w).some(key=>!w["scan"+key.toUpperCase()])) return;
  if (w.target_count > MAX_PLAN_COMBINATIONS) {
    w.preview={theoretical_count:theoretical,target_count:w.target_count,first_batch_count:w.first_batch_count,coverage:{},planned:[],preview:[],recommendation:{message:solo ? SOLO_COMBINATION_LIMIT_MESSAGE : "组合数量较多，请选择自定义目标数量（最多 100000 条）后继续。素材数量不受影响。"}};
    w.preview_has_overrides=false; return;
  }
  w.preview = buildThreePartPreview(w);
  w.preview_has_overrides = false;
  synchronizePreview(w);
}

function positionSoloNumberWarning(warning) {
  warning.classList.remove("opens-above");
  warning.style.removeProperty("--warning-shift");
  const { left, right, bottom, height } = warning.getBoundingClientRect();
  const footerTop = document.querySelector(".mac-solo-wizard .wizard-footer")?.getBoundingClientRect().top ?? window.innerHeight;
  warning.classList.toggle("opens-above", bottom > footerTop && bottom - height * 2 > 76);
  const sidebarRight = document.querySelector(".sidebar")?.getBoundingClientRect().right ?? 0;
  const shift = Math.max(0, sidebarRight + 12 - left) - Math.max(0, right - window.innerWidth + 12);
  warning.style.setProperty("--warning-shift", `${shift}px`);
}

function setSoloNumberWarning(field, warning, message) {
  if (!field || !warning) return;
  if (message) field.setAttribute("aria-invalid", "true");
  else field.removeAttribute("aria-invalid");
  warning.textContent = message;
  warning.hidden = !message;
  if (message) {
    field.focus();
    positionSoloNumberWarning(warning);
  }
}

function setSoloFirstBatchError(message) {
  setSoloNumberWarning(document.getElementById("soloFirstBatchCount"), document.getElementById("soloFirstBatchError"), message);
}

function formatExportSequence(value) {
  const digits = String(value ?? "");
  return /^\d+$/.test(digits) && Number(digits) > 0 ? String(Number(digits)).padStart(4, "0") : digits;
}

function setSoloStartSequenceError(message) {
  setSoloNumberWarning(document.querySelector('.mac-solo-start [data-wizard="start_sequence"]'), document.getElementById("soloStartSequenceError"), message);
}

async function checkSoloSequenceRange(start, count = 1) {
  const result = await cBridgeApi(`/api/cbridge/workflow/sequence-state?start=${start}&count=${count}`, { cache: "no-store" });
  const next = result.next_start_sequence;
  if (result.sequence_allocation !== "batch" || !Number.isSafeInteger(next) || next < 1) {
    throw new Error("暂时无法核对成片编号，请重试。");
  }
  let conflict = result.conflicting_sequence;
  if (conflict === undefined && start < next) {
    // A running Mac service can still serve the new UI before its next restart.
    const plans = await api("/api/plans", { cache: "no-store" });
    const matrices = await Promise.all(plans.map(({ id }) => api(`/api/plans/${id}/matrix`, { cache: "no-store" })));
    for (const { combinations } of matrices) {
      for (const { export_sequence: number } of combinations) {
        if (Number.isSafeInteger(number) && number >= start && number < start + count && (conflict === undefined || number < conflict)) {
          conflict = number;
        }
      }
    }
  }
  return conflict == null ? "" : `导出编号 ${formatExportSequence(conflict)} 已被其他批次使用。请改为 ${formatExportSequence(next)} 或更大的空闲编号。`;
}

async function wizardNext() {
  const w = state.wizard;
  const solo = macSoloWizard();
  const stillHere = () => !solo || (macSoloWizard() && state.wizard === w);
  requireResource("plans");
  if (w.step === 1 && !w.name.trim()) {
    if (solo) document.querySelector('[data-wizard="name"]')?.focus();
    throw new Error("请填写计划名称。");
  }
  if (w.step === 1 && solo) {
    const start = Number(w.start_sequence);
    if (!/^\d{1,9}$/.test(String(w.start_sequence)) || !Number.isSafeInteger(start) || start < 1) {
      setSoloStartSequenceError("请填写有效的成片起始序号，例如 0001。");
      return false;
    }
    const conflict = await checkSoloSequenceRange(start);
    if (!stillHere() || w.step !== 1 || Number(w.start_sequence) !== start) return false;
    setSoloStartSequenceError(conflict);
    if (conflict) return false;
  }
  if (w.step === 1 && (!String(w.start_sequence).trim() || Number(w.start_sequence) < 1)) {
    if (solo) document.querySelector('[data-wizard="start_sequence"]')?.focus();
    throw new Error("请填写有效的成片起始序号。");
  }
  if (wizardSourceStep(w)) {
    if (solo) {
      const inputs = [...document.querySelectorAll("[data-solo-folder-input]")].map(input => [input, input.value.trim()]);
      for (const [input, value] of inputs) {
        const current = w[`folder_${input.dataset.soloFolderInput}`] || "";
        if (value && value !== current && !await openSoloFolderPath(input, value)) {
          input.focus();
          return false;
        }
      }
      if (!stillHere()) return false;
    }
    if (solo && w.starion_auto_ui.enabled) {
      const { parent, product, type } = starionAutoChoice(w.starion_auto_ui);
      if (!parent || !product) document.getElementById("soloProductCategory")?.focus();
      else if (!type) document.getElementById("soloVideoType")?.focus();
    }
    starionAutoPayload(w);
    const sourceStep = w.step;
    w.step = 3;
    w.preview_loading = true;
    renderWizard();
    await nextVisualFrame();
    try {
      await scanWizardSources();
    } catch (error) {
      w.step = sourceStep;
      throw error;
    } finally {
      w.preview_loading = false;
      if (stillHere()) renderWizard();
    }
    return;
  }
  if (w.step === 3) {
    const requested = w.first_batch_count;
    if (solo) {
      const limit = soloFirstBatchLimit(w);
      if (!limit) throw new Error("当前没有可生成的组合，请更换组合优先级或重新选择素材。");
      if (!Number.isSafeInteger(requested) || requested < 1 || requested > limit) {
        setSoloFirstBatchError(`首批生成数量须填写 1–${limit.toLocaleString("zh-CN")} 之间的整数。`);
        return false;
      }
      const start = Number(w.start_sequence);
      const conflict = await checkSoloSequenceRange(start, requested);
      if (!stillHere() || w.step !== 3 || w.first_batch_count !== requested) return false;
      if (conflict) {
        setSoloFirstBatchError(`${conflict}也可减少首批数量，避开已占用的编号。`);
        return false;
      }
    }
    await refreshWizardPreview();
    if (w.target_count > MAX_PLAN_COMBINATIONS) throw new Error(solo ? SOLO_COMBINATION_LIMIT_MESSAGE : "组合数量较多，请选择自定义目标数量（最多 100000 条）后继续。");
    if (solo && w.first_batch_count < requested) {
      renderWizard();
      setSoloFirstBatchError(`当前可生成 ${w.first_batch_count} 条组合，请确认首批生成数量。`);
      return false;
    }
  }
  if (w.step === 4) {
    if (macSoloWizard()) {
      starionAutoPayload(w);
      await rememberSoloInitials(w);
    }
    if (w.watermarks.length > 12) throw new Error("一个方案最多使用 12 个图层。");
    for (const layer of w.watermarks) {
      if (layer.enabled && ["image", "animated", "video"].includes(layer.type) && !Number(layer.asset_id)) {
        throw new Error(`请先为“${layer.name || "水印图层"}”选择素材。`);
      }
    }
    await refreshWizardPreview();
    if (!solo) await ensurePreviewDurations();
    const claimedSegments = new Set();
    for (const [slot, track] of (w.music_tracks || []).entries()) {
      if (!track.path) continue;
      if (!track.segments.length) throw new Error(`请设置第 ${slot + 1} 首 BGM 要加入的片段。`);
      for (const segment of track.segments) {
        if (claimedSegments.has(segment)) throw new Error(`素材 ${segment.toUpperCase()} 不能同时使用两首 BGM。`);
        claimedSegments.add(segment);
      }
    }
    if (!macLocal) await ensureWizardPreviewRender();
    if (!stillHere()) return;
    w.step = 5;
    w.confirm_summary_expanded = false;
    w.preview_loading = true;
    renderWizard();
    await nextVisualFrame();
    try {
      if (!solo) await refreshWizardPreview();
      await ensurePreviewDurations();
    } catch (error) {
      if (!solo) w.step = 4;
      throw error;
    } finally {
      w.preview_loading = false;
      if (stillHere()) renderWizard();
    }
    return;
  }
  w.step = Math.min(5, w.step + 1);
  renderWizard();
  if (w.step === 2) void scanRememberedWizardFolders();
}

function saveBatchEditor() {
  localStorage.setItem("autocut.batchEditor", JSON.stringify(state.batchEditor));
}


async function fetchEditorSettings() {
  const data = await api("/api/editor-settings", {cache:"no-store"});
  if (!data || !data.paths || !Array.isArray(data.editors) || !data.lan) throw new Error("设置数据不完整，请重试。");
  state.editorSettings = data;
  return data;
}

function batchFromEditorSettings(data, previous = null) {
  if (!data) return null;
  const editors = data.editors.map(e => ({
    name:e.initials || "", displayName:e.name || "", folder_b:e.activeFolder || e.localFolder || "", preset:"",
    ...(e.id ? {managedEditorId:e.id} : {}),
  }));
  const batch = {folder_a:data.paths.shells || "", output_dir:data.paths.exports || "", editors, prepared:false};
  if (previous) {
    batch.settings = newWizard(false);
    const oldAuto = previous.editors?.[0]?.wizard?.starion_auto_ui;
    if (oldAuto) batch.settings.starion_auto_ui = JSON.parse(JSON.stringify(oldAuto));
  }
  return batch;
}

async function refreshManagedBatchFolders(batch) {
  if (batch.prepared || !batch.editors.some(e => e.managedEditorId)) return;
  const data = await fetchEditorSettings();
  const current = batchFromEditorSettings(data);
  for (const editor of batch.editors) {
    const updated = current.editors.find(e => e.managedEditorId === editor.managedEditorId);
    if (editor.managedEditorId && updated) editor.folder_b = updated.folder_b;
  }
  saveBatchEditor();
}

function collectEditorSettings() {
  const container = document.getElementById("editorSettingsForm");
  if (!container || !state.editorSettings) return;
  const data = state.editorSettings;
  for (const key of ["shells", "kernels", "exports"]) data.paths[key] = container.querySelector(`[data-editor-path="${key}"]`).value;
  data.activationTime = container.querySelector("#editor-activation-time").value;
  data.lan.enabled = container.querySelector('[data-editor-lan="enabled"]').checked;
  data.lan.address = container.querySelector('[data-editor-lan="address"]').value;
  data.lan.port = Number(container.querySelector('[data-editor-lan="port"]').value);
  container.querySelectorAll('[data-editor-row]').forEach(row => {
    const editor = data.editors[Number(row.dataset.editorRow)];
    editor.name = row.querySelector('[data-editor-name]').value;
    editor.initials = row.querySelector('[data-editor-initials]').value;
  });
}

async function renderEditorSettings(reload = true) {
  setPage("剪辑设置", "管理素材位置与剪辑师");
  if (reload) {
    main('<div class="loading-card">正在读取设置…</div>');
    try { await fetchEditorSettings(); }
    catch (error) { if (state.view === "editor-settings") main(`<div class="loading-card">设置暂时无法读取：${escapeHtml(error.message)} <button class="button ghost" data-action="editor-settings-retry">重试</button></div>`); return; }
  }
  if (state.view !== "editor-settings") return;
  const d = state.editorSettings;
  const automation = document.getElementById("editorAutomation");
  const history = document.getElementById("editorKernelHistory");
  automation?.remove();
  history?.remove();
  const field = (key, label) => `<div class="field"><label for="editor-path-${key}">${label}</label><div class="batch-folder"><input id="editor-path-${key}" class="input" data-editor-path="${key}" value="${escapeAttr(d.paths[key] || "")}"><button class="button ghost" data-action="editor-folder" data-field="${key}" aria-label="选择${label}文件夹">选择文件夹</button></div></div>`;
  main(`<div id="editorSettingsForm" class="editor-settings-page">
    ${macLocal ? `<section class="card"><div class="settings-section-title"><div><h3>高级功能</h3><p>多剪辑师包含剪辑师内核、飞书收单与定时拼接。</p>${workspaceModeError ? `<p role="alert">设置读取失败：${escapeHtml(workspaceModeError)}</p>` : ""}</div><label class="workspace-mode-switch"><span>多剪辑师</span><input type="checkbox" id="workspaceMultiEditor" role="switch" ${workspaceMode.multiEditor ? "checked" : ""}><i aria-hidden="true"></i></label></div></section>` : ""}
    <div id="multiEditorSettings" ${macLocal && !workspaceMode.multiEditor ? "hidden" : ""}><section class="card"><div class="settings-section-title"><div><h3>默认文件夹</h3><p>新一组计划使用这些位置，也可以在计划中修改。</p></div></div>
      <div class="editor-paths">${field("shells", "外壳文件夹")}${field("kernels", "内核根目录")}${field("exports", "成片导出")}</div></section>
    <section class="card"><div class="settings-section-title"><div><h3>剪辑师上传入口</h3><p>为每位剪辑师打开上传页，或把专属链接发给本人。</p></div><button class="button soft" data-action="editor-add">＋ 添加剪辑师</button></div>
      <div class="editor-list">${d.editors.map((e,i)=>`<div class="editor-settings-row" data-editor-row="${i}"><label>姓名<input class="input" data-editor-name value="${escapeAttr(e.name || "")}"></label><label>署名缩写<input class="input" data-editor-initials value="${escapeAttr(e.initials || "")}"></label><div class="editor-link">${d.lan.listening && e.link ? `<a class="button ghost" href="${escapeAttr(e.link)}" target="_blank" rel="noopener noreferrer">打开上传页</a><button class="button ghost" data-action="editor-copy" data-index="${i}">复制专属链接</button>` : '<a href="#editor-lan-access">开启后获取链接</a>'}</div><button class="button ghost" data-action="editor-remove" data-index="${i}">移除</button></div>`).join("") || '<p class="muted">还没有剪辑师，请添加。</p>'}</div></section>
    <section class="card"><div class="settings-section-title"><div><h3>内核生效时间</h3><p>上传和分组调整在保存后的下一个指定时刻生效。修改时间后，待生效版本会重新安排。${macLocal ? "自动化也按这个时间排程。" : ""}</p></div></div>
      <div class="field editor-activation-field"><label for="editor-activation-time">每日生效时间（北京时间）</label><input id="editor-activation-time" class="input" type="time" step="60" required value="${escapeAttr(d.activationTime ?? "00:00")}"></div>
      <div id="editorKernelHistory"></div>
    </section>
    <section class="card" id="editor-lan-access"><div class="settings-section-title"><div><h3>剪辑师局域网访问</h3><p>${d.lan.error ? `未能启动：${escapeHtml(d.lan.error)}` : d.lan.listening ? "运行中。同一局域网内的剪辑师可用专属链接上传内核和查看看板。" : d.lan.enabled ? "已开启，正在等待局域网服务。" : "开启并保存后，即可获取每位剪辑师的上传链接。"}</p></div><label class="editor-lan-toggle"><input type="checkbox" data-editor-lan="enabled" ${d.lan.enabled ? "checked" : ""}> 开启局域网访问</label></div>
      <div class="editor-lan-fields"><div class="field"><label>主机地址</label><input class="input" data-editor-lan="address" list="editor-lan-addresses" value="${escapeAttr(d.lan.address || "")}"><datalist id="editor-lan-addresses">${(d.lan.addresses || []).map(address=>`<option value="${escapeAttr(address)}">`).join("")}</datalist></div><div class="field"><label>端口</label><input class="input" type="number" min="1024" max="65535" data-editor-lan="port" value="${escapeAttr(String(d.lan.port || ""))}"></div></div></section>
    <div class="editor-save"><button class="button primary" data-action="editor-save">保存剪辑设置</button></div>
    ${macLocal ? '<section class="card" id="editorAutomation"></section>' : ""}</div></div>`);
  document.getElementById("workspaceMultiEditor")?.addEventListener("change", async event => {
    const checkbox = event.target; checkbox.disabled = true;
    try { workspaceMode = await api("/api/workspace-mode", {method:"PUT", body:{multiEditor:checkbox.checked}}); workspaceModeError = ""; setNav(); document.getElementById("multiEditorSettings").hidden = !workspaceMode.multiEditor; }
    catch (error) { checkbox.checked = !!workspaceMode.multiEditor; toast("保存失败：" + error.message, "error"); }
    finally { checkbox.disabled = false; }
  });
  if (history) document.getElementById("editorKernelHistory").replaceWith(history);
  else mountKernelHistory(document.getElementById("editorKernelHistory"));
  if (macLocal) {
    if (automation) document.getElementById("editorAutomation").replaceWith(automation);
    else mountAutomationSettings(document.getElementById("editorAutomation"));
  }
}


const editorChinaDate = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function editorDateLabel(value) {
  if (value == null || value === "") return "";
  const timestamp = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(timestamp) ? editorChinaDate.format(timestamp) : "";
}

function mountKernelHistory(panel) {
  panel.innerHTML = `<details class="editor-kernel-history">
    <summary>查看内核版本归档</summary>
    <div class="action-row"><p class="muted" role="status">所有时间均为北京时间。</p><button type="button" class="button ghost">刷新归档</button></div>
    <div class="editor-history-entries"></div>
  </details>`;
  const details = panel.querySelector("details");
  const button = panel.querySelector("button");
  const status = panel.querySelector('[role="status"]');
  const list = panel.querySelector(".editor-history-entries");
  let loaded = false;
  async function load() {
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = "正在读取内核版本…";
    try {
      const { versions } = await api("/api/editor-settings?history=1", { cache: "no-store" });
      if (!Array.isArray(versions)) throw new Error("无法读取内核版本归档。");
      const now = Date.now();
      list.innerHTML = versions.map(version => {
        const editor = version.editorName || version.editorInitials || "剪辑师资料缺失";
        const saved = editorDateLabel(version.savedAt);
        const effective = editorDateLabel(version.effectiveAt);
        const stateLabel = version.supersededAt ? "已被后续修改替换" : Date.parse(version.effectiveAt) > now ? "待生效" : "已生效";
        return `<details><summary>${escapeHtml(editor)} · ${stateLabel} · ${escapeHtml(saved || effective || "时间待核对")}</summary>
          <p class="muted">${saved ? "保存 " + escapeHtml(saved) + " · " : ""}${version.supersededAt ? "原定生效 " : "生效 "}${escapeHtml(effective || "待核对")}</p>
          ${version.groups.map((group, index) => `<div><strong>内核 ${index + 1}</strong>
            <ul>${group.map(file => `<li>素材 ${SOURCE_KEYS[file.slot + 1]?.toUpperCase() || "—"} · ${escapeHtml(file.name)}</li>`).join("")}</ul></div>`).join("") || "<p>该版本没有片段。</p>"}
        </details>`;
      }).join("");
      status.textContent = versions.length ? "所有时间均为北京时间。" : "暂无版本记录。";
      loaded = true;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  }
  details.addEventListener("toggle", () => { if (details.open && !loaded) void load(); });
  button.addEventListener("click", load);
}

const automationTaskLabels = new Map(Object.entries({
  queued: "已排程", cancelled: "已取消排程", ready: "等待生成", rendering: "正在生成",
  render_failed: "生成失败", render_interrupted: "生成中断", rendered: "成片已生成",
  test_pushed: "已推送测试", test_confirmed: "已确认测试",
}));

function automationTaskRow(task, downloadOnly) {
  const url = task.url || task.link?.url || "";
  const id = task.materialId || url.split("/").at(-1);
  const label = (task.materialKind === "collection" ? "合集 " : "素材 ") + id;
  const isStarionUrl = /^https:\/\/starion\.xmzoda\.com\/micro\/creative-resource\/material\/(?:detail|collection)\/[A-Za-z0-9_-]+$/.test(url);
  const status = automationTaskLabels.get(task.status) || "状态待核对";
  const sender = task.senderName || task.firstSource?.sender?.name || "—";
  const error = task.error || task.renderError;
  const count = String(task.outputCount ?? "—");
  const generated = Number.isInteger(task.generatedCount) && task.generatedCount > 0 ? "已生成 " + task.generatedCount : "";
  const downloadLabels = { pending:"待下载", downloading:"下载中", downloaded:"已下载", failed:"下载失败" };
  const showDownload = downloadOnly || task.downloadStatus && task.downloadStatus !== "pending";
  const retryDownload = downloadOnly && task.downloadStatus === "failed";
  const retry = !downloadOnly && (task.status === "render_failed" || task.status === "render_interrupted");
  return `<tr>
    <td>${isStarionUrl ? `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer" title="${escapeAttr(url)}" class="automation-task-url">${escapeHtml(label)}</a>` : escapeHtml(url || "—")}</td>
    <td>${escapeHtml(sender)}${task.senderOpenId && task.senderOpenId !== sender ? `<small class="muted">${escapeHtml(task.senderOpenId)}</small>` : ""}</td>
    <td>${escapeHtml(count)}${generated ? `<small class="muted">${generated}</small>` : ""}</td>
    <td>${escapeHtml(editorDateLabel(task.scheduledAt ?? task.dueAt) || "—")}</td>
    <td>${downloadOnly ? escapeHtml(downloadLabels[task.downloadStatus] || "待下载") : status}${task.tested && task.status !== "test_confirmed" ? '<small class="muted">已有测试记录</small>' : ""}
      ${!downloadOnly && showDownload ? `<small class="muted">${escapeHtml(downloadLabels[task.downloadStatus] || "")}</small>` : ""}
      ${showDownload && task.downloadError ? `<small class="muted">${escapeHtml(task.downloadError)}</small>` : ""}
      ${!downloadOnly && error ? `<small class="muted">${escapeHtml(error)}</small>` : ""}
      ${task.note ? `<small class="muted">表格备注 · ${escapeHtml(task.note)}</small>` : ""}</td>
    <td>${retryDownload ? `<button type="button" class="button ghost" data-automation-download-retry="${escapeAttr(task.id)}">重试下载</button>` : retry ? `<button type="button" class="button ghost" data-automation-retry="${escapeAttr(task.id)}">重试</button>` : !downloadOnly && ["queued", "ready", "cancelled"].includes(task.status) ?
      `<button type="button" class="button ghost" data-automation-schedule="${escapeAttr(task.id)}" data-cancelled="${task.status !== "cancelled"}">${task.status === "cancelled" ? "重新排程" : "取消排程"}</button>` : ""}</td>
  </tr>`;
}

function automationRuleRow({ openId = "", name = "", outputCount = "" } = {}) {
  return `<div class="automation-rule-row">
    <label>发链接的人<input class="input" name="ruleName" value="${escapeAttr(name)}" required></label>
    <label>飞书 Open ID<input class="input" name="ruleOpenId" value="${escapeAttr(openId)}" required></label>
    <label>每位剪辑师目标条数<input class="input" type="number" name="ruleCount" min="1" max="${Number.MAX_SAFE_INTEGER}" step="1" value="${escapeAttr(String(outputCount))}" required></label>
    <button type="button" class="button ghost" data-automation-remove>移除</button>
  </div>`;
}

function mountAutomationSettings(panel) {
  panel.innerHTML = `<div class="settings-section-title"><div><h3>AutoCut 自动化</h3>
    <p>从指定飞书群接收外壳链接并回填多维表格。收到链接后先下载外壳，到点开始拼接。</p></div></div>
    <p class="automation-read-status muted" role="status">正在读取自动化设置…</p>
    <button type="button" class="button ghost automation-load-retry" hidden>重新读取</button>
    <div class="automation-body" hidden></div>
    <details class="automation-performance"><summary>查看内核表现</summary><p class="muted" role="status"></p><div class="automation-task-list"></div></details>`;
  const readStatus = panel.querySelector(".automation-read-status");
  const loadRetry = panel.querySelector(".automation-load-retry");
  const body = panel.querySelector(".automation-body");
  async function load() {
    loadRetry.hidden = true;
    readStatus.textContent = "正在读取自动化设置…";
    try {
      const snapshot = await api("/api/automation", { cache: "no-store" });
      if (!snapshot.settings || !Array.isArray(snapshot.tasks)) throw new Error("无法读取自动化设置。");
      mountAutomationForms(body, snapshot);
      readStatus.hidden = true;
      body.hidden = false;
    } catch (error) {
      readStatus.textContent = error.message;
      loadRetry.hidden = false;
    }
  }
  loadRetry.addEventListener("click", load);
  mountKernelPerformance(panel.querySelector(".automation-performance"));
  void load();
}

function mountKernelPerformance(details) {
  const status = details.querySelector('[role="status"]');
  const list = details.querySelector(".automation-task-list");
  let loading = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loading) return;
    loading = true;
    status.textContent = "正在读取内核表现…";
    try {
      const [result, history] = await Promise.all([
        api("/api/automation/performance", { cache: "no-store" }),
        api("/api/editor-settings?history=1", { cache: "no-store" }),
      ]);
      if (!Array.isArray(result.recommendations) || !Array.isArray(history.versions)) throw new Error("无法读取内核表现。");
      const versions = new Map(history.versions.map(version => [version.id, version]));
      const editors = new Map((state.editorSettings?.editors || []).map(editor => [editor.id, editor.name]));
      list.innerHTML = result.recommendations.length ? `<table>
        <thead><tr><th scope="col">剪辑师</th><th scope="col">内核</th><th scope="col">版本生效（北京时间）</th><th scope="col">有消耗数据的成片</th><th scope="col">已知总消耗</th></tr></thead>
        <tbody>${result.recommendations.map(item => {
          const version = versions.get(item.versionId);
          const editor = version?.editorName || editors.get(item.editorId) || "剪辑师资料缺失";
          const effective = editorDateLabel(version?.effectiveAt);
          return `<tr><td>${escapeHtml(editor)}</td>
            <td title="${escapeAttr(item.groupId)}">${item.kernelRank ? "内核 " + escapeHtml(item.kernelRank) : "—"}</td>
            <td>${escapeHtml(effective || "—")}</td><td>${escapeHtml(item.confirmedCount)}</td>
            <td>¥${escapeHtml(item.knownSpendTotal)}</td></tr>`;
        }).join("")}</tbody></table>` : "";
      status.textContent = result.recommendations.length ? "按已知总消耗排序。" : "暂无可排序的消耗记录。";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      loading = false;
    }
  });
}

function mountAutomationForms(panel, initial) {
  const { settings } = initial;
  const feishu = settings.feishu || {};
  const field = (key, label) => `<label>${label}<input class="input" name="${key}" value="${escapeAttr(feishu[key] || "")}" autocomplete="off" spellcheck="false"></label>`;
  panel.innerHTML = `<form class="automation-config">
    <fieldset>
      <div class="automation-config-head">
        <label class="automation-toggle"><input type="checkbox" name="enabled" ${settings.enabled ? "checked" : ""}> 启用定时拼接</label>
        <label class="automation-toggle"><input type="checkbox" name="downloadOnly" ${settings.downloadOnly ? "checked" : ""}> 飞书表单仅下载</label>
        <p class="muted">排程分界时间（北京时间）<strong class="automation-cutoff"></strong></p>
      </div>
      <p class="muted automation-switch-status"></p>
      <h4>飞书接入</h4>
      <div class="automation-config-grid">
        ${field("appId", "机器人 App ID")}
        <label>机器人 App Secret<input class="input" type="password" name="appSecret" autocomplete="new-password"></label>
        ${field("chatId", "接收链接的群聊 ID")}
        ${field("appToken", "多维表格 App Token")}
        ${field("tableId", "数据表 ID")}
      </div>
      <div class="automation-section-head"><div><h4>剪辑师产出规则</h4><p class="muted">按飞书发送人设置每位参与剪辑师的目标条数。首次收单后，可在任务表的「发送人」列找到该账号的 Open ID。</p></div>
        <button type="button" class="button ghost automation-rule-add">添加规则</button></div>
      <div class="automation-rule-list">${(settings.editorRules || []).map(automationRuleRow).join("")}</div>
      <div class="action-row"><button type="submit" class="button primary">保存自动化设置</button><span class="muted automation-config-status" role="status"></span></div>
    </fieldset>
    </form>
    <section class="automation-tasks">
      <div class="automation-section-head"><div><h4>飞书同步状态</h4><p class="muted automation-sync-status"></p></div>
        <button type="button" class="button ghost automation-refresh">刷新任务</button></div>
      <form class="automation-intake" hidden><fieldset>
        <label>手动添加外壳链接<input class="input" type="url" name="url" placeholder="https://" required></label>
        <label>每人目标条数<input class="input" type="number" name="outputCountOverride" min="1" max="${Number.MAX_SAFE_INTEGER}" step="1" placeholder="可选"></label>
        <button type="submit" class="button soft">加入队列</button>
      </fieldset></form>
      <p class="muted automation-task-status" role="status"></p>
      <div class="automation-task-list" hidden></div>
    </section>`;
  const config = panel.querySelector(".automation-config");
  const configFields = config.querySelector("fieldset");
  const configStatus = config.querySelector(".automation-config-status");
  const rules = config.querySelector(".automation-rule-list");
  const intake = panel.querySelector(".automation-intake");
  const intakeFields = intake.querySelector("fieldset");
  const taskStatus = panel.querySelector(".automation-task-status");
  const list = panel.querySelector(".automation-task-list");
  const refresh = panel.querySelector(".automation-refresh");

  function renderOverview({ settings, sync }) {
    if (settings) {
      panel.querySelector(".automation-cutoff").textContent = settings.cutoffTime || "—";
      panel.querySelector(".automation-switch-status").textContent = settings.downloadOnly
        ? "已启用表单下载。飞书提交后立即下载，并回填下载状态。"
        : settings.enabled ? "自动化已启用。"
        : "自动化未启用。手动添加的链接会保留在队列中。";
      config.elements.appSecret.placeholder = settings.feishu?.secretConfigured ? "已配置，留空保留" : "填写 App Secret";
    }
    const status = panel.querySelector(".automation-sync-status");
    status.replaceChildren(...[["群聊收集", sync?.group], ["多维表格回填", sync?.table]].flatMap(([label, result]) => {
      if (!result) return [];
      const time = editorDateLabel(result.lastSuccessAt);
      const row = document.createElement("span");
      row.textContent = label + " · " + (result.error || (time ? "上次成功 " + time : result.configured ? "等待同步" : "待配置"));
      return [row];
    }));
  }

  function renderTasks(snapshot) {
    if (!Array.isArray(snapshot?.tasks)) throw new Error("无法读取自动化任务。");
    renderOverview(snapshot);
    list.innerHTML = snapshot.tasks.length ? `<table>
      <thead><tr><th scope="col">外壳链接</th><th scope="col">发送人</th><th scope="col">每人目标条数</th><th scope="col">排程（北京时间）</th><th scope="col">状态</th><th scope="col">操作</th></tr></thead>
      <tbody>${snapshot.tasks.map(task => automationTaskRow(task, snapshot.settings?.downloadOnly)).join("")}</tbody></table>` : "<p class='muted'>暂无自动化任务。</p>";
  }
  renderTasks(initial);

  config.querySelector(".automation-rule-add").addEventListener("click", () => {
    rules.insertAdjacentHTML("beforeend", automationRuleRow());
    rules.lastElementChild.querySelector("input").focus();
  });
  rules.addEventListener("click", event => {
    event.target.closest("[data-automation-remove]")?.closest(".automation-rule-row").remove();
  });

  for (const [key, other] of [["enabled", "downloadOnly"], ["downloadOnly", "enabled"]]) {
    config.elements[key].addEventListener("change", () => {
      if (config.elements[key].checked) config.elements[other].checked = false;
    });
  }

  config.addEventListener("submit", async event => {
    event.preventDefault();
    if (configFields.disabled) return;
    const fields = config.elements;
    const editorRules = Array.from(rules.children, row => ({
      openId: row.querySelector('[name="ruleOpenId"]').value.trim(),
      name: row.querySelector('[name="ruleName"]').value.trim(),
      outputCount: row.querySelector('[name="ruleCount"]').valueAsNumber,
    }));
    const feishu = {};
    for (const key of ["appId", "chatId", "appToken", "tableId"]) feishu[key] = fields[key].value.trim();
    const secret = fields.appSecret.value.trim();
    if (secret) feishu.appSecret = secret;
    const enabled = fields.enabled.checked;
    const downloadOnly = fields.downloadOnly.checked;
    configFields.disabled = true;
    configStatus.textContent = "正在保存…";
    try {
      const saved = await api("/api/automation/settings", { method: "PUT", body: { enabled, downloadOnly, editorRules, feishu } });
      if (!saved.settings) throw new Error("无法确认保存结果，请重新读取设置。");
      fields.appSecret.value = "";
      renderOverview(saved);
      configStatus.textContent = "自动化设置已保存。";
    } catch (error) {
      configStatus.textContent = error.message;
    } finally {
      configFields.disabled = false;
    }
  });

  async function updateTasks(action, message) {
    if (refresh.disabled) return;
    refresh.disabled = true;
    intakeFields.disabled = true;
    list.querySelectorAll("button").forEach(button => { button.disabled = true; });
    taskStatus.textContent = "正在处理…";
    try {
      const result = action ? await action() : null;
      const latest = Array.isArray(result?.tasks) ? result : await api("/api/automation", { cache: "no-store" });
      renderTasks(latest);
      taskStatus.textContent = result?.created === false ? "这条外壳链接已在队列中。" : message;
    } catch (error) {
      taskStatus.textContent = error.message;
    } finally {
      refresh.disabled = false;
      intakeFields.disabled = false;
      list.querySelectorAll("button").forEach(button => { button.disabled = false; });
    }
  }
  refresh.addEventListener("click", () => updateTasks(null, "任务已刷新。"));
  panel.addEventListener("editor-activation-saved", () => { void updateTasks(null, ""); });
  intake.addEventListener("submit", event => {
    event.preventDefault();
    const { url, outputCountOverride } = intake.elements;
    const body = { url: url.value.trim() };
    if (outputCountOverride.value) body.outputCountOverride = outputCountOverride.valueAsNumber;
    void updateTasks(async () => {
      const submitted = await api("/api/automation/submit", { method: "POST", body });
      intake.reset();
      return submitted;
    }, "外壳链接已加入队列。");
  });
  list.addEventListener("click", event => {
    const download = event.target.closest("[data-automation-download-retry]");
    if (download) {
      void updateTasks(() => api("/api/automation/download/retry", {
        method: "POST", body: { id: download.dataset.automationDownloadRetry },
      }), "下载任务已重新排队。");
      return;
    }
    const schedule = event.target.closest("[data-automation-schedule]");
    if (schedule) {
      const cancelled = schedule.dataset.cancelled === "true";
      void updateTasks(() => api("/api/automation/schedule", {
        method: "POST", body: { id: schedule.dataset.automationSchedule, cancelled },
      }), cancelled ? "已取消本次排程。" : "已安排到下一轮。");
      return;
    }
    const button = event.target.closest("[data-automation-retry]");
    if (button) void updateTasks(() => api("/api/automation/retry", {
      method: "POST", body: { id: button.dataset.automationRetry },
    }), "任务已重新排队。");
  });
}

function nextBatchEditor(previous) {
  const settings = newWizard(false);
  settings.starion_auto_ui = JSON.parse(JSON.stringify(previous.editors[0].wizard.starion_auto_ui));
  return {folder_a:"",output_dir:previous.output_dir,editors:previous.editors.map(({name,folder_b,preset})=>({name,folder_b,preset})),prepared:false,settings};
}

function batchNameExample(editor) {
  const first = editor.wizard?.preview?.planned?.[0];
  if (!first || !first.a_name || !first.b_name) return '';
  const stems = [first.a_name, first.b_name].map(name => String(name).split(/[\\/]/).pop().replace(/\.[^.]+$/, ''));
  const signature = String(editor.name || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').toLowerCase();
  const ending = stems[1].toLowerCase().startsWith(signature) ? stems[1] : signature + stems[1];
  const label = `${stems[0]}+${ending}`.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  return `日期 编号CS ${label}.${editor.wizard.output_format || 'mp4'}`;
}

function defaultBatchWatermarks() {
  const common = {font_size:22, transparency:0, border_width:0, shadow:false, segment_scope:'all', batch_default:true};
  return [
    newWatermarkLayer('text', {...common, name:'顶部提示', text:'物理遮盖面部瑕疵 无夸大宣传 使用效果因人而异', position:'top_center'}),
    newWatermarkLayer('text', {...common, name:'右侧提示', text:'剧情需要 非低俗营销 请树立正确价值观 无不良风气 请勿模仿', position:'right_center', direction:'vertical', line_spacing:-6, margin:18}),
    newWatermarkLayer('text', {...common, name:'底部备案', text:'XIAOSHUMEI玻色因焕亮精华素颜霜粤G妆网备字2026245938', position:'bottom_center', font_size:20, margin:8}),
  ];
}

function batchSignatureLayer(preset) {
  return newWatermarkLayer("text", {
    role: "editor_initials", name: "剪辑师缩写", position: "bottom_right", font_size: 28,
    ...(preset ? {} : { batch_default: true, margin: 10, transparency: 0, border_width: 0, shadow: false }),
  });
}

function soloInitials(value) { return String(value || "").trim().toUpperCase(); }

let soloInitialsWrite;
async function rememberSoloInitials(wizard, value = wizard.editor_initials) {
  if (!/^[A-Za-z0-9]{0,12}$/.test(String(value || "").trim())) {
    throw new Error("成片署名请填写 12 位以内的英文字母或数字。");
  }
  const initials = wizard.editor_initials = soloInitials(value);
  if (["compliance", "editor"].includes(wizard.watermarkPreset)) {
    const index = wizard.watermarks.findIndex(layer => layer.role === "editor_initials");
    const signature = wizard.watermarks[index];
    if (signature) {
      signature.text = initials;
      syncWatermarkEditorField(index, "text", initials);
      const enabled = document.querySelector(`[data-layer-index="${index}"][data-layer-field="enabled"]`);
      if (enabled) enabled.checked = signature.enabled;
    }
  }
  if (soloInitialsWrite?.initials === initials) return soloInitialsWrite.pending;
  if (!soloInitialsWrite && initials === (state.workflowPreferences?.editor_initials || "")) return;
  const pending = saveWorkflowPreference("/api/cbridge/workflow/preferences", {editor_initials: initials})
    .then(() => { state.workflowPreferences = {...state.workflowPreferences, editor_initials: initials}; })
    .finally(() => { if (soloInitialsWrite?.pending === pending) soloInitialsWrite = undefined; });
  soloInitialsWrite = {initials, pending};
  return pending;
}

function soloComplianceWatermarks() {
  const names = ["顶部备案", "右侧备案", "底部备案"];
  return defaultBatchWatermarks().map((layer, index) => ({ ...layer, name: names[index], enabled: false }));
}

// Cloud choices are deliberately kept in memory until a plan is prepared.
function cloudBatchPicker() {
  return state.cloudBatchPicker ||= {page:1, query:'', items:[], total:0, selected:{}, key:null, generation:null, phase:'idle', error:''};
}

async function loadCloudBatchPage(page = 1) {
  const p = cloudBatchPicker();
  if (p.phase === 'loading' || p.phase === 'downloading') return;
  p.phase = 'loading'; p.error = ''; renderBatchEditor();
  try {
    const data = await cBridgeApi(`/api/starion/background/materials?sort=created_desc&page_num=${page}&page_size=20&name=${encodeURIComponent(p.query)}`, {cache:'no-store'});
    if (!Array.isArray(data?.items) || !Number.isFinite(Number(data.total_count)) || typeof data.connection_key !== 'string' || !data.connection_key || data.session_generation == null) throw new Error('素材列表不完整');
    if (p.key !== null && (p.key !== data.connection_key || p.generation !== data.session_generation)) p.selected = {};
    p.key = data.connection_key; p.generation = data.session_generation;
    if (data.items.some(item=>item?.id == null || String(item.id) === '')) throw new Error('素材缺少标识');
    p.items = data.items.map(item=>({id:item.id, name:typeof item.name === 'string' && item.name.trim() ? item.name : `未命名素材 ${item.id}`})); p.total = Number(data.total_count); p.page = page; p.phase = 'ready';
  } catch (error) {
    p.selected = {}; p.items = []; p.key = null; p.generation = null; p.phase = 'error';
    p.error = '暂时无法从星策读取素材，请重试。';
  }
  if (state.view === "batch") renderBatchEditor();
}

async function assertCloudConnection(key, generation) {
  const data = await cBridgeApi('/api/starion/background/materials?page_num=1&page_size=20&name=', {cache:'no-store'});
  if (!Array.isArray(data?.items) || data.connection_key !== key || data.session_generation !== generation) throw new Error('星策连接已更换或失效，请重新选择云素材。');
}

function isCloudDownloadPath(path) {
  if (typeof path !== 'string' || /[\x00-\x1f]/.test(path)) return false;
  if (macLocal && !windowsLocal) return /^\/(?!\/).+/.test(path);
  return /^(?:[a-z]:[\\/]|\\\\[^\\/]+[\\/][^\\/]+[\\/]).+/i.test(path);
}

async function downloadCloudBatch(p) {
  const choices = Object.values(p.selected);
  if (!choices.length || p.phase !== 'ready' || !p.key || p.generation == null) throw new Error('请先连接星策并选择云素材。');
  const key = p.key, generation = p.generation;
  p.phase = 'downloading'; p.error = ''; renderBatchEditor();
  try {
    await assertCloudConnection(key, generation);
    const downloaded = [];
    for (const item of choices) {
      p.progress = `正在下载 ${downloaded.length + 1} / ${choices.length}：${item.name}`; renderBatchEditor();
      const result = await cBridgeApi(`/api/starion/background/materials/${encodeURIComponent(item.id)}/download`, {method:'POST', timeoutMs: 660000, body:{connection_key:key, session_generation:generation}});
      if (String(result?.material_id) !== String(item.id) || result.connection_key !== key || result.session_generation !== generation || !isCloudDownloadPath(result.path) || !result.name) throw new Error('下载结果不完整，请重试。');
      downloaded.push({path:result.path, material_id:result.material_id, name:result.name});
    }
    await assertCloudConnection(key, generation);
    if (new Set(downloaded.map(x=>materialPathKey(x.path))).size !== downloaded.length) throw new Error('不同素材返回了相同路径，请重试。');
    const folders = new Set(downloaded.map(x=>materialPathKey(x.path.replace(/[\\/][^\\/]+$/, ''))));
    if (folders.size !== 1) throw new Error('下载结果不在同一文件夹，请重试。');
    p.phase = 'ready'; p.progress = ''; return downloaded;
  } catch (error) {
    p.phase = 'error'; p.error = '云素材下载或连接校验失败，请重新读取并选择素材后重试。';
    p.selected = {}; p.key = null; p.generation = null; p.items = []; p.progress = '';
    renderBatchEditor(); throw error;
  }
}

function batchSelectionDetails(editor) {
  const notes = editor.selectionNotes || [];
  if (!notes.length) return "";
  const extra = editor.selectionNoteCount - notes.length;
  return `<details class="batch-selection-details"><summary>查看超时与递补明细</summary><ul>${notes.map(note =>
    `<li>${note.skipped ? '超时跳过' : '递补选中'} · 第 ${note.rank} 个 B · ${note.seconds.toFixed(3)} 秒<br>${escapeHtml(note.aName)} + ${escapeHtml(note.bName)}</li>`
  ).join('')}</ul>${extra > 0 ? `<p class="muted">另有 ${extra} 条明细。</p>` : ''}</details>`;
}

function renderBatchEditor() {
  const b = state.batchEditor;
  setPage("多剪辑师拼接", "一组 A 素材，分别与各剪辑师的 B 素材完整配对");
  const locked = b.prepared;
  const cloud = cloudBatchPicker();
  const folder = (label, field, value, index) => `<div class="field"><label>${label}</label><div class="batch-folder"><input class="input" data-batch-field="${field}" ${index === undefined ? "" : `data-batch-index="${index}"`} value="${escapeAttr(value || "")}" ${locked ? "disabled" : ""}><button class="button ghost" data-action="batch-folder" data-field="${field}" ${index === undefined ? "" : `data-index="${index}"`} ${locked ? "disabled" : ""}>选择文件夹</button></div></div>`;
  const presets = state.watermarkPresets?.items || [];
  const editorIncomplete = b.editors.filter(e => !String(e.name || '').trim() || !String(e.folder_b || '').trim()).length;
  const editorErrors = b.editors.filter(e => e.status === 'error').length;
  const editorSkipped = b.editors.filter(e => e.status === 'skipped' && !e.notConfigured).length;
  const unconfigured = b.editors.filter(e => !String(e.folder_b || '').trim()).length;
  const allowUnconfigured = macLocal || b.editors.some(e => e.managedEditorId);
  const batchComplete = b.skipSaved && b.editors.every(e=>['done','skipped'].includes(e.status));
  const confirmation = `<div class="recommendation" role="status">合计 ${b.editors.reduce((n,e)=>n+e.count,0)} 条可生成；${(b.skipRows||[]).filter(r=>r.reason==='over_limit').reduce((n,r)=>n+r.count,0)} 条超时跳过，${(b.skipRows||[]).filter(r=>r.reason==='empty_folder').length} 个外壳与空文件夹组合跳过。${allowUnconfigured && unconfigured ? `${unconfigured} 位未选 B 文件夹，本轮不参与。` : ''}${b.skipSaved && b.editors.every(e=>['done','skipped'].includes(e.status)) ? '本组已提交，跳过原因已记录。' : '确认后记录跳过原因并创建计划。'}</div>${macLocal && batchComplete
      ? '<button class="button primary" data-action="view-local-queue">查看生成队列</button><button class="button ghost" data-action="open-batch-output">打开导出文件夹</button>'
      : `<button class="button primary" data-action="batch-submit" ${state.busy ? "disabled" : ""}>${batchComplete ? "本组处理完成" : macLocal && !editorErrors ? "确认并开始生成" : "确认创建 / 重试未完成计划"}</button>`}${!b.skipSaved && b.editors.every(e=>['waiting','skipped'].includes(e.status) && !e.wizard.creation_result_pending) ? '<button class="button ghost" data-action="batch-edit">返回修改</button>' : ""}${b.skipSaved && b.editors.every(e=>['done','skipped'].includes(e.status)) ? '<button class="button ghost" data-action="batch-reset">开始新一组</button>' : ""}`;
  main(`<div class="wizard-shell"><div class="card batch-page-card"><h2>多剪辑师 A × B 拼接</h2><p class="muted batch-intro">每条 A 为每位剪辑师最多生成 5 条，按内核顺序尝试，超过 5 分钟时递补。</p><fieldset class="batch-fields" ${cloud.phase === 'downloading' ? 'disabled' : ''}>
    <div class="field"><label>A 素材来源</label><div class="cloud-source-switch"><button class="button ${!b.cloudMode ? 'primary' : 'ghost'}" data-action="batch-source-local" ${locked ? 'disabled' : ''}>本地文件夹</button><button class="button ${b.cloudMode ? 'primary' : 'ghost'}" data-action="batch-source-cloud" ${locked ? 'disabled' : ''}>星策云素材</button></div></div>
    ${!b.cloudMode ? folder("A 素材文件夹", "folder_a", b.folder_a) : `<section class="cloud-materials"><div class="cloud-search"><input class="input" id="cloudBatchSearch" value="${escapeAttr(cloud.query)}" placeholder="搜索素材名称" ${locked ? 'disabled' : ''}><button class="button ghost" data-action="cloud-search" ${locked || cloud.phase === 'loading' || cloud.phase === 'downloading' ? 'disabled' : ''}>搜索</button></div><p role="status">${escapeHtml(cloud.progress || cloud.error || (cloud.phase === 'loading' ? '正在读取星策素材…' : `已选择 ${Object.keys(cloud.selected).length} 条 · 共 ${cloud.total} 条 · 最新创建优先`))}</p><div class="cloud-material-list">${cloud.items.map((item, i)=>`<button class="cloud-material-item ${cloud.selected[String(item.id)] ? 'selected' : ''}" data-action="cloud-toggle" data-index="${i}" ${locked || cloud.phase !== 'ready' ? 'disabled' : ''}>${cloud.selected[String(item.id)] ? '☑' : '☐'} ${escapeHtml(item.name || '')}</button>`).join('')}</div><div class="cloud-pagination"><button class="button ghost" data-action="cloud-prev" ${locked || cloud.phase !== 'ready' || cloud.page <= 1 ? 'disabled' : ''}>上一页</button><span>第 ${cloud.page} 页</span><button class="button ghost" data-action="cloud-next" ${locked || cloud.phase !== 'ready' || cloud.page * 20 >= cloud.total ? 'disabled' : ''}>下一页</button><button class="button ghost" data-action="cloud-retry" ${locked || cloud.phase === 'loading' || cloud.phase === 'downloading' ? 'disabled' : ''}>重新读取</button></div></section>`}
    ${folder("成片导出文件夹", "output_dir", b.output_dir)}
    ${macLocal && locked ? `<section id="batch-confirmation">${confirmation}</section>` : ""}
    <section class="batch-editor-section"><button class="batch-editor-toggle" type="button" data-action="batch-toggle-editors" aria-expanded="${!!b.editorSettingsOpen}"><span><strong>剪辑师设置</strong><small>${b.editors.length} 人 · ${escapeHtml(b.editors.map(e => e.name || '未填写署名').join('、'))}</small>${allowUnconfigured ? `<small>${b.editors.length-unconfigured} 位已选 B 文件夹${unconfigured ? ` · ${unconfigured} 位未选，本轮不参与` : ""}</small>` : editorIncomplete ? `<small class="batch-editor-warning">${editorIncomplete} 人的署名或 B 素材文件夹尚未填写</small>` : ''}${editorErrors ? `<small class="batch-editor-warning">${editorErrors} 个计划需要处理，请展开查看</small>` : ''}${editorSkipped ? `<small class="batch-editor-warning">${editorSkipped} 位剪辑师本次没有可生成组合，请展开查看原因</small>` : ''}</span><span>${b.editorSettingsOpen ? '收起 ▴' : '展开设置 ▾'}</span></button>
    ${b.editorSettingsOpen ? `
    ${b.editors.map((e, i) => `<section class="batch-editor-card"><div class="batch-editor-heading"><h3>${escapeHtml(DEFAULT_BATCH_EDITORS.find(editor => editor.name.toLowerCase() === String(e.name || '').trim().toLowerCase())?.fullName || e.displayName || `剪辑师 ${i + 1}`)}</h3>${!locked && b.editors.length > 1 ? `<button class="button ghost batch-remove" data-action="batch-remove" data-index="${i}" aria-label="移除${escapeAttr(DEFAULT_BATCH_EDITORS.find(editor => editor.name.toLowerCase() === String(e.name || '').trim().toLowerCase())?.fullName || e.displayName || `剪辑师 ${i + 1}`)}">移除</button>` : ""}</div><div class="form-grid">
      <div class="field"><label>署名</label><input class="input" data-batch-field="name" data-batch-index="${i}" value="${escapeAttr(e.name)}" ${locked ? "disabled" : ""} placeholder="姓名或缩写"></div>
      ${folder("B 素材文件夹", "folder_b", e.folder_b, i)}
      <div class="field" ${macLocal ? "hidden" : ""}><label>水印方案（可选）</label><select class="select" data-batch-field="preset" data-batch-index="${i}" ${locked ? "disabled" : ""}><option value="">默认水印（提示及署名）</option>${presets.map(x=>`<option value="${escapeAttr(x.id)}" ${String(e.preset) === String(x.id) ? "selected" : ""}>${escapeHtml(x.name)}</option>`).join("")}</select></div>
      </div>${locked && e.notConfigured ? '<p class="muted">未选择 B 文件夹 · 本轮未参与</p>' : locked ? `<p role="status"><strong>${e.count} 条</strong> · ${escapeHtml(e.status === "done" ? "已创建计划 " + e.plan_id : e.status === "working" ? "正在创建，结果待确认" : e.error || "等待创建")}</p><p class="muted">水印：${escapeHtml(e.name)}${batchNameExample(e) ? ` · 成片命名示例：${escapeHtml(batchNameExample(e))}` : ` · 成片名包含：${escapeHtml(e.name)} 和 A、B 素材名`}</p>${batchSelectionDetails(e)}` : ""}</section>`).join("")}
    ${!locked ? `<button class="button soft" data-action="batch-add">＋ 添加剪辑师</button>` : ''}` : ''}</section>
    ${!locked ? `<div class="batch-auto">${renderStarionAutoSettings(state.wizard)}</div><button class="button primary" data-action="batch-prepare" ${cloud.phase === 'downloading' || cloud.phase === 'loading' ? 'disabled' : ''}>${cloud.phase === 'downloading' ? '下载中…' : '计算组合并确认'}</button>` : macLocal ? "" : confirmation}
    </fieldset></div></div>`);
  if (b.cloudMode && !locked && cloud.phase === 'idle') void loadCloudBatchPage();
}

async function prepareBatchEditor() {
  const b = state.batchEditor;
  if (b.editors.some(e => e.preset)) { requireResource("watermarkPresets"); requireResource("watermarkAssets"); }
  requireResource("plans");
  const auto = starionAutoPayload(state.wizard);
  if ((!b.cloudMode && !b.folder_a.trim()) || !b.output_dir.trim()) throw new Error("请选择 A 素材和成片导出文件夹。");
  const allowUnconfigured = macLocal || b.editors.some(e => e.managedEditorId);
  const selectedEditors = allowUnconfigured ? b.editors.filter(e => e.folder_b.trim()) : b.editors;
  if (!selectedEditors.length) throw new Error("请在剪辑师设置中为至少一位剪辑师选择 B 文件夹。");
  if (selectedEditors.some(e => !e.name.trim() || !e.folder_b.trim())) throw new Error("请为参加本轮拼接的剪辑师填写署名和 B 文件夹。");
  if (new Set(selectedEditors.map(e=>e.name.trim())).size !== selectedEditors.length) throw new Error("请使用不同的剪辑师署名，方便区分计划。");
  const scan = async (path, allowEmpty = false) => {
    const result = await api("/api/scan", {method:"POST", body:{path}});
    if (!result || !Array.isArray(result.items) || !Number.isInteger(Number(result.count)) || Number(result.count) !== result.items.length || (!allowEmpty && !result.items.length) || result.items.some(x=>!x || !(x.file_path || x.path || x.file_name || x.name))) throw new Error("素材扫描结果不完整或没有视频，请检查文件夹后重试。");
    return result;
  };
  const picker = cloudBatchPicker();
  const cloudKey = picker.key, cloudGeneration = picker.generation;
  const cloudMaterials = b.cloudMode ? await downloadCloudBatch(picker) : null;
  const cloudIdentities = new Map();
  if (cloudMaterials) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cloudKey));
    const scope = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
    cloudMaterials.forEach(item => cloudIdentities.set(materialPathKey(item.path), `cloud:${scope}:${item.material_id}`));
  }
  const aFolder = cloudMaterials ? cloudMaterials[0].path.replace(/[\\/][^\\/]+$/, '') : b.folder_a.trim();
  const a = await scan(aFolder);
  if (cloudMaterials) {
    const available = new Set(a.items.map(item=>materialPathKey(materialItemPath(item, 'a', {folder_a:aFolder}))));
    if (cloudMaterials.some(item=>!available.has(materialPathKey(item.path)))) throw new Error('下载的素材未出现在扫描结果中，请重试。');
  }
  const prepared = [], skips = [];
  for (const editor of b.editors) {
    if (allowUnconfigured && !editor.folder_b.trim()) {
      prepared.push({...editor, count:0, wizard:newWizard(false), status:"skipped", notConfigured:true});
      continue;
    }
    const preset = editor.preset ? (state.watermarkPresets?.items || []).find(x=>String(x.id)===String(editor.preset)) : null;
    if (editor.preset && (!preset || !Array.isArray(preset.layers))) throw new Error(`${editor.name} 的水印方案无法读取，请重新选择。`);
    const w = newWizard(false);
    w.name = editor.name.trim();
    w.folder_a = aFolder; w.folder_b = editor.folder_b.trim(); w.output_dir = b.output_dir.trim();
    w.source_group_count = 2; w.scanA = a; w.scanB = await scan(w.folder_b, true);
    const kernelGroups = w.scanB.kernel_groups;
    if (Array.isArray(kernelGroups) && kernelGroups.some(group => group.length > 1)) {
      const byPath = new Map(w.scanB.items.map(item => [materialPathKey(materialItemPath(item, "b", w)), item]));
      const seen = new Set();
      const kernels = kernelGroups.map((group, index) => {
        if (!Array.isArray(group) || !group.length || group.length >= SOURCE_KEYS.length) throw new Error(`${editor.name} 的第 ${index + 1} 个内核片段清单无效。`);
        const clips = group.map(path => {
          const key = materialPathKey(path);
          const clip = byPath.get(key);
          if (!clip || seen.has(key) || !Number.isFinite(Number(clip.duration)) || Number(clip.duration) <= 0) {
            throw new Error(`${editor.name} 的第 ${index + 1} 个内核素材不完整，请检查文件后重试。`);
          }
          seen.add(key);
          return clip;
        });
        return {...clips[0], duration: clips.reduce((total, clip) => total + Number(clip.duration), 0)};
      });
      if (seen.size !== byPath.size) throw new Error(`${editor.name} 的内核片段清单与扫描文件不一致。`);
      w.scanB = {...w.scanB, count: kernels.length, items: kernels};
      w.kernel_groups = true;
    }
    w.starion_auto_ui = JSON.parse(JSON.stringify(state.wizard.starion_auto_ui));
    if (!w.scanB.items.length) {
      const selectedCloud = cloudMaterials && new Set(cloudMaterials.map(item=>materialPathKey(item.path)));
      for (const item of a.items) if (!selectedCloud || selectedCloud.has(materialPathKey(materialItemPath(item,'a',w)))) { const aPath=materialItemPath(item,'a',w), sourceIdentity=cloudIdentities.get(materialPathKey(aPath)); skips.push({aPath,aName:item.file_name||item.name,editor:editor.name.trim(),reason:'empty_folder',count:1,...(sourceIdentity?{sourceIdentity}:{})}); }
      prepared.push({...editor,count:0,wizard:w,status:'skipped',error:'内核文件夹为空，已跳过'}); continue;
    }
    if (cloudMaterials) { w.materialSelections.a = cloudMaterials.map(item=>item.path); w.cloud_materials = cloudMaterials; w.cloud_connection_key = cloudKey; w.cloud_session_generation = cloudGeneration; }
    w.priority_preset = "ab_unique_tail_random";
    w.watermarks = preset ? cloneWatermarkLayers(preset.layers) : defaultBatchWatermarks();
    let signatures = w.watermarks.filter(layer=>watermarkSemanticRole(layer) === "editor_initials");
    if (signatures.some(layer=>layer.type !== "text")) throw new Error(`${editor.name} 的署名图层不是文字，请先调整水印方案。`);
    if (!signatures.length) { const layer = batchSignatureLayer(preset); w.watermarks.push(layer); signatures = [layer]; }
    signatures.forEach(layer=>{ layer.text = editor.name.trim(); layer.enabled = true; layer.segment_scope = "all"; });
    if (w.watermarks.length > 12 || w.watermarks.some(layer=>layer.enabled && ["image","animated","video"].includes(layer.type) && (!Number(layer.asset_id) || !state.watermarkAssets.some(asset=>Number(asset.id)===Number(layer.asset_id) && asset.available !== false)))) throw new Error(`${editor.name} 的水印素材缺失或图层超过 12 个，请检查方案。`);
    const count = theoreticalCombinationCount(w);
    if (!Number.isSafeInteger(count) || count < 1 || count > 100000) throw new Error(`${editor.name} 的组合数量超出可创建范围（最多 100000 条）。`);
    w.target_count = count; w.first_batch_count = count;
    w.preview = buildThreePartPreview(w);
    if (w.preview.planned.length !== count || workflowLogic.analyzeDuplicates(w.preview.planned, w.priority_preset).duplicateCount) throw new Error(`${editor.name} 的组合清单不完整，请检查素材。`);
    const ranks = new Map(w.scanB.items.map((item, index) => [materialPathKey(materialItemPath(item, 'b', w)), index]));
    const rowsByA = new Map();
    for (const row of w.preview.planned) {
      const key = materialPathKey(row.a_path);
      if (!rowsByA.has(key)) rowsByA.set(key, []);
      rowsByA.get(key).push(row);
    }
    const selected = [], selectionNotes = [];
    let selectionNoteCount = 0;
    for (const [key, rows] of rowsByA) {
      rows.sort((left, right) => ranks.get(materialPathKey(left.b_path)) - ranks.get(materialPathKey(right.b_path)));
      let accepted = 0, overLimit = 0;
      for (const row of rows) {
        const duration = previewDurationStatus(row, 300);
        if (!duration.known) throw new Error(`${editor.name} 的素材时长无法确认，请检查素材后重试。`);
        const rank = ranks.get(materialPathKey(row.b_path)) + 1;
        if (duration.exceeded || rank > 5) {
          selectionNoteCount++;
          if (selectionNotes.length < 50) selectionNotes.push({rank, seconds:duration.seconds, aName:row.a_name, bName:row.b_name, skipped:duration.exceeded});
        }
        if (duration.exceeded) {
          overLimit++;
          continue;
        }
        selected.push({...row, sequence:selected.length + 1});
        if (++accepted === 5) break;
      }
      if (overLimit) {
        const { a_path, a_name } = rows[0];
        const sourceIdentity = cloudIdentities.get(key);
        skips.push({aPath:a_path,aName:a_name,editor:editor.name.trim(),reason:'over_limit',count:overLimit,...(sourceIdentity?{sourceIdentity}:{})});
      }
    }
    w.preview.planned = selected;
    const eligible=w.preview.planned.length;
    w.preview.preview=w.preview.planned;w.preview.target_count=eligible;w.preview.first_batch_count=eligible;
    w.target_count=eligible;w.first_batch_count=eligible;
    prepared.push({...editor, count:eligible, wizard:w, status:eligible?'waiting':'skipped', error:eligible?'':'所有组合超过5分钟，已跳过', selectionNotes, selectionNoteCount});
  }
  b.editors = prepared; b.prepared = true; b.auto_summary = auto; b.skipRows=skips; b.skipBatchId=crypto.randomUUID(); b.skipSaved=false;
  delete b.settings;
  try { saveBatchEditor(); } catch { b.prepared=false; throw new Error("无法保存批量创建记录，未创建任何计划；请检查浏览器存储空间。"); }
  renderBatchEditor();
}

async function submitBatchEditor() {
  const b = state.batchEditor;
  if (batchWorking) return;
  batchWorking = true;
  try {
  if (!b.skipSaved && b.skipRows?.length) await cBridgeApi('/api/test-dashboard/skips',{method:'POST',body:{batchId:b.skipBatchId,rows:b.skipRows}});
  b.skipSaved=true; saveBatchEditor();
  for (const editor of b.editors) {
    if (editor.status === "done" || editor.status === "skipped") continue;
    state.wizard = editor.wizard;
    try {
      if (editor.wizard.cloud_materials) await assertCloudConnection(editor.wizard.cloud_connection_key, editor.wizard.cloud_session_generation);
      if (!editor.wizard.creation_result_pending) {
        const sequence = await cBridgeApi("/api/cbridge/workflow/sequence-state");
        if (sequence.sequence_allocation !== "batch" || !Number.isInteger(sequence.next_start_sequence) || sequence.next_start_sequence < 1) throw new Error("无法读取最新成片序号，请连接计划服务后重试。");
        editor.wizard.start_sequence = sequence.next_start_sequence;
      }
      editor.status = "working"; editor.error = "";
      saveBatchEditor(); renderBatchEditor();
      const plan = await createPlan(true);
      editor.status = "done"; editor.plan_id = Number(plan.id); editor.error = "";
      saveBatchEditor();
      rememberStarionAutoChoice(editor.wizard);
    } catch (error) {
      editor.status = "error"; editor.error = error.message || "创建失败，请重试。";
      try { saveBatchEditor(); } catch {}
      renderBatchEditor();
      return;
    }
    renderBatchEditor();
  }
  } finally { batchWorking = false; }
}

async function createPlan(batch = false, submittedAt = Date.now()) {
  requireResource("plans");
  if (state.busy) return;
  state.busy = true;
  try {
    const w = state.wizard;
    const starionAuto = starionAutoPayload(w);
    // Recent folders may include hidden groups. A plan submits only its visible,
    // enabled groups; remembering a folder must not add it to this plan.
    const sourceGroups = sourceGroupPayload(w);
    const activeSourceKeys = new Set(sourceGroups.map(group => group.key));
    const sourceFolders = Object.fromEntries(SOURCE_KEYS.map(key => ["folder_"+key, activeSourceKeys.has(key) ? w["folder_"+key] : ""]));
    const selectedMaterials = Object.fromEntries(sourceGroups.map(group => [group.key, group.selected_materials]));
    const firstBatchRows = currentBatchPreviewRows(w);
    const solo = macSoloWizard();
    const durations = firstBatchRows.map(row => previewDurationStatus(row, batch ? 300 : MAX_EXPORT_DURATION_SECONDS));
    if (solo && (!firstBatchRows.length || durations.some(status => !status.known))) {
      throw new Error(firstBatchRows.length ? "本批仍有素材时长待确认，请重新读取时长。" : "本批暂无组合，请返回「生成范围」设置首批生成数量。");
    }
    const duplicates = workflowLogic.analyzeDuplicates(firstBatchRows, w.priority_preset);
    if (duplicates.duplicateCount) throw new Error(`本批有 ${duplicates.duplicateCount} 条重复组合，请先替换${solo ? "或删除" : "、删除或一键去重"}。`);
    const overlong = durations.findIndex(status => status.exceeded);
    if (overlong >= 0) throw new Error(`本批第 ${overlong + 1} 条超过 ${batch?'5分钟（300 秒）':'4分59秒（299 秒）'}，请替换素材后再生成。`);
    const activeEdges = sourceEdges(w).map(([edge])=>edge);
    const hasTransition = activeEdges.some((edge) => w.transitions[edge]?.type !== "none");
    const combinationOverrides = (w.preview?.planned || w.preview?.preview || [])
      .map((item, index) => ({
        sequence: index + 1,
        ...Object.fromEntries(SOURCE_KEYS.map(key => [key+"_path", activeSourceKeys.has(key) ? item[key+"_path"] || "" : ""])),
      }));
    if (!combinationOverrides.length) throw new Error("当前没有可创建的组合，请返回上一步重新确认。");
    let pushForCreate = starionAuto;
    if (solo && starionAuto.enabled) {
      const status = await cBridgeApi("/api/starion/background/status", { timeoutMs: 4000, cache: "no-store" }).catch(() => null);
      // Offline demo plans use the real local exporter without registering a push job.
      pushForCreate = status?.ready && status.connection_key
        ? { ...starionAuto, connection_key: status.connection_key }
        : { enabled: false };
    }
    const simulatedPush = solo && starionAuto.enabled && !pushForCreate.enabled;
    const finalTargetCount = combinationOverrides.length;
    const finalFirstBatchCount = Math.max(0, Math.min(finalTargetCount, Number(w.first_batch_count) || 0));
    // Every newly created plan uses the one-pass exporter, including a plain
    // A+B plan. Besides keeping the fastest concat path available, this also
    // guarantees that every plan is registered with the bridge and therefore
    // always has its own Pause / Resume control on the plan page.
    const previewRender = macLocal ? undefined : await ensureWizardPreviewRender();
    const directExport = true;
    let plan;
    if (directExport) {
      const health = await cBridgeApi("/health",{diagnosticPhase:"create.preflight",diagnosticRequestId:w.creation_request_id});
      if (batch && !health.batch_cs_naming_v1) throw new Error("当前后台尚未更新成片命名功能，请退出 AutoCut 后重新打开，已填写的内容会保留。");
      if (!macLocal && w.watermarks.some(layer => layer.enabled) && !health.preview_render_v1) throw new Error("当前辅助模块无法按页面预览导出图层，请完全退出旧版并重新运行 Start-AutoCut.bat。");
      if (!health.ok || !health.single_pass_export) {
        throw new Error("一次成片模块没有正常启动，请重新运行 Start-AutoCut.bat。");
      }
      if(!health.creation_response_recovery)throw new Error("当前页面未连接本版计划服务，请从当前安装目录重新打开；草稿已保留。");
      if(!health.response_diagnostics_v2)throw new Error("当前页面未连接本版计划服务，请从当前安装目录重新打开；草稿已保留。");
      if (sourceGroups.length>4 && Number(health.max_source_groups || 0)<sourceGroups.length) throw new Error(`当前辅助模块不支持 ${sourceGroups.length} 个素材组，请退出旧版后重新启动新版。`);
      if (activeSourceKeys.has("d") && !health.material_group_d) {
        throw new Error("当前运行的是旧版辅助模块，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (hasTransition && !health.independent_transitions) {
        throw new Error("当前辅助模块不支持独立转场，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (combinationOverrides.length && !health.editable_first_batch) {
        throw new Error("当前辅助模块不支持首批素材替换，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (combinationOverrides.length && !health.verified_preview_overrides) {
        throw new Error("当前辅助模块无法校验素材替换结果，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (combinationOverrides.length > Number(w.first_batch_count || 0) && !health.full_plan_overrides) {
        throw new Error("当前辅助模块无法保存完整计划顺序，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (w.priority_preset === "ab_unique_tail_random" && !health.ab_unique_random_tail) {
        throw new Error("当前辅助模块不支持 A+B 配对不重复模式，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (!health.material_pool_filtering) {
        throw new Error("当前辅助模块不支持素材预选，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if ((w.watermarks || []).some((layer) => Number(layer.font_size || 0) < 8) && !health.watermark_font_size_min_1) {
        throw new Error("当前运行的是旧版辅助模块，无法导出小于 8 的水印字号，请完全退出旧版后重新运行 Start-AutoCut.bat。");
      }
      if (!health.final_manifest_validation) {
        throw new Error("请关闭旧版并使用 0.2 版 Start-AutoCut.bat 启动，以保存替换和删除后的最终组合。");
      }
      if (!health.batch_scoped_generation) {
        throw new Error("请使用 0.4 版 Start-AutoCut.bat 启动，再按本批数量生成和分配成片编号。");
      }
      const previouslyPending = Boolean(w.creation_result_pending);
      w.creation_result_pending = true;
      if (batch) {
        try { saveBatchEditor(); } catch { w.creation_result_pending = previouslyPending; throw new Error("无法保存创建回执，未提交此计划。"); }
      } else if (macSoloWizard()) {
        soloDraftStorage.tracked = true;
        try { await saveSoloDraft(w); }
        catch { w.creation_result_pending = previouslyPending; throw new Error("无法保存创建回执，未提交此计划。"); }
      }
      try {
      plan = await cBridgeApi("/api/cbridge/direct/plans", {
        method: "POST",
        diagnosticPhase:"create.submit",
        body: {
          starion_auto: pushForCreate,
          ...(solo && starionAuto.enabled ? { starion_requested: { category_path: starionAuto.category_path, video_type: starionAuto.video_type } } : {}),
          ...(macLocal && !batch ? {
            editor_mode: "solo",
            editor_initials: String(w.editor_initials || "").trim(),
            ...(Number.isSafeInteger(w.solo_plan_started_ms) ? { plan_setup_duration_ms: Math.max(0, submittedAt - w.solo_plan_started_ms) } : {}),
          } : {}),
          ...(batch ? { test_system: 'ab-test-v1', batch_naming: 'cs-v1', ...(w.kernel_groups ? {kernel_groups:true} : {}) } : {}),
          ...(w.cloud_materials ? {cloud_materials:w.cloud_materials, cloud_connection_key:w.cloud_connection_key, cloud_session_generation:w.cloud_session_generation} : {}),
          preview_render: previewRender,
          source_groups: sourceGroups,
          material_mode: w.material_mode || "original",
          creation_request_id: w.creation_request_id,
          name: w.name,
          start_sequence: Number(w.start_sequence),
          notes: w.notes,
          ...sourceFolders,
          selected_materials: selectedMaterials,
          target_count: finalTargetCount,
          first_batch_count: finalFirstBatchCount,
          priority_preset: w.priority_preset,
          fixed_groups: w.priority_preset === "custom_fixed" ? (w.fixed_groups || ["a"]) : [],
          theoretical_count: theoreticalCombinationCount(w),
          available_count: availableCombinationCount(w),
          combination_overrides: combinationOverrides,
          excluded_combinations: [],
          transition_type: w.transition_type,
          transition_duration: w.transition_duration,
          transitions: w.transitions,
          watermarks: w.watermarks,
          resolution: w.resolution,
          output_format: w.output_format,
          output_dir: w.output_dir,
          music: hasSelectedMusic() ? musicPayload() : {},
        },
      });
      if(!Number.isInteger(Number(plan?.id))||Number(plan.id)<1)throw requestFailure("/api/cbridge/direct/plans","POST",{body:{creation_request_id:w.creation_request_id}},"创建结果暂未确认，正在核对这条计划。",null,"RESPONSE_SHAPE_INVALID");
      } catch(error) {
        if (!error.requestUncertain) {
          w.creation_result_pending = previouslyPending;
          if (solo && state.wizard === w && /^导出编号 \d+ 已被其他批次使用/.test(error.message)) {
            w.step = 1;
            renderWizard();
            setSoloStartSequenceError(error.message.replace(/\d+/g, formatExportSequence));
            return;
          }
          throw error;
        }
        let receipt;
        try { receipt=await cBridgeApi("/api/cbridge/direct/creation-requests/"+encodeURIComponent(w.creation_request_id),{timeoutMs:8000,diagnosticPhase:"create.receipt",diagnosticRequestId:w.creation_request_id}); } catch {}
        if(receipt?.request_id===w.creation_request_id&&receipt.state==="ready"&&Number(receipt.plan_id)>0&&Number(receipt.result?.id)===Number(receipt.plan_id))plan=receipt.result;
        else throw new Error(receipt?.state==="not_found" ? "这次创建尚未完成，草稿已保留，请点击同一按钮重试。" : "这条计划的创建结果暂未确认，草稿已保留；请稍后重试本条计划，避免重复新建。");
      }
    } else {
      plan = await api("/api/plans", {
        method: "POST",
        body: {
          starion_auto: pushForCreate,
          ...(macLocal && !batch ? { editor_mode: "solo" } : {}),
          name: w.name,
          start_sequence: Number(w.start_sequence),
          notes: w.notes,
          folder_a: w.folder_a,
          folder_b: w.folder_b,
          target_count: w.target_count,
          first_batch_count: w.first_batch_count,
          priority_preset: w.priority_preset,
          transition_type: w.transition_type,
          transition_duration: w.transition_duration,
          watermarks: w.watermarks,
          resolution: w.resolution,
          output_format: w.output_format,
          output_dir: w.output_dir,
        },
      });
    }
    if (batch) return plan;
    toast(
      simulatedPush
        ? "计划已创建，首批已加入任务队列。星策推送为模拟。"
        : solo ? "计划已创建，首批已加入任务队列。"
        : activeSourceKeys.has("d")
        ? "四段一次成片计划已创建，不会生成任何中间视频。"
        : activeSourceKeys.has("c")
        ? "三段一次成片计划已创建，不会再生成 B+C 中间视频。"
        : hasSelectedMusic()
          ? "一次成片计划已创建，剪映 BGM 将在最终导出时直接混入。"
          : "剪辑计划已创建，首批组合已加入生成队列。",
      "success",
    );
    rememberStarionAutoChoice(w);
    if (macSoloWizard()) {
      await writeSoloDraft(null).catch(() => {});
      soloDraftStorage.tracked = false;
    }
    state.wizard = newWizard();
    state.planId = plan.id;
    localStorage.setItem("autocut.planId", String(plan.id));
    if (solo) {
      macDemoSessions.queue ||= crypto.randomUUID();
      macQueueFilter = "all";
      macQueueQuery = "";
      await navigate("queue");
      window.scrollTo(0, 0);
      return;
    }
    state.view = "plans";
    try {
      await reloadPlans();
      await loadPlanView();
    } catch {
      toast("计划已创建，但计划详情暂未刷新；请点击刷新查看，不需要重复创建。", "error", 5200);
    }
  } finally {
    state.busy = false;
    if (!batch) void saveSoloDraft().catch(() => {});
  }
}

function plansNewestFirst(plans) {
  return [...plans].sort((a, b) =>
    (Date.parse(b.created_at || "") || 0) - (Date.parse(a.created_at || "") || 0)
    || Number(b.id) - Number(a.id));
}

async function reloadPlans(background = false) {
  if (!await loadBootstrapResource("plans", background)) throw new Error(state.resourceStatus.plans.error);
  await refreshSequenceState();
}

async function refreshSequenceState() {
  try {
    const sequence = await cBridgeApi("/api/cbridge/workflow/sequence-state");
    if (sequence.sequence_allocation !== "batch" || !Number.isInteger(sequence.next_start_sequence) || sequence.next_start_sequence < 1) throw new Error("编号状态暂时无法读取，请重试。");
    state.workflowPreferences = {...state.workflowPreferences, ...sequence};
  } catch (error) {
    // Keep the last known value; the enqueue transaction verifies it again.
    toast("最新成片编号暂未读取，生成前会再次核对。", "error", 4500);
  }
}

let planViewRequest = 0;
async function loadPlanView(silent = false) {
  const request = ++planViewRequest;
  const planId = state.planId;
  const selectedBatchId = macLocal ? macPlanBatchId : 0;
  const current = () => request === planViewRequest && state.view === "plans" && state.planId === planId;
  setPage(macLocal ? "计划详情" : "剪辑计划", macLocal ? (macDemoSessions.queue ? "模拟数据" : "") : "跨天持续生成，不重复、不遗漏");
  if (!state.planId && state.resourceStatus.plans?.phase !== "ready") {
    main('<div class="loading-card">计划清单待恢复，请点击上方重试。其他功能仍可使用，当前新建草稿会保留。</div>');
    return;
  }
  if (!state.planId) {
    main(`<div class="empty-state"><div><h2>还没有剪辑计划</h2><p>创建第一条计划后，系统会生成完整的组合覆盖台账。</p><button class="button primary large" data-action="go-new">新建剪辑计划</button></div></div>`);
    return;
  }
  if (!silent) main('<div class="loading-card">正在读取剪辑计划…</div>');
  let plan, matrix, batchDetail;
  try {
    [plan, matrix, batchDetail] = await Promise.all([
      api(`/api/plans/${planId}`,{diagnosticPhase:"plans.detail"}),
      api(`/api/plans/${planId}/matrix`,{diagnosticPhase:"plans.matrix"}),
      macLocal ? readMacPlanBatch(planId, selectedBatchId) : null,
    ]);
  } catch (error) {
    if (current()) {
      state.resourceStatus.plans = { ...state.resourceStatus.plans, phase: "failed", error: error.message, detailError: true };
      renderRecoveryStatus();
    }
    throw error;
  }
  if (!current()) return;
  let cPlanMeta = null;
  try {
    const cMeta = await cBridgeApi(`/api/cbridge/plans/${plan.id}`);
    cPlanMeta = cMeta.enabled ? cMeta.link : null;
  } catch {
    // The original A+B experience remains available if the optional bridge is offline.
  }
  if (!current()) return;
  if (state.resourceStatus.plans?.detailError) {
    state.resourceStatus.plans = { phase: "ready", error: "", loaded: true };
    renderRecoveryStatus();
  }
  if (state.plan?.id !== plan.id || (macLocal && macPlanBatch?.batch?.id !== batchDetail?.batch?.id)) {
    state.planDurationPage = 0;
    macSelectedBatchComboId = null;
    if (macLocal) {
      state.matrixFilter = "all";
      state.bulkSelectMode = false;
      state.bulkSelectedComboIds.clear();
    }
  }
  state.plan = plan;
  state.matrix = matrix;
  state.cPlanMeta = cPlanMeta;
  if (macLocal) macPlanBatch = batchDetail;
  const eligibleIds = new Set(matrix.combinations.filter(bulkPublishEligible).map(combo => combo.id));
  state.bulkSelectedComboIds = new Set(
    [...state.bulkSelectedComboIds].filter((id) => eligibleIds.has(id)),
  );
  if (state.selectedCombo && state.selectedCombo.plan_id !== plan.id) state.selectedCombo = null;
  if (macLocal && silent && document.querySelector(".mac-plan-screen .solo-catalog-picker[open]")) return;
  renderPlanDashboard(silent);
}

function planDurationLimit() { return state.cPlanMeta?.batch_naming === 'cs-v1' ? 300 : MAX_EXPORT_DURATION_SECONDS; }
function planDurationInfo(combo, pools) {
  const source = combo.direct_meta || combo;
  const segments = Array.isArray(source.segments) && source.segments.length ? source.segments
    : SOURCE_KEYS.filter(key => source[key + "_path"]).map(key => ({ duration: source[key + "_duration"] }));
  let durations = segments.map(item => Number(item.duration));
  if (!durations.length) {
    const a = pools?.a || new Map((state.matrix?.a_items || []).map(item => [item.id, item]));
    const b = pools?.b || new Map((state.matrix?.b_items || []).map(item => [item.id, item]));
    durations = [a.get(combo.a_material_id ?? combo.a_id)?.duration, b.get(combo.b_material_id ?? combo.b_id)?.duration].map(Number);
  }
  const known = durations.length >= 2 && durations.every(value => Number.isFinite(value) && value > 0);
  const seconds = known ? durations.reduce((sum, value) => sum + value, 0) : 0;
  return { known, seconds, exceeded: known && seconds > planDurationLimit() };
}

function planDurationEntries() {
  const pools = {
    a: new Map((state.matrix?.a_items || []).map(item => [item.id, item])),
    b: new Map((state.matrix?.b_items || []).map(item => [item.id, item])),
  };
  return (state.matrix?.combinations || []).filter(combo => combo.included_in_target && combo.generation_status !== "generated")
    .map(combo => ({ combo, ...planDurationInfo(combo, pools) }));
}

function renderPlanDurationWarnings() {
  const entries = planDurationEntries(), blocked = entries.filter(row => row.exceeded), unknown = entries.filter(row => !row.known).length;
  const available = entries.filter(row => ["pending", "failed"].includes(row.combo.generation_status) && row.known && !row.exceeded).length;
  const pageSize = 6, pages = Math.max(1, Math.ceil(blocked.length / pageSize));
  state.planDurationPage = Math.max(0, Math.min(Number(state.planDurationPage) || 0, pages - 1));
  const page = blocked.slice(state.planDurationPage * pageSize, (state.planDurationPage + 1) * pageSize);
  return `<section class="card plan-duration-warning ${blocked.length ? "has-blocked" : ""}" aria-label="超时组合检查">
    <div class="plan-duration-heading"><strong>${blocked.length ? `超时组合 ${blocked.length} 条` : "后续组合时长检查"}</strong><span>最长 ${planDurationLimit() === 300 ? '5分钟' : '4分59秒'}</span></div>
    <p>当前可生成 ${available} 条。${blocked.length ? `以下组合超过 ${planDurationLimit()} 秒，禁止生成。` : unknown ? "部分组合时长尚未确认，生成前仍会校验。" : entries.length ? `剩余组合均在 ${planDurationLimit()} 秒内。` : "本计划已无待生成组合。"}</p>
    ${page.length ? `<div class="plan-duration-list">${page.map(({combo, seconds}) => {
      const names = SOURCE_KEYS.map(key => combo[key + "_name"]).filter(Boolean).join(" + ");
      return `<div class="plan-duration-row"><div><strong>计划第 ${Number(combo.plan_sequence || combo.sequence_no || combo.sequence)} 条 · ${escapeHtml(combo.label || "")}</strong><small title="${escapeAttr(names)}">${escapeHtml(names)}</small></div><span>${formatDetailedDuration(seconds)}</span><button class="button ghost small-button" data-action="select-combo" data-combo-id="${combo.id}">查看</button></div>`;
    }).join("")}</div>` : ""}
    ${pages > 1 ? `<div class="plan-duration-paging"><button class="button ghost small-button" data-action="plan-duration-page" data-delta="-1" ${state.planDurationPage === 0 ? "disabled" : ""}>上一页</button><span>${state.planDurationPage + 1} / ${pages}</span><button class="button ghost small-button" data-action="plan-duration-page" data-delta="1" ${state.planDurationPage + 1 === pages ? "disabled" : ""}>下一页</button></div>` : ""}
  </section>`;
}

const MAC_PUSH_FILTERS = [
  ["all", "全部计划"], ["active", "推送中"], ["paused", "已暂停"], ["done", "已完成"], ["failed", "失败"],
];
const MAC_PUSH_VIDEO_FILTERS = [["all", "全部"], ["active", "推送中"], ["done", "推送成功"]];
const MAC_PUSH_FAILED_VIDEO_STATES = new Set(["failed", "missing", "needs_attention", "unknown", "cancelled"]);
const MAC_PUSH_DESTINATION = "https://starion.xmzoda.com/micro/creative-resource/films";
const macPushUnavailablePosters = new Map();
const macPushView = { filter: "active", query: "", plans: [], planId: null, detail: null, videoFilter: "all", request: 0, busy: false };

function macPushCounts(plan) {
  const stats = plan.source_push_stats ?? plan.stats ?? {};
  const total = Math.max(Number(plan.source_generated_count) || 0, Number(stats.total) || 0);
  const done = Math.min(total, Number(stats.done) || 0);
  const failed = Math.min(total - done, (Number(stats.failed) || 0) + (Number(stats.unknown) || 0));
  return { total, done, failed, remaining: total - done - failed, active: Number(stats.active) || 0 };
}

function macPushStatus(plan) {
  const { total, done, failed, active } = macPushCounts(plan);
  if (total && done === total) return "done";
  if (plan.paused) return "paused";
  if (!active && (failed || plan.auto_push?.state === "attention")) return "failed";
  return "active";
}

function macPushPlanBadge(status) {
  return macPlanBadge(MAC_PUSH_FILTERS.find(([value]) => status === value)[1], status);
}

function renderMacPushProgress(plan, status) {
  const { total, done, failed, remaining } = macPushCounts(plan);
  return `<div class="mac-queue-progress">
    <div><strong>${done + failed} / ${total} 条</strong><span>成功 ${done} · 失败 ${failed} · 剩余 ${remaining}</span></div>
    ${macProgressTrack(done + failed, total, "上传进度", status)}
  </div>`;
}

function renderMacPushRow(plan) {
  const status = macPushStatus(plan);
  const id = escapeAttr(plan.id);
  const product = plan.source_classification?.category_path?.at(-1) || "—";
  return `<div class="mac-push-row" role="row" id="push-plan-${id}">
    <div class="mac-record-name" role="cell"><button type="button" class="mac-plan-name-link" data-action="mac-push-detail" data-id="${id}" title="${escapeAttr(plan.name)}">${escapeHtml(plan.name)}</button></div>
    <div class="mac-record-state" role="cell">${macPushPlanBadge(status)}</div>
    <div class="mac-push-product" role="cell" title="${escapeAttr(product)}">${escapeHtml(product)}</div>
    <div class="mac-push-type" role="cell">${escapeHtml(plan.source_classification?.video_type || "—")}</div>
    <div class="mac-push-count" role="cell">${macPushCounts(plan).total} 条</div>
    <div class="mac-record-progress" role="cell">${renderMacPushProgress(plan, status)}</div>
    ${macRecordPublisherAndDate(plan)}
    <div class="mac-record-actions" role="cell">
      ${status === "active" || status === "paused" ? `<button type="button" class="button ghost" data-action="mac-push-control" data-id="${id}" data-operation="${status === "active" ? "pause" : "resume"}" ${snapshotDisabled()}>${status === "active" ? "暂停" : "继续推送"}</button>` : ""}
      <button type="button" class="button primary mac-row-details" data-action="mac-push-detail" data-id="${id}">查看详情</button>
    </div>
  </div>`;
}

function renderMacPushList() {
  const plans = macPushView.plans.filter(plan => macMatchesOwner("push", plan) && macMatchesDateRange("push", plan.created_at ?? plan.createdAt))
    .map(plan => ({ plan, status: macPushStatus(plan) }));
  const query = macPushView.query.normalize("NFKC").trim().toLowerCase();
  const matches = plans.filter(({ plan }) => !query || plan.name.normalize("NFKC").toLowerCase().includes(query));
  const visible = matches.filter(({ status }) => macPushView.filter === "all" || status === macPushView.filter);
  const counts = items => {
    const result = { all: items.length, active: 0, paused: 0, done: 0, failed: 0 };
    items.forEach(({ status }) => result[status]++);
    return result;
  };
  const totals = counts(plans);
  const matchingCounts = counts(matches);
  const summaryIcons = {
    all: '<span class="push-stat-icon" aria-hidden="true"><span class="push-stack-icon"></span></span>',
    done: '<span class="push-stat-icon tint-2" aria-hidden="true"><span class="push-check-icon"></span></span>',
    failed: '<span class="push-stat-icon mac-push-stat-failed" aria-hidden="true"><svg class="ui-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="10.5"/><path d="m9 9 6 6m0-6-6 6"/></svg></span>',
  };
  main(`<div class="mac-workspace mac-queue-screen mac-push-screen">
    <div class="mac-push-summary">${MAC_PUSH_FILTERS.filter(([key]) => Object.hasOwn(summaryIcons, key)).map(([key,label]) =>
      `<button type="button" class="mac-list-panel mac-push-stat" aria-pressed="${macPushView.filter === key}" data-action="mac-push-filter" data-filter="${key}">
        ${summaryIcons[key]}<span class="mac-push-stat-label">${label}</span><strong>${totals[key]}</strong>
      </button>`).join("")}</div>
    <div class="mac-queue-overview">${macPlanListSearch("push", "macPushSearch", macPushView.query, macPushView.plans)}<div class="mac-mgmt-actions">${renderMacOwnerMine("push")}${macDemoToggle("push")}</div></div>
    <section class="mac-list-panel" aria-label="星策推送列表">
      <div class="mac-queue-table-controls">
        ${macPlanFilters(MAC_PUSH_FILTERS.map(([key,label]) => [key,label,matchingCounts[key]]), macPushView.filter, "mac-push-filter", "filter", "推送状态")}
      </div>
      <div class="mac-records" role="table" aria-label="推送计划">
        <div class="mac-record-head mac-push-row" role="row">${["计划名称","状态","产品名称","视频类型","视频数量","上传进度","发布者","创建时间","操作"].map(label => `<span role="columnheader">${label}</span>`).join("")}</div>
        ${visible.map(({ plan }) => renderMacPushRow(plan)).join("") || '<p class="mac-list-empty">当前筛选下没有推送计划</p>'}
      </div>
    </section>
  </div>`);
}

function macPushVideoStatus(file) {
  if (file.state === "done") return "done";
  return MAC_PUSH_FAILED_VIDEO_STATES.has(file.state) ? "failed" : "active";
}

function renderMacPushVideo(file, status) {
  const label = { active: "推送中", done: "推送成功", failed: "推送失败" }[status];
  const poster = status !== "active" && file.poster_url?.startsWith("./examples/") &&
    (macPushUnavailablePosters.get(file.poster_url) || 0) <= Date.now() ? file.poster_url : "";
  return `<article class="mac-push-video" id="push-video-${escapeAttr(file.id)}">
    <div class="mac-push-cover">
      <svg class="mac-push-cover-placeholder" viewBox="0 0 96 92" aria-hidden="true">
        <rect x="21" y="2" width="74" height="68" rx="8" fill="var(--push-placeholder-back)"/>
        <rect x="2" y="10" width="74" height="68" rx="8" fill="var(--push-placeholder-middle)"/>
        <rect x="14" y="22" width="74" height="68" rx="8" fill="var(--surface-1)"/>
        <path d="M23 33h4v5h-4zm0 13h4v5h-4zm0 13h4v5h-4zm0 13h4v5h-4zm52-39h4v5h-4zm0 13h4v5h-4zm0 13h4v5h-4zm0 13h4v5h-4zM38 69V43a2.5 2.5 0 0 1 3.8-2.1l21 13a2.5 2.5 0 0 1 0 4.2l-21 13A2.5 2.5 0 0 1 38 69z" fill="var(--push-placeholder-symbol)"/>
      </svg>
      ${poster ? `<img src="${escapeAttr(poster)}" loading="lazy" decoding="async" alt="">` : ""}
      ${macPlanBadge(label, status)}
      ${file.preview_url ? `<a class="push-clip-play" href="${escapeAttr(file.preview_url)}" target="_blank" rel="noopener" aria-label="播放 ${escapeAttr(file.name)}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></a>` : ""}
    </div>
    <h3 title="${escapeAttr(file.name)}">${escapeHtml(file.name)}</h3>
  </article>`;
}

document.addEventListener("error", event => {
  const poster = event.target;
  if (!poster.matches?.(".mac-push-cover img")) return;
  macPushUnavailablePosters.set(poster.getAttribute("src"), Date.now() + 15000);
  poster.remove();
}, true);

function renderMacPushDetail() {
  const plan = macPushView.detail;
  const sources = (plan?.files || []).filter(file => file.source_combination_id != null);
  const represented = new Set(sources.map(file => file.source_combination_id));
  const missing = (plan?.source_issues?.items || []).filter(item => !represented.has(item.combination_id))
    .map(item => ({ id: `missing-${item.combination_id}`, name: item.name, state: "missing" }));
  const videos = [...sources, ...missing].map(file => ({ file, status: macPushVideoStatus(file) }));
  const counts = { all: videos.length, active: 0, done: 0, failed: 0 };
  videos.forEach(({ status }) => counts[status]++);
  const filter = macPushView.videoFilter;
  const visible = filter === "all" ? videos : videos.filter(video => video.status === filter);
  main(`<div class="mac-plan-screen mac-push-screen">
    <div class="mac-plan-nav">
      <button type="button" class="button ghost mac-back-button" data-action="mac-push-back"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>返回列表</button>
      <a href="${MAC_PUSH_DESTINATION}" class="button primary mac-push-destination" target="_blank" rel="noopener noreferrer">跳转星策成片</a>
    </div>
    <div class="mac-push-detail-title">
      <h2 class="mac-push-detail-heading">${escapeHtml(plan.name)}</h2>
      ${macPushPlanBadge(macPushStatus(plan))}
    </div>
    ${macPlanFilters(MAC_PUSH_VIDEO_FILTERS.map(([key, label]) => [key, label, counts[key]]), filter, "mac-push-video-filter", "filter", "视频推送状态")}
    ${visible.length ? `<div class="mac-push-video-grid">${visible.map(({ file, status }) => renderMacPushVideo(file, status)).join("")}</div>` : '<p class="mac-list-empty">当前筛选下没有视频</p>'}
  </div>`);
}

async function renderMacPush(background = false) {
  const request = ++macPushView.request;
  const id = macPushView.planId;
  setPage("星策推送", macDemoSessions.push && id ? "模拟数据" : "");
  if (!background && id && macPushView.detail?.id !== id) main('<div class="loading-card">正在读取成片…</div>');
  const current = () => state.view === "push" && request === macPushView.request && id === macPushView.planId;
  try {
    const result = await api(id ? `/api/starion/push/plans/${encodeURIComponent(id)}` : "/api/starion/push/plans", { cache: "no-store" });
    if (!current()) return;
    if (id) {
      macPushView.detail = result.plan;
      renderMacPushDetail();
    } else {
      macPushView.plans = result.plans.filter(plan => plan.source_plan_id != null && Number(plan.source_generated_count) > 0);
      renderMacPushList();
    }
  } catch {
    if (current() && !background) main(`<div class="mac-list-panel mac-list-empty">${id ? "" : macDemoToggle("push")}暂时无法读取推送记录。<button class="button ghost" data-action="${id ? "mac-push-back" : "mac-push-reload"}">${id ? "返回列表" : "重试"}</button></div>`);
  }
}

function macPlanDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const values = Object.fromEntries(new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map(part => [part.type, part.value]));
  return `${values.year}/${values.month}/${values.day} ${values.hour}:${values.minute}`;
}

function macRecordPublisherAndDate(record) {
  const publisher = escapeHtml(record.publisher?.name || "—");
  const date = macPlanDate(record.created_at ?? record.createdAt);
  return `<div class="mac-record-publisher" role="cell" aria-label="发布者 ${escapeAttr(record.publisher?.name || "—")}" data-label="发布者">${publisher}</div>
    <div class="mac-record-date" role="cell" aria-label="创建时间 ${date}" data-label="创建时间">${date}</div>`;
}

function macPlanBadge(label, tone = "") {
  return `<span class="mac-plan-badge ${tone}" data-status-tone="${tone}">${escapeHtml(label)}</span>`;
}

function macProgressTrack(value, total, name, tone) {
  const percent = total > 0 ? Math.min(100, Math.round(value * 100 / total)) : 0;
  return `<div class="mac-progress-track" data-status-tone="${tone}" role="progressbar" aria-label="${name}" aria-valuenow="${percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${percent}%"></span></div>`;
}

function macPlanListSearch(section, id, query, records) {
  return `<div class="mac-list-search-controls"><div class="mac-queue-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4.5 4.5"/></svg>
        <input type="search" class="input" id="${id}" autocomplete="off" placeholder="搜索计划名称" aria-label="搜索计划名称" value="${escapeAttr(query)}">
      </div>${renderMacOwnerFilter(section, records)}${macDateFilter(section)}</div>`;
}

function macPlanFilters(items, selected, action, attribute, label) {
  return `<div class="mac-list-filters" role="group" aria-label="${label}">${items.map(([key, name, count]) =>
    `<button type="button" data-action="${action}" data-${attribute}="${key}" aria-pressed="${selected === key}">${name}${count === undefined ? "" : `<span>${count}</span>`}</button>`).join("")}</div>`;
}

function macBatchActionButton(batchId, category, { comboId } = {}) {
  const action = { active: ["pause", "暂停"], paused: ["resume", "继续"], failed: ["retry", "重新生成"] }[category];
  if (!batchId || !action) return "";
  const [operation, label] = action;
  return `<button type="button" class="button ghost mac-batch-operation" data-action="mac-batch-control"
    data-batch-id="${batchId}" data-operation="${operation}" ${snapshotDisabled()} ${comboId ? `data-combo-id="${comboId}"` : ""}>${label}</button>`;
}

function renderMacCombinationAction(comboId, combo, status) {
  if (status !== "done") {
    return macBatchActionButton(macPlanBatch?.batch?.id, status, { comboId: status === "failed" ? comboId : undefined });
  }
  if (!combo) return "";
  const preview = window.AutoCutBrowserFolders.previewCombo(combo, isPublicSnapshot());
  return preview
    ? `<a class="button ghost" href="${escapeAttr(preview)}" target="_blank" rel="noopener">预览成片</a>`
    : '<button class="button ghost" disabled title="成片文件保存在本机。">预览成片</button>';
}

let macSelectedBatchComboId = null;
let macPlanBatchId = Number(localStorage.getItem("autocut.macPlanBatchId")) || 0;
let macPlanBatch = null;

const MAC_BATCH_STATUS_LABELS = {
  pending: "待处理", active: "进行中", paused: "已暂停", done: "已生成", failed: "失败",
};

function macBatchStatus(batch, queuePaused = false) {
  const total = Number(batch?.requested_count) || 0;
  const failed = Number(batch?.failed) || 0;
  const processed = (Number(batch?.generated) || 0) + failed;
  let category = "pending";
  if ((total > 0 && processed >= total) || ["done", "completed", "completed_with_errors"].includes(batch?.status)) {
    category = failed ? "failed" : "done";
  } else if (total > 0 && (queuePaused || Number(batch?.batch_paused))) {
    category = "paused";
  } else if (processed > 0 || Number(batch?.running_count) || Number(batch?.retrying)) {
    category = "active";
  }
  return { category, label: MAC_BATCH_STATUS_LABELS[category] };
}

async function readMacPlanBatch(planId, batchId) {
  const [batches, queue] = await Promise.all([
    api("/api/batches", { cache: "no-store" }),
    cBridgeApi("/api/cbridge/direct/status").catch(() => null),
  ]);
  const planBatches = batches.filter(batch => batch.plan_id === planId);
  const selected = planBatches.find(batch => batch.id === batchId) || planBatches[0];
  if (!selected) return { batch: null, items: [], queuePaused: Boolean(queue?.paused) };
  const detail = await api(`/api/batches/${selected.id}`, { cache: "no-store" });
  return { ...detail, queuePaused: Boolean(queue?.paused) };
}

function macBatchCombinations() {
  const combos = new Map((state.matrix?.combinations || []).map(combo => [combo.id, combo]));
  return [...(macPlanBatch?.items || [])]
    .sort((left, right) => (left.item_order ?? 0) - (right.item_order ?? 0))
    .map(item => ({ item, combo: combos.get(item.combination_id) }));
}

function renderMacBatchGrid() {
  const rows = macBatchCombinations();
  const paused = macPlanBatch?.queuePaused || Number(macPlanBatch?.batch?.batch_paused);
  const statusFor = item => item.status === "generated" ? "done"
    : item.status === "failed" ? "failed"
    : paused ? "paused" : item.job_status === "processing" ? "active" : "pending";
  const selected = rows.find(({ item }) => item.combination_id === macSelectedBatchComboId) || rows[0];

  const tiles = rows.map(({ item }, index) => {
    const status = statusFor(item);
    const number = String(index + 1).padStart(2, "0");
    const active = item === selected.item;
    return `<button type="button" class="mac-batch-tile" data-action="mac-select-batch-combo"
      data-combo-id="${item.combination_id}" data-status-tone="${status}"
      aria-pressed="${active}" aria-label="第 ${number} 条，${MAC_BATCH_STATUS_LABELS[status]}">${number}</button>`;
  }).join("");

  return `<section class="mac-list-panel mac-batch-grid-panel" aria-labelledby="macCombinationTitle">
    <div class="mac-panel-top"><div><h2 id="macCombinationTitle">目标组合</h2><p>本次生成 ${macPlanBatch?.batch?.requested_count ?? rows.length} 条</p></div></div>
    ${selected ? `<div class="mac-batch-grid-body">
      <div class="mac-batch-tiles" role="group" aria-label="本批成片">${tiles}</div>
      <div class="matrix-legend" aria-label="成片状态">${Object.entries(MAC_BATCH_STATUS_LABELS).map(([status, label]) =>
        `<span class="legend-item" data-status-tone="${status}"><i class="legend-dot" aria-hidden="true"></i>${label}</span>`).join("")}</div>
      ${renderMacBatchSelection(selected, rows.indexOf(selected) + 1, statusFor(selected.item))}
    </div>` : '<p class="mac-list-empty">本计划还没有生成批次</p>'}
  </section>`;
}

function renderMacBatchSelection({ item, combo }, index, status) {
  const segments = combo?.segments || [];
  const parts = combo?.label ? combo.label.split(/\s*\+\s*/)
    : (segments.length ? segments.map(segment => segment.label || segment.name) : [combo?.a_label, combo?.b_label]).filter(Boolean);
  const number = String(index).padStart(2, "0");
  return `<div class="mac-batch-selection">
    <div class="mac-batch-selected-info" aria-live="polite">
      <strong>第 ${number} 条</strong>
      ${macPlanBadge(MAC_BATCH_STATUS_LABELS[status], status)}
      <div class="mac-batch-selected-parts" aria-label="完整素材组合">${parts.length ? parts.map((part, position) =>
        `<span title="${escapeAttr(segments[position]?.name || part)}">${position ? '<span class="mac-batch-plus" aria-hidden="true">+</span>' : ""}${escapeHtml(part)}</span>`).join("")
        : '<span>素材组合暂不可用</span>'}</div>
    </div>
    ${renderMacCombinationAction(item.combination_id, combo, status)}
    ${item.error_message ? `<p class="mac-batch-selected-error">${escapeHtml(item.error_message)}</p>` : ""}
  </div>`;
}

function macPlanElapsed(ms) {
  if (!Number.isFinite(ms)) return "—";
  if (ms < 1000 && ms > 0) return "不足 1 秒";
  const seconds = Math.round(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const parts = [hours ? `${hours} 小时` : "", minutes ? `${minutes} 分` : "", `${seconds % 60} 秒`];
  return parts.filter(Boolean).join(" ");
}

function macPlanTimingMetric(label, value, explanation) {
  return `<div><dt>${label}
    <details class="solo-catalog-picker mac-timing-hint" data-solo-catalog="timing-hint">
      <summary aria-label="查看${label}说明"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></svg></summary>
      <div class="solo-catalog-menu">${explanation}</div>
    </details>
  </dt><dd>${value}</dd></div>`;
}

function renderMacPlanDashboard(preserveInputs) {
  const plan = state.plan;
  const batch = macPlanBatch?.batch;
  const status = macBatchStatus(batch, macPlanBatch?.queuePaused);
  const total = batch?.requested_count || 0;
  const processed = (batch?.generated || 0) + (batch?.failed || 0);
  const sourceGroups = state.cPlanMeta?.source_groups ?? plan.source_groups ?? [];
  const selectedGroups = sourceGroups.map(group => group.selected_materials ?? state.cPlanMeta?.selected_materials?.[group.key]);
  const materialCount = selectedGroups.length && selectedGroups.every(Array.isArray)
    ? selectedGroups.reduce((count, files) => count + files.length, 0)
    : null;
  const elapsed = batch?.generation_elapsed_ms;
  const average = total && Number.isFinite(elapsed) ? elapsed / total : null;
  const remaining = planDurationEntries().filter(({ combo }) => combo.generation_status === "pending" && combo.export_sequence == null);
  const available = state.matrix?.snapshot_capacity?.available ?? remaining.filter(row => row.known && !row.exceeded).length;
  const blocked = state.matrix?.snapshot_capacity?.blocked ?? remaining.filter(row => row.exceeded).length;

  main(`<div class="mac-plan-screen">
    <div class="mac-plan-nav">
      <button class="button ghost mac-back-button" data-action="view-local-queue"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>返回列表</button>
      <div class="mac-mgmt-actions">${macBatchActionButton(batch?.id, status.category)}
        <button class="button ghost" data-action="open-output-folder" ${snapshotDisabled()}>打开导出文件夹</button></div>
    </div>
    <section class="mac-list-panel mac-plan-overview" aria-labelledby="macPlanName">
      <div class="mac-panel-top"><div>
        <div class="mac-plan-title"><h2 id="macPlanName">${escapeHtml(plan.name)}</h2></div>
        <p>${batch ? `第 ${batch.batch_no} 批 · ` : ""}${macPlanDate(batch?.created_at || plan.created_at)} 创建</p>
      </div></div>
      <dl class="mac-plan-stats mac-plan-counts">
        <div><dt>理论组合</dt><dd>${Number(plan.stats.theoretical || 0).toLocaleString("zh-CN")}</dd></div>
        <div><dt>本次生成</dt><dd>${Number(total).toLocaleString("zh-CN")}</dd></div>
        <div><dt>素材组数</dt><dd>${sourceGroups.length || "—"}</dd></div>
        <div><dt>总素材量</dt><dd>${materialCount == null ? "—" : materialCount.toLocaleString("zh-CN")}</dd></div>
        <div><dt>当前状态</dt><dd>${macPlanBadge(status.label, status.category)}</dd></div>
        <div class="mac-batch-progress-stat"><dt>生成进度</dt><dd><strong>${processed} / ${total}</strong>${macProgressTrack(processed, total, "本批生成进度", status.category)}</dd></div>
      </dl>
      <dl class="mac-plan-stats mac-plan-timings">
        ${macPlanTimingMetric("计划用时", macPlanElapsed(state.cPlanMeta?.plan_setup_duration_ms), "从打开本计划草稿到点击「创建计划并开始」的总时长。同一计划的各批次共用。")}
        ${macPlanTimingMetric("生成耗时", macPlanElapsed(elapsed), "累计本批实际生成时间。排队、手动暂停和失败后等待重试的时间不计入。")}
        ${macPlanTimingMetric("平均时长", macPlanElapsed(average), "本批生成耗时 ÷ 本次生成条数。")}
      </dl>
    </section>
    <section class="mac-list-panel mac-plan-controls" aria-labelledby="macPlanControls">
      <div class="mac-panel-top">
        <div><h2 id="macPlanControls">生成设置</h2><p>可继续生成 <strong>${available}</strong> 条 · 超长 <strong>${blocked}</strong> 条</p></div>
      </div>
      <div class="mac-plan-form">
        <div class="mac-plan-field"><label for="continueCount">本次生成</label><div>
          <input class="input" type="number" id="continueCount" step="1" min="${available ? 1 : 0}" max="${available}" value="${available ? Math.min(20, available) : 0}" ${available && !isPublicSnapshot() ? "" : "disabled"}>
          <button class="button primary" data-action="continue-batch" ${available ? snapshotDisabled() : "disabled"}>继续生成</button>
        </div></div>
      </div>
    </section>
    ${renderMacBatchGrid()}
  </div>`, preserveInputs);
}

function renderPlanDashboard(preserveInputs = false) {
  if (macLocal) return renderMacPlanDashboard(preserveInputs);
  const plan = state.plan;
  const s = plan.stats;
  const availableCount = planDurationEntries().filter(row => ["pending", "failed"].includes(row.combo.generation_status) && row.known && !row.exceeded).length;
  const filterLabels = {
    all: "全部",
    pending: "目标内待生成",
    generated_unpublished: "已生成未发布",
    published: "已发布",
    failed: "失败",
  };
  main(`
    <div class="plan-toolbar">
      <select class="select plan-select" id="planSelect">
        ${plansNewestFirst(state.plans).map((item) => `<option value="${item.id}" ${item.id === plan.id ? "selected" : ""}>${escapeHtml(item.name)} · ${item.stats.generated}/${item.stats.target}</option>`).join("")}
      </select>
      <button class="button primary" data-action="go-new">＋ 新建剪辑计划</button>
      <button class="button ghost" data-action="open-output-folder">打开导出文件夹</button>
      ${currentPlanSegments().length>2 ? `<span class="status-badge processing">${currentPlanSegments().map(key=>key.toUpperCase()).join("+")} ${currentPlanSegments().length} 段计划</span>` : ""}
      ${currentPlanUsesDirectExport() ? '<span class="status-badge generated">一次成片高速导出</span>' : ""}
      ${Number(state.cPlanMeta?.direct_paused || 0) ? '<span class="status-badge failed">本计划已暂停</span>' : ""}
      ${currentPlanHasMusic() ? '<span class="status-badge generated">剪映 BGM</span>' : ""}
      <span class="status-badge ${plan.status === "completed" ? "generated" : "processing"}">${statusLabels[plan.status] || plan.status}</span>
    </div>
    <div class="plan-layout">
      <div class="plan-main">
        <div class="stats-grid">
          ${statCard("理论组合", s.theoretical)}
          ${statCard("计划目标", s.target, "blue")}
          ${statCard("已生成", s.generated, "green")}
          ${statCard("目标内待生成", s.pending)}
          ${statCard("未纳入目标", s.not_target)}
          ${statCard("失败", s.failed, "red")}
        </div>
        <div class="card progress-card">
          <div class="progress-head"><strong>目标完成率 ${s.target_progress}%</strong><span class="muted">全量覆盖率 ${s.full_coverage}% · 已发布 ${s.published}</span></div>
          <div class="progress-track"><div class="progress-bar" style="width:${Math.min(100, s.target_progress)}%"></div></div>
        </div>
        ${currentPlanUsesDirectExport() ? `
          <div class="card plan-export-control ${Number(state.cPlanMeta?.direct_paused || 0) ? "paused" : ""}">
            <div>
              <strong>${Number(state.cPlanMeta?.direct_paused || 0) ? "这个计划已暂停" : "这个计划正在导出"}</strong>
              <span>${Number(state.cPlanMeta?.direct_paused || 0) ? "点击继续后，将从未完成的目标组合接着生成。" : "点击暂停后，当前正在编码的视频会完整结束，然后只暂停这个计划。"}</span>
            </div>
            <button class="button ${Number(state.cPlanMeta?.direct_paused || 0) ? "primary" : "pause-plan-button"}" data-action="${Number(state.cPlanMeta?.direct_paused || 0) ? "resume-plan-export" : "pause-plan-export"}">${Number(state.cPlanMeta?.direct_paused || 0) ? "▶ 继续这个计划" : "Ⅱ 暂停这个计划"}</button>
          </div>` : ""}
        <div class="plan-batch-area"><div class="action-row plan-actions">
          <div class="filter-tabs">
            ${Object.entries(filterLabels).map(([key, label]) => `<button class="filter-tab ${state.matrixFilter === key ? "active" : ""}" data-action="matrix-filter" data-filter="${key}">${label}</button>`).join("")}
          </div>
          <div class="action-group">
            <span class="muted">本批生成</span>
            <input id="continueCount" class="input compact-input" type="number" min="${availableCount ? 1 : 0}" max="${availableCount}" value="${availableCount ? Math.min(Math.max(1, state.matrix.a_items.length), availableCount) : 0}" ${availableCount ? "" : "disabled"}>
            <button class="button primary" data-action="continue-batch" ${availableCount === 0 ? "disabled" : ""}>继续生成未完成组合</button>
          </div>
          <div class="action-group">
            <input id="targetCount" class="input compact-input" type="number" min="${s.generated + s.active}" max="${macLocal ? (plan.retained_count ?? s.theoretical) : s.theoretical}" value="${s.target}">
            <button class="button ghost" data-action="expand-target">调整计划目标</button>
          </div>
        </div>${renderPlanDurationWarnings()}</div>
        ${renderMatrix()}
      </div>
      <aside class="card detail-panel" id="detailPanel">${renderComboDetail()}</aside>
    </div>`, preserveInputs);
}

function statCard(label, value, className = "") {
  return `<div class="stat-card ${className}"><span>${label}</span><strong>${value}</strong></div>`;
}

function visibleByFilter(combo) {
  if (state.matrixFilter === "pending") return ["pending", "queued", "processing"].includes(combo.generation_status);
  if (state.matrixFilter === "generated_unpublished") return combo.generation_status === "generated" && combo.publish_status === "unpublished";
  if (state.matrixFilter === "published") return combo.publish_status === "published";
  if (state.matrixFilter === "failed") return combo.generation_status === "failed";
  return true;
}

function bulkPublishEligible(combo) {
  return combo.generation_status === "generated" && combo.publish_status !== "published";
}

function renderMatrix() {
  const { a_items, b_items, combinations } = state.matrix;
  const targetCombinations = combinations.filter((combo) => Boolean(combo.included_in_target));
  const targetAIds = new Set(targetCombinations.map((combo) => combo.a_material_id));
  const targetBIds = new Set(targetCombinations.map((combo) => combo.b_material_id));
  const targetAItems = a_items.filter((item) => targetAIds.has(item.id));
  const targetBItems = b_items.filter((item) => targetBIds.has(item.id));
  const comboMap = new Map();
  for (const combo of targetCombinations) {
    const key = `${combo.a_material_id}:${combo.b_material_id}`;
    if (!comboMap.has(key)) comboMap.set(key, []);
    comboMap.get(key).push(combo);
  }
  const selectedCount = state.bulkSelectedComboIds.size;
  const columns = `54px repeat(${targetBItems.length}, 40px)`;
  const header = `<div class="matrix-label"></div>${targetBItems.map((item) => `<div class="matrix-label" title="${escapeAttr(item.file_name)}">${item.label}</div>`).join("")}`;
  const rows = targetAItems.map((a) => {
    const cells = targetBItems.map((b) => {
      const combos = comboMap.get(`${a.id}:${b.id}`);
      if (!combos?.length) return '<div class="matrix-cell empty-cell"></div>';
      const buttons = combos.map(combo => {
      const displayStatus = combo.publish_status === "published" ? "published" : combo.generation_status;
      const detailSelected = !state.bulkSelectMode && state.selectedCombo?.id === combo.id ? "selected" : "";
      const bulkSelected = state.bulkSelectedComboIds.has(combo.id) ? "bulk-selected" : "";
      const eligible = bulkPublishEligible(combo);
      const bulkIneligible = state.bulkSelectMode && !eligible ? "bulk-ineligible" : "";
      const hidden = visibleByFilter(combo) ? "" : "hidden-cell";
      const action = state.bulkSelectMode && eligible ? "toggle-bulk-combo" : state.bulkSelectMode ? "" : "select-combo";
      const title = state.bulkSelectMode
        ? eligible
          ? `${combo.label} · ${state.bulkSelectedComboIds.has(combo.id) ? "取消选择" : "选择"}`
          : `${combo.label} · 只有已生成且未发布的组合可选择`
        : `${combo.label} · ${statusLabels[displayStatus] || displayStatus} · 计划第 ${combo.sequence_no} 条`;
      return `<button class="matrix-cell ${displayStatus} ${detailSelected} ${bulkSelected} ${bulkIneligible} ${hidden}" ${action ? `data-action="${action}"` : ""} data-combo-id="${combo.id}" title="${escapeAttr(title)}"></button>`;
      }).join("");
      return combos.length > 1 ? `<div class="matrix-combination-stack">${buttons}</div>` : buttons;
    }).join("");
    return `<div class="matrix-label matrix-row-label" title="${escapeAttr(a.file_name)}">${a.label}</div>${cells}`;
  }).join("");
  const bulkControls = state.bulkSelectMode
    ? `
      <div class="matrix-bulk-actions">
        <span class="bulk-count">已选 <strong>${selectedCount}</strong> 条</span>
        <button class="button soft small-button" data-action="bulk-select-visible">选择当前筛选结果</button>
        <button class="button ghost small-button" data-action="bulk-clear-selection" ${selectedCount ? "" : "disabled"}>清空</button>
        <button class="button primary small-button" data-action="bulk-mark-published" ${selectedCount ? "" : "disabled"}>标记为已发布</button>
        <button class="button ghost small-button" data-action="toggle-bulk-mode">退出多选</button>
      </div>`
    : '<button class="button soft small-button" data-action="toggle-bulk-mode">批量选择</button>';
  return `
    <section class="card matrix-card">
      <div class="card-header matrix-card-header">
        <div><h2>${currentPlanSegments().length ? currentPlanSegments().map(key=>key.toUpperCase()).join(" + ")+" 目标组合" : "A + B 目标组合"}</h2><div class="muted small">只显示计划目标内 ${targetCombinations.length} 条；理论组合 ${state.plan.stats.theoretical} 条不再铺出灰点</div></div>
        <div class="matrix-header-tools">
          <span class="muted small">${state.bulkSelectMode ? "点击绿色格子选择多个组合" : "点击格子查看组合详情"}</span>
          ${bulkControls}
        </div>
      </div>
      <div class="matrix-scroll"><div class="matrix-grid" style="grid-template-columns:${columns}">${header}${rows}</div></div>
      <div class="matrix-legend">
        ${legend("#6f778a", "目标内待生成")}
        ${legend("#2764ed", "队列中/处理中")}
        ${legend("#20a464", "已生成")}
        ${legend("#7758e8", "已发布")}
        ${legend("#e14c4c", "失败")}
      </div>
    </section>`;
}

function legend(color, label) {
  return `<span class="legend-item"><i class="legend-dot" style="background:${color}"></i>${label}</span>`;
}

function renderComboDetail() {
  if (state.bulkSelectMode) {
    const selectedCount = state.bulkSelectedComboIds.size;
    return `
      <div class="card-header"><div><h3>批量标记已发布</h3><span class="muted small">多选模式</span></div></div>
      <div class="detail-body bulk-detail">
        <div class="bulk-detail-count"><strong>${selectedCount}</strong><span>条组合已选择</span></div>
        <p class="muted">只能选择已经生成、尚未标记发布的组合。紫色格子代表已经发布，不会被重复选择。</p>
        <button class="button soft" data-action="bulk-select-visible">选择当前筛选结果</button>
        <button class="button primary" data-action="bulk-mark-published" ${selectedCount ? "" : "disabled"}>一键标记为已发布</button>
        <button class="button ghost" data-action="bulk-clear-selection" ${selectedCount ? "" : "disabled"}>清空已选</button>
        <button class="button ghost" data-action="toggle-bulk-mode">退出多选</button>
      </div>`;
  }
  const combo = state.selectedCombo;
  if (!combo) return '<div class="detail-empty"><div><strong>选择一个组合</strong><p>点击矩阵格子查看素材、平台标签和输出状态。</p></div></div>';
  const selectedTagIds = new Set((combo.tags || []).map((tag) => tag.id));
  const displayStatus = combo.publish_status === "published" ? "published" : combo.generation_status;
  const direct = combo.direct_meta;
  const sourceVideos = direct ? SOURCE_KEYS.filter(key=>direct[key+"_path"]).map((key,i)=>`${i?'<div class="plus">＋</div>':""}<div class="mini-video"><span>${key.toUpperCase()} · ${escapeHtml(direct[key+"_name"])}</span><video controls muted preload="metadata" src="${cBridgeBase}/api/cbridge/direct/combinations/${combo.id}/${key}/video"></video></div>`).join("") : `
        <div class="mini-video"><span>${combo.a_label} · ${escapeHtml(combo.a_name)}</span><video controls muted preload="metadata" src="/api/materials/${combo.a_id}/file"></video></div>
        <div class="plus">＋</div>
        <div class="mini-video"><span>${combo.b_label} · ${escapeHtml(combo.b_name)}</span><video controls muted preload="metadata" src="/api/materials/${combo.b_id}/file"></video></div>`;
  return `
    <div class="card-header"><div><h3>组合详情</h3><span class="muted small">计划第 ${combo.sequence_no} 条${combo.export_sequence != null ? ` · 成片编号 ${macLocal ? formatExportSequence(combo.export_sequence) : combo.export_sequence}` : " · 成片编号将在生成时分配"}</span></div></div>
    <div class="detail-body">
      <div class="combo-title">${escapeHtml(combo.label)}</div>
      <div class="detail-row"><span>生成状态</span><span class="status-badge ${displayStatus}">${statusLabels[displayStatus] || displayStatus}</span></div>
      <div class="detail-row"><span>生成时间</span><strong>${formatDate(combo.generated_at)}</strong></div>
      <div class="video-pair ${direct?.e_path ? "many-part" : direct?.d_path ? "four-part" : direct?.c_path ? "three-part" : ""}">
        ${sourceVideos}
      </div>
      <div class="muted small">查看素材时自动刷新会暂停，避免播放器反复加载；需要更新状态可点击右上角刷新。</div>
      <div class="field">
        <label>发布平台标签 <span class="optional">（可多选）</span></label>
        <div class="tag-list">
          ${state.tags.map((tag) => `<button class="tag-chip ${selectedTagIds.has(tag.id) ? "selected" : ""}" data-action="toggle-tag" data-tag-id="${tag.id}">${escapeHtml(tag.name)}</button>`).join("")}
        </div>
        <div class="input-row">
          <input id="newTagName" class="input" placeholder="新增平台标签">
          <button class="button ghost" data-action="add-tag">＋新增</button>
        </div>
      </div>
      <div class="field">
        <label>测试备注 <span class="optional">（选填）</span></label>
        <textarea id="comboNotes" class="textarea" placeholder="记录发布经验或测试判断">${escapeHtml(combo.notes || "")}</textarea>
      </div>
      <button class="button primary" data-action="save-combo">保存标签与备注</button>
      ${combo.output_path ? `<button class="button soft" data-action="preview-output">预览生成视频</button>` : ""}
      <button class="button ghost" data-action="toggle-published">${combo.publish_status === "published" ? "取消已发布标记" : "标记为已发布"}</button>
      <button class="button ghost" data-action="regenerate-combo" ${planDurationInfo(combo.direct_meta ? combo : (state.matrix?.combinations || []).find(row => row.id === combo.id) || combo).exceeded ? `disabled title="超过${planDurationLimit()}秒，禁止生成"` : ""}>重新生成这个组合</button>
      ${combo.error_message ? `<div class="recommendation" style="background:var(--red-soft);color:var(--red)">${escapeHtml(combo.error_message)}</div>` : ""}
    </div>`;
}

async function selectCombo(id) {
  state.selectedCombo = await api(`/api/combinations/${id}`);
  if (currentPlanUsesDirectExport()) {
    try {
      state.selectedCombo.direct_meta = await cBridgeApi(`/api/cbridge/direct/combinations/${id}`);
    } catch {
      state.selectedCombo.direct_meta = null;
    }
  }
  renderPlanDashboard();
}

async function continueBatch() {
  const field = document.getElementById("continueCount");
  const count = Number(field?.value);
  if (!Number.isSafeInteger(count) || count < 1 || count > Number(field?.max)) {
    field?.focus();
    throw new Error(`请输入 1–${field?.max || 0} 之间的本次生成数量。`);
  }
  const planId = state.planId;
  const route = currentPlanUsesDirectExport() ? cBridgeApi : api;
  const path = currentPlanUsesDirectExport() ? "/api/cbridge/direct/plans" : "/api/plans";
  const batch = await route(`${path}/${planId}/batches`, {
    method: "POST",
    body: macLocal ? { count, unallocated_only: true } : { count, retry_failed: true },
  });
  if (macLocal) {
    toast(`第 ${batch.batch_no} 批已加入队列，本次 ${batch.requested_count} 条。`, "success");
    if (state.view === "plans" && state.planId === planId) {
      macQueueFilter = "all";
      await navigate("queue");
      window.scrollTo(0, 0);
    }
    return;
  }
  toast(`${count} 条未完成组合已加入生成队列。`, "success");
  await loadPlanView(true);
}

async function expandTarget() {
  const target = Number(document.getElementById("targetCount")?.value || state.plan.stats.target);
  await api(`/api/plans/${state.planId}/target`, { method: "PUT", body: { target_count: target } });
  toast(`计划目标已调整为 ${target} 条。`, "success");
  await loadPlanView(true);
}

async function toggleTag(tagId) {
  if (!state.selectedCombo) return;
  const ids = new Set((state.selectedCombo.tags || []).map((tag) => tag.id));
  if (ids.has(tagId)) ids.delete(tagId); else ids.add(tagId);
  state.selectedCombo = await api(`/api/combinations/${state.selectedCombo.id}/tags`, {
    method: "PUT",
    body: { tag_ids: [...ids] },
  });
  renderPlanDashboard();
}

async function addTag() {
  const input = document.getElementById("newTagName");
  const name = input?.value.trim();
  if (!name) throw new Error("请输入平台名称。");
  const tag = await api("/api/tags", { method: "POST", body: { name, type: "platform" } });
  state.tags = await api("/api/tags?type=platform");
  const ids = new Set((state.selectedCombo?.tags || []).map((item) => item.id));
  ids.add(tag.id);
  state.selectedCombo = await api(`/api/combinations/${state.selectedCombo.id}/tags`, {
    method: "PUT",
    body: { tag_ids: [...ids] },
  });
  toast(`已新增平台标签“${name}”。`, "success");
  renderPlanDashboard();
}

async function saveCombo() {
  const notes = document.getElementById("comboNotes")?.value || "";
  state.selectedCombo = await api(`/api/combinations/${state.selectedCombo.id}`, {
    method: "PUT",
    body: { publish_status: state.selectedCombo.publish_status, notes },
  });
  toast("组合信息已保存。", "success");
  renderPlanDashboard();
}

async function togglePublished() {
  const next = state.selectedCombo.publish_status === "published" ? "unpublished" : "published";
  state.selectedCombo = await api(`/api/combinations/${state.selectedCombo.id}`, {
    method: "PUT",
    body: { publish_status: next, notes: document.getElementById("comboNotes")?.value || state.selectedCombo.notes || "" },
  });
  toast(next === "published" ? "已标记为已发布。" : "已取消发布标记。", "success");
  await loadPlanView(true);
}

function toggleBulkMode() {
  state.bulkSelectMode = !state.bulkSelectMode;
  state.bulkSelectedComboIds = new Set();
  if (state.bulkSelectMode) state.selectedCombo = null;
  renderPlanDashboard(macLocal);
}

function toggleBulkCombo(combinationId) {
  const combo = state.matrix?.combinations.find((item) => item.id === combinationId);
  if (!combo || !bulkPublishEligible(combo)) return;
  const selected = new Set(state.bulkSelectedComboIds);
  if (selected.has(combinationId)) selected.delete(combinationId);
  else selected.add(combinationId);
  state.bulkSelectedComboIds = selected;
  renderPlanDashboard(macLocal);
}

function bulkSelectVisible() {
  const selected = new Set(state.bulkSelectedComboIds);
  for (const combo of state.matrix?.combinations || []) {
    if (bulkPublishEligible(combo) && visibleByFilter(combo)) selected.add(combo.id);
  }
  state.bulkSelectedComboIds = selected;
  renderPlanDashboard(macLocal);
}

async function bulkMarkPublished() {
  const combinationIds = [...state.bulkSelectedComboIds];
  if (!combinationIds.length) throw new Error("请至少选择一个组合。");
  const result = await api(`/api/plans/${state.planId}/combinations/publish-status`, {
    method: "PUT",
    body: { combination_ids: combinationIds, publish_status: "published" },
  });
  state.bulkSelectedComboIds = new Set();
  state.bulkSelectMode = false;
  toast(`已将 ${result.updated_count} 个组合标记为已发布。`, "success");
  await loadPlanView(true);
}

let macDashboardRange = null;
let testDashboardRequest = 0;
let testQianchuanPairing = null;
let testQianchuanAction = null;
let testQianchuanNativeGeneration = null;
let macQianchuanPanelOpen = false;
async function renderTestDashboard() {
  const request = ++testDashboardRequest;
  const isCurrent = () => state.view === 'test-dashboard' && request === testDashboardRequest;
  setPage("素材测试看板", macLocal ? "" : "按 A 素材查看生成、审核与消耗");
  main('<div class="test-dashboard-empty">正在读取本机记录…</div>');
  try {
    const readQianchuan = () => api('/api/qianchuan/status',{timeoutMs:2500,cache:'no-store'});
    const nativeOptions = {timeoutMs:2500,cache:'no-store'};
    async function readNative(){
      const service=await api('/api/native/ready',nativeOptions).catch(()=>null);
      if(service?.ok!==true)return {ready:false,expiresAt:null};
      const enrollment=await api('/api/native/enrollment/status?role=qianchuan',nativeOptions).catch(()=>null);
      const expiresAt=enrollment?.waiting===true&&Number.isSafeInteger(enrollment.expiresAt)&&enrollment.expiresAt>Date.now()
        ? enrollment.expiresAt : null;
      return {ready:true,expiresAt};
    }
    const [initial,qianchuan,skips,native,macQueue] = await Promise.all([
      api('/api/test-dashboard'),
      readQianchuan().catch(()=>null),
      api('/api/test-dashboard/skips').then(data => Array.isArray(data?.records) ? data : null).catch(()=>null),
      readNative(),
      macLocal ? readMacQueue().catch(() => null) : Promise.resolve(null),
    ]);
    if (!isCurrent()) return;
    const nativeReady = native.ready;
    const ready = qianchuan?.ready === true;
    if(qianchuan && (!ready || qianchuan.transport === 'legacy'))testQianchuanNativeGeneration=null;
    if(ready && nativeReady && qianchuan.transport!=='legacy' && Number.isSafeInteger(qianchuan.generation))testQianchuanNativeGeneration=qianchuan.generation;
    const nativeOwner = ready && (qianchuan.transport === 'native' ||
      (qianchuan.transport !== 'legacy' && (nativeReady || (testQianchuanNativeGeneration !== null && qianchuan.generation === testQianchuanNativeGeneration))));
    if(ready || nativeReady || testQianchuanPairing?.expires <= Date.now())testQianchuanPairing=null;
    const isWaiting = () => !ready && native.expiresAt !== null && native.expiresAt > Date.now();
    let notice = '';
    function setNotice(message){
      if(!isCurrent())return;
      notice=message;
      const node=document.getElementById('qcDashboardNotice');
      if(node)node.textContent=message;
    }
    async function copyCode(code){
      try{await navigator.clipboard.writeText(code);}catch{/* 连接码仍可在页面上选中。 */}
    }
    const controls = () => `<div class="${macLocal ? 'mac-qianchuan-popover' : 'test-dashboard-intro'}"><strong>千川数据：</strong>${ready?'已连接当前投放计划':'尚未连接'}
      ${nativeReady || (!macLocal && qianchuan) ? `<button class="button ghost" id="qcDashboardConnect"${isWaiting() ? ' data-qc-waiting="true"' : ''}${testQianchuanAction || isWaiting() ? ' disabled' : ''}>${nativeOwner?'如何断开':ready?'断开千川':isWaiting()?'等待选择页面':'连接千川'}</button>` : '（当前后台暂不支持）'}
      ${!ready&&!nativeReady?'<div>首次使用时，先安装“AutoCut 千川只读连接”助手；之后从浏览器右上角的扩展程序中打开它。</div>':''}
      ${!ready&&nativeReady?'<div role="status">请在浏览器右上角打开“AutoCut 千川只读连接”，选择已打开的投放计划页面，再点击助手里的“连接本机看板”。</div>':''}
      ${!ready&&!nativeReady&&testQianchuanPairing?`<div>打开浏览器中的“AutoCut 千川只读连接”，选择计划页面并填写连接码：<strong id="qcPairCode" style="font-size:26px;user-select:all">${escapeHtml(testQianchuanPairing.code)}</strong> <button class="button ghost" id="qcCopyCode">复制连接码</button></div>`:''}
      <div id="qcDashboardNotice" role="status">${escapeHtml(notice)}</div>
      ${macLocal ? '' : '<div>审核按连接的千川计划统计；消耗按连接账户下该素材的累计数据统计。</div>'}</div>`;
    const wire = () => {
      const panel = document.getElementById('macQianchuanPanel');
      panel?.addEventListener('toggle', () => { if (panel.isConnected) macQianchuanPanelOpen = panel.open; });
      document.getElementById('qcDashboardConnect')?.addEventListener('click',async()=>{
        if(!isCurrent()||testQianchuanAction||isWaiting())return;
        if(nativeOwner){setNotice('请打开浏览器中的“AutoCut 千川只读连接”，在助手里点击“断开”，看板随后会更新连接状态。');return;}
        const action={};
        testQianchuanAction=action;
        const button=document.getElementById('qcDashboardConnect');
        if(button)button.disabled=true;
        setNotice('');
        try{
          if(ready){
            await api('/api/qianchuan/disconnect',{method:'POST',body:{},timeoutMs:5000});
          }else if(nativeReady){
            const started=await api('/api/native/enrollment/open',{method:'POST',body:{role:'qianchuan'},timeoutMs:5000});
            if(started?.ok!==true)throw Error('未能打开千川连接，请重试。');
          }else{
            const pair=await api('/api/qianchuan/pairing',{method:'POST',body:{},timeoutMs:5000});
            if(typeof pair?.code!=='string'||!pair.code||!Number.isSafeInteger(pair.expires)||pair.expires<=Date.now())throw Error('暂时无法生成千川连接码，请重试。');
            if(isCurrent()){
              testQianchuanPairing={code:pair.code,expires:pair.expires};
              void copyCode(pair.code);
            }
          }
          if(isCurrent())void renderTestDashboard();
        }catch(error){
          setNotice(error?.message||'暂时无法处理千川连接，请重试。');
        }finally{
          if(testQianchuanAction===action)testQianchuanAction=null;
          const current=state.view==='test-dashboard'&&document.getElementById('qcDashboardConnect');
          if(current)current.disabled=current.dataset.qcWaiting==='true';
        }
      });
      document.getElementById('qcCopyCode')?.addEventListener('click',()=>{
        if(!isCurrent()||!testQianchuanPairing||testQianchuanPairing.expires<=Date.now())return;
        void copyCode(testQianchuanPairing.code);
      });
    };
    let latestDashboardResult = initial;
    let latestMacQueue = macQueue;
    const show = (result, syncing) => {
    latestDashboardResult = result;
    const allDashboardVideos = (result.summaries || []).flatMap(item => item.videos || []).filter(video => video.generationStatus === "completed");
    if (macLocal && macDashboardRange === null) macDashboardRange = allDashboardVideos.length && allDashboardVideos.every(video => video.recordedAt && Number.isFinite(Date.parse(video.recordedAt))) ? "7" : "all";
    const dashboardIncludes = video => !macLocal || macDashboardRange === "all" || (video.recordedAt && Number.isFinite(Date.parse(video.recordedAt)) && Date.parse(video.recordedAt) >= Date.now() - Number(macDashboardRange) * 86400000);
    if (state.view !== 'test-dashboard' || request !== testDashboardRequest) return;
    const expanded = new Set([...document.querySelectorAll('.test-dashboard-card[open], .test-dashboard-editor[open]')].map(card => card.dataset.groupKey));
    const nameOnly = value => String(value || '').split(/[\\/]/).pop().replace(/\.(mp4|mov|mkv|avi|m4v|webm)$/i, '');
    const groups = new Map();
    const getGroup = (path, name, fallback, identity) => {
      const key = identity?.kind === 'starion_material' ? `cloud:${identity.value}` : path ? (macLocal ? materialPathKey(path) : String(path).replace(/\//g, '\\').toLowerCase()) : `name:${nameOnly(name)}:${fallback || ''}`;
      if (!groups.has(key)) groups.set(key, {key, path, name:nameOnly(name || path) || '未命名外壳', editors:new Map()});
      return groups.get(key);
    };
    const getEditor = (group, name) => {
      const editor = String(name || '未标注剪辑师');
      if (!group.editors.has(editor)) group.editors.set(editor, {name:editor, videos:[], overLimit:0, emptyFolder:0});
      return group.editors.get(editor);
    };
    for (const item of (result.summaries || [])) {
      const group = getGroup(item.sourceIdentity?.localPath, item.material?.name, item.material?.id, item.sourceIdentity);
      for (const video of (item.videos || [])) if (dashboardIncludes(video)) getEditor(group, video.editor).videos.push(video);
    }
    for (const record of (skips?.records || [])) {
      const editor = getEditor(getGroup(record.aPath, record.aName, null, record.sourceIdentity ? {kind:'starion_material',value:record.sourceIdentity} : null), record.editor);
      const count = Number(record.count);
      if (!Number.isFinite(count) || count < 0) continue;
      if (record.reason === 'over_limit') editor.overLimit += count;
      if (record.reason === 'empty_folder') editor.emptyFolder += count;
    }
    if (!groups.size && !macLocal) {
      main(controls()+`<div class="test-dashboard-empty">${result.available ? '还没有生成或跳过记录。' : escapeHtml(result.reason || '生成记录暂时无法读取。')}${!skips ? '<br>跳过记录暂时无法读取。' : ''}${result.skipped ? '<br>部分记录无法读取，暂未计入。' : ''}</div>`);wire();
      return;
    }
    const status = {completed:'已生成', failed:'生成失败', generating:'生成中', pending:'待生成'};
    const reviewStatus = {approved:'已过审', rejected:'未通过', pending:'待审核', unknown:'待核对'};
    const exactSum = values => { const scale=Math.max(...values.map(value=>(value.split('.')[1]||'').length)); const total=values.reduce((sum,value)=>{const [whole,fraction='']=value.split('.');return sum+BigInt(whole+fraction.padEnd(scale,'0'));},0n); if(!scale)return total.toString(); const digits=total.toString().padStart(scale+1,'0'); return digits.slice(0,-scale)+(digits.slice(-scale).replace(/0+$/,'')?'.'+digits.slice(-scale).replace(/0+$/,''):''); };
    const metrics = editors => {
      const videos = editors.flatMap(editor => editor.videos).filter(video => video.generationStatus === 'completed');
      const reviewed = videos.filter(video => video.review && video.review !== 'unknown');
      const spends = videos.filter(video => typeof video.spend === 'string' && /^\d+(?:\.\d+)?$/.test(video.spend) && video.spend.length<=100);
      const over = editors.reduce((sum, editor) => sum + editor.overLimit, 0);
      const empty = editors.reduce((sum, editor) => sum + editor.emptyFolder, 0);
      if (macLocal && !nativeReady) return `<div class="test-dashboard-stats"><div><span>已生成</span><b>${result.available ? videos.length : '待核对'}</b></div><div><span>跳过</span><b>${skips ? over + ' 条' : '待核对'}</b><small>${skips ? `超时 ${over} 条 · 空文件夹 ${empty} 组` : '记录暂不可用'}</small></div></div>`;
      return `<div class="test-dashboard-stats"><div><span>已生成</span><b>${result.available ? videos.length : '待核对'}</b></div><div><span>审核通过</span><b>${reviewed.length ? reviewed.filter(video => video.review === 'approved').length : '待核对'}</b><small>${videos.length - reviewed.length ? `${videos.length - reviewed.length} 条待核对` : reviewed.length ? '已核对' : '暂无可核对成片'}</small></div><div><span>累计消耗</span><b>${spends.length && spends.length===videos.length ? '¥' + escapeHtml(exactSum(spends.map(video=>video.spend))) : '待核对'}</b><small>${videos.length - spends.length ? `${videos.length - spends.length} 条待核对` : spends.length ? '已核对' : '暂无可核对成片'}</small></div><div><span>跳过</span><b>${skips ? over + ' 条' : '待核对'}</b><small>${skips ? `超时 ${over} 条 · 空文件夹 ${empty} 组` : '记录暂不可用'}</small></div></div>`;
    };
    const groupList = [...groups.values()];
    const sameNameCount = new Map();
    groupList.forEach(group => sameNameCount.set(group.name, (sameNameCount.get(group.name) || 0) + 1));
    const sameNameIndex = new Map();
    const connection = macLocal
      ? `<details id="macQianchuanPanel" class="mac-qianchuan-control"${macQianchuanPanelOpen ? ' open' : ''}><summary class="button ghost">千川连接</summary>${controls()}</details>`
      : '';
    const intro = macLocal ? macDashboardSummary(result, groupList, latestMacQueue, connection)
      : controls() + `<div class="test-dashboard-intro">按外壳和剪辑师查看成片。${syncing ? '正在核对平台数据…' : '无法核对的数据显示为待核对。'}</div>`;
    main(intro + `
      ${!result.available ? `<div class="test-dashboard-warning">生成记录暂不可用：${escapeHtml(result.reason || '请稍后重试')}</div>` : ''}
      ${!skips ? '<div class="test-dashboard-warning">跳过记录暂时无法读取，数量待核对。</div>' : ''}
      ${result.skipped ? `<div class="test-dashboard-warning">有 ${result.skipped} 条记录无法读取，暂未计入。</div>` : ''}
      <div class="test-dashboard-list">${groupList.map(group => {
        const editors = [...group.editors.values()];
        const index = (sameNameIndex.get(group.name) || 0) + 1; sameNameIndex.set(group.name, index);
        return `<details class="test-dashboard-card" data-group-key="${escapeAttr(group.key)}"><summary>
          ${group.path ? `<video class="test-dashboard-thumb" muted preload="metadata" src="${escapeAttr(window.AutoCutBrowserFolders.video(group.path))}"></video>` : '<div class="test-dashboard-thumb test-dashboard-thumb-empty">外壳</div>'}
          <div class="test-dashboard-heading"><strong>${escapeHtml(group.name)}</strong><small>${sameNameCount.get(group.name)>1 ? `同名素材 ${index} · ` : ''}${editors.length} 位剪辑师</small></div>${metrics(editors)}<span class="test-dashboard-expand"><span class="when-closed">展开 ▾</span><span class="when-open">收起 ▴</span></span></summary>
          <div class="test-dashboard-details">${editors.map(editor => `<details class="test-dashboard-editor" data-group-key="${escapeAttr(group.key + '|' + editor.name)}"><summary><div class="test-dashboard-heading"><strong>${escapeHtml(editor.name)}</strong><small>${editor.videos.length ? '成片合集' : '暂无成片'}</small></div>${metrics([editor])}<span class="test-dashboard-expand"><span class="when-closed">展开 ▾</span><span class="when-open">收起 ▴</span></span></summary>
            <div class="test-dashboard-editor-content">${editor.overLimit ? `<div class="test-dashboard-warning">超出 5 分钟，跳过 ${editor.overLimit} 条组合</div>` : ''}${editor.emptyFolder ? `<div class="test-dashboard-warning">内核文件夹为空，跳过 ${editor.emptyFolder} 组</div>` : ''}
            ${editor.videos.length ? editor.videos.map(video => `<div class="test-dashboard-video"><strong>${escapeHtml(nameOnly(video.outputName) || `组合 ${video.sequence}`)}</strong><div class="test-dashboard-tags"><span class="test-dashboard-status ${video.generationStatus === 'failed' ? 'is-error' : video.generationStatus === 'completed' ? 'is-good' : 'is-waiting'}">${status[video.generationStatus] || '待核对'}</span>${macLocal && !nativeReady ? '' : `<span class="test-dashboard-status ${video.platformVideoId ? 'is-good' : 'is-waiting'}">星策：${video.platformVideoId ? '已上传' : '待核对'}</span><span class="test-dashboard-status ${video.review === 'approved' ? 'is-good' : video.review === 'rejected' ? 'is-error' : 'is-waiting'}">审核：${reviewStatus[video.review] || '待核对'}</span><span class="test-dashboard-status ${video.spend == null ? 'is-waiting' : ''}">消耗：${video.spend == null ? '待核对' : '¥' + escapeHtml(video.spend)}</span>`}</div>${video.error ? `<div class="test-dashboard-warning">${macLocal ? escapeHtml(video.error) : '生成失败，请查看操作记录。'}</div>` : ''}${macLocal && video.generationStatus === 'failed' ? `<button class="button ghost" data-action="retry-local-output" data-id="${escapeAttr(video.combinationId)}">重试生成</button>` : ''}${macLocal && video.generationStatus === 'completed' ? `<div class="action-row"><button class="button ghost" data-action="play-local-output" data-id="${escapeAttr(video.combinationId)}">播放成片</button><button class="button ghost" data-action="reveal-local-output" data-id="${escapeAttr(video.combinationId)}">在 ${localFileBrowser} 中显示</button></div>${!video.platformVideoId ? `<details class="receipt-binding"><summary>关联已有星策回执</summary><div class="action-row"><label>星策成片 ID <input class="input" data-receipt-film-id maxlength="24" autocomplete="off" spellcheck="false"></label><button type="button" class="button ghost" data-action="bind-local-push-receipt" data-id="${escapeAttr(video.combinationId)}">核对并关联</button></div></details>` : ''}` : ''}</div>`).join('') : '<div class="test-dashboard-meta">该剪辑师在此外壳下暂无成片。</div>'}</div></details>`).join('')}</div></details>`;
      }).join('')}</div>`);
    wire();document.getElementById("macDashboardRange")?.addEventListener("change", event => { macDashboardRange = event.target.value; show(latestDashboardResult, false); });document.getElementById("macViewAllTasks")?.addEventListener("click", () => navigate("queue"));document.querySelectorAll("[data-mac-detail]").forEach(button => button.addEventListener("click", () => { const card = document.querySelectorAll(".test-dashboard-card")[Number(button.dataset.macDetail)]; if (card) { card.open = true; card.scrollIntoView({block:"start",behavior:"smooth"}); } }));document.querySelectorAll('.test-dashboard-card, .test-dashboard-editor').forEach(card => { if (expanded.has(card.dataset.groupKey)) card.open = true; });
    };
    show(initial, !macLocal || nativeReady);
    if (macLocal) {
      const refreshQueuePreview = async () => {
        if (!isCurrent()) return;
        if (!document.hidden) {
          const next = await readMacQueue().catch(() => null);
          if (!isCurrent()) return;
          if (next) {
            latestMacQueue = next;
            const batch = document.getElementById('macDashboardBatch');
            const tasks = document.getElementById('macDashboardTasks');
            for (const [element, content] of [[batch, macNextBatch(next)], [tasks, macTaskRows(next.tasks.slice(0,4))]]) {
              if (element && element.dataset.preview !== content) {
                element.innerHTML = content;
                element.dataset.preview = content;
              }
            }
          }
        }
        setTimeout(refreshQueuePreview, 5000);
      };
      setTimeout(refreshQueuePreview, 5000);
    }
    if ((!macLocal || nativeReady) && initial.available && initial.summaries.length) {
      void api('/api/test-dashboard/platform', {timeoutMs:180000}).then(result => show(result, false)).catch(() => show(initial, false));
    }
    if(nativeReady||nativeOwner||testQianchuanPairing){
      const poll=async()=>{
        if(!isCurrent())return;
        const now=Date.now();
        if(testQianchuanPairing&&testQianchuanPairing.expires<=now){
          testQianchuanPairing=null;
          void renderTestDashboard();
          return;
        }
        try{
          const [latest,latestNative]=await Promise.all([
            readQianchuan().catch(()=>null),
            !ready&&nativeReady?readNative():null,
          ]);
          const connectionChanged=typeof latest?.ready==='boolean'&&(latest.ready!==ready||(ready&&latest.generation!==qianchuan.generation));
          const enrollmentChanged=latestNative&&(latestNative.ready!==nativeReady||latestNative.expiresAt!==native.expiresAt);
          if(isCurrent()&&(connectionChanged||enrollmentChanged)){
            void renderTestDashboard();
            return;
          }
        }catch{/* 保留上次核实的状态。 */}
        if(isCurrent())setTimeout(poll,2000);
      };
      setTimeout(poll,2000);
    }
  } catch (error) {
    if (state.view === 'test-dashboard' && request === testDashboardRequest) main('<div class="test-dashboard-empty">本机记录暂时无法读取，请稍后点击右上角刷新。</div>');
  }
}

async function renderMaterials() {
  setPage("素材库", "查看当前计划冻结的素材快照");
  if (!state.planId) {
    main('<div class="empty-state"><div><h2>还没有素材</h2><p>先创建一条剪辑计划。</p></div></div>');
    return;
  }
  const plan = await api(`/api/plans/${state.planId}`);
  main(`
    <div class="plan-toolbar">
      <select class="select plan-select" id="planSelect">${plansNewestFirst(state.plans).map((item) => `<option value="${item.id}" ${item.id === plan.id ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select>
    </div>
    <div class="info-grid">
      ${plan.groups.map((group) => `
        <section class="card">
          <div class="card-header"><div><h2>素材组 ${group.key}</h2><span class="muted small">${escapeHtml(group.folder)}</span></div><strong>${group.items.length} 条</strong></div>
          <div class="table-wrap"><table class="data-table"><thead><tr><th>编号</th><th>文件</th><th>时长</th><th>音轨</th><th>尺寸</th></tr></thead><tbody>
            ${group.items.map((item) => `<tr><td><strong>${item.label}</strong></td><td title="${escapeAttr(item.file_path)}">${escapeHtml(item.file_name)}</td><td>${formatDuration(item.duration)}</td><td>${item.has_audio ? "有" : "自动补静音"}</td><td>${item.width}×${item.height}</td></tr>`).join("")}
          </tbody></table></div>
        </section>`).join("")}
    </div>`);
}


let macQueueFilter = 'all';
let macQueueQuery = "";
const macSourceLabels = {manual:'手动', bitable:'多维表格', group:'飞书群'};
function macTime(value) { return value ? new Date(value).toLocaleString('zh-CN', {timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : '待安排'; }
function macAutomationStatus(task) {
  if (task.overdueWaitingForDownload) return ['到点未就绪','pending'];
  if (task.downloadStatus === 'failed') return ['下载失败','pending'];
  if (['render_failed','render_interrupted'].includes(task.status)) return ['拼接失败','pending'];
  if (task.status === 'cancelled') return ['已取消','done'];
  if (task.status === 'test_confirmed') return ['千川已核对','done'];
  if (['rendered','test_pushed'].includes(task.status)) return ['已出片','done'];
  if (task.status === 'rendering') return ['拼接中','active'];
  if (task.downloadStatus === 'downloading') return ['下载中','active'];
  if (task.downloadStatus === 'downloaded') return ['外壳已就绪','pending'];
  return ['等待下载','pending'];
}
async function readMacQueue() {
  const [automation,batches,allPlans] = await Promise.all([api('/api/automation',{cache:'no-store'}),api('/api/batches'),api('/api/plans')]);
  if (!Array.isArray(automation?.tasks) || !Array.isArray(batches)) throw new Error('任务队列暂时无法读取');
  const plans = new Set(automation.tasks.flatMap(t => Array.isArray(t.planIds) ? t.planIds.map(String) : []));
  const tasks = automation.tasks.map(t => { const [label, category] = macAutomationStatus(t); return {kind:'automation', task:t, label, category, name:t.materialName || (t.materialId ? `素材 ${t.materialId}` : '外壳素材'), sources:t.sourceKinds?.length ? t.sourceKinds : [t.sourceKind || 'manual'], overdue:!!t.overdueWaitingForDownload}; });
  for (const b of batches) {
    if (b.plan_id != null && plans.has(String(b.plan_id))) continue;
    const category = ['completed','done','cancelled'].includes(b.status) ? 'done' : b.status === 'processing' ? 'active' : 'pending';
    tasks.push({kind:'batch',task:b,name:b.plan_name || '手动拼接',sources:['manual'],category,label:statusLabels[b.status] || b.status || '待处理',overdue:false});
  }
  const batchedPlans = new Set(batches.map(b => String(b.plan_id)));
  for (const plan of Array.isArray(allPlans) ? allPlans : []) {
    if (plan.id == null || batchedPlans.has(String(plan.id)) || plans.has(String(plan.id))) continue;
    tasks.push({kind:'batch',task:{plan_id:plan.id,requested_count:0,created_at:plan.created_at,publisher:plan.publisher,team:plan.team,is_mine:plan.is_mine},name:plan.name || '单人剪辑计划',sources:['manual'],category:'pending',label:'待生成',overdue:false});
  }
  tasks.sort((a,b) => Number(b.overdue)-Number(a.overdue));
  return {automation,batches,tasks};
}
function macSource(task) { return task.sources.map(s => macSourceLabels[s] || s).join('、'); }
function macTaskRows(tasks) {
  if (!tasks.length) return '<tr><td colspan="4" class="mac-empty">暂无任务</td></tr>';
  return tasks.map(row =>
    `<tr><td>${escapeHtml(row.name)}</td><td>${escapeHtml(macSource(row))}</td>
      <td>${macPlanBadge(row.label, row.category)}</td><td>${renderMacQueueProgress(row)}</td></tr>`).join("");
}
function macMoney(values) {
  const scale = Math.max(2, ...values.map(v => (v.split(".")[1] || "").length));
  const total = values.reduce((n,v) => { const [whole,fraction=""] = v.split("."); return n + BigInt(whole + fraction.padEnd(scale,"0")); },0n);
  const digits = total.toString().padStart(scale+1,"0"); return "¥" + digits.slice(0,-scale) + "." + digits.slice(-scale);
}
function macNextBatch(queue) {
  if (!queue) return '<p class="mac-empty">任务暂时无法读取</p>';
  const future = queue.tasks.filter(row => row.kind === 'automation' && ['queued','ready'].includes(row.task.status) &&
    row.task.scheduledAt > Date.now()).sort((a,b) => a.task.scheduledAt - b.task.scheduledAt);
  const first = future[0]?.task.scheduledAt;
  if (!first) return '<p class="mac-empty">暂无待启动的自动任务</p>';
  const batch = future.filter(row => row.task.scheduledAt === first);
  const ready = batch.filter(row => row.task.downloadStatus === 'downloaded').length;
  const downloading = batch.filter(row => row.task.downloadStatus === 'downloading').length;
  const waiting = ready === batch.length;
  return `<strong>${escapeHtml(macTime(first))}</strong><p>外壳已就绪 <span class="mac-ready-count">${ready} 条</span> · 下载中 ${downloading} 条</p>
    <div class="mac-workflow"><span>已接收</span><i>→</i><span class="${waiting ? '' : 'is-current'}">下载外壳</span><i>→</i><span class="${waiting ? 'is-current' : ''}">等待启动</span><i>→</i><span>拼接出片</span></div>`;
}
function nextMacSchedule(cutoff, now = Date.now()) {
  if (typeof cutoff !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) return '';
  const day = 86400000, shift = 8 * 3600000;
  const [hour, minute] = cutoff.split(':').map(Number);
  const candidate = Math.floor((now + shift) / day) * day - shift + (hour * 60 + minute) * 60000;
  return new Date((candidate <= now ? candidate + day : candidate) + shift).toISOString().slice(0,16);
}
function macDashboardSummary(result,groups,queue,connection) {
  const videos = groups.flatMap(g => [...g.editors.values()].flatMap(e => e.videos)).filter(v => v.generationStatus === 'completed');
  const reviewed = videos.filter(v => v.qianchuanDataVerified === true);
  const spend = videos.filter(v => typeof v.spend === 'string' && /^\d+(?:\.\d+)?$/.test(v.spend));
  const values = [result.available ? videos.length : '待核对', !result.available ? '待核对' : reviewed.length || (videos.length ? '待核对' : 0), videos.some(v => v.review && v.review !== 'unknown') ? videos.filter(v => v.review === 'approved').length : (!result.available || videos.length ? '待核对' : 0), !result.available ? '待核对' : videos.length && spend.length === videos.length ? macMoney(spend.map(v=>v.spend)) : videos.length ? '待核对' : '¥0.00'];
  return `<div class="mac-workspace mac-dashboard"><div class="mac-queue-toolbar"><label>统计时间 <select class="select" id="macDashboardRange"><option value="7" ${macDashboardRange==='7'?'selected':''}>近 7 天</option><option value="30" ${macDashboardRange==='30'?'selected':''}>近 30 天</option><option value="all" ${macDashboardRange==='all'?'selected':''}>全部时间</option></select></label>${connection}</div><div class="mac-kpis">${['已出片','已核对','审核通过','累计消耗'].map((label,i)=>`<div class="mac-kpi"><span>${label}</span><strong>${values[i]}</strong></div>`).join('')}</div><div class="mac-dashboard-grid"><section class="mac-panel"><div class="mac-panel-heading"><h2>素材测试明细</h2></div><div class="mac-table-wrap"><table class="mac-table"><thead><tr><th>外壳素材</th><th>已出片</th><th>审核通过</th><th>累计消耗</th></tr></thead><tbody>${groups.length ? groups.map((g,i)=>{const vs=[...g.editors.values()].flatMap(e=>e.videos).filter(v=>v.generationStatus==='completed');const rs=vs.filter(v=>v.review&&v.review!=='unknown');const ss=vs.filter(v=>typeof v.spend==='string'&&/^\d+(?:\.\d+)?$/.test(v.spend));return `<tr><td><button type="button" class="button ghost" data-mac-detail="${i}">${escapeHtml(g.name)}</button></td><td>${vs.length}</td><td>${rs.length?rs.filter(v=>v.review==='approved').length:vs.length?'待核对':0}</td><td>${vs.length&&ss.length===vs.length?macMoney(ss.map(v=>v.spend)):vs.length?'待核对':'¥0.00'}</td></tr>`;}).join('') : '<tr><td colspan="4" class="mac-empty">暂无成片记录</td></tr>'}</tbody></table></div></section><section class="mac-panel mac-next-batch"><div class="mac-panel-heading"><h2>下一批自动任务</h2></div><div id="macDashboardBatch" class="mac-batch-body">${macNextBatch(queue)}</div></section></div><section class="mac-panel"><div class="mac-panel-heading"><h2>任务动态</h2><button id="macViewAllTasks" class="button ghost">查看全部任务</button></div><div class="mac-table-wrap"><table class="mac-table"><thead><tr><th>任务</th><th>来源</th><th>当前状态</th><th>下一步</th></tr></thead><tbody id="macDashboardTasks">${queue ? macTaskRows(queue.tasks.slice(0,4)) : '<tr><td colspan="4">任务暂时无法读取</td></tr>'}</tbody></table></div></section></div>`;
}
function renderMacQueueProgress(row) {
  const task = row.task;
  if (row.kind === "automation") {
    const nextStep = row.overdue ? "等待外壳下载" : row.category === "done" ? "查看结果"
      : task.status === "rendering" ? "正在生成" : task.downloadStatus === "failed" ? "等待重试下载"
      : task.downloadStatus === "downloaded" ? `${macTime(task.scheduledAt)} 启动` : "下载后等待启动";
    return `<span class="mac-queue-progress-text">${escapeHtml(nextStep)}</span>`;
  }
  const { requested_count: total = 0, generated = 0, failed = 0 } = task;
  if (!total) return '<span class="mac-queue-progress-text">待安排首批</span>';
  const remaining = Math.max(0, total - generated - failed);
  return `<div class="mac-queue-progress">
    <div><strong>${generated + failed} / ${total} 条</strong><span>成功 ${generated} · 失败 ${failed} · 剩余 ${remaining}</span></div>
    ${macProgressTrack(generated + failed, total, "本批处理进度", row.category)}
  </div>`;
}

function renderMacQueueAction(row) {
  const t = row.task;
  if (row.kind === "batch" && t.plan_id != null) {
    return `${macBatchActionButton(t.id, row.category)}
      <button class="button ghost mac-row-folder" data-action="open-output-folder" data-plan-id="${escapeAttr(t.plan_id)}" ${snapshotDisabled()}>打开导出文件夹</button>
      <button class="button primary mac-row-details" ${macBatchDetailAttributes(t)}>查看详情</button>`;
  }
  const action = t.downloadStatus === "failed" ? ["download/retry", "重试下载"]
    : ["render_failed","render_interrupted"].includes(t.status) ? ["retry","重试"]
    : ["queued","ready","cancelled"].includes(t.status) ? ["schedule", t.status === "cancelled" ? "重新排程" : "取消排程"] : null;
  return action ? `<button class="button ghost" data-mac-task-action="${action[0]}" data-id="${escapeAttr(t.id)}" data-cancelled="${t.status !== "cancelled"}">${action[1]}</button>` : "";
}

function macBatchDetailAttributes(task) {
  return `data-action="mac-switch-plan" data-value="${escapeAttr(task.plan_id)}" data-batch-id="${escapeAttr(task.id || "")}"`;
}

function renderMacQueueRecords(rows) {
  return `<div class="mac-records mac-queue-records" role="table" aria-label="任务列表">
    <div class="mac-record-head mac-queue-record" role="row"><span role="columnheader">计划名称</span><span role="columnheader">状态</span><span role="columnheader">生成进度</span><span role="columnheader">发布者</span><span role="columnheader">创建时间</span><span role="columnheader">操作</span></div>
    ${rows.map(row => {
      const id = row.kind === "batch" ? row.task.id ?? `plan${row.task.plan_id}` : row.task.id;
      return `<div class="mac-queue-record" role="row" id="queue-${row.kind}-${escapeAttr(id)}">
        <div class="mac-record-name" role="cell">${row.kind === "batch" && row.task.plan_id != null
          ? `<button type="button" class="mac-plan-name-link" ${macBatchDetailAttributes(row.task)} title="${escapeAttr(row.name)}">${escapeHtml(row.name)}</button>`
          : `<strong title="${escapeAttr(row.name)}">${escapeHtml(row.name)}</strong>`}
          ${row.task.batch_no ? `<p>第 ${row.task.batch_no} 批</p>` : ""}</div>
        <div class="mac-record-state" role="cell">${macPlanBadge(row.label, row.category)}</div>
        <div class="mac-record-progress" role="cell">${renderMacQueueProgress(row)}</div>
        ${macRecordPublisherAndDate(row.task)}
        <div class="mac-record-actions" role="cell">${renderMacQueueAction(row)}</div>
      </div>`;
    }).join("") || '<p class="mac-list-empty">当前筛选下没有任务</p>'}
  </div>`;
}

function macQueueIsEditing() {
  return Boolean(document.querySelector('.mac-queue-screen .solo-catalog-picker[open], .mac-task-drawer[open]'));
}
let macQueueSnapshot;
async function renderMacQueue(background = false, useSnapshot = false) {
  const request = ++queueViewRequest;
  setPage("任务队列", "");
  if (!useSnapshot || !macQueueSnapshot) {
    try {
      const [data, directStatus] = await Promise.all([
        readMacQueue(), cBridgeApi("/api/cbridge/direct/status").catch(() => null),
      ]);
      if (state.view !== "queue" || request !== queueViewRequest || (background && macQueueIsEditing())) return;
      macQueueSnapshot = { data, directStatus };
    } catch (error) {
      if (!background && state.view === "queue" && request === queueViewRequest) {
        main(`<div class="mac-list-panel mac-list-empty">${macDemoToggle("queue")}${escapeHtml(error.message)}。<button class="button ghost" data-action="mac-reload-queue">重试</button></div>`);
      }
      return;
    }
  }
  const { data, directStatus } = macQueueSnapshot;
  const paused = Boolean(directStatus?.paused);
  const query = macQueueQuery.normalize("NFKC").trim().toLowerCase();
  const tasks = data.tasks.filter(row => macMatchesOwner("queue", row.task) &&
    macMatchesDateRange("queue", row.task.created_at ?? row.task.createdAt) &&
    row.name.normalize("NFKC").toLowerCase().includes(query)).map(row => {
    if (row.kind === "batch") return { ...row, ...macBatchStatus(row.task, paused) };
    const category = row.task.downloadStatus === "failed" || ["render_failed", "render_interrupted"].includes(row.task.status) ? "failed" : row.category;
    return { ...row, category, label: MAC_BATCH_STATUS_LABELS[category] };
  });
  const counts = { all: tasks.length, pending: 0, active: 0, paused: 0, done: 0, failed: 0 };
  tasks.forEach(task => counts[task.category]++);
  const filtered = macQueueFilter === "all" ? tasks : tasks.filter(task => task.category === macQueueFilter);
  main(`<div class="mac-workspace mac-queue-screen">
    <div class="mac-queue-overview">
      ${macPlanListSearch("queue", "macQueueSearch", macQueueQuery, data.tasks.map(row => row.task))}
      <div class="mac-mgmt-actions">
        ${renderMacOwnerMine("queue")}
        ${macDemoToggle("queue")}
        <button class="button primary" id="macCreateTask" ${macDemoSessions.queue ? 'disabled title="模拟数据下可在计划详情体验继续生成。"' : ""}>＋ 新建任务</button>
      </div>
    </div>
    <section class="mac-list-panel" aria-label="任务记录">
      <div class="mac-queue-table-controls">
        ${macPlanFilters([["all","全部"], ...Object.entries(MAC_BATCH_STATUS_LABELS)].map(([key,label]) => [key,label,counts[key]]), macQueueFilter, "mac-queue-filter", "filter", "任务状态")}
      </div>
      ${renderMacQueueRecords(filtered)}
    </section>
  </div><dialog class="mac-task-drawer" id="macTaskDrawer" aria-labelledby="macTaskTitle"><form id="macTaskForm"><div class="mac-task-drawer-header"><h2 id="macTaskTitle">新建任务</h2><button type="button" class="button ghost" id="macTaskClose" aria-label="关闭">×</button></div><div class="mac-task-modes"><button type="button" class="button ghost" data-mode="immediate">立即拼接</button><button type="button" class="button primary" data-mode="scheduled">定时拼接</button></div><div id="macScheduledFields"><label>外壳素材链接<input class="input" type="url" name="url" placeholder="粘贴星策素材链接" required></label><label>启动时间（北京时间）<input class="input" type="datetime-local" name="scheduledAt" required></label><label>每人目标条数（可选）<input class="input" type="number" min="1" step="1" name="outputCountOverride"></label><p class="muted">提交后先下载外壳，到北京时间开始拼接。</p>${data.automation.settings?.downloadOnly || !data.automation.settings?.enabled ? `<p class="muted">${data.automation.settings?.downloadOnly ? '当前启用仅下载，任务不会自动拼接。' : '自动拼接尚未启用，任务将保留在队列中。'}</p>` : ''}</div><p id="macTaskError" role="alert"></p><div class="mac-task-drawer-footer"><button type="button" class="button ghost" id="macTaskCancel">取消</button><button type="submit" class="button primary">加入队列</button></div></form></dialog>`);
  document.querySelectorAll("[data-mac-task-action]").forEach(button => {
    button.onclick = async () => {
      button.disabled = true;
      try {
        const body = { id: button.dataset.id };
        if (button.dataset.macTaskAction === "schedule") body.cancelled = button.dataset.cancelled === "true";
        await api("/api/automation/" + button.dataset.macTaskAction, { method: "POST", body });
        await renderMacQueue();
      } catch (error) { toast(error.message, "error"); }
      finally { button.disabled = false; }
    };
  });
  const dialog=document.querySelector('.mac-task-drawer'), form=document.getElementById('macTaskForm');
  document.getElementById('macCreateTask').onclick = () => {
    if (!workspaceMode.multiEditor) { void navigate('new'); return; }
    if (!form.elements.scheduledAt.value) form.elements.scheduledAt.value = nextMacSchedule(data.automation.settings?.cutoffTime);
    dialog.showModal();
  };
  document.getElementById('macTaskClose').onclick = () => dialog.close();
  document.getElementById('macTaskCancel').onclick = () => dialog.close();
  form.querySelector('[data-mode="immediate"]').onclick = () => { dialog.close(); void navigate('batch'); };
  form.onsubmit=async e=>{e.preventDefault();const time=Date.parse(form.elements.scheduledAt.value + ':00+08:00');const error=document.getElementById('macTaskError');if(!Number.isFinite(time)||time<=Date.now()){error.textContent='请选择未来的启动时间。';return;}const body={url:form.elements.url.value.trim(),scheduledAt:time};if(form.elements.outputCountOverride.value)body.outputCountOverride=form.elements.outputCountOverride.valueAsNumber;const submit=form.querySelector('[type="submit"]');submit.disabled=true;try{const result=await api('/api/automation/submit',{method:'POST',body});dialog.close();toast(result?.created===false?'这条外壳链接已在队列中。':'任务已加入队列。');await renderMacQueue();}catch(err){error.textContent=err.message;}finally{submit.disabled=false;}};
}

let queueViewRequest = 0;
async function renderQueue({background = false} = {}) {
  if (macLocal) return renderMacQueue(background);
  const request = ++queueViewRequest;
  setPage("生成队列", "批次按顺序在本机生成");
  const [batches, events, system, directStatus] = await Promise.all([
    api("/api/batches"),
    api("/api/events?limit=80"),
    api("/api/system"),
    cBridgeApi("/api/cbridge/direct/status").catch(() => null),
  ]);
  if (state.view !== "queue" || request !== queueViewRequest) return;
  state.batches = batches;
  state.events = events;
  state.system = system;
  const paused = system.queue.paused || Boolean(directStatus?.paused);
  const hasQueuedWork = batches.some(batch => ["processing", "queued"].includes(batch.status));
  const queueStatus = paused ? "队列已暂停" : !macLocal || hasQueuedWork ? "队列运行中" : batches.length ? "本轮生成已结束" : "队列空闲";
  const queueDate = value => macLocal && value ? new Date(value).toLocaleString("zh-CN", {hour12:false}) : formatDate(value);
  const currentQueueMessage = directStatus?.running
    ? `当前：${escapeHtml(directStatus.message || "正在一次生成 A+B+C 成片")}`
    : system.queue.current
      ? `当前：${escapeHtml(system.queue.current.label)} · ${escapeHtml(system.queue.current.message)}`
      : "当前没有正在生成的视频";
  main(`
    <div class="action-row" style="margin-bottom:16px">
      <span class="status-badge ${paused ? "failed" : "generated"}">${queueStatus}</span>
      <button class="button ${paused ? "primary" : "ghost"}" data-action="${paused ? "resume-queue" : "pause-queue"}">${paused ? "继续生成" : "当前视频完成后暂停"}</button>
      <span class="muted">${currentQueueMessage}</span>
    </div>
    <section class="card" style="margin-bottom:18px">
      <div class="card-header"><h2>生成批次</h2><span class="muted">${batches.length} 个批次</span></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>计划</th><th>批次</th><th>状态</th><th>进度</th><th>失败</th><th>创建时间</th></tr></thead><tbody>
        ${batches.map((batch) => {
          const generated = Number(batch.generated || 0);
          const failed = Number(batch.failed || 0);
          const progress = Math.round((generated + failed) / Math.max(1, batch.requested_count) * 100);
          return `<tr data-batch-id="${batch.id}"><td>${escapeHtml(batch.plan_name)}</td><td>第 ${batch.batch_no} 批</td><td>${statusLabels[batch.status] || batch.status}</td><td><div class="batch-progress"><div class="progress-track"><div class="progress-bar" style="width:${progress}%"></div></div><span class="small muted">${generated + failed}/${batch.requested_count}</span></div></td><td>${failed}</td><td>${queueDate(batch.created_at)}</td></tr>`;
        }).join("") || '<tr><td colspan="6" class="muted">还没有生成批次</td></tr>'}
      </tbody></table></div>
    </section>
    <section class="card">
      <div class="card-header"><h2>运行记录</h2><span class="muted">最近 ${events.length} 条</span></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>时间</th><th>计划</th><th>内容</th></tr></thead><tbody>
        ${events.map((event) => `<tr data-event-id="${event.id}"><td>${queueDate(event.created_at)}</td><td>${escapeHtml(event.plan_name || "系统")}</td><td style="color:${event.level === "error" ? "var(--red)" : "inherit"}">${escapeHtml(event.message)}</td></tr>`).join("") || (macLocal ? '<tr><td colspan="3" class="muted">暂无生成错误。跳过记录可在素材测试看板查看。</td></tr>' : "")}
      </tbody></table></div>
    </section>`);
}

async function renderKnowledge() {
  setPage("知识库", "业务台账同步为可读的 Obsidian 笔记");
  const plan = state.planId ? await api(`/api/plans/${state.planId}`) : null;
  main(`
    <div class="info-grid">
      <section class="card info-card">
        <h3>项目知识库</h3>
        <p>需求、设计、技术架构和版本记录保存在当前 Obsidian Vault 中，并由 Git 管理。</p>
        <div class="path-code" style="margin:14px 0">${escapeHtml(state.system?.root || "D:\\autocut")}</div>
        <button class="button primary" data-action="open-project-note">打开项目索引</button>
      </section>
      <section class="card info-card">
        <h3>当前剪辑计划</h3>
        ${plan ? `<p>${escapeHtml(plan.name)} 的组合进度会自动更新到计划笔记，人工记录区不会被覆盖。</p><div class="path-code" style="margin:14px 0">${escapeHtml(plan.note_path || "创建中")}</div><button class="button primary" data-action="open-obsidian">打开计划笔记</button>` : "<p>还没有剪辑计划。</p>"}
      </section>
      <section class="card info-card">
        <h3>正式业务数据</h3>
        <p>组合状态、标签和批次保存在 SQLite。Obsidian 用于知识沉淀，不直接承担并发状态数据库。</p>
        <div class="path-code" style="margin-top:14px">${escapeHtml(state.system?.database || "")}</div>
      </section>
      <section class="card info-card">
        <h3>Git 版本</h3>
        <p>代码、需求和知识文档进入 Git；素材、输出视频、数据库和日志不会提交。</p>
      </section>
    </div>`);
}

let settingsViewRequest = 0;
async function renderSettings() {
  const request = ++settingsViewRequest;
  setPage("系统设置", "查看默认成片规格与本机运行环境");
  await Promise.allSettled(["system", "watermarkTemplate", "watermarkLayouts"].filter((key) => !state.resourceStatus[key]?.loaded).map(loadBootstrapResource));
  try { state.bgmComponent = await cBridgeApi("/api/cbridge/bgm/component"); }
  catch (error) {
    state.bgmComponent = { installed: false, ready: false, unavailable: true, message: error.message, stats: {}, catalog: {}, roots: [] };
  }
  if (state.view !== "settings" || request !== settingsViewRequest) return;
  const system = state.system || {};
  const template = state.watermarkTemplate || { name: "模板尚未加载，请先重试", layers: [] };
  const profile = system.output_profile || {};
  const encoderStatus = system.encoder === "unavailable" ? "视频处理组件未就绪" : system.encoder || "尚未检测";
  const environment = system.environment || { ready: false, items: [], requirements: {} };
  const bgmComponent = state.bgmComponent || { stats: {} };
  const bgmStats = bgmComponent.stats || {};
  const bgmWarnings = [...(state.bgmSyncReport?.warnings || []), ...(bgmComponent.discovery_warnings || [])];
  const bgmCatalog = bgmComponent.catalog || {};
  main(`
    <div class="info-grid">
      <section class="card info-card"><h3>星策推送</h3><p>从左侧“星策推送”创建独立推送计划，添加成片并连接本人浏览器。</p><details><summary>可选：API 登录试验</summary><p>此模式的本人登录尚未通过；日常推送使用浏览器助手。</p><button class="button ghost" data-starion-open>打开 API 试验</button></details></section>
      <section class="card info-card"><h3>AutoCut 版本</h3><p>${escapeHtml(AUTOCUT_RELEASE_VERSION)}</p></section>
      <section class="card info-card"><h3>个人数据与升级</h3><p>程序的 data 文件夹中分类保存“剪辑计划名称”“剪辑师标记”“预设方案”“水印”和“素材历史”。分类清单可以查看，实际贴纸位于“水印 → 贴纸素材”。升级前先关闭程序，将完整 data 文件夹复制到新版本目录，保留其中数据库和兼容文件；新版会按新目录恢复贴纸引用。原始视频和已导出视频请单独保留。</p></section>
      <section class="card info-card"><h3>当前编码器</h3><p>${escapeHtml(encoderStatus)} · ${escapeHtml(profile.video_codec || "H.264 / AVC")}</p></section>
      <section class="card info-card span-2">
        <div class="settings-section-title">
          <div>
            <h3>运行环境检测</h3>
            <p>自动检查系统、程序环境、视频处理组件和存储空间，也可以随时手动重新检测。</p>
          </div>
          <div class="environment-actions">
            <span class="status-pill ${environment.ready ? "" : "missing"}">${environment.ready ? "环境正常" : "需要处理"}</span>
            <button class="button soft" data-action="check-environment">重新检测</button>
          </div>
        </div>
        <div class="environment-grid">
          ${environment.items.map(environmentItemCard).join("")}
        </div>
        <div class="requirements-grid">
          ${formatSpec("操作系统", environment.requirements.operating_system)}
          ${formatSpec("内存", environment.requirements.memory)}
          ${formatSpec("磁盘", environment.requirements.storage)}
          ${formatSpec("显卡", environment.requirements.gpu)}
          ${formatSpec("联网要求", environment.requirements.network)}
        </div>
        <div class="muted environment-checked">最近检测：${escapeHtml(environment.checked_at || "尚未检测")}。正式单机包会内置 AutoCut 程序环境；FFmpeg 可复用电脑已有版本，也可从完整版安装包离线安装。</div>
      </section>
      <section class="card info-card span-2 bgm-component-card">
        <div class="settings-section-title">
          <div>
            <h3>剪映 BGM 名称识别组件</h3>
            <p>安装后读取本机剪映缓存和音频标签，将可找到的歌名同步到“我的 BGM 库”。</p>
          </div>
          <span class="status-pill ${bgmComponent.ready ? "" : bgmComponent.installed ? "warning" : "missing"}">
            ${bgmComponent.ready ? "已安装" : bgmComponent.installed ? "需要处理" : "未安装"}
          </span>
        </div>
        <div class="bgm-component-layout">
          <div class="bgm-component-guide">
            <div><b>1</b><span><strong>安装本地组件</strong><small>组件已包含在安装包中，不需要另外寻找下载地址。</small></span></div>
            <div><b>2</b><span><strong>扫描剪映音乐</strong><small>优先恢复剪映缓存名称，再读取音频内部标签。</small></span></div>
            <div><b>3</b><span><strong>同步到 BGM 库</strong><small>识别出的名称可直接用于搜索、收藏和剪辑。</small></span></div>
          </div>
          <div class="bgm-component-summary">
            <div><span>已扫描</span><strong>${Number(bgmStats.total || 0)}</strong></div>
            <div><span>已有名称</span><strong>${Number(bgmStats.named || 0)}</strong></div>
            <div><span>待在线识别</span><strong>${Number(bgmStats.unnamed || 0)}</strong></div>
          </div>
        </div>
        <div class="bgm-cache-location">
          <div class="bgm-cache-location-head">
            <div>
              <h4>剪映音乐缓存位置</h4>
              <p>自动检查当前用户的剪映目录和本机可用盘符；如果缓存移动过，也可以手动选择实际的 music 文件夹。</p>
            </div>
            <span class="status-pill ${bgmComponent.jianying_detected ? "" : "warning"}">${bgmComponent.jianying_detected ? "已找到" : "未找到"}</span>
          </div>
          <div class="bgm-cache-path-row">
            <div class="path-code">${escapeHtml(bgmComponent.custom_root || (bgmComponent.roots || [])[0] || "尚未找到剪映音乐缓存目录")}</div>
            <button class="button soft" data-action="browse-bgm-cache-folder">选择缓存位置</button>
            <button class="button ghost" data-action="reset-bgm-cache-folder" ${bgmComponent.custom_root ? "" : "disabled"}>恢复自动检测</button>
          </div>
          <small>已检查磁盘：${escapeHtml((bgmComponent.searched_drives || []).join("、") || "当前用户目录")}。${bgmComponent.custom_root ? "当前优先使用手动指定的位置。" : "当前使用自动检测结果。"}</small>
          ${(bgmComponent.roots || []).length > 1 ? `<div class="bgm-detected-roots">${bgmComponent.roots.map((root) => `<span>${escapeHtml(root)}</span>`).join("")}</div>` : ""}
          ${bgmWarnings.length ? `<details><summary>音乐扫描有 ${bgmWarnings.length} 项未完成</summary>${bgmWarnings.map((item) => `<p>${escapeHtml(item.path)}：${escapeHtml(item.message)}</p>`).join("")}</details>` : ""}
        </div>
        <div class="bgm-component-footer">
          <div>
            <p id="bgmComponentMessage" class="bgm-component-message">${escapeHtml(bgmComponent.message || "安装后即可扫描这台电脑的剪映音乐。")}</p>
            <small>${bgmComponent.jianying_detected ? `已找到剪映音乐目录：${escapeHtml((bgmComponent.roots || [])[0] || "")}` : "暂未发现剪映音乐目录；可以先打开剪映下载一首音乐后再同步。"}</small>
            <small>本地扫描不会上传音频；没有缓存或音频标签的歌曲仍需使用在线听歌识曲。</small>
          </div>
          <button class="button primary" data-action="${bgmComponent.installed ? "sync-bgm-component" : "install-bgm-component"}" ${bgmComponent.running || bgmComponent.unavailable ? "disabled" : ""}>
            ${bgmComponent.running ? "正在识别并同步…" : bgmComponent.installed ? "重新扫描并同步" : "安装识别组件"}
          </button>
        </div>
        <div class="bgm-catalog-transfer">
          <div>
            <h4>BGM 名称库跨电脑使用</h4>
            <p>只保存音乐 ID、音频指纹、歌名和作者，不包含音乐文件、剪映账号或识曲 Token。</p>
            <small>当前名称库：${Number(bgmCatalog.entries || 0)} 条${bgmCatalog.last_import_at ? ` · 最近导入 ${escapeHtml(formatDate(bgmCatalog.last_import_at))}` : ""}${bgmCatalog.last_export_at ? ` · 最近导出 ${escapeHtml(formatDate(bgmCatalog.last_export_at))}` : ""}</small>
          </div>
          <div class="bgm-catalog-actions">
            <button class="button soft" data-action="import-bgm-catalog" ${bgmComponent.unavailable ? "disabled" : ""}>导入名称库</button>
            <button class="button primary" data-action="export-bgm-catalog" ${bgmComponent.unavailable || Number(bgmStats.named || 0) < 1 ? "disabled" : ""}>导出名称库</button>
          </div>
        </div>
      </section>
      <section class="card info-card span-2">
        <div class="settings-section-title">
          <div><h3>默认视频格式</h3><p>新建计划默认按剪映本次样片的导出规格生成</p></div>
          <span class="status-pill">高质量投放</span>
        </div>
        <div class="format-spec-grid">
          ${formatSpec("封装格式", profile.container)}
          ${formatSpec("视频编码", profile.video_codec)}
          ${formatSpec("编码规格", profile.video_profile)}
          ${formatSpec("视频码率", profile.video_bitrate)}
          ${formatSpec("默认分辨率", profile.resolution)}
          ${formatSpec("帧率", profile.frame_rate)}
          ${formatSpec("像素格式", profile.pixel_format)}
          ${formatSpec("色彩空间", profile.color_space)}
        </div>
      </section>
      <section class="card info-card span-2">
        <div class="settings-section-title"><div><h3>默认音频格式</h3><p>所有素材会统一到同一套音频规格后拼接</p></div></div>
        <div class="format-spec-grid">
          ${formatSpec("音频编码", profile.audio_codec)}
          ${formatSpec("音频码率", profile.audio_bitrate)}
          ${formatSpec("采样率", profile.sample_rate)}
          ${formatSpec("声道", profile.audio_channels)}
          ${formatSpec("网络播放优化", profile.web_optimization)}
        </div>
      </section>
      <section class="card info-card span-2">
        <div class="settings-section-title">
          <div>
            <h3>默认水印信息模板</h3>
            <p>保存后，新建剪辑计划会自动使用这里的备案文字、字号、对齐、行距和覆盖段落。</p>
          </div>
          <button class="button primary" data-action="save-watermark-template" ${state.resourceStatus.watermarkTemplate?.phase === "ready" ? "" : "disabled"}>保存默认模板</button>
        </div>
        <div class="template-settings-head">
          <div class="field">
            <label>模板名称</label>
            <input class="input" data-template-field="name" ${state.resourceStatus.watermarkTemplate?.phase === "ready" ? "" : "disabled"} value="${escapeAttr(template.name)}">
          </div>
          <label class="switch-label template-auto-apply">
            <input type="checkbox" data-template-field="auto_apply" ${state.resourceStatus.watermarkTemplate?.phase === "ready" ? "" : "disabled"} ${template.auto_apply ? "checked" : ""}>
            新建计划自动使用此模板
          </label>
        </div>
        <div class="template-layer-grid">
          ${template.layers.map(watermarkTemplateLayerCard).join("")}
        </div>
        <div class="muted template-help">1080p 默认参考字号：顶部 24px，右侧与底部 20px，剪辑师缩写 28px。剪辑师缩写固定使用右下区域，避免覆盖左下素材资产编码；四层水印均可单独设置距画面边缘像素。</div>
      </section>
      <section class="card info-card span-2">
        <div class="settings-section-title">
          <div><h3>水印素材库</h3><p>素材复制到主机本地并按内容去重，可用于所有新计划。</p></div>
          <button class="button primary" data-action="import-watermark-asset">＋ 导入贴纸或视频</button>
        </div>
        <div class="asset-library-grid">
          ${state.watermarkAssets.map(watermarkAssetCard).join("") || `
            <div class="asset-empty">还没有素材。可以导入 PNG、GIF、APNG 或视频覆层。</div>`}
        </div>
      </section>
      <section class="card info-card"><h3>FFmpeg</h3><div class="path-code">${escapeHtml(system.ffmpeg || "未找到")}</div></section>
      <section class="card info-card"><h3>FFprobe</h3><div class="path-code">${escapeHtml(system.ffprobe || "未找到")}</div></section>
      <section class="card info-card span-2"><h3>项目根目录</h3><div class="path-code">${escapeHtml(system.root)}</div></section>
      <section class="card info-card span-2"><h3>数据库</h3><div class="path-code">${escapeHtml(system.database)}</div></section>
    </div>`);
}

function environmentItemCard(item) {
  const statusText = item.status === "ready" ? "正常" : item.status === "warning" ? "需注意" : "缺少";
  const action = item.status !== "ready"
    ? (item.installable
      ? `<button class="button primary environment-install" data-action="install-environment" data-component="${escapeAttr(item.component)}">安装</button>`
      : `<button class="button ghost environment-install" disabled>安装包未包含</button>`)
    : "";
  return `
    <article class="environment-item ${escapeAttr(item.status)}">
      <div class="environment-item-head">
        <strong>${escapeHtml(item.name)}</strong>
        <span class="status-pill ${escapeAttr(item.status)}">${statusText}</span>
      </div>
      <div class="environment-summary">${escapeHtml(item.summary)}</div>
      <p>${escapeHtml(item.detail)}</p>
      ${item.path ? `<div class="path-code">${escapeHtml(item.path)}</div>` : ""}
      ${action}
    </article>`;
}

function watermarkTemplateLayerCard(layer, index) {
  return `
    <article class="template-layer-card">
      <div class="template-layer-title">
        <strong>${escapeHtml(layer.name || `文字 ${index + 1}`)}</strong>
        <span>${watermarkPositionOptions(layer.position).match(/selected[^>]*>([^<]+)/)?.[1] || "固定位置"}</span>
      </div>
      <div class="field">
        <label>默认文字</label>
        <textarea class="textarea compact" data-template-index="${index}" data-template-layer-field="text">${escapeHtml(layer.text)}</textarea>
      </div>
        <div class="template-control-grid">
        <div class="field">
          <label>位置</label>
          <select class="select" data-template-index="${index}" data-template-layer-field="position">
            ${watermarkPositionOptions(layer.position)}
          </select>
        </div>
        <div class="field">
          <label>字号</label>
          <input type="number" min="1" max="160" class="input" data-template-index="${index}" data-template-layer-field="font_size" data-number value="${layer.font_size}">
        </div>
        <div class="field">
          <label>行距</label>
          <input type="number" min="-80" max="80" class="input" data-template-index="${index}" data-template-layer-field="line_spacing" data-number value="${layer.line_spacing ?? 0}">
        </div>
        <div class="field">
          <label>距画面边缘（像素）</label>
          <input type="number" min="0" max="500" class="input" data-template-index="${index}" data-template-layer-field="margin" data-number value="${layer.margin ?? 0}">
        </div>
        <div class="field">
          <label>X 轴偏移（像素）</label>
          <input type="number" min="-4000" max="4000" step="1" class="input" data-template-index="${index}" data-template-layer-field="offset_x" data-number value="${Number(layer.offset_x || 0)}">
          <span class="muted small">正数向右，负数向左</span>
        </div>
        <div class="field">
          <label>Y 轴偏移（像素）</label>
          <input type="number" min="-4000" max="4000" step="1" class="input" data-template-index="${index}" data-template-layer-field="offset_y" data-number value="${Number(layer.offset_y || 0)}">
          <span class="muted small">正数向下，负数向上</span>
        </div>
        <div class="field">
          <label>文字对齐</label>
          <select class="select" data-template-index="${index}" data-template-layer-field="text_align">
            <option value="left" ${layer.text_align === "left" ? "selected" : ""}>左对齐</option>
            <option value="center" ${layer.text_align === "center" ? "selected" : ""}>居中</option>
            <option value="right" ${layer.text_align === "right" ? "selected" : ""}>右对齐</option>
          </select>
        </div>
        <div class="field">
          <label>覆盖段落</label>
          <select class="select" data-template-index="${index}" data-template-layer-field="segment_scope">
            <option value="all" ${layer.segment_scope === "all" ? "selected" : ""}>A + B 全程</option>
            <option value="a" ${layer.segment_scope === "a" ? "selected" : ""}>仅 A 段</option>
            <option value="b" ${layer.segment_scope === "b" ? "selected" : ""}>仅 B 段</option>
          </select>
        </div>
      </div>
    </article>`;
}

function formatSpec(label, value) {
  return `<div class="format-spec"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`;
}

function watermarkAssetCard(asset) {
  const preview = asset.available === false
    ? `<span class="asset-missing">${escapeHtml(asset.recovery_message || "文件缺失，请重新导入贴纸")}</span>`
    : asset.asset_type === "video"
    ? `<video src="${asset.preview_url}" muted autoplay loop playsinline></video>`
    : `<img src="${asset.preview_url}" alt="${escapeAttr(asset.name)}">`;
  const typeLabel = asset.asset_type === "animated" ? "动态贴纸" : asset.asset_type === "video" ? "视频覆层" : "静态贴纸";
  return `
    <article class="asset-card">
      <div class="asset-preview">${preview}</div>
      <div class="asset-info">
        <strong>${escapeHtml(asset.name)}</strong>
        <span>${typeLabel} · ${asset.width || "?"}×${asset.height || "?"}${asset.has_alpha ? " · 透明" : ""}</span>
      </div>
    </article>`;
}

async function pickMacFolder(initial) {
  return window.AutoCutBrowserFolders.choose(initial || "");
}

async function openFolderPicker(target, mode = "folder") {
  state.folderTarget = target;
  state.pickerMode = mode;
  state.watermarkTarget = mode === "folder" ? null : target;
  const isBgmCache = target === "bgm_cache_folder";
  const settingPath = target?.editorPath;
  const current = settingPath ? state.editorSettings.paths[settingPath] : target === "__shell_folder__" ? "" : isBgmCache
    ? (state.bgmComponent?.custom_root || state.bgmComponent?.roots?.[0] || "")
    : mode === "folder" ? state.wizard[target] : "";
  if (mode === "folder" && macLocal && !windowsLocal) {
    const wizard = state.wizard;
    const soloSource = macSoloWizard() && SOURCE_KEYS.some(key => target === "folder_" + key);
    const selected = await pickMacFolder(soloSource ? wizard.last_source_picker_folder || current : current);
    if (typeof selected === "string" && state.wizard === wizard) {
      if (soloSource) wizard.last_source_picker_folder = selected;
      await applyFolderSelection(target, selected);
    }
    return;
  }
  document.getElementById("pickerTitle").textContent = isBgmCache
    ? "选择剪映音乐缓存文件夹"
    : settingPath === "exports" ? "选择成片导出文件夹"
    : mode === "folder" ? "选择主机素材文件夹"
    : mode === "audio" ? "导入本地音乐" : "导入水印、贴纸或视频覆层";
  document.getElementById("pickerSubtitle").textContent = isBgmCache
    ? "请选择剪映实际存放音乐的 music 文件夹；也可以选择包含该目录的剪映缓存上层文件夹。"
    : settingPath === "exports" ? "成片会按日期保存到这个文件夹。"
    : mode === "folder" ? "只读取所选文件夹当前一层的视频"
    : mode === "audio" ? "选择音乐文件，导入后可在 BGM 库使用。" : "支持 PNG、GIF、APNG 和常用视频；点击文件后复制到本机素材库";
  document.getElementById("chooseCurrentFolder").style.display = mode === "folder" ? "" : "none";
  const modal = document.getElementById("folderModal");
  modal.classList.toggle("solo-asset-picker", macSoloWizard() && mode === "asset");
  modal.classList.remove("hidden");
  if (modal.classList.contains("solo-asset-picker")) modal.querySelector(".icon-button")?.focus();
  if (current && settingPath) {
    try { await loadFolder(current); } catch { await loadDrives(); }
  } else if (current) await loadFolder(current);
  else await loadDrives();
}

async function loadDrives() {
  const drives = await api("/api/filesystem/drives");
  state.folderCurrent = "";
  document.getElementById("folderCurrent").textContent = "选择磁盘";
  document.getElementById("folderGrid").innerHTML = drives.map((drive) => `<button class="folder-item" data-action="open-folder" data-path="${escapeAttr(drive.path)}">▣ ${escapeHtml(drive.name)}</button>`).join("");
}

async function loadFolder(path) {
  const kind = state.pickerMode === "folder" ? "" : `&kind=${encodeURIComponent(state.pickerMode)}`;
  const result = await api(`/api/filesystem/list?path=${encodeURIComponent(path)}${kind}`);
  state.folderCurrent = result.current;
  document.getElementById("folderCurrent").textContent = result.current;
  const folders = result.folders.map((folder) => `<button class="folder-item" data-action="open-folder" data-path="${escapeAttr(folder.path)}">▰ ${escapeHtml(folder.name)}</button>`);
  const files = (result.files || []).map((file) => `<button class="folder-item file-item" data-action="${state.pickerMode === "audio" ? "choose-local-bgm" : "choose-watermark-file"}" data-path="${escapeAttr(file.path)}">▶ ${escapeHtml(file.name)}</button>`);
  document.getElementById("folderGrid").innerHTML = [...folders, ...files].join("")
    || `<div class="muted">${state.pickerMode === "folder" ? "没有子文件夹，可以直接选择当前文件夹。" : "当前文件夹没有支持的水印文件。"}</div>`;
}

async function openSoloFolderPath(input, value = input.value) {
  const segment = input.dataset.soloFolderInput;
  const wizard = state.wizard;
  const target = `folder_${segment}`;
  let path = value.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (path.startsWith("file://")) {
    try {
      const url = new URL(path);
      if (url.host && url.host !== "localhost") throw new Error();
      path = decodeURIComponent(url.pathname);
    } catch { throw new Error("请粘贴有效的本地文件夹地址。"); }
  }
  if (!path || /[\u0000-\u001f]/.test(path)) throw new Error("请粘贴有效的文件夹地址。");
  input.value = path;
  if (path === wizard[target] && wizard[`scan${segment.toUpperCase()}`]) return true;
  await applyFolderSelection(target, path);
  return wizard === state.wizard && wizard[target] === path && Boolean(wizard[`scan${segment.toUpperCase()}`]);
}

async function applyFolderSelection(folderTarget, selected) {
  if (folderTarget && typeof folderTarget === "object" && folderTarget.batchField) {
    const target = folderTarget.index === undefined ? state.batchEditor : state.batchEditor.editors[Number(folderTarget.index)];
    target[folderTarget.batchField] = selected;
    if (folderTarget.batchField === "folder_b") delete target.managedEditorId;
    saveBatchEditor();
    closeFolderPicker(); renderBatchEditor(); return;
  }
  if (folderTarget?.editorPath) {
    state.editorSettings.paths[folderTarget.editorPath] = selected;
    closeFolderPicker(); await renderEditorSettings(false); return;
  }
  if (folderTarget === "bgm_cache_folder") {
    state.bgmComponent = await cBridgeApi("/api/cbridge/bgm/cache-path", {
      method: "POST", body: { path: selected },
    });
    closeFolderPicker();
    toast(`剪映音乐缓存位置已保存：${state.bgmComponent.custom_root}`, "success", 7000);
    await renderSettings();
    return;
  }
  const wizard = state.wizard;
  wizard[folderTarget] = selected;
  const materialFolder = SOURCE_KEYS.map(key => `folder_${key}`).includes(folderTarget);
  const segment = materialFolder ? folderTarget.slice(-1) : "";
  if (materialFolder) {
    invalidateWizardSourceScan(segment);
    state.wizard[`scan${segment.toUpperCase()}`] = null;
    state.wizard.materialSelections[segment] = null;
    delete state.wizard.materialSelectionMissing?.[segment];
    state.wizard.materialScanErrors[segment] = "";
    state.wizard.excluded_combinations = [];
    state.wizard.preview = null;
    syncWizardPreviewMedia();
  }
  if (SOURCE_KEYS.map(key => `folder_${key}`).includes(folderTarget)) invalidatePreparedC();
  closeFolderPicker();
  recordSoloDraftEdit();
  if (materialFolder) {
    try {
      await scanSingleWizardSource(segment, false);
    } catch (error) {
      if (state.wizard === wizard && wizard[folderTarget] === selected) {
        wizard.materialScanErrors[segment] = error.message || "文件夹读取失败";
      }
    }
  }
  if (state.wizard === wizard && state.view === "new") renderWizard();
}

function closeFolderPicker() {
  const modal = document.getElementById("folderModal");
  modal.classList.add("hidden");
  if (modal.classList.contains("solo-asset-picker")) {
    const index = state.wizard.watermarks.indexOf(state.watermarkTarget?.layer);
    document.querySelector(`[data-action="import-watermark-asset"][data-layer-index="${index}"]`)?.focus({ preventScroll: true });
  }
  modal.classList.remove("solo-asset-picker");
}

function updateWatermarkPreview() {
  const current = document.querySelector(".watermark-preview");
  if (!current) return;
  if (macSoloWizard()) {
    const template = document.createElement("template");
    template.innerHTML = watermarkPreview();
    patchContent(current, template.content.firstElementChild);
    syncSoloWatermarkPlayback();
    return;
  }
  current.querySelectorAll("video, audio").forEach(media => { media.pause(); replacePreviewSource(media, ""); });
  current.outerHTML = watermarkPreview();
}

function selectWatermarkLayer(index) {
  if (index !== null && (!Number.isInteger(index) || !state.wizard?.watermarks?.[index])) return;
  state.activeWatermarkLayer = index;
  document.querySelectorAll("[data-watermark-layer-index]").forEach((element) => {
    element.classList.toggle("is-active", Number(element.dataset.watermarkLayerIndex) === index);
  });
  document.querySelectorAll("[data-watermark-card-index]").forEach((element) => {
    const active = Number(element.dataset.watermarkCardIndex) === index;
    element.classList.toggle("active-edit", active);
    if (macSoloWizard()) {
      element.querySelector("[data-action='edit-watermark-layer']")?.setAttribute("aria-expanded", String(active));
      const fields = element.querySelector(".watermark-fields");
      if (fields) fields.hidden = !active;
    }
  });
}

function watermarkCanvasDimensions() {
  return state.wizard?.resolution === "720x1280" ? [720, 1280] : [1080, 1920];
}

function syncWatermarkEditorField(index, field, value) {
  const input = document.querySelector(`[data-layer-index="${index}"][data-layer-field="${field}"]`);
  if (input) input.value = String(value);
}

function beginWatermarkGesture(event) {
  if (event.button !== 0) return;
  const element = event.target.closest?.(".canvas-editable-layer");
  if (!element || !element.closest(".preview-canvas")) return;
  const index = Number(element.dataset.watermarkLayerIndex);
  const layer = state.wizard?.watermarks?.[index];
  if (!layer) return;
  selectWatermarkLayer(index);
  if (element.classList.contains("canvas-full")) return;
  const canvas = element.closest(".preview-canvas");
  const canvasRect = canvas.getBoundingClientRect();
  const layerRect = element.getBoundingClientRect();
  const resize = Boolean(event.target.closest(".canvas-resize-handle"));
  const centerX = layerRect.left + layerRect.width / 2;
  const centerY = layerRect.top + layerRect.height / 2;
  state.watermarkGesture = {
    pointerId: event.pointerId,
    element,
    canvasRect,
    index,
    mode: resize ? "resize" : "move",
    startX: event.clientX,
    startY: event.clientY,
    startOffsetX: Number(layer.offset_x || 0),
    startOffsetY: Number(layer.offset_y || 0),
    startFontSize: Math.max(1, Number(layer.font_size || 1)),
    startSizePct: Math.max(1, Number(layer.size_pct || 1)),
    startDistance: Math.max(8, Math.hypot(event.clientX - centerX, event.clientY - centerY)),
    centerX,
    centerY,
  };
  element.classList.add("is-manipulating");
  element.setPointerCapture?.(event.pointerId);
  document.body.classList.add("watermark-dragging");
  event.preventDefault();
}

function moveWatermarkGesture(event) {
  const gesture = state.watermarkGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  const layer = state.wizard?.watermarks?.[gesture.index];
  if (!layer) return;
  const [canvasWidth, canvasHeight] = watermarkCanvasDimensions();
  if (gesture.mode === "move") {
    const nextX = Math.max(-4000, Math.min(4000, Math.round(
      gesture.startOffsetX + (event.clientX - gesture.startX) * canvasWidth / gesture.canvasRect.width
    )));
    const nextY = Math.max(-4000, Math.min(4000, Math.round(
      gesture.startOffsetY + (event.clientY - gesture.startY) * canvasHeight / gesture.canvasRect.height
    )));
    layer.offset_x = nextX;
    layer.offset_y = nextY;
    gesture.element.style.setProperty("--wm-offset-x", `${nextX / canvasWidth * 100}%`);
    gesture.element.style.setProperty("--wm-offset-y", `${nextY / canvasHeight * 100}%`);
    syncWatermarkEditorField(gesture.index, "offset_x", nextX);
    syncWatermarkEditorField(gesture.index, "offset_y", nextY);
  } else {
    const distance = Math.max(1, Math.hypot(event.clientX - gesture.centerX, event.clientY - gesture.centerY));
    const ratio = distance / gesture.startDistance;
    if (["text", "datetime"].includes(layer.type)) {
      const fontSize = Math.max(1, Math.min(160, Math.round(gesture.startFontSize * ratio)));
      layer.font_size = fontSize;
      const textSize = watermarkPreviewTextSize(fontSize, layer.line_spacing);
      gesture.element.style.fontSize = textSize.size;
      gesture.element.style.lineHeight = textSize.lineHeight;
      syncWatermarkEditorField(gesture.index, "font_size", fontSize);
    } else {
      const sizePct = Math.max(1, Math.min(100, Math.round(gesture.startSizePct * ratio)));
      layer.size_pct = sizePct;
      gesture.element.style.width = `${sizePct}%`;
      syncWatermarkEditorField(gesture.index, "size_pct", sizePct);
    }
  }
  invalidatePreparedC();
  event.preventDefault();
}

function finishWatermarkGesture(event) {
  const gesture = state.watermarkGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  gesture.element.classList.remove("is-manipulating");
  try { gesture.element.releasePointerCapture?.(event.pointerId); } catch {}
  state.watermarkGesture = null;
  document.body.classList.remove("watermark-dragging");
  updateWatermarkPreview();
  recordSoloDraftEdit();
}

document.addEventListener("pointerdown", beginWatermarkGesture);
document.addEventListener("pointermove", moveWatermarkGesture);
document.addEventListener("pointerup", finishWatermarkGesture);
document.addEventListener("pointercancel", finishWatermarkGesture);
document.addEventListener("focusin", (event) => {
  const card = event.target.closest?.("[data-watermark-card-index]");
  if (card && !macSoloWizard()) selectWatermarkLayer(Number(card.dataset.watermarkCardIndex));
});

async function openObsidianPlan() {
  if (!state.planId) throw new Error("请先选择剪辑计划。");
  const result = await api(`/api/plans/${state.planId}/obsidian`);
  window.location.href = result.uri;
}

function openProjectIndex() {
  const path = `${state.system?.root || "D:\\autocut"}\\00-项目索引.md`;
  window.location.href = `obsidian://open?path=${encodeURIComponent(path)}`;
}

const workbenchAccount = document.getElementById("workbenchAccount");
const workbenchAccountTrigger = document.getElementById("workbenchAccountTrigger");
const workbenchExitScreen = document.getElementById("workbenchExitScreen");
const WORKBENCH_EXIT_KEY = "autocut.workbenchExited";

function readWorkbenchExit() {
  try { return sessionStorage.getItem(WORKBENCH_EXIT_KEY) === "1"; }
  catch { return false; }
}

function setWorkbenchExit(exited) {
  try {
    if (exited) sessionStorage.setItem(WORKBENCH_EXIT_KEY, "1");
    else sessionStorage.removeItem(WORKBENCH_EXIT_KEY);
  } catch {}
}

function renderWorkbenchExit() {
  state.view = "exited";
  document.querySelector(".app-shell").hidden = true;
  workbenchExitScreen.hidden = false;
  document.getElementById("workbenchResume").focus();
}

document.addEventListener("pointerdown", event => {
  if (workbenchAccount.open && !workbenchAccount.contains(event.target)) workbenchAccount.open = false;
});
workbenchAccount.addEventListener("focusout", event => {
  if (event.relatedTarget && !workbenchAccount.contains(event.relatedTarget)) workbenchAccount.open = false;
});
workbenchAccount.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !workbenchAccount.open) return;
  event.preventDefault();
  event.stopPropagation();
  workbenchAccount.open = false;
  workbenchAccountTrigger.focus();
});
workbenchAccount.addEventListener("click", event => {
  if (!event.target.closest(".account-action[href]")) return;
  workbenchAccount.open = false;
  workbenchAccountTrigger.focus();
});
document.getElementById("workbenchSignOut").addEventListener("click", async () => {
  workbenchAccount.open = false;
  if (state.busy || (state.wizard && soloWizardNavigation === state.wizard)) {
    toast("当前操作正在处理，请完成后再退出。", "info");
    return;
  }
  if (state.view === "push" && window.AutoCutPush.hasUnsavedChanges() && !window.confirm("当前推送设置尚未保存。确定退出吗？")) {
    workbenchAccountTrigger.focus();
    return;
  }
  try {
    if (macSoloWizard()) await saveSoloDraft();
    window.AutoCutPush.destroy();
    planViewRequest += 1;
    queueViewRequest += 1;
    setWorkbenchExit(true);
    renderWorkbenchExit();
  } catch (error) {
    toast(error.message, "error");
    workbenchAccountTrigger.focus();
  }
});
document.getElementById("workbenchResume").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  setWorkbenchExit(false);
  try {
    state.view = "";
    document.querySelector(".app-shell").hidden = false;
    workbenchExitScreen.hidden = true;
    await bootstrap();
    document.querySelector('#navList [aria-current="page"]')?.focus();
  } finally {
    button.disabled = false;
  }
});

const sidebarNav = document.getElementById("navList");
sidebarNav.addEventListener("click", async event => {
  const button = event.target.closest("[data-view]");
  if (!button || sidebarNav.getAttribute("aria-busy") === "true") return;
  const view = button.dataset.view;
  if (view === state.view) return;
  sidebarNav.setAttribute("aria-busy", "true");
  button.classList.add("is-navigating");
  try {
    if (macLocal && view === "new") await enterSoloWizard();
    else await navigate(view);
  } catch (error) {
    toast(error.message, "error");
  } finally {
    sidebarNav.removeAttribute("aria-busy");
    button.classList.remove("is-navigating");
  }
});

document.addEventListener("input", (event) => {
  const element = event.target;
  if (element.id === "macPushSearch" && state.view === "push") {
    macPushView.query = element.value;
    renderMacPushList();
    return;
  }
  if (element.id === "macQueueSearch" && state.view === "queue") {
    macQueueQuery = element.value;
    void renderMacQueue(false, true);
    return;
  }
  if (element.matches("[data-watermark-volume]")) {
    state.wizard.watermarkPlaybackVolume = Number(element.value);
    state.wizard.watermarkPlaybackMuted = false;
    syncSoloWatermarkPlayback();
    return;
  }
  if (element.matches("[data-watermark-seek]")) {
    const video = element.closest(".watermark-player").querySelector(".canvas-source");
    if (Number.isFinite(video.duration)) video.currentTime = Number(element.value);
    return;
  }
  if (element.id === 'cloudBatchSearch') { cloudBatchPicker().query = element.value; return; }
  if (element.dataset?.batchField && state.batchEditor && !state.batchEditor.prepared) {
    const target = element.dataset.batchIndex === undefined ? state.batchEditor : state.batchEditor.editors[Number(element.dataset.batchIndex)];
    if (target) { target[element.dataset.batchField] = element.value; if (element.dataset.batchField === "folder_b") delete target.managedEditorId; }
    try { saveBatchEditor(); } catch { toast("无法保存剪辑师配置，请检查浏览器存储空间。", "error"); }
    return;
  }
  if (element.id === "folderHistorySearch" && state.folderHistoryPicker) {
    state.folderHistoryPicker.query = element.value;
    renderFolderHistoryItems();
    return;
  }
  if (element.dataset?.transitionDuration) {
    const edge = element.dataset.transitionDuration;
    const value = Number(element.value);
    if (state.wizard.transitions[edge] && Number.isFinite(value)) {
      state.wizard.transitions[edge].duration = Math.min(3, Math.max(0.1, value));
      invalidatePreparedC();
    }
  }
  if (element.dataset?.wizard) {
    if (element.dataset.wizard === "start_sequence") setSoloStartSequenceError("");
    state.wizard[element.dataset.wizard] = element.value;
    if ([...SOURCE_KEYS.map(key => `folder_${key}`), "transition_type", "resolution"].includes(element.dataset.wizard)) invalidatePreparedC();
    if (SOURCE_KEYS.map(key => `folder_${key}`).includes(element.dataset.wizard)) {
      const segment = element.dataset.wizard.slice(-1);
      state.wizard[`scan${segment.toUpperCase()}`] = null;
      state.wizard.materialSelections[segment] = null;
      delete state.wizard.materialSelectionMissing?.[segment];
      state.wizard.materialScanErrors[segment] = "";
      state.wizard.excluded_combinations = [];
      state.wizard.preview = null;
      syncWizardPreviewMedia();
      scheduleWizardFolderScan(segment);
    }
  }
  if (element.dataset?.wizardNumber) {
    if (element.id === "soloFirstBatchCount") {
      state.wizard.solo_first_batch_edited = true;
      setSoloFirstBatchError("");
    }
    state.wizard[element.dataset.wizardNumber] = element.id === "soloFirstBatchCount" && !element.value ? null : Number(element.value);
    if (element.dataset.wizardNumber === 'target_count' && state.wizard.priority_preset === 'custom_fixed') state.wizard.first_batch_count = Math.min(Number(state.wizard.first_batch_count)||0,Number(element.value));
    if (["original_audio_volume", "music_overlap_seconds"].includes(element.dataset.wizardNumber)) invalidatePreparedC();
    if (element.dataset.wizardNumber === "original_audio_volume") [0, 1].forEach((slot) => updateMixPreviewVolumes(slot));
  }
  if (element.dataset?.musicField !== undefined && element.dataset?.musicSlot !== undefined) {
    const slot = Number(element.dataset.musicSlot);
    const track = musicTrack(slot);
    track[element.dataset.musicField] = element.type === "number" ? Number(element.value) : element.value;
    invalidatePreparedC();
    if (element.dataset.musicField === "volume") updateMixPreviewVolumes(slot);
    if (element.dataset.musicField === "preview_segment") syncMixPreviewSource(slot);
  }
  if (element.dataset?.templateField && element.type !== "checkbox" && state.watermarkTemplate) {
    state.watermarkTemplate[element.dataset.templateField] = element.value;
  }
  if (element.dataset?.templateIndex !== undefined && element.dataset?.templateLayerField && state.watermarkTemplate) {
    const value = element.dataset.number !== undefined ? Number(element.value) : element.value;
    state.watermarkTemplate.layers[Number(element.dataset.templateIndex)][element.dataset.templateLayerField] = value;
  }
  if (element.dataset?.layerIndex !== undefined && element.dataset?.layerField && element.type !== "checkbox" && element.dataset.layerField !== "asset_id") {
    const value = element.dataset.number !== undefined ? Number(element.value) : element.value;
    state.wizard.watermarks[Number(element.dataset.layerIndex)][element.dataset.layerField] = value;
    updateWatermarkPreview();
  }
  if (element.matches("[data-wizard], [data-wizard-number], [data-transition-duration], [data-music-field], [data-layer-field]")) recordSoloDraftEdit();
});

function positionSoloPicker(picker) {
  const trigger = picker.querySelector("summary");
  const popup = picker.querySelector(".solo-catalog-menu");
  if (!trigger || !popup) return;
  const gap = 8;
  const fullscreen = document.fullscreenElement?.contains(picker);
  const top = fullscreen ? 0 : (document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0);
  const bottom = fullscreen ? window.innerHeight : (document.querySelector(".mac-solo-wizard .wizard-footer")?.getBoundingClientRect().top ?? window.innerHeight);
  const rect = trigger.getBoundingClientRect();
  const before = Math.max(0, rect.top - top - gap);
  const after = Math.max(0, bottom - rect.bottom - gap);
  picker.style.removeProperty("--solo-menu-available");
  const openAbove = after < popup.getBoundingClientRect().height && before > after;
  picker.classList.toggle("opens-above", openAbove);
  picker.style.setProperty("--solo-menu-available", `${Math.max(gap, openAbove ? before : after)}px`);
  if (picker.matches(".mac-timing-hint")) {
    const sidebarRight = document.querySelector(".sidebar")?.getBoundingClientRect().right ?? 0;
    const left = Math.max(sidebarRight + 8, Math.min(window.innerWidth - popup.offsetWidth - 8, rect.left));
    popup.style.left = `${left}px`;
    popup.style.top = openAbove ? "auto" : `${rect.bottom + gap}px`;
    popup.style.bottom = openAbove ? `${window.innerHeight - rect.top + gap}px` : "auto";
    popup.dataset.positioned = "true";
  }
}

document.addEventListener("toggle", event => {
  const picker = event.target;
  if (picker.matches?.(".mac-timing-hint:not([open])")) picker.querySelector(".solo-catalog-menu")?.removeAttribute("data-positioned");
  if (!picker.matches?.("[data-solo-catalog][open]")) return;
  document.querySelectorAll("[data-solo-catalog][open]").forEach(item => { if (item !== picker) item.open = false; });
  if (picker.dataset.soloCatalog === "category") renderSoloProducts(picker, Number(state.wizard.starion_auto_ui.category_index || 0));
  positionSoloPicker(picker);
}, true);

document.addEventListener("scroll", event => {
  if (event.target?.closest?.(".mac-timing-hint")) return;
  const picker = document.querySelector(".mac-timing-hint[open]");
  if (picker) positionSoloPicker(picker);
}, true);

window.addEventListener("resize", () => {
  const picker = document.querySelector("[data-solo-catalog][open]");
  if (picker) positionSoloPicker(picker);
  document.querySelectorAll(".solo-number-warning:not([hidden])").forEach(positionSoloNumberWarning);
});

document.addEventListener("focusout", event => {
  const picker = event.target.closest?.("[data-solo-catalog][open]");
  if (picker && event.relatedTarget && !picker.contains(event.relatedTarget)) picker.open = false;
});

document.addEventListener("pointerdown", event => {
  document.querySelectorAll("[data-solo-catalog][open]").forEach(picker => {
    if (!picker.contains(event.target)) picker.open = false;
  });
}, true);

document.addEventListener("keydown", async (event) => {
  if (document.querySelector("dialog.solo-draft-dialog:modal")) return;
  const catalog = document.querySelector("[data-solo-catalog][open]");
  if (event.key === "Escape" && catalog) {
    event.preventDefault();
    catalog.open = false;
    catalog.querySelector("summary").focus({ preventScroll: true });
    return;
  }
  const activeDialog = state.overlengthPicker ? ["overlengthPickerModal", closeOverlengthPicker]
    : state.folderHistoryPicker ? ["folderHistoryModal", closeFolderHistory]
    : macSoloWizard() && state.materialPicker ? ["materialPickerModal", closeMaterialPicker]
    : macSoloWizard() && state.sourceMaterialPicker ? ["sourceMaterialPickerModal", closeSourceMaterialPicker]
    : macSoloWizard() && document.querySelector("#folderModal.solo-asset-picker:not(.hidden)") ? ["folderModal", closeFolderPicker]
    : null;
  if (activeDialog) {
    const [id, close] = activeDialog;
    if (event.key === "Escape") { event.preventDefault(); close(); return; }
    if (event.key === "Tab") {
      const dialog = document.getElementById(id);
      const controls = [...(dialog?.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)") || [])].filter(el => el.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    }
  }
  if (event.key === "Escape" && event.target?.matches('[data-wizard="start_sequence"], #soloFirstBatchCount')) {
    const warning = document.getElementById(event.target.id === "soloFirstBatchCount" ? "soloFirstBatchError" : "soloStartSequenceError");
    if (warning && !warning.hidden) {
      warning.hidden = true;
      event.preventDefault();
      return;
    }
  }
  if (event.key === "Enter" && !event.isComposing && event.target?.matches("[data-solo-folder-input]")) {
    event.preventDefault();
    event.target.closest(".solo-folder-path-row")?.querySelector('[data-action="open-solo-folder-path"]')?.click();
    return;
  }
  if (event.key === "Enter" && event.target?.id === "bgmLibrarySearch") {
    event.preventDefault();
    state.bgmLibrary.query = event.target.value.trim();
    try { await loadBgmLibrary(); } catch (error) { toast(error.message, "error"); }
  }
});

document.addEventListener("change", async (event) => {
  const element = event.target;
  const demoSection = element.dataset?.demoSection;
  if (demoSection === "queue" || demoSection === "push") {
    if (demoSection !== state.view || document.querySelector(".mac-queue-screen button.is-pending")) {
      element.checked = Boolean(macDemoSessions[demoSection]);
      return;
    }
    macDemoSessions[demoSection] = element.checked ? crypto.randomUUID() : null;
    resetMacOwnerFilter(demoSection);
    main('<div class="loading-card">正在读取记录…</div>');
    if (demoSection === "queue") {
      macQueueSnapshot = null;
      state.plan = null;
      macPlanBatch = null;
      macQueueFilter = "all";
      macQueueQuery = "";
      await renderMacQueue();
    } else {
      macPushView.filter = "all";
      macPushView.query = "";
      await renderMacPush();
    }
    document.querySelector(`[data-demo-section="${demoSection}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (macSoloWizard() && element.dataset?.wizard === "start_sequence" && /^\d{1,9}$/.test(element.value)) {
    state.wizard.start_sequence = element.value = formatExportSequence(element.value);
    recordSoloDraftEdit();
    return;
  }
  if (element.dataset?.wizard === "editor_initials" && macSoloWizard()) {
    try {
      const pending = rememberSoloInitials(state.wizard, element.value);
      element.value = state.wizard.editor_initials;
      updateWatermarkPreview();
      await pending;
    } catch (error) { toast(error.message, "error"); }
    finally { recordSoloDraftEdit(); }
    return;
  }
  try {
    if (element.dataset?.starionAuto && state.wizard?.starion_auto_ui) {
      const auto = state.wizard.starion_auto_ui, key = element.dataset.starionAuto;
      auto.touched = true;
      if (key === "enabled") auto.enabled = element.checked;
      else if (["category_index", "product_index", "type_index"].includes(key)) { auto[key] = element.value; if (key === "category_index") auto.product_index = ""; }
      if (state.view === "batch") renderBatchEditor(); else renderWizard();
      return;
    }
    if (element.dataset?.fixedGroup !== undefined) {
      const selected = new Set(state.wizard.fixed_groups || ['a']);
      if (element.checked) selected.add(element.dataset.fixedGroup); else selected.delete(element.dataset.fixedGroup);
      state.wizard.fixed_groups = enabledSourceSegments(state.wizard).filter(key=>selected.has(key));
      if (macSoloWizard()) {
        if (!state.wizard.solo_first_batch_edited) state.wizard.first_batch_count = Math.min(20, theoreticalCombinationCount(state.wizard));
        renderWizard();
        return;
      }
      if (state.wizard.targetMode === 'all') {
        state.wizard.target_count = theoreticalCombinationCount(state.wizard);
        state.wizard.first_batch_count = Math.min(state.wizard.first_batch_count,state.wizard.target_count);
      }
      await refreshWizardPreview();
      renderWizard();
      return;
    }
    if (state.overlengthPicker && (element.id === "overlengthSelectAll" || element.dataset?.overlengthIndex !== undefined)) {
      const picker = state.overlengthPicker;
      if (picker.busy || picker.loading) return;
      if (element.id === "overlengthSelectAll") picker.selected = element.checked ? new Set(overlengthEntries(picker).map(entry => entry.index)) : new Set();
      else {
        const index = Number(element.dataset.overlengthIndex);
        if (element.checked) picker.selected.add(index); else picker.selected.delete(index);
      }
      document.querySelectorAll('#overlengthPickerModal [data-overlength-index]').forEach(checkbox => {
        checkbox.checked = picker.selected.has(Number(checkbox.dataset.overlengthIndex));
        checkbox.closest('.overlength-row')?.classList.toggle('is-selected', checkbox.checked);
      });
      syncOverlengthSelection();
      return;
    }
    if (element.id === "sourcePickerSelectAll" && state.sourceMaterialPicker) {
      const picker = state.sourceMaterialPicker;
      picker.draft = element.checked
        ? new Set(allMaterialItemsForSegment(picker.segment).map((item) => materialPathKey(materialItemPath(item, picker.segment))))
        : new Set();
      renderSourcePickerChoices();
    } else if (element.id === "musicScopeAll") {
      document.querySelectorAll("[data-music-segment]:not(:disabled)").forEach((checkbox) => { checkbox.checked = element.checked; });
    } else if (element.dataset?.musicSegment !== undefined) {
      const boxes = [...document.querySelectorAll("[data-music-segment]:not(:disabled)")];
      const all = document.getElementById("musicScopeAll");
      if (all) all.checked = boxes.length > 0 && boxes.every((checkbox) => checkbox.checked);
    }
    if (element.dataset?.wizard) {
      state.wizard[element.dataset.wizard] = element.value;
      if ([...SOURCE_KEYS.map(key => `folder_${key}`), "transition_type", "resolution"].includes(element.dataset.wizard)) invalidatePreparedC();
      if (SOURCE_KEYS.map(key => `folder_${key}`).includes(element.dataset.wizard)) {
        const segment = element.dataset.wizard.slice(-1);
        state.wizard[`scan${segment.toUpperCase()}`] = null;
        state.wizard.materialSelections[segment] = null;
        delete state.wizard.materialSelectionMissing?.[segment];
        state.wizard.materialScanErrors[segment] = "";
        state.wizard.excluded_combinations = [];
        state.wizard.preview = null;
        syncWizardPreviewMedia();
        scheduleWizardFolderScan(segment, 50);
      }
      if (element.dataset.wizard === "targetMode") {
        if (element.value === "all" && state.wizard.preview) {
          state.wizard.target_count = state.wizard.preview.theoretical_count;
          state.wizard.first_batch_count = Math.min(state.wizard.first_batch_count, state.wizard.target_count);
        }
        renderWizard();
      }
      if (element.dataset.wizard === "watermarkSchemeId") {
        document.querySelectorAll('[data-action="apply-saved-watermark-preset"], [data-action="delete-watermark-preset"]')
          .forEach(button => { button.disabled = !element.value; });
      }
    }
    if (element.dataset?.layerIndex !== undefined && element.dataset?.layerField) {
      const value = element.type === "checkbox"
        ? element.checked
        : (element.dataset.number !== undefined ? Number(element.value) : element.value);
      setWatermarkLayerField(Number(element.dataset.layerIndex), element.dataset.layerField, value);
      renderWizard();
    }
    if (element.dataset?.templateField && element.type === "checkbox" && state.watermarkTemplate) {
      state.watermarkTemplate[element.dataset.templateField] = element.checked;
    }
    if (element.dataset?.templateIndex !== undefined && element.dataset?.templateLayerField && state.watermarkTemplate) {
      const value = element.dataset.number !== undefined ? Number(element.value) : element.value;
      state.watermarkTemplate.layers[Number(element.dataset.templateIndex)][element.dataset.templateLayerField] = value;
    }
    if (element.id === "planSelect") {
      state.planId = Number(element.value);
      localStorage.setItem("autocut.planId", String(state.planId));
      state.selectedCombo = null;
      state.bulkSelectMode = false;
      state.bulkSelectedComboIds = new Set();
      await reloadPlans();
      await renderView();
    }
  } catch (error) {
    toast(error.message, "error");
  } finally {
    if (element.matches("[data-wizard], [data-fixed-group], [data-layer-field], [data-starion-auto]")) recordSoloDraftEdit();
  }
});

const soloDraftActions = new Set([
  "add-source-group", "remove-source-group", "clear-wizard-source", "choose-folder-history",
  "browse-folder", "choose-folder", "confirm-source-material-picker", "rescan-wizard-source",
  "sync-first-batch", "select-preset", "refresh-preview", "choose-preview-material",
  "delete-preview-combination", "deduplicate-preview", "delete-overlength", "replace-overlength",
  "toggle-combination-lock", "choose-bgm-track", "save-music-scope", "remove-music",
  "select-edge-transition", "select-watermark-preset", "apply-saved-watermark-preset",
  "add-watermark-layer", "remove-watermark-layer", "preview-watermark-segment",
]);

document.addEventListener("click", async (event) => {
  const watermarkCard = event.target.closest?.("[data-watermark-card-index]");
  if (watermarkCard && !macSoloWizard()) selectWatermarkLayer(Number(watermarkCard.dataset.watermarkCardIndex));
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const useFeedback = !["mac-select-batch-combo", "wizard-step", "edit-watermark-layer", "fullscreen-watermark-preview", "toggle-watermark-playback", "toggle-watermark-mute"].includes(action);
  if (useFeedback && !beginButtonFeedback(button)) return;
  const wizardAtClick = macSoloWizard() ? state.wizard : null;
  const createPlanClickedAt = action === "create-plan" ? Date.now() : undefined;
  if (useFeedback) await nextVisualFrame();
  try {
    if (["solo-category-parent", "solo-category-product", "solo-video-type", "solo-export-option"].includes(action)) {
      selectSoloCatalogOption(button);
    } else if (action === "solo-watermark-rate") {
      state.wizard.watermarkPlaybackRate = Number(button.dataset.value);
      const picker = button.closest("[data-solo-catalog]");
      picker.open = false;
      updateWatermarkPreview();
      recordSoloDraftEdit();
      document.getElementById("soloPreviewRate")?.focus({ preventScroll: true });
    } else if (action === "solo-watermark-option") {
      const { layerIndex, layerField, value } = button.dataset;
      setWatermarkLayerField(Number(layerIndex), layerField, value);
      recordSoloDraftEdit();
      renderWizard();
      document.getElementById(`watermark-field-${layerIndex}-${layerField}`)?.focus({ preventScroll: true });
    } else if (action === "editor-settings-retry") {
      await renderEditorSettings();
    } else if (action === "editor-folder") {
      collectEditorSettings(); await openFolderPicker({editorPath:button.dataset.field});
    } else if (action === "editor-add") {
      collectEditorSettings(); state.editorSettings.editors.push({name:"", initials:""}); await renderEditorSettings(false);
    } else if (action === "editor-remove") {
      collectEditorSettings(); state.editorSettings.editors.splice(Number(button.dataset.index), 1); await renderEditorSettings(false);
    } else if (action === "editor-copy") {
      const link = state.editorSettings.editors[Number(button.dataset.index)]?.link;
      if (!link) throw new Error("请先保存设置，生成私密链接。");
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(link);
      else { const input = document.createElement("textarea"); input.value = link; document.body.appendChild(input); input.select(); const copied = document.execCommand("copy"); input.remove(); if (!copied) throw new Error("复制失败，请重试。"); }
      toast("私密链接已复制", "success");
    } else if (action === "editor-save") {
      collectEditorSettings();
      const d = state.editorSettings;
      if (d.editors.some(e => !e.name.trim() || !e.initials.trim())) throw new Error("请填写每位剪辑师的姓名和署名缩写。");
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(d.activationTime)) throw new Error("请填写有效的内核生效时间。");
      const payload = {paths:d.paths, activationTime:d.activationTime, editors:d.editors.map(({id,name,initials})=>({...(id ? {id} : {}),name:name.trim(),initials:initials.trim()})), lan:{enabled:d.lan.enabled,address:d.lan.address,port:d.lan.port}};
      const saved = await api("/api/editor-settings", {method:"PUT", body:payload});
      if (!saved?.paths || !Array.isArray(saved.editors) || !saved.lan) throw new Error("保存结果不完整，请重新读取设置。");
      state.editorSettings = saved;
      await renderEditorSettings(false);
      document.querySelector("#editorAutomation .automation-body")?.dispatchEvent(new Event("editor-activation-saved"));
      toast("剪辑设置已保存", "success");
    } else if (action === 'batch-source-cloud') {
      state.batchEditor.cloudMode = true; saveBatchEditor();
      await loadCloudBatchPage(1);
    } else if (action === 'batch-source-local') {
      state.batchEditor.cloudMode = false; saveBatchEditor(); renderBatchEditor();
    } else if (action === 'cloud-search' || action === 'cloud-retry') {
      await loadCloudBatchPage(1);
    } else if (action === 'cloud-prev' || action === 'cloud-next') {
      await loadCloudBatchPage(cloudBatchPicker().page + (action === 'cloud-next' ? 1 : -1));
    } else if (action === 'cloud-toggle') {
      const p = cloudBatchPicker(), item = p.items[Number(button.dataset.index)];
      if (p.phase !== 'ready' || item?.id == null || !item.name) throw new Error('素材信息不完整，请重新读取。');
      const id = String(item.id);
      if (p.selected[id]) delete p.selected[id]; else p.selected[id] = {id:item.id, name:item.name};
      renderBatchEditor();
    } else if (action === "batch-toggle-editors") {
      state.batchEditor.editorSettingsOpen = !state.batchEditor.editorSettingsOpen;
      saveBatchEditor(); renderBatchEditor();
    } else if (action === "batch-add") {
      state.batchEditor.editors.push({name:"",folder_b:"",preset:""});
      saveBatchEditor();
      renderBatchEditor();
    } else if (action === "batch-remove") {
      state.batchEditor.editors.splice(Number(button.dataset.index), 1);
      saveBatchEditor();
      renderBatchEditor();
    } else if (action === "batch-folder") {
      const {field, index} = button.dataset;
      const target = index === undefined ? state.batchEditor : state.batchEditor.editors[Number(index)];
      const folderTarget = {batchField:field, index};
      if (macLocal && !windowsLocal) {
        const selected = await pickMacFolder(target[field]);
        if (typeof selected === "string") await applyFolderSelection(folderTarget, selected);
        return;
      }
      state.folderTarget = folderTarget;
      state.pickerMode = "folder";
      document.getElementById("pickerTitle").textContent = "选择文件夹";
      document.getElementById("pickerSubtitle").textContent = "进入目标文件夹后选择当前文件夹。";
      document.getElementById("chooseCurrentFolder").style.display = "";
      document.getElementById("folderModal").classList.remove("hidden");
      await loadDrives();
    } else if (action === "view-local-queue") {
      await navigate("queue");
      window.scrollTo(0, 0);
    } else if (action === "open-batch-output") {
      await api("/api/mac/output-folder", {method:"POST", body:{path:state.batchEditor.output_dir.trim()}});
    } else if (action === "play-local-output") {
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.style.cssText = "display:block;max-width:100%;max-height:420px;margin-top:8px";
      video.src = "/api/mac/outputs/" + encodeURIComponent(button.dataset.id);
      button.closest(".test-dashboard-video").append(video);
      button.hidden = true;
      video.addEventListener("error", () => {
        video.remove(); button.hidden = false;
        toast(`成片暂时无法播放，请在 ${localFileBrowser} 中查看。`, "error");
      });
      void video.play().catch(() => {});
    } else if (action === "retry-local-output") {
      await api("/api/mac/combinations/" + encodeURIComponent(button.dataset.id) + "/retry", {method:"POST", body:{}});
      toast("已加入生成队列。", "success");
      await renderTestDashboard();
    } else if (action === "bind-local-push-receipt") {
      const input = button.closest(".receipt-binding").querySelector("[data-receipt-film-id]");
      const id = input.value.trim();
      if (!/^[a-f0-9]{24}$/.test(id)) { toast("请输入 24 位星策成片 ID。", "error"); input.focus(); return; }
      button.disabled = true;
      try {
        const result = await api("/api/starion/push/receipts", {method:"POST", body:{combination_id:button.dataset.id,film_id:id},timeoutMs:130000});
        toast(result.created ? "已核对并关联星策成片。" : "这条回执已关联。", "success");
        await renderTestDashboard();
      } finally { button.disabled = false; }
    } else if (action === "reveal-local-output") {
      await api("/api/mac/outputs/" + encodeURIComponent(button.dataset.id) + "/reveal", {method:"POST",body:{}});
    } else if (action === "batch-prepare") {
      if (!batchWorking) { batchWorking = true; try { await refreshManagedBatchFolders(state.batchEditor); await prepareBatchEditor(); } finally { batchWorking = false; if (state.view === 'batch') {
        renderBatchEditor();
        if (macLocal && state.batchEditor.prepared) document.getElementById("batch-confirmation")?.scrollIntoView({block:"start"});
      } } }
    } else if (action === "batch-submit") {
      await submitBatchEditor();
    } else if (action === "batch-edit") {
      const batch = state.batchEditor;
      if (batchWorking || batch.skipSaved || !batch.editors.every(e=>['waiting','skipped'].includes(e.status) && !e.wizard.creation_result_pending)) throw new Error("计划已开始创建，不能返回修改。");
      batch.settings = batch.editors[0].wizard;
      batch.editors = batch.editors.map(({name, displayName, folder_b, preset, managedEditorId})=>({name, displayName, folder_b, preset, ...(managedEditorId ? {managedEditorId} : {})}));
      batch.prepared = false;
      state.wizard = batch.settings;
      saveBatchEditor(); renderBatchEditor();
    } else if (action === "batch-reset") {
      if (!state.batchEditor.skipSaved || !state.batchEditor.editors.every(e=>['done','skipped'].includes(e.status))) throw new Error("仍有计划结果待确认，请先重试。");
      state.cloudBatchPicker = null;
      const previousBatch = state.batchEditor;
      const configured = await fetchEditorSettings().catch(() => null);
      state.batchEditor = batchFromEditorSettings(configured, previousBatch) || nextBatchEditor(previousBatch);
      saveBatchEditor();
      await navigate("batch");
    } else if (action === "retry-starion-auto") {
      await loadStarionAutoCatalog(state.wizard, true);
    } else if (action === "retry-resource") {
      if (!bootstrapResources[button.dataset.resource]) throw new Error("未知的恢复项目。");
      await loadBootstrapResource(button.dataset.resource);
      await refreshRecoveredView();
    } else if (action === "new-solo-draft") {
      await startNewSoloDraft(button);
    } else if (action === "go-new") {
      if (macLocal) await enterSoloWizard();
      else {
        if (!state.wizard?.creation_result_pending) state.wizard = newWizard();
        await navigate("new");
      }
    } else if (action === "wizard-step") {
      if (wizardAtClick && macSoloWizard() && state.wizard === wizardAtClick) {
        if (await moveSoloWizard(Number(button.dataset.step)) !== false) {
          document.querySelector('.mac-solo-steps [aria-current="step"]')?.focus({ preventScroll: true });
        }
      }
    } else if (action === "wizard-next") {
      if (macSoloWizard()) await moveSoloWizard(SOLO_WIZARD_STEPS[SOLO_WIZARD_STEPS.indexOf(state.wizard.step) + 1]);
      else await wizardNext();
    } else if (action === "wizard-back") {
      if (macSoloWizard()) await moveSoloWizard(SOLO_WIZARD_STEPS[SOLO_WIZARD_STEPS.indexOf(state.wizard.step) - 1]);
      else {
        state.wizard.step = Math.max(1, state.wizard.step - 1);
        renderWizard();
      }
    } else if (action === "sync-first-batch") {
      const targetInput = document.querySelector('[data-wizard-number="target_count"]');
      const requested = Number(targetInput?.value);
      if (!Number.isInteger(requested) || requested < 1) throw new Error("请先输入有效的目标数量。");
      const theoretical = Number(state.wizard.preview?.available_count ?? availableCombinationCount(state.wizard));
      if (!Number.isFinite(theoretical) || theoretical < 1) throw new Error("请先选择有效素材并计算目标数量。");
      const target = Math.min(requested, theoretical);
      state.wizard.target_count = target;
      state.wizard.first_batch_count = target;
      if (state.wizard.preview) {
        const rows = plannedPreviewRows(state.wizard).slice(0, target);
        state.wizard.preview.target_count = target;
        state.wizard.preview.first_batch_count = target;
        state.wizard.preview.preview = rows;
        state.wizard.preview.coverage ||= {};
        enabledSourceSegments(state.wizard).forEach(segment => {
          state.wizard.preview.coverage[segment] = new Set(rows.map(row => row[`${segment}_path`]).filter(Boolean)).size;
        });
      }
      renderWizard();
      toast(`创建后首批生成已同步为 ${target} 条。`, "success");
    } else if (action === "add-source-group") {
      addSourceGroup();
    } else if (action === "remove-source-group") {
      removeSourceGroup(button.dataset.segment);
    } else if (action === "delete-preview-combination") {
      const rowIndex = Number(button.dataset.rowIndex);
      const row = plannedPreviewRows()[rowIndex];
      if (!row) throw new Error("没有找到要删除的组合。");
      const names = SOURCE_KEYS.map(key=>row[key+"_name"]).filter(Boolean).join(" + ");
      const confirmed = wizardAtClick
        ? await showSoloEditorDialog({ confirmLabel: "确认删除", title: "删除组合", description: `将从当前计划中删除第 ${String(row.sequence).padStart(2, "0")} 条组合，保留原始素材文件。`, details: [names], returnFocus: button })
        : window.confirm(`是否确定删除这条组合？\n${names}\n\n只会移出当前计划，不会删除原始素材。`);
      if (!confirmed) return;
      if (wizardAtClick && (state.wizard !== wizardAtClick || plannedPreviewRows()[rowIndex] !== row)) throw new Error("组合清单已变化，请重新选择。");
      deletePreviewCombination(rowIndex);
      if (wizardAtClick) (button.isConnected ? button : document.getElementById("soloPreviewTitle"))?.focus({ preventScroll: true });
    } else if (action === "deduplicate-preview") {
      deduplicatePreview();
    } else if (action === "retry-solo-durations") {
      if (wizardAtClick && macSoloWizard() && state.wizard === wizardAtClick && wizardAtClick.step === 5) await retrySoloConfirmationDurations(wizardAtClick);
    } else if (action === "open-overlength-picker") {
      await openOverlengthPicker();
    } else if (action === "close-overlength-picker") {
      closeOverlengthPicker();
    } else if (action === "overlength-page") {
      if (state.overlengthPicker && !state.overlengthPicker.busy) {
        state.overlengthPicker.page += Number(button.dataset.delta);
        renderOverlengthPicker();
      }
    } else if (action === "delete-overlength") {
      await deleteOverlengthSelection();
    } else if (action === "replace-overlength") {
      await replaceOverlengthSelection();
    } else if (action === "set-preview-view") {
      state.wizard.preview_view = button.dataset.previewView;
      renderWizard();
    } else if (action === "open-solo-folder-path") {
      await openSoloFolderPath(button.closest(".solo-folder-path-row").querySelector("[data-solo-folder-input]"));
    } else if (action === "copy-solo-folder-path") {
      const path = state.wizard[`folder_${button.dataset.segment}`];
      if (path) {
        await navigator.clipboard.writeText(path);
        toast("已复制文件夹路径。", "success");
      }
    } else if (action === "clear-wizard-source") {
      clearWizardSource(button.dataset.segment);
    } else if (action === "toggle-combination-lock") {
      state.wizard.preview_locked = !state.wizard.preview_locked;
      renderWizard();
      toast(
        state.wizard.preview_locked
          ? "组合已锁定：替换素材只会修改当前这一条。"
          : "组合已解除锁定：恢复重复组合自动交换。",
        "success",
      );
    } else if (action === "toggle-confirm-summary") {
      state.wizard.confirm_summary_expanded = !state.wizard.confirm_summary_expanded;
      renderWizard();
    } else if (action === "select-preset") {
      state.wizard.priority_preset = button.dataset.preset;
      if (macSoloWizard()) {
        if (!state.wizard.solo_first_batch_edited) state.wizard.first_batch_count = Math.min(20, theoreticalCombinationCount(state.wizard));
      } else {
        if (state.wizard.targetMode === 'all') {
          state.wizard.target_count = theoreticalCombinationCount(state.wizard);
          state.wizard.first_batch_count = Math.min(state.wizard.first_batch_count,state.wizard.target_count);
        }
        await refreshWizardPreview();
      }
      renderWizard();
    } else if (action === "select-watermark-preset") {
      applyWatermarkPreset(button.dataset.preset);
      renderWizard();
    } else if (action === "apply-saved-watermark-preset") {
      const id = button.dataset.presetId || state.wizard.watermarkSchemeId;
      const presets = await api(`/api/settings/watermark-presets/${encodeURIComponent(id)}/use`, { method: "POST", body: {} });
      if (wizardAtClick && (state.wizard !== wizardAtClick || !macSoloWizard())) return;
      state.watermarkPresets = wizardAtClick
        ? mergeWatermarkLayoutSettings(state.watermarkTemplate, presets, state.watermarkLayouts).presets
        : presets;
      applySavedWatermarkPreset(id);
      renderWizard();
      document.getElementById("soloWatermarkManage")?.focus({ preventScroll: true });
      toast(macSoloWizard() ? "已应用水印方案。" : "已应用水印方案，并设为下次新建计划的预设。", "success");
    } else if (action === "delete-watermark-preset") {
      const presetId = String(button.dataset.presetId || state.wizard.watermarkSchemeId || "");
      const preset = (state.watermarkPresets?.items || []).find((item) => item.id === presetId);
      if (!preset) throw new Error("请选择要删除的水印方案。");
      const confirmed = wizardAtClick
        ? await showSoloEditorDialog({ confirmLabel: "确认删除", title: "删除水印方案", description: `确定删除“${preset.name}”吗？删除后无法恢复。`, returnFocus: button })
        : window.confirm(`确定删除水印方案“${preset.name}”吗？删除后不能恢复。`);
      if (!confirmed) return;
      button.disabled = true;
      const result = await cBridgeApi(
        `/api/cbridge/watermark/layouts/presets/${encodeURIComponent(presetId)}`,
        { method: "DELETE" },
      );
      const remainingItems = (state.watermarkPresets?.items || []).filter((item) => item.id !== presetId);
      state.watermarkPresets = {
        ...(state.watermarkPresets || {}),
        ...(result.watermark_presets || {}),
        items: remainingItems,
        last_used_id: state.watermarkPresets?.last_used_id === presetId ? "" : state.watermarkPresets?.last_used_id,
        last_used: state.watermarkPresets?.last_used?.id === presetId ? null : state.watermarkPresets?.last_used,
      };
      if (state.wizard.watermarkSchemeId === presetId) {
        state.wizard.watermarkSchemeId = "";
        state.wizard.watermarkSchemeName = "";
        state.wizard.watermarkPreset = state.wizard.watermarks.length ? "custom" : "none";
        recordSoloDraftEdit();
      }
      renderWizard();
      document.getElementById("soloWatermarkManage")?.focus({ preventScroll: true });
      toast(`水印方案“${preset.name}”已删除。`, "success");
    } else if (action === "open-solo-watermark-save") {
      openSoloWatermarkSave(state.wizard);
    } else if (action === "save-watermark-preset") {
      await saveWatermarkPreset(state.wizard, state.wizard.watermarkSchemeName.trim(), false);
    } else if (action === "edit-watermark-layer") {
      const index = Number(button.dataset.layerIndex);
      selectWatermarkLayer(state.activeWatermarkLayer === index ? null : index);
    } else if (action === "toggle-watermark-playback") {
      const video = button.closest(".watermark-player").querySelector(".canvas-source");
      if (video.paused) await video.play();
      else video.pause();
    } else if (action === "toggle-watermark-mute") {
      const w = state.wizard;
      if (w.watermarkPlaybackVolume === 0) {
        w.watermarkPlaybackVolume = 1;
        w.watermarkPlaybackMuted = false;
      } else {
        w.watermarkPlaybackMuted = !w.watermarkPlaybackMuted;
      }
      syncSoloWatermarkPlayback();
    } else if (action === "fullscreen-watermark-preview") {
      const player = button.closest(".watermark-player");
      if (document.fullscreenElement === player) await document.exitFullscreen();
      else await player.requestFullscreen();
    } else if (action === "preview-watermark-segment") {
      state.wizard.previewSegment = button.dataset.segment;
      updateWatermarkPreview();
    } else if (action === "add-watermark-layer") {
      if (hasFixedSoloWatermarkLayers()) return;
      if (state.wizard.watermarks.length >= 12) throw new Error("一个方案最多使用 12 个图层。");
      const type = button.dataset.layerType;
      if (type === "image") {
        const asset = state.watermarkAssets.find((item) => item.asset_type !== "video");
        state.wizard.watermarks.push(newWatermarkLayer(asset?.asset_type === "animated" ? "animated" : "image", {
          asset_id: asset?.id || 0,
          file: asset?.file_path || "",
          position: "top_left",
        }));
      } else if (type === "video") {
        const asset = state.watermarkAssets.find((item) => item.asset_type === "video");
        state.wizard.watermarks.push(newWatermarkLayer("video", {
          asset_id: asset?.id || 0,
          file: asset?.file_path || "",
          fit: "cover",
          size_pct: 100,
          transparency: 85,
          position: "center",
        }));
      } else {
        state.wizard.watermarks.push(newWatermarkLayer("text", { position: "top_center" }));
      }
      state.wizard.watermarkPreset = "custom";
      state.activeWatermarkLayer = state.wizard.watermarks.length - 1;
      renderWizard(!macSoloWizard());
      if (macSoloWizard()) {
        const editor = document.querySelector(`[data-watermark-card-index="${state.activeWatermarkLayer}"] [data-action="edit-watermark-layer"]`);
        editor?.focus();
        editor?.scrollIntoView({ block: "nearest" });
      }
    } else if (action === "remove-watermark-layer") {
      if (hasFixedSoloWatermarkLayers()) return;
      const removedIndex = Number(button.dataset.layerIndex);
      state.wizard.watermarks.splice(removedIndex, 1);
      if (macSoloWizard()) rememberSoloWatermarks(state.wizard);
      if (state.activeWatermarkLayer === removedIndex) state.activeWatermarkLayer = null;
      else if (Number(state.activeWatermarkLayer) > removedIndex) state.activeWatermarkLayer -= 1;
      state.wizard.watermarkPreset = state.wizard.watermarks.length ? "custom" : "none";
      renderWizard();
    } else if (action === "import-watermark-asset") {
      const wizard = state.wizard;
      const layer = macSoloWizard() ? wizard.watermarks[Number(button.dataset.layerIndex)] : null;
      const asset = await window.AutoCutBrowserFolders.chooseSticker(layer?.type === "video");
      if (asset && state.wizard === wizard) {
        state.watermarkAssets = await api("/api/watermark-assets");
        if (layer && wizard.watermarks.includes(layer)) {
          layer.asset_id = asset.id;
          layer.file = asset.file_path;
          layer.type = asset.asset_type;
          recordSoloDraftEdit();
        }
        renderWizard();
        toast(`已导入：${asset.name}`, "success");
      }
    } else if (action === "open-jianying") {
      button.disabled = true;
      button.textContent = "正在打开剪映…";
      try {
        const result = await cBridgeApi("/api/cbridge/jianying/open", { method: "POST", body: {} });
        state.wizard.jianying_opened_at = Number(result.opened_at_ms || Date.now());
        toast(result.action === "focused" ? "已切换到正在运行的剪映。请进入“音频 → 音乐”选歌并下载。" : "已打开剪映。请进入“音频 → 音乐”选歌并下载。", "success", 6500);
      } finally {
        button.disabled = false;
        button.textContent = "打开剪映音乐库";
      }
    } else if (action === "open-bgm-library" || action === "import-jianying-music") {
      state.wizard.active_music_slot = Number(button.dataset.musicSlot ?? state.wizard.active_music_slot ?? 0);
      await openJianyingMusicPicker();
    } else if (action === "sync-bgm-library") {
      button.disabled = true;
      const originalText = button.textContent;
      button.dataset.bgmIdleText = originalText;
      button.textContent = "正在同步…";
      try {
        await syncBgmLibrary(true);
      } finally {
        setBgmSyncButtons(Boolean(state.bgmSyncReport?.running));
      }
    } else if (action === "search-bgm-library") {
      state.bgmLibrary.query = document.getElementById("bgmLibrarySearch")?.value?.trim() || "";
      await loadBgmLibrary();
    } else if (action === "filter-bgm-library") {
      state.bgmLibrary.category = button.dataset.category || "all";
      await loadBgmLibrary();
    } else if (action === "toggle-bgm-favorite") {
      await cBridgeApi(`/api/cbridge/bgm/tracks/${button.dataset.id}/favorite`, {
        method: "POST", body: { favorite: button.dataset.favorite === "1" },
      });
      await loadBgmLibrary();
    } else if (action === "rename-bgm-track") {
      const title = window.prompt("请输入这首音乐的名称：", "");
      if (!title?.trim()) return;
      const artist = window.prompt("作者（可留空）：", "") || "";
      await cBridgeApi(`/api/cbridge/bgm/tracks/${button.dataset.id}/rename`, {
        method: "POST", body: { title: title.trim(), artist: artist.trim() },
      });
      await loadBgmLibrary();
      toast("音乐名称已保存。", "success");
    } else if (action === "choose-bgm-track") {
      button.disabled = true;
      button.textContent = "正在保存…";
      const item = await cBridgeApi(`/api/cbridge/bgm/tracks/${button.dataset.id}/use`, { method: "POST", body: {} });
      const slot = Number(state.wizard.active_music_slot || 0);
      const track = musicTrack(slot);
      const freeSegments = availableMusicSegments().filter((segment) => !occupiedMusicSegments(slot).has(segment));
      track.path = item.path;
      track.name = item.name || "剪映音乐";
      track.artist = item.artist || "";
      track.duration = Number(item.duration || 0);
      track.segments = freeSegments;
      track.preview_segment = freeSegments[0] || "a";
      invalidatePreparedC();
      document.getElementById("jianyingMusicModal")?.classList.add("hidden");
      renderWizard();
      openMusicScopeModal(slot);
    } else if (action === "save-bgm-recognition-settings") {
      const token = document.getElementById("bgmAuddToken")?.value?.trim() || "";
      const autoRecognize = Boolean(document.getElementById("bgmAutoRecognize")?.checked);
      const batchLimit = Number(document.getElementById("bgmBatchLimit")?.value || 50);
      await cBridgeApi("/api/cbridge/bgm/settings", {
        method: "POST", body: { token, auto_recognize: autoRecognize, batch_limit: batchLimit },
      });
      if (document.getElementById("bgmAuddToken")) document.getElementById("bgmAuddToken").value = "";
      await loadBgmRecognitionSettings();
      toast("自动识曲设置已保存。", "success");
    } else if (action === "start-bgm-recognition") {
      button.disabled = true;
      try {
        const limit = Number(document.getElementById("bgmBatchLimit")?.value || 50);
        const status = await cBridgeApi("/api/cbridge/bgm/recognize", { method: "POST", body: { limit } });
        document.getElementById("bgmRecognitionStatus").textContent = status.message;
        void pollBgmRecognition();
      } finally {
        button.disabled = false;
      }
    } else if (action === "close-music-picker") {
      document.getElementById("jianyingMusicModal")?.classList.add("hidden");
    } else if (action === "choose-jianying-music") {
      const slot = Number(state.wizard.active_music_slot || 0);
      const track = musicTrack(slot);
      const freeSegments = availableMusicSegments().filter((segment) => !occupiedMusicSegments(slot).has(segment));
      track.path = button.dataset.path;
      track.name = button.dataset.name || "剪映音乐";
      track.artist = button.dataset.artist || "";
      track.duration = Number(button.dataset.duration || 0);
      track.segments = freeSegments;
      track.preview_segment = freeSegments[0] || "a";
      invalidatePreparedC();
      document.getElementById("jianyingMusicModal")?.classList.add("hidden");
      renderWizard();
      openMusicScopeModal(slot);
    } else if (action === "select-edge-transition") {
      const edge = button.dataset.edge;
      const type = button.dataset.transition;
      if (!state.wizard.transitions[edge] || !transitionMeta[type]) throw new Error("转场设置不存在。");
      state.wizard.transitions[edge].type = type;
      if (!Number(state.wizard.transitions[edge].duration)) state.wizard.transitions[edge].duration = 0.8;
      invalidatePreparedC();
      renderWizard();
    } else if (action === "set-mix-preset") {
      const slot = Number(button.dataset.musicSlot || 0);
      state.wizard.original_audio_volume = Number(button.dataset.original || 0);
      musicTrack(slot).volume = Number(button.dataset.music || 0);
      const originalInput = document.querySelector('[data-wizard-number="original_audio_volume"]');
      const musicInput = document.querySelector(`[data-music-slot="${slot}"][data-music-field="volume"]`);
      if (originalInput) originalInput.value = state.wizard.original_audio_volume;
      if (musicInput) musicInput.value = musicTrack(slot).volume;
      [0, 1].forEach((item) => updateMixPreviewVolumes(item));
      invalidatePreparedC();
    } else if (action === "start-mix-preview") {
      await startMixPreview(Number(button.dataset.musicSlot || 0));
    } else if (action === "stop-mix-preview") {
      stopMixPreview(Number(button.dataset.musicSlot || 0), true);
    } else if (action === "open-music-scope") {
      openMusicScopeModal(Number(button.dataset.musicSlot || 0));
    } else if (action === "close-music-scope") {
      document.getElementById("musicScopeModal")?.remove();
    } else if (action === "save-music-scope") {
      const slot = Number(document.getElementById("musicScopeModal")?.dataset.musicSlot || 0);
      const selected = [...document.querySelectorAll("[data-music-segment]:checked")].map((checkbox) => checkbox.dataset.musicSegment);
      if (!selected.length) throw new Error("请至少选择一个需要加入 BGM 的片段。");
      const occupied = occupiedMusicSegments(slot);
      const duplicate = selected.find((segment) => occupied.has(segment));
      if (duplicate) throw new Error(`素材 ${duplicate.toUpperCase()} 已被第 ${occupied.get(duplicate) + 1} 首 BGM 使用。`);
      const track = musicTrack(slot);
      track.segments = selected;
      if (!selected.includes(track.preview_segment)) track.preview_segment = selected[0];
      invalidatePreparedC();
      document.getElementById("musicScopeModal")?.remove();
      renderWizard();
      toast(`第 ${slot + 1} 首 BGM 将加入：${musicScopeText(slot)}`, "success");
    } else if (action === "remove-music") {
      const slot = Number(button.dataset.musicSlot || 0);
      state.wizard.music_tracks[slot] = newMusicTrack();
      invalidatePreparedC();
      renderWizard();
    } else if (action === "install-bgm-component" || action === "sync-bgm-component") {
      button.disabled = true;
      button.textContent = action === "install-bgm-component" ? "正在安装…" : "正在启动扫描…";
      const endpoint = action === "install-bgm-component"
        ? "/api/cbridge/bgm/component/install"
        : "/api/cbridge/bgm/component/sync";
      const status = await cBridgeApi(endpoint, { method: "POST", body: {} });
      state.bgmComponent = status;
      if (action === "sync-bgm-component") state.bgmSyncReport = status;
      toast(status.message || (action === "install-bgm-component" ? "识别组件已安装，正在后台同步剪映音乐。" : "已开始重新扫描剪映音乐。"), ["partial","not_found","empty"].includes(status.state) ? "error" : "success", 5200);
      await renderSettings();
      setBgmSyncButtons(Boolean(status.running));
      if (status.running) void pollBgmComponent();
    } else if (action === "browse-bgm-cache-folder") {
      await openFolderPicker("bgm_cache_folder");
    } else if (action === "reset-bgm-cache-folder") {
      state.bgmComponent = await cBridgeApi("/api/cbridge/bgm/cache-path", {
        method: "POST", body: { path: "" },
      });
      toast("已恢复自动检测，将检查本机剪映目录和可用盘符。", "success");
      await renderSettings();
    } else if (action === "export-bgm-catalog") {
      button.disabled = true;
      button.textContent = "请选择保存位置…";
      const result = await cBridgeApi("/api/cbridge/bgm/catalog/export", { method: "POST", body: {} });
      if (!result.cancelled) {
        toast(`${result.message} 文件已保存到：${result.path}`, "success", 9000);
      }
      await renderSettings();
    } else if (action === "import-bgm-catalog") {
      button.disabled = true;
      button.textContent = "请选择名称库…";
      const result = await cBridgeApi("/api/cbridge/bgm/catalog/import", { method: "POST", body: {} });
      if (!result.cancelled) {
        toast(result.message, "success", 8000);
        if (state.bgmComponent?.installed) {
          await cBridgeApi("/api/cbridge/bgm/component/sync", { method: "POST", body: {} });
          toast("正在后台增量扫描本机音乐，新匹配到的名称会自动出现。", "success", 7000);
        }
      }
      await renderSettings();
      if (!result.cancelled && state.bgmComponent?.installed) void pollBgmComponent();
    } else if (action === "save-watermark-template") {
      requireResource("watermarkTemplate");
      const offsets = watermarkOffsetList(state.watermarkTemplate.layers);
      state.watermarkTemplate = await api("/api/settings/watermark-template", {
        method: "PUT",
        body: state.watermarkTemplate,
      });
      try {
        const layoutSettings = await cBridgeApi("/api/cbridge/watermark/layouts", {
          method: "POST",
          body: { kind: "template", offsets },
        });
        state.watermarkTemplate = mergeWatermarkLayoutSettings(
          state.watermarkTemplate, state.watermarkPresets, layoutSettings,
        ).template;
      } catch (error) {
        toast(`模板已保存，但布局保存失败：${error.message}。恢复后请手动再次保存。`, "error", 7000);
      }
      toast("默认水印模板已保存，新建计划会自动使用。", "success");
      await renderSettings();
    } else if (action === "check-environment") {
      button.disabled = true;
      button.textContent = "检测中…";
      state.system = await api("/api/system/check", { method: "POST", body: {} });
      toast(state.system.environment?.ready ? "环境检测通过，可以正常生成视频。" : "检测完成，请处理标记为缺少的项目。", state.system.environment?.ready ? "success" : "error");
      await renderSettings();
    } else if (action === "install-environment") {
      button.disabled = true;
      button.textContent = "安装中…";
      const result = await api("/api/system/install", {
        method: "POST",
        body: { component: button.dataset.component },
      });
      toast(result.message, "success", 5200);
      state.system = await api("/api/system/check", { method: "POST", body: {} });
      await renderSettings();
    } else if (action === "refresh-preview") {
      await refreshWizardPreview();
      renderWizard();
    } else if (action === "open-material-picker") {
      await openMaterialPicker(Number(button.dataset.rowIndex), button.dataset.segment);
    } else if (action === "close-material-picker") {
      closeMaterialPicker();
    } else if (action === "choose-preview-material") {
      await choosePreviewMaterial(Number(button.dataset.itemIndex));
    } else if (action === "open-source-material-picker") {
      await openSourceMaterialPicker(button.dataset.segment);
    } else if (action === "close-source-material-picker") {
      closeSourceMaterialPicker();
    } else if (action === "preview-browser-material") {
      const source = window.AutoCutBrowserFolders.video(button.dataset.path);
      if (!source) throw new Error("暂时无法播放。请重新选择素材文件夹。");
      const dialog = document.createElement("dialog");
      dialog.className = "modal solo-draft-dialog browser-clip-dialog";
      dialog.setAttribute("aria-label", button.dataset.name);
      dialog.innerHTML = `<form method="dialog" class="modal-header"><h2>${escapeHtml(button.dataset.name)}</h2><button class="icon-button" aria-label="关闭预览">×</button></form><video controls playsinline preload="metadata" src="${escapeAttr(source)}"></video>`;
      dialog.addEventListener("close", () => {
        dialog.remove();
        button.focus({preventScroll:true});
      }, {once:true});
      document.body.append(dialog);
      dialog.showModal();
      void dialog.querySelector("video").play().catch(() => {});
    } else if (action === "toggle-source-material") {
      toggleSourceMaterial(Number(button.dataset.itemIndex), button);
    } else if (action === "confirm-source-material-picker") {
      await confirmSourceMaterialPicker();
    } else if (action === "create-plan") {
      await createPlan(false, createPlanClickedAt);
    } else if (action === "open-folder-history") {
      await openFolderHistory(button.dataset.segment);
    } else if (action === "close-folder-history") {
      closeFolderHistory();
    } else if (action === "retry-folder-history") {
      await openFolderHistory(state.folderHistoryPicker.segment);
    } else if (action === "choose-folder-history") {
      chooseFolderHistory(button.dataset.historyPath);
    } else if (action === "browse-folder") {
      await openFolderPicker(button.dataset.target);
    } else if (action === "rescan-wizard-source") {
      await rescanWizardSource(button.dataset.segment);
    } else if (action === "close-folder") {
      closeFolderPicker();
    } else if (action === "open-folder") {
      await loadFolder(button.dataset.path);
    } else if (action === "folder-up") {
      if (!state.folderCurrent) await loadDrives();
      else {
        const result = await api(`/api/filesystem/list?path=${encodeURIComponent(state.folderCurrent)}`);
        if (result.parent) await loadFolder(result.parent); else await loadDrives();
      }
    } else if (action === "choose-folder") {
      if (!state.folderCurrent) throw new Error("请先进入一个文件夹。");
      await applyFolderSelection(state.folderTarget, state.folderCurrent);
    } else if (action === "import-local-bgm") {
      await openFolderPicker("local_bgm", "audio");
    } else if (action === "choose-local-bgm") {
      await cBridgeApi("/api/cbridge/bgm/import", {method:"POST", body:{file_path:button.dataset.path}});
      closeFolderPicker(); toast("音乐已导入", "success");
      if (document.getElementById("jianyingMusicModal") && !document.getElementById("jianyingMusicModal").classList.contains("hidden")) await loadBgmLibrary();
    } else if (action === "choose-watermark-file") {
      const target = state.watermarkTarget;
      const asset = await api("/api/watermark-assets", {
        method: "POST",
        body: { file_path: button.dataset.path },
      });
      state.watermarkAssets = await api("/api/watermark-assets");
      closeFolderPicker();
      const layer = target?.layer;
      const assign = macSoloWizard() && target?.wizard === state.wizard && state.wizard.watermarks.includes(layer) &&
        (layer.type === "video") === (asset.asset_type === "video");
      if (assign) {
        layer.asset_id = asset.id;
        layer.file = asset.file_path;
        layer.type = asset.asset_type;
        if (!hasFixedSoloWatermarkLayers()) state.wizard.watermarkPreset = "custom";
        recordSoloDraftEdit();
      }
      toast(`${assign ? "已导入并应用：" : "已导入："}${asset.name}`, "success");
      await renderView();
    } else if (action === "mac-push-filter") {
      macPushView.filter = button.dataset.filter;
      renderMacPushList();
    } else if (action === "mac-push-video-filter") {
      macPushView.videoFilter = button.dataset.filter;
      renderMacPushDetail();
    } else if (action === "mac-push-detail") {
      macPushView.videoFilter = "all";
      macPushView.planId = button.dataset.id;
      await renderMacPush();
      window.scrollTo(0, 0);
    } else if (action === "mac-push-back" || action === "mac-push-reload") {
      macPushView.planId = null;
      macPushView.detail = null;
      await renderMacPush();
      window.scrollTo(0, 0);
    } else if (action === "mac-push-control") {
      const { id, operation } = button.dataset;
      if (macPushView.busy) return;
      macPushView.busy = true;
      try {
        await api(`/api/starion/push/plans/${encodeURIComponent(id)}/${operation}`, { method: "POST", body: {} });
        if (state.view === "push" && !macPushView.planId) {
          if (macPushView.filter !== "all") macPushView.filter = operation === "pause" ? "paused" : "active";
          await renderMacPush();
        }
      } finally { macPushView.busy = false; }
    } else if (action === "mac-reload-queue") {
      await renderMacQueue();
    } else if (action === "mac-queue-filter") {
      macQueueFilter = button.dataset.filter;
      await renderMacQueue(false, true);
    } else if (action === "mac-switch-plan") {
      state.planId = Number(button.dataset.value);
      macPlanBatchId = Number(button.dataset.batchId) || 0;
      if (!macDemoSessions.queue) {
        localStorage.setItem("autocut.macPlanBatchId", String(macPlanBatchId));
        localStorage.setItem("autocut.planId", String(state.planId));
      }
      await navigate("plans");
      window.scrollTo(0, 0);
    } else if (action === "matrix-filter") {
      state.matrixFilter = button.dataset.filter;
      renderPlanDashboard(true);
    } else if (action === "mac-select-batch-combo") {
      macSelectedBatchComboId = Number(button.dataset.comboId);
      renderPlanDashboard(true);
    } else if (action === "toggle-bulk-mode") {
      toggleBulkMode();
    } else if (action === "toggle-bulk-combo") {
      toggleBulkCombo(Number(button.dataset.comboId));
    } else if (action === "bulk-select-visible") {
      bulkSelectVisible();
    } else if (action === "bulk-clear-selection") {
      state.bulkSelectedComboIds = new Set();
      renderPlanDashboard(macLocal);
    } else if (action === "bulk-mark-published") {
      await bulkMarkPublished();
    } else if (action === "select-combo") {
      await selectCombo(Number(button.dataset.comboId));
    } else if (action === "continue-batch") {
      await continueBatch();
    } else if (action === "pause-plan-export") {
      await cBridgeApi(`/api/cbridge/direct/plans/${state.planId}/pause`, { method: "POST", body: {} });
      toast("这个计划会在当前视频完成后暂停，其他计划不受影响。", "success", 5200);
      await loadPlanView(true);
    } else if (action === "resume-plan-export") {
      await cBridgeApi(`/api/cbridge/direct/plans/${state.planId}/resume`, { method: "POST", body: {} });
      toast("这个计划已继续导出。", "success");
      await loadPlanView(true);
    } else if (action === "expand-target") {
      await expandTarget();
    } else if (action === "toggle-tag") {
      await toggleTag(Number(button.dataset.tagId));
    } else if (action === "add-tag") {
      await addTag();
    } else if (action === "save-combo") {
      await saveCombo();
    } else if (action === "toggle-published") {
      await togglePublished();
    } else if (action === "preview-output") {
      window.open(`/api/combinations/${state.selectedCombo.id}/output`, "_blank");
    } else if (action === "mac-batch-control") {
      const { batchId, operation, comboId } = button.dataset;
      const origin = state.view;
      const originPlanId = state.planId;
      const originBatchId = macPlanBatch?.batch?.id;
      button.closest("details")?.removeAttribute("open");
      await api(`/api/batches/${batchId}/${operation}`, {
        method: "POST", body: comboId ? { combination_id: Number(comboId) } : {},
      });
      if (state.view === origin && origin === "queue") {
        macQueueFilter = "all";
        await renderMacQueue();
      } else if (state.view === origin && origin === "plans" && state.planId === originPlanId && macPlanBatch?.batch?.id === originBatchId) {
        await loadPlanView(true);
      }
    } else if (action === "regenerate-combo") {
      const current = state.selectedCombo?.direct_meta ? state.selectedCombo : (state.matrix?.combinations || []).find(row => row.id === state.selectedCombo?.id) || state.selectedCombo;
      if (current && planDurationInfo(current).exceeded) throw new Error(`该组合超过 ${planDurationLimit()} 秒，禁止生成。`);
      if (!current) return;
      if (currentPlanUsesDirectExport()) {
        await cBridgeApi(`/api/cbridge/direct/combinations/${current.id}/regenerate`, { method: "POST", body: {} });
      } else {
        await api(`/api/combinations/${current.id}/regenerate`, { method: "POST", body: {} });
      }
      toast("组合已加入重新生成队列。", "success");
      await loadPlanView(true);
    } else if (action === "plan-duration-page") {
      state.planDurationPage += Number(button.dataset.delta || 0);
      renderPlanDashboard(true);
    } else if (action === "pause-queue") {
      await api("/api/queue/pause", { method: "POST", body: {} });
      try { await cBridgeApi("/api/cbridge/direct/pause", { method: "POST", body: {} }); } catch {}
      await renderQueue();
    } else if (action === "resume-queue") {
      await api("/api/queue/resume", { method: "POST", body: {} });
      try { await cBridgeApi("/api/cbridge/direct/resume", { method: "POST", body: {} }); } catch {}
      await renderQueue();
    } else if (action === "open-obsidian") {
      await openObsidianPlan();
    } else if (action === "open-output-folder") {
      const planId = Number(button.dataset.planId) || state.planId;
      const result = await api(`/api/plans/${planId}/open-output`, { method: "POST", body: {} });
      const normalized =
        Number(result.renamed_count || 0) + Number(result.relinked_count || 0);
      toast(
        normalized
          ? `已按规范整理 ${normalized} 个成片文件名，并打开导出文件夹。`
          : `已打开导出文件夹：${result.path}`,
        "success"
      );
    } else if (action === "open-project-note") {
      openProjectIndex();
    }
  } catch (error) {
    toast(error.message, "error", 5200);
  } finally {
    if (wizardAtClick && state.wizard === wizardAtClick && soloDraftActions.has(action)) recordSoloDraftEdit();
    if (useFeedback) endButtonFeedback(button);
  }
});

let backgroundRefreshPending = false;
window.setInterval(async () => {
  if (backgroundRefreshPending || state.view === "exited") return;
  backgroundRefreshPending = true;
  try {
    void recoverConnectionResources();
    if (document.hidden) return;
    if (state.view === "plans" && state.planId && !document.querySelector(".mac-plan-screen .solo-catalog-picker[open]")) {
      const planId = state.planId;
      await reloadPlans(true);
      if (state.view === "plans" && state.planId === planId) await loadPlanView(true);
    } else if (state.view === "queue") {
      if (!macLocal || !macQueueIsEditing()) await renderQueue({background:true});
    } else if (state.view === "push" && macLocal && !macPushView.busy) {
      await renderMacPush(true);
    }
  } catch {
    // Background refresh should remain quiet.
  } finally { backgroundRefreshPending = false; }
}, 3500);

bootstrap();
