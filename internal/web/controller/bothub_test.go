package controller

import (
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/database/dbtest"
	"github.com/mhsanaei/3x-ui/v3/internal/database/model"
)

func TestBotHubProxyForwardsMethodQueryBodyAndSecret(t *testing.T) {
	gin.SetMode(gin.TestMode)
	dbtest.InitDB(t, filepath.Join(t.TempDir(), "x-ui.db"))

	var gotMethod, gotPath, gotQuery, gotSecret, gotCookie, gotBody string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		gotSecret = r.Header.Get("X-BotHub-Secret")
		gotCookie = r.Header.Get("Cookie")
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true,"echo":"hello"}`))
	}))
	defer upstream.Close()

	for k, v := range map[string]string{
		"botHubURL":    upstream.URL,
		"botHubSecret": "test-hub-secret",
	} {
		if err := database.GetDB().Create(&model.Setting{Key: k, Value: v}).Error; err != nil {
			t.Fatalf("seed %s: %v", k, err)
		}
	}

	engine := gin.New()
	NewBotHubController(engine.Group("/panel/api"))

	req := httptest.NewRequest(http.MethodPost, "/panel/api/bot-hub/orders/telegram/ORD-1/approve?force=1", strings.NewReader(`{"note":"ok"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Cookie", "3x-ui=secret-session-cookie")
	rec := httptest.NewRecorder()
	engine.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if gotMethod != http.MethodPost || gotPath != "/api/orders/telegram/ORD-1/approve" || gotQuery != "force=1" {
		t.Fatalf("unexpected upstream request: %s %s?%s", gotMethod, gotPath, gotQuery)
	}
	if gotSecret != "test-hub-secret" {
		t.Fatalf("expected X-BotHub-Secret injected, got %q", gotSecret)
	}
	if gotCookie != "" {
		t.Fatalf("expected panel Cookie stripped before forwarding, got %q", gotCookie)
	}
	if gotBody != `{"note":"ok"}` {
		t.Fatalf("unexpected body: %q", gotBody)
	}
}
