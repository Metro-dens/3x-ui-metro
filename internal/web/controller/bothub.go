package controller

import (
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
)

const botHubMaxBodyBytes int64 = 55 << 20

// BotHubController proxies authenticated /panel/api/bot-hub/* calls to MetroVpnAdminPanel.
type BotHubController struct {
	settingService service.SettingService
	httpClient     *http.Client
}

func NewBotHubController(api *gin.RouterGroup) *BotHubController {
	a := &BotHubController{
		httpClient: &http.Client{Timeout: 90 * time.Second},
	}
	a.initRouter(api)
	return a
}

func (a *BotHubController) initRouter(api *gin.RouterGroup) {
	api.GET("/bot-hub/*path", a.proxy)
	api.POST("/bot-hub/*path", a.proxy)
	api.PUT("/bot-hub/*path", a.proxy)
	api.DELETE("/bot-hub/*path", a.proxy)
}

func (a *BotHubController) proxy(c *gin.Context) {
	rawBase, err := a.settingService.GetBotHubURL()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"detail": "failed to load botHubURL"})
		return
	}
	base, err := parseBotHubBaseURL(rawBase)
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"detail": err.Error()})
		return
	}

	subPath := c.Param("path")
	if !strings.HasPrefix(subPath, "/") {
		subPath = "/" + subPath
	}
	target := base + "/api" + subPath
	if rawQuery := c.Request.URL.RawQuery; rawQuery != "" {
		target += "?" + rawQuery
	}

	var body io.Reader
	if c.Request.Body != nil {
		body = http.MaxBytesReader(c.Writer, c.Request.Body, botHubMaxBodyBytes)
	}

	req, err := http.NewRequestWithContext(c.Request.Context(), c.Request.Method, target, body)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"detail": err.Error()})
		return
	}
	if ct := c.GetHeader("Content-Type"); ct != "" {
		req.Header.Set("Content-Type", ct)
	}
	if accept := c.GetHeader("Accept"); accept != "" {
		req.Header.Set("Accept", accept)
	}
	if secret, sErr := a.settingService.GetBotHubSecret(); sErr == nil && strings.TrimSpace(secret) != "" {
		req.Header.Set("X-BotHub-Secret", strings.TrimSpace(secret))
	}

	resp, err := a.httpClient.Do(req)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{
			"detail": "Bot Hub backend unreachable at " + base + ": " + err.Error(),
		})
		return
	}
	defer func() { _ = resp.Body.Close() }()

	for _, hdr := range []string{"Content-Type", "Content-Disposition", "Cache-Control"} {
		if val := resp.Header.Get(hdr); val != "" {
			c.Header(hdr, val)
		}
	}
	c.Status(resp.StatusCode)
	_, _ = io.Copy(c.Writer, resp.Body)
}

func parseBotHubBaseURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("botHubURL is not configured")
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", errors.New("botHubURL must be a valid http(s) URL")
	}
	host := strings.ToLower(u.Hostname())
	if host != "localhost" && host != "127.0.0.1" && host != "::1" {
		return "", errors.New("botHubURL must point to a loopback address (127.0.0.1, ::1, or localhost)")
	}
	return strings.TrimRight(u.String(), "/"), nil
}
