package service

import (
	"errors"
	"math"
	"strings"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

const bytesPerGiB = 1024 * 1024 * 1024

// ClientExtendRequest defines an atomic renewal/extension for an existing client.
type ClientExtendRequest struct {
	AddDays          int     `json:"addDays,omitempty" example:"30"`
	AddSeconds       int64   `json:"addSeconds,omitempty" example:"0"`
	AddGB            float64 `json:"addGB,omitempty" example:"100"`
	AddBytes         int64   `json:"addBytes,omitempty" example:"0"`
	Unlimited        bool    `json:"unlimited,omitempty" example:"false"`
	ResetTraffic     bool    `json:"resetTraffic,omitempty" example:"true"`
	Enable           *bool   `json:"enable,omitempty" example:"true"`
	FromNowIfExpired *bool   `json:"fromNowIfExpired,omitempty" example:"true"`
}

// ClientExtendResult returns the post-extension quota and expiry state.
type ClientExtendResult struct {
	Email        string `json:"email" example:"vip-user-01"`
	UUID         string `json:"uuid" example:"11111111-2222-3333-4444-555555555555"`
	SubID        string `json:"subId" example:"abcdef1234567890"`
	ExpiryTime   int64  `json:"expiryTime" example:"1798761600000"`
	TotalGB      int64  `json:"totalGB" example:"107374182400"`
	Up           int64  `json:"up" example:"0"`
	Down         int64  `json:"down" example:"0"`
	Enable       bool   `json:"enable" example:"true"`
	ResetTraffic bool   `json:"resetTraffic" example:"true"`
}

func (s *ClientService) ExtendByEmail(inboundSvc *InboundService, email string, req ClientExtendRequest) (*ClientExtendResult, bool, error) {
	email = strings.TrimSpace(email)
	if email == "" {
		return nil, false, errors.New("client email is required")
	}

	addBytes := req.AddBytes
	if addBytes == 0 && req.AddGB > 0 {
		addBytes = int64(math.Round(req.AddGB * float64(bytesPerGiB)))
	}
	addMs := int64(req.AddDays)*24*60*60*1000 + req.AddSeconds*1000
	if addMs < 0 || addBytes < 0 {
		return nil, false, errors.New("extension deltas must be non-negative")
	}
	if addMs == 0 && addBytes == 0 && !req.Unlimited && !req.ResetTraffic && req.Enable == nil {
		return nil, false, errors.New("at least one extension field is required")
	}

	rec, err := s.GetRecordByEmail(nil, email)
	if err != nil {
		return nil, false, err
	}

	nowMs := time.Now().UnixMilli()
	fromNowIfExpired := req.FromNowIfExpired == nil || *req.FromNowIfExpired
	enable := true
	if req.Enable != nil {
		enable = *req.Enable
	}

	updated := rec.ToClient()
	updated.Enable = enable

	if addMs > 0 {
		switch {
		case updated.ExpiryTime < 0:
			// Negative expiryTime means "start countdown on first use".
			updated.ExpiryTime -= addMs
		case updated.ExpiryTime == 0:
			updated.ExpiryTime = nowMs + addMs
		case updated.ExpiryTime < nowMs && fromNowIfExpired:
			updated.ExpiryTime = nowMs + addMs
		default:
			updated.ExpiryTime += addMs
		}
	}

	if req.Unlimited {
		updated.TotalGB = 0
	} else if addBytes > 0 {
		if req.ResetTraffic {
			updated.TotalGB = addBytes
		} else {
			updated.TotalGB += addBytes
		}
	}

	needRestart, err := s.Update(inboundSvc, rec.Id, *updated, rec.LimitHwid)
	if err != nil {
		return nil, needRestart, err
	}

	if req.ResetTraffic {
		resetRestart, resetErr := s.ResetTrafficByEmail(inboundSvc, rec.Email)
		if resetRestart {
			needRestart = true
		}
		if resetErr != nil {
			return nil, needRestart, resetErr
		}
	}

	fresh, err := s.GetRecordByEmail(nil, rec.Email)
	if err != nil {
		return nil, needRestart, err
	}
	var traffic xray.ClientTraffic
	_ = database.GetDB().Where("LOWER(email) = LOWER(?)", fresh.Email).First(&traffic).Error

	EmitClientWebhookAsync(ClientEventExtended, fresh, &traffic)

	return &ClientExtendResult{
		Email:        fresh.Email,
		UUID:         fresh.UUID,
		SubID:        fresh.SubID,
		ExpiryTime:   fresh.ExpiryTime,
		TotalGB:      fresh.TotalGB,
		Up:           traffic.Up,
		Down:         traffic.Down,
		Enable:       fresh.Enable,
		ResetTraffic: req.ResetTraffic,
	}, needRestart, nil
}
