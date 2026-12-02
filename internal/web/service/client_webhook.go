package service

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/logger"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

const (
	ClientEventCreated        = "client.created"
	ClientEventExtended       = "client.extended"
	ClientEventDeleted        = "client.deleted"
	ClientEventExpiringSoon   = "client.expiring_soon"
	ClientEventExpired        = "client.expired"
	ClientEventTrafficWarning = "client.traffic_warning"
	ClientEventDepleted       = "client.depleted"
	ClientEventTest           = "webhook.test"
)

type ClientWebhookClient struct {
	Email            string `json:"email"`
	UUID             string `json:"uuid"`
	SubID            string `json:"subId"`
	TgID             int64  `json:"tgId"`
	ExternalID       string `json:"externalId"`
	Group            string `json:"group"`
	Comment          string `json:"comment"`
	Enable           bool   `json:"enable"`
	Up               int64  `json:"up"`
	Down             int64  `json:"down"`
	Total            int64  `json:"total"`
	ExpiryTime       int64  `json:"expiryTime"`
	RemainingBytes   int64  `json:"remainingBytes"`
	RemainingSeconds int64  `json:"remainingSeconds"`
}

type ClientWebhookPayload struct {
	Event     string              `json:"event"`
	Threshold string              `json:"threshold,omitempty"`
	Timestamp int64               `json:"timestamp"`
	Client    ClientWebhookClient `json:"client"`
}

type ClientWebhookService struct {
	settingService SettingService
	httpClient     *http.Client
}

func NewClientWebhookService() *ClientWebhookService {
	return &ClientWebhookService{
		httpClient: &http.Client{Timeout: 10 * time.Second},
	}
}

func SignWebhookBody(secret string, body []byte) string {
	if secret == "" {
		return ""
	}
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func ValidateWebhookURI(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("webhook URI is empty")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid webhook URI: %w", err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errors.New("webhook URI must use http or https")
	}
	if u.Host == "" {
		return "", errors.New("webhook URI must include a host")
	}
	return u.String(), nil
}

func BuildClientWebhookSnapshot(rec *model.ClientRecord, traffic *xray.ClientTraffic, now time.Time) ClientWebhookClient {
	snap := ClientWebhookClient{}
	if rec != nil {
		snap.Email = rec.Email
		snap.UUID = rec.UUID
		snap.SubID = rec.SubID
		snap.TgID = rec.TgID
		snap.ExternalID = rec.ExternalID
		snap.Group = rec.Group
		snap.Comment = rec.Comment
		snap.Enable = rec.Enable
		snap.Total = rec.TotalGB
		snap.ExpiryTime = rec.ExpiryTime
	}
	if traffic != nil {
		if snap.Email == "" {
			snap.Email = traffic.Email
		}
		snap.Up = traffic.Up
		snap.Down = traffic.Down
		if traffic.Total > 0 {
			snap.Total = traffic.Total
		}
		if traffic.ExpiryTime != 0 {
			snap.ExpiryTime = traffic.ExpiryTime
		}
		if rec != nil {
			snap.Enable = rec.Enable && traffic.Enable
		} else {
			snap.Enable = traffic.Enable
		}
	}
	if snap.Total > 0 {
		rem := snap.Total - (snap.Up + snap.Down)
		if rem > 0 {
			snap.RemainingBytes = rem
		}
	}
	if snap.ExpiryTime > 0 {
		remSec := (snap.ExpiryTime - now.UnixMilli()) / 1000
		if remSec > 0 {
			snap.RemainingSeconds = remSec
		}
	}
	return snap
}

func (s *ClientWebhookService) Send(ctx context.Context, payload ClientWebhookPayload) error {
	enabled, err := s.settingService.GetClientWebhookEnable()
	if err != nil || !enabled {
		return nil
	}
	uri, err := s.settingService.GetClientWebhookURI()
	if err != nil {
		return err
	}
	secret, _ := s.settingService.GetClientWebhookSecret()
	return s.sendTo(ctx, uri, secret, payload)
}

func (s *ClientWebhookService) SendTest(ctx context.Context, uri, secret string) error {
	if strings.TrimSpace(uri) == "" {
		var err error
		uri, err = s.settingService.GetClientWebhookURI()
		if err != nil {
			return err
		}
	}
	if strings.TrimSpace(secret) == "" {
		secret, _ = s.settingService.GetClientWebhookSecret()
	}
	return s.sendTo(ctx, uri, secret, ClientWebhookPayload{
		Event:     ClientEventTest,
		Timestamp: time.Now().Unix(),
		Client: ClientWebhookClient{
			Email:      "test-client@metrodens",
			ExternalID: "wa:0000000000",
			Enable:     true,
		},
	})
}

func (s *ClientWebhookService) sendTo(ctx context.Context, rawURI, secret string, payload ClientWebhookPayload) error {
	target, err := ValidateWebhookURI(rawURI)
	if err != nil {
		return err
	}
	if payload.Timestamp == 0 {
		payload.Timestamp = time.Now().Unix()
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	client := s.httpClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}

	backoffs := []time.Duration{0, 500 * time.Millisecond, 2 * time.Second}
	var lastErr error
	for attempt, wait := range backoffs {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(wait):
			}
		}
		req, reqErr := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(body))
		if reqErr != nil {
			return reqErr
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-XUI-Event", payload.Event)
		req.Header.Set("X-XUI-Timestamp", strconv.FormatInt(payload.Timestamp, 10))
		if sig := SignWebhookBody(secret, body); sig != "" {
			req.Header.Set("X-XUI-Signature", sig)
		}

		resp, doErr := client.Do(req)
		if doErr != nil {
			lastErr = doErr
			continue
		}
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		if resp.StatusCode >= 200 && resp.StatusCode < 300 {
			return nil
		}
		lastErr = fmt.Errorf("webhook returned HTTP %d", resp.StatusCode)
	}
	return lastErr
}

// EmitClientWebhookAsync dispatches a best-effort lifecycle event without blocking API writes.
func EmitClientWebhookAsync(event string, rec *model.ClientRecord, traffic *xray.ClientTraffic) {
	if rec == nil {
		return
	}
	recCopy := *rec
	var trafficCopy *xray.ClientTraffic
	if traffic != nil {
		tc := *traffic
		trafficCopy = &tc
	}
	go func() {
		svc := NewClientWebhookService()
		if trafficCopy == nil {
			var t xray.ClientTraffic
			if err := database.GetDB().Where("LOWER(email) = LOWER(?)", recCopy.Email).First(&t).Error; err == nil {
				trafficCopy = &t
			}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := svc.Send(ctx, ClientWebhookPayload{
			Event:     event,
			Timestamp: time.Now().Unix(),
			Client:    BuildClientWebhookSnapshot(&recCopy, trafficCopy, time.Now()),
		})
		if err != nil {
			logger.Warningf("client webhook %s for %s failed: %v", event, recCopy.Email, err)
		}
	}()
}

// ParseExpiryWarnHours parses comma-separated positive hour thresholds (e.g. "72,24").
func ParseExpiryWarnHours(raw string) []int {
	var out []int
	seen := make(map[int]bool)
	for part := range strings.SplitSeq(raw, ",") {
		v, err := strconv.Atoi(strings.TrimSpace(part))
		if err != nil || v <= 0 || seen[v] {
			continue
		}
		seen[v] = true
		out = append(out, v)
	}
	return out
}
