package service

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/dbtest"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

func TestPublicQuotaByUUIDAndRateLimiter(t *testing.T) {
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	clientUUID := uuid.NewString()
	expiry := time.Now().Add(48 * time.Hour).UnixMilli()
	rec := &model.ClientRecord{
		Email:      "quota-user-1",
		UUID:       clientUUID,
		SubID:      "subquota1",
		ExternalID: "wa:94771234567",
		TotalGB:    10 * bytesPerGiB,
		ExpiryTime: expiry,
		Enable:     true,
	}
	if err := database.GetDB().Create(rec).Error; err != nil {
		t.Fatalf("create client: %v", err)
	}
	traffic := &xray.ClientTraffic{
		InboundId:  1,
		Enable:     true,
		Email:      rec.Email,
		Up:         12345,
		Down:       67890,
		ExpiryTime: expiry,
		Total:      10 * bytesPerGiB,
	}
	if err := database.GetDB().Create(traffic).Error; err != nil {
		t.Fatalf("create traffic: %v", err)
	}

	var svc ClientService

	t.Run("valid uuid returns live quota", func(t *testing.T) {
		got, err := svc.GetPublicQuotaByUUID(strings.ToUpper(clientUUID))
		if err != nil {
			t.Fatalf("unexpected err: %v", err)
		}
		if !got.Found || got.Email != rec.Email || got.Up != 12345 || got.Down != 67890 || got.Total != 10*bytesPerGiB || got.ExpiryTime != expiry || !got.Enable {
			t.Fatalf("unexpected quota payload: %+v", got)
		}
	})

	t.Run("unknown uuid returns found=false", func(t *testing.T) {
		got, err := svc.GetPublicQuotaByUUID(uuid.NewString())
		if err != nil {
			t.Fatalf("unexpected err: %v", err)
		}
		if got.Found {
			t.Fatalf("expected found=false, got %+v", got)
		}
	})

	t.Run("malformed uuid returns error", func(t *testing.T) {
		if _, err := svc.GetPublicQuotaByUUID("not-a-uuid"); err == nil {
			t.Fatal("expected error for malformed uuid")
		}
	})

	t.Run("externalId lookup returns matching client", func(t *testing.T) {
		rows, err := svc.GetRecordsByExternalID("wa:94771234567")
		if err != nil {
			t.Fatalf("lookup failed: %v", err)
		}
		if len(rows) != 1 || rows[0].Email != rec.Email {
			t.Fatalf("unexpected rows: %+v", rows)
		}
	})

	t.Run("rate limiter enforces cap per ip", func(t *testing.T) {
		lim := NewQuotaRateLimiter(2, time.Minute)
		if !lim.Allow("1.2.3.4") {
			t.Fatal("expected first request to pass")
		}
		if !lim.Allow("1.2.3.4") {
			t.Fatal("expected second request to pass")
		}
		if lim.Allow("1.2.3.4") {
			t.Fatal("expected third request to be rate-limited")
		}
		if !lim.Allow("5.6.7.8") {
			t.Fatal("expected independent IP to pass")
		}
	})
}

func TestMvConfigEncodeDecodeAndVcn(t *testing.T) {
	raw := "vless://11111111-2222-3333-4444-555555555555@vpn.metrodens.site:443?encryption=none&security=tls&sni=st1.zoom.us&type=tcp#Dialog-VIP"
	withVcn := AppendVcnToURI(raw, "")
	if !strings.Contains(withVcn, "vcn=vpn.metrodens.site") {
		t.Fatalf("expected auto-inferred vcn in %q", withVcn)
	}

	payload := MvConfigPayload{
		Name:            "Dialog-VIP",
		RawURI:          withVcn,
		Note:            "VIP 100GB",
		QuotaUpBytes:    100,
		QuotaDownBytes:  200,
		QuotaTotalBytes: 100 * bytesPerGiB,
		QuotaExpiryMs:   1798761600000,
		QuotaEnabled:    true,
		QuotaEmail:      "dialog-vip-1",
	}
	encoded, err := EncodeMvConfig("", payload)
	if err != nil {
		t.Fatalf("encode failed: %v", err)
	}
	if !strings.HasPrefix(encoded, "MV1:") {
		t.Fatalf("expected MV1: prefix, got %q", encoded)
	}

	decoded, err := DecodeMvConfig("", encoded)
	if err != nil {
		t.Fatalf("decode failed: %v", err)
	}
	if decoded.App != "MetroVPN" || decoded.Ver != 1 || decoded.RawURI != withVcn || decoded.QuotaEmail != "dialog-vip-1" || decoded.QuotaTotalBytes != 100*bytesPerGiB {
		t.Fatalf("round-trip mismatch: %+v", decoded)
	}

	if _, err := DecodeMvConfig("wrong-seed", encoded); err == nil {
		t.Fatal("expected decryption failure with wrong seed")
	}
}

func TestExtendByEmailExpiredAndReset(t *testing.T) {
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	pastExpiry := time.Now().Add(-72 * time.Hour).UnixMilli()
	rec := &model.ClientRecord{
		Email:      "renew-user-1",
		UUID:       uuid.NewString(),
		SubID:      "subrenew1",
		ExternalID: "wa:94770000001",
		TotalGB:    10 * bytesPerGiB,
		ExpiryTime: pastExpiry,
		Enable:     false,
	}
	if err := database.GetDB().Create(rec).Error; err != nil {
		t.Fatalf("create client: %v", err)
	}
	traffic := &xray.ClientTraffic{
		InboundId:  0,
		Enable:     false,
		Email:      rec.Email,
		Up:         5 * bytesPerGiB,
		Down:       5 * bytesPerGiB,
		ExpiryTime: pastExpiry,
		Total:      10 * bytesPerGiB,
	}
	if err := database.GetDB().Create(traffic).Error; err != nil {
		t.Fatalf("create traffic: %v", err)
	}

	var clientSvc ClientService
	var inboundSvc InboundService
	before := time.Now()
	res, _, err := clientSvc.ExtendByEmail(&inboundSvc, rec.Email, ClientExtendRequest{
		AddDays:      30,
		AddGB:        100,
		ResetTraffic: true,
	})
	if err != nil {
		t.Fatalf("ExtendByEmail failed: %v", err)
	}
	minExpected := before.Add(29 * 24 * time.Hour).UnixMilli()
	if res.ExpiryTime < minExpected {
		t.Fatalf("expected expiry extended from now (>= %d), got %d", minExpected, res.ExpiryTime)
	}
	if res.TotalGB != 100*bytesPerGiB {
		t.Fatalf("expected TotalGB=100GiB, got %d", res.TotalGB)
	}
	if !res.Enable {
		t.Fatal("expected client re-enabled after extension")
	}
	if res.Up != 0 || res.Down != 0 {
		t.Fatalf("expected traffic counters reset to 0, got up=%d down=%d", res.Up, res.Down)
	}
}

func TestClientWebhookSignAndRetry(t *testing.T) {
	var attempts atomic.Int32
	var receivedSig string
	var receivedEvent string
	var receivedBody []byte

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := attempts.Add(1)
		body, _ := io.ReadAll(r.Body)
		if n == 1 {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		receivedSig = r.Header.Get("X-XUI-Signature")
		receivedEvent = r.Header.Get("X-XUI-Event")
		receivedBody = body
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	svc := NewClientWebhookService()
	payload := ClientWebhookPayload{
		Event:     ClientEventExpiringSoon,
		Threshold: "24h",
		Timestamp: 1700000000,
		Client: ClientWebhookClient{
			Email:      "hook-user",
			ExternalID: "wa:94771234567",
			Enable:     true,
		},
	}
	if err := svc.sendTo(context.Background(), srv.URL, "super-secret", payload); err != nil {
		t.Fatalf("sendTo failed: %v", err)
	}
	if attempts.Load() != 2 {
		t.Fatalf("expected 2 attempts (1 retry), got %d", attempts.Load())
	}
	if receivedEvent != ClientEventExpiringSoon {
		t.Fatalf("expected event %q, got %q", ClientEventExpiringSoon, receivedEvent)
	}
	wantSig := SignWebhookBody("super-secret", receivedBody)
	if receivedSig != wantSig || !strings.HasPrefix(receivedSig, "sha256=") {
		t.Fatalf("signature mismatch: got %q want %q", receivedSig, wantSig)
	}
	var decoded ClientWebhookPayload
	if err := json.Unmarshal(receivedBody, &decoded); err != nil || decoded.Client.ExternalID != "wa:94771234567" {
		t.Fatalf("unexpected decoded payload: %+v err=%v", decoded, err)
	}
}
