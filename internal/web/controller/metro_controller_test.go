package controller

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/dbtest"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

func TestPublicQuotaHTTPHandler(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	clientUUID := uuid.NewString()
	expiry := time.Now().Add(24 * time.Hour).UnixMilli()
	if err := database.GetDB().Create(&model.ClientRecord{
		Email:      "http-quota-user",
		UUID:       clientUUID,
		SubID:      "subhttp1",
		TotalGB:    2048,
		ExpiryTime: expiry,
		Enable:     true,
	}).Error; err != nil {
		t.Fatalf("create client: %v", err)
	}
	if err := database.GetDB().Create(&xray.ClientTraffic{
		Email:      "http-quota-user",
		Enable:     true,
		Up:         100,
		Down:       300,
		Total:      2048,
		ExpiryTime: expiry,
	}).Error; err != nil {
		t.Fatalf("create traffic: %v", err)
	}

	engine := gin.New()
	NewIndexController(engine.Group("/"))

	t.Run("returns 200 with flat and obj fields", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/quota?uuid="+clientUUID, nil)
		engine.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
		}
		var body struct {
			Success bool   `json:"success"`
			Found   bool   `json:"found"`
			Email   string `json:"email"`
			Up      int64  `json:"up"`
			Down    int64  `json:"down"`
			Total   int64  `json:"total"`
			Obj     struct {
				Found bool   `json:"found"`
				Email string `json:"email"`
			} `json:"obj"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if !body.Success || !body.Found || body.Email != "http-quota-user" || body.Up != 100 || body.Down != 300 || body.Total != 2048 || !body.Obj.Found {
			t.Fatalf("unexpected payload: %+v", body)
		}
	})

	t.Run("returns 404 when disabled in settings", func(t *testing.T) {
		if err := database.GetDB().Create(&model.Setting{Key: "publicQuotaApiEnable", Value: "false"}).Error; err != nil {
			t.Fatalf("disable setting: %v", err)
		}
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, "/api/quota?uuid="+clientUUID, nil)
		engine.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("expected 404 when disabled, got %d", rec.Code)
		}
	})
}
