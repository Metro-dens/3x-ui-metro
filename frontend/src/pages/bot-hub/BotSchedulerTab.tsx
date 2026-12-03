import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Input,
  Popconfirm,
  Row,
  Segmented,
  Select,
  Space,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd';
import type { UploadProps } from 'antd';
import {
  CalendarOutlined,
  DeleteOutlined,
  EditOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  UploadOutlined,
} from '@ant-design/icons';

import {
  botHubFetch,
  formatHubBytes,
  formatHubTime,
  type MediaFileItem,
  type ScheduleJobItem,
} from './botHubApi';

const ALL_DAYS = [
  { id: 'mon', label: 'Mon' },
  { id: 'tue', label: 'Tue' },
  { id: 'wed', label: 'Wed' },
  { id: 'thu', label: 'Thu' },
  { id: 'fri', label: 'Fri' },
  { id: 'sat', label: 'Sat' },
  { id: 'sun', label: 'Sun' },
];

const DYNAMIC_TOKENS = ['{date}', '{time}', '{day}', '{bot_name}'];

interface ScheduleDraft {
  name: string;
  schedule_type: 'daily' | 'once';
  daily_time: string;
  days_of_week: string[];
  run_at: string;
  timezone: string;
  platform: 'telegram' | 'whatsapp' | 'both';
  target_mode: 'all' | 'selected';
  tg_recipients_text: string;
  wa_recipients_text: string;
  message_text: string;
  parse_mode: string;
  media_id: string;
  enabled: boolean;
}

const EMPTY_DRAFT: ScheduleDraft = {
  name: '',
  schedule_type: 'daily',
  daily_time: '09:00',
  days_of_week: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
  run_at: '',
  timezone: 'Asia/Colombo',
  platform: 'both',
  target_mode: 'all',
  tg_recipients_text: '',
  wa_recipients_text: '',
  message_text: '',
  parse_mode: 'HTML',
  media_id: '',
  enabled: true,
};

export default function BotSchedulerTab() {
  const [jobs, setJobs] = useState<ScheduleJobItem[]>([]);
  const [mediaList, setMediaList] = useState<MediaFileItem[]>([]);
  const [draft, setDraft] = useState<ScheduleDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runningId, setRunningId] = useState('');

  const fetchAll = useCallback(async () => {
    const [schedRes, medRes] = await Promise.all([
      botHubFetch<{ schedules?: ScheduleJobItem[] }>('/schedules'),
      botHubFetch<{ media?: MediaFileItem[] }>('/media'),
    ]);
    return {
      schedules: Array.isArray(schedRes.schedules) ? schedRes.schedules : [],
      media: Array.isArray(medRes.media) ? medRes.media : [],
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const { schedules, media } = await fetchAll();
      setJobs(schedules);
      setMediaList(media);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to load schedules');
    } finally {
      setLoading(false);
    }
  }, [fetchAll]);

  useEffect(() => {
    let active = true;
    void fetchAll()
      .then(({ schedules, media }) => {
        if (!active) return;
        setJobs(schedules);
        setMediaList(media);
      })
      .catch((err: unknown) => {
        if (!active) return;
        void message.error(err instanceof Error ? err.message : 'Failed to load schedules');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchAll]);

  const toggleDay = (dayId: string) => {
    setDraft((prev) => {
      const exists = prev.days_of_week.includes(dayId);
      const next = exists
        ? prev.days_of_week.filter((d) => d !== dayId)
        : [...prev.days_of_week, dayId];
      return { ...prev, days_of_week: next.length ? next : [dayId] };
    });
  };

  const startEdit = (job: ScheduleJobItem) => {
    setEditingId(job.id);
    setDraft({
      name: job.name,
      schedule_type: job.schedule_type,
      daily_time: job.daily_time || '09:00',
      days_of_week: (job.days_of_week || 'mon,tue,wed,thu,fri,sat,sun').split(',').filter(Boolean),
      run_at: job.run_at || '',
      timezone: job.timezone || 'Asia/Colombo',
      platform: job.platform,
      target_mode: job.target_mode || 'all',
      tg_recipients_text: (job.tg_recipients || []).join(', '),
      wa_recipients_text: (job.wa_recipients || []).join(', '),
      message_text: job.message_text || '',
      parse_mode: job.parse_mode || 'HTML',
      media_id: job.media_id || '',
      enabled: Boolean(job.enabled),
    });
  };

  const saveJob = async () => {
    if (!draft.name.trim()) {
      void message.warning('Enter a name for this schedule.');
      return;
    }
    if (!draft.message_text.trim() && !draft.media_id) {
      void message.warning('Provide a message or attach a file.');
      return;
    }

    const payload = {
      name: draft.name.trim(),
      schedule_type: draft.schedule_type,
      daily_time: draft.daily_time,
      days_of_week: draft.days_of_week.join(','),
      run_at: draft.run_at,
      timezone: draft.timezone,
      platform: draft.platform,
      target_mode: draft.target_mode,
      tg_recipients: draft.tg_recipients_text
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      wa_recipients: draft.wa_recipients_text
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      message_text: draft.message_text,
      parse_mode: draft.parse_mode,
      media_id: draft.media_id,
      enabled: draft.enabled,
    };

    setSaving(true);
    try {
      if (editingId) {
        await botHubFetch(`/schedules/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        void message.success('Schedule updated!');
      } else {
        await botHubFetch('/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        void message.success('Schedule created & armed on VPS!');
      }
      setDraft(EMPTY_DRAFT);
      setEditingId('');
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (job: ScheduleJobItem) => {
    try {
      await botHubFetch(`/schedules/${encodeURIComponent(job.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: job.name,
          schedule_type: job.schedule_type,
          run_at: job.run_at || '',
          daily_time: job.daily_time || '09:00',
          days_of_week: job.days_of_week || 'mon,tue,wed,thu,fri,sat,sun',
          timezone: job.timezone || 'Asia/Colombo',
          platform: job.platform,
          target_mode: job.target_mode || 'all',
          tg_recipients: job.tg_recipients || [],
          wa_recipients: job.wa_recipients || [],
          message_text: job.message_text || '',
          parse_mode: job.parse_mode || 'HTML',
          media_id: job.media_id || '',
          enabled: !job.enabled,
        }),
      });
      void message.success(job.enabled ? 'Schedule paused' : 'Schedule resumed');
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const runNow = async (job: ScheduleJobItem) => {
    setRunningId(job.id);
    try {
      const res = await botHubFetch<{ execution?: { summary?: string } }>(
        `/schedules/${encodeURIComponent(job.id)}/run-now`,
        { method: 'POST' },
      );
      void message.success(`Executed "${job.name}": ${res.execution?.summary || 'done'}`);
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Run failed');
    } finally {
      setRunningId('');
    }
  };

  const deleteJob = async (id: string) => {
    try {
      await botHubFetch(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (editingId === id) {
        setEditingId('');
        setDraft(EMPTY_DRAFT);
      }
      void message.success('Schedule deleted');
      await loadAll();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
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
        if (res.media?.id) setDraft((prev) => ({ ...prev, media_id: res.media?.id || '' }));
        void message.success(`Attached ${res.media?.original_name || 'file'}`);
        onSuccess?.({});
        await loadAll();
      } catch (err) {
        const errorObj = err instanceof Error ? err : new Error('Upload failed');
        void message.error(errorObj.message);
        onError?.(errorObj);
      }
    },
  };

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={12}>
        <Card
          title={editingId ? 'Edit Scheduled Task' : 'New Scheduled / Daily Task'}
          size="small"
          extra={
            editingId ? (
              <Button
                size="small"
                onClick={() => {
                  setEditingId('');
                  setDraft(EMPTY_DRAFT);
                }}
              >
                Cancel Edit
              </Button>
            ) : null
          }
        >
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Task Name
              </Typography.Text>
              <Input
                aria-label="Task Name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Daily Morning Speed Offer / Friday Renewal Alert"
              />
            </div>

            <div>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                Schedule Mode
              </Typography.Text>
              <Segmented
                block
                value={draft.schedule_type}
                onChange={(v) => setDraft({ ...draft, schedule_type: v as 'daily' | 'once' })}
                options={[
                  { label: 'Automatic Daily Sender', value: 'daily' },
                  { label: 'One-Time Date & Time', value: 'once' },
                ]}
              />
            </div>

            {draft.schedule_type === 'daily' ? (
              <>
                <Row gutter={12}>
                  <Col span={12}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Daily Send Time (HH:MM)
                    </Typography.Text>
                    <Input
                      aria-label="Daily Send Time"
                      type="time"
                      value={draft.daily_time}
                      onChange={(e) => setDraft({ ...draft, daily_time: e.target.value })}
                    />
                  </Col>
                  <Col span={12}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Timezone
                    </Typography.Text>
                    <Select
                      aria-label="Timezone"
                      style={{ width: '100%' }}
                      value={draft.timezone}
                      onChange={(v) => setDraft({ ...draft, timezone: v })}
                      options={[
                        { label: 'Asia/Colombo (+05:30)', value: 'Asia/Colombo' },
                        { label: 'Asia/Singapore (+08:00)', value: 'Asia/Singapore' },
                        { label: 'UTC (+00:00)', value: 'UTC' },
                      ]}
                    />
                  </Col>
                </Row>

                <div>
                  <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                    Repeat on Days
                  </Typography.Text>
                  <Space wrap size={6}>
                    {ALL_DAYS.map((d) => {
                      const active = draft.days_of_week.includes(d.id);
                      return (
                        <Button
                          key={d.id}
                          size="small"
                          type={active ? 'primary' : 'default'}
                          onClick={() => toggleDay(d.id)}
                        >
                          {d.label}
                        </Button>
                      );
                    })}
                  </Space>
                </div>
              </>
            ) : (
              <Row gutter={12}>
                <Col span={12}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Date &amp; Time to Send
                  </Typography.Text>
                  <Input
                    aria-label="One-time run date and time"
                    type="datetime-local"
                    value={draft.run_at}
                    onChange={(e) => setDraft({ ...draft, run_at: e.target.value })}
                  />
                </Col>
                <Col span={12}>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    Timezone
                  </Typography.Text>
                  <Select
                    aria-label="Timezone"
                    style={{ width: '100%' }}
                    value={draft.timezone}
                    onChange={(v) => setDraft({ ...draft, timezone: v })}
                    options={[
                      { label: 'Asia/Colombo (+05:30)', value: 'Asia/Colombo' },
                      { label: 'Asia/Singapore (+08:00)', value: 'Asia/Singapore' },
                      { label: 'UTC (+00:00)', value: 'UTC' },
                    ]}
                  />
                </Col>
              </Row>
            )}

            <Row gutter={12}>
              <Col span={12}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Delivery Bot
                </Typography.Text>
                <Select
                  aria-label="Delivery Bot"
                  style={{ width: '100%' }}
                  value={draft.platform}
                  onChange={(v) => setDraft({ ...draft, platform: v })}
                  options={[
                    { label: 'Both (Telegram + WhatsApp)', value: 'both' },
                    { label: 'Telegram Bot Only', value: 'telegram' },
                    { label: 'WhatsApp Bot Only', value: 'whatsapp' },
                  ]}
                />
              </Col>
              <Col span={12}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Target Audience
                </Typography.Text>
                <Select
                  aria-label="Target Audience"
                  style={{ width: '100%' }}
                  value={draft.target_mode}
                  onChange={(v) => setDraft({ ...draft, target_mode: v })}
                  options={[
                    { label: 'All Registered Clients', value: 'all' },
                    { label: 'Specific Recipients / Channels', value: 'selected' },
                  ]}
                />
              </Col>
            </Row>

            {draft.target_mode === 'selected' && (
              <Row gutter={12}>
                {draft.platform !== 'whatsapp' && (
                  <Col xs={24} sm={draft.platform === 'both' ? 12 : 24}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Telegram IDs / @Channels
                    </Typography.Text>
                    <Input
                      aria-label="Scheduled Telegram recipients"
                      value={draft.tg_recipients_text}
                      onChange={(e) => setDraft({ ...draft, tg_recipients_text: e.target.value })}
                      placeholder="@METRODENSVPN, 7994658110"
                    />
                  </Col>
                )}
                {draft.platform !== 'telegram' && (
                  <Col xs={24} sm={draft.platform === 'both' ? 12 : 24}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      WhatsApp Numbers
                    </Typography.Text>
                    <Input
                      aria-label="Scheduled WhatsApp recipients"
                      value={draft.wa_recipients_text}
                      onChange={(e) => setDraft({ ...draft, wa_recipients_text: e.target.value })}
                      placeholder="94777948231, 94711234567"
                    />
                  </Col>
                )}
              </Row>
            )}

            <div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                Message Text / Caption
              </Typography.Text>
              <Input.TextArea
                aria-label="Scheduled message text"
                rows={4}
                value={draft.message_text}
                onChange={(e) => setDraft({ ...draft, message_text: e.target.value })}
                placeholder="Good morning! Today ({date}) Metro Dens VIP servers are running smoothly..."
              />
              <Space wrap size={4} style={{ marginTop: 6 }}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Dynamic tokens:
                </Typography.Text>
                {DYNAMIC_TOKENS.map((tok) => (
                  <Button
                    key={tok}
                    size="small"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, message_text: `${prev.message_text}${tok}` }))
                    }
                  >
                    {tok}
                  </Button>
                ))}
              </Space>
            </div>

            <div>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
                Attach File (Optional)
              </Typography.Text>
              <Space style={{ width: '100%' }} wrap>
                <Upload {...uploadProps}>
                  <Button size="small" icon={<UploadOutlined aria-hidden />}>
                    Upload File
                  </Button>
                </Upload>
                <Select
                  aria-label="Select schedule media attachment"
                  style={{ minWidth: 220, flex: 1 }}
                  value={draft.media_id}
                  onChange={(v) => setDraft({ ...draft, media_id: v })}
                  options={[
                    { label: '— No attachment —', value: '' },
                    ...mediaList.map((m) => ({
                      label: `${m.original_name} (${formatHubBytes(m.size_bytes)})`,
                      value: m.id,
                    })),
                  ]}
                />
              </Space>
            </div>

            <Button
              type="primary"
              block
              icon={<CalendarOutlined aria-hidden />}
              loading={saving}
              onClick={() => void saveJob()}
            >
              {editingId ? 'Update Schedule' : 'Save & Arm Schedule'}
            </Button>
          </Space>
        </Card>
      </Col>

      <Col xs={24} xl={12}>
        <Card
          title={`Scheduled & Daily Automations (${jobs.length} total)`}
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
          {jobs.length === 0 ? (
            <Typography.Text type="secondary">
              No scheduled messages or daily senders yet. Create one on the left to automate
              announcements!
            </Typography.Text>
          ) : (
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              {jobs.map((j) => (
                <Card key={j.id} size="small" type="inner">
                  <Space direction="vertical" style={{ width: '100%' }} size={8}>
                    <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
                      <div>
                        <Typography.Text strong>{j.name}</Typography.Text>
                        <div>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {j.schedule_type === 'daily'
                              ? `Daily at ${j.daily_time || '09:00'} (${j.days_of_week || 'all'}) · ${j.timezone || 'Asia/Colombo'}`
                              : `One-time: ${j.run_at || '—'} (${j.timezone || 'Asia/Colombo'})`}
                          </Typography.Text>
                        </div>
                      </div>
                      <Space size={4}>
                        <Tag
                          color={
                            j.platform === 'telegram'
                              ? 'blue'
                              : j.platform === 'whatsapp'
                                ? 'green'
                                : 'purple'
                          }
                        >
                          {j.platform.toUpperCase()}
                        </Tag>
                        <Tag color={j.enabled ? 'green' : 'gold'}>
                          {j.enabled ? 'Active' : 'Paused'}
                        </Tag>
                      </Space>
                    </Space>

                    <Typography.Paragraph
                      style={{
                        margin: 0,
                        whiteSpace: 'pre-wrap',
                        fontSize: 12.5,
                        padding: '6px 8px',
                        borderRadius: 6,
                        background: 'rgba(128,128,128,0.1)',
                      }}
                    >
                      {j.message_text || '[File only]'}
                    </Typography.Paragraph>

                    {j.media && (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Attachment: {j.media.original_name}
                      </Typography.Text>
                    )}

                    <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Runs: <strong>{j.run_count ?? 0}</strong>
                        {j.last_summary ? ` · Last: ${j.last_summary}` : ''}
                        {j.last_run_at ? ` (${formatHubTime(j.last_run_at)})` : ''}
                      </Typography.Text>
                      <Space size={6}>
                        <Button
                          size="small"
                          type="primary"
                          icon={<ThunderboltOutlined aria-hidden />}
                          loading={runningId === j.id}
                          onClick={() => void runNow(j)}
                        >
                          Run Now
                        </Button>
                        <Button
                          size="small"
                          icon={
                            j.enabled ? (
                              <PauseCircleOutlined aria-hidden />
                            ) : (
                              <PlayCircleOutlined aria-hidden />
                            )
                          }
                          onClick={() => void toggleEnabled(j)}
                        >
                          {j.enabled ? 'Pause' : 'Resume'}
                        </Button>
                        <Button
                          size="small"
                          aria-label={`Edit schedule ${j.name}`}
                          icon={<EditOutlined aria-hidden />}
                          onClick={() => startEdit(j)}
                        />
                        <Popconfirm
                          title={`Delete "${j.name}"?`}
                          onConfirm={() => void deleteJob(j.id)}
                        >
                          <Button
                            size="small"
                            danger
                            aria-label={`Delete schedule ${j.name}`}
                            icon={<DeleteOutlined aria-hidden />}
                          />
                        </Popconfirm>
                      </Space>
                    </Space>
                  </Space>
                </Card>
              ))}
            </Space>
          )}
        </Card>
      </Col>
    </Row>
  );
}
