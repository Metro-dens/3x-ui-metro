import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import type { UploadProps } from 'antd';
import {
  DeleteOutlined,
  ReloadOutlined,
  SaveOutlined,
  UndoOutlined,
  UploadOutlined,
} from '@ant-design/icons';

import {
  botHubFetch,
  botHubUrl,
  formatHubBytes,
  type BotFileEntry,
  type BotTemplateItem,
} from './botHubApi';

export default function BotTemplatesTab() {
  const [bot, setBot] = useState<'telegram' | 'whatsapp'>('telegram');
  const [templates, setTemplates] = useState<BotTemplateItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<BotFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState('');
  const [cacheBust, setCacheBust] = useState(() => Date.now());

  const fetchBotData = useCallback(async () => {
    const [msgRes, fileRes] = await Promise.all([
      botHubFetch<{ messages?: BotTemplateItem[] }>(`/bots/${bot}/messages`),
      botHubFetch<{ files?: BotFileEntry[] }>(`/bots/${bot}/files`),
    ]);
    return {
      list: Array.isArray(msgRes.messages) ? msgRes.messages : [],
      fileList: Array.isArray(fileRes.files) ? fileRes.files : [],
    };
  }, [bot]);

  const applyBotData = useCallback((list: BotTemplateItem[], fileList: BotFileEntry[]) => {
    setTemplates(list);
    const map: Record<string, string> = {};
    list.forEach((m) => {
      map[m.key] = m.value ?? '';
    });
    setDrafts(map);
    setFiles(fileList);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { list, fileList } = await fetchBotData();
      applyBotData(list, fileList);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, [applyBotData, fetchBotData]);

  useEffect(() => {
    let active = true;
    void fetchBotData()
      .then(({ list, fileList }) => {
        if (active) applyBotData(list, fileList);
      })
      .catch((err: unknown) => {
        if (active) {
          void message.error(err instanceof Error ? err.message : 'Failed to load templates');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyBotData, fetchBotData]);

  const saveSingle = async (key: string) => {
    setSavingKey(key);
    try {
      const res = await botHubFetch<{ messages?: BotTemplateItem[] }>(`/bots/${bot}/messages`, {
        method: 'PUT',
        body: JSON.stringify({ messages: { [key]: drafts[key] ?? '' } }),
      });
      if (Array.isArray(res.messages)) setTemplates(res.messages);
      void message.success(`Saved "${key}" — live immediately!`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingKey('');
    }
  };

  const saveAll = async () => {
    setSavingKey('__all__');
    try {
      const res = await botHubFetch<{ messages?: BotTemplateItem[] }>(`/bots/${bot}/messages`, {
        method: 'PUT',
        body: JSON.stringify({ messages: drafts }),
      });
      if (Array.isArray(res.messages)) setTemplates(res.messages);
      void message.success(`Saved all ${bot.toUpperCase()} prebuilt messages!`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingKey('');
    }
  };

  const resetKey = async (key: string) => {
    setSavingKey(key);
    try {
      const res = await botHubFetch<{ messages?: BotTemplateItem[] }>(
        `/bots/${bot}/messages/${encodeURIComponent(key)}/reset`,
        { method: 'POST' },
      );
      const list = Array.isArray(res.messages) ? res.messages : [];
      setTemplates(list);
      const updated = list.find((m) => m.key === key);
      if (updated) {
        setDrafts((prev) => ({ ...prev, [key]: updated.value ?? '' }));
      }
      void message.success(`Reset "${key}" to default`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setSavingKey('');
    }
  };

  const makeUploadProps = (kind: 'banner' | 'asset'): UploadProps => ({
    showUploadList: false,
    accept: kind === 'banner' ? '.mp4,.gif,.jpg,.jpeg,.png,.webp' : undefined,
    customRequest: async ({ file, onSuccess, onError }) => {
      const form = new FormData();
      form.append('file', file as Blob);
      try {
        const res = await botHubFetch<{ files?: BotFileEntry[]; file?: { filename?: string } }>(
          `/bots/${bot}/files/${kind}`,
          { method: 'POST', body: form },
        );
        if (Array.isArray(res.files)) setFiles(res.files);
        setCacheBust(Date.now());
        void message.success(`Updated ${bot} ${kind}: ${res.file?.filename || 'uploaded'}`);
        onSuccess?.({});
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error('Upload failed');
        void message.error(errorObj.message);
        onError?.(errorObj);
      }
    },
  });

  const deleteFile = async (filename: string) => {
    try {
      const res = await botHubFetch<{ files?: BotFileEntry[] }>(
        `/bots/${bot}/files?filename=${encodeURIComponent(filename)}`,
        { method: 'DELETE' },
      );
      if (Array.isArray(res.files)) setFiles(res.files);
      void message.success(`Deleted ${filename}`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const activeBanner =
    files.find((f) => f.role === 'menu_banner' && f.active) ||
    files.find((f) => f.role === 'menu_banner');

  const previewUrl = (filename: string) =>
    botHubUrl(
      `/bots/${encodeURIComponent(bot)}/files/preview?filename=${encodeURIComponent(filename)}&_t=${cacheBust}`,
    );

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
        <Segmented
          value={bot}
          onChange={(v) => setBot(v as 'telegram' | 'whatsapp')}
          options={[
            { label: 'Telegram Bot', value: 'telegram' },
            { label: 'WhatsApp Bot', value: 'whatsapp' },
          ]}
        />
        <Space>
          <Button
            icon={<ReloadOutlined aria-hidden />}
            loading={loading}
            onClick={() => void loadData()}
          >
            Refresh
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined aria-hidden />}
            loading={savingKey === '__all__'}
            onClick={() => void saveAll()}
          >
            Save All Changes
          </Button>
        </Space>
      </Space>

      <Card
        title={`${bot === 'telegram' ? 'Telegram' : 'WhatsApp'} Prebuilt Banner & Files`}
        size="small"
        extra={
          <Space wrap>
            <Upload {...makeUploadProps('banner')}>
              <Button size="small" type="primary" icon={<UploadOutlined aria-hidden />}>
                Replace Menu Banner (.mp4/.gif/.jpg/.png)
              </Button>
            </Upload>
            <Upload {...makeUploadProps('asset')}>
              <Button size="small" icon={<UploadOutlined aria-hidden />}>
                Add Bot File Asset
              </Button>
            </Upload>
          </Space>
        }
      >
        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            {activeBanner ? (
              <div>
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                  Active Menu Banner:{' '}
                  <Typography.Text code>{activeBanner.filename}</Typography.Text> (
                  {formatHubBytes(activeBanner.size_bytes)})
                </Typography.Text>
                {(activeBanner.mime_type || '').startsWith('video/') ? (
                  <video
                    key={`${bot}-${activeBanner.filename}-${cacheBust}`}
                    className="bot-hub-preview-media"
                    src={previewUrl(activeBanner.filename)}
                    controls
                    muted
                    loop
                  />
                ) : (
                  <img
                    key={`${bot}-${activeBanner.filename}-${cacheBust}`}
                    className="bot-hub-preview-media"
                    src={previewUrl(activeBanner.filename)}
                    alt={`Active ${bot} menu banner`}
                  />
                )}
              </div>
            ) : (
              <Typography.Text type="secondary">
                No local banner uploaded yet. Upload a .mp4 animation or .jpg/.png image to replace
                the menu banner immediately.
              </Typography.Text>
            )}
          </Col>

          <Col xs={24} md={12}>
            {files.length === 0 ? (
              <Typography.Text type="secondary">
                No prebuilt media files in bot directory yet.
              </Typography.Text>
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                {files.map((f) => (
                  <Card key={f.filename} size="small">
                    <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                      <div>
                        <Space size={6}>
                          <a href={previewUrl(f.filename)} target="_blank" rel="noreferrer">
                            <Typography.Text strong>{f.filename}</Typography.Text>
                          </a>
                          {f.active && <Tag color="green">Active</Tag>}
                        </Space>
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {f.role === 'menu_banner' ? 'Menu Banner' : 'Bot Asset'} ·{' '}
                            {formatHubBytes(f.size_bytes)}
                          </Typography.Text>
                        </div>
                      </div>
                      <Popconfirm
                        title={`Delete ${f.filename}?`}
                        onConfirm={() => void deleteFile(f.filename)}
                      >
                        <Button
                          size="small"
                          danger
                          aria-label={`Delete ${f.filename}`}
                          icon={<DeleteOutlined aria-hidden />}
                        />
                      </Popconfirm>
                    </Space>
                  </Card>
                ))}
              </Space>
            )}
          </Col>
        </Row>
      </Card>

      <Row gutter={[12, 12]}>
        {templates.map((m) => (
          <Col xs={24} lg={12} key={`${bot}-${m.key}`}>
            <Card
              size="small"
              title={
                <div>
                  <Space size={8}>
                    <span>{m.label}</span>
                    {m.customized && <Tag color="gold">Customized</Tag>}
                  </Space>
                  {m.description && (
                    <div>
                      <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                        {m.description}
                      </Typography.Text>
                    </div>
                  )}
                </div>
              }
            >
              <Space direction="vertical" style={{ width: '100%' }} size={8}>
                {m.placeholders && m.placeholders.length > 0 && (
                  <Space wrap size={4}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Variables:
                    </Typography.Text>
                    {m.placeholders.map((p) => (
                      <Tag key={p}>{p}</Tag>
                    ))}
                  </Space>
                )}

                <Input.TextArea
                  aria-label={`Template ${m.label}`}
                  rows={5}
                  style={{ fontFamily: 'monospace', fontSize: 12.5 }}
                  value={drafts[m.key] ?? m.value ?? ''}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [m.key]: e.target.value }))}
                />

                <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
                  <Popconfirm title={`Reset "${m.label}"?`} onConfirm={() => void resetKey(m.key)}>
                    <Button
                      size="small"
                      icon={<UndoOutlined aria-hidden />}
                      loading={savingKey === m.key}
                    >
                      Reset Default
                    </Button>
                  </Popconfirm>
                  <Button
                    size="small"
                    type="primary"
                    icon={<SaveOutlined aria-hidden />}
                    loading={savingKey === m.key}
                    onClick={() => void saveSingle(m.key)}
                  >
                    Save
                  </Button>
                </Space>
              </Space>
            </Card>
          </Col>
        ))}
      </Row>
    </Space>
  );
}
