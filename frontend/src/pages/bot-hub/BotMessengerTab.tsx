import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import type { UploadProps } from 'antd';
import {
  CloseOutlined,
  DeleteOutlined,
  PaperClipOutlined,
  ReloadOutlined,
  SearchOutlined,
  SendOutlined,
  UploadOutlined,
} from '@ant-design/icons';

import {
  botHubFetch,
  botHubUrl,
  formatHubBytes,
  formatHubTime,
  type BotClientItem,
  type DeliveryLogItem,
  type MediaFileItem,
} from './botHubApi';

export default function BotMessengerTab() {
  const [platform, setPlatform] = useState<'telegram' | 'whatsapp' | 'both'>('both');
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>('all');
  const [messageText, setMessageText] = useState('');
  const [parseMode, setParseMode] = useState<'HTML' | 'Markdown' | 'Plain'>('HTML');
  const [mediaId, setMediaId] = useState('');
  const [safeMode, setSafeMode] = useState(true);

  const [clients, setClients] = useState<BotClientItem[]>([]);
  const [search, setSearch] = useState('');
  const [selectedTg, setSelectedTg] = useState<string[]>([]);
  const [selectedWa, setSelectedWa] = useState<string[]>([]);
  const [manualTg, setManualTg] = useState('');
  const [manualWa, setManualWa] = useState('');

  const [mediaList, setMediaList] = useState<MediaFileItem[]>([]);
  const [logs, setLogs] = useState<DeliveryLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const fetchAll = useCallback(async () => {
    const [clRes, medRes, logRes] = await Promise.all([
      botHubFetch<{ clients?: BotClientItem[] }>('/clients?platform=all'),
      botHubFetch<{ media?: MediaFileItem[] }>('/media'),
      botHubFetch<{ logs?: DeliveryLogItem[] }>('/delivery-logs?limit=30'),
    ]);
    return {
      allClients: Array.isArray(clRes.clients) ? clRes.clients : [],
      media: Array.isArray(medRes.media) ? medRes.media : [],
      logList: Array.isArray(logRes.logs) ? logRes.logs : [],
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const { allClients, media, logList } = await fetchAll();
      setClients(allClients);
      setMediaList(media);
      setLogs(logList);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to load messenger data');
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    void fetchAll()
      .then(({ allClients, media, logList }) => {
        if (!active) return;
        setClients(allClients);
        setMediaList(media);
        setLogs(logList);
      })
      .catch((err: unknown) => {
        if (!active) return;
        void message.error(err instanceof Error ? err.message : 'Failed to load messenger data');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  const tgTotal = useMemo(() => clients.filter((c) => c.platform === 'telegram').length, [clients]);
  const waTotal = useMemo(() => clients.filter((c) => c.platform === 'whatsapp').length, [clients]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (platform !== 'both' && c.platform !== platform) return false;
      if (!q) return true;
      return (
        c.id.toLowerCase().includes(q) ||
        (c.display_name || '').toLowerCase().includes(q) ||
        (c.username || '').toLowerCase().includes(q)
      );
    });
  }, [clients, platform, search]);

  const toggleClient = (c: BotClientItem) => {
    if (c.platform === 'telegram') {
      setSelectedTg((prev) =>
        prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
      );
    } else {
      setSelectedWa((prev) =>
        prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id],
      );
    }
  };

  const sendBroadcast = async () => {
    const extraTg = manualTg
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const extraWa = manualWa
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const tgRecipients = Array.from(new Set([...selectedTg, ...extraTg]));
    const waRecipients = Array.from(new Set([...selectedWa, ...extraWa]));

    if (!messageText.trim() && !mediaId) {
      void message.warning('Write a message or attach a file first.');
      return;
    }
    if (targetMode === 'selected') {
      const count =
        (platform !== 'whatsapp' ? tgRecipients.length : 0) +
        (platform !== 'telegram' ? waRecipients.length : 0);
      if (count === 0) {
        void message.warning('Select at least one client or enter a manual recipient ID/phone.');
        return;
      }
    }

    setSending(true);
    try {
      const res = await botHubFetch<{
        queued?: boolean;
        total_targets?: number;
        estimated_seconds?: number;
        result?: { sent_count?: number; failed_count?: number; total_targets?: number };
      }>('/messages/send', {
        method: 'POST',
        body: JSON.stringify({
          platform,
          target_mode: targetMode,
          tg_recipients: tgRecipients,
          wa_recipients: waRecipients,
          message_text: messageText,
          parse_mode: parseMode,
          media_id: mediaId,
          safe_mode: safeMode,
        }),
      });
      if (res.queued) {
        const mins = Math.max(1, Math.ceil((res.estimated_seconds || 60) / 60));
        void message.success(
          `Safe Bulk Mode queued in background for ${res.total_targets ?? 0} targets (~${mins} min).`,
        );
      } else {
        const r = res.result;
        void message.success(
          `Delivered to ${r?.sent_count ?? 0}/${r?.total_targets ?? 0} clients${r?.failed_count ? ` (${r.failed_count} failed)` : ''}`,
        );
      }
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Broadcast failed');
    } finally {
      setSending(false);
    }
  };

  const uploadProps: UploadProps = {
    showUploadList: false,
    customRequest: async ({ file, onSuccess, onError }) => {
      const form = new FormData();
      form.append('file', file as Blob);
      try {
        const res = await botHubFetch<{ media?: MediaFileItem }>('/media/upload', {
          method: 'POST',
          body: form,
        });
        if (res.media?.id) setMediaId(res.media.id);
        void message.success(`Uploaded ${res.media?.original_name || 'file'}`);
        onSuccess?.({});
        await loadAll();
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error('Upload failed');
        void message.error(errorObj.message);
        onError?.(errorObj);
      }
    },
  };

  const deleteMedia = async (id: string) => {
    try {
      await botHubFetch(`/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (mediaId === id) setMediaId('');
      void message.success('File removed from library');
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const attachedMedia = mediaList.find((m) => m.id === mediaId);

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={13}>
        <Card title="Send Messages & Files" size="small">
          <Space direction="vertical" style={{ width: '100%' }} size={14}>
            <div>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                1. Choose Delivery Channel
              </Typography.Text>
              <Segmented
                block
                value={platform}
                onChange={(v) => setPlatform(v as 'telegram' | 'whatsapp' | 'both')}
                options={[
                  { label: `Telegram Only (${tgTotal})`, value: 'telegram' },
                  { label: `WhatsApp Only (${waTotal})`, value: 'whatsapp' },
                  { label: `Both Bots (${tgTotal + waTotal})`, value: 'both' },
                ]}
              />
            </div>

            <div>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                2. Target Audience
              </Typography.Text>
              <Segmented
                block
                value={targetMode}
                onChange={(v) => setTargetMode(v as 'all' | 'selected')}
                options={[
                  { label: 'All Registered Clients', value: 'all' },
                  { label: 'Specific Clients / Manual IDs', value: 'selected' },
                ]}
              />
            </div>

            {targetMode === 'selected' && (
              <Card size="small" type="inner">
                <Space direction="vertical" style={{ width: '100%' }} size={10}>
                  <Space style={{ width: '100%' }}>
                    <Input
                      aria-label="Search client username, phone, or ID"
                      prefix={<SearchOutlined aria-hidden />}
                      placeholder="Search client username, phone, or ID..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <Button
                      size="small"
                      onClick={() => {
                        setSelectedTg([]);
                        setSelectedWa([]);
                      }}
                    >
                      Clear ({selectedTg.length + selectedWa.length})
                    </Button>
                  </Space>

                  <div className="bot-hub-client-list">
                    {filteredClients.length === 0 ? (
                      <div style={{ padding: 14, textAlign: 'center' }}>
                        <Typography.Text type="secondary">
                          No matching clients in database. Use manual input below.
                        </Typography.Text>
                      </div>
                    ) : (
                      filteredClients.map((c) => {
                        const checked =
                          c.platform === 'telegram'
                            ? selectedTg.includes(c.id)
                            : selectedWa.includes(c.id);
                        return (
                          <div key={`${c.platform}-${c.id}`} className="bot-hub-client-row">
                            <Checkbox
                              aria-label={`Select ${c.display_name || c.id}`}
                              checked={checked}
                              onChange={() => toggleClient(c)}
                            />
                            <Tag color={c.platform === 'telegram' ? 'blue' : 'green'}>
                              {c.platform === 'telegram' ? 'TG' : 'WA'}
                            </Tag>
                            <span style={{ flex: 1 }}>{c.display_name || c.id}</span>
                            <Typography.Text type="secondary" code>
                              {c.id}
                            </Typography.Text>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <Row gutter={12}>
                    {platform !== 'whatsapp' && (
                      <Col xs={24} sm={platform === 'both' ? 12 : 24}>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          Manual Telegram IDs / @Channels
                        </Typography.Text>
                        <Input
                          aria-label="Manual Telegram IDs or channels"
                          value={manualTg}
                          onChange={(e) => setManualTg(e.target.value)}
                          placeholder="e.g. 7994658110, @METRODENSVPN"
                        />
                      </Col>
                    )}
                    {platform !== 'telegram' && (
                      <Col xs={24} sm={platform === 'both' ? 12 : 24}>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          Manual WhatsApp Phone Numbers
                        </Typography.Text>
                        <Input
                          aria-label="Manual WhatsApp phone numbers"
                          value={manualWa}
                          onChange={(e) => setManualWa(e.target.value)}
                          placeholder="e.g. 94777948231, 94711234567"
                        />
                      </Col>
                    )}
                  </Row>
                </Space>
              </Card>
            )}

            <div>
              <Space
                style={{ justifyContent: 'space-between', width: '100%', marginBottom: 6 }}
                wrap
              >
                <Typography.Text type="secondary">3. Message Text / File Caption</Typography.Text>
                {platform !== 'whatsapp' && (
                  <Select
                    aria-label="Telegram parse mode"
                    size="small"
                    style={{ width: 170 }}
                    value={parseMode}
                    onChange={(v) => setParseMode(v)}
                    options={[
                      { label: 'Telegram: HTML', value: 'HTML' },
                      { label: 'Telegram: Markdown', value: 'Markdown' },
                      { label: 'Telegram: Plain Text', value: 'Plain' },
                    ]}
                  />
                )}
              </Space>
              <Input.TextArea
                aria-label="Broadcast message text"
                rows={5}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Write your announcement, VPN offer, renewal reminder, or file caption... (supports {Hi|Hello} spintax)"
              />
            </div>

            <div>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                4. Attach File (Optional — Image, Video, GIF, PDF, APK, Config, Audio)
              </Typography.Text>
              <Space style={{ width: '100%' }} wrap>
                <Upload {...uploadProps}>
                  <Button icon={<UploadOutlined aria-hidden />}>Upload New File</Button>
                </Upload>
                <Select
                  aria-label="Select media attachment"
                  style={{ minWidth: 240, flex: 1 }}
                  value={mediaId}
                  onChange={setMediaId}
                  options={[
                    { label: '— No file attached (Text Only) —', value: '' },
                    ...mediaList.map((m) => ({
                      label: `${m.original_name} (${m.media_type} · ${formatHubBytes(m.size_bytes)})`,
                      value: m.id,
                    })),
                  ]}
                />
                {mediaId && (
                  <Button
                    size="small"
                    aria-label="Clear attached file"
                    icon={<CloseOutlined aria-hidden />}
                    onClick={() => setMediaId('')}
                  />
                )}
              </Space>
              {attachedMedia && (
                <Alert
                  style={{ marginTop: 8 }}
                  type="info"
                  showIcon
                  icon={<PaperClipOutlined aria-hidden />}
                  message={`Attached: ${attachedMedia.original_name} (${formatHubBytes(attachedMedia.size_bytes)})`}
                />
              )}
            </div>

            {platform !== 'telegram' && (
              <Card size="small" type="inner">
                <Space align="start">
                  <Switch
                    aria-label="WhatsApp Safe Anti-Ban Pacing"
                    checked={safeMode}
                    onChange={setSafeMode}
                  />
                  <div>
                    <Typography.Text strong>
                      WhatsApp Safe Anti-Ban Pacing (Recommended)
                    </Typography.Text>
                    <div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Verifies active WhatsApp numbers, simulates human typing, supports{' '}
                        <code>{'{Hi|Hello}'}</code> spintax per person, waits 12–22s between sends,
                        and rests 60–90s every 12 messages.
                      </Typography.Text>
                    </div>
                  </div>
                </Space>
              </Card>
            )}

            <Button
              type="primary"
              block
              size="large"
              icon={<SendOutlined aria-hidden />}
              loading={sending}
              onClick={() => void sendBroadcast()}
            >
              {sending ? 'Delivering...' : 'Send Now'}
            </Button>
          </Space>
        </Card>
      </Col>

      <Col xs={24} xl={11}>
        <Space direction="vertical" style={{ width: '100%' }} size={16}>
          <Card
            title={`Reusable Media Library (${mediaList.length} files)`}
            size="small"
            extra={
              <Upload {...uploadProps}>
                <Button size="small" icon={<UploadOutlined aria-hidden />}>
                  Upload (50 MB)
                </Button>
              </Upload>
            }
          >
            {mediaList.length === 0 ? (
              <Typography.Text type="secondary">
                No uploaded files yet. Upload images, videos, PDFs, or configs to reuse in
                broadcasts &amp; daily schedules.
              </Typography.Text>
            ) : (
              <div className="bot-hub-scroll-list">
                {mediaList.map((m) => (
                  <Card key={m.id} size="small">
                    <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                      <div style={{ minWidth: 0 }}>
                        <a
                          href={botHubUrl(`/media/${encodeURIComponent(m.id)}/download`)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Typography.Text strong>{m.original_name}</Typography.Text>
                        </a>
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {m.media_type} · {formatHubBytes(m.size_bytes)}
                          </Typography.Text>
                        </div>
                      </div>
                      <Space size={6}>
                        <Button
                          size="small"
                          type={mediaId === m.id ? 'primary' : 'default'}
                          onClick={() => setMediaId(mediaId === m.id ? '' : m.id)}
                        >
                          {mediaId === m.id ? 'Attached' : 'Use'}
                        </Button>
                        <Popconfirm title="Delete file?" onConfirm={() => void deleteMedia(m.id)}>
                          <Button
                            size="small"
                            danger
                            aria-label={`Delete ${m.original_name}`}
                            icon={<DeleteOutlined aria-hidden />}
                          />
                        </Popconfirm>
                      </Space>
                    </Space>
                  </Card>
                ))}
              </div>
            )}
          </Card>

          <Card
            title="Delivery History"
            size="small"
            extra={
              <Button
                size="small"
                icon={<ReloadOutlined aria-hidden />}
                loading={loading}
                onClick={() => void loadAll()}
              >
                Refresh
              </Button>
            }
          >
            {logs.length === 0 ? (
              <Typography.Text type="secondary">No messages sent yet.</Typography.Text>
            ) : (
              <div className="bot-hub-scroll-list">
                {logs.map((l) => (
                  <Card key={String(l.id)} size="small">
                    <Space direction="vertical" style={{ width: '100%' }} size={4}>
                      <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
                        <Space size={6}>
                          <Tag
                            color={
                              l.platform === 'telegram'
                                ? 'blue'
                                : l.platform === 'whatsapp'
                                  ? 'green'
                                  : 'purple'
                            }
                          >
                            {(l.platform || '').toUpperCase()}
                          </Tag>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {l.source || 'broadcast'}
                          </Typography.Text>
                        </Space>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          {formatHubTime(l.created_at)}
                        </Typography.Text>
                      </Space>
                      <Typography.Text>{l.message_preview || '[File only]'}</Typography.Text>
                      <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                        <Typography.Text type="success" style={{ fontSize: 12 }}>
                          Sent: {l.sent_count ?? 0}/{l.total_targets ?? 0}
                          {(l.failed_count ?? 0) > 0 && (
                            <Typography.Text type="danger">
                              {' '}
                              · Failed: {l.failed_count}
                            </Typography.Text>
                          )}
                        </Typography.Text>
                        {l.media_name && (
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {l.media_name}
                          </Typography.Text>
                        )}
                      </Space>
                    </Space>
                  </Card>
                ))}
              </div>
            )}
          </Card>
        </Space>
      </Col>
    </Row>
  );
}
