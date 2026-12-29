import { withBasePath } from '@/api/http-init';

const BOT_HUB_PREFIX = '/panel/api/bot-hub';

export interface WaOwnerState {
  owner_active?: boolean;
  last_owner_activity_at?: number;
  inactive_seconds?: number | null;
  owner_inactive_minutes?: number;
  owner_presence?: string;
  bot_mode?: string;
  offline_forward_enabled?: boolean;
  alert_admin_number?: string;
}

export interface WaBridgeStatus extends WaOwnerState {
  connected?: boolean;
  status?: string;
  paused_count?: number;
}

export interface WaPausedChatItem {
  phone: string;
  paused_at: number;
  name?: string;
}

export interface BotServiceStatus {
  bot_name?: string;
  service_name?: string;
  active?: boolean;
  online?: boolean;
  pid?: number | null;
  memory_mb?: number | null;
  uptime_seconds?: number;
  mode?: 'online' | 'hold' | 'offline' | string;
  hold_message?: string;
  bot_number?: string;
  alert_admin_number?: string;
  offline_forward_enabled?: boolean;
  owner_inactive_minutes?: number;
  ignored_numbers?: string[];
  wa_bridge?: WaBridgeStatus;
}

export interface OverviewStats {
  total_clients?: number;
  telegram_clients?: number;
  whatsapp_clients?: number;
  active_schedules?: number;
  daily_automations?: number;
  pending_orders?: number;
  recent_approved_orders?: number;
}

export interface OverviewData {
  telegram?: BotServiceStatus;
  whatsapp?: BotServiceStatus;
  xui?: { online?: boolean; service_name?: string };
  stats?: OverviewStats;
}

export interface OrderRecord {
  order_id: string;
  platform: 'telegram' | 'whatsapp';
  customer?: string;
  plan?: string;
  plan_label?: string;
  package?: string;
  pkg_name?: string;
  isp?: string;
  pay_method?: string;
  status: string;
  order_type?: 'new' | 'renew' | string;
  target_email?: string;
  xui_email?: string;
  email?: string;
  created_at?: number;
}

export interface OrderNotificationItem {
  id?: string | number;
  bot?: 'telegram' | 'whatsapp' | string;
  platform?: 'telegram' | 'whatsapp' | string;
  order_id: string;
  customer?: string;
  identifier?: string;
  isp?: string;
  pkg_name?: string;
  package?: string;
  plan_label?: string;
  plan?: string;
  pay_method?: string;
  created_at?: number;
  timestamp?: number;
  unread?: boolean;
}

export interface OrderNotificationsResponse {
  notifications?: OrderNotificationItem[];
  pending_orders?: OrderRecord[];
}

export interface BotClientItem {
  id: string;
  platform: 'telegram' | 'whatsapp';
  display_name: string;
  username?: string;
  phone?: string;
  vip_orders?: number;
  blocked?: boolean;
}

export interface MediaFileItem {
  id: string;
  original_name: string;
  media_type: string;
  mime_type?: string;
  size_bytes: number;
  created_at?: number;
}

export interface DeliveryLogItem {
  id: number | string;
  platform: string;
  source?: string;
  created_at?: number;
  message_preview?: string;
  sent_count?: number;
  failed_count?: number;
  total_targets?: number;
  media_name?: string;
}

export interface ScheduleJobItem {
  id: string;
  name: string;
  schedule_type: 'once' | 'daily';
  run_at?: string;
  daily_time?: string;
  days_of_week?: string;
  timezone?: string;
  platform: 'telegram' | 'whatsapp' | 'both';
  target_mode: 'all' | 'selected';
  tg_recipients?: string[];
  wa_recipients?: string[];
  message_text?: string;
  parse_mode?: string;
  media_id?: string;
  media?: MediaFileItem | null;
  enabled: boolean;
  run_count?: number;
  last_run_at?: number;
  last_summary?: string;
}

export interface BotTemplateItem {
  key: string;
  label: string;
  description?: string;
  value: string;
  default_value?: string;
  customized?: boolean;
  placeholders?: string[];
}

export interface BotFileEntry {
  filename: string;
  role?: 'menu_banner' | string;
  active?: boolean;
  mime_type?: string;
  size_bytes: number;
}

export interface XuiPanelSettingsData {
  vip_panel_url: string;
  vip_api_token?: string;
  vip_public_host: string;
  trial_panel_url: string;
  trial_api_token?: string;
  trial_public_host: string;
  has_vip_api_token?: boolean;
  has_trial_api_token?: boolean;
  vip_api_token_masked?: string;
  trial_api_token_masked?: string;
}

export interface XuiTestRoleResult {
  ok: boolean;
  inbounds_count?: number;
  latency_ms?: number;
  error?: string;
}

export interface XuiTestResponse {
  ok: boolean;
  vip?: XuiTestRoleResult;
  trial?: XuiTestRoleResult;
}

export interface WebhookSettingsData {
  enabled: boolean;
  public_webhook_url: string;
  default_webhook_url?: string;
  secret?: string;
  has_secret?: boolean;
  secret_masked?: string;
  generated_secret?: string;
  events: Record<string, boolean>;
  templates: Record<string, string>;
}

export interface CatalogPlanItem {
  key: string;
  label: string;
  gb: number;
  days: number;
  price: string;
}

export interface BotCatalogData {
  networks?: unknown[];
  packages?: Record<string, unknown>;
  plans?: CatalogPlanItem[];
  [key: string]: unknown;
}

export function botHubUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return withBasePath(`${BOT_HUB_PREFIX}${clean}`);
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
let cachedCsrfToken: string | null = null;

async function getCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedCsrfToken) return cachedCsrfToken;
  if (!forceRefresh) {
    const meta = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content');
    if (meta) {
      cachedCsrfToken = meta;
      return meta;
    }
  }
  try {
    const res = await fetch(withBasePath('/csrf-token'), {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { success?: boolean; obj?: unknown } | null;
    if (json?.success && typeof json.obj === 'string') {
      cachedCsrfToken = json.obj;
      return cachedCsrfToken;
    }
  } catch {
    // Let the subsequent request surface any auth/network error.
  }
  return null;
}

export async function botHubFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const url = botHubUrl(path);

  const runOnce = async (forceCsrfRefresh: boolean): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (!SAFE_METHODS.has(method)) {
      const token = await getCsrfToken(forceCsrfRefresh);
      if (token) headers.set('X-CSRF-Token', token);
    }
    return fetch(url, {
      ...init,
      method,
      headers,
      credentials: 'same-origin',
    });
  };

  let res = await runOnce(false);
  if (res.status === 403 && !SAFE_METHODS.has(method)) {
    cachedCsrfToken = null;
    res = await runOnce(true);
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { detail: text };
    }
  }
  if (!res.ok) {
    const msg =
      (typeof parsed.detail === 'string' && parsed.detail) ||
      (typeof parsed.error === 'string' && parsed.error) ||
      (typeof parsed.msg === 'string' && parsed.msg) ||
      `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export function formatHubBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatHubUptime(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return '0m';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  parts.push(`${mins}m`);
  return parts.join(' ');
}

export function formatHubTime(tsSec?: number | null): string {
  if (!tsSec) return 'Never';
  const d = new Date(tsSec * 1000);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
