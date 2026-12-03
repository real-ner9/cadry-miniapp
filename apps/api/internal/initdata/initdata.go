// Package initdata verifies and parses Telegram.WebApp.initData.
package initdata

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

// User is the subset of WebAppUser we use (https://core.telegram.org/bots/webapps#webappuser).
type User struct {
	ID           int64   `json:"id"`
	FirstName    string  `json:"first_name"`
	LastName     *string `json:"last_name,omitempty"`
	Username     *string `json:"username,omitempty"`
	LanguageCode *string `json:"language_code,omitempty"`
	PhotoURL     *string `json:"photo_url,omitempty"`
}

// Parsed is the part of initData the API reads.
type Parsed struct {
	User       *User
	AuthDate   int64
	StartParam *string
}

// DefaultMaxAge is how old initData may be.
const DefaultMaxAge = 24 * time.Hour

// pair keeps the raw order-independent key/value pairs. url.ParseQuery loses
// nothing we need: keys are unique in initData.
func pairs(raw string) (url.Values, bool) {
	v, err := url.ParseQuery(raw)
	return v, err == nil
}

// Verify checks that raw came from Telegram:
//
//	secret = HMAC_SHA256(key = "WebAppData", data = bot_token)
//	hash   = hex(HMAC_SHA256(key = secret, data = data_check_string))
//
// where data_check_string is every field except hash, sorted by key, joined as
// key=value with "\n".
func Verify(raw, botToken string, maxAge time.Duration) bool {
	params, ok := pairs(raw)
	if !ok {
		return false
	}
	hash := params.Get("hash")
	if hash == "" {
		return false
	}
	params.Del("hash")

	keys := make([]string, 0, len(params))
	for k := range params {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	lines := make([]string, 0, len(keys))
	for _, k := range keys {
		lines = append(lines, k+"="+params.Get(k))
	}

	secret := hmacSum([]byte("WebAppData"), []byte(botToken))
	computed := hmacSum(secret, []byte(strings.Join(lines, "\n")))
	given, err := hex.DecodeString(hash)
	if err != nil || !hmac.Equal(computed, given) {
		return false
	}

	authDate, err := strconv.ParseFloat(params.Get("auth_date"), 64)
	if err != nil || math.IsNaN(authDate) || math.IsInf(authDate, 0) {
		return false
	}
	return float64(time.Now().Unix())-authDate <= maxAge.Seconds()
}

func hmacSum(key, data []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write(data)
	return m.Sum(nil)
}

// Parse reads the user, auth_date and start_param. It returns nil when the
// user field is broken JSON; a user without id or first_name is left out.
func Parse(raw string) *Parsed {
	params, ok := pairs(raw)
	if !ok {
		return nil
	}
	out := &Parsed{}
	if s := params.Get("user"); s != "" {
		var probe map[string]any
		if err := json.Unmarshal([]byte(s), &probe); err != nil {
			return nil
		}
		_, idIsNumber := probe["id"].(float64)
		_, nameIsString := probe["first_name"].(string)
		if idIsNumber && nameIsString {
			var u User
			if err := json.Unmarshal([]byte(s), &u); err == nil {
				out.User = &u
			}
		}
	}
	out.AuthDate, _ = strconv.ParseInt(params.Get("auth_date"), 10, 64)
	if params.Has("start_param") {
		sp := params.Get("start_param")
		out.StartParam = &sp
	}
	return out
}
