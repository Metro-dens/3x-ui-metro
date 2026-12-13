import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { theme as antdTheme } from 'antd';
import type { ThemeConfig } from 'antd';

export type ThemeMode = 'light' | 'dark' | 'system';

const STORAGE_MODE = 'theme-mode';
// Written alongside `theme-mode` because older panel builds and third-party
// scripts still read the boolean.
const STORAGE_DARK = 'dark-mode';
const STORAGE_ULTRA = 'isUltraDarkThemeEnabled';
const SCHEME_QUERY = '(prefers-color-scheme: dark)';

function readBool(key: string, fallback: boolean): boolean {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  return raw === 'true';
}

function systemPrefersDark(): boolean {
  try {
    return window.matchMedia(SCHEME_QUERY).matches;
  } catch {
    return false;
  }
}

function subscribeSystemScheme(onChange: () => void): () => void {
  const mql = window.matchMedia(SCHEME_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** Reads a stored preference, falling back to the legacy boolean panels wrote. */
function parseStoredMode(raw: string | null, legacyDark: boolean): ThemeMode {
  if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  return legacyDark ? 'dark' : 'light';
}

function readMode(): ThemeMode {
  try {
    return parseStoredMode(localStorage.getItem(STORAGE_MODE), readBool(STORAGE_DARK, true));
  } catch {
    return 'dark';
  }
}

function readUltra(): boolean {
  try {
    return readBool(STORAGE_ULTRA, false);
  } catch {
    return false;
  }
}

function resolveDark(mode: ThemeMode, systemDark: boolean): boolean {
  return mode === 'system' ? systemDark : mode === 'dark';
}

/** Ultra dark rides on dark, so leaving system always lands on light. */
function nextTheme(mode: ThemeMode, isUltra: boolean): { mode: ThemeMode; ultra: boolean } {
  if (mode === 'light') return { mode: 'dark', ultra: false };
  if (mode === 'dark') {
    return isUltra ? { mode: 'system', ultra: false } : { mode: 'dark', ultra: true };
  }
  return { mode: 'light', ultra: false };
}

/** i18n key naming the current mode, used for the toggle's label and tooltip. */
export function themeModeKey(mode: ThemeMode, isUltra: boolean): string {
  if (mode === 'system') return 'menu.themeSystem';
  if (mode === 'light') return 'menu.themeLight';
  return isUltra ? 'menu.themeUltraDark' : 'menu.themeDark';
}

function applyDom(isDark: boolean, isUltra: boolean) {
  document.body.classList.remove('dark', 'light');
  document.body.classList.add(isDark ? 'dark' : 'light');
  // Native scrollbars read color-scheme, not the body class.
  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  if (isUltra) {
    document.documentElement.setAttribute('data-theme', 'ultra-dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  const msg = document.getElementById('message');
  if (msg) {
    msg.classList.remove('dark', 'light');
    msg.classList.add(isDark ? 'dark' : 'light');
  }
}

// module load so the document is in the right theme before React mounts.
const initialMode = readMode();
const initialUltra = readUltra();
const initialDark = resolveDark(initialMode, systemPrefersDark());
applyDom(initialDark, initialUltra && initialDark);

const SHARED_BASE_TOKENS: ThemeConfig['token'] = {
  borderRadius: 10,
  borderRadiusLG: 14,
  borderRadiusSM: 8,
  borderRadiusXS: 6,
  fontFamily:
    "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  fontFamilyCode:
    "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  motionDurationFast: '0.12s',
  motionDurationMid: '0.2s',
  motionDurationSlow: '0.28s',
  motionEaseInOut: 'cubic-bezier(0.2, 0, 0, 1)',
  motionEaseOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
  controlOutlineWidth: 2,
  wireframe: false,
};

const LIGHT_TOKENS: ThemeConfig['token'] = {
  ...SHARED_BASE_TOKENS,
  colorPrimary: '#2563eb',
  colorInfo: '#2563eb',
  colorSuccess: '#10b981',
  colorWarning: '#d97706',
  colorError: '#cf1322',
  colorErrorText: '#cf1322',
  colorSuccessText: '#15803d',
  colorBgBase: '#ffffff',
  colorBgLayout: '#f6f8fb',
  colorBgContainer: '#ffffff',
  colorBgElevated: '#ffffff',
  colorBgSpotlight: '#0f172a',
  colorText: '#0f172a',
  colorTextSecondary: '#475569',
  colorTextDescription: 'rgba(15, 23, 42, 0.66)',
  colorTextTertiary: 'rgba(15, 23, 42, 0.62)',
  colorTextPlaceholder: '#64748b',
  colorBorder: 'rgba(15, 23, 42, 0.12)',
  colorBorderSecondary: 'rgba(15, 23, 42, 0.07)',
  colorFillQuaternary: 'rgba(15, 23, 42, 0.025)',
  colorFillTertiary: 'rgba(15, 23, 42, 0.045)',
  colorFillSecondary: 'rgba(15, 23, 42, 0.07)',
  controlOutline: 'rgba(37, 99, 235, 0.16)',
  boxShadow: '0 6px 20px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.05)',
  boxShadowSecondary: '0 10px 30px rgba(15, 23, 42, 0.1), 0 2px 6px rgba(15, 23, 42, 0.05)',
};

const DARK_TOKENS: ThemeConfig['token'] = {
  ...SHARED_BASE_TOKENS,
  colorPrimary: '#3b82f6',
  colorInfo: '#38bdf8',
  colorSuccess: '#10b981',
  colorWarning: '#f59e0b',
  colorError: '#f43f5e',
  colorBgBase: '#0b0f17',
  colorBgLayout: '#0b0f17',
  colorBgContainer: '#111827',
  colorBgElevated: '#161f30',
  colorBgSpotlight: '#182234',
  colorText: '#f1f5f9',
  colorTextSecondary: '#94a3b8',
  colorTextTertiary: '#7b8ba1',
  colorBorder: 'rgba(148, 163, 184, 0.16)',
  colorBorderSecondary: 'rgba(148, 163, 184, 0.09)',
  colorFillQuaternary: 'rgba(148, 163, 184, 0.04)',
  colorFillTertiary: 'rgba(148, 163, 184, 0.08)',
  colorFillSecondary: 'rgba(148, 163, 184, 0.12)',
  controlOutline: 'rgba(59, 130, 246, 0.26)',
  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45), 0 2px 8px rgba(0, 0, 0, 0.3)',
  boxShadowSecondary: '0 16px 40px rgba(0, 0, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.35)',
};

const ULTRA_DARK_TOKENS: ThemeConfig['token'] = {
  ...SHARED_BASE_TOKENS,
  colorPrimary: '#3b82f6',
  colorInfo: '#38bdf8',
  colorSuccess: '#10b981',
  colorWarning: '#f59e0b',
  colorError: '#f43f5e',
  colorBgBase: '#05070a',
  colorBgLayout: '#05070a',
  colorBgContainer: '#0c1018',
  colorBgElevated: '#121826',
  colorBgSpotlight: '#182234',
  colorText: '#f8fafc',
  colorTextSecondary: '#94a3b8',
  colorTextTertiary: '#7b8ba1',
  colorBorder: 'rgba(148, 163, 184, 0.13)',
  colorBorderSecondary: 'rgba(148, 163, 184, 0.07)',
  colorFillQuaternary: 'rgba(148, 163, 184, 0.035)',
  colorFillTertiary: 'rgba(148, 163, 184, 0.07)',
  colorFillSecondary: 'rgba(148, 163, 184, 0.11)',
  controlOutline: 'rgba(59, 130, 246, 0.32)',
  boxShadow: '0 12px 32px rgba(0, 0, 0, 0.72), 0 2px 8px rgba(0, 0, 0, 0.5)',
  boxShadowSecondary: '0 20px 48px rgba(0, 0, 0, 0.82), 0 4px 12px rgba(0, 0, 0, 0.6)',
};

const STATISTIC_TOKENS = {
  contentFontSize: 17,
  titleFontSize: 11,
};

const LIGHT_COMPONENTS: ThemeConfig['components'] = {
  Layout: {
    bodyBg: '#f6f8fb',
    headerBg: 'rgba(255, 255, 255, 0.84)',
    headerColor: '#0f172a',
    footerBg: '#f6f8fb',
    siderBg: '#ffffff',
    lightSiderBg: '#ffffff',
    lightTriggerBg: '#f1f5f9',
    lightTriggerColor: '#0f172a',
  },
  Card: {
    borderRadiusLG: 14,
    headerBg: 'transparent',
    actionsBg: 'transparent',
    headerFontSize: 15,
    colorBorderSecondary: 'rgba(15, 23, 42, 0.08)',
  },
  Table: {
    headerBg: '#f8fafc',
    headerColor: '#475569',
    headerSplitColor: 'transparent',
    headerBorderRadius: 10,
    rowHoverBg: 'rgba(37, 99, 235, 0.04)',
    rowSelectedBg: 'rgba(37, 99, 235, 0.07)',
    rowSelectedHoverBg: 'rgba(37, 99, 235, 0.1)',
    borderColor: 'rgba(15, 23, 42, 0.07)',
    footerBg: '#f8fafc',
  },
  Modal: {
    contentBg: '#ffffff',
    headerBg: '#ffffff',
    footerBg: 'transparent',
    titleFontSize: 16,
    borderRadiusLG: 14,
  },
  Drawer: {
    colorBgElevated: '#ffffff',
    footerPaddingBlock: 12,
    footerPaddingInline: 20,
  },
  Button: {
    fontWeight: 500,
    colorPrimary: '#1d4ed8',
    colorPrimaryHover: '#2563eb',
    colorPrimaryActive: '#1e40af',
    primaryShadow: '0 1px 2px rgba(29, 78, 216, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
    defaultShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
    defaultBorderColor: 'rgba(15, 23, 42, 0.12)',
    defaultHoverBorderColor: 'rgba(37, 99, 235, 0.45)',
    defaultHoverColor: '#1d4ed8',
    borderRadius: 10,
    borderRadiusSM: 8,
    borderRadiusLG: 12,
  },
  Input: {
    borderRadius: 10,
    hoverBorderColor: 'rgba(37, 99, 235, 0.5)',
    activeBorderColor: '#2563eb',
    activeShadow: '0 0 0 3px rgba(37, 99, 235, 0.14)',
  },
  Select: {
    borderRadius: 10,
    selectorBg: '#ffffff',
    optionSelectedBg: 'rgba(37, 99, 235, 0.09)',
    optionActiveBg: 'rgba(15, 23, 42, 0.04)',
    optionSelectedFontWeight: 500,
    hoverBorderColor: 'rgba(37, 99, 235, 0.5)',
    activeBorderColor: '#2563eb',
    activeOutlineColor: 'rgba(37, 99, 235, 0.14)',
  },
  Tabs: {
    inkBarColor: '#2563eb',
    itemSelectedColor: '#1d4ed8',
    itemHoverColor: '#2563eb',
    itemActiveColor: '#1e40af',
    cardBg: 'rgba(15, 23, 42, 0.03)',
    horizontalItemPadding: '10px 0',
  },
  Tag: {
    borderRadiusSM: 6,
    defaultBg: 'rgba(15, 23, 42, 0.04)',
    defaultColor: '#334155',
  },
  Menu: {
    itemBorderRadius: 10,
    subMenuItemBorderRadius: 10,
    itemMarginInline: 6,
    activeBarBorderWidth: 0,
    itemSelectedBg: 'rgba(37, 99, 235, 0.1)',
    itemSelectedColor: '#1d4ed8',
    itemHoverBg: 'rgba(15, 23, 42, 0.045)',
  },
  Segmented: {
    borderRadius: 10,
    borderRadiusSM: 8,
    trackPadding: 3,
    trackBg: 'rgba(15, 23, 42, 0.055)',
    itemSelectedBg: '#ffffff',
    itemSelectedColor: '#0f172a',
    itemHoverBg: 'rgba(15, 23, 42, 0.04)',
    itemColor: '#475569',
  },
  Statistic: STATISTIC_TOKENS,
};

const DARK_COMPONENTS: ThemeConfig['components'] = {
  Layout: {
    bodyBg: '#0b0f17',
    headerBg: 'rgba(11, 15, 23, 0.82)',
    headerColor: '#f1f5f9',
    footerBg: '#0b0f17',
    siderBg: '#0d131f',
    triggerBg: '#161f30',
    triggerColor: '#f1f5f9',
  },
  Card: {
    borderRadiusLG: 14,
    headerBg: 'transparent',
    actionsBg: 'transparent',
    headerFontSize: 15,
    colorBorderSecondary: 'rgba(148, 163, 184, 0.1)',
  },
  Table: {
    headerBg: '#141c2b',
    headerColor: '#94a3b8',
    headerSplitColor: 'transparent',
    headerBorderRadius: 10,
    rowHoverBg: 'rgba(59, 130, 246, 0.08)',
    rowSelectedBg: 'rgba(59, 130, 246, 0.13)',
    rowSelectedHoverBg: 'rgba(59, 130, 246, 0.18)',
    borderColor: 'rgba(148, 163, 184, 0.09)',
    footerBg: '#141c2b',
  },
  Modal: {
    contentBg: '#111827',
    headerBg: '#111827',
    footerBg: 'transparent',
    titleFontSize: 16,
    borderRadiusLG: 14,
  },
  Drawer: {
    colorBgElevated: '#111827',
    footerPaddingBlock: 12,
    footerPaddingInline: 20,
  },
  Button: {
    fontWeight: 500,
    primaryShadow: '0 1px 2px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
    defaultShadow: 'none',
    defaultBg: 'rgba(255, 255, 255, 0.03)',
    defaultBorderColor: 'rgba(148, 163, 184, 0.18)',
    defaultHoverBg: 'rgba(255, 255, 255, 0.07)',
    defaultHoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    borderRadius: 10,
    borderRadiusSM: 8,
    borderRadiusLG: 12,
  },
  Input: {
    borderRadius: 10,
    activeBg: '#0f1624',
    hoverBg: '#141d2e',
    hoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    activeBorderColor: '#3b82f6',
    activeShadow: '0 0 0 3px rgba(59, 130, 246, 0.22)',
  },
  Select: {
    borderRadius: 10,
    selectorBg: '#111827',
    optionSelectedBg: 'rgba(59, 130, 246, 0.18)',
    optionActiveBg: 'rgba(148, 163, 184, 0.1)',
    optionSelectedFontWeight: 500,
    hoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    activeBorderColor: '#3b82f6',
    activeOutlineColor: 'rgba(59, 130, 246, 0.22)',
  },
  Tabs: {
    inkBarColor: '#3b82f6',
    itemSelectedColor: '#f8fafc',
    itemHoverColor: '#cbd5e1',
    itemActiveColor: '#60a5fa',
    cardBg: 'rgba(148, 163, 184, 0.06)',
    horizontalItemPadding: '10px 0',
  },
  Tag: {
    borderRadiusSM: 6,
    defaultBg: 'rgba(148, 163, 184, 0.1)',
    defaultColor: '#cbd5e1',
  },
  Menu: {
    itemBorderRadius: 10,
    subMenuItemBorderRadius: 10,
    itemMarginInline: 6,
    activeBarBorderWidth: 0,
    darkItemBg: '#0d131f',
    darkSubMenuItemBg: '#0b0f17',
    darkPopupBg: '#161f30',
    darkItemSelectedBg: 'rgba(59, 130, 246, 0.16)',
    darkItemSelectedColor: '#60a5fa',
    darkItemHoverBg: 'rgba(148, 163, 184, 0.08)',
    darkItemColor: '#94a3b8',
    darkItemHoverColor: '#f1f5f9',
  },
  Segmented: {
    borderRadius: 10,
    borderRadiusSM: 8,
    trackPadding: 3,
    trackBg: 'rgba(15, 23, 42, 0.72)',
    itemSelectedBg: '#1e293b',
    itemSelectedColor: '#f8fafc',
    itemHoverBg: 'rgba(148, 163, 184, 0.09)',
    itemColor: '#94a3b8',
  },
  Statistic: STATISTIC_TOKENS,
};

const ULTRA_DARK_COMPONENTS: ThemeConfig['components'] = {
  Layout: {
    bodyBg: '#05070a',
    headerBg: 'rgba(5, 7, 10, 0.86)',
    headerColor: '#f8fafc',
    footerBg: '#05070a',
    siderBg: '#070a0f',
    triggerBg: '#121826',
    triggerColor: '#f8fafc',
  },
  Card: {
    borderRadiusLG: 14,
    headerBg: 'transparent',
    actionsBg: 'transparent',
    headerFontSize: 15,
    colorBorderSecondary: 'rgba(148, 163, 184, 0.08)',
  },
  Table: {
    headerBg: '#0e141f',
    headerColor: '#94a3b8',
    headerSplitColor: 'transparent',
    headerBorderRadius: 10,
    rowHoverBg: 'rgba(59, 130, 246, 0.09)',
    rowSelectedBg: 'rgba(59, 130, 246, 0.15)',
    rowSelectedHoverBg: 'rgba(59, 130, 246, 0.2)',
    borderColor: 'rgba(148, 163, 184, 0.07)',
    footerBg: '#0e141f',
  },
  Modal: {
    contentBg: '#0c1018',
    headerBg: '#0c1018',
    footerBg: 'transparent',
    titleFontSize: 16,
    borderRadiusLG: 14,
  },
  Drawer: {
    colorBgElevated: '#0c1018',
    footerPaddingBlock: 12,
    footerPaddingInline: 20,
  },
  Button: {
    fontWeight: 500,
    primaryShadow: '0 1px 2px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
    defaultShadow: 'none',
    defaultBg: 'rgba(255, 255, 255, 0.025)',
    defaultBorderColor: 'rgba(148, 163, 184, 0.15)',
    defaultHoverBg: 'rgba(255, 255, 255, 0.06)',
    defaultHoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    borderRadius: 10,
    borderRadiusSM: 8,
    borderRadiusLG: 12,
  },
  Input: {
    borderRadius: 10,
    activeBg: '#090d14',
    hoverBg: '#0f1522',
    hoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    activeBorderColor: '#3b82f6',
    activeShadow: '0 0 0 3px rgba(59, 130, 246, 0.26)',
  },
  Select: {
    borderRadius: 10,
    selectorBg: '#0c1018',
    optionSelectedBg: 'rgba(59, 130, 246, 0.2)',
    optionActiveBg: 'rgba(148, 163, 184, 0.09)',
    optionSelectedFontWeight: 500,
    hoverBorderColor: 'rgba(59, 130, 246, 0.5)',
    activeBorderColor: '#3b82f6',
    activeOutlineColor: 'rgba(59, 130, 246, 0.26)',
  },
  Tabs: {
    inkBarColor: '#3b82f6',
    itemSelectedColor: '#f8fafc',
    itemHoverColor: '#cbd5e1',
    itemActiveColor: '#60a5fa',
    cardBg: 'rgba(148, 163, 184, 0.05)',
    horizontalItemPadding: '10px 0',
  },
  Tag: {
    borderRadiusSM: 6,
    defaultBg: 'rgba(148, 163, 184, 0.09)',
    defaultColor: '#cbd5e1',
  },
  Menu: {
    itemBorderRadius: 10,
    subMenuItemBorderRadius: 10,
    itemMarginInline: 6,
    activeBarBorderWidth: 0,
    darkItemBg: '#070a0f',
    darkSubMenuItemBg: '#05070a',
    darkPopupBg: '#121826',
    darkItemSelectedBg: 'rgba(59, 130, 246, 0.18)',
    darkItemSelectedColor: '#60a5fa',
    darkItemHoverBg: 'rgba(148, 163, 184, 0.07)',
    darkItemColor: '#94a3b8',
    darkItemHoverColor: '#f8fafc',
  },
  Segmented: {
    borderRadius: 10,
    borderRadiusSM: 8,
    trackPadding: 3,
    trackBg: 'rgba(10, 14, 22, 0.9)',
    itemSelectedBg: '#182234',
    itemSelectedColor: '#f8fafc',
    itemHoverBg: 'rgba(148, 163, 184, 0.08)',
    itemColor: '#94a3b8',
  },
  Statistic: STATISTIC_TOKENS,
};

// hashed:false drops the `:where(.css-<hash>)` wrapper antd puts around every
// rule. It costs nothing in specificity — `:where()` contributes zero, so the
// panel's own `.ant-*` overrides still win — and it removes roughly 5,700
// wrappers, 16% of the generated stylesheet, from what the browser has to parse.
//
// cssVar.key pins the CSS-variable scope. Every panel page mounts its own
// ConfigProvider (there is no root one), and without a fixed key each mints a
// fresh useId-derived scope, so navigating re-serialises and re-injects the whole
// token block under a new class instead of reusing the one already in the head.
const SHARED_STYLE_CONFIG = {
  hashed: false,
  cssVar: { key: 'xui' },
} as const;

export function buildAntdThemeConfig(isDark: boolean, isUltra: boolean): ThemeConfig {
  if (!isDark) {
    return {
      ...SHARED_STYLE_CONFIG,
      algorithm: antdTheme.defaultAlgorithm,
      token: LIGHT_TOKENS,
      components: LIGHT_COMPONENTS,
    };
  }
  return {
    ...SHARED_STYLE_CONFIG,
    algorithm: antdTheme.darkAlgorithm,
    token: isUltra ? ULTRA_DARK_TOKENS : DARK_TOKENS,
    components: isUltra ? ULTRA_DARK_COMPONENTS : DARK_COMPONENTS,
  };
}

export function pauseAnimationsUntilLeave(elementId: string): void {
  document.documentElement.setAttribute('data-theme-animations', 'off');
  const el = document.getElementById(elementId);
  if (!el) return;
  const restore = () => {
    document.documentElement.removeAttribute('data-theme-animations');
    el.removeEventListener('mouseleave', restore);
    el.removeEventListener('touchend', restore);
  };
  el.addEventListener('mouseleave', restore);
  el.addEventListener('touchend', restore);
}

interface ThemeContextValue {
  /** The stored preference: light, dark, or follow the OS. */
  mode: ThemeMode;
  /** Resolved appearance — `system` collapsed against the OS scheme. */
  isDark: boolean;
  /** Ultra dark is a variant of dark and never applies to light. */
  isUltra: boolean;
  /** Walks light → dark → ultra dark → system → light. */
  cycleTheme: () => void;
  antdThemeConfig: ThemeConfig;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Read at mount so a preference written by another tab or a test is honoured.
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [ultraRequested, setUltraRequested] = useState<boolean>(readUltra);
  // Tracks the OS scheme live so `system` mode follows the user flipping their
  // desktop appearance without a reload.
  const systemDark = useSyncExternalStore(subscribeSystemScheme, systemPrefersDark, () => false);

  const isDark = resolveDark(mode, systemDark);
  const isUltra = ultraRequested && isDark;

  useLayoutEffect(() => {
    applyDom(isDark, isUltra);
    localStorage.setItem(STORAGE_MODE, mode);
    localStorage.setItem(STORAGE_DARK, String(isDark));
    localStorage.setItem(STORAGE_ULTRA, String(isUltra));
  }, [mode, isDark, isUltra]);

  const cycleTheme = useCallback(() => {
    const next = nextTheme(mode, isUltra);
    setModeState(next.mode);
    setUltraRequested(next.ultra);
  }, [mode, isUltra]);

  const antdThemeConfig = useMemo(() => buildAntdThemeConfig(isDark, isUltra), [isDark, isUltra]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      isDark,
      isUltra,
      cycleTheme,
      antdThemeConfig,
    }),
    [mode, isDark, isUltra, cycleTheme, antdThemeConfig],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
