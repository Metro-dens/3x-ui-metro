package job

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/logger"
	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

// CheckClientWebhookJob emits deduplicated expiry and traffic-quota lifecycle webhooks.
type CheckClientWebhookJob struct {
	settingService service.SettingService
	webhookService *service.ClientWebhookService

	mu   sync.Mutex
	sent map[string]int64
	now  func() time.Time
}

func NewCheckClientWebhookJob() *CheckClientWebhookJob {
	return &CheckClientWebhookJob{
		webhookService: service.NewClientWebhookService(),
		sent:           make(map[string]int64),
		now:            time.Now,
	}
}

func (j *CheckClientWebhookJob) Run() {
	enabled, err := j.settingService.GetClientWebhookEnable()
	if err != nil || !enabled {
		return
	}
	uri, err := j.settingService.GetClientWebhookURI()
	if err != nil || strings.TrimSpace(uri) == "" {
		return
	}

	now := j.now()
	hoursRaw, _ := j.settingService.GetClientWebhookExpiryWarnHours()
	warnHours := service.ParseExpiryWarnHours(hoursRaw)
	sort.Ints(warnHours)
	warnPct, _ := j.settingService.GetClientWebhookTrafficWarnPercent()

	db := database.GetDB()
	var records []model.ClientRecord
	if err := db.Find(&records).Error; err != nil {
		logger.Warning("client webhook job failed loading clients:", err)
		return
	}
	var traffics []xray.ClientTraffic
	if err := db.Find(&traffics).Error; err != nil {
		logger.Warning("client webhook job failed loading client traffics:", err)
		return
	}
	trafficByEmail := make(map[string]*xray.ClientTraffic, len(traffics))
	for i := range traffics {
		t := &traffics[i]
		trafficByEmail[strings.ToLower(t.Email)] = t
	}

	j.pruneOldDedupe(now)

	for i := range records {
		rec := &records[i]
		traffic := trafficByEmail[strings.ToLower(rec.Email)]
		snap := service.BuildClientWebhookSnapshot(rec, traffic, now)
		j.evaluateClient(now, snap, warnHours, warnPct)
	}
}

func (j *CheckClientWebhookJob) evaluateClient(now time.Time, snap service.ClientWebhookClient, warnHours []int, warnPct int) {
	nowMs := now.UnixMilli()

	// Expiry checks: only fire expired for accounts expired within the last 48h to avoid historical floods.
	if snap.ExpiryTime > 0 {
		if snap.ExpiryTime <= nowMs {
			if nowMs-snap.ExpiryTime <= 48*int64(time.Hour/time.Millisecond) {
				key := fmt.Sprintf("expired|%s|%d", strings.ToLower(snap.Email), snap.ExpiryTime)
				j.dispatchOnce(key, now, service.ClientWebhookPayload{
					Event:     service.ClientEventExpired,
					Timestamp: now.Unix(),
					Client:    snap,
				})
			}
		} else if snap.Enable {
			rem := time.Duration(snap.ExpiryTime-nowMs) * time.Millisecond
			for _, h := range warnHours {
				if rem <= time.Duration(h)*time.Hour {
					threshold := fmt.Sprintf("%dh", h)
					key := fmt.Sprintf("expiring|%s|%d|%s", strings.ToLower(snap.Email), snap.ExpiryTime, threshold)
					j.dispatchOnce(key, now, service.ClientWebhookPayload{
						Event:     service.ClientEventExpiringSoon,
						Threshold: threshold,
						Timestamp: now.Unix(),
						Client:    snap,
					})
					break
				}
			}
		}
	}

	// Traffic quota checks.
	if snap.Total > 0 {
		used := snap.Up + snap.Down
		if used >= snap.Total {
			key := fmt.Sprintf("depleted|%s|%d", strings.ToLower(snap.Email), snap.Total)
			j.dispatchOnce(key, now, service.ClientWebhookPayload{
				Event:     service.ClientEventDepleted,
				Threshold: "100%",
				Timestamp: now.Unix(),
				Client:    snap,
			})
		} else if snap.Enable && warnPct > 0 && warnPct < 100 && used*100 >= snap.Total*int64(warnPct) {
			threshold := fmt.Sprintf("%d%%", warnPct)
			key := fmt.Sprintf("traffic|%s|%d|%s", strings.ToLower(snap.Email), snap.Total, threshold)
			j.dispatchOnce(key, now, service.ClientWebhookPayload{
				Event:     service.ClientEventTrafficWarning,
				Threshold: threshold,
				Timestamp: now.Unix(),
				Client:    snap,
			})
		}
	}
}

func (j *CheckClientWebhookJob) dispatchOnce(key string, now time.Time, payload service.ClientWebhookPayload) {
	j.mu.Lock()
	if _, already := j.sent[key]; already {
		j.mu.Unlock()
		return
	}
	j.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := j.webhookService.Send(ctx, payload); err != nil {
		logger.Warningf("client webhook %s for %s failed: %v", payload.Event, payload.Client.Email, err)
		return
	}

	j.mu.Lock()
	j.sent[key] = now.Unix()
	j.mu.Unlock()
}

func (j *CheckClientWebhookJob) pruneOldDedupe(now time.Time) {
	cutoff := now.Add(-14 * 24 * time.Hour).Unix()
	j.mu.Lock()
	defer j.mu.Unlock()
	for k, ts := range j.sent {
		if ts < cutoff {
			delete(j.sent, k)
		}
	}
}
