import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { gsap } from "gsap";
import {
  ArrowClockwise,
  Newspaper,
  Ticket,
  ChartBar,
  CheckCircle,
  Minus,
  Pulse,
  Sun,
  Wallet,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  getCachedUsage,
  getSourceInfo,
  ensureNotificationPermission,
  minimizeCurrentWindow,
  onUsageError,
  onIntervalChanged,
  onUsageUpdated,
  onOpenSettings,
  orbOpenSettings,
  orbHide,
  refreshUsage,
  saveUsageSettings,
  runningInTauri as runningInTauriAsync,
  runningInTauriSync,
  setNotificationEnabled,
  setRefreshInterval,
  showMainWindow,
  startOrbDragging,
} from "./tauriBridge";
import { getCurrentWindow } from "@tauri-apps/api/window";
import PublicPanel from './PublicPanel.jsx';
import './publicPanel.css';
import RadarBench from "./RadarBench.jsx";
import useRadarBench, { warmRadar } from "./useRadarBench";
import OrbVisual, { describeOrb } from "./OrbVisual.jsx";
import { createOrbDragHandlers } from "./orbDrag.js";
import WindowResizeHandles from "./WindowResizeHandles.jsx";
import WindowHeader from "./WindowHeader.jsx";
import { loadInitialUsage } from "./usageStartup.js";
import { buildTrendSeries, dateKeyInTimezone, getUsagePeriod, USAGE_PERIOD_MODES } from "./usagePeriod.js";
import { accountView, acceptsSnapshot, formatMoney, formatRelativeTime, normalizeEnvelope, quotaRemainingPercent, updateKeyResetState } from "./accountUsage.js";
export {normalizeEnvelope, quotaRemainingPercent} from "./accountUsage.js";
import { createPreviewUsage } from "./previewUsage.js";
import ModelUsage from "./ModelUsage.jsx";
import SettingsPanel from "./SettingsPanel.jsx";
import { AppUpdateNotice, AppUpdateSettingsButton } from "./AppUpdatePanel.jsx";
import { warmPublicPage } from './usePublicFeed.js';
const warmPage = id => id === 'radar' ? warmRadar() : warmPublicPage(id);
import useAppUpdates from "./useAppUpdates.js";

export { buildTrendSeries } from "./usagePeriod.js";

const APP_TIME_ZONE = "Asia/Shanghai";
const KEY_RESET_STORAGE = "sub2api-key-reset-state";

const mockUsage = createPreviewUsage();

const emptyUsage = {
  ...mockUsage, status: "unknown", mode: "unknown", fetchedAtMs: 0,
  quota: { limit: 0, used: 0, remaining: 0 },
  today: { requests: 0, tokens: 0, cost: 0 },
  total: { requests: 0, tokens: 0, cost: 0 },
  days: [],
  models: [],
  rateLimits: [],
};

const compactNumber = (value) =>
  value == null ? "—" : new Intl.NumberFormat("zh-CN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

function formatTimestamp(value) {
  if (!value) return "未提供";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: APP_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatRelativeReset(value, nowMs) {
  if (!value) return "未提供";
  const diff = value - nowMs;
  if (diff <= 0) return "等待同步";
  const minutes = Math.ceil(diff / 60000);
  if (minutes < 60) return `${minutes} 分钟后`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 48) return `${hours} 小时 ${remainingMinutes} 分钟后`;
  return `${Math.floor(hours / 24)} 天后`;
}

function readLocalState(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? { ...fallback, ...JSON.parse(value) } : fallback;
  } catch {
    return fallback;
  }
}

function saveLocalState(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Memory only. */ }
}

function IconButton({ label, children, onClick, active = false }) {
  return (
    <button
      className={`icon-button${active ? " is-active" : ""}`}
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Metric({ icon, label, value, detail }) {
  return (
    <div className="metric">
      <div className="metric-label">
        {icon}
        <span>{label}</span>
      </div>
      <strong>{value}</strong>
      <span className="metric-detail">{detail}</span>
    </div>
  );
}

function LoadingView() {
  return (
    <div className="loading-view" aria-label="正在读取用量">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-value" />
      <div className="skeleton skeleton-line" />
      <div className="skeleton-grid">
        <div className="skeleton" />
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    </div>
  );
}

function ErrorView({ message, onRetry, onConfigure }) {
  return (
    <div className="error-view" role="alert">
      <WarningCircle size={24} weight="fill" />
      <h2>暂时无法读取用量</h2>
      <p>{message}</p>
      <div className="error-actions">
        <button type="button" onClick={onRetry}>重新查询</button>
        <button type="button" className="secondary" onClick={onConfigure}>打开设置</button>
      </div>
    </div>
  );
}

function TrendChart({ series, mode, unit }) {
  const availableCosts = series.points
    .map((point) => point.cost)
    .filter((value) => value !== null);
  const maxCost = Math.max(0.000001, ...availableCosts);
  const formatValue = (value) => {
    if (value === null) return "";
    return value.toLocaleString("zh-CN", {maximumFractionDigits:3,notation:value >= 1000 ? "compact" : "standard"});
  };

  return (
    <div
      className={`trend-chart trend-chart-${mode}`}
      style={{ gridTemplateColumns: `repeat(${series.points.length}, minmax(0, 1fr))` }}
      role="img"
      aria-label={`${series.rangeLabel}的消费趋势，单位 ${unit}。${series.points.filter(p=>p.cost != null).map(p=>p.label+" "+formatMoney(p.cost,4,unit)).join("，")}`}
    >
      {series.points.map((point, index) => {
        const height = point.cost === null
          ? 0
          : point.cost > 0
            ? Math.max((point.cost / maxCost) * 100, 7)
            : 2;
        const showLabel = mode !== "days" || index === 0 || index === series.points.length - 1 || index % 3 === 0;
        const showValue = mode !== "days" && point.cost !== null;
        return (
          <div
            className={`trend-column${point.future ? " is-future" : ""}${point.current ? " is-current" : ""}${point.cost === 0 ? " is-zero" : ""}`}
            title={point.cost == null ? "" : formatMoney(point.cost,4,unit)}
            key={point.key}
          >
            <span className="trend-value">{showValue ? formatValue(point.cost) : ""}</span>
            <div className="trend-bar-wrap">
              <span className="trend-bar" style={{ "--bar-height": `${height}%` }} />
            </div>
            <span className={`trend-date${showLabel ? "" : " is-hidden"}`}>
              {point.label}
              {point.secondaryLabel && <small>{point.secondaryLabel}</small>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function UsageOverview({ usage, trendMode, onTrendModeChange, todayKey, nowMs, native, modelRevision }) {
  const money = (value, digits) => formatMoney(value, digits, usage.unit);
  const view = accountView(usage);
  const trend = useMemo(
    () => buildTrendSeries(usage.days, trendMode, todayKey),
    [usage.days, trendMode, todayKey],
  );
  const period = useMemo(() => getUsagePeriod(trendMode, todayKey), [trendMode, todayKey]);

  return (
    <div className="tab-content" data-animate-panel>
      <section className="balance-section" aria-labelledby="balance-title">
        <div className="balance-heading">
          <div>
            <p id="balance-title">剩余额度</p>
            <div className="balance-value"><strong>{view.balance}</strong></div>
          </div>
          {!view.unlimited && <div className="quota-summary">总额度<strong>{money(usage.quota.limit)}</strong></div>}
        </div>
        {view.percent != null && <div className="quota-track" role="meter" aria-label="剩余额度百分比" aria-valuenow={view.percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{width: view.percent + "%"}} />
        </div>}
        <div className="quota-caption">
          <span>已用 {money(usage.quota.used, 4)}</span>
          {!view.unlimited && <span>{view.percent == null ? "占比未知" : view.percent.toFixed(1) + "%"}</span>}
        </div>
      </section>

            <section className="metrics-grid" aria-label="今日用量">
        <Metric
          icon={<Wallet size={15} weight="regular" />}
          label="今日消费"
          value={money(usage.today.cost, 4)}
          detail={`累计 ${money(usage.total.cost, 4)}`}
        />
        <Metric
          icon={<Pulse size={15} weight="regular" />}
          label="请求"
          value={usage.today.requests ?? "—"}
          detail={`累计 ${usage.total.requests ?? "—"} 次`}
        />
        <Metric
          icon={<ChartBar size={15} weight="regular" />}
          label="Token"
          value={compactNumber(usage.today.tokens)}
          detail={`累计 ${compactNumber(usage.total.tokens)}`}
        />
      </section>



      <section className="data-section trend-section" aria-labelledby="trend-title">
        <div className="section-heading">
          <div>
            <h2 id="trend-title">消费趋势</h2>
            <p>{trend.rangeLabel}</p>
          </div>
          <span className="section-total">{money(trend.total, 4)}</span>
        </div>
        <div className="trend-mode-control" role="group" aria-label="消费趋势统计范围">
          {USAGE_PERIOD_MODES.map((item) => (
            <button
              className={trendMode === item.id ? "is-selected" : ""}
              type="button"
              key={item.id}
              aria-pressed={trendMode === item.id}
              onClick={() => onTrendModeChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <TrendChart series={trend} mode={trendMode} unit={usage.unit} />
      </section>

      <ModelUsage period={period} revision={modelRevision} native={native} unit={usage.unit} previewFetchedAtMs={usage.fetchedAtMs} />
    </div>
  );
}

function KeysView({ usage, keySourceLabel, onConfigure, resetState, nowMs }) {
  const money = (value, digits) => formatMoney(value, digits, usage.unit);
  const monogram = usage.keyName.trim().charAt(0) || "K";
  const displayKeyName = usage.keyName.trim() || "未命名 API Key";

  return (
    <div className="tab-content" data-animate-panel>
      <section className="key-detail" aria-labelledby="key-detail-title">
        <div className="key-detail-header">
          <div className="key-avatar">{monogram}</div>
          <div>
            <h2 id="key-detail-title">{displayKeyName}</h2>
            <button className="key-source-link" type="button" onClick={onConfigure}>{keySourceLabel} · 设置</button>
          </div>
          <span className={`status-label${usage.status !== "active" ? " is-error" : ""}`}>
            {usage.status === "active" ? <CheckCircle size={14} weight="fill" /> : <WarningCircle size={14} weight="fill" />}
            {usage.status === "active" ? "有效" : "异常"}
          </span>
        </div>
        <dl className="definition-grid">
          <div><dt>模式</dt><dd>{accountView(usage).label}</dd></div>
          <div><dt>单位</dt><dd>{usage.unit}</dd></div>
          <div><dt>已使用</dt><dd>{money(usage.quota.used, 4)}</dd></div>
          <div><dt>剩余额度</dt><dd>{accountView(usage).balance}</dd></div>
        </dl>
      </section>

      <section className="data-section" aria-labelledby="key-reset-title">
        <div className="section-heading">
          <div>
            <h2 id="key-reset-title">额度重置</h2>
            <p>{usage.rateLimits.length > 0 ? "按已配置的限额窗口" : "当前 Key 未配置自动重置窗口"}</p>
          </div>
        </div>
        {usage.rateLimits.length > 0 ? (
          <div className="reset-list">
            {usage.rateLimits.map((limit) => (
              <div className="reset-row" key={limit.window}>
                <strong>{limit.window}</strong>
                <span>{money(limit.used, 3)} / {money(limit.limit, 3)}</span>
                <time title={formatTimestamp(limit.resetAtMs)}>{formatRelativeReset(limit.resetAtMs, nowMs)}</time>
              </div>
            ))}
          </div>
        ) : (
          <div className="reset-empty">总额度只会在后台调整或人工重置时变化。</div>
        )}
        <div className="reset-observation">
          <span>检测到的累计额度重置</span>
          <strong>{resetState.lastDetectedAtMs ? formatTimestamp(resetState.lastDetectedAtMs) : "尚未检测到"}</strong>
        </div>
        {usage.expiresAtMs && (
          <div className="reset-observation">
            <span>Key 过期时间</span>
            <strong>{formatTimestamp(usage.expiresAtMs)}</strong>
          </div>
        )}
      </section>

      <section className="data-section" aria-labelledby="key-usage-title">
        <div className="section-heading">
          <div>
            <h2 id="key-usage-title">累计用量</h2>
            <p>当前 Key 的完整周期</p>
          </div>
        </div>
        <div className="usage-rows">
          <div><span>请求次数</span><strong>{usage.total.requests ?? "—"}</strong></div>
          <div><span>输入及输出 Token</span><strong>{compactNumber(usage.total.tokens)}</strong></div>
          <div><span>实际消费</span><strong>{money(usage.total.cost, 4)}</strong></div>
        </div>
      </section>
    </div>
  );
}

function OrbWindow({ usage, hasUsage, error, onOpenMain }) {
  const orbWindow = useMemo(() => getCurrentWindow(), []);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const drag = useMemo(() => createOrbDragHandlers({
    startDragging: startOrbDragging,
    onClick: () => {
      if (!menuRef.current) return onOpenMain();
    },
    onError: (error) => console.error("[orb] pointer action failed:", error),
  }), [onOpenMain]);
  const orbProps = { percent: quotaRemainingPercent(usage), mode: usage.mode, hasUsage, error };
  const orb = describeOrb(orbProps);

  useEffect(() => {
    window.addEventListener("blur", drag.cancel);
    return () => {
      window.removeEventListener("blur", drag.cancel);
      drag.cancel();
    };
  }, [drag]);

  useEffect(() => {
    if (!hasUsage) return undefined;
    orbWindow.show().catch(() => {});
    return undefined;
  }, [hasUsage, orbWindow]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onClick, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const onContextMenu = (e) => {
    console.log("[orb] 右键 → 切换菜单");
    e.preventDefault();
    drag.cancel();
    setMenuOpen((cur) => !cur);
  };

  const closeMenu = () => setMenuOpen(false);

  const openMainFromMenu = async () => {
    console.log("[orb] 菜单: 打开主面板");
    closeMenu();
    try { await onOpenMain(); } catch (err) { console.error("[orb] openMain 失败:", err); }
  };
  const openSettingsFromMenu = async () => {
    console.log("[orb] 菜单: 设置");
    closeMenu();
    try { await orbOpenSettings(); } catch (err) { console.error("[orb] openSettings 失败:", err); }
  };
  const refreshFromMenu = async () => {
    console.log("[orb] 菜单: 立即刷新");
    closeMenu();
    try { await refreshUsage(); } catch (err) { console.error("[orb] refresh 失败:", err); }
  };
  const hideOrbFromMenu = async () => {
    console.log("[orb] 菜单: 关闭悬浮球");
    closeMenu();
    try { await orbHide(); } catch (err) { console.error("[orb] hide 失败:", err); }
  };

  return (
    <main className="orb-window-root" data-error={error ? "true" : "false"}>
      <div
        className="orb-window-button"
        data-low={orb.isLow ? "true" : "false"}
        role="button"
        tabIndex={0}
        aria-label={`打开 Sub2API 用量面板；${orb.description}`}
        title={orb.description}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") {e.preventDefault(); void onOpenMain();} }}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onLostPointerCapture={drag.onLostPointerCapture}
        onContextMenu={onContextMenu}
      >
        <OrbVisual {...orbProps} />
      </div>

      {menuOpen && (
        <div className="orb-window-menu" ref={menuRef} role="menu" aria-label="悬浮球菜单">
          <button type="button" role="menuitem" className="orb-menu-item" onClick={openMainFromMenu}>
            <Eye size={14} /> <span>打开主面板</span>
          </button>
          <button type="button" role="menuitem" className="orb-menu-item" onClick={openSettingsFromMenu}>
            <GearSix size={14} /> <span>设置</span>
          </button>
          <button type="button" role="menuitem" className="orb-menu-item" onClick={refreshFromMenu}>
            <ArrowClockwise size={14} /> <span>立即刷新</span>
          </button>
          <div className="orb-menu-sep" />
          <button type="button" role="menuitem" className="orb-menu-item orb-menu-item-danger" onClick={hideOrbFromMenu}>
            <X size={14} /> <span>关闭悬浮球</span>
          </button>
        </div>
      )}
    </main>
  );
}


const sections = [
  ['usage', '用量', Wallet], ['models', 'AIHOT模型榜', ChartBar], ['radar', 'Codex Radar', Pulse],
  ['gemini', 'Gemini 雷达', Sun], ['daily', 'AI 日报', Newspaper], ['offers', 'Token 羊毛', Ticket],
];
export default function App() {
  const [page, setPage] = useState('usage');
  const rootRef = useRef(null);
  const refreshIconRef = useRef(null);
  const spinTweenRef = useRef(null);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("sub2api-theme");
    return ["light", "dark", "system"].includes(saved) ? saved : "light";
  });

  useEffect(() => {
    localStorage.setItem("sub2api-theme", theme);
    const applyTheme = () => {
      const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    };
    applyTheme();
    if (theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = () => applyTheme();
      mq.addEventListener("change", handler);
      return () => mq.removeEventListener("change", handler);
    }
  }, [theme]);
  const [tab, setTab] = useState("overview");
  const [trendMode, setTrendMode] = useState("week");
  const [refreshing, setRefreshing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 同步检测 window.__TAURI_INTERNALS__，首次渲染即可正确判断
  const runningInTauri = runningInTauriSync();
  const [usage, setUsage] = useState(() => {
    const savedName = localStorage.getItem("sub2api-key-name");
    const initial = runningInTauri ? emptyUsage : mockUsage;
    return savedName ? { ...initial, keyName: savedName } : initial;
  });
  const usageRef = useRef(usage);
  const latest = useRef({});
  const [sourceInfo, setSourceInfo] = useState({
    baseUrl: runningInTauri ? null : "https://sub2api.example.com",
    providerName: runningInTauri ? null : "浏览器预览",
    refreshMinutes: 10,
    notificationsEnabled: true,
    keyConfigured: !runningInTauri,
    codexKeyConfigured: false,
    customKeyConfigured: false,
    customBaseUrlConfigured: false,
    keySource: runningInTauri ? "none" : "codexAuth",
  });
  const [keyResetState, setKeyResetState] = useState(() => readLocalState(KEY_RESET_STORAGE, {}));
  const keyResetRef = useRef(keyResetState);
  const [hasUsage, setHasUsage] = useState(!runningInTauri);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const [sourceReady, setSourceReady] = useState(!runningInTauri);
  const [nowMs, setNowMs] = useState(Date.now());
  const todayKey = dateKeyInTimezone(new Date(nowMs));
  const isOrbWindow = (() => {
    try { return runningInTauri && getCurrentWindow().label === "orb"; }
    catch { return false; }
  })();
  const bench = useRadarBench({ enabled: !isOrbWindow && page === 'radar', refreshMinutes: sourceInfo.refreshMinutes });
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 3200);
    return () => clearTimeout(timer);
  }, [saved]);
  const updater = useAppUpdates({ enabled: !isOrbWindow });

  const replaceUsage = (updater) => {
    setUsage((current) => {
      const next = typeof updater === "function" ? updater(current) : {...updater, keyName:current.keyName};
      usageRef.current = next;
      return next;
    });
  };

  const applyEnvelope = (envelope) => {
    if (!acceptsSnapshot(latest.current, envelope)) return;
    const next = normalizeEnvelope(envelope, usageRef.current);
    latest.current = next;
    if (next.status !== "active") {
      setError("账号无效或用量数据缺失，请检查 API Key");
      return;
    }
    replaceUsage(next);
    if (!isOrbWindow) {
      const nextKeyState = updateKeyResetState(keyResetRef.current, next, next.fetchedAtMs);
      keyResetRef.current = nextKeyState;
      setKeyResetState(nextKeyState);
      saveLocalState(KEY_RESET_STORAGE, nextKeyState);
    }
    setHasUsage(true);
    setError(null);
    setNowMs(Date.now());
  };

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!runningInTauri) return undefined;

    let disposed = false;
    const unlistenCallbacks = [];
    const initialize = async () => {
      const stopUpdated = await onUsageUpdated((envelope) => {
        if (!disposed) applyEnvelope(envelope);
      });
      if (disposed) stopUpdated();
      else unlistenCallbacks.push(stopUpdated);

      const stopError = await onUsageError((message) => {
        if (disposed || (message.revision && message.revision <= (latest.current.revision ?? 0))) return;
        if (message.revision) latest.current = {revision: message.revision};
        if (message.clear) {
          setHasUsage(false);
          replaceUsage(current => ({...emptyUsage,keyName:current.keyName}));
        }
        setError(message.message ?? String(message));
      });
      if (disposed) stopError();
      else unlistenCallbacks.push(stopError);

      // 非 orb 窗口才需要响应打开设置面板事件
      if (!isOrbWindow) {
        const stopSettings = await onOpenSettings(() => {
          if (!disposed) setSettingsOpen(true);
        });
        if (disposed) stopSettings();
        else unlistenCallbacks.push(stopSettings);
      }

      // Start the account read independently of preferences and notification permission.
      const start = latest.current;
      void loadInitialUsage(getCachedUsage, refreshUsage).then(initial => {
        if (!disposed && initial) applyEnvelope(initial);
      }).catch(message => { if (!disposed && latest.current === start) setError(String(message)); });
      if (isOrbWindow) {
        const stop = await onIntervalChanged(minutes => {
          if (!disposed) setSourceInfo(current => ({...current,refreshMinutes:minutes}));
        });
        if (disposed) {stop();return;}
        unlistenCallbacks.push(stop);
        try {
          const {refreshMinutes} = await getSourceInfo();
          if (!disposed) setSourceInfo(current => ({...current,refreshMinutes}));
        } catch { /* Access errors are reported by the usage read. */ }
        return;
      }
      try {
        let info = await getSourceInfo();
        if (info.displayName == null) {
          const previous = Number(localStorage.getItem("sub2api-refresh-minutes"));
          if ([5,10,30].includes(previous)) await setRefreshInterval(previous);
          if (localStorage.getItem("sub2api-notifications") === "true" && await ensureNotificationPermission()) {
            await setNotificationEnabled(true);
          }
          info = await getSourceInfo();
        }
        if (disposed) return;
        setSourceInfo(info);
        if (info.displayName != null) replaceUsage(current => ({...current, keyName: info.displayName}));
        if (!info.keyConfigured || info.needsConfirmation) setSettingsOpen(true);
      } catch (message) {
        if (!disposed) setError(String(message));
      } finally {
        if (!disposed) setSourceReady(true);
      }
    };

    initialize();
    return () => {
      disposed = true;
      unlistenCallbacks.forEach((unlisten) => unlisten());
    };
  }, []);

  useLayoutEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return undefined;
    const context = gsap.context(() => {
      gsap.from("[data-animate-header]", { opacity: 0, y: -8, duration: 0.35, ease: "power3.out" });
      gsap.from("[data-animate-panel] > *", { opacity: 0, y: 10, duration: 0.4, stagger: 0.04, ease: "power3.out" });
    }, rootRef);
    return () => context.revert();
  }, [tab, hasUsage]);

  useLayoutEffect(() => {
    if (!settingsOpen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const context = gsap.context(() => {
      gsap.from("[data-settings-sheet]", { yPercent: 10, opacity: 0, duration: 0.28, ease: "power3.out" });
    }, rootRef);
    return () => context.revert();
  }, [settingsOpen]);

  const stopRefreshAnimation = () => {
    spinTweenRef.current?.kill();
    spinTweenRef.current = null;
    if (refreshIconRef.current) gsap.set(refreshIconRef.current, { rotate: 0 });
  };

  const refresh = async () => {
    if (refreshing) return;

    const start = latest.current;
    setRefreshing(true);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      spinTweenRef.current = gsap.to(refreshIconRef.current, { rotate: 360, duration: 0.7, repeat: -1, ease: "none" });
    }
    try {
      if (runningInTauri) applyEnvelope(await refreshUsage());
      else {

        applyEnvelope({ fetchedAtMs: Date.now(), usage: createPreviewUsage() });
      }
    } catch (message) {
      if (start === latest.current) setError(String(message));
    } finally {
      stopRefreshAnimation();
      setRefreshing(false);
    }
  };

  const saveSettings = async draft => {
    if (runningInTauri) {
      if (draft.notifications && !(await ensureNotificationPermission())) throw new Error("请先允许系统通知，或关闭低额度提醒");
      const {source, snapshot} = await saveUsageSettings(draft);
      setSourceInfo(source);
      if (snapshot) applyEnvelope(snapshot);
    } else {
      setSourceInfo(current => ({...current, refreshMinutes:draft.minutes, notificationsEnabled:draft.notifications,
        providerUrl:current.providerUrl ?? current.baseUrl, customBaseUrlConfigured:!!draft.baseUrl, baseUrl:draft.expectedUrl}));
    }
    replaceUsage(current => ({...current, keyName:draft.displayName}));
    setSaved(true);
  };

  const lastUpdated = hasUsage ? formatRelativeTime(usage.fetchedAtMs, Math.max(nowMs, usage.fetchedAtMs)) : "尚未成功查询";
  const overdue = runningInTauri && hasUsage && nowMs - usage.fetchedAtMs > (sourceInfo.refreshMinutes + 1) * 60000;
  const warning = error || (overdue ? "用量更新超时" : null);
  const serviceLabel = warning ? "查询异常" : hasUsage ? (runningInTauri ? (usage.mode === "unknown" ? "额度未知" : "服务正常") : "示例数据") : "正在读取";
  const keySourceLabel = sourceInfo.keySource === "secureStore"
    ? "自定义 Key · 系统安全存储"
    : sourceInfo.keySource === "codexAuth"
      ? "读取自 Codex auth.json"
      : "未配置，点击输入";

  if (isOrbWindow) {
    return (
      <OrbWindow
        usage={usage}
        hasUsage={hasUsage}
        error={warning}
        onOpenMain={showMainWindow}
      />
    );
  }

  const effectiveTheme = theme === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : theme;

  return (
    <main className="preview-stage" data-theme={effectiveTheme} ref={rootRef}>
      <section className="extension-panel" aria-label="Sub2API 用量面板">
        <WindowResizeHandles />
        <WindowHeader>
          <div className="brand-copy">
            <h1>{sections.find(([id]) => id === page)[1]}</h1>
            <span className={page === "usage" && warning ? "is-error" : ""}>{page === 'usage' ? serviceLabel : '公开数据'}</span>
          </div>
          <div className="header-actions" data-no-window-drag>
            <div className="theme-toggle" role="group" aria-label="外观">
              <button type="button" aria-pressed={theme === "system"} onClick={() => setTheme("system")}>系统</button>
              <button type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>浅</button>
              <button type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>深</button>
            </div>
            {page === "usage" && <IconButton label="刷新用量" onClick={refresh} active={refreshing}>
              <span ref={refreshIconRef} className="refresh-icon"><ArrowClockwise size={18} /></span>
            </IconButton>}
            <AppUpdateSettingsButton updater={updater} onOpen={(section) => setSettingsOpen(section)} />
            <IconButton
              label="收起面板"
              onClick={async () => {
                try { await minimizeCurrentWindow(); }
                catch (err) { console.error("[minimize-btn]", err); }
              }}
            ><Minus size={18} /></IconButton>
          </div>
        </WindowHeader>

        <AppUpdateNotice updater={updater} onOpen={() => setSettingsOpen("updates")} />
        <div className="navigation-shell"><div className="workspace-body">
        {saved && <div className="saved-notice" role="status">{runningInTauri ? "设置已保存" : "预览设置已更新"}</div>}
        {page === 'usage' && <>
        <nav className="tabs" aria-label="用量视图">
          <button aria-pressed={tab === "overview"} className={tab === "overview" ? "is-active" : ""} type="button" onClick={() => setTab("overview")}>概览</button>
          <button aria-pressed={tab === "keys"} className={tab === "keys" ? "is-active" : ""} type="button" onClick={() => setTab("keys")}>API Key</button>
        </nav></>}

        {page === "usage" && hasUsage && warning && <div className="runtime-warning" role="alert">
          <span>{warning} · 沿用 {lastUpdated === "刚刚" ? "上次" : lastUpdated} 的数据</span>
          <button type="button" disabled={refreshing} onClick={refresh}>重试</button>
        </div>}
        <div className="content-scroll" key={page + tab}>
          {page === 'radar' && <RadarBench bench={bench} nowMs={nowMs} />}
          {['models','gemini','daily','offers'].includes(page) && <PublicPanel page={page} />}
          {page === 'usage' && <>{!hasUsage && !error && <LoadingView />}
          {!hasUsage && error && <ErrorView message={error} onRetry={refresh} onConfigure={() => setSettingsOpen(true)} />}
          {hasUsage && tab === "overview" && (
            <UsageOverview usage={usage} trendMode={trendMode} onTrendModeChange={setTrendMode} todayKey={todayKey} nowMs={nowMs}
              native={runningInTauri} modelRevision={`${usage.sourceId}:${usage.fetchedAtMs}`} />
          )}
          {hasUsage && tab === "keys" && <KeysView keySourceLabel={runningInTauri ? keySourceLabel : "浏览器示例"} onConfigure={() => setSettingsOpen(true)} usage={usage} resetState={keyResetState} nowMs={nowMs} />}</>}
        </div>

        {page === "usage" && <footer className="app-footer">
          <span>每 {sourceInfo.refreshMinutes ?? 10} 分钟自动刷新</span>
          <span title={formatTimestamp(usage.fetchedAtMs)}>{hasUsage ? "上次成功 · " : ""}{lastUpdated}</span>
        </footer>}</div>
        <nav className="app-nav" aria-label="主导航">{sections.map(([id,name,Icon]) => <button type="button" key={id} title={name} aria-label={name} onPointerEnter={() => void warmPage(id)} onFocus={() => void warmPage(id)} aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}><Icon size={17}/><span className="nav-full">{name}</span><span className="nav-short">{{usage:"用量",models:"模型榜",radar:"Codex",gemini:"Gemini",daily:"日报",offers:"优惠"}[id]}</span></button>)}</nav>
        </div>

        {settingsOpen && sourceReady && (
          <SettingsPanel
            keyName={usage.keyName}
            sourceInfo={sourceInfo}
            updater={updater}
            focusUpdates={settingsOpen === "updates"}
            onClose={() => setSettingsOpen(false)}
            onSave={saveSettings}
            native={runningInTauri}
          />
        )}
      </section>
    </main>
  );
}
