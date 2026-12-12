import { useCallback, useEffect, useState } from 'react';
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
  FileAddOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  ReloadOutlined,
  UserAddOutlined,
} from '@ant-design/icons';

import {
  botHubFetch,
  formatHubTime,
  formatHubUptime,
  type BotServiceStatus,
  type OrderRecord,
  type OverviewData,
} from './botHubApi';

interface BotOverviewTabProps {
  onError?: (err: string | null) => void;
}

function renderModeTag(mode?: string) {
  const m = (mode || 'offline').toLowerCase();
  if (m === 'online') return <Tag color="green">Online</Tag>;
  if (m === 'hold') return <Tag color="gold">On Hold</Tag>;
  return <Tag color="red">Offline</Tag>;
}

export default function BotOverviewTab({ onError }: BotOverviewTabProps) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [busyAction, setBusyAction] = useState<string>('');

  const [holdDrafts, setHoldDrafts] = useState<{ telegram?: string; whatsapp?: string }>({});
  const [logBot, setLogBot] = useState<'telegram' | 'whatsapp'>('telegram');
  const [logLines, setLogLines] = useState<string[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);

  const [rejectModal, setRejectModal] = useState<{
    open: boolean;
    order: OrderRecord | null;
    reason: string;
  }>({ open: false, order: null, reason: '' });

  const [registerModal, setRegisterModal] = useState<{
    open: boolean;
    platform: 'whatsapp' | 'telegram';
    identifier: string;
    name: string;
    username: string;
    email: string;
  }>({ open: false, platform: 'whatsapp', identifier: '', name: '', username: '', email: '' });

  const [orderModal, setOrderModal] = useState<{
    open: boolean;
    platform: 'whatsapp' | 'telegram';
    identifier: string;
    isp: string;
    pkg_name: string;
    plan_label: string;
    plan_price: string;
    pay_method: string;
    status: 'approved' | 'pending';
    email: string;
    vless_link: string;
  }>({
    open: false,
    platform: 'whatsapp',
    identifier: '',
    isp: '',
    pkg_name: '',
    plan_label: '',
    plan_price: '',
    pay_method: 'Manual',
    status: 'approved',
    email: '',
    vless_link: '',
  });

  const fetchOverviewAndOrders = useCallback(async () => {
    const [ov, ord] = await Promise.all([
      botHubFetch<OverviewData>('/overview'),
      botHubFetch<{ orders?: OrderRecord[] }>('/orders?limit=25'),
    ]);
    return { ov, ordList: ord.orders ?? [] };
  }, []);

  const fetchLogs = useCallback(async (bot: 'telegram' | 'whatsapp') => {
    const res = await botHubFetch<{ lines?: string[] }>(`/bots/${bot}/logs?lines=80`);
    return res.lines ?? [];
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

  const loadLogs = useCallback(
    async (bot: 'telegram' | 'whatsapp') => {
      setLoadingLogs(true);
      try {
        setLogLines(await fetchLogs(bot));
      } catch (err) {
        setLogLines([
          `Error loading logs: ${err instanceof Error ? err.message : 'Unknown error'}`,
        ]);
      } finally {
        setLoadingLogs(false);
      }
    },
    [fetchLogs],
  );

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

  useEffect(() => {
    let active = true;
    void fetchLogs(logBot)
      .then((lines) => {
        if (active) setLogLines(lines);
      })
      .catch((err: unknown) => {
        if (active) {
          setLogLines([
            `Error loading logs: ${err instanceof Error ? err.message : 'Unknown error'}`,
          ]);
        }
      })
      .finally(() => {
        if (active) setLoadingLogs(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLogs, logBot]);

  const tgHoldValue = holdDrafts.telegram ?? overview?.telegram?.hold_message ?? '';
  const waHoldValue = holdDrafts.whatsapp ?? overview?.whatsapp?.hold_message ?? '';

  const controlBot = async (
    bot: 'telegram' | 'whatsapp',
    action: 'online' | 'hold' | 'offline' | 'restart',
  ) => {
    setBusyAction(`${bot}:${action}`);
    try {
      const holdMsg = bot === 'telegram' ? tgHoldValue : waHoldValue;
      await botHubFetch(`/bots/${bot}/control`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          hold_message: action === 'hold' ? holdMsg : undefined,
        }),
      });
      void message.success(
        `${bot === 'telegram' ? 'Telegram' : 'WhatsApp'} bot switched to ${action.toUpperCase()}`,
      );
      await Promise.all([loadData(), loadLogs(bot)]);
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Bot control failed');
    } finally {
      setBusyAction('');
    }
  };

  const approveOrder = async (order: OrderRecord) => {
    setBusyAction(`approve:${order.platform}:${order.order_id}`);
    try {
      const res = await botHubFetch<{ order_type?: string; xui_email?: string }>(
        `/orders/${encodeURIComponent(order.platform)}/${encodeURIComponent(order.order_id)}/approve`,
        { method: 'POST' },
      );
      void message.success(
        `Approved ${order.order_id} (${res.order_type === 'renew' ? 'Renewed' : 'Provisioned'} ${res.xui_email || ''})`,
      );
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
    setBusyAction(`reject:${target.platform}:${target.order_id}`);
    try {
      await botHubFetch(
        `/orders/${encodeURIComponent(target.platform)}/${encodeURIComponent(target.order_id)}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: rejectModal.reason.trim() }),
        },
      );
      void message.success(`Rejected ${target.order_id} and notified customer`);
      setRejectModal({ open: false, order: null, reason: '' });
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Order rejection failed');
    } finally {
      setBusyAction('');
    }
  };

  const filteredOrders =
    orderFilter === 'all'
      ? orders
      : orders.filter((o) => (o.status || '').toLowerCase() === orderFilter);

  const orderColumns: TableColumnsType<OrderRecord> = [
    {
      title: 'Order',
      dataIndex: 'order_id',
      key: 'order_id',
      render: (id: string, row) => (
        <Space direction="vertical" size={2}>
          <Typography.Text code>{id}</Typography.Text>
          {row.order_type === 'renew' && <Tag color="purple">Renew</Tag>}
        </Space>
      ),
    },
    {
      title: 'Bot',
      dataIndex: 'platform',
      key: 'platform',
      render: (p: string) => (
        <Tag color={p === 'telegram' ? 'blue' : 'green'}>{p === 'telegram' ? 'TG' : 'WA'}</Tag>
      ),
    },
    {
      title: 'Plan & Customer',
      key: 'plan',
      render: (_, row) => (
        <div>
          <div>{row.plan || row.package || '—'}</div>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            {row.customer || '—'}
          </Typography.Text>
        </div>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (st: string) => {
        const lower = (st || '').toLowerCase();
        const color = lower === 'approved' ? 'green' : lower === 'pending' ? 'gold' : 'red';
        return <Tag color={color}>{st || 'pending'}</Tag>;
      },
    },
    {
      title: 'Time',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (ts?: number) => (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {formatHubTime(ts)}
        </Typography.Text>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, row) => {
        if ((row.status || '').toLowerCase() !== 'pending') {
          return (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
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
                loading={busyAction === `approve:${row.platform}:${row.order_id}`}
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
    label: string,
    bot: 'telegram' | 'whatsapp',
    status?: BotServiceStatus,
  ) => {
    const holdVal = bot === 'telegram' ? tgHoldValue : waHoldValue;
    return (
      <Card
        size="small"
        title={
          <Space size={8}>
            <Tag color={bot === 'telegram' ? 'blue' : 'green'}>{label}</Tag>
            <span>{status?.bot_name || ''}</span>
          </Space>
        }
        extra={renderModeTag(status?.mode)}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {status?.service_name || '—'} · PID {status?.pid || '—'} · Up{' '}
            {formatHubUptime(status?.uptime_seconds)} ·{' '}
            {status?.memory_mb ? `${status.memory_mb} MB` : '—'}
          </Typography.Text>

          {bot === 'whatsapp' && status?.wa_bridge && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '6px 10px',
                borderRadius: 8,
                border: '1px solid rgba(128,128,128,0.25)',
                fontSize: 12.5,
              }}
            >
              <span>
                Baileys Socket:{' '}
                <Tag color={status.wa_bridge.connected ? 'green' : 'gold'}>
                  {status.wa_bridge.connected
                    ? 'Connected'
                    : status.wa_bridge.status || 'Unreachable'}
                </Tag>
              </span>
              <Typography.Text type="secondary">+{status.bot_number || '—'}</Typography.Text>
            </div>
          )}

          <Space wrap size={6}>
            <Button
              size="small"
              type={status?.mode === 'online' ? 'primary' : 'default'}
              icon={<PlayCircleOutlined aria-hidden />}
              loading={busyAction === `${bot}:online`}
              disabled={Boolean(busyAction)}
              onClick={() => void controlBot(bot, 'online')}
            >
              Online
            </Button>
            <Button
              size="small"
              icon={<PauseCircleOutlined aria-hidden />}
              loading={busyAction === `${bot}:hold`}
              disabled={Boolean(busyAction)}
              onClick={() => void controlBot(bot, 'hold')}
            >
              Put On Hold
            </Button>
            <Button
              size="small"
              danger
              icon={<PoweroffOutlined aria-hidden />}
              loading={busyAction === `${bot}:offline`}
              disabled={Boolean(busyAction)}
              onClick={() => void controlBot(bot, 'offline')}
            >
              Offline
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined aria-hidden />}
              loading={busyAction === `${bot}:restart`}
              disabled={Boolean(busyAction)}
              onClick={() => void controlBot(bot, 'restart')}
            >
              Restart
            </Button>
          </Space>

          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              On-Hold / Maintenance Auto-Reply Message
            </Typography.Text>
            <Input.TextArea
              aria-label={`${label} on-hold message`}
              rows={3}
              style={{ marginTop: 4 }}
              value={holdVal}
              onChange={(e) => setHoldDrafts((prev) => ({ ...prev, [bot]: e.target.value }))}
              placeholder="Message sent to customers while bot is On Hold..."
            />
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              When On Hold, the bot stays connected (admin &amp; broadcast still work) while
              customers get this notice.
            </Typography.Text>
          </div>
        </Space>
      </Card>
    );
  };

  const stats = overview?.stats;
  const xui = overview?.xui;

  const registerClient = async () => {
    if (!registerModal.identifier.trim()) {
      message.warning(
        registerModal.platform === 'whatsapp'
          ? 'Enter a WhatsApp mobile number (e.g. 94771234567 or 0771234567)'
          : 'Enter a numeric Telegram User ID',
      );
      return;
    }
    setBusyAction('register-client');
    try {
      const res = await botHubFetch<{ ok?: boolean; id?: string; platform?: string }>(
        '/clients/register',
        {
          method: 'POST',
          body: JSON.stringify({
            platform: registerModal.platform,
            identifier: registerModal.identifier.trim(),
            name: registerModal.name.trim(),
            username: registerModal.username.trim(),
            email: registerModal.email.trim(),
          }),
        },
      );
      message.success(
        `Registered ${res?.platform || registerModal.platform} client: ${res?.id || registerModal.identifier.trim()}`,
      );
      setRegisterModal({
        open: false,
        platform: 'whatsapp',
        identifier: '',
        name: '',
        username: '',
        email: '',
      });
      await loadData();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Failed to register client');
    } finally {
      setBusyAction('');
    }
  };

  const createManualOrder = async () => {
    if (!orderModal.identifier.trim()) {
      void message.warning(
        orderModal.platform === 'whatsapp'
          ? 'Enter a WhatsApp mobile number (e.g. 94771234567 or 0771234567)'
          : 'Enter a numeric Telegram User ID',
      );
      return;
    }
    setBusyAction('create-manual-order');
    try {
      const res = await botHubFetch<{
        ok?: boolean;
        order_id?: string;
        platform?: string;
        status?: string;
      }>('/orders/manual', {
        method: 'POST',
        body: JSON.stringify({
          platform: orderModal.platform,
          identifier: orderModal.identifier.trim(),
          isp: orderModal.isp.trim() || 'Manual',
          pkg_name: orderModal.pkg_name.trim() || 'Manual Package',
          plan_label: orderModal.plan_label.trim() || '100 GB • 30D',
          plan_price: orderModal.plan_price.trim() || '0',
          pay_method: orderModal.pay_method.trim() || 'Manual',
          status: orderModal.status,
          email: orderModal.email.trim(),
          vless_link: orderModal.vless_link.trim(),
        }),
      });
      void message.success(
        `Created ${res?.platform || orderModal.platform} order ${res?.order_id || ''} (${res?.status || orderModal.status})`,
      );
      setOrderModal({
        open: false,
        platform: 'whatsapp',
        identifier: '',
        isp: '',
        pkg_name: '',
        plan_label: '',
        plan_price: '',
        pay_method: 'Manual',
        status: 'approved',
        email: '',
        vless_link: '',
      });
      await loadData();
    } catch (err) {
      void message.error(err instanceof Error ? err.message : 'Failed to create manual order');
    } finally {
      setBusyAction('');
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={16}>
      <Space style={{ justifyContent: 'space-between', width: '100%' }} wrap>
        <Typography.Text type="secondary">
          Live power control, On-Hold mode, service health, logs, and recent orders across both
          bots.
        </Typography.Text>
        <Space>
          <Button
            size="small"
            type="primary"
            icon={<UserAddOutlined aria-hidden />}
            onClick={() =>
              setRegisterModal({
                open: true,
                platform: 'whatsapp',
                identifier: '',
                name: '',
                username: '',
                email: '',
              })
            }
          >
            Register Client
          </Button>
          <Button
            size="small"
            icon={<FileAddOutlined aria-hidden />}
            onClick={() =>
              setOrderModal({
                open: true,
                platform: 'whatsapp',
                identifier: '',
                isp: '',
                pkg_name: '',
                plan_label: '',
                plan_price: '',
                pay_method: 'Manual',
                status: 'approved',
                email: '',
                vless_link: '',
              })
            }
          >
            Add Order
          </Button>
          <Button
            size="small"
            icon={<ReloadOutlined aria-hidden />}
            loading={loading}
            onClick={() => {
              void loadData();
              void loadLogs(logBot);
            }}
          >
            Refresh Live Status
          </Button>
        </Space>
      </Space>

      <Row gutter={[12, 12]}>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="Total Clients" value={stats?.total_clients ?? 0} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              TG: {stats?.telegram_clients ?? 0} · WA: {stats?.whatsapp_clients ?? 0}
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="Active Schedules" value={stats?.active_schedules ?? 0} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {stats?.daily_automations ?? 0} automatic daily senders
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Statistic title="Pending Orders" value={stats?.pending_orders ?? 0} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {stats?.recent_approved_orders ?? 0} recent approved
            </Typography.Text>
          </Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card size="small">
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              Xray / 3x-ui Core
            </Typography.Text>
            <div style={{ margin: '8px 0' }}>
              {renderModeTag(xui?.online ? 'online' : 'offline')}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Service: {xui?.service_name || 'x-ui'}
            </Typography.Text>
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          {renderBotCard('Telegram Bot', 'telegram', overview?.telegram)}
        </Col>
        <Col xs={24} lg={12}>
          {renderBotCard('WhatsApp Bot', 'whatsapp', overview?.whatsapp)}
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={11}>
          <Card
            size="small"
            title={
              <Space size={6}>
                <CodeOutlined aria-hidden /> Live Service Logs
              </Space>
            }
            extra={
              <Space size={6}>
                <Segmented
                  size="small"
                  value={logBot}
                  onChange={(v) => setLogBot(v as 'telegram' | 'whatsapp')}
                  options={[
                    { label: 'Telegram', value: 'telegram' },
                    { label: 'WhatsApp', value: 'whatsapp' },
                  ]}
                />
                <Button
                  size="small"
                  aria-label="Refresh service logs"
                  icon={<ReloadOutlined aria-hidden />}
                  loading={loadingLogs}
                  onClick={() => void loadLogs(logBot)}
                />
              </Space>
            }
          >
            <pre className="bot-hub-log-pre">
              {logLines.length > 0 ? logLines.join('\n') : 'No log entries yet.'}
            </pre>
          </Card>
        </Col>

        <Col xs={24} xl={13}>
          <Card
            title={`Recent Orders (${orders.length} latest)`}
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
                  aria-label="Refresh orders"
                  icon={<ReloadOutlined aria-hidden />}
                  loading={loading}
                  onClick={() => void loadData()}
                />
              </Space>
            }
          >
            <Table<OrderRecord>
              rowKey={(r) => `${r.platform}:${r.order_id}`}
              columns={orderColumns}
              dataSource={filteredOrders}
              loading={loading}
              size="small"
              pagination={{ pageSize: 8 }}
              scroll={{ x: 620 }}
            />
          </Card>
        </Col>
      </Row>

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
          placeholder="Optional rejection reason sent to customer (e.g. Unclear payment slip)"
        />
      </Modal>

      <Modal
        title="Register Bot Client Manually"
        open={registerModal.open}
        okText="Register Client"
        okButtonProps={{ loading: busyAction === 'register-client' }}
        onCancel={() =>
          setRegisterModal({
            open: false,
            platform: 'whatsapp',
            identifier: '',
            name: '',
            username: '',
            email: '',
          })
        }
        onOk={() => void registerClient()}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Bot Platform
            </Typography.Text>
            <Segmented
              block
              value={registerModal.platform}
              onChange={(val) =>
                setRegisterModal({
                  ...registerModal,
                  platform: val as 'whatsapp' | 'telegram',
                })
              }
              options={[
                { label: 'WhatsApp (Mobile Number)', value: 'whatsapp' },
                { label: 'Telegram (User ID)', value: 'telegram' },
              ]}
            />
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
              {registerModal.platform === 'whatsapp'
                ? 'Mobile Number (e.g. 94771234567 or 0771234567)'
                : 'Telegram User ID (numeric)'}
            </Typography.Text>
            <Input
              aria-label="Client identifier"
              value={registerModal.identifier}
              onChange={(e) => setRegisterModal({ ...registerModal, identifier: e.target.value })}
              placeholder={registerModal.platform === 'whatsapp' ? '94771234567' : '5129167475'}
            />
          </div>

          {registerModal.platform === 'telegram' && (
            <Row gutter={8}>
              <Col span={12}>
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                  First Name (optional)
                </Typography.Text>
                <Input
                  aria-label="Customer first name"
                  value={registerModal.name}
                  onChange={(e) => setRegisterModal({ ...registerModal, name: e.target.value })}
                  placeholder="Customer name"
                />
              </Col>
              <Col span={12}>
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                  Username (optional)
                </Typography.Text>
                <Input
                  aria-label="Telegram username"
                  value={registerModal.username}
                  onChange={(e) => setRegisterModal({ ...registerModal, username: e.target.value })}
                  placeholder="@username"
                />
              </Col>
            </Row>
          )}

          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              Link Existing 3x-ui Client Email (optional)
            </Typography.Text>
            <Input
              aria-label="Existing 3x-ui client email"
              value={registerModal.email}
              onChange={(e) => setRegisterModal({ ...registerModal, email: e.target.value })}
              placeholder="e.g. DialogZoomRouter-VIP-@User-123"
            />
          </div>
        </Space>
      </Modal>

      <Modal
        title="Add Manual Order"
        open={orderModal.open}
        okText="Create Order"
        okButtonProps={{ loading: busyAction === 'create-manual-order' }}
        onCancel={() =>
          setOrderModal({
            open: false,
            platform: 'whatsapp',
            identifier: '',
            isp: '',
            pkg_name: '',
            plan_label: '',
            plan_price: '',
            pay_method: 'Manual',
            status: 'approved',
            email: '',
            vless_link: '',
          })
        }
        onOk={() => void createManualOrder()}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Bot Platform
            </Typography.Text>
            <Segmented
              block
              value={orderModal.platform}
              onChange={(val) =>
                setOrderModal({
                  ...orderModal,
                  platform: val as 'whatsapp' | 'telegram',
                })
              }
              options={[
                { label: 'WhatsApp (Mobile Number)', value: 'whatsapp' },
                { label: 'Telegram (User ID)', value: 'telegram' },
              ]}
            />
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
              {orderModal.platform === 'whatsapp'
                ? 'Mobile Number (e.g. 94771234567 or 0771234567)'
                : 'Telegram User ID (numeric)'}
            </Typography.Text>
            <Input
              aria-label="Order client identifier"
              value={orderModal.identifier}
              onChange={(e) => setOrderModal({ ...orderModal, identifier: e.target.value })}
              placeholder={orderModal.platform === 'whatsapp' ? '94771234567' : '5129167475'}
            />
          </div>

          <Row gutter={8}>
            <Col span={12}>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                ISP / Network
              </Typography.Text>
              <Input
                aria-label="ISP or network"
                value={orderModal.isp}
                onChange={(e) => setOrderModal({ ...orderModal, isp: e.target.value })}
                placeholder="e.g. Dialog / SLT / Mobitel"
              />
            </Col>
            <Col span={12}>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                Package Name
              </Typography.Text>
              <Input
                aria-label="Package name"
                value={orderModal.pkg_name}
                onChange={(e) => setOrderModal({ ...orderModal, pkg_name: e.target.value })}
                placeholder="e.g. Zoom Router"
              />
            </Col>
          </Row>

          <Row gutter={8}>
            <Col span={14}>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                Plan Label
              </Typography.Text>
              <Input
                aria-label="Plan label"
                value={orderModal.plan_label}
                onChange={(e) => setOrderModal({ ...orderModal, plan_label: e.target.value })}
                placeholder="100 GB • Rs. 150"
              />
            </Col>
            <Col span={10}>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                Price (Rs.)
              </Typography.Text>
              <Input
                aria-label="Plan price"
                value={orderModal.plan_price}
                onChange={(e) => setOrderModal({ ...orderModal, plan_price: e.target.value })}
                placeholder="150"
              />
            </Col>
          </Row>

          <Row gutter={8} align="bottom">
            <Col span={12}>
              <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                Payment Method
              </Typography.Text>
              <Input
                aria-label="Payment method"
                value={orderModal.pay_method}
                onChange={(e) => setOrderModal({ ...orderModal, pay_method: e.target.value })}
                placeholder="Manual / Bank Transfer"
              />
            </Col>
            <Col span={12}>
              <Typography.Text strong style={{ display: 'block', marginBottom: 4 }}>
                Order Status
              </Typography.Text>
              <Segmented
                block
                value={orderModal.status}
                onChange={(val) =>
                  setOrderModal({
                    ...orderModal,
                    status: val as 'approved' | 'pending',
                  })
                }
                options={[
                  { label: 'Approved', value: 'approved' },
                  { label: 'Pending', value: 'pending' },
                ]}
              />
            </Col>
          </Row>

          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              3x-ui Client Email (optional)
            </Typography.Text>
            <Input
              aria-label="Order 3x-ui client email"
              value={orderModal.email}
              onChange={(e) => setOrderModal({ ...orderModal, email: e.target.value })}
              placeholder="e.g. DialogZoomRouter-VIP-@User-123"
            />
          </div>

          <div>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              Config Link (optional)
            </Typography.Text>
            <Input.TextArea
              aria-label="Order config link"
              rows={2}
              value={orderModal.vless_link}
              onChange={(e) => setOrderModal({ ...orderModal, vless_link: e.target.value })}
              placeholder="vless://... or trojan://..."
            />
          </div>
        </Space>
      </Modal>
    </Space>
  );
}
