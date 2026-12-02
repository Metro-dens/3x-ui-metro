package service

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/mhsanaei/3x-ui/v3/internal/database"
	"github.com/mhsanaei/3x-ui/v3/internal/xray"
)

const (
	mvMagicPrefix     = "MV1:"
	mvDefaultSeed     = "MetroDens::MetroVPN::SealedConfig::2026"
	mvIVLength        = 12
	mvMaxDecodedBytes = 256 * 1024
)

var mvSafeFilenameRe = regexp.MustCompile(`[^a-zA-Z0-9._-]+`)

// MvConfigPayload matches MetroVPN Android's MvConfigCodec JSON schema.
type MvConfigPayload struct {
	Ver              int    `json:"ver"`
	App              string `json:"app"`
	Name             string `json:"name"`
	RawURI           string `json:"rawUri"`
	Note             string `json:"note"`
	QuotaUpBytes     int64  `json:"quotaUpBytes"`
	QuotaDownBytes   int64  `json:"quotaDownBytes"`
	QuotaTotalBytes  int64  `json:"quotaTotalBytes"`
	QuotaExpiryMs    int64  `json:"quotaExpiryMs"`
	QuotaEnabled     bool   `json:"quotaEnabled"`
	QuotaUpdatedAtMs int64  `json:"quotaUpdatedAtMs"`
	QuotaEmail       string `json:"quotaEmail"`
}

// MvConfigOptions allows callers (bots/UI) to override transport/display metadata.
type MvConfigOptions struct {
	InboundID int
	Host      string
	Port      int
	SNI       string
	VCN       string
	Remark    string
	Note      string
}

// MvConfigExport is returned by GET /panel/api/clients/mvConfig/:email.
type MvConfigExport struct {
	Email     string `json:"email" example:"vip-user-01"`
	Name      string `json:"name" example:"Dialog-Zoom-VIP"`
	RawURI    string `json:"rawUri" example:"vless://uuid@vpn.metrodens.site:443?security=tls&sni=st1.zoom.us&type=tcp&vcn=vpn.metrodens.site#Dialog-Zoom-VIP"`
	MvContent string `json:"mvContent" example:"MV1:base64url-payload"`
	Filename  string `json:"filename" example:"Dialog-Zoom-VIP.mv"`
}

func EncodeMvConfig(seed string, payload MvConfigPayload) (string, error) {
	if strings.TrimSpace(payload.RawURI) == "" {
		return "", errors.New("rawUri is required")
	}
	if payload.Ver == 0 {
		payload.Ver = 1
	}
	if payload.App == "" {
		payload.App = "MetroVPN"
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	gcm, err := mvCipher(seed)
	if err != nil {
		return "", err
	}
	iv := make([]byte, mvIVLength)
	if _, err := io.ReadFull(rand.Reader, iv); err != nil {
		return "", err
	}
	ciphertext := gcm.Seal(nil, iv, raw, nil)
	combined := make([]byte, 0, len(iv)+len(ciphertext))
	combined = append(combined, iv...)
	combined = append(combined, ciphertext...)
	return mvMagicPrefix + base64.RawURLEncoding.EncodeToString(combined), nil
}

func DecodeMvConfig(seed, content string) (*MvConfigPayload, error) {
	cleaned := strings.TrimSpace(content)
	if !strings.HasPrefix(cleaned, mvMagicPrefix) {
		return nil, errors.New("invalid .mv prefix")
	}
	if len(cleaned) > mvMaxDecodedBytes*2 {
		return nil, errors.New(".mv payload exceeds size limit")
	}
	combined, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(strings.TrimPrefix(cleaned, mvMagicPrefix)))
	if err != nil {
		return nil, err
	}
	if len(combined) <= mvIVLength+16 {
		return nil, errors.New("corrupted .mv payload")
	}
	gcm, err := mvCipher(seed)
	if err != nil {
		return nil, err
	}
	plain, err := gcm.Open(nil, combined[:mvIVLength], combined[mvIVLength:], nil)
	if err != nil {
		return nil, err
	}
	var payload MvConfigPayload
	if err := json.Unmarshal(plain, &payload); err != nil {
		return nil, err
	}
	return &payload, nil
}

func mvCipher(seed string) (cipher.AEAD, error) {
	if strings.TrimSpace(seed) == "" {
		seed = mvDefaultSeed
	}
	sum := sha256.Sum256([]byte(seed))
	block, err := aes.NewCipher(sum[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// AppendVcnToURI injects vcn (verifyPeerCertByName) into VLESS/Trojan TLS links.
func AppendVcnToURI(rawURI, vcn string) string {
	u, err := url.Parse(strings.TrimSpace(rawURI))
	if err != nil {
		return rawURI
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "vless" && scheme != "trojan" {
		return rawURI
	}
	q := u.Query()
	effectiveVcn := strings.TrimSpace(vcn)
	if effectiveVcn == "" {
		host := u.Hostname()
		sni := strings.TrimSpace(q.Get("sni"))
		if strings.EqualFold(q.Get("security"), "tls") && host != "" && sni != "" && !strings.EqualFold(host, sni) {
			effectiveVcn = host
		}
	}
	if effectiveVcn == "" {
		return rawURI
	}
	q.Set("vcn", effectiveVcn)
	u.RawQuery = q.Encode()
	return u.String()
}

func (s *ClientService) BuildClientMvConfig(inboundSvc *InboundService, settingSvc *SettingService, reqHost, email string, opts MvConfigOptions) (*MvConfigExport, error) {
	rec, err := s.GetRecordByEmail(nil, email)
	if err != nil {
		return nil, err
	}

	var rawURI string
	if strings.TrimSpace(opts.Host) != "" && strings.TrimSpace(opts.SNI) != "" && rec.UUID != "" {
		port := opts.Port
		if port <= 0 {
			port = 443
		}
		remark := strings.TrimSpace(opts.Remark)
		if remark == "" {
			remark = rec.Email
		}
		q := url.Values{}
		q.Set("alpn", "h2,http/1.1")
		q.Set("encryption", "none")
		q.Set("fp", "chrome")
		q.Set("security", "tls")
		q.Set("sni", strings.TrimSpace(opts.SNI))
		q.Set("type", "tcp")
		vcn := strings.TrimSpace(opts.VCN)
		if vcn == "" {
			vcn = strings.TrimSpace(opts.Host)
		}
		if vcn != "" {
			q.Set("vcn", vcn)
		}
		u := &url.URL{
			Scheme:   "vless",
			User:     url.User(rec.UUID),
			Host:     fmt.Sprintf("%s:%d", strings.TrimSpace(opts.Host), port),
			RawQuery: q.Encode(),
			Fragment: remark,
		}
		rawURI = u.String()
	} else {
		links, linkErr := selectClientLinksForMv(inboundSvc, reqHost, rec.Email, opts.InboundID)
		if linkErr != nil {
			return nil, linkErr
		}
		if len(links) == 0 {
			return nil, errors.New("no share links available for client")
		}
		rawURI = AppendVcnToURI(links[0], opts.VCN)
		if strings.TrimSpace(opts.Remark) != "" {
			if parsed, pErr := url.Parse(rawURI); pErr == nil {
				parsed.Fragment = strings.TrimSpace(opts.Remark)
				rawURI = parsed.String()
			}
		}
	}

	name := strings.TrimSpace(opts.Remark)
	if name == "" {
		if parsed, pErr := url.Parse(rawURI); pErr == nil && strings.TrimSpace(parsed.Fragment) != "" {
			name = strings.TrimSpace(parsed.Fragment)
		}
	}
	if name == "" {
		name = rec.Email
	}

	var up, down int64
	total := rec.TotalGB
	expiry := rec.ExpiryTime
	enabled := rec.Enable
	var traffic xray.ClientTraffic
	if err := database.GetDB().Where("LOWER(email) = LOWER(?)", rec.Email).First(&traffic).Error; err == nil {
		up = traffic.Up
		down = traffic.Down
		if traffic.Total > 0 {
			total = traffic.Total
		}
		if traffic.ExpiryTime != 0 {
			expiry = traffic.ExpiryTime
		}
		enabled = rec.Enable && traffic.Enable
	}

	seed, _ := settingSvc.GetMvConfigSeed()
	mvContent, err := EncodeMvConfig(seed, MvConfigPayload{
		Ver:              1,
		App:              "MetroVPN",
		Name:             name,
		RawURI:           rawURI,
		Note:             strings.TrimSpace(opts.Note),
		QuotaUpBytes:     up,
		QuotaDownBytes:   down,
		QuotaTotalBytes:  total,
		QuotaExpiryMs:    expiry,
		QuotaEnabled:     enabled,
		QuotaUpdatedAtMs: time.Now().UnixMilli(),
		QuotaEmail:       rec.Email,
	})
	if err != nil {
		return nil, err
	}

	return &MvConfigExport{
		Email:     rec.Email,
		Name:      name,
		RawURI:    rawURI,
		MvContent: mvContent,
		Filename:  safeMvFilename(name),
	}, nil
}

func selectClientLinksForMv(inboundSvc *InboundService, reqHost, email string, inboundID int) ([]string, error) {
	if inboundID > 0 {
		provider := subLinkProvider()
		if provider == nil {
			return nil, errors.New("sub link provider not registered")
		}
		inbound, err := inboundSvc.GetInbound(inboundID)
		if err != nil {
			return nil, err
		}
		return provider.LinksForClient(reqHost, inbound, email), nil
	}
	return inboundSvc.GetAllClientLinks(reqHost, email)
}

func safeMvFilename(name string) string {
	clean := strings.Trim(mvSafeFilenameRe.ReplaceAllString(name, "_"), "_")
	if clean == "" {
		clean = "metrovpn_config"
	}
	if len(clean) > 40 {
		clean = clean[:40]
	}
	return clean + ".mv"
}
