package initdata

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"
)

const botToken = "123456789:TEST-TOKEN-abcdefghijklmnopqrstuv"

// sign signs params exactly the way Telegram does.
func sign(params map[string]string, token string) string {
	keys := make([]string, 0, len(params))
	for k := range params {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var lines []string
	for _, k := range keys {
		lines = append(lines, k+"="+params[k])
	}
	m := hmac.New(sha256.New, []byte("WebAppData"))
	m.Write([]byte(token))
	h := hmac.New(sha256.New, m.Sum(nil))
	h.Write([]byte(strings.Join(lines, "\n")))
	v := url.Values{}
	for k, val := range params {
		v.Set(k, val)
	}
	v.Set("hash", hex.EncodeToString(h.Sum(nil)))
	return v.Encode()
}

func fresh() map[string]string {
	user, _ := json.Marshal(map[string]any{"id": 42, "first_name": "Ann", "last_name": "Lee", "username": "ann", "language_code": "ru"})
	return map[string]string{
		"user":      string(user),
		"auth_date": strconv.FormatInt(time.Now().Unix(), 10),
		"query_id":  "AAHdF6IQAAAAAN0XohDhrOrc",
		"signature": "not-checked-here",
	}
}

func TestVerifyAcceptsSignedData(t *testing.T) {
	if !Verify(sign(fresh(), botToken), botToken, DefaultMaxAge) {
		t.Fatal("expected valid")
	}
}

func TestVerifyRejectsOtherToken(t *testing.T) {
	if Verify(sign(fresh(), botToken), "999:other", DefaultMaxAge) {
		t.Fatal("expected invalid")
	}
}

func TestVerifyRejectsTampering(t *testing.T) {
	raw := sign(fresh(), botToken)
	tampered := strings.Replace(raw, url.QueryEscape(`"id":42`), url.QueryEscape(`"id":43`), 1)
	if tampered == raw {
		t.Fatal("tampering did not change the data")
	}
	if Verify(tampered, botToken, DefaultMaxAge) {
		t.Fatal("expected invalid")
	}
}

func TestVerifyRejectsMissingAndMalformedHash(t *testing.T) {
	if Verify("user=x&auth_date=1", botToken, DefaultMaxAge) || Verify("user=x&auth_date=1&hash=zz", botToken, DefaultMaxAge) {
		t.Fatal("expected invalid")
	}
}

func TestVerifyRejectsExpired(t *testing.T) {
	p := fresh()
	p["auth_date"] = strconv.FormatInt(time.Now().Unix()-2*86400, 10)
	old := sign(p, botToken)
	if Verify(old, botToken, DefaultMaxAge) {
		t.Fatal("expected expired")
	}
	if !Verify(old, botToken, 3*24*time.Hour) {
		t.Fatal("expected valid with a longer window")
	}
}

func TestParseUserAndStartParam(t *testing.T) {
	p := fresh()
	p["start_param"] = "ref_1"
	parsed := Parse(sign(p, botToken))
	if parsed == nil || parsed.User == nil || parsed.User.ID != 42 || parsed.User.FirstName != "Ann" || *parsed.User.Username != "ann" || *parsed.User.LanguageCode != "ru" {
		t.Fatalf("bad user: %+v", parsed)
	}
	if parsed.StartParam == nil || *parsed.StartParam != "ref_1" || parsed.AuthDate <= 0 {
		t.Fatalf("bad fields: %+v", parsed)
	}
}

func TestParseMissingAndBrokenUser(t *testing.T) {
	if p := Parse("auth_date=1&hash=x"); p == nil || p.User != nil {
		t.Fatal("expected a null user")
	}
	if Parse("user=%7Bnope&auth_date=1&hash=x") != nil {
		t.Fatal("expected nil on broken JSON")
	}
	if p := Parse("user=" + url.QueryEscape(`{"id":"1"}`) + "&auth_date=1"); p == nil || p.User != nil {
		t.Fatal("expected a null user without the required fields")
	}
}
