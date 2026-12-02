package job

import (
	"strings"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/logger"
	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
	"github.com/mhsanaei/3x-ui/v3/internal/web/websocket"
)

// CheckTrialAutoPurgeJob removes expired trial-group clients after a grace window.
type CheckTrialAutoPurgeJob struct {
	settingService service.SettingService
	clientService  service.ClientService
	inboundService service.InboundService
	xrayService    service.XrayService
	now            func() time.Time
}

func NewCheckTrialAutoPurgeJob() *CheckTrialAutoPurgeJob {
	return &CheckTrialAutoPurgeJob{now: time.Now}
}

func (j *CheckTrialAutoPurgeJob) Run() {
	enabled, err := j.settingService.GetTrialAutoPurgeEnable()
	if err != nil || !enabled {
		return
	}
	group, err := j.settingService.GetTrialAutoPurgeGroup()
	if err != nil {
		return
	}
	group = strings.TrimSpace(group)
	if group == "" {
		return
	}
	graceMin, err := j.settingService.GetTrialAutoPurgeGraceMinutes()
	if err != nil || graceMin < 0 {
		graceMin = 30
	}

	cutoffMs := j.now().Add(-time.Duration(graceMin) * time.Minute).UnixMilli()
	var expired []model.ClientRecord
	if err := database.GetDB().
		Where("group_name = ? AND expiry_time > 0 AND expiry_time <= ?", group, cutoffMs).
		Find(&expired).Error; err != nil {
		logger.Warning("trial auto-purge query failed:", err)
		return
	}
	if len(expired) == 0 {
		return
	}

	anyDeleted := false
	needRestart := false
	for _, rec := range expired {
		restart, delErr := j.clientService.DeleteByEmail(&j.inboundService, rec.Email, false)
		if restart {
			needRestart = true
		}
		if delErr != nil {
			logger.Warningf("trial auto-purge failed for %s: %v", rec.Email, delErr)
			continue
		}
		anyDeleted = true
		service.EmitClientWebhookAsync(service.ClientEventDeleted, &rec, nil)
	}
	if needRestart {
		j.xrayService.SetToNeedRestart()
	}
	if anyDeleted {
		websocket.BroadcastInvalidate(websocket.MessageTypeClients)
	}
}
