package controller

import (
	"strconv"

	"github.com/gin-gonic/gin"

	"github.com/mhsanaei/3x-ui/v3/internal/web/service"
)

func (a *ClientController) getByExternalId(c *gin.Context) {
	externalId := c.Param("externalId")
	records, err := a.clientService.GetRecordsByExternalID(externalId)
	if err != nil {
		jsonMsg(c, I18nWeb(c, "pages.inbounds.toasts.obtain"), err)
		return
	}
	results := make([]gin.H, 0, len(records))
	for _, rec := range records {
		payload, pErr := a.buildClientPayload(rec)
		if pErr != nil {
			jsonMsg(c, I18nWeb(c, "get"), pErr)
			return
		}
		results = append(results, payload)
	}
	jsonObj(c, results, nil)
}

func (a *ClientController) extend(c *gin.Context) {
	email, ok := clientEmailParam(c)
	if !ok {
		return
	}
	var req service.ClientExtendRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		jsonMsg(c, I18nWeb(c, "somethingWentWrong"), err)
		return
	}
	clientSvc := a.clientService.TrackNodeApplies()
	result, needRestart, err := clientSvc.ExtendByEmail(&a.inboundService, email, req)
	if needRestart {
		a.xrayService.SetToNeedRestart()
	}
	if needRestart || err == nil {
		notifyClientsChanged()
	}
	if err != nil {
		jsonMsgObj(c, I18nWeb(c, "somethingWentWrong"), clientSvc.NodeApplyResponse(), err)
		return
	}
	jsonMsgObj(c, I18nWeb(c, "pages.inbounds.toasts.inboundClientUpdateSuccess"), result, nil)
}

func (a *ClientController) getMvConfig(c *gin.Context) {
	email := c.Param("email")
	inboundID, _ := strconv.Atoi(c.Query("inboundId"))
	port, _ := strconv.Atoi(c.Query("port"))
	opts := service.MvConfigOptions{
		InboundID: inboundID,
		Host:      c.Query("host"),
		Port:      port,
		SNI:       c.Query("sni"),
		VCN:       c.Query("vcn"),
		Remark:    c.Query("remark"),
		Note:      c.Query("note"),
	}
	exported, err := a.clientService.BuildClientMvConfig(&a.inboundService, &a.settingService, resolveHost(c), email, opts)
	if err != nil {
		jsonMsg(c, I18nWeb(c, "pages.inbounds.toasts.obtain"), err)
		return
	}
	jsonObj(c, exported, nil)
}
