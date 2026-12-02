package service

import (
	"errors"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

// PublicQuotaResponse mirrors MetroVPN ClientQuotaFetcher's expected payload.
type PublicQuotaResponse struct {
	Found      bool   `json:"found" example:"true"`
	Email      string `json:"email" example:"vip-user-01"`
	Up         int64  `json:"up" example:"104857600"`
	Down       int64  `json:"down" example:"2147483648"`
	Total      int64  `json:"total" example:"107374182400"`
	ExpiryTime int64  `json:"expiryTime" example:"1798761600000"`
	Enable     bool   `json:"enable" example:"true"`
}

func (s *ClientService) GetPublicQuotaByUUID(rawUUID string) (*PublicQuotaResponse, error) {
	parsed, err := uuid.Parse(strings.TrimSpace(rawUUID))
	if err != nil {
		return nil, errors.New("invalid uuid")
	}

	db := database.GetDB()
	var rec model.ClientRecord
	if err := db.Where("LOWER(uuid) = ?", strings.ToLower(parsed.String())).First(&rec).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return &PublicQuotaResponse{Found: false}, nil
		}
		return nil, err
	}

	resp := &PublicQuotaResponse{
		Found:      true,
		Email:      rec.Email,
		Total:      rec.TotalGB,
		ExpiryTime: rec.ExpiryTime,
		Enable:     rec.Enable,
	}

	var traffic xray.ClientTraffic
	if err := db.Where("LOWER(email) = LOWER(?)", rec.Email).First(&traffic).Error; err == nil {
		resp.Up = traffic.Up
		resp.Down = traffic.Down
		if traffic.Total > 0 {
			resp.Total = traffic.Total
		}
		if traffic.ExpiryTime != 0 {
			resp.ExpiryTime = traffic.ExpiryTime
		}
		resp.Enable = rec.Enable && traffic.Enable
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	return resp, nil
}

// QuotaRateLimiter enforces a fixed-window per-IP request cap for /api/quota.
type QuotaRateLimiter struct {
	mu      sync.Mutex
	limit   int
	window  time.Duration
	entries map[string]quotaRateEntry
}

type quotaRateEntry struct {
	count   int
	resetAt time.Time
}

func NewQuotaRateLimiter(limit int, window time.Duration) *QuotaRateLimiter {
	if limit <= 0 {
		limit = 60
	}
	if window <= 0 {
		window = time.Minute
	}
	return &QuotaRateLimiter{
		limit:   limit,
		window:  window,
		entries: make(map[string]quotaRateEntry),
	}
}

func (l *QuotaRateLimiter) Allow(ip string) bool {
	if l == nil {
		return true
	}
	key := normalizeRateLimitKey(ip)
	now := time.Now()

	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.entries) > 4096 {
		for k, v := range l.entries {
			if now.After(v.resetAt) {
				delete(l.entries, k)
			}
		}
	}

	entry, ok := l.entries[key]
	if !ok || now.After(entry.resetAt) {
		l.entries[key] = quotaRateEntry{count: 1, resetAt: now.Add(l.window)}
		return true
	}
	if entry.count >= l.limit {
		return false
	}
	entry.count++
	l.entries[key] = entry
	return true
}

func normalizeRateLimitKey(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if addr, err := netip.ParseAddr(trimmed); err == nil {
		return addr.Unmap().String()
	}
	return trimmed
}
