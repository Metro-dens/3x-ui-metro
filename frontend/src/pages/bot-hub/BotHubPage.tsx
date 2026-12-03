import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, ConfigProvider, Layout, Tabs, Typography } from 'antd';
import {
  ClockCircleOutlined,
  DashboardOutlined,
  FileTextOutlined,
  RobotOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';

import { useTheme } from '@/hooks/useTheme';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePageTitle } from '@/hooks/usePageTitle';
import AppSidebar from '@/layouts/AppSidebar';
import BotOverviewTab from './BotOverviewTab';
import BotMessengerTab from './BotMessengerTab';
import BotSchedulerTab from './BotSchedulerTab';
import BotTemplatesTab from './BotTemplatesTab';
import BotSettingsTab from './BotSettingsTab';
import './BotHubPage.css';

export default function BotHubPage() {
  const { t } = useTranslation();
  const { isDark, isUltra, antdThemeConfig } = useTheme();
  const { isMobile } = useMediaQuery();
  usePageTitle();

  const [activeTab, setActiveTab] = useState('overview');
  const [connError, setConnError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const rootClass = ['bot-hub-page', isDark ? 'is-dark' : '', isUltra ? 'is-ultra' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <ConfigProvider theme={antdThemeConfig}>
      <div className={rootClass}>
        <Layout style={{ minHeight: '100vh' }}>
          <AppSidebar />
          <Layout.Content className="bot-hub-content">
            <div className="bot-hub-header">
              <Typography.Title level={3} style={{ margin: 0 }}>
                <RobotOutlined aria-hidden style={{ marginRight: 10 }} />
                {t('menu.botHub')}
              </Typography.Title>
              <Typography.Text type="secondary">{t('pages.botHub.subtitle')}</Typography.Text>
            </div>

            {connError && activeTab !== 'settings' && (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                message={t('pages.botHub.connectionWarning')}
                description={connError}
                action={
                  <Button size="small" type="primary" onClick={() => setActiveTab('settings')}>
                    {t('pages.botHub.openSettings')}
                  </Button>
                }
              />
            )}

            <Tabs
              activeKey={activeTab}
              onChange={setActiveTab}
              size={isMobile ? 'small' : 'middle'}
              items={[
                {
                  key: 'overview',
                  label: (
                    <span>
                      <DashboardOutlined aria-hidden /> Overview &amp; Orders
                    </span>
                  ),
                  children: <BotOverviewTab key={refreshTick} onError={setConnError} />,
                },
                {
                  key: 'messenger',
                  label: (
                    <span>
                      <SendOutlined aria-hidden /> Messenger
                    </span>
                  ),
                  children: <BotMessengerTab />,
                },
                {
                  key: 'scheduler',
                  label: (
                    <span>
                      <ClockCircleOutlined aria-hidden /> Scheduler
                    </span>
                  ),
                  children: <BotSchedulerTab />,
                },
                {
                  key: 'templates',
                  label: (
                    <span>
                      <FileTextOutlined aria-hidden /> Templates &amp; Banners
                    </span>
                  ),
                  children: <BotTemplatesTab />,
                },
                {
                  key: 'settings',
                  label: (
                    <span>
                      <SettingOutlined aria-hidden /> Catalog, API &amp; Webhooks
                    </span>
                  ),
                  children: (
                    <BotSettingsTab
                      onConnectionSaved={() => {
                        setConnError(null);
                        setRefreshTick((n) => n + 1);
                      }}
                    />
                  ),
                },
              ]}
            />
          </Layout.Content>
        </Layout>
      </div>
    </ConfigProvider>
  );
}
