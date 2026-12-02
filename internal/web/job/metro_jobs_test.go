package job

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/dbtest"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

func TestCheckClientWebhookJobDeduplicates(t *testing.T) {
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	var mu sync.Mutex
	var events []service.ClientWebhookPayload
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var p service.ClientWebhookPayload
		if err := json.Unmarshal(body, &p); err == nil {
			mu.Lock()
			events = append(events, p)
			mu.Unlock()
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	for k, v := range map[string]string{
		"clientWebhookEnable":             "true",
		"clientWebhookURI":                srv.URL,
		"clientWebhookSecret":             "secret-key",
		"clientWebhookExpiryWarnHours":    "72,24",
		"clientWebhookTrafficWarnPercent": "80",
	} {
		if err := database.GetDB().Create(&model.Setting{Key: k, Value: v}).Error; err != nil {
			t.Fatalf("seed setting %s: %v", k, err)
		}
	}

	now := time.Now()
	expSoon := now.Add(12 * time.Hour).UnixMilli()
	rec := &model.ClientRecord{
		Email:      "warn-user",
		UUID:       uuid.NewString(),
		SubID:      "subwarn1",
		ExternalID: "wa:94775551234",
		TotalGB:    1000,
		ExpiryTime: expSoon,
		Enable:     true,
	}
	if err := database.GetDB().Create(rec).Error; err != nil {
		t.Fatalf("create client: %v", err)
	}
	if err := database.GetDB().Create(&xray.ClientTraffic{
		Email:      rec.Email,
		Enable:     true,
		Up:         450,
		Down:       400,
		Total:      1000,
		ExpiryTime: expSoon,
	}).Error; err != nil {
		t.Fatalf("create traffic: %v", err)
	}

	j := NewCheckClientWebhookJob()
	j.now = func() time.Time { return now }
	j.Run()
	j.Run()

	mu.Lock()
	defer mu.Unlock()
	if len(events) != 2 {
		t.Fatalf("expected 2 deduplicated events (expiring_soon + traffic_warning), got %d: %+v", len(events), events)
	}
	seen := map[string]string{}
	for _, ev := range events {
		seen[ev.Event] = ev.Threshold
	}
	if seen[service.ClientEventExpiringSoon] != "24h" {
		t.Fatalf("expected expiring_soon threshold 24h, got %q", seen[service.ClientEventExpiringSoon])
	}
	if seen[service.ClientEventTrafficWarning] != "80%" {
		t.Fatalf("expected traffic_warning threshold 80%%, got %q", seen[service.ClientEventTrafficWarning])
	}
}

func TestCheckTrialAutoPurgeJob(t *testing.T) {
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	for k, v := range map[string]string{
		"trialAutoPurgeEnable":       "true",
		"trialAutoPurgeGroup":        "trial",
		"trialAutoPurgeGraceMinutes": "30",
	} {
		if err := database.GetDB().Create(&model.Setting{Key: k, Value: v}).Error; err != nil {
			t.Fatalf("seed setting %s: %v", k, err)
		}
	}

	now := time.Now()
	clients := []*model.ClientRecord{
		{Email: "old-trial", UUID: uuid.NewString(), SubID: "s1", Group: "trial", ExpiryTime: now.Add(-60 * time.Minute).UnixMilli(), Enable: true},
		{Email: "fresh-trial", UUID: uuid.NewString(), SubID: "s2", Group: "trial", ExpiryTime: now.Add(-5 * time.Minute).UnixMilli(), Enable: true},
		{Email: "expired-vip", UUID: uuid.NewString(), SubID: "s3", Group: "vip", ExpiryTime: now.Add(-24 * time.Hour).UnixMilli(), Enable: true},
	}
	for _, c := range clients {
		if err := database.GetDB().Create(c).Error; err != nil {
			t.Fatalf("create %s: %v", c.Email, err)
		}
	}

	j := NewCheckTrialAutoPurgeJob()
	j.now = func() time.Time { return now }
	j.Run()

	var remaining []model.ClientRecord
	if err := database.GetDB().Order("email ASC").Find(&remaining).Error; err != nil {
		t.Fatalf("query remaining: %v", err)
	}
	if len(remaining) != 2 || remaining[0].Email != "expired-vip" || remaining[1].Email != "fresh-trial" {
		t.Fatalf("expected only old-trial purged, remaining: %+v", remaining)
	}
}
