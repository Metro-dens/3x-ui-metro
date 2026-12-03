import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Input,
  Row,
  Space,
  Switch,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CloudUploadOutlined,
  ReloadOutlined,
  SaveOutlined,
  SyncOutlined,
} from '@ant-design/icons';

import { useAllSettings } from '@/api/queries/useAllSettings';
import { botHubFetch, type WebhookSettingsData, type XuiPanelSettingsData } from './botHubApi';

interface BotSettingsTabProps {
  onConnectionSaved?: () => void;
}

const DEFAULT_EVENTS: Record<string, boolean> = {
  'client.expiring_soon': true,
  'client.expired': true,
  'client.traffic_warning': true,
  'client.depleted': true,
};

export default function BotSettingsTab({ onConnectionSaved }: BotSettingsTabProps) {
  const { allSetting, fetched, savePayload } = useAllSettings();
  const [hubUrlDraft, setHubUrlDraft] = useState<string | null>(null);
  const hubUrl = hubUrlDraft ?? allSetting.botHubURL ?? 'http://127.0.0.1:8090';
  const [hubSecret, setHubSecret] = useState('');
  const [savingHub, setSavingHub] = useState(false);

  const [xuiCfg, setXuiCfg] = useState<XuiPanelSettingsData>({
    vip_panel_url: '',
    vip_public_host: 'vpn.metrodens.site',
    trial_panel_url: '',
    trial_public_host: 'vpn.metrodens.site',
  });
  const [vipTokenInput, setVipTokenInput] = useState('');
  const [trialTokenInput, setTrialTokenInput] = useState('');
  const [xuiTestMsg, setXuiTestMsg] = useState<string>('');

  const [webhookCfg, setWebhookCfg] = useState<WebhookSettingsData>({
    enabled: true,
    public_webhook_url: 'http://127.0.0.1:8090/api/webhooks/xui',
    events: { ...DEFAULT_EVENTS },
    templates: {},
  });
  const [webhookSecretInput, setWebhookSecretInput] = useState('');

  const [sharedPay, setSharedPay] = useState({
    bank_details: '',
    ezcash_details: '',
    proof_channel: '',
    main_channel: '',
  });
  const [catalogJson, setCatalogJson] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const fetchHubSettings = useCallback(async () => {
    const [xuiRes, whRes, tgCfg, catRes] = await Promise.all([
      botHubFetch<XuiPanelSettingsData>('/xui/settings'),
      botHubFetch<WebhookSettingsData>('/webhooks/settings'),
      botHubFetch<{ config?: Record<string, unknown> }>('/bots/telegram/config'),
      botHubFetch<{ catalog?: unknown }>('/bots/telegram/catalog'),
    ]);
    return { xuiRes, whRes, tgCfg, catRes };
  }, []);

  const applyHubSettings = useCallback((data: Awaited<ReturnType<typeof fetchHubSettings>>) => {
    const { xuiRes, whRes, tgCfg, catRes } = data;
    setXuiCfg(xuiRes);
    setWebhookCfg({
      ...whRes,
      events: { ...DEFAULT_EVENTS, ...(whRes.events || {}) },
      templates: whRes.templates || {},
    });
    const cfgObj = tgCfg.config ?? {};
    setSharedPay({
      bank_details: String(cfgObj.bank_details ?? ''),
      ezcash_details: String(cfgObj.ezcash_details ?? ''),
      proof_channel: String(cfgObj.proof_channel ?? ''),
      main_channel: String(cfgObj.main_channel ?? ''),
    });
    setCatalogJson(JSON.stringify(catRes.catalog ?? {}, null, 2));
  }, []);

  const loadHubSettings = useCallback(async () => {
    setLoading(true);
    try {
      applyHubSettings(await fetchHubSettings());
    } catch {
      // Proxy connection card stays interactive even when Bot Hub backend is not yet linked.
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
        // Proxy connection card stays interactive even when Bot Hub backend is not yet linked.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyHubSettings, fetchHubSettings]);

  const saveProxyConnection = async () => {
    if (!fetched) {
      void message.error('Panel settings not loaded yet');
      return;
    }
    setSavingHub(true);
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
      setSavingHub(false);
    }
  };

  const syncXuiToBots = async () => {
    setBusy('sync-xui');
    try {
      const body: Record<string, string> = {
        vip_panel_url: xuiCfg.vip_panel_url,
        vip_public_host: xuiCfg.vip_public_host,
        trial_panel_url: xuiCfg.trial_panel_url,
        trial_public_host: xuiCfg.trial_public_host,
      };
      if (vipTokenInput.trim()) body.vip_api_token = vipTokenInput.trim();
      if (trialTokenInput.trim()) body.trial_api_token = trialTokenInput.trim();
      await botHubFetch('/bots/sync-shared-settings', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setVipTokenInput('');
      setTrialTokenInput('');
      void message.success('Synced 3x-ui API settings to both bots');
      await loadHubSettings();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy('');
    }
  };

  const testXui = async () => {
    setBusy('test-xui');
    try {
      const res = await botHubFetch<{
        vip?: { ok?: boolean; inbound_count?: number; error?: string };
        trial?: { ok?: boolean; inbound_count?: number; error?: string };
      }>('/xui/test', {
        method: 'POST',
        body: JSON.stringify({
          vip_panel_url: xuiCfg.vip_panel_url || undefined,
          vip_api_token: vipTokenInput.trim() || undefined,
          trial_panel_url: xuiCfg.trial_panel_url || undefined,
          trial_api_token: trialTokenInput.trim() || undefined,
        }),
      });
      const vipPart = res.vip?.ok
        ? `VIP OK (${res.vip.inbound_count ?? 0} inbounds)`
        : `VIP FAIL: ${res.vip?.error || 'error'}`;
      const trialPart = res.trial?.ok
        ? `Trial OK (${res.trial.inbound_count ?? 0} inbounds)`
        : `Trial FAIL: ${res.trial?.error || 'error'}`;
      setXuiTestMsg(`${vipPart} | ${trialPart}`);
    } catch (err) {
      setXuiTestMsg(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setBusy('');
    }
  };

  const saveWebhooks = async () => {
    setBusy('save-wh');
    try {
      const payload: Record<string, unknown> = {
        enabled: webhookCfg.enabled,
        public_webhook_url: webhookCfg.public_webhook_url,
        events: webhookCfg.events,
        templates: webhookCfg.templates,
      };
      if (webhookSecretInput.trim()) payload.secret = webhookSecretInput.trim();
      await botHubFetch('/webhooks/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setWebhookSecretInput('');
      void message.success('Webhook reminder settings saved');
      await loadHubSettings();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setBusy('');
    }
  };

  const pushWebhooksToXui = async () => {
    setBusy('push-wh');
    try {
      await botHubFetch('/webhooks/sync-to-xui', { method: 'POST', body: JSON.stringify({}) });
      void message.success('Pushed webhook URI & HMAC secret to 3x-ui-metro');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Push failed');
    } finally {
      setBusy('');
    }
  };

  const syncPayments = async () => {
    setBusy('sync-pay');
    try {
      await botHubFetch('/bots/sync-shared-settings', {
        method: 'POST',
        body: JSON.stringify(sharedPay),
      });
      void message.success('Synced payment & channel settings to both bots');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setBusy('');
    }
  };

  const saveCatalogToBoth = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(catalogJson);
    } catch {
      void message.error('Catalog JSON is invalid');
      return;
    }
    setBusy('save-cat');
    try {
      await Promise.all([
        botHubFetch('/bots/telegram/catalog', {
          method: 'PUT',
          body: JSON.stringify({ catalog: parsed }),
        }),
        botHubFetch('/bots/whatsapp/catalog', {
          method: 'PUT',
          body: JSON.stringify({ catalog: parsed }),
        }),
      ]);
      void message.success('Saved catalog.json to both Telegram & WhatsApp bots');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Catalog save failed');
    } finally {
      setBusy('');
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Card
        title="Bot Hub Loopback Proxy Connection (3x-ui -> MetroVpnAdminPanel)"
        size="small"
        extra={
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden />}
            loading={loading}
            onClick={() => void loadHubSettings()}
          >
            Reload
          </Button>
        }
      >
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
              {allSetting?.hasBotHubSecret ? '(configured — leave blank to keep)' : '(not set)'}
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
            loading={savingHub}
            onClick={() => void saveProxyConnection()}
          >
            Save Proxy Connection
          </Button>
        </div>
      </Card>

      <Card
        title="3x-ui Bearer API & Shared Bot Sync"
        size="small"
        extra={
          <Space>
            <Button
              size="small"
              icon={<ApiOutlined aria-hidden />}
              loading={busy === 'test-xui'}
              onClick={() => void testXui()}
            >
              Test Connection
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<SyncOutlined aria-hidden />}
              loading={busy === 'sync-xui'}
              onClick={() => void syncXuiToBots()}
            >
              Sync to Both Bots
            </Button>
          </Space>
        }
      >
        <Row gutter={[12, 12]}>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">VIP Panel URL</Typography.Text>
            <Input
              aria-label="VIP Panel URL"
              value={xuiCfg.vip_panel_url}
              onChange={(e) => setXuiCfg({ ...xuiCfg, vip_panel_url: e.target.value })}
            />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">VIP Public Host</Typography.Text>
            <Input
              aria-label="VIP Public Host"
              value={xuiCfg.vip_public_host}
              onChange={(e) => setXuiCfg({ ...xuiCfg, vip_public_host: e.target.value })}
            />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">
              VIP API Token{' '}
              {xuiCfg.has_vip_api_token ? `(${xuiCfg.vip_api_token_masked || 'set'})` : '(not set)'}
            </Typography.Text>
            <Input.Password
              aria-label="VIP API Token"
              value={vipTokenInput}
              onChange={(e) => setVipTokenInput(e.target.value)}
              placeholder="Leave blank to keep stored token"
            />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">Trial Panel URL</Typography.Text>
            <Input
              aria-label="Trial Panel URL"
              value={xuiCfg.trial_panel_url}
              onChange={(e) => setXuiCfg({ ...xuiCfg, trial_panel_url: e.target.value })}
            />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">Trial Public Host</Typography.Text>
            <Input
              aria-label="Trial Public Host"
              value={xuiCfg.trial_public_host}
              onChange={(e) => setXuiCfg({ ...xuiCfg, trial_public_host: e.target.value })}
            />
          </Col>
          <Col xs={24} md={8}>
            <Typography.Text type="secondary">
              Trial API Token{' '}
              {xuiCfg.has_trial_api_token
                ? `(${xuiCfg.trial_api_token_masked || 'set'})`
                : '(not set)'}
            </Typography.Text>
            <Input.Password
              aria-label="Trial API Token"
              value={trialTokenInput}
              onChange={(e) => setTrialTokenInput(e.target.value)}
              placeholder="Leave blank to keep stored token"
            />
          </Col>
        </Row>
        {xuiTestMsg && (
          <Alert style={{ marginTop: 12 }} type="info" message={xuiTestMsg} showIcon />
        )}
      </Card>

      <Card
        title="Lifecycle Webhook Reminders (Expiry & Traffic Alerts)"
        size="small"
        extra={
          <Space>
            <Button
              size="small"
              icon={<CloudUploadOutlined aria-hidden />}
              loading={busy === 'push-wh'}
              onClick={() => void pushWebhooksToXui()}
            >
              Push to 3x-ui
            </Button>
            <Button
              size="small"
              type="primary"
              icon={<SaveOutlined aria-hidden />}
              loading={busy === 'save-wh'}
              onClick={() => void saveWebhooks()}
            >
              Save Reminders
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Space wrap>
            <Switch
              aria-label="Enable Automated Customer Reminders"
              checked={webhookCfg.enabled}
              onChange={(v) => setWebhookCfg({ ...webhookCfg, enabled: v })}
            />
            <span>Enable Automated Customer Reminders</span>
          </Space>
          <Row gutter={[12, 12]}>
            <Col xs={24} md={12}>
              <Typography.Text type="secondary">Webhook Receiver URL</Typography.Text>
              <Input
                aria-label="Webhook Receiver URL"
                value={webhookCfg.public_webhook_url}
                onChange={(e) =>
                  setWebhookCfg({ ...webhookCfg, public_webhook_url: e.target.value })
                }
              />
            </Col>
            <Col xs={24} md={12}>
              <Typography.Text type="secondary">
                HMAC Secret{' '}
                {webhookCfg.has_secret ? `(${webhookCfg.secret_masked || 'set'})` : '(not set)'}
              </Typography.Text>
              <Input.Password
                aria-label="Webhook HMAC Secret"
                value={webhookSecretInput}
                onChange={(e) => setWebhookSecretInput(e.target.value)}
                placeholder="Leave blank to keep current secret"
              />
            </Col>
          </Row>
          <Divider style={{ margin: '8px 0' }} />
          <Row gutter={[12, 12]}>
            {Object.keys(DEFAULT_EVENTS).map((evKey) => (
              <Col xs={24} lg={12} key={evKey}>
                <Card
                  size="small"
                  title={<Typography.Text code>{evKey}</Typography.Text>}
                  extra={
                    <Switch
                      aria-label={`Enable ${evKey}`}
                      size="small"
                      checked={Boolean(webhookCfg.events[evKey])}
                      onChange={(checked) =>
                        setWebhookCfg((prev) => ({
                          ...prev,
                          events: { ...prev.events, [evKey]: checked },
                        }))
                      }
                    />
                  }
                >
                  <Input.TextArea
                    aria-label={`Template for ${evKey}`}
                    rows={3}
                    value={webhookCfg.templates[evKey] ?? ''}
                    onChange={(e) =>
                      setWebhookCfg((prev) => ({
                        ...prev,
                        templates: { ...prev.templates, [evKey]: e.target.value },
                      }))
                    }
                    placeholder="Supports {email}, {remaining_gb}, {remaining_hours}, {expiry_date}, {threshold}"
                  />
                </Card>
              </Col>
            ))}
          </Row>
        </Space>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card
            title="Shared Payment & Channel Details"
            size="small"
            extra={
              <Button
                size="small"
                type="primary"
                loading={busy === 'sync-pay'}
                onClick={() => void syncPayments()}
              >
                Sync to Both Bots
              </Button>
            }
          >
            <Space direction="vertical" style={{ width: '100%' }} size={10}>
              <div>
                <Typography.Text type="secondary">Bank Details</Typography.Text>
                <Input.TextArea
                  aria-label="Bank Details"
                  rows={2}
                  value={sharedPay.bank_details}
                  onChange={(e) => setSharedPay({ ...sharedPay, bank_details: e.target.value })}
                />
              </div>
              <div>
                <Typography.Text type="secondary">EzCash Details</Typography.Text>
                <Input.TextArea
                  aria-label="EzCash Details"
                  rows={2}
                  value={sharedPay.ezcash_details}
                  onChange={(e) => setSharedPay({ ...sharedPay, ezcash_details: e.target.value })}
                />
              </div>
              <div>
                <Typography.Text type="secondary">Proof Channel</Typography.Text>
                <Input
                  aria-label="Proof Channel"
                  value={sharedPay.proof_channel}
                  onChange={(e) => setSharedPay({ ...sharedPay, proof_channel: e.target.value })}
                />
              </div>
              <div>
                <Typography.Text type="secondary">Main Channel</Typography.Text>
                <Input
                  aria-label="Main Channel"
                  value={sharedPay.main_channel}
                  onChange={(e) => setSharedPay({ ...sharedPay, main_channel: e.target.value })}
                />
              </div>
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            title="Shared Catalog (catalog.json — Networks, Packages & Plans)"
            size="small"
            extra={
              <Button
                size="small"
                type="primary"
                loading={busy === 'save-cat'}
                onClick={() => void saveCatalogToBoth()}
              >
                Save to Both Bots
              </Button>
            }
          >
            <Input.TextArea
              aria-label="Shared Catalog JSON"
              rows={13}
              style={{ fontFamily: 'monospace', fontSize: 12 }}
              value={catalogJson}
              onChange={(e) => setCatalogJson(e.target.value)}
            />
          </Card>
        </Col>
      </Row>
    </Space>
  );
}
