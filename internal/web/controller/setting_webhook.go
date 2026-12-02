package controller

import (
	"github.com/gin-gonic/gin"

	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
)

type testClientWebhookForm struct {
	URI    string `json:"uri" form:"uri"`
	Secret string `json:"secret" form:"secret"`
}

func (a *SettingController) testClientWebhook(c *gin.Context) {
	var form testClientWebhookForm
	_ = c.ShouldBindJSON(&form)
	svc := service.NewClientWebhookService()
	if err := svc.SendTest(c.Request.Context(), form.URI, form.Secret); err != nil {
		jsonMsg(c, "Webhook test failed: "+err.Error(), err)
		return
	}
	jsonMsg(c, "Webhook test succeeded", nil)
}
