import { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  message,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';

import { botHubFetch, type ScheduleJobItem } from './botHubApi';

interface ScheduleFormValues {
  name: string;
  schedule_type: 'once' | 'daily';
  run_at?: string;
  daily_time?: string;
  days_of_week?: string;
  timezone?: string;
  platform: 'telegram' | 'whatsapp' | 'both';
  message_text: string;
  enabled: boolean;
}

export default function BotSchedulerTab() {
  const [jobs, setJobs] = useState<ScheduleJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduleJobItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<ScheduleFormValues>();

  const fetchJobs = useCallback(async () => {
    const res = await botHubFetch<{ jobs?: ScheduleJobItem[] }>('/schedules');
    return res.jobs ?? [];
  }, []);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      setJobs(await fetchJobs());
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to load schedules');
    } finally {
      setLoading(false);
    }
  }, [fetchJobs]);

  useEffect(() => {
    let active = true;
    void fetchJobs()
      .then((list) => {
        if (active) setJobs(list);
      })
      .catch((err: unknown) => {
        if (active) {
          void message.error(err instanceof Error ? err.message : 'Failed to load schedules');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchJobs]);

  const openNew = () => {
    setEditing(null);
    form.setFieldsValue({
      name: '',
      schedule_type: 'daily',
      daily_time: '09:00',
      days_of_week: 'mon,tue,wed,thu,fri,sat,sun',
      timezone: 'Asia/Colombo',
      platform: 'both',
      message_text: '',
      enabled: true,
    });
    setModalOpen(true);
  };

  const openEdit = (job: ScheduleJobItem) => {
    setEditing(job);
    form.setFieldsValue({
      name: job.name,
      schedule_type: job.schedule_type,
      run_at: job.run_at || '',
      daily_time: job.daily_time || '09:00',
      days_of_week: job.days_of_week || 'mon,tue,wed,thu,fri,sat,sun',
      timezone: job.timezone || 'Asia/Colombo',
      platform: job.platform,
      message_text: job.message_text || '',
      enabled: job.enabled,
    });
    setModalOpen(true);
  };

  const saveJob = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const payload = { ...values, target_mode: 'all', parse_mode: 'HTML', media_id: '' };
      if (editing) {
        await botHubFetch(`/schedules/${encodeURIComponent(editing.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await botHubFetch('/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      void message.success(editing ? 'Schedule updated' : 'Schedule created');
      setModalOpen(false);
      await loadJobs();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleJob = async (job: ScheduleJobItem, enabled: boolean) => {
    try {
      await botHubFetch(`/schedules/${encodeURIComponent(job.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ ...job, enabled }),
      });
      await loadJobs();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Toggle failed');
    }
  };

  const runNow = async (job: ScheduleJobItem) => {
    try {
      await botHubFetch(`/schedules/${encodeURIComponent(job.id)}/run-now`, { method: 'POST' });
      void message.success(`Triggered "${job.name}"`);
      await loadJobs();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Run failed');
    }
  };

  const deleteJob = async (id: string) => {
    try {
      await botHubFetch(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
      void message.success('Schedule deleted');
      await loadJobs();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const columns: TableColumnsType<ScheduleJobItem> = [
    { title: 'Name', dataIndex: 'name', key: 'name' },
    {
      title: 'Platform',
      dataIndex: 'platform',
      key: 'platform',
      render: (p: string) => (
        <Tag color={p === 'both' ? 'purple' : p === 'telegram' ? 'blue' : 'green'}>{p}</Tag>
      ),
    },
    {
      title: 'Schedule',
      key: 'schedule',
      render: (_, j) =>
        j.schedule_type === 'once'
          ? `Once: ${j.run_at || '—'}`
          : `Daily ${j.daily_time || '09:00'} (${j.days_of_week || 'all'})`,
    },
    {
      title: 'Enabled',
      dataIndex: 'enabled',
      key: 'enabled',
      render: (en: boolean, row) => (
        <Switch
          aria-label={`Enable schedule ${row.name}`}
          checked={en}
          onChange={(val) => void toggleJob(row, val)}
        />
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => (
        <Space size={6}>
          <Button
            size="small"
            icon={<PlayCircleOutlined aria-hidden />}
            onClick={() => void runNow(row)}
          >
            Run
          </Button>
          <Button
            size="small"
            aria-label={`Edit schedule ${row.name}`}
            icon={<EditOutlined aria-hidden />}
            onClick={() => openEdit(row)}
          />
          <Popconfirm title="Delete schedule?" onConfirm={() => void deleteJob(row.id)}>
            <Button
              size="small"
              danger
              aria-label={`Delete schedule ${row.name}`}
              icon={<DeleteOutlined aria-hidden />}
            />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const schedType = Form.useWatch('schedule_type', form);

  return (
    <Card
      title="Scheduled Campaigns"
      size="small"
      extra={
        <Space>
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden />}
            loading={loading}
            onClick={() => void loadJobs()}
          >
            Refresh
          </Button>
          <Button size="small" type="primary" icon={<PlusOutlined aria-hidden />} onClick={openNew}>
            New Schedule
          </Button>
        </Space>
      }
    >
      <Table<ScheduleJobItem>
        rowKey="id"
        columns={columns}
        dataSource={jobs}
        loading={loading}
        size="small"
        pagination={{ pageSize: 10 }}
      />

      <Modal
        title={editing ? `Edit Schedule — ${editing.name}` : 'New Scheduled Campaign'}
        open={modalOpen}
        confirmLoading={saving}
        onCancel={() => setModalOpen(false)}
        onOk={() => void saveJob()}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="Name" rules={[{ required: true }]}>
            <Input placeholder="Daily promo reminder" />
          </Form.Item>
          <Form.Item name="platform" label="Platform" rules={[{ required: true }]}>
            <Select
              options={[
                { label: 'Telegram + WhatsApp', value: 'both' },
                { label: 'Telegram Only', value: 'telegram' },
                { label: 'WhatsApp Only', value: 'whatsapp' },
              ]}
            />
          </Form.Item>
          <Form.Item name="schedule_type" label="Type" rules={[{ required: true }]}>
            <Select
              options={[
                { label: 'Recurring Daily / Weekdays', value: 'daily' },
                { label: 'One-Time', value: 'once' },
              ]}
            />
          </Form.Item>
          {schedType === 'once' ? (
            <Form.Item name="run_at" label="Run At (ISO e.g. 2026-12-10T09:00)">
              <Input placeholder="2026-12-10T09:00" />
            </Form.Item>
          ) : (
            <>
              <Form.Item name="daily_time" label="Time (HH:MM)">
                <Input placeholder="09:00" />
              </Form.Item>
              <Form.Item name="days_of_week" label="Days of Week">
                <Input placeholder="mon,tue,wed,thu,fri,sat,sun" />
              </Form.Item>
            </>
          )}
          <Form.Item name="timezone" label="Timezone">
            <Input placeholder="Asia/Colombo" />
          </Form.Item>
          <Form.Item
            name="message_text"
            label="Message (supports {date}, {time}, {day}, {bot_name})"
          >
            <Input.TextArea rows={4} />
          </Form.Item>
          <Form.Item name="enabled" label="Enabled" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
