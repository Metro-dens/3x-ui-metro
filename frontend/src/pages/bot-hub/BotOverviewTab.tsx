import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Input,
  Modal,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  CodeOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
} from '@ant-design/icons';

import {
  botHubFetch,
  formatHubBytes,
  formatHubUptime,
  type BotServiceStatus,
  type OrderRecord,
  type OverviewData,
} from './botHubApi';

interface BotOverviewTabProps {
  onError?: (err: string | null) => void;
}

const MODE_COLORS: Record<string, string> = {
  online: 'green',
  hold: 'gold',
  offline: 'red',
};

export default function BotOverviewTab({ onError }: BotOverviewTabProps) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [busyAction, setBusyAction] = useState<string>('');
  const [logModal, setLogModal] = useState<{ open: boolean; bot: string; lines: string }>({
    open: false,
    bot: '',
    lines: '',
  });
  const [holdModal, setHoldModal] = useState<{
    open: boolean;
    bot: 'telegram' | 'whatsapp';
    text: string;
  }>({ open: false, bot: 'telegram', text: '' });
  const [rejectModal, setRejectModal] = useState<{
    open: boolean;
    order: OrderRecord | null;
    reason: string;
  }>({ open: false, order: null, reason: '' });

  const fetchOverviewAndOrders = useCallback(async () => {
    const [ov, ord] = await Promise.all([
      botHubFetch<OverviewData>('/overview'),
      botHubFetch<{ orders?: OrderRecord[] }>('/orders?limit=100'),
    ]);
    return { ov, ordList: ord.orders ?? ov.recent_orders ?? [] };
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const { ov, ordList } = await fetchOverviewAndOrders();
      setOverview(ov);
      setOrders(ordList);
      onError?.(null);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to load Bot Hub overview');
    } finally {
      setLoading(false);
    }
  }, [fetchOverviewAndOrders, onError]);

  useEffect(() => {
    let active = true;
    void fetchOverviewAndOrders()
      .then(({ ov, ordList }) => {
        if (!active) return;
        setOverview(ov);
        setOrders(ordList);
        onError?.(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        onError?.(err instanceof Error ? err.message : 'Failed to load Bot Hub overview');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOverviewAndOrders, onError]);

  const controlBot = async (
    bot: 'telegram' | 'whatsapp',
    action: 'online' | 'hold' | 'offline' | 'restart',
    holdMessage?: string,
  ) => {
    setBusyAction(`${bot}:${action}`);
    try {
      await botHubFetch(`/bots/${bot}/control`, {
        method: 'POST',
        body: JSON.stringify({ action, hold_message: holdMessage }),
      });
      void message.success(`${bot.toUpperCase()} -> ${action}`);
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Bot control failed');
    } finally {
      setBusyAction('');
    }
  };

  const openLogs = async (bot: 'telegram' | 'whatsapp') => {
    setLogModal({ open: true, bot, lines: 'Loading logs...' });
    try {
      const res = await botHubFetch<{ logs?: string }>(`/bots/${bot}/logs?lines=120`);
      setLogModal({ open: true, bot, lines: res.logs || '(no logs)' });
    } catch (err) {
      setLogModal({
        open: true,
        bot,
        lines: err instanceof Error ? err.message : 'Failed to fetch logs',
      });
    }
  };

  const approveOrder = async (order: OrderRecord) => {
    setBusyAction(`approve:${order.bot}:${order.order_id}`);
    try {
      await botHubFetch(`/orders/${order.bot}/${encodeURIComponent(order.order_id)}/approve`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      void message.success(`Approved ${order.order_id}`);
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Order approval failed');
    } finally {
      setBusyAction('');
    }
  };

  const rejectOrder = async () => {
    if (!rejectModal.order) return;
    const target = rejectModal.order;
    setBusyAction(`reject:${target.bot}:${target.order_id}`);
    try {
      await botHubFetch(`/orders/${target.bot}/${encodeURIComponent(target.order_id)}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectModal.reason }),
      });
      void message.success(`Rejected ${target.order_id}`);
      setRejectModal({ open: false, order: null, reason: '' });
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Order rejection failed');
    } finally {
      setBusyAction('');
    }
  };

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'all') return orders;
    return orders.filter((o) => (o.status || '').toLowerCase() === orderFilter);
  }, [orders, orderFilter]);

  const orderColumns: TableColumnsType<OrderRecord> = [
    {
      title: 'Order',
      dataIndex: 'order_id',
      key: 'order_id',
      render: (id: string, row) => (
        <Space size={6}>
          <Tag color={row.bot === 'telegram' ? 'blue' : 'green'}>
            {row.bot === 'telegram' ? 'TG' : 'WA'}
          </Tag>
          <Typography.Text code>{id}</Typography.Text>
          {row.order_type === 'renew' && <Tag color="purple">Renew</Tag>}
        </Space>
      ),
    },
    {
      title: 'Customer',
      key: 'customer',
      render: (_, row) => row.username || row.phone || String(row.user_id || '—'),
    },
    {
      title: 'Package / Plan',
      key: 'plan',
      render: (_, row) => (
        <span>
          {row.package_name || '—'}
          {row.plan_label ? ` · ${row.plan_label}` : ''}
        </span>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (st: string) => {
        const lower = (st || '').toLowerCase();
        const color = lower === 'approved' ? 'green' : lower === 'rejected' ? 'red' : 'gold';
        return <Tag color={color}>{st || 'pending'}</Tag>;
      },
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => {
        if ((row.status || '').toLowerCase() !== 'pending') {
          return (
            <Typography.Text type="secondary">
              {row.xui_email || row.email || row.target_email || '—'}
            </Typography.Text>
          );
        }
        return (
          <Space size={6}>
            <Popconfirm
              title={`Approve ${row.order_id}?`}
              description={
                row.order_type === 'renew'
                  ? `Extends ${row.target_email || 'existing client'} via 3x-ui API.`
                  : 'Provisions client via 3x-ui API and sends config + .mv file.'
              }
              onConfirm={() => void approveOrder(row)}
            >
              <Button
                type="primary"
                size="small"
                icon={<CheckOutlined aria-hidden />}
                loading={busyAction === `approve:${row.bot}:${row.order_id}`}
              >
                Approve
              </Button>
            </Popconfirm>
            <Button
              danger
              size="small"
              icon={<CloseOutlined aria-hidden />}
              onClick={() => setRejectModal({ open: true, order: row, reason: '' })}
            >
              Reject
            </Button>
          </Space>
        );
      },
    },
  ];

  const renderBotCard = (
    title: string,
    bot: 'telegram' | 'whatsapp',
    status?: BotServiceStatus,
  ) => {
    const mode = (status?.mode || (status?.active ? 'online' : 'offline')).toLowerCase();
    return (
      <Card
        title={title}
        extra={<Tag color={MODE_COLORS[mode] || 'default'}>{mode.toUpperCase()}</Tag>}
        size="small"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Row gutter={12}>
            <Col span={8}>
              <Statistic title="Uptime" value={formatHubUptime(status?.uptime_seconds)} />
            </Col>
            <Col span={8}>
              <Statistic title="RAM" value={formatHubBytes(status?.memory_bytes)} />
            </Col>
            <Col span={8}>
              <Statistic
                title={bot === 'whatsapp' ? 'Bridge' : 'State'}
                value={
                  bot === 'whatsapp'
                    ? status?.bridge_connected
                      ? 'Paired'
                      : 'Disconnected'
                    : status?.active
                      ? 'Active'
                      : 'Stopped'
                }
              />
            </Col>
          </Row>
          <Space wrap size={6}>
            <Button
              size="small"
              type={mode === 'online' ? 'primary' : 'default'}
              icon={<PlayCircleOutlined aria-hidden />}
              loading={busyAction === `${bot}:online`}
              onClick={() => void controlBot(bot, 'online')}
            >
              Online
            </Button>
            <Button
              size="small"
              icon={<PauseCircleOutlined aria-hidden />}
              loading={busyAction === `${bot}:hold`}
              onClick={() => setHoldModal({ open: true, bot, text: status?.hold_message || '' })}
            >
              Hold
            </Button>
            <Button
              size="small"
              danger
              icon={<PoweroffOutlined aria-hidden />}
              loading={busyAction === `${bot}:offline`}
              onClick={() => void controlBot(bot, 'offline')}
            >
              Offline
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined aria-hidden />}
              loading={busyAction === `${bot}:restart`}
              onClick={() => void controlBot(bot, 'restart')}
            >
              Restart
            </Button>
            <Button
              size="small"
              icon={<CodeOutlined aria-hidden />}
              onClick={() => void openLogs(bot)}
            >
              Logs
            </Button>
          </Space>
        </Space>
      </Card>
    );
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          {renderBotCard('Telegram Bot (MetroVpnTBot)', 'telegram', overview?.telegram)}
        </Col>
        <Col xs={24} lg={12}>
          {renderBotCard('WhatsApp Bot (MetroVpnWABot)', 'whatsapp', overview?.whatsapp)}
        </Col>
      </Row>

      <Row gutter={[12, 12]}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="TG Users" value={overview?.counts?.telegram_users ?? 0} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="WA Users" value={overview?.counts?.whatsapp_users ?? 0} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="Pending Orders" value={overview?.counts?.pending_orders ?? 0} />
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="Scheduled Jobs" value={overview?.counts?.scheduled_jobs ?? 0} />
          </Card>
        </Col>
      </Row>

      <Card
        title="Orders (Telegram & WhatsApp)"
        size="small"
        extra={
          <Space>
            <Segmented
              size="small"
              value={orderFilter}
              onChange={(val) => setOrderFilter(String(val))}
              options={[
                { label: 'All', value: 'all' },
                { label: 'Pending', value: 'pending' },
                { label: 'Approved', value: 'approved' },
                { label: 'Rejected', value: 'rejected' },
              ]}
            />
            <Button
              size="small"
              icon={<ReloadOutlined aria-hidden />}
              loading={loading}
              onClick={() => void loadData()}
            >
              Refresh
            </Button>
          </Space>
        }
      >
        <Table<OrderRecord>
          rowKey={(r) => `${r.bot}:${r.order_id}`}
          columns={orderColumns}
          dataSource={filteredOrders}
          loading={loading}
          size="small"
          pagination={{ pageSize: 10 }}
          scroll={{ x: 720 }}
        />
      </Card>

      <Modal
        title={`Logs — ${logModal.bot.toUpperCase()}`}
        open={logModal.open}
        width={820}
        footer={null}
        onCancel={() => setLogModal({ open: false, bot: '', lines: '' })}
      >
        <pre className="bot-hub-log-pre">{logModal.lines}</pre>
      </Modal>

      <Modal
        title={`Put ${holdModal.bot.toUpperCase()} on Hold`}
        open={holdModal.open}
        onCancel={() => setHoldModal({ ...holdModal, open: false })}
        onOk={() => {
          setHoldModal({ ...holdModal, open: false });
          void controlBot(holdModal.bot, 'hold', holdModal.text);
        }}
      >
        <Input.TextArea
          aria-label="Hold message"
          rows={4}
          value={holdModal.text}
          onChange={(e) => setHoldModal({ ...holdModal, text: e.target.value })}
          placeholder="Optional maintenance / hold message shown to customers"
        />
      </Modal>

      <Modal
        title={`Reject Order ${rejectModal.order?.order_id || ''}`}
        open={rejectModal.open}
        okText="Reject Order"
        okButtonProps={{ danger: true, loading: busyAction.startsWith('reject:') }}
        onCancel={() => setRejectModal({ open: false, order: null, reason: '' })}
        onOk={() => void rejectOrder()}
      >
        <Input.TextArea
          aria-label="Rejection reason"
          rows={3}
          value={rejectModal.reason}
          onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
          placeholder="Optional rejection reason sent to the customer"
        />
      </Modal>
    </Space>
  );
}
