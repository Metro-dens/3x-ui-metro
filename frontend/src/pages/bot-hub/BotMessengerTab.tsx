import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Input,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Upload,
  message,
} from 'antd';
import type { TableColumnsType, UploadProps } from 'antd';
import { DeleteOutlined, ReloadOutlined, SendOutlined, UploadOutlined } from '@ant-design/icons';

import { selectTagRender } from '@/components/form';
import {
  botHubFetch,
  botHubUrl,
  formatHubBytes,
  type BotClientItem,
  type DeliveryLogItem,
  type MediaFileItem,
} from './botHubApi';

export default function BotMessengerTab() {
  const [platform, setPlatform] = useState<'telegram' | 'whatsapp' | 'both'>('both');
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>('all');
  const [selectedTg, setSelectedTg] = useState<string[]>([]);
  const [selectedWa, setSelectedWa] = useState<string[]>([]);
  const [messageText, setMessageText] = useState('');
  const [mediaId, setMediaId] = useState('');
  const [safeMode, setSafeMode] = useState(true);
  const [sending, setSending] = useState(false);

  const [clients, setClients] = useState<BotClientItem[]>([]);
  const [mediaFiles, setMediaFiles] = useState<MediaFileItem[]>([]);
  const [logs, setLogs] = useState<DeliveryLogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    const [clRes, medRes, logRes] = await Promise.all([
      botHubFetch<{ telegram?: BotClientItem[]; whatsapp?: BotClientItem[] }>('/clients'),
      botHubFetch<{ files?: MediaFileItem[] }>('/media'),
      botHubFetch<{ logs?: DeliveryLogItem[] }>('/delivery-logs?limit=60'),
    ]);
    const tg = (clRes.telegram ?? []).map((c) => ({ ...c, bot: 'telegram' as const }));
    const wa = (clRes.whatsapp ?? []).map((c) => ({ ...c, bot: 'whatsapp' as const }));
    return { allClients: [...tg, ...wa], files: medRes.files ?? [], logList: logRes.logs ?? [] };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const { allClients, files, logList } = await fetchAll();
      setClients(allClients);
      setMediaFiles(files);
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
      .then(({ allClients, files, logList }) => {
        if (!active) return;
        setClients(allClients);
        setMediaFiles(files);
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

  const sendBroadcast = async () => {
    if (!messageText.trim() && !mediaId) {
      void message.warning('Enter a message or attach media first');
      return;
    }
    setSending(true);
    try {
      const res = await botHubFetch<{ queued?: boolean; sent?: number; failed?: number }>(
        '/messages/send',
        {
          method: 'POST',
          body: JSON.stringify({
            platform,
            target_mode: targetMode,
            tg_recipients: selectedTg,
            wa_recipients: selectedWa,
            message_text: messageText,
            parse_mode: 'HTML',
            media_id: mediaId,
            safe_mode: safeMode,
          }),
        },
      );
      if (res.queued) {
        void message.success('Broadcast queued in background with WhatsApp anti-ban pacing');
      } else {
        void message.success(`Sent: ${res.sent ?? 0}, Failed: ${res.failed ?? 0}`);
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
        await botHubFetch('/media/upload', { method: 'POST', body: form });
        void message.success('Media uploaded');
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
      void message.success('Media deleted');
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const tgOptions = clients
    .filter((c) => c.bot === 'telegram')
    .map((c) => ({ label: c.username ? `@${c.username} (${c.id})` : c.id, value: String(c.id) }));
  const waOptions = clients
    .filter((c) => c.bot === 'whatsapp')
    .map((c) => ({ label: c.phone || c.name || c.id, value: String(c.phone || c.id) }));

  const mediaCols: TableColumnsType<MediaFileItem> = [
    {
      title: 'File',
      dataIndex: 'original_name',
      key: 'name',
      render: (name: string, row) => (
        <a
          href={botHubUrl(`/media/${encodeURIComponent(row.id)}/download`)}
          target="_blank"
          rel="noreferrer"
        >
          {name}
        </a>
      ),
    },
    { title: 'Type', dataIndex: 'media_type', key: 'type', render: (t: string) => <Tag>{t}</Tag> },
    {
      title: 'Size',
      dataIndex: 'size_bytes',
      key: 'size',
      render: (b: number) => formatHubBytes(b),
    },
    {
      title: 'Action',
      key: 'action',
      render: (_, row) => (
        <Space size={6}>
          <Button
            size="small"
            type={mediaId === row.id ? 'primary' : 'default'}
            onClick={() => setMediaId(mediaId === row.id ? '' : row.id)}
          >
            {mediaId === row.id ? 'Attached' : 'Attach'}
          </Button>
          <Popconfirm title="Delete media?" onConfirm={() => void deleteMedia(row.id)}>
            <Button
              size="small"
              danger
              aria-label={`Delete ${row.original_name}`}
              icon={<DeleteOutlined aria-hidden />}
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const logCols: TableColumnsType<DeliveryLogItem> = [
    {
      title: 'Platform',
      dataIndex: 'platform',
      key: 'platform',
      render: (p: string) => <Tag color={p === 'telegram' ? 'blue' : 'green'}>{p}</Tag>,
    },
    { title: 'Recipient', dataIndex: 'recipient', key: 'recipient' },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <Tag color={s === 'sent' ? 'green' : 'red'}>{s}</Tag>,
    },
    { title: 'Source', dataIndex: 'source', key: 'source' },
    {
      title: 'Preview / Error',
      key: 'preview',
      render: (_, r) => r.error || r.message_preview || '—',
    },
  ];

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={13}>
          <Card title="Compose Broadcast" size="small">
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Row gutter={12}>
                <Col span={12}>
                  <Select
                    aria-label="Broadcast platform"
                    style={{ width: '100%' }}
                    value={platform}
                    onChange={setPlatform}
                    options={[
                      { label: 'Telegram + WhatsApp', value: 'both' },
                      { label: 'Telegram Only', value: 'telegram' },
                      { label: 'WhatsApp Only', value: 'whatsapp' },
                    ]}
                  />
                </Col>
                <Col span={12}>
                  <Select
                    aria-label="Target audience"
                    style={{ width: '100%' }}
                    value={targetMode}
                    onChange={setTargetMode}
                    options={[
                      { label: 'All Customers', value: 'all' },
                      { label: 'Selected Customers', value: 'selected' },
                    ]}
                  />
                </Col>
              </Row>

              {targetMode === 'selected' && (platform === 'telegram' || platform === 'both') && (
                <Select
                  aria-label="Select Telegram recipients"
                  mode="multiple"
                  tagRender={selectTagRender}
                  style={{ width: '100%' }}
                  placeholder="Select Telegram recipients"
                  value={selectedTg}
                  onChange={setSelectedTg}
                  options={tgOptions}
                />
              )}

              {targetMode === 'selected' && (platform === 'whatsapp' || platform === 'both') && (
                <Select
                  aria-label="Select WhatsApp recipients"
                  mode="multiple"
                  tagRender={selectTagRender}
                  style={{ width: '100%' }}
                  placeholder="Select WhatsApp recipients"
                  value={selectedWa}
                  onChange={setSelectedWa}
                  options={waOptions}
                />
              )}

              <Input.TextArea
                aria-label="Broadcast message text"
                rows={5}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Message text (supports {Hi|Hello} spintax and Telegram HTML tags)"
              />

              <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
                <Space>
                  <Switch
                    aria-label="WhatsApp Anti-Ban Pacing"
                    checked={safeMode}
                    onChange={setSafeMode}
                  />
                  <span>WhatsApp Anti-Ban Pacing</span>
                </Space>
                <Button
                  type="primary"
                  icon={<SendOutlined aria-hidden />}
                  loading={sending}
                  onClick={() => void sendBroadcast()}
                >
                  Send Broadcast
                </Button>
              </Space>
            </Space>
          </Card>
        </Col>

        <Col xs={24} lg={11}>
          <Card
            title="Media Library"
            size="small"
            extra={
              <Upload {...uploadProps}>
                <Button size="small" icon={<UploadOutlined aria-hidden />}>
                  Upload (50 MB)
                </Button>
              </Upload>
            }
          >
            <Table<MediaFileItem>
              rowKey="id"
              columns={mediaCols}
              dataSource={mediaFiles}
              loading={loading}
              size="small"
              pagination={{ pageSize: 5 }}
            />
          </Card>
        </Col>
      </Row>

      <Card
        title="Recent Delivery Logs (Broadcasts & Webhook Reminders)"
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
        <Table<DeliveryLogItem>
          rowKey="id"
          columns={logCols}
          dataSource={logs}
          loading={loading}
          size="small"
          pagination={{ pageSize: 10 }}
          scroll={{ x: 640 }}
        />
      </Card>
    </Space>
  );
}
