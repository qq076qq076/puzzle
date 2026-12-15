"use strict";

const {
  BOARD_SIZE, PLOT_GRID_SIZE, INITIAL_PLOT_ID, PLANTS, TOOLS, PLOTS, HARVESTERS, SPRINKLERS, FERTILIZERS, DECORATIONS,
  createInitialState, validateState, simulateTo, manualHarvest, sowPlantAt,
  fertilizePlot, buyPlot, formatNumber, formatTime, getPlant, getTool,
  getHarvester, getSprinkler, getFertilizer, getDecoration, getProductPrice, getLandPrice, plotIdForIndex, indexesForPlot,
  automationTargetIndexes, getAutomationToolbarAction, getPlantFootprint, getPlantPlacementIndexes,
  isToolUnlocked, isPlantUnlocked, isFertilizerUnlocked, isAutomationUnlocked, claimMonthlyCherryTreeReward,
  growthDurationSeconds, getFertilizerEffect, normalizeStateData
} = globalThis.HarvestCore;

const STORAGE_KEY = "puzzle-club-save:harvest-clicker:v4";
const LEGACY_STORAGE_KEYS = ["puzzle-club-save:harvest-clicker:v3"];
const CLOUD_SAVE_KEY = "harvest-clicker";
const HAS_SHARE_LINK = new URLSearchParams(window.location.hash.replace(/^#/, "")).has("share");
const SHARE_ID = window.PuzzleShare?.parseShareId(window.location.hash) || null;
const READ_ONLY = HAS_SHARE_LINK;
const ASSET_ROOT = "assets/";
const FARMER_SPRITE = "farmer-green-cap.png";
const FERTILIZER_MACHINE = Object.freeze({
  image: "kenney-truck-flat.png",
  directionImages: Object.freeze({
    "down-left": "kenney-truck-flat-down-left.png",
    "down-right": "kenney-truck-flat-down-right.png",
    "up-left": "kenney-truck-flat-up-left.png",
    "up-right": "kenney-truck-flat-up-right.png"
  }),
  model: "fertilizer"
});
const TAB_ID = globalThis.crypto?.randomUUID?.() || `harvest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const TILE_W = 96;
const TILE_H = 48;
const TILE_DEPTH = 13;
const CELL_SURFACE_W = 76;
const CELL_SURFACE_H = 38;
const HARVESTER_CELLS_PER_SECOND = 2;
const FERTILIZER_CELLS_PER_SECOND = 1.35;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.4;
const AUTOMATION_SELL_RATE = 0.6;
const $ = (selector) => document.querySelector(selector);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const LOW_POWER_RENDER = Boolean(window.matchMedia?.("(pointer: coarse)")?.matches || (navigator.hardwareConcurrency || 8) <= 4);
const FRAME_INTERVAL = LOW_POWER_RENDER ? 1000 / 24 : 0;

const elements = {
  gold: $("#gold-value"), shop: $("#shop-panel"),
  tabs: $("#shop-tabs"), shopList: $("#shop-list"), canvas: $("#farm-canvas"),
  canvasShell: $("#farm-canvas-shell"), phaserLayer: $("#phaser-farm-layer"), quickbar: $("#quickbar"),
  toast: $("#toast"), backdrop: $("#shop-backdrop"),
  mobileShop: $("#mobile-shop-button"),
  offlineDialog: $("#offline-dialog"), settingsDialog: $("#settings-dialog"),
  monthlyEventDialog: $("#monthly-event-dialog"), monthlyEventArt: $("#monthly-event-art"),
  settingSound: $("#setting-sound"), settingMotion: $("#setting-motion"),
  importInput: $("#import-input"), shopDialog: $("#shop-dialog"),
  shopDialogArt: $("#shop-dialog-art"), shopDialogTitle: $("#shop-dialog-title"),
  shopDialogCopy: $("#shop-dialog-copy"), shopDialogPrice: $("#shop-dialog-price"),
  shopDialogBuy: $("#shop-dialog-buy"),
  deviceActionDialog: $("#device-action-dialog"), deviceActionArt: $("#device-action-art"),
  deviceActionTitle: $("#device-action-title"), deviceActionCopy: $("#device-action-copy"),
  deviceRecall: $("#device-recall-button"), deviceSell: $("#device-sell-button"),
  landPopover: $("#land-popover"), landIcon: $("#land-state-icon"),
  landTitle: $("#land-title"), landCondition: $("#land-condition"),
  landPrice: $("#land-price"), landBuy: $("#land-buy-button"),
  actionConfirm: $("#action-confirm-popover"), actionConfirmArt: $("#action-confirm-art"),
  actionConfirmKicker: $("#action-confirm-kicker"),
  actionConfirmTitle: $("#action-confirm-title"), actionConfirmText: $("#action-confirm-text"),
  actionConfirmButton: $("#action-confirm-button"),
  readonlyBanner: $("#readonly-banner"), shareButton: $("#share-button"), shareDialog: $("#share-dialog"),
  shareDialogCopy: $("#share-dialog-copy"), shareLinkField: $("#share-link-field"),
  shareLink: $("#share-link"), shareStatus: $("#share-status"),
  shareCopy: $("#share-copy-button"), shareRevoke: $("#share-revoke-button"),
  shareErrorDialog: $("#share-error-dialog"), shareErrorCopy: $("#share-error-copy")
};

const ctx = elements.canvas.getContext("2d", { alpha: true });
const images = new Map();
const farmCursorCache = new Map();
const effects = [];
const swingMarks = [];
const plantBursts = [];
const deviceBursts = [];
const activePointers = new Map();
const TALL_PLANT_IDS = new Set(["corn", "wheat", "lavender", "cotton", "sugarcane", "grape", "vanilla", "coffee"]);
const ALL_PLOT_IDS = PLOTS.map((plot) => plot.id);
const PLOT_GEOMETRY_CACHE = new Map();
const CELL_PAINT_ORDER = Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, index) => index)
  .sort((a, b) => {
    const aRow = Math.floor(a / BOARD_SIZE); const aCol = a % BOARD_SIZE;
    const bRow = Math.floor(b / BOARD_SIZE); const bCol = b % BOARD_SIZE;
    return (aRow + aCol) - (bRow + bCol) || aRow - bRow;
  });
const camera = { scale: 1, x: 0, y: 0 };
// Keep the shop and canvas safe even if an optional integration fails before
// the persisted farm finishes loading. initializeGame() replaces this state.
let state = createInitialState(Date.now());
let activeTab = "tools";
let selection = null;
let selectedLandPlot = null;
let pendingActionPlotId = null;
let pendingActionIndex = null;
let pendingDecorationSlot = null;
let selectedShopProduct = null;
let automationActionTarget = null;
let automationInstanceSequence = 0;
let keyboardIndex = indexesForPlot(INITIAL_PLOT_ID)[4];
let toastTimer = 0;
let farmCursorResetTimer = 0;
let farmCursorToolId = null;
let audioContext = null;
let rustleBuffer = null;
let canvasWidth = 0;
let canvasHeight = 0;
let singleGesture = null;
let pinchGesture = null;
let didInitialFocus = false;
let hoverIndex = -1;
let hoverDecorationSlot = null;
let plotPaintOrder = null;
let fullFarmBounds = null;
let cameraFocusAnimation = null;
let focusedPlotId = null;
let focusedPlotStartedAt = -Infinity;
let lastFarmFrameAt = -Infinity;
let localCreatedAt = 0;
let localSavedAt = 0;
let localClientSavedAt = 0;
let localServerSavedAt = 0;
let localServerRevision = 0;
let localRevision = 0;
let localSyncedRevision = 0;
let lastPersistedState = "";
let cloudReady = !window.PuzzleFirebase?.enabled;
let cloudSaveTimer = null;
let cloudSavePending = null;
let cloudSaveInFlight = Promise.resolve();
let phaserFarmRenderer = null;
let cloudSaveOperations = 0;
let cloudSaveUnsubscribe = null;
let pendingRemoteSave = null;
let shareActive = false;
let shareOwnerUid = null;
let shareStateRequestId = 0;
let lastShareSyncErrorToastAt = -Infinity;
let sharedFarmUnsubscribe = null;
let sharedSourceRevision = -1;
let sharedUpdatedAt = -1;
let stopFirebaseStatus = null;
const toolCursor = { x: 0, y: 0, visible: false, swingStartedAt: -Infinity };
const farmer = {
  x: 0, y: 0, targetX: 0, targetY: 0,
  action: "walk", actionStartedAt: -Infinity, actionDuration: 0,
  directionRow: 0, lastUpdateAt: -Infinity, initialized: false
};

function formatMoney(value) {
  return `${formatNumber(value)}$`;
}

function remainingGrowthTime(index) {
  const cell = state.cells[index];
  if (!cell || cell.phase !== "growing") return 0;
  const progress = clamp(Number(cell.growthProgress) || 0, 0, 1);
  return Math.max(1, Math.ceil((1 - progress) * growthDurationSeconds(state, cell, plotIdForIndex(index), index)));
}

function formatGrowthCountdown(seconds) {
  const total = Math.max(1, Math.ceil(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor(total % 86400 / 3600);
  const minutes = Math.floor(total % 3600 / 60);
  const remainder = total % 60;
  if (days) return `${days} 天${hours ? ` ${hours} 小時` : ""}`;
  if (hours) return `${hours} 小時${minutes ? ` ${minutes} 分鐘` : ""}`;
  if (minutes) return `${minutes} 分鐘${remainder ? ` ${remainder} 秒` : ""}`;
  return `${remainder} 秒`;
}

function assetMarkup(fileName, fallback, className = "shop-art") {
  return fileName
    ? `<img class="${className}" src="${ASSET_ROOT}${fileName}" alt="" draggable="false">`
    : `<span aria-hidden="true">${fallback}</span>`;
}

function farmCursorStyle(tool, pose = "normal") {
  if (!tool?.image) return "crosshair";
  const cacheKey = `${tool.id}:${pose}`;
  const cached = farmCursorCache.get(cacheKey);
  if (cached) return cached;
  const image = images.get(tool.image);
  if (!image) return "crosshair";
  const size = 48;
  const hotspot = 8;
  const cursorCanvas = document.createElement("canvas");
  cursorCanvas.width = size;
  cursorCanvas.height = size;
  const cursorContext = cursorCanvas.getContext("2d");
  cursorContext.imageSmoothingEnabled = true;
  cursorContext.translate(hotspot, hotspot);
  cursorContext.rotate(pose === "swing" ? .46 : -.12);
  cursorContext.drawImage(image, -4, -4, 40, 40);
  const style = `url("${cursorCanvas.toDataURL("image/png")}") ${hotspot} ${hotspot}, crosshair`;
  farmCursorCache.set(cacheKey, style);
  return style;
}

function updateFarmPointerCursor(pose = "normal") {
  if (!elements.canvas) return;
  const tool = getTool(state?.equippedToolId);
  farmCursorToolId = tool?.id || null;
  elements.canvas.style.cursor = READ_ONLY ? "grab" : farmCursorStyle(tool, pose);
}

function syncFarmPointerCursor() {
  const toolId = getTool(state?.equippedToolId)?.id || null;
  if (toolId !== farmCursorToolId || !elements.canvas.style.cursor) updateFarmPointerCursor();
}

function animateFarmPointerCursor() {
  if (READ_ONLY) return;
  window.clearTimeout(farmCursorResetTimer);
  updateFarmPointerCursor("swing");
  farmCursorResetTimer = window.setTimeout(() => updateFarmPointerCursor(), state.settings.reducedMotion ? 70 : 150);
}

function preloadAssets() {
  const files = new Set();
  files.add(FARMER_SPRITE);
  // The fertilizer spreader is a Kenney flatbed with a small hopper overlay.
  // Keep its four baked isometric directions in the same preload batch so the
  // machine never flashes as an untextured fallback on its first pass.
  files.add(FERTILIZER_MACHINE.image);
  for (const file of Object.values(FERTILIZER_MACHINE.directionImages)) files.add(file);
  for (const item of [...PLANTS, ...TOOLS, ...HARVESTERS, ...SPRINKLERS, ...FERTILIZERS, ...DECORATIONS]) {
    if (item.image) files.add(item.image);
    if (item.imageHorizontal) files.add(item.imageHorizontal);
    if (item.imageVertical) files.add(item.imageVertical);
    if (item.directionImages) {
      for (const file of Object.values(item.directionImages)) files.add(file);
    }
  }
  for (const file of files) {
    const image = new Image();
    image.decoding = "async";
    image.addEventListener("load", () => {
      images.set(file, image);
      if (getTool(state?.equippedToolId)?.image === file) updateFarmPointerCursor();
    });
    image.src = `${ASSET_ROOT}${file}`;
  }
}

function makeAutomationInstanceId(kind) {
  automationInstanceSequence += 1;
  return `${kind}-${TAB_ID}-${automationInstanceSequence}`;
}

function ensureAutomationInstances(candidate) {
  const seen = new Set();
  for (const [kind, listKey] of [["harvester", "harvesters"], ["sprinkler", "sprinklers"]]) {
    if (!Array.isArray(candidate?.[listKey])) continue;
    candidate[listKey].forEach((placed, index) => {
      if (!placed || typeof placed !== "object") return;
      let instanceId = typeof placed.instanceId === "string" ? placed.instanceId.trim() : "";
      if (!instanceId || seen.has(instanceId)) {
        const center = Number.isInteger(placed.centerIndex) ? placed.centerIndex : "center";
        instanceId = `${kind}-${placed.id || "device"}-${placed.plotId ?? "plot"}-${center}-${index}`;
      }
      seen.add(instanceId);
      placed.instanceId = instanceId;
    });
  }
  return candidate;
}

function normalizeLoadedState(candidate, fallbackStartedAt = 0) {
  const hadAccountStartedAt = Number.isFinite(Number(candidate?.accountStartedAt));
  const parsed = normalizeStateData(candidate);
  if (!validateState(parsed)) return null;
  ensureAutomationInstances(parsed);
  if (!hadAccountStartedAt && Number.isFinite(Number(fallbackStartedAt)) && Number(fallbackStartedAt) > 0) {
    parsed.accountStartedAt = Number(fallbackStartedAt);
  }
  parsed.inventory ||= {};
  parsed.harvesters ||= [];
  parsed.sprinklers ||= [];
  parsed.stats ||= { manualClicks: 0, offlineGold: 0 };
  parsed.settings ||= { sound: true, reducedMotion: false };
  return parsed;
}

function applyLoadedState(candidate, showSummary = true, simulate = true) {
  const parsed = normalizeLoadedState(candidate);
  if (!parsed) return false;
  state = parsed;
  if (simulate) simulateLoadedState(showSummary);
  return true;
}

function simulateLoadedState(showSummary = true) {
  const summary = simulateTo(state, Date.now());
  state.stats.offlineGold = (state.stats.offlineGold || 0) + summary.gold;
  if (showSummary && (summary.elapsedMs >= 60000 || summary.gold > 0)) showOfflineSummary(summary);
  return summary;
}

function stateSnapshot() {
  return state ? JSON.stringify(state) : "";
}

function hasUnsavedChanges() {
  return Boolean(state && lastPersistedState && stateSnapshot() !== lastPersistedState);
}

function hasCloudSaveInProgress() {
  return Boolean(cloudSavePending || cloudSaveTimer || cloudSaveOperations > 0);
}

function hasUnsyncedCloudChanges() {
  return localRevision > localSyncedRevision;
}

function remoteSaveIsNewer(remote) {
  if (!remote?.data) return false;
  const remoteRevision = Number(remote.serverRevision) || 0;
  if (remoteRevision !== localServerRevision) return remoteRevision > localServerRevision;
  const remoteClientSavedAt = Number(remote.clientSavedAt) || Number(remote.savedAt) || 0;
  return remoteClientSavedAt > localClientSavedAt;
}

function remoteSaveCheckpoint(remote) {
  return {
    version: 1,
    createdAt: Number(remote.clientCreatedAt) || Number(remote.createdAt) || Number(remote.savedAt) || Date.now(),
    savedAt: Number(remote.savedAt) || Number(remote.serverSavedAt) || Number(remote.clientSavedAt) || 0,
    clientSavedAt: Number(remote.clientSavedAt) || Number(remote.savedAt) || 0,
    serverSavedAt: Number(remote.serverSavedAt) || Number(remote.savedAt) || 0,
    serverRevision: Number(remote.serverRevision) || 0,
    revision: Number(remote.clientRevision) || 0,
    syncedRevision: Number(remote.clientRevision) || 0,
    writerId: remote.clientWriterId || "",
    data: remote.data
  };
}

function applyRemoteCloudSave(remote, showMessage = true) {
  const checkpoint = remoteSaveCheckpoint(remote);
  if (!applyLoadedState(checkpoint.data, false, true)) return false;
  localCreatedAt = checkpoint.createdAt || localCreatedAt || Date.now();
  localSavedAt = checkpoint.savedAt || localSavedAt;
  localClientSavedAt = checkpoint.clientSavedAt || localClientSavedAt;
  localServerSavedAt = checkpoint.serverSavedAt || localServerSavedAt;
  localServerRevision = checkpoint.serverRevision || localServerRevision;
  localRevision = checkpoint.revision || localRevision;
  localSyncedRevision = checkpoint.syncedRevision || 0;
  lastPersistedState = stateSnapshot();
  cloudSavePending = null;
  window.clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...checkpoint, data: state }));
  } catch (error) {
    console.warn("無法儲存即時同步的農場進度", error);
  }
  renderAll();
  if (showMessage) showToast("已即時同步其他裝置的農場狀態");
  return true;
}

function handleRemoteCloudSave(remote) {
  if (READ_ONLY || !remoteSaveIsNewer(remote)) return;
  if (remote.clientWriterId && remote.clientWriterId === TAB_ID) return;
  if (hasCloudSaveInProgress() || hasUnsyncedCloudChanges()) {
    pendingRemoteSave = remote;
    if (!isActiveTab()) return;
    const shouldLoad = window.confirm("其他裝置已更新農場進度。\n\n要立即載入最新狀態嗎？尚未同步的本機操作會被覆蓋。");
    pendingRemoteSave = null;
    if (shouldLoad) {
      // A Firestore transaction already in flight cannot be cancelled. Wait
      // for it to settle before applying the remote snapshot, otherwise the
      // old local write could immediately overwrite the version just chosen.
      if (cloudSaveOperations > 0) {
        pendingRemoteSave = remote;
        showToast("目前同步完成後會載入其他裝置的最新農場");
      } else {
        applyRemoteCloudSave(remote);
      }
    } else {
      localServerRevision = Math.max(localServerRevision, Number(remote.serverRevision) || 0);
      localServerSavedAt = Math.max(localServerSavedAt, Number(remote.serverSavedAt) || 0);
      saveNow(true, { forceOverwrite: true });
      showToast("已保留本機農場，並嘗試上傳本機版本");
    }
    return;
  }
  applyRemoteCloudSave(remote);
}

function applyPendingRemoteSave() {
  if (!pendingRemoteSave || hasCloudSaveInProgress() || !isActiveTab()) return;
  const remote = pendingRemoteSave;
  pendingRemoteSave = null;
  handleRemoteCloudSave(remote);
}

function startCloudSaveWatcher() {
  if (READ_ONLY || !window.PuzzleFirebase?.watchSave) return;
  cloudSaveUnsubscribe?.();
  cloudSaveUnsubscribe = window.PuzzleFirebase.watchSave(CLOUD_SAVE_KEY, handleRemoteCloudSave, (error) => {
    console.warn("無法即時同步雲端農場", error);
    showToast("雲端即時同步暫時中斷");
  });
}

function isActiveTab() {
  return document.visibilityState === "visible" && document.hasFocus();
}

function parseLocalCheckpoint(raw) {
  try {
    const stored = JSON.parse(raw);
    const envelope = stored && stored.version === 1 && stored.data ? stored : { version: 1, data: stored };
    const data = normalizeLoadedState(envelope.data, envelope.createdAt);
    if (!data) return null;
    return {
      version: 1,
      createdAt: Number(envelope.createdAt) || Number(envelope.savedAt) || 0,
      savedAt: Number(envelope.savedAt) || 0,
      clientSavedAt: Number(envelope.clientSavedAt) || Number(envelope.savedAt) || 0,
      serverSavedAt: Number(envelope.serverSavedAt) || 0,
      serverRevision: Number(envelope.serverRevision) || 0,
      revision: Number(envelope.revision) || 0,
      syncedRevision: globalThis.HarvestSaveResolution.inferredSyncedRevision(envelope),
      writerId: envelope.writerId || "",
      data
    };
  } catch (error) {
    return null;
  }
}

function readLocalCheckpoint() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseLocalCheckpoint(raw) : null;
  } catch (error) {
    return null;
  }
}

function queueCloudSave() {
  if (READ_ONLY || !window.PuzzleFirebase?.enabled || !cloudReady || !state || !isActiveTab()) return;
  cloudSavePending = {
    data: JSON.parse(JSON.stringify(state)),
    createdAt: localCreatedAt,
    savedAt: localSavedAt,
    clientSavedAt: localClientSavedAt,
    serverSavedAt: localServerSavedAt,
    serverRevision: localServerRevision,
    baseServerRevision: localServerRevision,
    revision: localRevision,
    writerId: TAB_ID
  };
  flushCloudSave();
}

function flushCloudSave() {
  cloudSaveTimer = null;
  if (READ_ONLY || !window.PuzzleFirebase?.enabled || !cloudReady || !cloudSavePending || !isActiveTab()) return cloudSaveInFlight;
  const snapshot = cloudSavePending;
  cloudSavePending = null;
  cloudSaveOperations += 1;
  cloudSaveInFlight = cloudSaveInFlight.then(() => {
    // Several rapid actions can be queued before the previous Firestore
    // transaction returns. Resolve the expected server revision only when
    // this write actually starts, so every action builds on the accepted one.
    snapshot.serverSavedAt = localServerSavedAt;
    snapshot.serverRevision = localServerRevision;
    snapshot.baseServerRevision = localServerRevision;
    return window.PuzzleFirebase.save(CLOUD_SAVE_KEY, snapshot.data, snapshot);
  }).then((result) => {
    const current = readLocalCheckpoint();
    if (result?.accepted && result.checkpoint) {
      const serverSavedAt = Number(result.checkpoint.serverSavedAt) || Number(result.checkpoint.savedAt) || 0;
      localServerSavedAt = serverSavedAt;
      localServerRevision = Number(result.checkpoint.serverRevision) || localServerRevision;
      localSyncedRevision = Math.max(localSyncedRevision, snapshot.revision);
      if (current) {
        const snapshotIsLatest = current.revision === snapshot.revision && current.clientSavedAt === snapshot.clientSavedAt;
        if (snapshotIsLatest) localSavedAt = serverSavedAt || current.savedAt;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify({
            ...current,
            savedAt: snapshotIsLatest ? localSavedAt : current.savedAt,
            serverSavedAt: localServerSavedAt,
            serverRevision: localServerRevision,
            syncedRevision: localSyncedRevision
          }));
        } catch (error) { /* Local storage is optional. */ }
      }
    } else if (result?.accepted === false && result.checkpoint) {
      // A different device advanced the cloud revision before this write.
      // Keep the local checkpoint intact and resolve the conflict when this
      // tab is visible instead of silently dropping the rejected changes.
      pendingRemoteSave = result.checkpoint;
    }
    if (result?.shareSyncFailed && shareActive && Date.now() - lastShareSyncErrorToastAt > 30000) {
      lastShareSyncErrorToastAt = Date.now();
      showToast("存檔成功，但分享農場同步失敗");
    }
    if (cloudSavePending && !cloudSaveTimer) cloudSaveTimer = window.setTimeout(flushCloudSave, 5000);
    return result;
  }).finally(() => {
    cloudSaveOperations = Math.max(0, cloudSaveOperations - 1);
    applyPendingRemoteSave();
  });
  return cloudSaveInFlight;
}

function readStoredCheckpoint() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || LEGACY_STORAGE_KEYS.map((key) => localStorage.getItem(key)).find(Boolean);
    return raw ? parseLocalCheckpoint(raw) : null;
  } catch (error) {
    console.warn("無法讀取農場存檔", error);
    return null;
  }
}

function assignCheckpointMetadata(checkpoint) {
  localCreatedAt = checkpoint?.createdAt || Number(state?.lastSimulatedAt) || Date.now();
  localSavedAt = checkpoint?.savedAt || 0;
  localClientSavedAt = checkpoint?.clientSavedAt || localSavedAt;
  localServerSavedAt = checkpoint?.serverSavedAt || 0;
  localServerRevision = checkpoint?.serverRevision || 0;
  localRevision = checkpoint?.revision || 0;
  localSyncedRevision = checkpoint?.syncedRevision || 0;
}

async function bootstrapState(gate) {
  const local = readStoredCheckpoint();
  let remote = null;
  let cloudLoadFailed = false;
  if (window.PuzzleFirebase?.enabled) {
    try {
      const loaded = await window.PuzzleFirebase.load(CLOUD_SAVE_KEY);
      const normalizedRemoteState = loaded?.data
        ? normalizeLoadedState(loaded.data, Number(loaded.clientCreatedAt) || Number(loaded.createdAt) || 0)
        : null;
      remote = normalizedRemoteState ? { ...remoteSaveCheckpoint(loaded), data: normalizedRemoteState } : null;
      cloudLoadFailed = !loaded && window.PuzzleFirebase.getStatus?.().status === "error";
    } catch (error) {
      cloudLoadFailed = true;
      console.warn("無法在啟動時比較雲端農場，暫時只使用本機存檔", error);
    }
  }

  const resolution = globalThis.HarvestSaveResolution.resolveBootstrapCheckpoint(local, remote);
  let checkpoint = resolution.checkpoint;
  let source = resolution.source;
  if (source === "conflict") {
    const useRemote = window.confirm("偵測到本機與雲端都有新的農場進度。\n\n確定：載入雲端進度\n取消：保留本機進度");
    source = useRemote ? "remote" : "local";
    checkpoint = useRemote ? remote : local;
  }

  if (checkpoint && applyLoadedState(checkpoint.data, false, false)) {
    assignCheckpointMetadata(checkpoint);
  } else {
    state = createInitialState(Date.now());
    assignCheckpointMetadata(null);
    source = "new";
  }

  if (source === "local" && remote && Number(remote.serverRevision) > localServerRevision) {
    localServerRevision = Number(remote.serverRevision) || 0;
    localServerSavedAt = Number(remote.serverSavedAt) || 0;
  }

  const summary = simulateLoadedState(false);
  cloudReady = !cloudLoadFailed;
  lastPersistedState = "";
  saveNow(Boolean(window.PuzzleFirebase?.enabled && !cloudLoadFailed), { allowInactive: true, forceOverwrite: true });
  gate?.close();
  return { summary, cloudLoadFailed };
}

function saveNow(forceCloud = false, { allowInactive = false, forceOverwrite = false } = {}) {
  if (READ_ONLY || !state || (!allowInactive && !isActiveTab())) return false;
  try {
    const currentCheckpoint = readLocalCheckpoint();
    const currentIsNewer = currentCheckpoint && (
      currentCheckpoint.savedAt > localSavedAt ||
      (currentCheckpoint.savedAt === localSavedAt && currentCheckpoint.revision > localRevision)
    );
    if (currentIsNewer && !forceOverwrite) return false;
    localCreatedAt ||= Date.now();
    localClientSavedAt = Math.max(Date.now(), localClientSavedAt + 1, (currentCheckpoint?.clientSavedAt || 0) + (forceOverwrite ? 1 : 0));
    localSavedAt = localClientSavedAt;
    localRevision = Math.max(localRevision, currentCheckpoint?.revision || 0) + 1;
    const checkpoint = {
      version: 1,
      createdAt: localCreatedAt,
      savedAt: localSavedAt,
      clientSavedAt: localClientSavedAt,
      serverSavedAt: localServerSavedAt,
      serverRevision: localServerRevision,
      revision: localRevision,
      syncedRevision: localSyncedRevision,
      writerId: TAB_ID,
      data: JSON.parse(JSON.stringify(state))
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(checkpoint));
    lastPersistedState = stateSnapshot();
    // Every durable state change is mirrored to Firestore immediately. The
    // transaction queue above serializes rapid clicks without stale revisions.
    queueCloudSave();
    return true;
  } catch (error) {
    console.warn("無法儲存農場進度", error);
    return false;
  }
}

function adoptLocalCheckpoint(checkpoint, showMessage = false) {
  if (!checkpoint || checkpoint.savedAt <= localSavedAt || !applyLoadedState(checkpoint.data, false, false)) return false;
  localCreatedAt = checkpoint.createdAt || localCreatedAt || checkpoint.savedAt;
  localSavedAt = checkpoint.savedAt;
  localClientSavedAt = checkpoint.clientSavedAt || checkpoint.savedAt;
  localServerSavedAt = checkpoint.serverSavedAt || 0;
  localServerRevision = checkpoint.serverRevision || 0;
  localRevision = checkpoint.revision;
  localSyncedRevision = checkpoint.syncedRevision || 0;
  lastPersistedState = stateSnapshot();
  cloudSavePending = null;
  window.clearTimeout(cloudSaveTimer);
  cloudSaveTimer = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      createdAt: localCreatedAt,
      savedAt: localSavedAt,
      clientSavedAt: localClientSavedAt,
      serverSavedAt: localServerSavedAt,
      serverRevision: localServerRevision,
      revision: localRevision,
      syncedRevision: localSyncedRevision,
      writerId: checkpoint.writerId || TAB_ID,
      data: state
    }));
  } catch (error) {
    console.warn("無法載入其他分頁的農場進度", error);
  }
  if (showMessage) showToast("已載入其他分頁進度");
  renderAll();
  return true;
}

function handleIncomingCheckpoint(checkpoint) {
  if (!checkpoint || checkpoint.savedAt <= localSavedAt) return;
  if (isActiveTab() && hasUnsavedChanges()) {
    const shouldLoad = window.confirm("其他分頁有較新的農場進度。\n\n要載入其他分頁進度嗎？");
    if (!shouldLoad) {
      saveNow(true, { forceOverwrite: true });
      showToast("已保留目前分頁進度");
      return;
    }
  }
  adoptLocalCheckpoint(checkpoint, isActiveTab());
}

function syncNewestLocalCheckpoint() {
  const checkpoint = readLocalCheckpoint();
  if (checkpoint) handleIncomingCheckpoint(checkpoint);
}

function openDialogWhenAvailable(dialog) {
  if (!dialog) return;
  const blocker = [...document.querySelectorAll("dialog[open]")].find((item) => item !== dialog);
  if (blocker) {
    blocker.addEventListener("close", () => openDialogWhenAvailable(dialog), { once: true });
    return;
  }
  if (!dialog.open) dialog.showModal();
}

function showOfflineSummary(summary) {
  window.setTimeout(() => {
    $("#offline-time").textContent = `你離開了 ${formatTime(summary.elapsedMs / 1000)}，期間的生長與設備作業已完成。`;
    $("#offline-harvests").textContent = `${formatNumber(summary.harvested)} 格`;
    $("#offline-gold").textContent = `＋${formatMoney(summary.gold)}`;
    openDialogWhenAvailable(elements.offlineDialog);
  }, 120);
}

function showMonthlyEventReward(reward) {
  const plant = getPlant(reward?.plantId || "cherry_tree");
  if (!plant || !elements.monthlyEventDialog) return;
  elements.monthlyEventArt.innerHTML = assetMarkup(plant.image, plant.emoji, "event-art");
  openDialogWhenAvailable(elements.monthlyEventDialog);
}

function maybeClaimMonthlyEvent() {
  if (READ_ONLY) return false;
  const reward = claimMonthlyCherryTreeReward(state, Date.now());
  if (!reward) return false;
  saveNow(true, { allowInactive: true });
  renderHeader();
  renderShop();
  renderQuickbar();
  playTone("purchase");
  showMonthlyEventReward(reward);
  return true;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => elements.toast.classList.remove("is-visible"), 2100);
}

function setShareBusy(busy) {
  elements.shareDialog?.classList.toggle("is-busy", busy);
  if (elements.shareCopy) elements.shareCopy.disabled = busy;
  if (elements.shareRevoke) elements.shareRevoke.disabled = busy;
}

function setShareStatus(message, isError = false) {
  if (!elements.shareStatus) return;
  elements.shareStatus.textContent = message || "";
  elements.shareStatus.classList.toggle("is-error", isError);
}

function showShareLink(shareId) {
  const url = window.PuzzleShare.buildShareUrl(shareId, window.location);
  elements.shareLink.value = url;
  elements.shareLinkField.hidden = false;
  elements.shareCopy.hidden = false;
  elements.shareRevoke.hidden = false;
  return url;
}

function clearShareLink() {
  elements.shareLink.value = "";
  elements.shareLinkField.hidden = true;
  elements.shareCopy.hidden = true;
  elements.shareRevoke.hidden = true;
}

function updateShareAvailability(snapshot) {
  const user = snapshot?.user;
  const available = Boolean(!READ_ONLY && user && !user.isAnonymous);
  if (elements.shareButton) elements.shareButton.hidden = !available;
  if (!available) {
    shareActive = false;
    shareOwnerUid = null;
    shareStateRequestId += 1;
    return;
  }
  if (shareOwnerUid === user.uid) return;
  shareOwnerUid = user.uid;
  shareActive = false;
  const requestId = ++shareStateRequestId;
  window.PuzzleFirebase?.getOwnedShare?.(CLOUD_SAVE_KEY).then((share) => {
    if (requestId !== shareStateRequestId || shareOwnerUid !== user.uid) return;
    shareActive = Boolean(share);
  }).catch(() => {
    if (requestId === shareStateRequestId) shareActive = false;
  });
}

function shareErrorMessage(error) {
  if (error?.code === "permission-denied") return "分享服務尚未啟用或目前沒有權限，請稍後再試。";
  if (error?.code === "unavailable") return "目前無法連線分享服務，請確認網路後再試。";
  return error?.message || "分享操作失敗，請稍後再試。";
}

async function publishFarmShare() {
  if (!elements.shareDialog || !elements.shareLink || !elements.shareLinkField || !elements.shareCopy || !elements.shareRevoke) {
    showToast("分享介面載入不完整，請重新整理頁面");
    return;
  }
  if (!window.PuzzleFirebase?.enabled || !window.PuzzleFirebase?.publishShare) {
    clearShareLink();
    if (!elements.shareDialog.open) elements.shareDialog.showModal();
    setShareStatus("尚未設定 Firebase，無法建立公開分享。", true);
    return;
  }
  if (!window.PuzzleFirebase?.isAuthenticated()) {
    if (elements.shareDialog.open) elements.shareDialog.close();
    window.PuzzleFirebase?.openAccount?.();
    showToast("請先登入雲端帳號再分享");
    return;
  }
  clearShareLink();
  if (!elements.shareDialog.open) elements.shareDialog.showModal();
  setShareBusy(true);
  setShareStatus("正在產生唯讀分享網址…");
  try {
    simulateTo(state, Date.now());
    saveNow(true);
    await flushCloudSave();
    const result = await window.PuzzleFirebase.publishShare(CLOUD_SAVE_KEY, JSON.parse(JSON.stringify(state)));
    shareActive = true;
    showShareLink(result.shareId);
    setShareStatus("帳號分享網址已啟用；之後保存的農場狀態會自動同步到這裡。");
    showToast("分享網址已產生");
  } catch (error) {
    setShareStatus(shareErrorMessage(error), true);
  } finally {
    setShareBusy(false);
  }
}

async function copyShareUrl() {
  const url = elements.shareLink.value;
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
  } catch (error) {
    elements.shareLink.focus();
    elements.shareLink.select();
    document.execCommand("copy");
  }
  setShareStatus("分享網址已複製。");
  showToast("分享網址已複製");
}

async function revokeFarmShare() {
  if (!window.confirm("確定停止分享嗎？原網址會立即失效。")) return;
  setShareBusy(true);
  setShareStatus("正在停止分享…");
  try {
    await window.PuzzleFirebase.revokeShare(CLOUD_SAVE_KEY);
    shareActive = false;
    clearShareLink();
    setShareStatus("已停止分享，原網址不再能開啟農場。");
    showToast("已停止分享");
  } catch (error) {
    setShareStatus(shareErrorMessage(error), true);
  } finally {
    setShareBusy(false);
  }
}

function adoptSharedFarmRecord(record) {
  const shared = window.PuzzleShare.normalizeShareRecord(
    record,
    CLOUD_SAVE_KEY,
    (data) => Boolean(normalizeLoadedState(data))
  );
  const parsed = shared ? normalizeLoadedState(shared.data) : null;
  if (!parsed) return false;
  const sourceRevision = Math.max(0, Number(shared.sourceRevision) || 0);
  const updatedAt = Math.max(0, Number(shared.updatedAt) || 0);
  if (sourceRevision < sharedSourceRevision || (sourceRevision === sharedSourceRevision && updatedAt <= sharedUpdatedAt)) return false;
  state = parsed;
  simulateTo(state, Date.now());
  sharedSourceRevision = sourceRevision;
  sharedUpdatedAt = updatedAt;
  return true;
}

function showSharedFarmUnavailable(error) {
  elements.shareErrorCopy.textContent = shareErrorMessage(error);
  window.setTimeout(() => {
    if (!elements.shareErrorDialog.open) elements.shareErrorDialog.showModal();
  }, 0);
}

async function loadSharedFarm(gate) {
  document.body.classList.add("is-readonly");
  elements.readonlyBanner.hidden = true;
  try {
    if (!SHARE_ID) throw new Error("分享網址格式不正確。");
    if (!window.PuzzleFirebase?.enabled || !window.PuzzleFirebase?.loadShare) throw new Error("分享服務目前無法使用。");
    const record = await window.PuzzleFirebase.loadShare(SHARE_ID);
    if (!adoptSharedFarmRecord(record)) throw new Error("分享網址可能已失效或停止分享。");
    document.title = "唯讀農場 · 格田收割記";
    elements.readonlyBanner.hidden = false;
    if (window.PuzzleFirebase.watchShare) {
      sharedFarmUnsubscribe = window.PuzzleFirebase.watchShare(SHARE_ID, (nextRecord) => {
        if (!nextRecord) {
          showSharedFarmUnavailable(new Error("分享網址可能已失效或停止分享。"));
          return;
        }
        if (!adoptSharedFarmRecord(nextRecord)) return;
        renderAll();
        showToast("已同步帳號的最新農場狀態");
      }, (error) => {
        console.warn("無法即時同步分享農場", error);
        showToast("分享農場暫時無法即時同步");
      });
    }
    return true;
  } catch (error) {
    state = createInitialState(Date.now());
    showSharedFarmUnavailable(error);
    return false;
  } finally {
    gate?.close();
  }
}

function scheduleNote(startAt, frequency, duration, volume, type = "sine", endFrequency = frequency) {
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), startAt + duration);
  gain.gain.setValueAtTime(Math.max(.0001, volume), startAt);
  gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + .02);
}

function scheduleRustle(startAt, bright = false) {
  if (!rustleBuffer || rustleBuffer.sampleRate !== audioContext.sampleRate) {
    const frameCount = Math.ceil(audioContext.sampleRate * .16);
    rustleBuffer = audioContext.createBuffer(1, frameCount, audioContext.sampleRate);
    const samples = rustleBuffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) {
      const envelope = 1 - index / samples.length;
      samples[index] = (Math.random() * 2 - 1) * envelope;
    }
  }
  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();
  source.buffer = rustleBuffer;
  filter.type = "bandpass";
  filter.frequency.value = bright ? 1450 : 820;
  filter.Q.value = .8;
  gain.gain.setValueAtTime(bright ? .075 : .055, startAt);
  gain.gain.exponentialRampToValueAtTime(.0001, startAt + .15);
  source.connect(filter).connect(gain).connect(audioContext.destination);
  source.start(startAt);
}

function playTone(kind = "hit") {
  if (!state.settings.sound) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    audioContext ||= new AudioContextClass();
    const schedule = () => {
      const now = audioContext.currentTime + .008;
      if (kind === "purchase") {
        scheduleNote(now, 523.25, .14, .035);
        scheduleNote(now + .075, 659.25, .16, .032);
        scheduleNote(now + .15, 783.99, .22, .035);
      } else if (kind === "damage") {
        scheduleRustle(now, false);
        scheduleNote(now, 175, .085, .027, "triangle", 105);
      } else if (kind === "cutComplete") {
        scheduleRustle(now, true);
        scheduleNote(now, 360, .11, .028, "triangle", 620);
        scheduleNote(now + .075, 820, .16, .026, "sine", 1040);
      } else if (kind === "plant") {
        scheduleRustle(now, false);
        scheduleNote(now + .035, 260, .16, .025, "sine", 430);
      } else if (kind === "machine") {
        scheduleNote(now, 120, .16, .035, "square", 82);
        scheduleNote(now + .09, 520, .12, .022, "triangle", 690);
      } else if (kind === "water") {
        scheduleNote(now, 680, .13, .022, "sine", 430);
        scheduleNote(now + .09, 840, .16, .018, "sine", 560);
      } else if (kind === "fertilizer") {
        scheduleRustle(now, false);
        scheduleNote(now, 145, .15, .03, "square", 105);
        scheduleNote(now + .08, 330, .14, .022, "triangle", 460);
      } else if (kind === "place") {
        scheduleNote(now, 310, .1, .024, "triangle", 390);
      } else {
        scheduleNote(now, 190, .075, .026, "triangle", 120);
      }
    };
    if (audioContext.state === "suspended") audioContext.resume().then(schedule).catch(() => {});
    else schedule();
  } catch (error) { /* Audio is optional. */ }
}

function worldPoint(row, col) {
  return { x: (col - row) * TILE_W / 2, y: (col + row) * TILE_H / 2 };
}

function worldPointFromScreen(x, y) {
  return { x: (x - camera.x) / camera.scale, y: (y - camera.y) / camera.scale };
}

function chooseFarmerTarget() {
  const plotIds = state?.ownedPlots || [];
  if (!plotIds.length) return null;
  const plotId = plotIds[Math.floor(Math.random() * plotIds.length)];
  const indexes = indexesForPlot(plotId);
  const index = indexes[Math.floor(Math.random() * indexes.length)];
  return worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE);
}

function chooseFarmerAction() {
  const roll = Math.random();
  if (roll < .28) return ["hoe", 1700 + Math.random() * 900];
  if (roll < .53) return ["water", 1800 + Math.random() * 1100];
  if (roll < .78) return ["rest", 1500 + Math.random() * 900];
  if (roll < .92) return ["sing", 1700 + Math.random() * 1100];
  return ["look", 1000 + Math.random() * 700];
}

function updateFarmer(now) {
  if (!state?.ownedPlots?.length) return;
  if (!farmer.initialized) {
    const start = worldPoint(Math.floor(indexesForPlot(INITIAL_PLOT_ID)[4] / BOARD_SIZE), indexesForPlot(INITIAL_PLOT_ID)[4] % BOARD_SIZE);
    Object.assign(farmer, { x: start.x, y: start.y, targetX: start.x, targetY: start.y, initialized: true, lastUpdateAt: now });
  }
  const elapsed = clamp(now - farmer.lastUpdateAt, 0, 80);
  farmer.lastUpdateAt = now;
  if (farmer.action !== "walk") {
    if (now >= farmer.actionStartedAt + farmer.actionDuration) {
      farmer.action = "walk";
      const target = chooseFarmerTarget();
      if (target) Object.assign(farmer, { targetX: target.x, targetY: target.y });
    }
    return;
  }
  const dx = farmer.targetX - farmer.x;
  const dy = farmer.targetY - farmer.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 3) {
    farmer.x = farmer.targetX;
    farmer.y = farmer.targetY;
    const [action, duration] = chooseFarmerAction();
    farmer.action = action;
    farmer.actionStartedAt = now;
    farmer.actionDuration = duration;
    return;
  }
  // Sprite rows are ordered front, back, left, right.  World +Y is the
  // screen-facing/down direction, while +X is the screen-right direction.
  farmer.directionRow = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 2) : (dy > 0 ? 0 : 1);
  const speed = state.settings.reducedMotion ? .035 : .075;
  const distanceStep = Math.min(distance, speed * elapsed);
  farmer.x += dx / distance * distanceStep;
  farmer.y += dy / distance * distanceStep;
}

function drawFarmerAction(action, x, contactY, progress) {
  const swing = Math.sin(progress * Math.PI);
  ctx.save();
  ctx.lineCap = "round";
  if (action === "hoe") {
    ctx.translate(x + 12, contactY - 26);
    ctx.rotate(-.62 + swing * 1.05);
    ctx.strokeStyle = "#71462f";
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(24, 17); ctx.stroke();
    ctx.strokeStyle = "#bdc6ab";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(19, 14); ctx.lineTo(31, 9); ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = .5 + swing * .4;
    ctx.strokeStyle = "#a96b43";
    ctx.lineWidth = 2;
    for (let mark = -1; mark <= 1; mark += 1) {
      ctx.beginPath(); ctx.moveTo(x + mark * 8 - 5, contactY + 2); ctx.lineTo(x + mark * 8 + 4, contactY - 2); ctx.stroke();
    }
    ctx.restore();
    return;
  }
  if (action === "water") {
    ctx.translate(x + 14, contactY - 27);
    ctx.rotate(.42 - swing * .72);
    ctx.fillStyle = "#79bdc6";
    ctx.strokeStyle = "#3d7474";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 8, 10, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(7, 5); ctx.lineTo(22, -2); ctx.stroke();
    ctx.restore();
    if (!LOW_POWER_RENDER) {
      ctx.fillStyle = "rgba(153,228,235,.92)";
      for (let drop = 0; drop < 4; drop += 1) {
        const dropX = x + 25 + drop * 6;
        const dropY = contactY - 17 + ((nowSafeFarmerTime() / 130 + drop * 7) % 16);
        ctx.beginPath(); ctx.arc(dropX, dropY, 2.1, 0, Math.PI * 2); ctx.fill();
      }
    }
    return;
  }
  if (action === "rest") {
    ctx.strokeStyle = "#f4d89b";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x - 17, contactY - 31); ctx.quadraticCurveTo(x - 5, contactY - 38, x + 3, contactY - 28); ctx.stroke();
    ctx.fillStyle = "#96d7db";
    ctx.beginPath(); ctx.arc(x + 19, contactY - 47 - swing * 3, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + 26, contactY - 39 - swing * 2, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  if (action === "sing") {
    ctx.fillStyle = "rgba(255,250,226,.96)";
    ctx.strokeStyle = "rgba(79,73,48,.38)";
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x + 14, contactY - 65, 34, 23, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#567b58";
    ctx.font = "800 16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("♪", x + 31, contactY - 53 + Math.sin(swing * Math.PI) * 2);
    ctx.restore();
    return;
  }
  ctx.restore();
}

function nowSafeFarmerTime() {
  return farmer.lastUpdateAt > 0 ? farmer.lastUpdateAt : performance.now();
}

function drawFarmer(now) {
  if (!farmer.initialized) return;
  const image = images.get(FARMER_SPRITE);
  const contactY = farmer.y + TILE_H * .42;
  const actionProgress = farmer.action === "walk"
    ? 0
    : clamp((now - farmer.actionStartedAt) / Math.max(1, farmer.actionDuration), 0, 1);
  const frame = farmer.action === "walk" ? Math.floor(now / 180) % 3 : 1;
  const bounce = farmer.action === "walk" && !state.settings.reducedMotion ? Math.sin(now / 115) * 1.2 : 0;
  ctx.save();
  ctx.fillStyle = "rgba(37,30,20,.24)";
  ctx.beginPath(); ctx.ellipse(farmer.x + 2, contactY + 1, 17, 5.5, 0, 0, Math.PI * 2); ctx.fill();
  if (image) {
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = .98;
    ctx.drawImage(image, frame * 16, farmer.directionRow * 18, 16, 18, farmer.x - 22, contactY - 52 + bounce, 44, 50);
  } else {
    ctx.fillStyle = "#f5c995";
    ctx.beginPath(); ctx.arc(farmer.x, contactY - 35, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#4c7f55";
    ctx.beginPath(); ctx.arc(farmer.x, contactY - 42, 12, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#8b5a3b";
    ctx.fillRect(farmer.x - 9, contactY - 26, 18, 20);
  }
  ctx.restore();
  if (farmer.action !== "walk") drawFarmerAction(farmer.action, farmer.x, contactY, actionProgress);
}

function decorationSlotWorldPoint(slot) {
  if (!slot) return null;
  if (slot.slotType === "corner") return worldPoint(slot.row + .5, slot.col + .5);
  if (slot.direction === "vertical") return worldPoint(slot.row, slot.col + .5);
  return worldPoint(slot.row + .5, slot.col);
}

function decorationSlotAdjacentIndexes(slot) {
  if (!slot) return [];
  const indexes = [];
  if (slot.slotType === "corner") {
    for (const row of [slot.row, slot.row + 1]) {
      for (const col of [slot.col, slot.col + 1]) indexes.push(row * BOARD_SIZE + col);
    }
  } else if (slot.direction === "vertical") {
    indexes.push(slot.row * BOARD_SIZE + slot.col, slot.row * BOARD_SIZE + slot.col + 1);
  } else {
    indexes.push(slot.row * BOARD_SIZE + slot.col, (slot.row + 1) * BOARD_SIZE + slot.col);
  }
  return indexes.filter((index) => {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
  });
}

function decorationSlotKey(slot) {
  return slot ? [slot.slotType, slot.row, slot.col, slot.direction || ""].join(":") : "";
}

function placedDecorationSlotKey(placed) {
  return decorationSlotKey(placed);
}

function decorationSlotPlotId(slot) {
  return plotIdForIndex(decorationSlotAdjacentIndexes(slot)[0] ?? -1);
}

function decorationPlacementStatus(slot, decorationId = selection?.id) {
  const item = getDecoration(decorationId);
  if (!slot || !item) return { valid: false, reason: "請靠近種植格之間的格縫" };
  if (item.slotType !== slot.slotType) {
    return { valid: false, reason: item.slotType === "edge" ? "這件裝飾要放在田埂邊線" : "這件裝飾要放在四格交叉點" };
  }
  const adjacent = decorationSlotAdjacentIndexes(slot);
  if (adjacent.length !== (slot.slotType === "corner" ? 4 : 2)) return { valid: false, reason: "裝飾不能超出農田邊界" };
  if (!adjacent.every((index) => state.ownedPlots.includes(plotIdForIndex(index)))) return { valid: false, reason: "裝飾兩側的土地都必須先購買" };
  if (adjacent.some((index) => getPlant(state.cells[index]?.plantId)?.type === "tree")) return { valid: false, reason: "這個位置會碰到樹木，請換一個格縫" };
  if (state.decorations.some((placed) => HarvestCore.decorationSlotsConflict(placed, slot))) {
    return { valid: false, reason: "這個位置或相連的端點已有裝飾" };
  }
  return { valid: true, reason: "" };
}

function isDecorationSlotAvailable(slot, decorationId = selection?.id) {
  return decorationPlacementStatus(slot, decorationId).valid;
}

function decorationSlotAtScreen(x, y) {
  const world = worldPointFromScreen(x, y);
  const rowFloat = world.y / TILE_H - world.x / TILE_W;
  const colFloat = world.x / TILE_W + world.y / TILE_H;
  const rowBase = Math.floor(rowFloat);
  const colBase = Math.floor(colFloat);
  const candidates = [];
  const selectedDecoration = selection?.kind === "decoration" ? getDecoration(selection.id) : null;
  const addCandidate = (slot) => {
    if (selectedDecoration && slot.slotType !== selectedDecoration.slotType) return;
    if (!selectedDecoration && !state.decorations.some(item => decorationSlotKey(item) === decorationSlotKey(slot))) return;
    const point = decorationSlotWorldPoint(slot);
    if (!point) return;
    // Project onto the seam so a click near either post picks the correct fence.
    const dx = world.x - point.x;
    const dy = world.y - point.y;
    const vx = TILE_W / 2;
    const vy = (slot.direction === "vertical" ? -1 : 1) * TILE_H / 2;
    const t = slot.slotType === "edge" ? clamp((dx * vx + dy * vy) / (vx*vx + vy*vy), -.46, .46) : 0;
    const distance = Math.hypot(dx - t * vx, dy - t * vy);
    candidates.push({ slot, distance });
  };
  for (let row = rowBase - 1; row <= rowBase + 1; row += 1) {
    for (let col = colBase - 1; col <= colBase + 1; col += 1) {
      if (row >= 0 && row < BOARD_SIZE - 1 && col >= 0 && col < BOARD_SIZE) {
        addCandidate({ slotType: "edge", direction: "horizontal", row, col });
      }
      if (row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE - 1) {
        addCandidate({ slotType: "edge", direction: "vertical", row, col });
      }
      if (row >= 0 && row < BOARD_SIZE - 1 && col >= 0 && col < BOARD_SIZE - 1) {
        addCandidate({ slotType: "corner", row, col });
      }
    }
  }
  const radius = selectedDecoration ? Math.min(30, (LOW_POWER_RENDER ? 26 : 18) / camera.scale) : 10;
  const nearby = candidates.filter(candidate => candidate.distance <= radius).sort((a,b) => a.distance - b.distance);
  const best = nearby[0];
  if (!best) return null;
  // At a junction, prefer a free seam only when the pointer is ambiguous.
  return nearby.find(({ slot, distance }) => distance <= best.distance + 1 && isDecorationSlotAvailable(slot))?.slot || best.slot;
}

function drawDecorationItem(item, slot, alpha = 1) {
  const file = slot.direction === "vertical" ? item.imageVertical || item.image : item.imageHorizontal || item.image;
  const image = images.get(file);
  const { parts, flip } = HarvestCore.decorationGeometry(slot, item, worldPoint);
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const { x, y } of parts) {
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    const width = item.renderWidth;
    if (image) {
      const height = width * image.naturalHeight / image.naturalWidth;
      ctx.drawImage(image, -width / 2, -height, width, height);
    } else {
      ctx.textAlign = "center";
      ctx.font = width + "px sans-serif";
      ctx.fillText(item.emoji, 0, 0);
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawDecorationSlotPreview(slot, item, valid) {
  if (!slot || !item) return;
  drawDecorationItem(item, slot, valid ? .68 : .42);
  const { outline } = HarvestCore.decorationGeometry(slot, item, worldPoint);
  ctx.save();
  ctx.fillStyle = valid ? "rgba(125,224,145,.26)" : "rgba(242,111,91,.26)";
  ctx.strokeStyle = valid ? "#9bea9f" : "#ff896f";
  ctx.lineWidth = 2 / camera.scale;
  ctx.beginPath();
  for (const point of outline) ctx.lineTo(point.x, point.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function farmSurfaceElement() {
  const phaserCanvas = elements.phaserLayer?.querySelector("canvas");
  if (phaserFarmRenderer?.isActive() && phaserCanvas) {
    const rect = phaserCanvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return phaserCanvas;
  }
  return elements.canvas;
}

function farmSurfaceRect() {
  return farmSurfaceElement().getBoundingClientRect();
}

function resizeCanvas() {
  const rect = farmSurfaceRect();
  const dpr = Math.min(LOW_POWER_RENDER ? 1.25 : 2, window.devicePixelRatio || 1);
  canvasWidth = Math.max(1, rect.width);
  canvasHeight = Math.max(1, rect.height);
  elements.canvas.width = Math.round(canvasWidth * dpr);
  elements.canvas.height = Math.round(canvasHeight * dpr);
  elements.canvas.style.width = `${canvasWidth}px`;
  elements.canvas.style.height = `${canvasHeight}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!didInitialFocus && state) {
    focusOwnedFarm();
    didInitialFocus = true;
  } else constrainCamera();
}

function farmSurfaceBounds(plotIds) {
  const indexes = plotIds.flatMap(indexesForPlot);
  const points = indexes.map((index) => worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE));
  return {
    minX: Math.min(...points.map((point) => point.x)) - TILE_W / 2,
    maxX: Math.max(...points.map((point) => point.x)) + TILE_W / 2,
    minY: Math.min(...points.map((point) => point.y)) - TILE_H / 2,
    maxY: Math.max(...points.map((point) => point.y)) + TILE_H / 2 + TILE_DEPTH
  };
}

function ownedFarmSurfaceBounds() {
  return farmSurfaceBounds(state.ownedPlots);
}

function constrainCamera() {
  if (!state || !canvasWidth || !canvasHeight || !state.ownedPlots.length) return;
  const bounds = ownedFarmSurfaceBounds();
  const scaledWidth = (bounds.maxX - bounds.minX) * camera.scale;
  const scaledHeight = (bounds.maxY - bounds.minY) * camera.scale;
  const visibleX = Math.min(150, canvasWidth * 0.24, scaledWidth * 0.45);
  const visibleY = Math.min(110, canvasHeight * 0.24, scaledHeight * 0.45);
  const minCameraX = visibleX - bounds.maxX * camera.scale;
  const maxCameraX = canvasWidth - visibleX - bounds.minX * camera.scale;
  const minCameraY = visibleY - bounds.maxY * camera.scale;
  const maxCameraY = canvasHeight - visibleY - bounds.minY * camera.scale;
  camera.x = clamp(camera.x, minCameraX, maxCameraX);
  camera.y = clamp(camera.y, minCameraY, maxCameraY);
}

function setZoom(nextScale, anchorX = canvasWidth / 2, anchorY = canvasHeight / 2) {
  const oldScale = camera.scale;
  const next = clamp(nextScale, MIN_ZOOM, MAX_ZOOM);
  const worldX = (anchorX - camera.x) / oldScale;
  const worldY = (anchorY - camera.y) / oldScale;
  camera.scale = next;
  camera.x = anchorX - worldX * next;
  camera.y = anchorY - worldY * next;
  constrainCamera();
}

function focusOwnedFarm() {
  if (!state || !canvasWidth || !canvasHeight) return;
  const indexes = state.ownedPlots.flatMap(indexesForPlot);
  const points = indexes.map((index) => worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE));
  const minX = Math.min(...points.map((point) => point.x)) - TILE_W * 0.7;
  const maxX = Math.max(...points.map((point) => point.x)) + TILE_W * 0.7;
  const minY = Math.min(...points.map((point) => point.y)) - TILE_W * 0.78;
  const maxY = Math.max(...points.map((point) => point.y)) + TILE_H + TILE_DEPTH;
  const scale = clamp(Math.min((canvasWidth - 70) / (maxX - minX), (canvasHeight - 70) / (maxY - minY)), MIN_ZOOM, 1.95);
  camera.scale = scale;
  camera.x = canvasWidth / 2 - ((minX + maxX) / 2) * scale;
  camera.y = canvasHeight / 2 - ((minY + maxY) / 2) * scale;
  constrainCamera();
}

function focusPlot(plotId, { highlightPlot = true } = {}) {
  if (!state?.ownedPlots.includes(plotId) || !canvasWidth || !canvasHeight) return false;
  const center = plotGeometry(plotId).center;
  const targetScale = clamp(Math.min(canvasWidth / (TILE_W * 5.2), canvasHeight / (TILE_H * 7)), 0.78, 1.55);
  const from = { scale: camera.scale, x: camera.x, y: camera.y };
  camera.scale = targetScale;
  camera.x = canvasWidth / 2 - center.x * targetScale;
  camera.y = canvasHeight * 0.51 - center.y * targetScale;
  constrainCamera();
  const target = { scale: camera.scale, x: camera.x, y: camera.y };
  camera.scale = from.scale;
  camera.x = from.x;
  camera.y = from.y;
  const now = performance.now();
  cameraFocusAnimation = state.settings.reducedMotion
    ? null
    : { from, target, startedAt: now, duration: 440 };
  if (!cameraFocusAnimation) Object.assign(camera, target);
  focusedPlotId = highlightPlot ? plotId : null;
  focusedPlotStartedAt = highlightPlot ? now : -Infinity;
  keyboardIndex = indexesForPlot(plotId)[4];
  return true;
}

function updateCameraFocus(now) {
  if (!cameraFocusAnimation) return;
  const progress = clamp((now - cameraFocusAnimation.startedAt) / cameraFocusAnimation.duration, 0, 1);
  const eased = 1 - (1 - progress) ** 3;
  camera.scale = cameraFocusAnimation.from.scale + (cameraFocusAnimation.target.scale - cameraFocusAnimation.from.scale) * eased;
  camera.x = cameraFocusAnimation.from.x + (cameraFocusAnimation.target.x - cameraFocusAnimation.from.x) * eased;
  camera.y = cameraFocusAnimation.from.y + (cameraFocusAnimation.target.y - cameraFocusAnimation.from.y) * eased;
  if (progress >= 1) {
    cameraFocusAnimation = null;
    constrainCamera();
  }
}

function pathDiamond(context, x, y) {
  context.beginPath();
  context.moveTo(x, y - TILE_H / 2);
  context.lineTo(x + TILE_W / 2, y);
  context.lineTo(x, y + TILE_H / 2);
  context.lineTo(x - TILE_W / 2, y);
  context.closePath();
}

function pathCellSurface(context, x, y) {
  context.beginPath();
  context.moveTo(x, y - CELL_SURFACE_H / 2);
  context.lineTo(x + CELL_SURFACE_W / 2, y);
  context.lineTo(x, y + CELL_SURFACE_H / 2);
  context.lineTo(x - CELL_SURFACE_W / 2, y);
  context.closePath();
}

function plotGeometry(plotId) {
  const cached = PLOT_GEOMETRY_CACHE.get(plotId);
  if (cached) return cached;
  const plotRow = Math.floor(plotId / PLOT_GRID_SIZE) * 3;
  const plotCol = (plotId % PLOT_GRID_SIZE) * 3;
  const topCell = worldPoint(plotRow, plotCol);
  const rightCell = worldPoint(plotRow, plotCol + 2);
  const bottomCell = worldPoint(plotRow + 2, plotCol + 2);
  const leftCell = worldPoint(plotRow + 2, plotCol);
  const geometry = {
    plotRow,
    plotCol,
    top: { x: topCell.x, y: topCell.y - TILE_H / 2 },
    right: { x: rightCell.x + TILE_W / 2, y: rightCell.y },
    bottom: { x: bottomCell.x, y: bottomCell.y + TILE_H / 2 },
    left: { x: leftCell.x - TILE_W / 2, y: leftCell.y },
    center: worldPoint(plotRow + 1, plotCol + 1)
  };
  PLOT_GEOMETRY_CACHE.set(plotId, geometry);
  return geometry;
}

function isWorldPointVisible(x, y, padding = TILE_W * 2.5) {
  const screenX = x * camera.scale + camera.x;
  const screenY = y * camera.scale + camera.y;
  const scaledPadding = padding * camera.scale;
  return screenX >= -scaledPadding && screenX <= canvasWidth + scaledPadding
    && screenY >= -scaledPadding && screenY <= canvasHeight + scaledPadding;
}

function pathPlotTop(geometry) {
  ctx.beginPath();
  ctx.moveTo(geometry.top.x, geometry.top.y);
  ctx.lineTo(geometry.right.x, geometry.right.y);
  ctx.lineTo(geometry.bottom.x, geometry.bottom.y);
  ctx.lineTo(geometry.left.x, geometry.left.y);
  ctx.closePath();
}

function drawPlotBase(plot, ownedPlots) {
  const geometry = plotGeometry(plot.id);
  const owned = ownedPlots.has(plot.id);
  const areaSelection = selection?.kind === "decoration" || selectionUsesCenter();
  const selectedTarget = selection && !areaSelection && pendingActionPlotId === plot.id;
  const selectable = selection && !areaSelection && !selectedTarget && isValidSelectionPlot(plot.id);

  ctx.beginPath();
  ctx.moveTo(geometry.left.x, geometry.left.y);
  ctx.lineTo(geometry.bottom.x, geometry.bottom.y);
  ctx.lineTo(geometry.bottom.x, geometry.bottom.y + TILE_DEPTH);
  ctx.lineTo(geometry.left.x, geometry.left.y + TILE_DEPTH);
  ctx.closePath();
  ctx.fillStyle = owned ? "#70452c" : "rgba(46,76,48,.36)";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(geometry.right.x, geometry.right.y);
  ctx.lineTo(geometry.bottom.x, geometry.bottom.y);
  ctx.lineTo(geometry.bottom.x, geometry.bottom.y + TILE_DEPTH);
  ctx.lineTo(geometry.right.x, geometry.right.y + TILE_DEPTH);
  ctx.closePath();
  ctx.fillStyle = owned ? "#5b3825" : "rgba(36,65,43,.42)";
  ctx.fill();

  pathPlotTop(geometry);
  const gradient = ctx.createLinearGradient(geometry.top.x, geometry.top.y, geometry.bottom.x, geometry.bottom.y);
  if (owned) {
    gradient.addColorStop(0, "#7e6842");
    gradient.addColorStop(.52, "#6d5437");
    gradient.addColorStop(1, "#5b422e");
  } else {
    gradient.addColorStop(0, "rgba(104,137,78,.62)");
    gradient.addColorStop(1, "rgba(61,93,59,.68)");
  }
  ctx.fillStyle = gradient;
  ctx.fill();

  if (owned) {
    ctx.save();
    pathPlotTop(geometry);
    ctx.clip();
    ctx.strokeStyle = "rgba(67,37,24,.18)";
    ctx.lineWidth = 2;
    for (let offset = -240; offset <= 240; offset += 18) {
      ctx.beginPath();
      ctx.moveTo(geometry.left.x + offset, geometry.left.y - 90);
      ctx.lineTo(geometry.left.x + offset + 360, geometry.left.y + 90);
      ctx.stroke();
    }
    for (let speck = 0; speck < 24; speck += 1) {
      const angle = (speck * 2.399) + plot.id;
      const radius = 18 + (speck % 7) * 14;
      const x = geometry.center.x + Math.cos(angle) * radius * 1.35;
      const y = geometry.center.y + Math.sin(angle) * radius * .48;
      ctx.fillStyle = speck % 3 ? "rgba(67,38,25,.2)" : "rgba(230,174,112,.18)";
      ctx.beginPath();
      ctx.ellipse(x, y, 2.2, 1.2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    for (const index of indexesForPlot(plot.id)) {
      const row = Math.floor(index / BOARD_SIZE);
      const col = index % BOARD_SIZE;
      const point = worldPoint(row, col);
      pathCellSurface(ctx, point.x, point.y);
      ctx.fillStyle = (row + col) % 2 ? "rgba(174,113,72,.92)" : "rgba(166,104,66,.94)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,235,187,.28)";
      ctx.lineWidth = 1 / camera.scale;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(point.x - CELL_SURFACE_W / 2 + 5, point.y - 1);
      ctx.lineTo(point.x, point.y - CELL_SURFACE_H / 2 + 2);
      ctx.lineTo(point.x + CELL_SURFACE_W / 2 - 5, point.y - 1);
      ctx.strokeStyle = "rgba(255,222,164,.16)";
      ctx.stroke();
    }
  }

  if (selectedTarget) {
    pathPlotTop(geometry);
    ctx.fillStyle = "rgba(255,226,124,.24)";
    ctx.fill();
  }

  ctx.save();
  pathPlotTop(geometry);
  ctx.strokeStyle = selectedTarget ? "#ffe27c" : selectable ? "rgba(255,226,124,.48)" : owned ? "rgba(255,239,195,.5)" : "rgba(225,239,198,.15)";
  ctx.lineWidth = (selectedTarget ? 5 : selectable ? 2.5 : 2) / camera.scale;
  if (selectable) ctx.setLineDash([7 / camera.scale, 6 / camera.scale]);
  ctx.stroke();
  ctx.restore();
}

function drawWeed(x, y, progress, mature) {
  const size = mature ? 1 : 0.35 + progress * 0.65;
  ctx.save();
  ctx.translate(x, y + TILE_H * 0.4);
  ctx.scale(size, size);
  ctx.fillStyle = "rgba(42,42,24,.22)";
  ctx.beginPath();
  ctx.ellipse(0, 4, 25, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  const blades = [-22, -15, -8, 0, 8, 15, 22];
  blades.forEach((offset, bladeIndex) => {
    ctx.beginPath();
    ctx.moveTo(offset * 0.35, 3);
    ctx.quadraticCurveTo(offset * 0.7, -15 - (bladeIndex % 3) * 5, offset, -27 - (bladeIndex % 2) * 7);
    ctx.quadraticCurveTo(offset * 0.3, -19, offset * 0.35, 3);
    ctx.fillStyle = bladeIndex % 2 ? "#648f43" : "#86a852";
    ctx.fill();
  });
  ctx.restore();
}

function drawMountain(x, y, scale, backColor, frontColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = backColor;
  ctx.beginPath();
  ctx.moveTo(-155, 55);
  ctx.lineTo(-42, -98);
  ctx.lineTo(42, 12);
  ctx.lineTo(98, -58);
  ctx.lineTo(185, 55);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(244,241,213,.72)";
  ctx.beginPath();
  ctx.moveTo(-42, -98);
  ctx.lineTo(-74, -55);
  ctx.lineTo(-35, -64);
  ctx.lineTo(-8, -51);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = frontColor;
  ctx.beginPath();
  ctx.moveTo(-170, 55);
  ctx.quadraticCurveTo(-78, 5, -8, 45);
  ctx.quadraticCurveTo(82, -2, 190, 55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTree(x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(31,44,27,.18)";
  ctx.beginPath();
  ctx.ellipse(7, 8, 34, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6d4930";
  ctx.fillRect(-5, -28, 10, 35);
  ctx.fillStyle = "#2e6841";
  ctx.beginPath(); ctx.arc(-15, -40, 22, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#3f8250";
  ctx.beginPath(); ctx.arc(12, -45, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#5a985b";
  ctx.beginPath(); ctx.arc(-2, -65, 25, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawFarmhouse(x, y, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = "rgba(36,42,25,.2)";
  ctx.beginPath(); ctx.ellipse(18, 17, 70, 18, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#dca967";
  ctx.fillRect(-48, -46, 96, 62);
  ctx.fillStyle = "#b86a48";
  ctx.beginPath(); ctx.moveTo(-62, -43); ctx.lineTo(0, -88); ctx.lineTo(62, -43); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#70412d";
  ctx.fillRect(-13, -20, 26, 36);
  ctx.fillStyle = "#9ed0cd";
  ctx.fillRect(-38, -29, 17, 17);
  ctx.fillRect(21, -29, 17, 17);
  ctx.strokeStyle = "rgba(65,54,37,.45)";
  ctx.lineWidth = 3;
  ctx.strokeRect(-38, -29, 17, 17);
  ctx.strokeRect(21, -29, 17, 17);
  ctx.fillStyle = "#f2cf72";
  ctx.beginPath(); ctx.arc(6, -1, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawWorldBackdrop() {
  const grassGradient = ctx.createLinearGradient(0, -700, 0, 2100);
  grassGradient.addColorStop(0, "#a9c983");
  grassGradient.addColorStop(.48, "#86ad69");
  grassGradient.addColorStop(1, "#6f985c");
  ctx.fillStyle = grassGradient;
  ctx.fillRect(-2600, -900, 5200, 3400);

  ctx.save();
  ctx.fillStyle = "rgba(242,232,164,.09)";
  for (let patch = 0; patch < 96; patch += 1) {
    const x = ((patch * 347) % 4400) - 2200;
    const y = ((patch * 193) % 2600) - 500;
    ctx.beginPath();
    ctx.ellipse(x, y, 18 + patch % 5 * 8, 7 + patch % 3 * 4, (patch % 7) * .18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSideScenery() {
  fullFarmBounds ||= farmSurfaceBounds(ALL_PLOT_IDS);
  const bounds = fullFarmBounds;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  drawMountain(bounds.minX - 330, centerY - 115, 1.05, "rgba(82,118,86,.72)", "rgba(74,127,75,.82)");
  drawMountain(bounds.maxX + 325, centerY - 85, .92, "rgba(91,126,91,.68)", "rgba(84,137,79,.76)");

  ctx.save();
  ctx.fillStyle = "rgba(82,151,161,.68)";
  ctx.beginPath();
  ctx.ellipse(bounds.minX - 235, centerY + 205, 108, 49, -.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(221,239,202,.6)";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = "rgba(232,250,233,.42)";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(bounds.minX - 243, centerY + 202, 62, 18, -.18, .2, 2.3); ctx.stroke();
  ctx.restore();

  drawFarmhouse(bounds.maxX + 145, centerY + 175, .82);
  drawTree(bounds.minX - 145, centerY - 15, 1.05);
  drawTree(bounds.minX - 245, centerY + 55, .78);
  drawTree(bounds.maxX + 115, centerY - 65, .9);
  drawTree(bounds.maxX + 215, centerY + 45, .7);

  ctx.save();
  ctx.fillStyle = "rgba(250,220,102,.8)";
  for (let flower = 0; flower < 13; flower += 1) {
    const side = flower % 2 ? -1 : 1;
    const x = side < 0 ? bounds.minX - 112 - (flower % 4) * 18 : bounds.maxX + 112 + (flower % 3) * 16;
    const y = centerY - 110 + flower * 19;
    ctx.beginPath(); ctx.arc(x, y, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function plantVisualPoint(cell, fallbackIndex) {
  const plant = getPlant(cell?.plantId);
  const safeFallbackIndex = Number.isInteger(fallbackIndex) ? fallbackIndex : 0;
  const anchorIndex = Number.isInteger(cell?.plantAnchorIndex) ? cell.plantAnchorIndex : safeFallbackIndex;
  if (!plant || plant.type !== "tree" || !Number.isInteger(anchorIndex)) {
    return worldPoint(Math.floor(safeFallbackIndex / BOARD_SIZE), safeFallbackIndex % BOARD_SIZE);
  }
  const occupiedIndexes = getPlantPlacementIndexes(anchorIndex, plant.id);
  if (!occupiedIndexes.length) return worldPoint(Math.floor(anchorIndex / BOARD_SIZE), anchorIndex % BOARD_SIZE);
  const points = occupiedIndexes.map((index) => worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE));
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length
  };
}

function plantMetrics(cell) {
  const plant = getPlant(cell.plantId);
  const mature = cell.phase === "mature";
  const progress = mature ? 1 : clamp(cell.growthProgress, 0, 1);
  const growthScale = 0.28 + progress * 0.72;
  const image = plant.image ? images.get(plant.image) : null;
  const footprint = getPlantFootprint(plant);
  const base = plant.type === "tree" ? Math.max(104, footprint * 74) : TALL_PLANT_IDS.has(plant.id) ? 94 : plant.id === "cabbage" ? 70 : 82;
  const ratio = image ? (image.naturalWidth / image.naturalHeight || 1) : 1;
  const height = plant.image ? base * growthScale : 42 * growthScale;
  const width = plant.image ? Math.min(base * 1.18, height * ratio) : 52 * growthScale;
  return { plant, mature, progress, growthScale, image, height, width, footprint, contactY: TILE_H * 0.42 };
}

function drawPlant(cell, x, y, now) {
  const { plant, mature, progress, growthScale, image, height, width, footprint, contactY } = plantMetrics(cell);
  if (!plant.image) {
    drawWeed(x, y, progress, mature);
    return;
  }
  if (!image) {
    ctx.font = `${20 + progress * 16}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(plant.emoji, x, y + contactY);
    return;
  }
  const bob = mature && !state.settings.reducedMotion && !LOW_POWER_RENDER ? Math.sin(now / 650 + x * 0.03) * .65 : 0;
  ctx.save();
  ctx.fillStyle = "rgba(47,35,22,.25)";
  ctx.beginPath();
  ctx.ellipse(x, y + contactY - 2, Math.max(23, footprint * TILE_W * .36) * growthScale, Math.max(7, footprint * TILE_H * .16) * growthScale, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!LOW_POWER_RENDER) {
    ctx.shadowColor = "rgba(39,28,19,.28)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 5;
  }
  ctx.globalAlpha = mature ? 1 : 0.82;
  ctx.drawImage(image, x - width / 2, y + contactY - height + bob, width, height);
  ctx.restore();
}

function drawBar(x, y, ratio, color) {
  const width = 48;
  const height = 5;
  ctx.fillStyle = "rgba(26,31,22,.45)";
  ctx.fillRect(x - width / 2, y, width, height);
  ctx.fillStyle = color;
  ctx.fillRect(x - width / 2 + 1, y + 1, (width - 2) * clamp(ratio, 0, 1), height - 2);
}

function drawDeviceBadge(device, x, y, accent) {
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255,250,232,.94)";
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2 / camera.scale;
  ctx.beginPath(); ctx.arc(x, y, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  const image = device.image ? images.get(device.image) : null;
  if (image) ctx.drawImage(image, x - 15, y - 15, 30, 30);
  else {
    ctx.fillStyle = "#203b28";
    ctx.font = "18px sans-serif";
    ctx.fillText(device.emoji, x, y);
  }
  ctx.fillStyle = "#173b2a";
  ctx.font = "800 8px sans-serif";
  ctx.fillText(`${device.range}×${device.range}`, x, y + 24);
  ctx.restore();
}

function automationCellPath(targets) {
  const rows = new Map();
  for (const index of targets) {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(col);
  }
  const path = [];
  [...rows.keys()].sort((a, b) => a - b).forEach((row, rowOrder) => {
    const cols = rows.get(row).sort((a, b) => a - b);
    if (rowOrder % 2) cols.reverse();
    for (const col of cols) path.push(row * BOARD_SIZE + col);
  });
  return path;
}

function automationPathMotion(path, fallbackX, fallbackY, now, phaseOffset, cellsPerSecond, restingPhase = 0) {
  const points = path.map((index) => worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE));
  const segmentCount = Math.max(0, points.length - 1);
  const cycleMs = segmentCount ? segmentCount * 2 / cellsPerSecond * 1000 : 1000;
  const phase = state.settings.reducedMotion ? restingPhase : ((now + phaseOffset) % cycleMs) / cycleMs;
  const loopDistance = phase * segmentCount * 2;
  const movingForward = loopDistance <= segmentCount;
  const pathDistance = movingForward ? loopDistance : segmentCount * 2 - loopDistance;
  const pathIndex = segmentCount ? Math.min(segmentCount, Math.floor(pathDistance)) : 0;
  const endIndex = segmentCount ? clamp(pathIndex + 1, 0, segmentCount) : pathIndex;
  const progress = pathIndex === endIndex ? 0 : pathDistance - pathIndex;
  const start = points[pathIndex] || { x: fallbackX, y: fallbackY };
  const end = points[endIndex] || start;
  const movement = movingForward
    ? { x: end.x - start.x, y: end.y - start.y }
    : { x: start.x - end.x, y: start.y - end.y };
  if (!movement.x && !movement.y && points.length > 1) {
    const previous = points[Math.max(0, pathIndex - 1)] || start;
    movement.x = start.x - previous.x;
    movement.y = start.y - previous.y;
    if (!movingForward) {
      movement.x *= -1;
      movement.y *= -1;
    }
  }
  if (!movement.x && !movement.y) movement.x = 1;
  return {
    x: start.x + (end.x - start.x) * progress,
    y: start.y + (end.y - start.y) * progress,
    movement,
    heading: Math.atan2(movement.y, movement.x)
  };
}

function automationRangeGeometry(device, plotId, centerIndex) {
  const safeCenterIndex = Number.isInteger(centerIndex) && centerIndex >= 0 && centerIndex < BOARD_SIZE * BOARD_SIZE
    ? centerIndex
    : indexesForPlot(plotId)[4];
  const targets = automationTargetIndexes(device?.range, plotId, state.ownedPlots, safeCenterIndex);
  if (!targets.length) return null;
  const anchor = worldPoint(Math.floor(safeCenterIndex / BOARD_SIZE), safeCenterIndex % BOARD_SIZE);
  let minX = Infinity; let maxX = -Infinity;
  let minY = Infinity; let maxY = -Infinity;
  let minRow = BOARD_SIZE; let maxRow = -1;
  let minCol = BOARD_SIZE; let maxCol = -1;
  for (const index of targets) {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const point = worldPoint(row, col);
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
    if (row < minRow) minRow = row;
    if (row > maxRow) maxRow = row;
    if (col < minCol) minCol = col;
    if (col > maxCol) maxCol = col;
  }
  return {
    targets,
    path: automationCellPath(targets),
    minRow,
    maxRow,
    minCol,
    maxCol,
    // The operation path is derived from the same cell set used by the
    // simulator, so a machine no longer gets a guessed ellipse.
    radiusX: Math.max(TILE_W / 2, Math.max(Math.abs(anchor.x - minX), Math.abs(maxX - anchor.x)) + TILE_W / 2),
    radiusY: Math.max(TILE_H / 2, Math.max(Math.abs(anchor.y - minY), Math.abs(maxY - anchor.y)) + TILE_H / 2)
  };
}

function drawAutomationTargetCells(kind, geometry, now, fillAlpha = 1) {
  if (!geometry?.targets?.length) return;
  const sprinkler = kind === "sprinkler";
  const pulse = state.settings.reducedMotion ? .22 : .13 + (Math.sin(now / 120) + 1) * .055;
  ctx.lineWidth = (2.5 + pulse * 5) / camera.scale;
  for (const index of geometry.targets) {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const point = worldPoint(row, col);
    const cellPulse = state.settings.reducedMotion
      ? pulse
      : pulse * (.82 + (Math.sin(now / 150 + index * .19) + 1) * .09);
    pathCellSurface(ctx, point.x, point.y);
    ctx.fillStyle = sprinkler
      ? `rgba(126,218,238,${cellPulse * .38 * fillAlpha})`
      : `rgba(255,211,89,${cellPulse * .42 * fillAlpha})`;
    ctx.fill();
    ctx.strokeStyle = sprinkler ? "rgba(183,244,255,.88)" : "rgba(255,235,141,.9)";
    ctx.stroke();
  }
}

function drawSelectedAutomationRange(kind, device, plotId, geometry, now) {
  const selected = selection?.kind === kind && selection.id === device?.id && selection.sourcePlot === plotId;
  if (!selected) return;
  if (!geometry) return;
  ctx.save();
  drawAutomationTargetCells(kind, geometry, now);
  ctx.restore();
}

const HARVESTER_MODELS = Object.freeze({
  tractor: { body: "#5baf4b", top: "#9bd66a", side: "#2e733e", glass: "#bce7df", accent: "#f2c24e", attachment: "blade" },
  combine: { body: "#e9ad38", top: "#ffd978", side: "#b97820", glass: "#b7e5df", accent: "#5e873c", attachment: "header" },
  hopper: { body: "#5b9bb0", top: "#9dd7d3", side: "#376d83", glass: "#d7f2e7", accent: "#edc65a", attachment: "hopper" },
  steam: { body: "#c65b3f", top: "#eb9562", side: "#873b32", glass: "#d2e9df", accent: "#f1ca5d", attachment: "chimney" },
  autonomous: { body: "#765db7", top: "#b6a1ed", side: "#4a397f", glass: "#d4f4ef", accent: "#f6d76b", attachment: "sensor" },
  sawmill: { body: "#91603b", top: "#d19a5a", side: "#5e3927", glass: "#d7e7d1", accent: "#f0c75b", attachment: "saw" },
  lumber: { body: "#6d4d39", top: "#ae7950", side: "#402d28", glass: "#d7e7d1", accent: "#f0c75b", attachment: "crane" },
  fertilizer: { body: "#4d845d", top: "#8ecb88", side: "#2f6b47", glass: "#d7ebe0", accent: "#e6c357", attachment: "hopper" }
});

// Kenney's preview renders have different transparent margins. The offset is
// measured from the vehicle operation anchor so every chassis meets the same
// ground shadow instead of appearing to float or sink into the soil.
const KENNEY_VEHICLE_Y_OFFSETS = Object.freeze({
  "kenney-tractor.png": -45,
  "kenney-tractor-shovel.png": -43,
  "kenney-delivery.png": -47,
  "kenney-delivery-flat.png": -44,
  "kenney-garbage-truck.png": -45,
  "kenney-truck-flat.png": -41,
  "kenney-truck.png": -42
});

const KENNEY_DIRECTION_SPRITE_Y = -45;

function vehicleDirectionKey(movement) {
  const vx = Number(movement?.x) || 0;
  const vy = Number(movement?.y) || 0;
  if (vx < 0 && vy >= 0) return "down-left";
  if (vx >= 0 && vy >= 0) return "down-right";
  if (vx < 0) return "up-left";
  return "up-right";
}

function drawVehicleWheel(x, y, color, highlight) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, 6.5, 4.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = highlight;
  ctx.beginPath();
  ctx.ellipse(x, y - .2, 2.2, 1.7, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawKenneyVehicleAttachment(device, now) {
  // The Kenney previews already contain the 2.5D vehicle body. These small
  // overlays keep the machine's job readable without replacing the model
  // with a flat icon: a saw for forestry, logs for hauling, and a tank for
  // the larger crop machines.
  if (device.model === "sawmill") {
    ctx.fillStyle = "#e7e1cb";
    ctx.beginPath(); ctx.arc(29, 7, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#8b6c42"; ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = "#68533a";
    ctx.beginPath(); ctx.arc(29, 7, 2, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (device.model === "lumber") {
    ctx.fillStyle = "#9e6438";
    ctx.strokeStyle = "#5e3927"; ctx.lineWidth = 1;
    for (let log = 0; log < 3; log += 1) {
      ctx.beginPath(); ctx.roundRect(-25 + log * 5, -18 + (log % 2) * 3, 18, 5, 2); ctx.fill(); ctx.stroke();
    }
    return;
  }
  if (device.model === "fertilizer") {
    const pulse = state.settings.reducedMotion ? 0 : Math.sin(now / 190) * .8;
    // A hopper and a rotating spinner turn the free Kenney flatbed into a
    // readable fertilizer spreader while keeping the original 2.5D chassis.
    ctx.fillStyle = "#3d7658";
    ctx.strokeStyle = "#244936";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-23, -18); ctx.lineTo(-7, -21); ctx.lineTo(1, -15); ctx.lineTo(-15, -12); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#d9b54e";
    ctx.beginPath();
    ctx.moveTo(-20, -17); ctx.lineTo(-9, -19); ctx.lineTo(-3, -15); ctx.lineTo(-14, -14); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#dce7ce";
    ctx.fillRect(-5, -19, 2, 8);
    ctx.fillStyle = "#e9c65a";
    ctx.save();
    ctx.translate(-18, 5);
    ctx.rotate(pulse / 4 + (state.settings.reducedMotion ? 0 : now / 150));
    ctx.beginPath(); ctx.ellipse(0, 0, 7, 2.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  if (device.model === "hopper" || device.model === "steam" || device.model === "autonomous") {
    const pulse = state.settings.reducedMotion ? 0 : Math.sin(now / 180) * .7;
    ctx.fillStyle = device.model === "autonomous" ? "#f6d76b" : "#d8b45c";
    ctx.globalAlpha = .9;
    ctx.beginPath(); ctx.roundRect(-8, -32 - pulse, 16, 5, 2); ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawHarvesterVehicle(device, x, y, heading, now, movement = null) {
  const model = HARVESTER_MODELS[device.model] || HARVESTER_MODELS.combine;
  const pulse = state.settings.reducedMotion ? 0 : Math.sin(now / 160) * .8;
  const directionImageFile = device.directionImages?.[vehicleDirectionKey(movement)];
  const directionImage = directionImageFile ? images.get(directionImageFile) : null;
  const image = directionImage || (device.image ? images.get(device.image) : null);
  ctx.save();
  ctx.translate(x, y);
  if (image) {
    // Direction renders keep the Kenney chassis upright while the front of
    // the vehicle always follows the current board edge. This avoids the
    // sideways/backwards look caused by rotating one baked isometric image.
    if (!directionImage) ctx.scale(Number(movement?.x) > 0 ? -1 : 1, 1);
    ctx.imageSmoothingEnabled = true;
    const spriteY = directionImage ? KENNEY_DIRECTION_SPRITE_Y : (KENNEY_VEHICLE_Y_OFFSETS[device.image] ?? -44);
    ctx.drawImage(image, -32, spriteY, 64, 64);
    drawKenneyVehicleAttachment(device, now);
    ctx.restore();
    return;
  }
  ctx.rotate(heading || 0);
  ctx.scale(1, .72);
  ctx.lineJoin = "round";

  // Far wheels sit behind the chassis, making the icon read as a small 2.5D
  // vehicle instead of a single flat side-facing image.
  drawVehicleWheel(-13, -12, "#26352c", "#9aa48c");
  drawVehicleWheel(15, -12, "#26352c", "#9aa48c");

  ctx.fillStyle = model.side;
  ctx.beginPath();
  ctx.moveTo(-23, -9); ctx.lineTo(17, -9); ctx.lineTo(23, -3); ctx.lineTo(23, 7); ctx.lineTo(-18, 7); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = model.top;
  ctx.beginPath();
  ctx.moveTo(-22, -12); ctx.lineTo(13, -12); ctx.lineTo(22, -4); ctx.lineTo(-16, -4); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = model.body;
  ctx.beginPath();
  ctx.moveTo(-16, -4); ctx.lineTo(22, -4); ctx.lineTo(22, 5); ctx.lineTo(-16, 5); ctx.closePath();
  ctx.fill();

  if (device.model === "sawmill" || device.model === "lumber") {
    ctx.fillStyle = model.top;
    ctx.beginPath(); ctx.roundRect(-15, -17, 23, 9, 2); ctx.fill();
    ctx.fillStyle = model.glass;
    ctx.fillRect(-9, -15, 9, 5);
  } else if (device.model === "autonomous") {
    ctx.fillStyle = model.glass;
    ctx.beginPath(); ctx.ellipse(-2, -12, 10, 5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = model.accent;
    ctx.beginPath(); ctx.arc(3, -17, 2.4 + pulse * .15, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = model.glass;
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(6, -10); ctx.lineTo(11, -5); ctx.lineTo(-10, -5); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(38,63,53,.48)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  if (model.attachment === "blade" || model.attachment === "header") {
    ctx.fillStyle = model.accent;
    ctx.fillRect(21, -5, 8, 9);
    ctx.strokeStyle = model.side;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(27, -7); ctx.lineTo(27, 6); ctx.stroke();
    if (model.attachment === "header") {
      ctx.fillStyle = "#f4d86a";
      for (let tine = -6; tine <= 6; tine += 4) ctx.fillRect(28, tine - 1, 7, 2);
    }
  } else if (model.attachment === "hopper") {
    ctx.fillStyle = model.accent;
    ctx.beginPath(); ctx.moveTo(-24, -5); ctx.lineTo(-17, -9); ctx.lineTo(-17, 4); ctx.lineTo(-24, 1); ctx.closePath(); ctx.fill();
  } else if (model.attachment === "chimney") {
    ctx.fillStyle = model.accent;
    ctx.fillRect(-15, -22, 4, 10);
    ctx.beginPath(); ctx.arc(-13, -23, 3, Math.PI, 0); ctx.fill();
  } else if (model.attachment === "sensor") {
    ctx.strokeStyle = model.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(9, -15); ctx.lineTo(17, -22); ctx.stroke();
    ctx.fillStyle = model.accent;
    ctx.beginPath(); ctx.arc(18, -23, 2.5 + pulse * .2, 0, Math.PI * 2); ctx.fill();
  } else if (model.attachment === "saw") {
    ctx.fillStyle = "#e6ddc2";
    ctx.beginPath(); ctx.arc(23, 1, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#9b7c54";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = model.side;
    ctx.beginPath(); ctx.arc(23, 1, 2, 0, Math.PI * 2); ctx.fill();
  } else if (model.attachment === "crane") {
    ctx.strokeStyle = model.accent;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(13, -7); ctx.lineTo(21, -21); ctx.lineTo(30, -22); ctx.stroke();
    ctx.fillStyle = "#bd7e42";
    ctx.beginPath(); ctx.arc(31, -22, 3, 0, Math.PI * 2); ctx.fill();
  }

  // Near wheels overlap the lower body, reinforcing the depth order.
  drawVehicleWheel(-13, 8, "#1e2b27", "#aab39c");
  drawVehicleWheel(15, 8, "#1e2b27", "#aab39c");
  ctx.restore();
}

function drawHarvesterOperation(device, plotId, x, y, geometry, now) {
  const path = geometry?.path || [];
  const motion = automationPathMotion(path, x, y, now, plotId * 137, HARVESTER_CELLS_PER_SECOND);
  const vehicleX = motion.x;
  const vehicleY = motion.y + 7;
  const headingVector = motion.movement;
  const heading = motion.heading;
  const forestry = device.targetType === "tree";

  ctx.save();
  ctx.fillStyle = "rgba(39,32,21,.25)";
  ctx.beginPath(); ctx.ellipse(vehicleX, vehicleY + 10, 22, 7, 0, 0, Math.PI * 2); ctx.fill();

  if (!state.settings.reducedMotion && !LOW_POWER_RENDER) {
    ctx.fillStyle = forestry ? "rgba(126,84,44,.72)" : "rgba(114,145,67,.66)";
    for (let particle = 0; particle < 5; particle += 1) {
      const lag = 11 + particle * 6;
      ctx.beginPath();
      ctx.arc(vehicleX - Math.cos(heading) * lag, vehicleY - Math.sin(heading) * lag + 4 + (particle % 2) * 4, 1.8 + particle % 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawHarvesterVehicle(device, vehicleX, vehicleY - 6, heading, now, headingVector);
  ctx.restore();
}

function drawSprinklerOperation(device, plotId, x, y, geometry, now) {
  const phase = state.settings.reducedMotion ? 0 : now / 720 + plotId;
  const reachX = geometry?.radiusX || TILE_W / 2;
  const reachY = geometry?.radiusY || TILE_H / 2;
  ctx.save();
  ctx.strokeStyle = "rgba(148,226,241,.72)";
  ctx.fillStyle = "rgba(196,242,250,.84)";
  ctx.lineWidth = 2 / camera.scale;
  for (let jet = 0; jet < (LOW_POWER_RENDER ? 2 : 4); jet += 1) {
    const angle = phase + jet * Math.PI / 2;
    const endX = x + Math.cos(angle) * reachX;
    const endY = y + 2 + Math.sin(angle) * reachY;
    ctx.beginPath();
    ctx.moveTo(x, y - 16);
    ctx.quadraticCurveTo((x + endX) / 2, Math.min(y - 42, endY - 35), endX, endY);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(endX, endY, 2.8, 0, Math.PI * 2); ctx.fill();
  }
  const ripple = state.settings.reducedMotion ? 14 : 10 + (now / 45 % 22);
  ctx.globalAlpha = state.settings.reducedMotion ? .45 : 1 - (ripple - 10) / 24;
  ctx.beginPath(); ctx.ellipse(x, y + 8, ripple * 2.2, ripple * .7, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function deviceAnchorPoint(placed, fallback) {
  const index = Number.isInteger(placed?.centerIndex) && placed.centerIndex >= 0 && placed.centerIndex < BOARD_SIZE * BOARD_SIZE
    ? placed.centerIndex
    : null;
  if (index == null) return fallback;
  return worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE);
}

function drawDevices(plotId, x, y, now, harvesterState, sprinklerState) {
  const harvester = harvesterState ? getHarvester(harvesterState.id) : null;
  const sprinkler = sprinklerState ? getSprinkler(sprinklerState.id) : null;
  if (!harvester && !sprinkler) return;

  const harvesterPoint = harvesterState ? deviceAnchorPoint(harvesterState, { x, y }) : null;
  const sprinklerPoint = sprinklerState ? deviceAnchorPoint(sprinklerState, { x, y }) : null;
  const defaultCenterIndex = indexesForPlot(plotId)[4];
  const harvesterCenterIndex = Number.isInteger(harvesterState?.centerIndex) ? harvesterState.centerIndex : defaultCenterIndex;
  const sprinklerCenterIndex = Number.isInteger(sprinklerState?.centerIndex) ? sprinklerState.centerIndex : defaultCenterIndex;
  const harvesterGeometry = harvester ? automationRangeGeometry(harvester, plotId, harvesterCenterIndex) : null;
  const sprinklerGeometry = sprinkler ? automationRangeGeometry(sprinkler, plotId, sprinklerCenterIndex) : null;
  if (harvester) drawSelectedAutomationRange("harvester", harvester, plotId, harvesterGeometry, now);
  if (sprinkler) drawSelectedAutomationRange("sprinkler", sprinkler, plotId, sprinklerGeometry, now);
  if (harvester) drawHarvesterOperation(harvester, plotId, harvesterPoint.x, harvesterPoint.y, harvesterGeometry, now);
  if (sprinkler) drawSprinklerOperation(sprinkler, plotId, sprinklerPoint.x, sprinklerPoint.y, sprinklerGeometry, now);
  const sameAnchor = harvesterPoint && sprinklerPoint && harvesterPoint.x === sprinklerPoint.x && harvesterPoint.y === sprinklerPoint.y;
  if (harvester) drawDeviceBadge(harvester, harvesterPoint.x + (sameAnchor ? -25 : 0), harvesterPoint.y - 38, "rgba(226,174,67,.82)");
  if (sprinkler) drawDeviceBadge(sprinkler, sprinklerPoint.x + (sameAnchor ? 25 : 0), sprinklerPoint.y - 38, "rgba(105,197,218,.82)");
}

function firstAutomationByPlot(placements) {
  const byPlot = new Map();
  for (const placed of placements) {
    if (!byPlot.has(placed.plotId)) byPlot.set(placed.plotId, placed);
  }
  return byPlot;
}

function drawFertilizerOperation(plotId, x, y, now) {
  // Do not spend animation work on a fertilized plot that is fully outside
  // the viewport. Large farms can keep dozens of fertilizer stacks active.
  if (!isWorldPointVisible(x, y)) return;

  const fertilizedEntries = [];
  let fertilizerEffect = null;
  let rounds = 0;
  for (const index of indexesForPlot(plotId)) {
    const cell = state.cells[index];
    const effect = getFertilizerEffect(cell);
    if (!effect.count) continue;
    fertilizedEntries.push({ index, effect });
    if (!fertilizerEffect || effect.count > fertilizerEffect.count) fertilizerEffect = effect;
    if (effect.rounds > rounds) rounds = effect.rounds;
  }
  if (!fertilizedEntries.length || !fertilizerEffect) return;
  const fertilizer = getFertilizer(fertilizerEffect.stacks[0]?.id);
  if (!fertilizer) return;
  const path = automationCellPath(fertilizedEntries.map(({ index }) => index));
  const motion = automationPathMotion(path, x, y, now, plotId * 173, FERTILIZER_CELLS_PER_SECOND, .5);
  const machineX = motion.x;
  const machineY = motion.y + 7;
  const movement = motion.movement;
  const heading = motion.heading;
  const vectorLength = Math.max(1, Math.hypot(movement.x, movement.y));
  const backX = -movement.x / vectorLength;
  const backY = -movement.y / vectorLength;
  const sideX = -backY;
  const sideY = backX;

  ctx.save();
  ctx.fillStyle = "rgba(46,33,20,.24)";
  ctx.beginPath(); ctx.ellipse(machineX, machineY + 10, 25, 7.5, 0, 0, Math.PI * 2); ctx.fill();
  if (!state.settings.reducedMotion) {
    ctx.fillStyle = "rgba(225,180,74,.78)";
    for (let grain = 0; grain < (LOW_POWER_RENDER ? 2 : 6); grain += 1) {
      const drift = 18 + (grain % 3) * 9;
      const spread = (Math.floor(grain / 3) * 2 - 1) * (9 + (grain % 3) * 3);
      const flutter = Math.sin(now / 115 + grain * 1.7) * 2;
      const grainX = machineX + backX * drift + sideX * spread;
      const grainY = machineY + backY * drift + sideY * spread * .45 + 7 + flutter;
      ctx.beginPath(); ctx.arc(grainX, grainY, 1.6 + grain % 2 * .5, 0, Math.PI * 2); ctx.fill();
    }
  }
  drawHarvesterVehicle(FERTILIZER_MACHINE, machineX, machineY - 6, heading, now, movement);
  ctx.restore();

  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "800 10px sans-serif";
  ctx.fillStyle = "rgba(255,249,222,.94)";
  ctx.strokeStyle = "rgba(93,73,53,.55)";
  ctx.lineWidth = 1 / camera.scale;
  ctx.beginPath(); ctx.roundRect(machineX - 18, machineY - 32, 36, 15, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#624728";
  ctx.fillText(`${fertilizer.emoji}${fertilizerEffect.count > 1 ? ` ×${fertilizerEffect.count}` : ""} · ${rounds}`, machineX, machineY - 24.5);
  ctx.restore();
}

function plotOutline(plotId, color, lineWidth = 3) {
  const geometry = plotGeometry(plotId);
  pathPlotTop(geometry);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth / camera.scale;
  ctx.stroke();
}

function drawLockedPlots(ownedPlots) {
  const price = getLandPrice(state.ownedPlots.length);
  const affordable = price != null && state.gold >= price;
  for (const plot of PLOTS) {
    if (ownedPlots.has(plot.id)) continue;
    const point = plotGeometry(plot.id).center;
    if (!isWorldPointVisible(point.x, point.y, TILE_W * 3)) continue;
    plotOutline(plot.id, affordable ? "rgba(255,223,109,.72)" : "rgba(231,241,209,.2)", affordable ? 3 : 2);
    ctx.save();
    ctx.translate(point.x, point.y - 8);
    ctx.fillStyle = affordable ? "rgba(20,55,35,.88)" : "rgba(25,51,34,.62)";
    ctx.beginPath();
    ctx.arc(0, 0, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "22px sans-serif";
    ctx.fillText(affordable ? "＋" : "🔒", 0, 1);
    ctx.restore();
  }
}

function drawPlacementSelectionPreview() {
  if (selection?.kind === "decoration" && (pendingDecorationSlot || hoverDecorationSlot)) {
    const item = getDecoration(selection.id);
    const slot = pendingDecorationSlot || hoverDecorationSlot;
    drawDecorationSlotPreview(slot, item, isDecorationSlotAvailable(slot, selection.id));
    return;
  }
  if (!selectionUsesCenter() || pendingActionPlotId == null || pendingActionIndex == null) return;
  const isAutomation = isRangeSelection();
  const item = isAutomation
    ? selection.kind === "harvester" ? getHarvester(selection.id) : getSprinkler(selection.id)
    : getPlant(selection.id);
  const targets = isAutomation
    ? selectedAutomationTargetIndexes(pendingActionPlotId, item)
    : getPlantPlacementIndexes(pendingActionIndex, selection.id);
  const center = selectedAutomationCenterIndex();
  const expectedSize = isAutomation ? targets.length : getPlantFootprint(item) ** 2;
  const validPlacement = isAutomation || (targets.length === expectedSize && targets.every((index) => state.ownedPlots.includes(plotIdForIndex(index))));
  ctx.save();
  ctx.fillStyle = !validPlacement ? "rgba(232,111,92,.18)" : isAutomation && selection.kind === "sprinkler" ? "rgba(115,216,236,.16)" : "rgba(245,197,82,.16)";
  ctx.strokeStyle = !validPlacement ? "rgba(255,151,125,.8)" : isAutomation && selection.kind === "sprinkler" ? "rgba(168,239,250,.72)" : "rgba(255,224,105,.74)";
  ctx.lineWidth = 2 / camera.scale;
  if (isAutomation) {
    const geometry = automationRangeGeometry(item, pendingActionPlotId, center);
    if (geometry) {
      drawAutomationTargetCells(selection.kind, geometry, performance.now(), 0.72);
    }
  } else {
    for (const index of targets) {
      const row = Math.floor(index / BOARD_SIZE);
      const col = index % BOARD_SIZE;
      const point = worldPoint(row, col);
      pathCellSurface(ctx, point.x, point.y);
      ctx.fill();
      ctx.stroke();
    }
  }
  const centerRow = Math.floor(center / BOARD_SIZE);
  const centerCol = center % BOARD_SIZE;
  const centerPoint = worldPoint(centerRow, centerCol);
  pathCellSurface(ctx, centerPoint.x, centerPoint.y);
  ctx.fillStyle = "rgba(255,255,255,.12)";
  ctx.fill();
  ctx.strokeStyle = validPlacement ? "#fff4ad" : "#ff9a7a";
  ctx.lineWidth = 4 / camera.scale;
  ctx.stroke();
  ctx.restore();
}

function drawPlacedGroundDecorations() {
  for (const decoration of state.decorations) {
    const item = getDecoration(decoration.id);
    const point = decorationSlotWorldPoint(decoration);
    if (item?.layer === "ground" && point && isWorldPointVisible(point.x, point.y, TILE_W * 2)) {
      drawDecorationItem(item, decoration);
    }
  }
}

function decorationSceneNodes() {
  const nodes = [];
  for (const decoration of state.decorations) {
    const item = getDecoration(decoration.id);
    const point = decorationSlotWorldPoint(decoration);
    if (!item || !point || item.layer === "ground" || !isWorldPointVisible(point.x, point.y, TILE_W * 3)) continue;
    nodes.push({
      kind: "decoration",
      depth: point.y + (item.contactOffsetY || 8),
      x: point.x,
      item,
      decoration,
      point
    });
  }
  return nodes;
}

function cellPaintOrder() {
  return CELL_PAINT_ORDER;
}

function drawActionAnimations(now) {
  for (let i = plantBursts.length - 1; i >= 0; i -= 1) {
    const burst = plantBursts[i];
    const age = now - burst.startedAt;
    const duration = state.settings.reducedMotion ? 180 : 820;
    if (age < 0) continue;
    if (age > duration) {
      plantBursts.splice(i, 1);
      continue;
    }
    const progress = clamp(age / duration, 0, 1);
    const rise = 1 - (1 - progress) ** 3;
    ctx.save();
    ctx.translate(burst.x, burst.y + TILE_H * .39);
    ctx.globalAlpha = Math.sin(progress * Math.PI);
    ctx.strokeStyle = "rgba(91,57,35,.72)";
    ctx.lineWidth = 2 / camera.scale;
    ctx.beginPath();
    ctx.ellipse(0, 2, 9 + progress * 22, 3 + progress * 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let seed = 0; seed < 3; seed += 1) {
      const seedX = (seed - 1) * 10;
      const fall = Math.min(1, progress * 2.2);
      ctx.fillStyle = "#765036";
      ctx.beginPath();
      ctx.ellipse(seedX, -32 + fall * 31 + Math.sin(seed * 2.1) * 3, 2.5, 1.7, seed * .7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = burst.color;
    ctx.lineWidth = 3 / camera.scale;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -20 * rise); ctx.stroke();
    ctx.fillStyle = burst.color;
    ctx.beginPath(); ctx.ellipse(-6 * rise, -13 * rise, 7 * rise, 3.5 * rise, -.45, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6 * rise, -18 * rise, 7 * rise, 3.5 * rise, .45, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  for (let i = deviceBursts.length - 1; i >= 0; i -= 1) {
    const burst = deviceBursts[i];
    const duration = state.settings.reducedMotion ? 180 : burst.kind === "fertilizer" ? 1100 : burst.kind === "sprinkler" ? 920 : 760;
    const age = now - burst.startedAt;
    if (age > duration) {
      deviceBursts.splice(i, 1);
      continue;
    }
    const progress = clamp(age / duration, 0, 1);
    const fade = 1 - progress;
    ctx.save();
    ctx.translate(burst.x, burst.y - 8);
    if (burst.kind === "fertilizer") {
      const affectedIndexes = indexesForPlot(burst.plotId)
        .filter((index) => getFertilizerEffect(state.cells[index]).count > 0);
      const stride = Math.max(1, Math.ceil(affectedIndexes.length / (LOW_POWER_RENDER ? 5 : 9)));
      affectedIndexes.filter((_, index) => index % stride === 0).forEach((index, order, visibleIndexes) => {
        const point = worldPoint(Math.floor(index / BOARD_SIZE), index % BOARD_SIZE);
        const stagger = clamp(progress * 1.55 - order / Math.max(1, visibleIndexes.length) * .42, 0, 1);
        const pulse = Math.sin(stagger * Math.PI);
        ctx.save();
        ctx.translate(point.x - burst.x, point.y - burst.y + 8);
        ctx.globalAlpha = pulse * .8;
        pathCellSurface(ctx, 0, 0);
        ctx.fillStyle = "rgba(237,199,91,.38)";
        ctx.fill();
        ctx.strokeStyle = `rgba(117,157,78,${pulse})`;
        ctx.lineWidth = 2.4 / camera.scale;
        ctx.stroke();
        if (!state.settings.reducedMotion && !LOW_POWER_RENDER) {
          ctx.fillStyle = `rgba(244,214,116,${pulse})`;
          for (let grain = 0; grain < 3; grain += 1) {
            const grainX = (grain - 1) * 9;
            const grainY = -25 + stagger * 23 + Math.sin(order + grain) * 3;
            ctx.beginPath(); ctx.arc(grainX, grainY, 1.8, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
      });
      ctx.save();
      ctx.rotate(state.settings.reducedMotion ? 0 : progress * Math.PI * 5);
      ctx.strokeStyle = `rgba(234,194,78,${fade * .9})`;
      ctx.lineWidth = 3 / camera.scale;
      ctx.beginPath(); ctx.ellipse(0, 10, 18 + progress * 18, 7 + progress * 7, 0, 0, Math.PI * 2); ctx.stroke();
      for (let arm = 0; arm < 4; arm += 1) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(28 + progress * 12, 0); ctx.stroke();
      }
      ctx.restore();
    } else if (burst.kind === "sprinkler") {
      ctx.strokeStyle = `rgba(132,225,241,${fade * .9})`;
      ctx.lineWidth = 3 / camera.scale;
      for (let ring = 0; ring < 3; ring += 1) {
        const ringProgress = clamp(progress * 1.45 - ring * .16, 0, 1);
        ctx.beginPath();
        ctx.ellipse(0, 14, 18 + ringProgress * 70, 7 + ringProgress * 24, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = `rgba(199,244,250,${fade})`;
      for (let drop = 0; drop < 8; drop += 1) {
        const angle = drop * Math.PI / 4;
        const radius = 18 + progress * 72;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * radius, Math.sin(angle) * radius * .38 - 32 * Math.sin(progress * Math.PI), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.rotate(progress * Math.PI * 2.5);
      ctx.strokeStyle = `rgba(255,215,106,${fade})`;
      ctx.lineWidth = 4 / camera.scale;
      ctx.beginPath(); ctx.arc(0, 0, 18 + progress * 52, 0, Math.PI * 2); ctx.stroke();
      for (let spark = 0; spark < 10; spark += 1) {
        ctx.rotate(Math.PI / 5);
        const inner = 20 + progress * 45;
        ctx.beginPath(); ctx.moveTo(inner, 0); ctx.lineTo(inner + 12 * fade, 0); ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawEffects(now) {
  for (let i = swingMarks.length - 1; i >= 0; i -= 1) {
    const mark = swingMarks[i];
    const duration = state.settings.reducedMotion ? 110 : 320;
    const age = now - mark.startedAt;
    if (age > duration) {
      swingMarks.splice(i, 1);
      continue;
    }
    const progress = clamp(age / duration, 0, 1);
    const sweep = 1 - (1 - progress) ** 3;
    ctx.save();
    ctx.translate(mark.x, mark.y + 4);
    ctx.rotate(-.48 + sweep * .54);
    ctx.globalAlpha = Math.sin(progress * Math.PI) * (mark.harvested ? 1 : .7);
    ctx.strokeStyle = "#fff4b1";
    ctx.lineWidth = 5 / camera.scale;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-34, -15);
    ctx.quadraticCurveTo(0, 9, 35, -11);
    ctx.stroke();
    ctx.globalAlpha *= .55;
    ctx.beginPath();
    ctx.moveTo(-27, -22);
    ctx.quadraticCurveTo(2, 3, 30, -19);
    ctx.stroke();
    ctx.globalAlpha = Math.sin(progress * Math.PI) * (mark.harvested ? 1 : .55);
    ctx.strokeStyle = mark.color || "#7dae50";
    ctx.lineWidth = 2.5 / camera.scale;
    const fragmentCount = mark.harvested ? 7 : 2;
    for (let leaf = 0; leaf < fragmentCount; leaf += 1) {
      const direction = leaf % 2 ? -1 : 1;
      const spread = 6 + (leaf % 4) * 8;
      const offset = direction * spread * progress;
      const lift = Math.sin(progress * Math.PI) * (13 + leaf % 3 * 7);
      ctx.beginPath();
      ctx.moveTo(offset, -4 - lift);
      ctx.lineTo(offset + direction * (5 + leaf % 3), -10 - lift - progress * 7);
      ctx.stroke();
    }
    if (mark.harvested) {
      ctx.fillStyle = `rgba(210,180,126,${(1 - progress) * .34})`;
      for (let dust = 0; dust < 4; dust += 1) {
        const angle = dust * Math.PI / 2 + .4;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * progress * 24, 6 + Math.sin(angle) * progress * 8, 5 + progress * 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  for (let i = effects.length - 1; i >= 0; i -= 1) {
    const effect = effects[i];
    const age = now - effect.startedAt;
    if (age > 760) {
      effects.splice(i, 1);
      continue;
    }
    const progress = age / 760;
    ctx.save();
    ctx.globalAlpha = 1 - progress;
    ctx.fillStyle = effect.color;
    ctx.font = "900 17px sans-serif";
    ctx.textAlign = "center";
    ctx.shadowColor = "rgba(49,30,18,.75)";
    ctx.shadowBlur = 3;
    ctx.fillText(effect.text, effect.x, effect.y - progress * 38);
    ctx.restore();
  }
}

function drawFarm(now = performance.now()) {
  if (!state || !canvasWidth || !canvasHeight) return;
  if (FRAME_INTERVAL && now - lastFarmFrameAt < FRAME_INTERVAL) {
    window.requestAnimationFrame(drawFarm);
    return;
  }
  lastFarmFrameAt = now;
  updateCameraFocus(now);
  updateFarmer(now);
  if (phaserFarmRenderer?.isActive()) {
    phaserFarmRenderer.update({
      state,
      readOnly: READ_ONLY,
      camera,
      now,
      reducedMotion: Boolean(state.settings?.reducedMotion),
      selection,
      pendingActionPlotId,
      pendingActionIndex,
      pendingDecorationSlot,
      hoverDecorationSlot,
      decorationPreviewValid: selection?.kind === "decoration"
        ? isDecorationSlotAvailable(pendingDecorationSlot || hoverDecorationSlot, selection.id)
        : false,
      hoverIndex,
      keyboardIndex,
      focusedPlotId,
      focusedPlotStartedAt,
      toolCursor,
      farmer,
      effects,
      swingMarks,
      plantBursts,
      deviceBursts
    });
    window.requestAnimationFrame(drawFarm);
    return;
  }
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.scale, camera.scale);
  drawWorldBackdrop();
  const owned = new Set(state.ownedPlots);
  plotPaintOrder ||= [...PLOTS].sort((a, b) => {
    const aCenter = plotGeometry(a.id).center;
    const bCenter = plotGeometry(b.id).center;
    return aCenter.y - bCenter.y || aCenter.x - bCenter.x;
  });
  for (const plot of plotPaintOrder) {
    const center = plotGeometry(plot.id).center;
    if (isWorldPointVisible(center.x, center.y, TILE_W * 3)) drawPlotBase(plot, owned);
  }
  drawSideScenery();
  drawPlacedGroundDecorations();

  const order = cellPaintOrder();
  const sceneNodes = decorationSceneNodes();
  const plantOverlays = [];
  for (const index of order) {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const plotId = plotIdForIndex(index);
    if (!owned.has(plotId)) continue;
    const cell = state.cells[index];
    const plantRootIndex = Number.isInteger(cell.plantRootIndex) ? cell.plantRootIndex : index;
    if (plantRootIndex !== index) continue;
    const anchorIndex = Number.isInteger(cell.plantAnchorIndex) ? cell.plantAnchorIndex : index;
    const point = plantVisualPoint(cell, anchorIndex);
    if (!isWorldPointVisible(point.x, point.y, TILE_W * 5)) continue;
    const metrics = plantMetrics(cell);
    sceneNodes.push({ kind: "plant", depth: point.y + metrics.contactY, x: point.x, cell, point });
    plantOverlays.push({ cell, point, metrics });
  }
  if (isWorldPointVisible(farmer.x, farmer.y, TILE_W)) {
    sceneNodes.push({ kind: "farmer", depth: farmer.y + TILE_H * .42, x: farmer.x });
  }
  sceneNodes.sort((a, b) => a.depth - b.depth || a.x - b.x);
  for (const node of sceneNodes) {
    if (node.kind === "plant") drawPlant(node.cell, node.point.x, node.point.y, now);
    else if (node.kind === "farmer") drawFarmer(now);
    else drawDecorationItem(node.item, node.decoration);
  }
  for (const { cell, point, metrics } of plantOverlays) {
    const statusBarY = point.y + metrics.contactY - metrics.height - 10;
    if (cell.phase === "growing") drawBar(point.x, statusBarY, cell.growthProgress, "#d5ed97");
    else {
      const plant = getPlant(cell.plantId);
      if (cell.currentHp < plant.hp) drawBar(point.x, statusBarY, cell.currentHp / plant.hp, "#ffce60");
    }
    const fertilizerEffect = getFertilizerEffect(cell);
    if (fertilizerEffect.count) {
      ctx.font = "13px sans-serif";
      ctx.fillText(`✦${fertilizerEffect.count} · ${fertilizerEffect.rounds}`, point.x - 31, point.y - 15);
    }
  }

  const harvestersByPlot = firstAutomationByPlot(state.harvesters);
  const sprinklersByPlot = firstAutomationByPlot(state.sprinklers);
  for (const plotId of state.ownedPlots) {
    const center = plotGeometry(plotId).center;
    if (!isWorldPointVisible(center.x, center.y, TILE_W * 3)) continue;
    drawFertilizerOperation(plotId, center.x, center.y, now);
    drawDevices(plotId, center.x, center.y, now, harvestersByPlot.get(plotId), sprinklersByPlot.get(plotId));
  }
  drawPlacementSelectionPreview();

  if (focusedPlotId != null) {
    const age = now - focusedPlotStartedAt;
    if (age > 1800) focusedPlotId = null;
    else {
      const pulse = state.settings.reducedMotion ? .75 : .56 + Math.sin(age / 95) * .2;
      plotOutline(focusedPlotId, `rgba(255,224,105,${pulse})`, 5);
    }
  }

  drawActionAnimations(now);
  drawLockedPlots(owned);
  if (selection?.kind !== "decoration" && hoverIndex >= 0) {
    const row = Math.floor(hoverIndex / BOARD_SIZE);
    const col = hoverIndex % BOARD_SIZE;
    const point = worldPoint(row, col);
    pathCellSurface(ctx, point.x, point.y);
    ctx.fillStyle = "rgba(255,230,121,.13)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,239,168,.74)";
    ctx.lineWidth = 2 / camera.scale;
    ctx.stroke();
  }
  if (selection?.kind !== "decoration" && elements.canvas === document.activeElement) {
    const row = Math.floor(keyboardIndex / BOARD_SIZE);
    const col = keyboardIndex % BOARD_SIZE;
    const point = worldPoint(row, col);
    pathCellSurface(ctx, point.x, point.y);
    ctx.strokeStyle = "#ffe06d";
    ctx.lineWidth = 3 / camera.scale;
    ctx.stroke();
  }
  drawEffects(now);
  ctx.restore();

  window.requestAnimationFrame(drawFarm);
}

function isValidSelectionPlot(plotId) {
  if (!selection || !state.ownedPlots.includes(plotId)) return false;
  if (selection.kind === "fertilizer") return indexesForPlot(plotId).some((index) => state.cells[index]?.plantId && state.cells[index].plantId !== "weed");
  return true;
}

function isRangeSelection(value = selection) {
  return value?.kind === "harvester" || value?.kind === "sprinkler";
}

function isFootprintPlantSelection(value = selection) {
  return value?.kind === "seed" && getPlant(value.id)?.type === "tree";
}

function selectionUsesCenter(value = selection) {
  return isRangeSelection(value) || isFootprintPlantSelection(value);
}

function selectedAutomationCenterIndex(plotId = pendingActionPlotId) {
  return pendingActionIndex ?? (plotId == null ? -1 : indexesForPlot(plotId)[4]);
}

function selectedAutomationTargetIndexes(plotId, item) {
  if (!item || plotId == null) return [];
  return automationTargetIndexes(item.range, plotId, state.ownedPlots, selectedAutomationCenterIndex(plotId));
}

function selectionActionPreview(plotId) {
  if (!selection || !state.ownedPlots.includes(plotId)) return null;
  const plot = PLOTS.find((item) => item.id === plotId);
  if (!plot) return null;
  const indexes = indexesForPlot(plotId);

  if (selection.kind === "decoration") {
    const item = getDecoration(selection.id);
    const slot = pendingDecorationSlot;
    const valid = isDecorationSlotAvailable(slot, selection.id);
    if (!item || !slot) return null;
    return {
      icon: item.emoji,
      image: slot.direction === "vertical" ? item.imageVertical || item.image : item.image,
      title: valid ? "在" + plot.name + "的格縫放置" + item.name + "？" : "這個裝飾槽位目前不可用",
      text: valid
        ? "再點一次原位或按確認放置，消耗 1 件。點其他位置可改選。"
        : "請選擇兩側（或四側）都是已購土地、且沒有樹木占用的格縫。",
      button: valid ? "確認放置" : "槽位不可用",
      disabled: !valid
    };
  }

  if (selection.kind === "seed") {
    const plant = getPlant(selection.id);
    if (!plant) return null;
    if (plant.type === "tree") {
      const centerIndex = selectedAutomationCenterIndex(plotId);
      const footprint = getPlantFootprint(plant);
      const targetIndexes = getPlantPlacementIndexes(centerIndex, plant.id);
      const owned = targetIndexes.length === footprint ** 2 && targetIndexes.every((index) => state.ownedPlots.includes(plotIdForIndex(index)));
      const replacing = targetIndexes.some((index) => state.cells[index]?.plantId !== "weed" || getFertilizerEffect(state.cells[index]).count);
      return {
        icon: plant.emoji,
        image: plant.image,
        title: `以${plot.name}的選取格種植${plant.name}？`,
        text: owned
          ? `一份種子只種植 1 棵樹，占用 ${footprint}×${footprint} 格。${replacing ? "範圍內現有作物與肥料會被覆蓋。" : "確認後才會消耗 1 份種子。"}`
          : `這棵樹需要完整的 ${footprint}×${footprint} 已購土地；目前範圍碰到未購土地或棋盤邊界。請換一個中心格。`,
        button: owned ? "確認種植" : "範圍不可用",
        disabled: !owned
      };
    }
    const replacing = indexes.some((index) => state.cells[index].plantId !== "weed" || getFertilizerEffect(state.cells[index]).count);
    return {
      icon: plant.emoji,
      image: plant.image,
      title: `在${plot.name}種植${plant.name}？`,
      text: `將種滿這塊 3×3 土地，共 9 格。${replacing ? "現有作物、成長進度與肥料會被覆蓋。" : "確認後才會消耗 1 份種子。"}`,
      button: "確認種植",
      disabled: false
    };
  }

  if (selection.kind === "fertilizer") {
    const fertilizer = getFertilizer(selection.id);
    if (!fertilizer || !isValidSelectionPlot(plotId)) return null;
    const stackCount = Math.max(...indexes.map((index) => getFertilizerEffect(state.cells[index]).count));
    return {
      icon: fertilizer.emoji,
      image: FERTILIZER_MACHINE.image,
      title: `在${plot.name}施用${fertilizer.name}？`,
      text: `立即追加到選取區塊內的作物；若包含樹木則套用整棵樹：本次生長時間 ×${fertilizer.growthMultiplier}、金幣 ×${fertilizer.coinMultiplier}，持續 ${fertilizer.rounds} 輪。${stackCount ? `目前已有 ${stackCount} 層，追加後生長時間會再乘上本次倍率。` : ""}`,
      button: "確認施肥",
      disabled: false
    };
  }

  if (selection.kind === "harvester" || selection.kind === "sprinkler") {
    const isHarvester = selection.kind === "harvester";
    const item = isHarvester ? getHarvester(selection.id) : getSprinkler(selection.id);
    if (!item) return null;
    const list = isHarvester ? state.harvesters : state.sprinklers;
    const currentAtTarget = list.find((placed) => placed.plotId === plotId);
    const staysInPlace = selection.sourcePlot === plotId;
    const coveredCells = selectedAutomationTargetIndexes(plotId, item).length;
    const effect = isHarvester
      ? `${item.targetType === "tree" ? "只處理樹木；" : ""}${item.range}×${item.range} 範圍，每 ${item.intervalSeconds} 秒造成 ${item.damage} 傷害。`
      : `${item.range}×${item.range} 範圍，作物生長時間 ×${item.growthMultiplier}。`;
    const movement = staysInPlace
      ? "設備目前已配置在這塊土地，不需要移動。"
      : currentAtTarget
        ? "這會替換此處的同類設備，原設備將收回工具列。"
        : selection.sourcePlot != null
          ? "設備將從原土地移到這裡。"
          : "確認後才會從工具列取出設備。";
    return {
      icon: item.emoji,
      image: item.image,
      title: `以${plot.name}的選取格為中心配置${item.name}？`,
      text: `${effect}目前會覆蓋已購土地 ${coveredCells} 格；外框顯示完整作用範圍，中央標記是作用中心，可自由選在已購土地內。${movement}`,
      button: staysInPlace ? "已配置於此" : "確認配置",
      disabled: staysInPlace
    };
  }
  return null;
}

function closeActionConfirm() {
  pendingActionPlotId = null;
  pendingActionIndex = null;
  pendingDecorationSlot = null;
  elements.actionConfirm.hidden = true;
}

function renderActionConfirm() {
  const preview = pendingActionPlotId == null ? null : selectionActionPreview(pendingActionPlotId);
  if (!preview) {
    closeActionConfirm();
    return;
  }
  elements.actionConfirmArt.innerHTML = assetMarkup(preview.image, preview.icon);
  elements.actionConfirmKicker.textContent = selection?.kind === "decoration" ? "已選取田埂槽位" : "已選取 3×3 土地";
  elements.actionConfirmTitle.textContent = preview.title;
  elements.actionConfirmText.textContent = preview.text;
  elements.actionConfirmButton.textContent = preview.button;
  elements.actionConfirmButton.disabled = preview.disabled;
  elements.actionConfirm.hidden = false;
}

function stageSelection(plotId, index = indexesForPlot(plotId)[4]) {
  closeActionConfirm();
  if (!state.ownedPlots.includes(plotId)) {
    showToast("請先購買這塊土地");
    return;
  }
  if (selection?.kind === "fertilizer" && !isValidSelectionPlot(plotId)) {
    showToast("這塊土地沒有可施作的作物");
    return;
  }
  pendingActionPlotId = plotId;
  pendingActionIndex = selectionUsesCenter() ? index : null;
  closeLandPopover();
  renderActionConfirm();
}

function stageDecorationSelection(slot) {
  if (!selection || selection.kind !== "decoration" || !slot) return;
  const plotId = decorationSlotPlotId(slot);
  if (!state.ownedPlots.includes(plotId)) {
    showToast("裝飾只能放在已購土地之間的格縫");
    return;
  }
  pendingDecorationSlot = slot;
  pendingActionPlotId = plotId;
  pendingActionIndex = null;
  closeLandPopover();
  renderActionConfirm();
}

function renderHeader() {
  elements.gold.textContent = formatMoney(state.gold);
  document.body.classList.toggle("reduce-motion", state.settings.reducedMotion);
}

function unlockText(item, type) {
  if (type === "tool" || type === "plant" || type === "fertilizer") {
    const unlock = item.unlock;
    if (unlock?.type === "lifetimeGold") return `條件：累積獲得 ${formatMoney(unlock.value)}`;
    if (unlock?.type === "harvested") return `條件：累積收割 ${formatNumber(unlock.value)} 格`;
    if (unlock?.type === "plots") return `條件：擁有 ${unlock.value} 塊土地`;
    if (unlock?.type === "tool") return `條件：購買 ${getTool(unlock.value)?.name || "指定農具"}`;
    if (unlock?.type === "plantOwned") return `條件：擁有或種植 ${getPlant(unlock.value)?.name || "指定作物"}`;
    if (unlock?.type === "automation") return "條件：開放自動化設備";
    return "尚未達成條件";
  }
  return "條件：收割 1,500 格並擁有 9 塊土地";
}

function shopCard({ image, icon, title, price, locked, kind, id }) {
  return `<button class="shop-card ${locked ? "is-locked" : ""}" type="button" data-product-kind="${kind}" data-product-id="${id}">
    <span class="shop-card-icon" aria-hidden="true">${assetMarkup(image, icon)}</span>
    <span class="shop-card-title"><h3>${title}</h3><strong>${formatMoney(price)}</strong></span>
    ${locked ? '<span class="shop-lock" aria-hidden="true">🔒</span>' : ""}
  </button>`;
}

function renderToolsShop() {
  return TOOLS.map((tool) => {
    const unlocked = isToolUnlocked(tool, state);
    return shopCard({ image: tool.image, icon: tool.emoji, title: tool.name, price: tool.cost, locked: !unlocked, kind: "tool", id: tool.id });
  }).join("");
}

function renderSeedsShop() {
  return PLANTS.filter((plant) => plant.id !== "weed").map((plant) => {
    const unlocked = isPlantUnlocked(plant, state);
    return shopCard({ image: plant.image, icon: plant.emoji, title: plant.name, price: plant.seedCost, locked: !unlocked, kind: "seed", id: plant.id });
  }).join("");
}

function renderAutomationShop() {
  const unlocked = isAutomationUnlocked(state);
  let html = HARVESTERS.map((item) => shopCard({
    image: item.image, icon: item.emoji, title: item.name, price: item.cost, locked: !unlocked, kind: "harvester", id: item.id
  })).join("");
  html += SPRINKLERS.map((item) => shopCard({
    image: item.image, icon: item.emoji, title: item.name, price: item.cost, locked: !unlocked, kind: "sprinkler", id: item.id
  })).join("");
  return html;
}

function renderFertilizerShop() {
  return FERTILIZERS.map((item) => {
    const unlocked = isFertilizerUnlocked(item, state);
    return shopCard({
      image: FERTILIZER_MACHINE.image, icon: item.emoji, title: item.name, price: item.cost, locked: !unlocked, kind: "fertilizer", id: item.id
    });
  }).join("");
}

function renderDecorationsShop() {
  return DECORATIONS.map((item) => shopCard({
    image: item.image,
    icon: item.emoji,
    title: item.name,
    price: item.cost,
    locked: false,
    kind: "decoration",
    id: item.id
  })).join("");
}

function getShopProduct(kind, id) {
  if (kind === "tool") return getTool(id);
  if (kind === "seed") return getPlant(id);
  if (kind === "harvester") return getHarvester(id);
  if (kind === "sprinkler") return getSprinkler(id);
  if (kind === "fertilizer") return getFertilizer(id);
  if (kind === "decoration") return getDecoration(id);
  return null;
}

function isShopProductUnlocked(kind, item) {
  if (kind === "tool") return isToolUnlocked(item, state);
  if (kind === "seed") return isPlantUnlocked(item, state);
  if (kind === "fertilizer") return isFertilizerUnlocked(item, state);
  if (kind === "decoration") return true;
  return isAutomationUnlocked(state);
}

function isShopProductOwned(kind, item) {
  return kind === "tool" && state.ownedToolIds.includes(item.id);
}

function shopProductDescription(kind, item) {
  if (kind === "decoration") return shopDecorationDescription(item);
  if (kind === "tool") return `用途：裝備後點擊土地進行手動收割。每格 ${item.damage} 傷害，命中 ${item.cells} 格${item.regrowth < 1 ? `，收割後下輪生長時間 ×${item.regrowth}` : ""}。`;
  if (kind === "seed") {
    if (item.type === "tree") return `用途：選取後點擊已購土地內的中心格，一份種子種植 1 棵，占用 ${getPlantFootprint(item)}×${getPlantFootprint(item)} 格。HP ${item.hp}，每棵收成 ${formatMoney(item.coins)}，生長 ${formatTime(item.growSeconds)}。`;
    return `用途：選取後點擊已購土地，一次種滿 3×3，之後會持續再生。單格 HP ${item.hp}，每格收成 ${formatMoney(item.coins)}，生長 ${formatTime(item.growSeconds)}。`;
  }
  if (kind === "harvester") return `用途：配置到已購土地內任一中心格後，自動攻擊範圍內的成熟${item.targetType === "tree" ? "樹木，不會處理一般作物" : "作物"}，離線也會工作。範圍 ${item.range}×${item.range}（最多 ${item.range ** 2} 格），每 ${item.intervalSeconds} 秒造成 ${item.damage} 傷害。`;
  if (kind === "sprinkler") return `用途：配置到已購土地內任一中心格後，持續加速範圍內作物，離線生長同樣有效。範圍 ${item.range}×${item.range}（最多 ${item.range ** 2} 格），生長時間 ×${item.growthMultiplier}。`;
  return `用途：${item.purpose} 選取後追加施用於一塊 3×3 作物；若區塊內有樹木則套用整棵樹，當下立即生效。生長時間 ×${item.growthMultiplier}、金幣 ×${item.coinMultiplier}，持續 ${item.rounds} 輪。同一格可疊加多份肥料，生長時間會依每層倍率直接相乘。`;
}

function shopDecorationDescription(item) {
  return "用途：放在種植格之間的" + (item.slotType === "edge" ? "田埂邊線" : "交叉點") + "，不會覆蓋或占用作物格。第一次點擊會預覽吸附位置，第二次點擊確認放置。";
}

function openShopProduct(kind, id) {
  const item = getShopProduct(kind, id);
  if (!item) return;
  selectedShopProduct = { kind, id };
  const unlocked = isShopProductUnlocked(kind, item);
  const owned = isShopProductOwned(kind, item);
  const price = getProductPrice(kind, item);
  const description = shopProductDescription(kind, item);
  const unlockType = kind === "seed" ? "plant" : kind === "harvester" || kind === "sprinkler" ? "automation" : kind;
  elements.shopDialogArt.innerHTML = assetMarkup(item.image, item.emoji);
  elements.shopDialogTitle.textContent = item.name;
  elements.shopDialogCopy.textContent = unlocked ? description : `${unlockText(item, unlockType)}。${description}`;
  elements.shopDialogPrice.textContent = unlocked ? (owned ? "已擁有" : formatMoney(price)) : "";
  elements.shopDialogBuy.disabled = !unlocked || owned || state.gold < price;
  elements.shopDialogBuy.textContent = !unlocked ? "🔒" : owned ? "已擁有" : state.gold < price ? "金幣不足" : `購買 ${formatMoney(price)}`;
  if (!elements.shopDialog.open) elements.shopDialog.showModal();
}

function renderShop() {
  const renderers = { tools: renderToolsShop, seeds: renderSeedsShop, automation: renderAutomationShop, fertilizer: renderFertilizerShop, decorations: renderDecorationsShop };
  if (!renderers[activeTab]) activeTab = "tools";
  elements.shopList.innerHTML = renderers[activeTab]();
  elements.tabs.querySelectorAll("button").forEach((button) => button.classList.toggle("is-active", button.dataset.tab === activeTab));
}

function inventoryCount(key) {
  return Math.max(0, Number(state.inventory[key]) || 0);
}

function quickButton({ image, emoji, title, attributes, count, equipped, selected, installed }) {
  const art = image ? assetMarkup(image, emoji, "quick-art") : emoji;
  return `<button class="quick-item ${equipped ? "is-equipped" : ""} ${selected ? "is-selected" : ""}" type="button" title="${title}" aria-label="${title}" ${attributes}>${art}${count ? `<small>${count}</small>` : ""}${installed ? '<span class="installed-dot"></span>' : ""}</button>`;
}

function stableAutomationOrder(left, right) {
  const a = String(left?.instanceId || `${left?.id || ""}-${left?.plotId || ""}`);
  const b = String(right?.instanceId || `${right?.id || ""}-${right?.plotId || ""}`);
  return a < b ? -1 : a > b ? 1 : 0;
}

function renderQuickbar() {
  syncFarmPointerCursor();
  if (READ_ONLY) {
    elements.quickbar.innerHTML = '<div class="readonly-quickbar">拖曳移動 · 滾輪或雙指縮放 · 點擊作物查看目前狀態</div>';
    return;
  }
  ensureAutomationInstances(state);
  const tools = TOOLS.filter((tool) => state.ownedToolIds.includes(tool.id)).map((tool) => quickButton({
    image: tool.image, emoji: tool.emoji, title: `${tool.name}｜${tool.damage} 傷害`, attributes: `data-tool-id="${tool.id}"`, equipped: tool.id === state.equippedToolId
  }));
  const items = [];
  for (const decoration of DECORATIONS) {
    const count = inventoryCount("decoration_" + decoration.id);
    if (count) items.push(quickButton({
      image: decoration.image,
      emoji: decoration.emoji,
      title: decoration.name + " ×" + count,
      attributes: 'data-inventory-kind="decoration" data-inventory-id="' + decoration.id + '"',
      count,
      selected: selection?.kind === "decoration" && selection.id === decoration.id
    }));
  }
  for (const plant of PLANTS.filter((item) => item.id !== "weed")) {
    const count = inventoryCount(`seed_${plant.id}`);
    if (count) items.push(quickButton({ image: plant.image, emoji: plant.emoji, title: `${plant.name}種子 ×${count}`, attributes: `data-inventory-kind="seed" data-inventory-id="${plant.id}"`, count, selected: selection?.kind === "seed" && selection.id === plant.id }));
  }
  for (const item of FERTILIZERS) {
    const count = inventoryCount(`fertilizer_${item.id}`);
    if (count) items.push(quickButton({ image: FERTILIZER_MACHINE.image, emoji: item.emoji, title: `${item.name} ×${count}`, attributes: `data-inventory-kind="fertilizer" data-inventory-id="${item.id}"`, count, selected: selection?.kind === "fertilizer" && selection.id === item.id }));
  }
  for (const item of HARVESTERS) {
    const count = inventoryCount(`harvester_${item.id}`);
    if (count) items.push(quickButton({ image: item.image, emoji: item.emoji, title: `${item.name} ×${count}`, attributes: `data-inventory-kind="harvester" data-inventory-id="${item.id}"`, count, selected: selection?.kind === "harvester" && selection.id === item.id && selection.sourcePlot == null }));
  }
  for (const item of SPRINKLERS) {
    const count = inventoryCount(`sprinkler_${item.id}`);
    if (count) items.push(quickButton({ image: item.image, emoji: item.emoji, title: `${item.name} ×${count}`, attributes: `data-inventory-kind="sprinkler" data-inventory-id="${item.id}"`, count, selected: selection?.kind === "sprinkler" && selection.id === item.id && selection.sourcePlot == null }));
  }
  for (const placed of [...state.harvesters].sort(stableAutomationOrder)) {
    const item = getHarvester(placed.id);
    if (!item) continue;
    items.push(quickButton({ image: item.image, emoji: item.emoji, title: `${item.name}｜第一次點擊定位，再點擊管理設備`, attributes: `data-installed-kind="harvester" data-inventory-id="${item.id}" data-source-plot="${placed.plotId}" data-source-instance="${placed.instanceId || ""}"`, installed: true, selected: selection?.kind === "harvester" && selection.id === placed.id && (selection.sourceInstanceId ? selection.sourceInstanceId === placed.instanceId : selection.sourcePlot === placed.plotId) }));
  }
  for (const placed of [...state.sprinklers].sort(stableAutomationOrder)) {
    const item = getSprinkler(placed.id);
    if (!item) continue;
    items.push(quickButton({ image: item.image, emoji: item.emoji, title: `${item.name}｜第一次點擊定位，再點擊管理設備`, attributes: `data-installed-kind="sprinkler" data-inventory-id="${item.id}" data-source-plot="${placed.plotId}" data-source-instance="${placed.instanceId || ""}"`, installed: true, selected: selection?.kind === "sprinkler" && selection.id === placed.id && (selection.sourceInstanceId ? selection.sourceInstanceId === placed.instanceId : selection.sourcePlot === placed.plotId) }));
  }
  const cancel = selection ? '<button class="quick-item quick-cancel" type="button" data-cancel-selection aria-label="取消使用物品">×</button>' : "";
  elements.quickbar.innerHTML = tools.join("") + (items.length ? '<span class="quick-divider" aria-hidden="true"></span>' + items.join("") : "") + cancel;
}

function renderAll() {
  renderHeader();
  if (!READ_ONLY) renderShop();
  renderQuickbar();
  if (READ_ONLY) {
    closeLandPopover();
    closeActionConfirm();
    return;
  }
  if (selectedLandPlot != null) showLandPopover(selectedLandPlot);
  if (pendingActionPlotId != null && selection) renderActionConfirm();
  else elements.actionConfirm.hidden = true;
}

function setActiveTab(tab) {
  activeTab = tab;
  renderShop();
}

function closeMobileShop() {
  elements.shop.classList.remove("is-open");
  elements.backdrop.hidden = true;
  elements.mobileShop.setAttribute("aria-expanded", "false");
}

function buyItem(kind, id) {
  if (READ_ONLY) return;
  simulateTo(state, Date.now());
  let item;
  if (kind === "tool") item = getTool(id);
  if (kind === "seed") item = getPlant(id);
  if (kind === "harvester") item = getHarvester(id);
  if (kind === "sprinkler") item = getSprinkler(id);
  if (kind === "fertilizer") item = getFertilizer(id);
  if (kind === "decoration") item = getDecoration(id);
  if (!item || !isShopProductUnlocked(kind, item)) return;
  const price = getProductPrice(kind, item);
  if (state.gold < price) { showToast("金幣還不夠"); return; }

  if (kind === "tool") {
    if (!isToolUnlocked(item, state) || state.ownedToolIds.includes(id)) return;
    state.gold -= price;
    state.ownedToolIds.push(id);
    state.equippedToolId = id;
    showToast(`已購買並裝備 ${item.name}`);
  } else {
    state.gold -= price;
    const key = `${kind}_${id}`;
    state.inventory[key] = inventoryCount(key) + 1;
    closeActionConfirm();
    selection = { kind, id, sourcePlot: null };
    showToast(`${item.name}已放入下方工具列`);
  }
  playTone("purchase");
  saveNow(true);
  if (elements.shopDialog.open) elements.shopDialog.close();
  selectedShopProduct = null;
  renderAll();
  if (window.innerWidth <= 980 && kind !== "tool") closeMobileShop();
}

function consumeInventory(kind, id) {
  const key = `${kind}_${id}`;
  const count = inventoryCount(key);
  if (count <= 0) return false;
  if (count === 1) delete state.inventory[key];
  else state.inventory[key] = count - 1;
  return true;
}

function placeDevice(kind, id, plotId, centerIndex = indexesForPlot(plotId)[4]) {
  const list = kind === "harvester" ? state.harvesters : state.sprinklers;
  const currentAtTarget = list.find((item) => item.plotId === plotId);
  const source = selection.sourcePlot != null
    ? list.find((item) => selection.sourceInstanceId && item.instanceId === selection.sourceInstanceId)
      || list.find((item) => item.plotId === selection.sourcePlot)
    : null;
  if (selection.sourcePlot === plotId && (!selection.sourceInstanceId || source?.instanceId === selection.sourceInstanceId)) {
    selection = null; showToast("設備留在原地"); return false;
  }
  if (currentAtTarget) {
    state.inventory[`${kind}_${currentAtTarget.id}`] = inventoryCount(`${kind}_${currentAtTarget.id}`) + 1;
    list.splice(list.indexOf(currentAtTarget), 1);
  }
  if (selection.sourcePlot != null) {
    if (!source) {
      selection = null;
      showToast("找不到要移動的設備，請重新選取");
      return false;
    }
    list.splice(list.indexOf(source), 1);
  } else if (!consumeInventory(kind, id)) {
    showToast("工具列中已沒有這件設備");
    selection = null;
    return false;
  }
  const instanceId = source?.instanceId || makeAutomationInstanceId(kind);
  if (kind === "harvester") list.push({ id, instanceId, plotId, centerIndex, nextRunAt: source?.nextRunAt || Date.now() + getHarvester(id).intervalSeconds * 1000 });
  else list.push({ id, instanceId, plotId, centerIndex });
  showToast(`${kind === "harvester" ? getHarvester(id).name : getSprinkler(id).name}已配置`);
  selection = null;
  return true;
}

function automationList(kind) {
  return kind === "harvester" ? state.harvesters : state.sprinklers;
}

function findPlacedAutomation(target) {
  if (!target) return null;
  const list = automationList(target.kind);
  return list.find((placed) => target.instanceId && placed.instanceId === target.instanceId)
    || list.find((placed) => placed.plotId === target.plotId && placed.id === target.id)
    || null;
}

function automationSellValue(kind, id) {
  const item = kind === "harvester" ? getHarvester(id) : getSprinkler(id);
  return Math.max(1, Math.floor((Number(item?.cost) || 0) * AUTOMATION_SELL_RATE));
}

function closeAutomationAction() {
  automationActionTarget = null;
  if (elements.deviceActionDialog?.open) elements.deviceActionDialog.close();
}

function openAutomationAction(target) {
  if (READ_ONLY) return;
  const placed = findPlacedAutomation(target);
  const item = target.kind === "harvester" ? getHarvester(target.id) : getSprinkler(target.id);
  if (!placed || !item) return;
  automationActionTarget = {
    kind: target.kind,
    id: placed.id,
    plotId: placed.plotId,
    instanceId: placed.instanceId
  };
  selection = null;
  closeActionConfirm();
  const plot = PLOTS.find((candidate) => candidate.id === placed.plotId);
  elements.deviceActionArt.innerHTML = assetMarkup(item.image, item.emoji);
  elements.deviceActionTitle.textContent = item.name;
  elements.deviceActionCopy.textContent = `${plot?.name || "這塊土地"} · ${item.range}×${item.range} 作用範圍。收回會保留設備；賣出返還購買價的 ${Math.round(AUTOMATION_SELL_RATE * 100)}%，共 ${formatMoney(automationSellValue(target.kind, item.id))}。`;
  elements.deviceRecall.textContent = "收回工具列";
  elements.deviceSell.textContent = `賣出並取得 ${formatMoney(automationSellValue(target.kind, item.id))}`;
  renderAll();
  openDialogWhenAvailable(elements.deviceActionDialog);
}

function removePlacedAutomation(action) {
  const placed = findPlacedAutomation(action);
  if (!placed) {
    closeAutomationAction();
    showToast("這件設備已不在農場");
    renderAll();
    return null;
  }
  const list = automationList(action.kind);
  list.splice(list.indexOf(placed), 1);
  selection = null;
  closeActionConfirm();
  return placed;
}

function recallAutomation() {
  if (READ_ONLY || !automationActionTarget) return;
  const action = { ...automationActionTarget };
  const placed = removePlacedAutomation(action);
  if (!placed) return;
  state.inventory[`${action.kind}_${placed.id}`] = inventoryCount(`${action.kind}_${placed.id}`) + 1;
  closeAutomationAction();
  playTone("place");
  showToast(`${action.kind === "harvester" ? getHarvester(placed.id)?.name : getSprinkler(placed.id)?.name}已收回工具列`);
  saveNow(true);
  renderAll();
}

function sellAutomation() {
  if (READ_ONLY || !automationActionTarget) return;
  const action = { ...automationActionTarget };
  const placed = findPlacedAutomation(action);
  const item = action.kind === "harvester" ? getHarvester(action.id) : getSprinkler(action.id);
  const refund = automationSellValue(action.kind, action.id);
  if (!placed || !item) {
    closeAutomationAction();
    renderAll();
    return;
  }
  if (!window.confirm(`確定賣出「${item.name}」並取得 ${formatMoney(refund)} 嗎？`)) return;
  if (!removePlacedAutomation(action)) return;
  state.gold += refund;
  closeAutomationAction();
  playTone("purchase");
  showToast(`${item.name}已賣出，取得 ${formatMoney(refund)}`);
  saveNow(true);
  renderAll();
}

function triggerPlantingAnimation(indexes, plantId) {
  const plant = getPlant(plantId);
  const now = performance.now();
  const maxBursts = LOW_POWER_RENDER ? 9 : 24;
  const stride = Math.max(1, Math.ceil(indexes.length / maxBursts));
  const animationIndexes = indexes.filter((_, index) => index % stride === 0);
  const centerIndex = indexes[Math.floor(indexes.length / 2)];
  if (centerIndex != null && !animationIndexes.includes(centerIndex)) animationIndexes.push(centerIndex);
  animationIndexes.forEach((index, order) => {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const point = worldPoint(row, col);
    plantBursts.push({
      x: point.x,
      y: point.y,
      color: plant?.color || "#78a858",
      startedAt: now + (state.settings.reducedMotion ? 0 : order * 32)
    });
  });
}

function triggerDeviceAnimation(kind, plotId, centerIndex = indexesForPlot(plotId)[4]) {
  const point = worldPoint(Math.floor(centerIndex / BOARD_SIZE), centerIndex % BOARD_SIZE);
  deviceBursts.push({ kind, plotId, x: point.x, y: point.y, startedAt: performance.now() });
}

function useSelection(plotId) {
  if (READ_ONLY) return;
  if (!selection || pendingActionPlotId !== plotId || !state.ownedPlots.includes(plotId)) {
    showToast(isRangeSelection() || isFootprintPlantSelection() ? "請先選取設備或樹木的中心格" : "請先選取要施作的 3×3 土地");
    return;
  }
  let feedbackSound = "place";
  if (selection.kind === "decoration") {
    const item = getDecoration(selection.id);
    const slot = pendingDecorationSlot;
    if (!item || !slot || !isDecorationSlotAvailable(slot, item.id)) {
      closeActionConfirm();
      showToast("這個裝飾槽位目前不可用");
      return;
    }
    if (!consumeInventory("decoration", item.id)) {
      closeActionConfirm();
      showToast("工具列中已沒有這件裝飾");
      return;
    }
    state.decorations.push({
      id: item.id,
      slotType: item.slotType,
      row: slot.row,
      col: slot.col,
      direction: slot.direction || null,
      placedAt: Date.now()
    });
    showToast(item.name + "已放置在種植格之間");
    if (!inventoryCount("decoration_" + item.id)) selection = null;
  } else if (selection.kind === "seed") {
    const plantId = selection.id;
    const centerIndex = selectionUsesCenter() ? selectedAutomationCenterIndex(plotId) : indexesForPlot(plotId)[4];
    const plantingIndexes = getPlant(plantId)?.type === "tree"
      ? getPlantPlacementIndexes(centerIndex, plantId)
      : indexesForPlot(plotId);
    if (inventoryCount(`seed_${plantId}`) <= 0 || !sowPlantAt(state, centerIndex, plantId)) return;
    consumeInventory("seed", plantId);
    triggerPlantingAnimation(plantingIndexes, plantId);
    const plant = getPlant(plantId);
    showToast(plant.type === "tree"
      ? `${plant.name}已種植 1 棵，占用 ${getPlantFootprint(plant)}×${getPlantFootprint(plant)} 格`
      : `${plant.name}已種滿 3×3 土地`);
    selection = null;
    feedbackSound = "plant";
  } else if (selection.kind === "fertilizer") {
    if (!isValidSelectionPlot(plotId)) { closeActionConfirm(); showToast("這塊土地沒有可施作的作物"); return; }
    const fertilizerId = selection.id;
    if (!consumeInventory("fertilizer", fertilizerId)) return;
    fertilizePlot(state, plotId, fertilizerId);
    triggerDeviceAnimation("fertilizer", plotId);
    const stackCount = Math.max(...indexesForPlot(plotId).map((index) => getFertilizerEffect(state.cells[index]).count));
    showToast(`${getFertilizer(fertilizerId).name}已追加，施肥機目前 ${stackCount} 層；生長時間按倍率相乘`);
    selection = null;
    feedbackSound = "fertilizer";
  } else if (selection.kind === "harvester" || selection.kind === "sprinkler") {
    const deviceKind = selection.kind;
    const deviceId = selection.id;
    const centerIndex = selectedAutomationCenterIndex(plotId);
    if (!placeDevice(deviceKind, deviceId, plotId, centerIndex)) {
      renderAll();
      return;
    }
    triggerDeviceAnimation(deviceKind, plotId, centerIndex);
    feedbackSound = deviceKind === "sprinkler" ? "water" : "machine";
  }
  closeActionConfirm();
  playTone(feedbackSound);
  // Planting, fertilising, and placing a device are intentional cross-device
  // actions. Flush these writes immediately so another signed-in device can
  // receive the Firestore snapshot without waiting for the background debounce.
  saveNow(true);
  renderAll();
}

function showLandPopover(plotId) {
  if (READ_ONLY) {
    showToast("唯讀農場不能購買土地");
    return;
  }
  const plot = PLOTS.find((item) => item.id === plotId);
  if (!plot || state.ownedPlots.includes(plotId)) {
    closeLandPopover();
    return;
  }
  closeActionConfirm();
  selectedLandPlot = plotId;
  const price = getLandPrice(state.ownedPlots.length);
  const affordable = price != null && state.gold >= price;
  elements.landPopover.hidden = false;
  elements.landIcon.textContent = affordable ? "🌱" : "🔒";
  elements.landTitle.textContent = plot.name;
  elements.landPrice.textContent = price == null ? "已購完" : formatMoney(price);
  if (price == null) {
    elements.landCondition.textContent = "所有土地都已購買。";
    elements.landBuy.disabled = true;
    elements.landBuy.textContent = "已購完";
  } else if (!affordable) {
    elements.landCondition.textContent = `位置可自由選擇；下一塊土地還差 ${formatMoney(price - state.gold)}`;
    elements.landBuy.disabled = true;
    elements.landBuy.textContent = "金幣不足";
  } else {
    elements.landCondition.textContent = `位置可自由選擇；這是第 ${state.ownedPlots.length + 1} 塊土地。`;
    elements.landBuy.disabled = false;
    elements.landBuy.textContent = "購買";
  }
}

function closeLandPopover() {
  selectedLandPlot = null;
  elements.landPopover.hidden = true;
}

function purchaseSelectedLand() {
  if (READ_ONLY) return;
  if (selectedLandPlot == null) return;
  const plot = PLOTS.find((item) => item.id === selectedLandPlot);
  const price = getLandPrice(state.ownedPlots.length);
  if (!plot || state.ownedPlots.includes(plot.id) || price == null || state.gold < price) return;
  if (!window.confirm(`要以 ${formatMoney(price)} 購買「${plot.name}」嗎？`)) return;
  if (!buyPlot(state, plot.id)) return;
  closeLandPopover();
  playTone("purchase");
  showToast(`${plot.name}已加入農場`);
  saveNow(true);
  renderAll();
  window.setTimeout(focusOwnedFarm, 80);
}

function addHarvestEffects(result) {
  const now = performance.now();
  for (const hit of result.results) {
    const effectIndex = Number.isInteger(state.cells[hit.index]?.plantAnchorIndex)
      ? state.cells[hit.index].plantAnchorIndex
      : hit.index;
    const row = Math.floor(effectIndex / BOARD_SIZE);
    const col = effectIndex % BOARD_SIZE;
    const point = worldPoint(row, col);
    effects.push({
      x: point.x,
      y: point.y - 34,
      text: hit.coins ? `+${formatMoney(hit.coins)}` : `-${getTool(state.equippedToolId).damage}`,
      color: hit.coins ? "#ffe16d" : "#fff4c3",
      startedAt: now
    });
  }
}

function triggerHarvestSwing(result) {
  const now = performance.now();
  toolCursor.swingStartedAt = now;
  animateFarmPointerCursor();
  const uniqueTargets = [...new Set(result.targets.map((index) => Number.isInteger(state.cells[index]?.plantRootIndex) ? state.cells[index].plantRootIndex : index))];
  const targets = state.settings.reducedMotion && uniqueTargets.length
    ? [uniqueTargets[Math.floor(uniqueTargets.length / 2)]]
    : uniqueTargets;
  const hitByIndex = new Map(result.results.map((hit) => [hit.index, hit]));
  for (const index of targets) {
    const effectIndex = Number.isInteger(state.cells[index]?.plantAnchorIndex)
      ? state.cells[index].plantAnchorIndex
      : index;
    const row = Math.floor(effectIndex / BOARD_SIZE);
    const col = effectIndex % BOARD_SIZE;
    const point = worldPoint(row, col);
    const plant = getPlant(state.cells[index].plantId);
    swingMarks.push({
      x: point.x,
      y: point.y,
      color: plant?.color || "#7dae50",
      harvested: Boolean(hitByIndex.get(index)?.harvested),
      startedAt: now
    });
  }
}

function removeDecorationAtSlot(slot) {
  const index = state.decorations.findIndex((placed) => placedDecorationSlotKey(placed) === decorationSlotKey(slot));
  if (index < 0) return false;
  const placed = state.decorations[index];
  const item = getDecoration(placed.id);
  if (!window.confirm("要拆除「" + (item?.name || "裝飾") + "」並放回工具列嗎？")) return false;
  state.decorations.splice(index, 1);
  state.inventory["decoration_" + placed.id] = inventoryCount("decoration_" + placed.id) + 1;
  playTone("place");
  showToast((item?.name || "裝飾") + "已拆回工具列");
  saveNow();
  renderAll();
  return true;
}

function handleDecorationBoardClick(x, y) {
  if (READ_ONLY) {
    showToast("唯讀農場不能變更佈置");
    return;
  }
  const slot = decorationSlotAtScreen(x, y);
  hoverDecorationSlot = slot;
  if (pendingDecorationSlot && decorationSlotKey(slot) !== decorationSlotKey(pendingDecorationSlot)) closeActionConfirm();
  if (!slot) {
    showToast("請點擊種植格之間的格縫或交叉點");
    return;
  }
  const existing = state.decorations.find((placed) => placedDecorationSlotKey(placed) === decorationSlotKey(slot));
  if (!selection) {
    if (existing) removeDecorationAtSlot(slot);
    else showToast("選取裝飾後，再點擊格縫放置");
    return;
  }
  if (selection.kind !== "decoration") return;
  const placement = decorationPlacementStatus(slot, selection.id);
  if (!placement.valid) {
    showToast(placement.reason);
    return;
  }
  if (decorationSlotKey(slot) === decorationSlotKey(pendingDecorationSlot)) {
    useSelection(pendingActionPlotId);
    return;
  }
  stageDecorationSelection(slot);
}

function handleBoardClick(index) {
  if (READ_ONLY) {
    keyboardIndex = index;
    const plotId = plotIdForIndex(index);
    if (!state.ownedPlots.includes(plotId)) {
      showToast("目前這塊土地尚未購買");
      return;
    }
    const cell = state.cells[index];
    const plant = getPlant(cell?.plantId);
    if (!plant) {
      showToast("目前這格土地沒有作物");
    } else if (cell.phase === "growing") {
      showToast(`${plant.name}還需 ${formatGrowthCountdown(remainingGrowthTime(index))} 成熟`);
    } else {
      showToast(`${plant.name}已成熟 · 收成 ${formatMoney(plant.coins)}`);
    }
    return;
  }
  if (selection?.kind === "decoration") {
    const row = Math.floor(index / BOARD_SIZE);
    const col = index % BOARD_SIZE;
    const point = worldPoint(row, col);
    handleDecorationBoardClick(camera.x + point.x * camera.scale, camera.y + point.y * camera.scale);
    return;
  }
  const plotId = plotIdForIndex(index);
  keyboardIndex = index;
  if (!state.ownedPlots.includes(plotId)) {
    showLandPopover(plotId);
    return;
  }
  closeLandPopover();
  if (selection) { stageSelection(plotId, index); return; }
  simulateTo(state, Date.now());
  const result = manualHarvest(state, index);
  triggerHarvestSwing(result);
  addHarvestEffects(result);
  renderHeader();
  renderShop();
  renderQuickbar();
  const harvestedHits = result.results.filter((hit) => hit.harvested);
  if (harvestedHits.length) {
    playTone("cutComplete");
  } else if (result.results.length) {
    playTone("damage");
  } else {
    playTone("hit");
    const plant = getPlant(state.cells[index].plantId);
    showToast(`${plant?.name || "這株植物"}還要 ${formatGrowthCountdown(remainingGrowthTime(index))}成熟`);
  }
  saveNow(true);
}

function canvasPosition(event) {
  const rect = farmSurfaceRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function hideMouseSurfacePosition() {
  if (activePointers.size) return;
  toolCursor.visible = false;
  hoverIndex = -1;
  hoverDecorationSlot = null;
}

function updateMouseSurfacePosition(event) {
  if (event.pointerType !== "mouse") return;
  const rect = farmSurfaceRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (point.x < 0 || point.y < 0 || point.x > rect.width || point.y > rect.height) {
    hideMouseSurfacePosition();
    return;
  }
  toolCursor.x = point.x;
  toolCursor.y = point.y;
  toolCursor.visible = !READ_ONLY;
  hoverIndex = tileIndexAtScreen(point.x, point.y);
  hoverDecorationSlot = selection?.kind === "decoration" ? decorationSlotAtScreen(point.x, point.y) : null;
}

function tileIndexAtScreen(x, y) {
  const worldX = (x - camera.x) / camera.scale;
  const worldY = (y - camera.y) / camera.scale;
  const col = Math.round(worldX / TILE_W + worldY / TILE_H);
  const row = Math.round(worldY / TILE_H - worldX / TILE_W);
  if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return -1;
  const center = worldPoint(row, col);
  const diamondDistance = Math.abs(worldX - center.x) / (TILE_W / 2) + Math.abs(worldY - center.y) / (TILE_H / 2);
  return diamondDistance <= 1 ? row * BOARD_SIZE + col : -1;
}

function actionIndexAtScreen(x, y) {
  return tileIndexAtScreen(x, y);
}

function beginPinch() {
  const pointers = [...activePointers.values()];
  if (pointers.length < 2) return;
  const [a, b] = pointers;
  const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  pinchGesture = {
    startDistance: Math.hypot(a.x - b.x, a.y - b.y),
    startScale: camera.scale,
    worldX: (midpoint.x - camera.x) / camera.scale,
    worldY: (midpoint.y - camera.y) / camera.scale
  };
  singleGesture = null;
}

elements.tabs.addEventListener("click", (event) => {
  if (READ_ONLY) return;
  const button = event.target.closest("button[data-tab]");
  if (button) setActiveTab(button.dataset.tab);
});

elements.shopList.addEventListener("click", (event) => {
  if (READ_ONLY) return;
  const button = event.target.closest("button[data-product-kind]");
  if (button) openShopProduct(button.dataset.productKind, button.dataset.productId);
});

elements.shopDialogBuy.addEventListener("click", () => {
  if (READ_ONLY) return;
  if (!selectedShopProduct || elements.shopDialogBuy.disabled) return;
  buyItem(selectedShopProduct.kind, selectedShopProduct.id);
});
elements.shopDialog.addEventListener("close", () => { selectedShopProduct = null; });

elements.canvas.addEventListener("pointerdown", (event) => {
  if (event.button > 0) return;
  event.preventDefault();
  cameraFocusAnimation = null;
  try { elements.canvas.setPointerCapture(event.pointerId); } catch (error) { /* Phaser forwards synthetic pointers. */ }
  const point = canvasPosition(event);
  activePointers.set(event.pointerId, point);
  if (activePointers.size === 1) {
    singleGesture = { id: event.pointerId, startX: point.x, startY: point.y, cameraX: camera.x, cameraY: camera.y, moved: false };
  } else {
    beginPinch();
  }
});

elements.canvas.addEventListener("pointermove", (event) => {
  const point = canvasPosition(event);
  if (!activePointers.has(event.pointerId)) return;
  activePointers.set(event.pointerId, point);
  if (activePointers.size >= 2) {
    if (!pinchGesture) beginPinch();
    const [a, b] = [...activePointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const nextScale = clamp(pinchGesture.startScale * distance / Math.max(1, pinchGesture.startDistance), MIN_ZOOM, MAX_ZOOM);
    camera.scale = nextScale;
    camera.x = midpoint.x - pinchGesture.worldX * nextScale;
    camera.y = midpoint.y - pinchGesture.worldY * nextScale;
    constrainCamera();
    closeLandPopover();
  } else if (singleGesture?.id === event.pointerId) {
    const dx = point.x - singleGesture.startX;
    const dy = point.y - singleGesture.startY;
    if (Math.hypot(dx, dy) > 6) singleGesture.moved = true;
    if (singleGesture.moved) {
      camera.x = singleGesture.cameraX + dx;
      camera.y = singleGesture.cameraY + dy;
      constrainCamera();
      closeLandPopover();
    }
  }
});

window.addEventListener("pointermove", updateMouseSurfacePosition, { passive: true });
elements.canvas.addEventListener("pointerenter", updateMouseSurfacePosition);
elements.canvas.addEventListener("pointerleave", hideMouseSurfacePosition);

function tryRemoveDecoration(x, y) {
  if (READ_ONLY || selection || !state.decorations.length) return false;
  const world = worldPointFromScreen(x, y);
  const row = world.y / TILE_H - world.x / TILE_W;
  const col = world.y / TILE_H + world.x / TILE_W;
  // Preserve harvesting anywhere inside a visible soil diamond.
  if (Math.abs(row - Math.round(row)) <= CELL_SURFACE_H / TILE_H / 2 &&
      Math.abs(col - Math.round(col)) <= CELL_SURFACE_W / TILE_W / 2) return false;
  const slot = decorationSlotAtScreen(x, y);
  if (!slot || !state.decorations.some(item => decorationSlotKey(item) === decorationSlotKey(slot))) return false;
  removeDecorationAtSlot(slot);
  return true;
}

function endPointer(event) {
  const point = activePointers.get(event.pointerId) || canvasPosition(event);
  const wasTap = event.type !== "pointercancel" && singleGesture?.id === event.pointerId && !singleGesture.moved;
  activePointers.delete(event.pointerId);
  if (wasTap) {
    if (selection?.kind === "decoration") handleDecorationBoardClick(point.x, point.y);
    else if (!tryRemoveDecoration(point.x, point.y)) {
      const index = actionIndexAtScreen(point.x, point.y);
      if (index >= 0) handleBoardClick(index);
    }
  }
  if (activePointers.size === 1) {
    const [id, remaining] = [...activePointers.entries()][0];
    singleGesture = { id, startX: remaining.x, startY: remaining.y, cameraX: camera.x, cameraY: camera.y, moved: true };
  } else {
    singleGesture = null;
  }
  if (activePointers.size < 2) pinchGesture = null;
}

elements.canvas.addEventListener("pointerup", endPointer);
elements.canvas.addEventListener("pointercancel", endPointer);
elements.canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  cameraFocusAnimation = null;
  const point = canvasPosition(event);
  setZoom(camera.scale * Math.exp(-event.deltaY * 0.0015), point.x, point.y);
  if (selection?.kind === "decoration") hoverDecorationSlot = decorationSlotAtScreen(point.x, point.y);
  closeLandPopover();
}, { passive: false });

elements.canvas.addEventListener("keydown", (event) => {
  const row = Math.floor(keyboardIndex / BOARD_SIZE);
  const col = keyboardIndex % BOARD_SIZE;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    handleBoardClick(keyboardIndex);
    return;
  }
  const offsets = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (!offsets[event.key]) return;
  event.preventDefault();
  keyboardIndex = clamp(row + offsets[event.key][0], 0, BOARD_SIZE - 1) * BOARD_SIZE + clamp(col + offsets[event.key][1], 0, BOARD_SIZE - 1);
});

$("#land-close").addEventListener("click", closeLandPopover);
elements.landBuy.addEventListener("click", purchaseSelectedLand);
$("#action-confirm-close").addEventListener("click", () => { closeActionConfirm(); renderAll(); });
$("#action-confirm-cancel").addEventListener("click", () => { closeActionConfirm(); renderAll(); });
elements.actionConfirmButton.addEventListener("click", () => {
  if (READ_ONLY) return;
  if (pendingActionPlotId == null || elements.actionConfirmButton.disabled) return;
  useSelection(pendingActionPlotId);
});
elements.deviceActionDialog?.addEventListener("close", () => {
  automationActionTarget = null;
  selection = null;
  closeActionConfirm();
  renderAll();
});
elements.deviceRecall?.addEventListener("click", recallAutomation);
elements.deviceSell?.addEventListener("click", sellAutomation);

elements.quickbar.addEventListener("click", (event) => {
  if (READ_ONLY) return;
  if (event.target.closest("[data-cancel-selection]")) {
    selection = null;
    closeActionConfirm();
    renderAll();
    return;
  }
  const tool = event.target.closest("[data-tool-id]");
  if (tool) {
    state.equippedToolId = tool.dataset.toolId;
    selection = null;
    closeActionConfirm();
    showToast(`已裝備 ${getTool(state.equippedToolId).name}`);
    saveNow(); renderAll(); return;
  }
  const item = event.target.closest("[data-inventory-kind], [data-installed-kind]");
  if (!item) return;
  const nextSelection = {
    kind: item.dataset.inventoryKind || item.dataset.installedKind,
    id: item.dataset.inventoryId,
    sourcePlot: item.dataset.sourcePlot == null ? null : Number(item.dataset.sourcePlot),
    sourceInstanceId: item.dataset.sourceInstance == null ? null : item.dataset.sourceInstance
  };
  const { sameSelection, shouldManage } = getAutomationToolbarAction(selection, nextSelection, Boolean(item.dataset.installedKind));
  if (shouldManage) {
    openAutomationAction(nextSelection);
    return;
  }
  closeActionConfirm();
  selection = sameSelection ? null : nextSelection;
  closeLandPopover();
  renderAll();
  const isAutomationSelection = nextSelection.kind === "harvester" || nextSelection.kind === "sprinkler";
  if (!sameSelection && nextSelection.sourcePlot != null && focusPlot(nextSelection.sourcePlot, { highlightPlot: !isAutomationSelection })) {
    const device = nextSelection.kind === "harvester" ? getHarvester(nextSelection.id) : getSprinkler(nextSelection.id);
    const plot = PLOTS.find((candidate) => candidate.id === nextSelection.sourcePlot);
    showToast(`${device?.name || "設備"}位於${plot?.name || "這塊土地"}`);
  }
});

elements.quickbar.addEventListener("wheel", (event) => {
  if (elements.quickbar.scrollWidth <= elements.quickbar.clientWidth) return;
  const delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  if (!delta) return;
  event.preventDefault();
  elements.quickbar.scrollLeft += delta;
}, { passive: false });

elements.mobileShop.addEventListener("click", () => {
  if (READ_ONLY) return;
  const open = !elements.shop.classList.contains("is-open");
  elements.shop.classList.toggle("is-open", open);
  elements.backdrop.hidden = !open;
  elements.mobileShop.setAttribute("aria-expanded", String(open));
});
elements.backdrop.addEventListener("click", closeMobileShop);

$("#settings-button").addEventListener("click", () => {
  if (READ_ONLY) return;
  elements.settingSound.checked = state.settings.sound;
  elements.settingMotion.checked = state.settings.reducedMotion;
  elements.settingsDialog.showModal();
});
elements.settingSound.addEventListener("change", () => { state.settings.sound = elements.settingSound.checked; saveNow(); renderHeader(); });
elements.settingMotion.addEventListener("change", () => { state.settings.reducedMotion = elements.settingMotion.checked; saveNow(); renderHeader(); });

elements.shareButton?.addEventListener("click", () => {
  if (READ_ONLY) return;
  publishFarmShare();
});
elements.shareCopy?.addEventListener("click", copyShareUrl);
elements.shareRevoke?.addEventListener("click", revokeFarmShare);

$("#export-button").addEventListener("click", () => {
  if (READ_ONLY) return;
  simulateTo(state, Date.now());
  saveNow(true);
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `harvest-clicker-save-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast("存檔已匯出");
});
$("#import-button").addEventListener("click", () => elements.importInput.click());
elements.importInput.addEventListener("change", async () => {
  if (READ_ONLY) return;
  const file = elements.importInput.files?.[0];
  if (!file) return;
  try {
    const imported = normalizeStateData(JSON.parse(await file.text()));
    if (!validateState(imported)) throw new Error("invalid save");
    ensureAutomationInstances(imported);
    if (!window.confirm(`匯入後會覆蓋目前農場。存檔金幣：${formatMoney(imported.gold)}，確定繼續嗎？`)) return;
    state = imported;
    state.inventory ||= {};
    state.harvesters ||= [];
    state.sprinklers ||= [];
    state.stats ||= { manualClicks: 0, offlineGold: 0 };
    selection = null;
    closeActionConfirm();
    closeLandPopover();
    simulateTo(state, Date.now());
    saveNow(true); renderAll(); focusOwnedFarm(); elements.settingsDialog.close();
    showToast("存檔匯入完成");
  } catch (error) { showToast("這不是有效的格田收割記存檔"); }
  elements.importInput.value = "";
});

$("#reset-button").addEventListener("click", () => {
  if (READ_ONLY) return;
  if (!window.confirm("確定清除所有金幣、土地、工具與植物，重新建立農場嗎？")) return;
  state = createInitialState(Date.now());
  localCreatedAt = Date.now();
  selection = null;
  closeActionConfirm();
  closeLandPopover();
  saveNow(true); renderAll(); focusOwnedFarm(); elements.settingsDialog.close();
  showToast("已建立新的農場");
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (pendingActionPlotId != null) { closeActionConfirm(); renderAll(); }
    else if (selection) { selection = null; renderAll(); }
    else closeLandPopover();
  }
  const number = Number(event.key);
  if (!READ_ONLY && number >= 1 && number <= 8 && !event.metaKey && !event.ctrlKey && !event.altKey && document.activeElement !== elements.canvas) {
    const owned = TOOLS.filter((tool) => state.ownedToolIds.includes(tool.id));
    if (owned[number - 1]) {
      state.equippedToolId = owned[number - 1].id;
      selection = null;
      closeActionConfirm();
      saveNow(); renderAll();
    }
  }
});

window.addEventListener("storage", (event) => {
  if (READ_ONLY) return;
  if (event.key !== STORAGE_KEY || !event.newValue) return;
  handleIncomingCheckpoint(parseLocalCheckpoint(event.newValue));
});

document.addEventListener("visibilitychange", () => {
  if (READ_ONLY) return;
  if (document.visibilityState === "hidden") {
    simulateTo(state, Date.now());
    saveNow(true, { allowInactive: true });
  } else {
    syncNewestLocalCheckpoint();
    if (cloudSavePending) flushCloudSave().then(applyPendingRemoteSave);
    else applyPendingRemoteSave();
    const summary = simulateTo(state, Date.now());
    if (summary.gold) showToast(`自動收成 +${formatMoney(summary.gold)}`);
    renderAll();
  }
});
window.addEventListener("focus", () => {
  if (READ_ONLY) return;
  syncNewestLocalCheckpoint();
  if (cloudSavePending) flushCloudSave().then(applyPendingRemoteSave);
  else applyPendingRemoteSave();
});
window.addEventListener("pagehide", () => {
  stopFirebaseStatus?.();
  cloudSaveUnsubscribe?.();
  cloudSaveUnsubscribe = null;
  if (READ_ONLY) {
    sharedFarmUnsubscribe?.();
    return;
  }
  simulateTo(state, Date.now());
  if (hasUnsavedChanges()) saveNow(true, { allowInactive: true });
});

preloadAssets();
document.body.classList.toggle("is-readonly", READ_ONLY);
const cloudSyncGate = window.PuzzleFirebase?.createSyncGate(READ_ONLY ? "正在載入分享農場…" : "正在同步農場進度…");
stopFirebaseStatus = window.PuzzleFirebase?.onStatus?.(updateShareAvailability) || null;
if (globalThis.HarvestPhaserFarmRenderer && elements.phaserLayer) {
  phaserFarmRenderer = new globalThis.HarvestPhaserFarmRenderer({ parent: elements.phaserLayer });
  if (phaserFarmRenderer.mount()) {
    elements.canvas.classList.add("is-phaser-rendered");
  } else {
    elements.phaserLayer.classList.add("is-unavailable");
  }
}
new ResizeObserver(resizeCanvas).observe(elements.canvasShell);
let cloudSyncPromise = Promise.resolve();

async function initializeGame() {
  let offlineSummary = null;
  let cloudLoadFailed = false;
  if (READ_ONLY) await loadSharedFarm(cloudSyncGate);
  else {
    const bootstrap = await bootstrapState(cloudSyncGate);
    offlineSummary = bootstrap.summary;
    cloudLoadFailed = bootstrap.cloudLoadFailed;
  }
  renderAll();
  resizeCanvas();
  window.requestAnimationFrame(drawFarm);
  if (offlineSummary && (offlineSummary.elapsedMs >= 60000 || offlineSummary.gold > 0)) {
    showOfflineSummary(offlineSummary);
  }

  if (READ_ONLY) {
    window.setInterval(() => {
      simulateTo(state, Date.now());
      renderHeader();
    }, 1000);
    return;
  }
  window.setInterval(() => {
    if (!isActiveTab()) return;
    const summary = simulateTo(state, Date.now());
    renderHeader();
    if (summary.gold || summary.harvested || summary.automationChanged) {
      renderShop(); renderQuickbar();
      // Automated damage and completed harvests are durable progress too.
      saveNow(true);
    }
  }, 500);
  window.setInterval(() => { if (isActiveTab()) saveNow(); }, 10000);
  cloudSyncPromise = (cloudLoadFailed ? Promise.resolve() : flushCloudSave()).then(() => {
    if (!cloudLoadFailed) startCloudSaveWatcher();
    maybeClaimMonthlyEvent();
  });
  window.PuzzleFirebase?.registerSaveFlusher?.(() => cloudSyncPromise.then(() => {
    if (state && isActiveTab()) saveNow(true);
    return flushCloudSave();
  }));
}

const initializationPromise = initializeGame();

globalThis.__harvestGame = {
  getState: () => state,
  ready: initializationPromise,
  isReadOnly: () => READ_ONLY,
  focusOwnedFarm,
  showLandPopover,
  handleBoardClick
};
