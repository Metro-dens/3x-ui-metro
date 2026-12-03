package service

func (s *SettingService) GetPublicQuotaApiEnable() (bool, error) {
	return s.getBool("publicQuotaApiEnable")
}

func (s *SettingService) GetClientWebhookEnable() (bool, error) {
	return s.getBool("clientWebhookEnable")
}

func (s *SettingService) GetClientWebhookURI() (string, error) {
	return s.getString("clientWebhookURI")
}

func (s *SettingService) GetClientWebhookSecret() (string, error) {
	return s.getString("clientWebhookSecret")
}

func (s *SettingService) GetClientWebhookExpiryWarnHours() (string, error) {
	return s.getString("clientWebhookExpiryWarnHours")
}

func (s *SettingService) GetClientWebhookTrafficWarnPercent() (int, error) {
	return s.getInt("clientWebhookTrafficWarnPercent")
}

func (s *SettingService) GetTrialAutoPurgeEnable() (bool, error) {
	return s.getBool("trialAutoPurgeEnable")
}

func (s *SettingService) GetTrialAutoPurgeGroup() (string, error) {
	return s.getString("trialAutoPurgeGroup")
}

func (s *SettingService) GetTrialAutoPurgeGraceMinutes() (int, error) {
	return s.getInt("trialAutoPurgeGraceMinutes")
}

func (s *SettingService) GetMvConfigSeed() (string, error) {
	return s.getString("mvConfigSeed")
}

func (s *SettingService) GetBotHubURL() (string, error) {
	return s.getString("botHubURL")
}

func (s *SettingService) GetBotHubSecret() (string, error) {
	return s.getString("botHubSecret")
}
