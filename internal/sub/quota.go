package sub

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/mhsanaei/3x-ui/v3/internal/util/clientip"
	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
)

var subPublicQuotaLimiter = service.NewQuotaRateLimiter(60, time.Minute)

func (a *SUBController) publicQuota(c *gin.Context) {
	enabled, err := a.settingService.GetPublicQuotaApiEnable()
	if err != nil || !enabled {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "found": false})
		return
	}
	clientIP := clientip.Resolve(c.Request.RemoteAddr, c.GetHeader("X-Real-IP"), c.GetHeader("X-Forwarded-For"), a.trustedProxyCIDRs)
	if !subPublicQuotaLimiter.Allow(clientIP) {
		c.JSON(http.StatusTooManyRequests, gin.H{"success": false, "found": false, "msg": "rate limit exceeded"})
		return
	}
	resp, err := a.clientService.GetPublicQuotaByUUID(c.Query("uuid"))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "found": false, "msg": err.Error()})
		return
	}
	if !resp.Found {
		c.JSON(http.StatusNotFound, gin.H{"success": false, "found": false})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"found":      true,
		"email":      resp.Email,
		"up":         resp.Up,
		"down":       resp.Down,
		"total":      resp.Total,
		"expiryTime": resp.ExpiryTime,
		"enable":     resp.Enable,
		"obj":        resp,
	})
}
