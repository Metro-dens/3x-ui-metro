import { withBasePath } from '@/api/http-init';

const BOT_HUB_PREFIX = '/panel/api/bot-hub';

export interface BotServiceStatus {
  service?: string;
  active?: boolean;
  sub_state?: string;
  pid?: number;
  memory_bytes?: number;
  uptime_seconds?: number;
  mode?: string;
  hold_message?: string;
  bridge_connected?: boolean;
  bridge_number?: string;
  db_exists?: boolean;
}

export interface OrderRecord {
  bot: 'telegram' | 'whatsapp';
  order_id: string;
  user_id?: string | number;
  username?: string;
  phone?: string;
  package_name?: string;
  plan_label?: string;
  amount?: string | number;
  status: string;
  order_type?: string;
  target_email?: string;
  xui_email?: string;
  email?: string;
  created_at?: number | string;
}

export interface OverviewData {
  telegram?: BotServiceStatus;
  whatsapp?: BotServiceStatus;
  xui?: BotServiceStatus;
  counts?: {
    telegram_users?: number;
    whatsapp_users?: number;
    pending_orders?: number;
    scheduled_jobs?: number;
    media_files?: number;
  };
  recent_orders?: OrderRecord[];
}

export interface BotClientItem {
  id: string;
  name?: string;
  username?: string;
  phone?: string;
  bot: 'telegram' | 'whatsapp';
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
  id: number;
  platform: string;
  recipient: string;
  status: string;
  error?: string;
  message_preview?: string;
  source?: string;
  created_at?: number;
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
  enabled: boolean;
  last_run_at?: number;
  next_run_at?: string;
}

export interface BotMessagesData {
  messages: Record<string, string>;
  defaults?: Record<string, string>;
}

export interface BotFileEntry {
  name: string;
  size_bytes: number;
  is_banner?: boolean;
}

export interface XuiPanelSettingsData {
  vip_panel_url: string;
  vip_public_host: string;
  has_vip_api_token?: boolean;
  vip_api_token_masked?: string;
  trial_panel_url: string;
  trial_public_host: string;
  has_trial_api_token?: boolean;
  trial_api_token_masked?: string;
}

export interface WebhookSettingsData {
  enabled: boolean;
  public_webhook_url: string;
  has_secret?: boolean;
  secret_masked?: string;
  events: Record<string, boolean>;
  templates: Record<string, string>;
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
    // Fall through; request will proceed and surface any server error.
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

export function formatHubBytes(bytes?: number): string {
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

export function formatHubUptime(seconds?: number): string {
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
