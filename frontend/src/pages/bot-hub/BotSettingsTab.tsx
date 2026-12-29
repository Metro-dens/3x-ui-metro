import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Divider,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  ApiOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  SyncOutlined,
} from '@ant-design/icons';

import { useAllSettings } from '@/api/queries/useAllSettings';
import {
  botHubFetch,
  type BotCatalogData,
  type CatalogPlanItem,
  type WebhookSettingsData,
  type XuiPanelSettingsData,
  type XuiTestResponse,
} from './botHubApi';

interface BotSettingsTabProps {
  onConnectionSaved?: () => void;
}

const WEBHOOK_EVENT_META = [
  {
    key: 'client.expiring_soon',
    label: 'Expiring Soon',
    hint: "Triggered before a client's expiry window",
  },
  {
    key: 'client.expired',
    label: 'Expired',
    hint: 'Triggered when a client reaches expiration',
  },
  {
    key: 'client.traffic_warning',
    label: 'Traffic Warning',
    hint: 'Triggered when usage crosses warning %',
  },
  {
    key: 'client.depleted',
    label: 'Traffic Depleted',
    hint: 'Triggered when data quota hits 0 GB',
  },
];

const WEBHOOK_TOKENS = [
  '{email}',
  '{remaining_gb}',
  '{remaining_hours}',
  '{expiry_date}',
  '{threshold}',
];

const DEFAULT_EVENTS: Record<string, boolean> = {
  'client.expiring_soon': true,
  'client.expired': true,
  'client.traffic_warning': true,
  'client.depleted': true,
};

function strVal(obj: Record<string, unknown>, key: string, fallback = ''): string {
  const v = obj[key];
  return v == null ? fallback : String(v);
}

export default function BotSettingsTab({ onConnectionSaved }: BotSettingsTabProps) {
  const { allSetting, fetched, savePayload } = useAllSettings();
  const [subTab, setSubTab] = useState<'bots' | 'xui' | 'catalog' | 'proxy'>('bots');

  const [hubUrlDraft, setHubUrlDraft] = useState<string | null>(null);
  const hubUrl = hubUrlDraft ?? allSetting.botHubURL ?? 'http://127.0.0.1:8090';
  const [hubSecret, setHubSecret] = useState('');

  const [tgCfg, setTgCfg] = useState<Record<string, unknown>>({});
  const [waCfg, setWaCfg] = useState<Record<string, unknown>>({});

  const [xuiCfg, setXuiCfg] = useState<XuiPanelSettingsData>({
    vip_panel_url: '',
    vip_public_host: '',
    trial_panel_url: '',
    trial_public_host: '',
  });
  const [vipTokenInput, setVipTokenInput] = useState('');
  const [trialTokenInput, setTrialTokenInput] = useState('');
  const [xuiTestResult, setXuiTestResult] = useState<XuiTestResponse | null>(null);

  const [webhookCfg, setWebhookCfg] = useState<WebhookSettingsData>({
    enabled: true,
    public_webhook_url: '',
    default_webhook_url: '',
    events: { ...DEFAULT_EVENTS },
    templates: {},
  });
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [generatedSecret, setGeneratedSecret] = useState('');

  const [catalog, setCatalog] = useState<BotCatalogData>({ networks: [], packages: {}, plans: [] });
  const [syncCatalogBoth, setSyncCatalogBoth] = useState(true);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const fetchHubSettings = useCallback(async () => {
    const [tgRes, waRes, catRes, xuiRes, whRes] = await Promise.all([
      botHubFetch<{ config?: Record<string, unknown> }>('/bots/telegram/config'),
      botHubFetch<{ config?: Record<string, unknown> }>('/bots/whatsapp/config'),
      botHubFetch<{ catalog?: BotCatalogData }>('/bots/whatsapp/catalog'),
      botHubFetch<{ xui?: XuiPanelSettingsData }>('/xui/settings'),
      botHubFetch<{ settings?: WebhookSettingsData }>('/webhooks/settings'),
    ]);
    return { tgRes, waRes, catRes, xuiRes, whRes };
  }, []);

  const applyHubSettings = useCallback((data: Awaited<ReturnType<typeof fetchHubSettings>>) => {
    setTgCfg(data.tgRes.config ?? {});
    setWaCfg(data.waRes.config ?? {});
    setCatalog(data.catRes.catalog ?? { networks: [], packages: {}, plans: [] });
    if (data.xuiRes.xui) {
      setXuiCfg(data.xuiRes.xui);
    }
    if (data.whRes.settings) {
      const s = data.whRes.settings;
      setWebhookCfg({
        ...s,
        events: { ...DEFAULT_EVENTS, ...(s.events || {}) },
        templates: s.templates || {},
      });
    }
  }, []);

  const loadHubSettings = useCallback(async () => {
    setLoading(true);
    try {
      applyHubSettings(await fetchHubSettings());
    } catch {
      // Keep Proxy Link tab accessible even if Bot Hub backend is not yet linked.
    } finally {
      setLoading(false);
    }
  }, [applyHubSettings, fetchHubSettings]);

  useEffect(() => {
    let active = true;
    void fetchHubSettings()
      .then((data) => {
        if (active) applyHubSettings(data);
      })
      .catch(() => {
        // Keep Proxy Link tab accessible even if Bot Hub backend is not yet linked.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyHubSettings, fetchHubSettings]);

  const copyText = (value: string, label: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    void message.success(`Copied ${label}`);
  };

  const saveBotConfig = async (bot: 'telegram' | 'whatsapp') => {
    setBusy(`save-${bot}`);
    try {
      const payload: Record<string, unknown> = bot === 'telegram' ? { ...tgCfg } : { ...waCfg };
      if (bot === 'telegram' && typeof payload.admin_ids === 'string') {
        payload.admin_ids = payload.admin_ids
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => !Number.isNaN(n) && n > 0);
      }
      if (bot === 'whatsapp') {
        if (typeof payload.ignored_numbers === 'string') {
          payload.ignored_numbers = payload.ignored_numbers
            .split(',')
            .map((s) => s.replace(/\D+/g, '').trim())
            .filter(Boolean);
        }
        if (payload.owner_inactive_minutes !== undefined) {
          payload.owner_inactive_minutes = Math.max(1, Number(payload.owner_inactive_minutes) || 5);
        }
      }
      const res = await botHubFetch<{ config?: Record<string, unknown> }>(`/bots/${bot}/config`, {
        method: 'PUT',
        body: JSON.stringify({ updates: payload }),
      });
      if (res.config) {
        if (bot === 'telegram') setTgCfg(res.config);
        else setWaCfg(res.config);
      }
      void message.success(`Saved ${bot === 'telegram' ? 'Telegram' : 'WhatsApp'} settings!`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const syncSharedPayments = async () => {
    setBusy('sync-pay');
    try {
      const res = await botHubFetch<{
        telegram?: Record<string, unknown>;
        whatsapp?: Record<string, unknown>;
      }>('/bots/sync-shared-settings', {
        method: 'POST',
        body: JSON.stringify({
          bank_details: tgCfg.bank_details ?? waCfg.bank_details,
          ezcash_details: tgCfg.ezcash_details ?? waCfg.ezcash_details,
          proof_channel: tgCfg.proof_channel ?? waCfg.proof_channel,
          main_channel: tgCfg.main_channel ?? waCfg.main_channel,
        }),
      });
      if (res.telegram) setTgCfg(res.telegram);
      if (res.whatsapp) setWaCfg(res.whatsapp);
      void message.success('Synced Bank, EzCash & Channel links across BOTH bots!');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy('');
    }
  };

  const syncXuiToBoth = async () => {
    setBusy('sync-xui');
    try {
      const payload: Record<string, string> = {
        vip_panel_url: xuiCfg.vip_panel_url || '',
        trial_panel_url: xuiCfg.trial_panel_url || '',
        vip_public_host: xuiCfg.vip_public_host || '',
        trial_public_host: xuiCfg.trial_public_host || '',
      };
      if (vipTokenInput.trim()) payload.vip_api_token = vipTokenInput.trim();
      if (trialTokenInput.trim()) payload.trial_api_token = trialTokenInput.trim();

      const res = await botHubFetch<{
        telegram?: Record<string, unknown>;
        whatsapp?: Record<string, unknown>;
        xui?: XuiPanelSettingsData;
      }>('/bots/sync-shared-settings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.telegram) setTgCfg(res.telegram);
      if (res.whatsapp) setWaCfg(res.whatsapp);
      if (res.xui) setXuiCfg(res.xui);
      setVipTokenInput('');
      setTrialTokenInput('');
      void message.success('Synced 3x-ui Panel URLs, Tokens & Hosts to BOTH bots!');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy('');
    }
  };

  const testXuiConnection = async () => {
    setBusy('test-xui');
    setXuiTestResult(null);
    try {
      const payload: Record<string, string | undefined> = {
        target: 'both',
        vip_panel_url: xuiCfg.vip_panel_url || undefined,
        trial_panel_url: xuiCfg.trial_panel_url || undefined,
      };
      if (vipTokenInput.trim()) payload.vip_api_token = vipTokenInput.trim();
      if (trialTokenInput.trim()) payload.trial_api_token = trialTokenInput.trim();

      const res = await botHubFetch<XuiTestResponse>('/xui/test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setXuiTestResult(res);
      if (res.ok) void message.success('3x-ui API connection verified!');
      else void message.warning('One or more 3x-ui panel checks failed — see details below.');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setBusy('');
    }
  };

  const saveWebhooks = async (regenerate = false) => {
    setBusy(regenerate ? 'wh-regen' : 'wh-save');
    try {
      const payload: Record<string, unknown> = {
        enabled: Boolean(webhookCfg.enabled),
        public_webhook_url: webhookCfg.public_webhook_url || '',
        events: webhookCfg.events,
        templates: webhookCfg.templates,
        regenerate_secret: regenerate,
      };
      if (!regenerate && webhookSecretInput.trim()) {
        payload.secret = webhookSecretInput.trim();
      }
      const res = await botHubFetch<{ settings?: WebhookSettingsData }>('/webhooks/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.settings) {
        const s = res.settings;
        setWebhookCfg({
          ...s,
          events: { ...DEFAULT_EVENTS, ...(s.events || {}) },
          templates: s.templates || {},
        });
        if (s.generated_secret) setGeneratedSecret(s.generated_secret);
        else if (!regenerate) setGeneratedSecret('');
      }
      setWebhookSecretInput('');
      void message.success(
        regenerate ? 'Generated new HMAC webhook secret!' : 'Saved Lifecycle Webhook settings!',
      );
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const pushWebhooksToXui = async () => {
    setBusy('wh-push');
    try {
      const effectiveUrl =
        (webhookCfg.public_webhook_url || '').trim() || webhookCfg.default_webhook_url || '';
      const res = await botHubFetch<{
        ok?: boolean;
        webhook_url?: string;
        results?: { vip?: { error?: string } };
      }>('/webhooks/sync-to-xui', {
        method: 'POST',
        body: JSON.stringify({ webhook_url: effectiveUrl || undefined, target: 'vip' }),
      });
      if (res.ok) {
        void message.success(`Pushed webhook URL & HMAC secret to 3x-ui (${res.webhook_url})!`);
      } else {
        void message.error(res.results?.vip?.error || 'Failed to sync webhook settings to 3x-ui');
      }
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Push failed');
    } finally {
      setBusy('');
    }
  };

  const updatePlan = (idx: number, field: keyof CatalogPlanItem, val: string | number) => {
    setCatalog((prev) => {
      const plans = [...(prev.plans || [])];
      plans[idx] = { ...plans[idx], [field]: val };
      return { ...prev, plans };
    });
  };

  const addPlan = () => {
    setCatalog((prev) => ({
      ...prev,
      plans: [
        ...(prev.plans || []),
        {
          key: `p_${Date.now().toString().slice(-4)}`,
          label: 'New Plan • Rs. 500',
          gb: 100,
          days: 30,
          price: '500.00',
        },
      ],
    }));
  };

  const removePlan = (idx: number) => {
    setCatalog((prev) => ({
      ...prev,
      plans: (prev.plans || []).filter((_, i) => i !== idx),
    }));
  };

  const saveCatalog = async () => {
    setBusy('save-cat');
    try {
      const normalized: BotCatalogData = {
        ...catalog,
        plans: (catalog.plans || []).map((p) => ({
          ...p,
          gb: Number(p.gb) || 0,
          days: Number(p.days) || 30,
          price: String(p.price || '0.00'),
        })),
      };
      await botHubFetch('/bots/whatsapp/catalog', {
        method: 'PUT',
        body: JSON.stringify({ catalog: normalized, sync_both: syncCatalogBoth }),
      });
      void message.success(
        syncCatalogBoth
          ? 'Saved VIP Plans & Packages to BOTH Telegram & WhatsApp!'
          : 'Saved Catalog to WhatsApp Bot!',
      );
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Catalog save failed');
    } finally {
      setBusy('');
    }
  };

  const saveProxyConnection = async () => {
    if (!fetched) {
      void message.error('Panel settings not loaded yet');
      return;
    }
    setBusy('save-proxy');
    try {
      const res = await savePayload({
        ...allSetting,
        botHubURL: hubUrl.trim(),
        botHubSecret: hubSecret.trim(),
      });
      if (!res?.success) {
        throw new Error(res?.msg || 'Failed to save Bot Hub proxy settings');
      }
      setHubUrlDraft(null);
      setHubSecret('');
      void message.success('Bot Hub proxy connection saved');
      onConnectionSaved?.();
      await loadHubSettings();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const tgAdminIdsStr = Array.isArray(tgCfg.admin_ids)
    ? tgCfg.admin_ids.join(', ')
    : strVal(tgCfg, 'admin_ids');

  const effectiveWebhookUrl =
    (webhookCfg.public_webhook_url || '').trim() ||
    webhookCfg.default_webhook_url ||
    'http://127.0.0.1:8090/api/webhooks/xui';

  const planColumns: TableColumnsType<CatalogPlanItem> = [
    {
      title: 'Key',
      dataIndex: 'key',
      key: 'key',
      width: 110,
      render: (val: string, _, idx) => (
        <Input
          aria-label={`Plan ${idx + 1} key`}
          size="small"
          value={val}
          onChange={(e) => updatePlan(idx, 'key', e.target.value)}
        />
      ),
    },
    {
      title: 'Display Label',
      dataIndex: 'label',
      key: 'label',
      render: (val: string, _, idx) => (
        <Input
          aria-label={`Plan ${idx + 1} label`}
          size="small"
          value={val}
          onChange={(e) => updatePlan(idx, 'label', e.target.value)}
        />
      ),
    },
    {
      title: 'GB (0 = Unlimited)',
      dataIndex: 'gb',
      key: 'gb',
      width: 120,
      render: (val: number, _, idx) => (
        <Input
          aria-label={`Plan ${idx + 1} GB`}
          size="small"
          type="number"
          value={val}
          onChange={(e) => updatePlan(idx, 'gb', Number(e.target.value))}
        />
      ),
    },
    {
      title: 'Days',
      dataIndex: 'days',
      key: 'days',
      width: 95,
      render: (val: number, _, idx) => (
        <Input
          aria-label={`Plan ${idx + 1} days`}
          size="small"
          type="number"
          value={val}
          onChange={(e) => updatePlan(idx, 'days', Number(e.target.value))}
        />
      ),
    },
    {
      title: 'Price (Rs.)',
      dataIndex: 'price',
      key: 'price',
      width: 120,
      render: (val: string, _, idx) => (
        <Input
          aria-label={`Plan ${idx + 1} price`}
          size="small"
          value={val}
          onChange={(e) => updatePlan(idx, 'price', e.target.value)}
        />
      ),
    },
    {
      title: '',
      key: 'remove',
      width: 56,
      render: (_, row, idx) => (
        <Popconfirm title={`Delete plan ${row.key}?`} onConfirm={() => removePlan(idx)}>
          <Button
            size="small"
            danger
            aria-label={`Delete plan ${row.key}`}
            icon={<DeleteOutlined aria-hidden />}
          />
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
        <Segmented
          value={subTab}
          onChange={(v) => setSubTab(v as 'bots' | 'xui' | 'catalog' | 'proxy')}
          options={[
            { label: 'Bot Configs', value: 'bots' },
            { label: '3x-ui & Webhooks', value: 'xui' },
            { label: 'VIP Plans & Packages', value: 'catalog' },
            { label: 'Proxy Connection', value: 'proxy' },
          ]}
        />
        <Button
          size="small"
          icon={<ReloadOutlined aria-hidden />}
          loading={loading}
          onClick={() => void loadHubSettings()}
        >
          Reload
        </Button>
      </Space>

      {subTab === 'bots' && (
        <Space direction="vertical" style={{ width: '100%' }} size={16}>
          <Card size="small">
            <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
              <div>
                <Typography.Text strong>
                  1-Click Sync Shared Payment &amp; Channel Details
                </Typography.Text>
                <div>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Copy Bank Details, EzCash Details, Proof Channel, and Main Channel from Telegram
                    config to WhatsApp config simultaneously.
                  </Typography.Text>
                </div>
              </div>
              <Button
                type="primary"
                icon={<SyncOutlined aria-hidden />}
                loading={busy === 'sync-pay'}
                onClick={() => void syncSharedPayments()}
              >
                Sync Both Bots
              </Button>
            </Space>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} xl={12}>
              <Card
                size="small"
                title={
                  <Space>
                    <Tag color="blue">Telegram</Tag> Bot Settings
                  </Space>
                }
                extra={
                  <Button
                    size="small"
                    type="primary"
                    icon={<SaveOutlined aria-hidden />}
                    loading={busy === 'save-telegram'}
                    onClick={() => void saveBotConfig('telegram')}
                  >
                    Save Telegram
                  </Button>
                }
              >
                <Space direction="vertical" style={{ width: '100%' }} size={10}>
                  <div>
                    <Typography.Text type="secondary">Bot Display Name</Typography.Text>
                    <Input
                      aria-label="Telegram Bot Display Name"
                      value={strVal(tgCfg, 'bot_name')}
                      onChange={(e) => setTgCfg({ ...tgCfg, bot_name: e.target.value })}
                    />
                  </div>
                  <div>
                    <Typography.Text type="secondary">
                      Telegram Bot Token (@BotFather)
                    </Typography.Text>
                    <Input.Password
                      aria-label="Telegram Bot Token"
                      value={strVal(tgCfg, 'bot_token')}
                      onChange={(e) => setTgCfg({ ...tgCfg, bot_token: e.target.value })}
                    />
                  </div>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Admin Telegram IDs</Typography.Text>
                      <Input
                        aria-label="Admin Telegram IDs"
                        value={tgAdminIdsStr}
                        onChange={(e) => setTgCfg({ ...tgCfg, admin_ids: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Bot Username (without @)</Typography.Text>
                      <Input
                        aria-label="Telegram Bot Username"
                        value={strVal(tgCfg, 'bot_username', 'Metrodens_bot')}
                        onChange={(e) => setTgCfg({ ...tgCfg, bot_username: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Admin Support URL</Typography.Text>
                      <Input
                        aria-label="Telegram Admin Support URL"
                        value={strVal(tgCfg, 'admin_username')}
                        onChange={(e) => setTgCfg({ ...tgCfg, admin_username: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Setup Guide URL</Typography.Text>
                      <Input
                        aria-label="Telegram Setup Guide URL"
                        value={strVal(tgCfg, 'setup_guide_url')}
                        onChange={(e) => setTgCfg({ ...tgCfg, setup_guide_url: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Main Channel (@handle)</Typography.Text>
                      <Input
                        aria-label="Telegram Main Channel"
                        value={strVal(tgCfg, 'main_channel', '@METRODENSVPN')}
                        onChange={(e) => setTgCfg({ ...tgCfg, main_channel: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Proof Channel (@handle)</Typography.Text>
                      <Input
                        aria-label="Telegram Proof Channel"
                        value={strVal(tgCfg, 'proof_channel', '@MetroVpnPaidProof')}
                        onChange={(e) => setTgCfg({ ...tgCfg, proof_channel: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <div>
                    <Typography.Text type="secondary">Bank Transfer Details</Typography.Text>
                    <Input.TextArea
                      aria-label="Telegram Bank Transfer Details"
                      rows={3}
                      value={strVal(tgCfg, 'bank_details')}
                      onChange={(e) => setTgCfg({ ...tgCfg, bank_details: e.target.value })}
                    />
                  </div>
                  <div>
                    <Typography.Text type="secondary">EzCash / Reload Details</Typography.Text>
                    <Input.TextArea
                      aria-label="Telegram EzCash Details"
                      rows={2}
                      value={strVal(tgCfg, 'ezcash_details')}
                      onChange={(e) => setTgCfg({ ...tgCfg, ezcash_details: e.target.value })}
                    />
                  </div>
                </Space>
              </Card>
            </Col>

            <Col xs={24} xl={12}>
              <Card
                size="small"
                title={
                  <Space>
                    <Tag color="green">WhatsApp</Tag> Bot Settings
                  </Space>
                }
                extra={
                  <Button
                    size="small"
                    type="primary"
                    icon={<SaveOutlined aria-hidden />}
                    loading={busy === 'save-whatsapp'}
                    onClick={() => void saveBotConfig('whatsapp')}
                  >
                    Save WhatsApp
                  </Button>
                }
              >
                <Space direction="vertical" style={{ width: '100%' }} size={10}>
                  <div>
                    <Typography.Text type="secondary">Bot Display Name</Typography.Text>
                    <Input
                      aria-label="WhatsApp Bot Display Name"
                      value={strVal(waCfg, 'bot_name')}
                      onChange={(e) => setWaCfg({ ...waCfg, bot_name: e.target.value })}
                    />
                  </div>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Bot Phone Number</Typography.Text>
                      <Input
                        aria-label="WhatsApp Bot Phone Number"
                        value={strVal(waCfg, 'bot_number')}
                        onChange={(e) => setWaCfg({ ...waCfg, bot_number: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Admin WhatsApp JID</Typography.Text>
                      <Input
                        aria-label="Admin WhatsApp JID"
                        value={strVal(waCfg, 'admin_number')}
                        onChange={(e) => setWaCfg({ ...waCfg, admin_number: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Admin WhatsApp LID</Typography.Text>
                      <Input
                        aria-label="Admin WhatsApp LID"
                        value={strVal(waCfg, 'admin_lid')}
                        onChange={(e) => setWaCfg({ ...waCfg, admin_lid: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Admin Telegram Link</Typography.Text>
                      <Input
                        aria-label="WhatsApp Admin Telegram Link"
                        value={strVal(waCfg, 'admin_telegram')}
                        onChange={(e) => setWaCfg({ ...waCfg, admin_telegram: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid var(--bh-card-border)',
                      background: 'var(--bh-list-bg)',
                    }}
                  >
                    <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                      Inactive / Offline Forwarding &amp; Takeover Controls
                    </Typography.Text>
                    <Space direction="vertical" style={{ width: '100%' }} size={10}>
                      <Row gutter={12}>
                        <Col span={12}>
                          <Typography.Text type="secondary">
                            Alert Admin Phone (Offline Forward)
                          </Typography.Text>
                          <Input
                            aria-label="Alert Admin Phone"
                            placeholder="94777948231"
                            value={strVal(waCfg, 'alert_admin_number') || '94777948231'}
                            onChange={(e) =>
                              setWaCfg({ ...waCfg, alert_admin_number: e.target.value })
                            }
                          />
                        </Col>
                        <Col span={12}>
                          <Typography.Text type="secondary">
                            Owner Inactivity Timeout (Minutes)
                          </Typography.Text>
                          <Input
                            aria-label="Owner Inactivity Timeout"
                            type="number"
                            min={1}
                            max={1440}
                            value={String(waCfg.owner_inactive_minutes ?? 5)}
                            onChange={(e) =>
                              setWaCfg({
                                ...waCfg,
                                owner_inactive_minutes: Number(e.target.value) || 5,
                              })
                            }
                          />
                        </Col>
                      </Row>
                      <div>
                        <Typography.Text type="secondary">
                          Ignored Numbers (comma-separated — bot stays silent)
                        </Typography.Text>
                        <Input
                          aria-label="WhatsApp Ignored Numbers"
                          placeholder="94784262187"
                          value={
                            Array.isArray(waCfg.ignored_numbers)
                              ? (waCfg.ignored_numbers as string[]).join(', ')
                              : strVal(waCfg, 'ignored_numbers')
                          }
                          onChange={(e) => setWaCfg({ ...waCfg, ignored_numbers: e.target.value })}
                        />
                      </div>
                      <Space wrap size={16}>
                        <Space size={6}>
                          <Switch
                            size="small"
                            aria-label="Forward customer messages when inactive or offline"
                            checked={waCfg.offline_forward_enabled !== false}
                            onChange={(checked) =>
                              setWaCfg({ ...waCfg, offline_forward_enabled: checked })
                            }
                          />
                          <Typography.Text style={{ fontSize: 12.5 }}>
                            Forward customer messages when inactive/offline
                          </Typography.Text>
                        </Space>
                        <Space size={6}>
                          <Switch
                            size="small"
                            aria-label="Require Channel Follow Gate"
                            checked={Boolean(waCfg.channel_gate_enabled)}
                            onChange={(checked) =>
                              setWaCfg({ ...waCfg, channel_gate_enabled: checked })
                            }
                          />
                          <Typography.Text style={{ fontSize: 12.5 }}>
                            Require Channel Follow Gate
                          </Typography.Text>
                        </Space>
                      </Space>
                    </Space>
                  </div>
                  <div>
                    <Typography.Text type="secondary">WhatsApp Follow Channel URL</Typography.Text>
                    <Input
                      aria-label="WhatsApp Follow Channel URL"
                      value={strVal(waCfg, 'wa_channel_url')}
                      onChange={(e) => setWaCfg({ ...waCfg, wa_channel_url: e.target.value })}
                    />
                  </div>
                  <Row gutter={12}>
                    <Col span={12}>
                      <Typography.Text type="secondary">Proof Channel URL</Typography.Text>
                      <Input
                        aria-label="WhatsApp Proof Channel URL"
                        value={strVal(waCfg, 'proof_channel')}
                        onChange={(e) => setWaCfg({ ...waCfg, proof_channel: e.target.value })}
                      />
                    </Col>
                    <Col span={12}>
                      <Typography.Text type="secondary">Main Channel URL</Typography.Text>
                      <Input
                        aria-label="WhatsApp Main Channel URL"
                        value={strVal(waCfg, 'main_channel')}
                        onChange={(e) => setWaCfg({ ...waCfg, main_channel: e.target.value })}
                      />
                    </Col>
                  </Row>
                  <div>
                    <Typography.Text type="secondary">Bank Transfer Details</Typography.Text>
                    <Input.TextArea
                      aria-label="WhatsApp Bank Transfer Details"
                      rows={3}
                      value={strVal(waCfg, 'bank_details')}
                      onChange={(e) => setWaCfg({ ...waCfg, bank_details: e.target.value })}
                    />
                  </div>
                  <div>
                    <Typography.Text type="secondary">EzCash / Reload Details</Typography.Text>
                    <Input.TextArea
                      aria-label="WhatsApp EzCash Details"
                      rows={2}
                      value={strVal(waCfg, 'ezcash_details')}
                      onChange={(e) => setWaCfg({ ...waCfg, ezcash_details: e.target.value })}
                    />
                  </div>
                </Space>
              </Card>
            </Col>
          </Row>
        </Space>
      )}

      {subTab === 'xui' && (
        <Space direction="vertical" style={{ width: '100%' }} size={16}>
          <Card
            title="3x-ui Bearer API & Shared Sync"
            size="small"
            extra={
              <Space>
                <Button
                  size="small"
                  icon={<ApiOutlined aria-hidden />}
                  loading={busy === 'test-xui'}
                  onClick={() => void testXuiConnection()}
                >
                  Test Connection
                </Button>
                <Button
                  size="small"
                  type="primary"
                  icon={<SyncOutlined aria-hidden />}
                  loading={busy === 'sync-xui'}
                  onClick={() => void syncXuiToBoth()}
                >
                  Sync to Both Bots
                </Button>
              </Space>
            }
          >
            <Row gutter={[16, 16]}>
              <Col xs={24} lg={12}>
                <Card
                  size="small"
                  type="inner"
                  title="VIP 3x-ui Panel"
                  extra={
                    xuiCfg.has_vip_api_token ? (
                      <Tag color="green">Token Saved ({xuiCfg.vip_api_token_masked || 'set'})</Tag>
                    ) : (
                      <Tag color="gold">Token Not Set</Tag>
                    )
                  }
                >
                  <Space direction="vertical" style={{ width: '100%' }} size={10}>
                    <div>
                      <Typography.Text type="secondary">VIP Panel URL</Typography.Text>
                      <Input
                        aria-label="VIP Panel URL"
                        value={xuiCfg.vip_panel_url || ''}
                        onChange={(e) => setXuiCfg({ ...xuiCfg, vip_panel_url: e.target.value })}
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary">
                        VIP Bearer API Token (leave blank to keep saved)
                      </Typography.Text>
                      <Input.Password
                        aria-label="VIP API Token"
                        value={vipTokenInput}
                        onChange={(e) => setVipTokenInput(e.target.value)}
                        placeholder="Leave blank to keep existing token"
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary">VIP Public Host</Typography.Text>
                      <Input
                        aria-label="VIP Public Host"
                        value={xuiCfg.vip_public_host || ''}
                        onChange={(e) => setXuiCfg({ ...xuiCfg, vip_public_host: e.target.value })}
                      />
                    </div>
                  </Space>
                </Card>
              </Col>

              <Col xs={24} lg={12}>
                <Card
                  size="small"
                  type="inner"
                  title="Trial 3x-ui Panel"
                  extra={
                    xuiCfg.has_trial_api_token ? (
                      <Tag color="green">
                        Token Saved ({xuiCfg.trial_api_token_masked || 'set'})
                      </Tag>
                    ) : (
                      <Tag>Optional / Not Set</Tag>
                    )
                  }
                >
                  <Space direction="vertical" style={{ width: '100%' }} size={10}>
                    <div>
                      <Typography.Text type="secondary">Trial Panel URL</Typography.Text>
                      <Input
                        aria-label="Trial Panel URL"
                        value={xuiCfg.trial_panel_url || ''}
                        onChange={(e) => setXuiCfg({ ...xuiCfg, trial_panel_url: e.target.value })}
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary">
                        Trial Bearer API Token (leave blank to keep saved)
                      </Typography.Text>
                      <Input.Password
                        aria-label="Trial API Token"
                        value={trialTokenInput}
                        onChange={(e) => setTrialTokenInput(e.target.value)}
                        placeholder="Leave blank to keep existing token"
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary">Trial Public Host</Typography.Text>
                      <Input
                        aria-label="Trial Public Host"
                        value={xuiCfg.trial_public_host || ''}
                        onChange={(e) =>
                          setXuiCfg({ ...xuiCfg, trial_public_host: e.target.value })
                        }
                      />
                    </div>
                  </Space>
                </Card>
              </Col>
            </Row>

            {xuiTestResult && (
              <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
                {(['vip', 'trial'] as const).map((role) => {
                  const item = xuiTestResult[role];
                  if (!item) return null;
                  return (
                    <Col xs={24} md={12} key={role}>
                      <Alert
                        type={item.ok ? 'success' : 'error'}
                        showIcon
                        message={`${role.toUpperCase()} Panel — ${item.ok ? 'Connected' : 'Failed'}`}
                        description={
                          item.ok
                            ? `${item.inbounds_count ?? 0} inbounds · ${item.latency_ms ?? 0} ms`
                            : item.error || 'Connection failed'
                        }
                      />
                    </Col>
                  );
                })}
              </Row>
            )}
          </Card>

          <Card
            title="Lifecycle Webhook Reminders"
            size="small"
            extra={
              <Space>
                <Button
                  size="small"
                  icon={<CloudUploadOutlined aria-hidden />}
                  loading={busy === 'wh-push'}
                  onClick={() => void pushWebhooksToXui()}
                >
                  Push to 3x-ui
                </Button>
                <Button
                  size="small"
                  type="primary"
                  icon={<SaveOutlined aria-hidden />}
                  loading={busy === 'wh-save'}
                  onClick={() => void saveWebhooks(false)}
                >
                  Save Webhook Settings
                </Button>
              </Space>
            }
          >
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Space>
                <Switch
                  aria-label="Enable automatic lifecycle reminder dispatching"
                  checked={Boolean(webhookCfg.enabled)}
                  onChange={(v) => setWebhookCfg({ ...webhookCfg, enabled: v })}
                />
                <span>Enable automatic lifecycle reminder dispatching</span>
              </Space>

              <Row gutter={[12, 12]}>
                <Col xs={24} md={12}>
                  <Typography.Text type="secondary">Webhook Receiver URL</Typography.Text>
                  <Space.Compact style={{ width: '100%' }}>
                    <Input
                      aria-label="Webhook Receiver URL"
                      value={webhookCfg.public_webhook_url || ''}
                      placeholder={
                        webhookCfg.default_webhook_url || 'http://127.0.0.1:8090/api/webhooks/xui'
                      }
                      onChange={(e) =>
                        setWebhookCfg({ ...webhookCfg, public_webhook_url: e.target.value })
                      }
                    />
                    <Button
                      aria-label="Copy webhook URL"
                      icon={<CopyOutlined aria-hidden />}
                      onClick={() => copyText(effectiveWebhookUrl, 'Webhook URL')}
                    />
                  </Space.Compact>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Effective URL: {effectiveWebhookUrl}
                  </Typography.Text>
                </Col>

                <Col xs={24} md={12}>
                  <Typography.Text type="secondary">
                    HMAC-SHA256 Secret{' '}
                    {webhookCfg.has_secret ? `(${webhookCfg.secret_masked || 'set'})` : '(not set)'}
                  </Typography.Text>
                  <Space.Compact style={{ width: '100%' }}>
                    <Input.Password
                      aria-label="Webhook HMAC Secret"
                      value={webhookSecretInput}
                      onChange={(e) => setWebhookSecretInput(e.target.value)}
                      placeholder="Leave empty to keep saved secret"
                    />
                    <Button
                      icon={<ReloadOutlined aria-hidden />}
                      loading={busy === 'wh-regen'}
                      onClick={() => void saveWebhooks(true)}
                    >
                      Rotate
                    </Button>
                  </Space.Compact>
                  {generatedSecret && (
                    <Space style={{ marginTop: 6 }} wrap>
                      <Tag color="green">New Secret: {generatedSecret}</Tag>
                      <Button
                        size="small"
                        icon={<CopyOutlined aria-hidden />}
                        onClick={() => copyText(generatedSecret, 'HMAC Secret')}
                      >
                        Copy
                      </Button>
                    </Space>
                  )}
                </Col>
              </Row>

              <Space wrap size={4}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Available tokens:
                </Typography.Text>
                {WEBHOOK_TOKENS.map((tok) => (
                  <Tag key={tok}>{tok}</Tag>
                ))}
              </Space>

              <Divider style={{ margin: '4px 0' }} />

              <Row gutter={[12, 12]}>
                {WEBHOOK_EVENT_META.map(({ key, label, hint }) => (
                  <Col xs={24} lg={12} key={key}>
                    <Card
                      size="small"
                      type="inner"
                      title={
                        <Space>
                          <Switch
                            aria-label={`Enable ${label}`}
                            size="small"
                            checked={Boolean(webhookCfg.events?.[key])}
                            onChange={(checked) =>
                              setWebhookCfg((prev) => ({
                                ...prev,
                                events: { ...prev.events, [key]: checked },
                              }))
                            }
                          />
                          <span>{label}</span>
                          <Tag>{key}</Tag>
                        </Space>
                      }
                    >
                      <Typography.Text
                        type="secondary"
                        style={{ fontSize: 12, display: 'block', marginBottom: 6 }}
                      >
                        {hint}
                      </Typography.Text>
                      <Input.TextArea
                        aria-label={`Template for ${label}`}
                        rows={4}
                        value={webhookCfg.templates?.[key] ?? ''}
                        onChange={(e) =>
                          setWebhookCfg((prev) => ({
                            ...prev,
                            templates: { ...prev.templates, [key]: e.target.value },
                          }))
                        }
                      />
                    </Card>
                  </Col>
                ))}
              </Row>
            </Space>
          </Card>
        </Space>
      )}

      {subTab === 'catalog' && (
        <Card
          title="VIP Pricing Plans"
          size="small"
          extra={
            <Space wrap>
              <Checkbox
                checked={syncCatalogBoth}
                onChange={(e) => setSyncCatalogBoth(e.target.checked)}
              >
                Sync to both bots
              </Checkbox>
              <Button size="small" icon={<PlusOutlined aria-hidden />} onClick={addPlan}>
                Add Plan
              </Button>
              <Button
                size="small"
                type="primary"
                icon={<SaveOutlined aria-hidden />}
                loading={busy === 'save-cat'}
                onClick={() => void saveCatalog()}
              >
                Save Plans
              </Button>
            </Space>
          }
        >
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 10 }}>
            Set GB = 0 for Unlimited data plans. Changes apply to Telegram &amp; WhatsApp purchase
            menus immediately.
          </Typography.Text>
          <Table<CatalogPlanItem>
            rowKey={(r, i) => `${r.key || 'plan'}-${i}`}
            columns={planColumns}
            dataSource={catalog.plans || []}
            size="small"
            pagination={false}
            scroll={{ x: 640 }}
          />
        </Card>
      )}

      {subTab === 'proxy' && (
        <Card title="Bot Hub Loopback Proxy Connection (3x-ui -> MetroVpnAdminPanel)" size="small">
          <Row gutter={[12, 12]}>
            <Col xs={24} md={12}>
              <Typography.Text type="secondary">Bot Hub Backend URL</Typography.Text>
              <Input
                aria-label="Bot Hub Backend URL"
                value={hubUrl}
                onChange={(e) => setHubUrlDraft(e.target.value)}
                placeholder="http://127.0.0.1:8090"
              />
            </Col>
            <Col xs={24} md={12}>
              <Typography.Text type="secondary">
                X-BotHub-Secret{' '}
                {allSetting.hasBotHubSecret ? '(configured — leave blank to keep)' : '(not set)'}
              </Typography.Text>
              <Input.Password
                aria-label="X-BotHub-Secret"
                value={hubSecret}
                onChange={(e) => setHubSecret(e.target.value)}
                placeholder="Paste bothub_secret from /opt/metrodens-panel/data/panel_config.json"
              />
            </Col>
          </Row>
          <div style={{ marginTop: 12 }}>
            <Button
              type="primary"
              icon={<SaveOutlined aria-hidden />}
              loading={busy === 'save-proxy'}
              onClick={() => void saveProxyConnection()}
            >
              Save Proxy Connection
            </Button>
          </div>
        </Card>
      )}
    </Space>
  );
}
