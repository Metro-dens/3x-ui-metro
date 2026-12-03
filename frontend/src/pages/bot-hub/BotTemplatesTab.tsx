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
  type BotMessagesData,
} from './botHubApi';

export default function BotTemplatesTab() {
  const [bot, setBot] = useState<'telegram' | 'whatsapp'>('telegram');
  const [messagesMap, setMessagesMap] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<BotFileEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchTemplates = useCallback(async () => {
    const [msgRes, fileRes] = await Promise.all([
      botHubFetch<BotMessagesData>(`/bots/${bot}/messages`),
      botHubFetch<{ files?: BotFileEntry[] }>(`/bots/${bot}/files`),
    ]);
    return { msgs: msgRes.messages ?? {}, fileList: fileRes.files ?? [] };
  }, [bot]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { msgs, fileList } = await fetchTemplates();
      setMessagesMap(msgs);
      setFiles(fileList);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to load templates');
    } finally {
      setLoading(false);
    }
  }, [fetchTemplates]);

  useEffect(() => {
    let active = true;
    void fetchTemplates()
      .then(({ msgs, fileList }) => {
        if (!active) return;
        setMessagesMap(msgs);
        setFiles(fileList);
      })
      .catch((err: unknown) => {
        if (!active) return;
        void message.error(err instanceof Error ? err.message : 'Failed to load templates');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTemplates]);

  const saveAll = async () => {
    setSaving(true);
    try {
      await botHubFetch(`/bots/${bot}/messages`, {
        method: 'PUT',
        body: JSON.stringify({ messages: messagesMap }),
      });
      void message.success(`Saved ${bot.toUpperCase()} templates`);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const resetKey = async (key: string) => {
    try {
      await botHubFetch(`/bots/${bot}/messages/${encodeURIComponent(key)}/reset`, {
        method: 'POST',
      });
      void message.success(`Reset "${key}" to default`);
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  const bannerUpload: UploadProps = {
    showUploadList: false,
    customRequest: async ({ file, onSuccess, onError }) => {
      const form = new FormData();
      form.append('file', file as Blob);
      try {
        await botHubFetch(`/bots/${bot}/files/banner`, { method: 'POST', body: form });
        void message.success('Banner uploaded');
        onSuccess?.({});
        await loadData();
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error('Upload failed');
        void message.error(errorObj.message);
        onError?.(errorObj);
      }
    },
  };

  const deleteFile = async (filename: string) => {
    try {
      await botHubFetch(`/bots/${bot}/files?filename=${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
      void message.success(`Deleted ${filename}`);
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const keysList = Object.keys(messagesMap).sort();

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
            loading={saving}
            onClick={() => void saveAll()}
          >
            Save All Templates
          </Button>
        </Space>
      </Space>

      <Card
        title="Menu Banner & Media Assets"
        size="small"
        extra={
          <Upload {...bannerUpload}>
            <Button size="small" icon={<UploadOutlined aria-hidden />}>
              Upload Banner
            </Button>
          </Upload>
        }
      >
        {files.length === 0 ? (
          <Typography.Text type="secondary">No banner or media files uploaded yet.</Typography.Text>
        ) : (
          <Row gutter={[12, 12]}>
            {files.map((f) => (
              <Col xs={24} sm={12} md={8} key={f.name}>
                <Card size="small">
                  <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                    <a
                      href={botHubUrl(
                        `/bots/${bot}/files/preview?filename=${encodeURIComponent(f.name)}`,
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {f.name} ({formatHubBytes(f.size_bytes)})
                    </a>
                    <Popconfirm
                      title={`Delete ${f.name}?`}
                      onConfirm={() => void deleteFile(f.name)}
                    >
                      <Button
                        size="small"
                        danger
                        aria-label={`Delete ${f.name}`}
                        icon={<DeleteOutlined aria-hidden />}
                      />
                    </Popconfirm>
                  </Space>
                </Card>
              </Col>
            ))}
          </Row>
        )}
      </Card>

      <Row gutter={[12, 12]}>
        {keysList.map((key) => (
          <Col xs={24} lg={12} key={key}>
            <Card
              size="small"
              title={<Typography.Text code>{key}</Typography.Text>}
              extra={
                <Popconfirm title={`Reset "${key}"?`} onConfirm={() => void resetKey(key)}>
                  <Button size="small" icon={<UndoOutlined aria-hidden />}>
                    Reset
                  </Button>
                </Popconfirm>
              }
            >
              <Input.TextArea
                aria-label={`Template ${key}`}
                rows={4}
                value={messagesMap[key] ?? ''}
                onChange={(e) => setMessagesMap((prev) => ({ ...prev, [key]: e.target.value }))}
              />
            </Card>
          </Col>
        ))}
      </Row>
    </Space>
  );
}
