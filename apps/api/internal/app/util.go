package app

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
)

// newID returns a cuid (v1), the id format Prisma generated for every row:
// "c" + time + counter + fingerprint + random, base 36, 25 characters.
func newID() string {
	ts := strconv.FormatInt(time.Now().UnixMilli(), 36)
	n := cuidCounter.Add(1) % (36 * 36 * 36 * 36)
	return "c" + pad(ts, 8) + pad(strconv.FormatInt(n, 36), 4) + cuidFingerprint() + randomBlock() + randomBlock()
}

var (
	cuidCounter atomic.Int64
	fpOnce      sync.Once
	fp          string
)

func cuidFingerprint() string {
	fpOnce.Do(func() {
		host, _ := os.Hostname()
		sum := os.Getpid() + len(host) + 36
		for _, r := range host {
			sum += int(r)
		}
		fp = pad(strconv.FormatInt(int64(os.Getpid()%(36*36)), 36), 2) + pad(strconv.FormatInt(int64(sum%(36*36)), 36), 2)
	})
	return fp
}

func randomBlock() string {
	n, _ := rand.Int(rand.Reader, big.NewInt(36*36*36*36))
	return pad(strconv.FormatInt(n.Int64(), 36), 4)
}

func pad(s string, size int) string {
	if len(s) >= size {
		return s[len(s)-size:]
	}
	return strings.Repeat("0", size-len(s)) + s
}

// now is the current time at the database's precision (TIMESTAMP(3), UTC).
func now() time.Time { return time.Now().UTC().Truncate(time.Millisecond) }

// cut trims s and caps it at n characters, like s.trim().slice(0, n).
func cut(s string, n int) string { return prefix(strings.TrimSpace(s), n) }

// prefix caps s at n characters without splitting one.
func prefix(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func strp(s string) *string { return &s }

func itoa(n int) string { return strconv.Itoa(n) }

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// hashKey is a cache key over JSON-encodable parts.
func hashKey(parts ...any) string {
	b, _ := json.Marshal(parts)
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// randomURLToken is n random bytes in base64url without padding.
func randomURLToken(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
	var sb strings.Builder
	var acc, bits uint
	for _, c := range b {
		acc = acc<<8 | uint(c)
		bits += 8
		for bits >= 6 {
			bits -= 6
			sb.WriteByte(alphabet[(acc>>bits)&63])
		}
	}
	if bits > 0 {
		sb.WriteByte(alphabet[(acc<<(6-bits))&63])
	}
	return sb.String()
}

func uuid() string {
	b := make([]byte, 16)
	rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// ── JWT ─────────────────────────────────────────────────────────────────────

type claims struct {
	UserID string `json:"userId"`
	jwt.RegisteredClaims
}

// signToken issues a 30-day session, the same HS256 token the Node API issued.
func (a *App) signToken(userID string) string {
	t := time.Now()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims{
		UserID: userID,
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(t),
			ExpiresAt: jwt.NewNumericDate(t.Add(30 * 24 * time.Hour)),
		},
	})
	s, _ := token.SignedString([]byte(a.cfg.JWTSecret))
	return s
}

func (a *App) verifyToken(token string) (string, error) {
	var c claims
	_, err := jwt.ParseWithClaims(token, &c, func(*jwt.Token) (any, error) { return []byte(a.cfg.JWTSecret), nil },
		jwt.WithValidMethods([]string{"HS256"}))
	if err != nil {
		return "", err
	}
	if c.UserID == "" {
		return "", fmt.Errorf("token has no user")
	}
	return c.UserID, nil
}

// ── TTL cache ───────────────────────────────────────────────────────────────

// ttlCache is a small in-process cache with per-entry expiry, capped by entry
// count (oldest evicted first).
type ttlCache struct {
	mu      sync.Mutex
	ttl     time.Duration
	max     int
	entries map[string]cacheEntry
	order   []string
}

type cacheEntry struct {
	value   any
	expires time.Time
}

func newTTLCache(ttl time.Duration, max int) *ttlCache {
	return &ttlCache{ttl: ttl, max: max, entries: map[string]cacheEntry{}}
}

func (c *ttlCache) get(key string) (any, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.entries[key]
	if !ok {
		return nil, false
	}
	if time.Now().After(e.expires) {
		delete(c.entries, key)
		return nil, false
	}
	return e.value, true
}

func (c *ttlCache) set(key string, value any) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, exists := c.entries[key]; !exists {
		c.order = append(c.order, key)
	}
	c.entries[key] = cacheEntry{value: value, expires: time.Now().Add(c.ttl)}
	for len(c.entries) > c.max && len(c.order) > 0 {
		oldest := c.order[0]
		c.order = c.order[1:]
		delete(c.entries, oldest)
	}
	// keep the order slice from growing without bound when keys are re-set
	if len(c.order) > 4*c.max {
		live := c.order[:0]
		for _, k := range c.order {
			if _, ok := c.entries[k]; ok {
				live = append(live, k)
			}
		}
		c.order = live
	}
}
