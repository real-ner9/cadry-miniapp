package tg

import (
	"context"
	"strings"
	"testing"
)

func TestTransportErrorsDoNotLeakTheToken(t *testing.T) {
	c := New("123456:SECRET-token")
	c.BaseURL = "http://127.0.0.1:1"
	err := c.Call(context.Background(), "getMe", struct{}{}, nil)
	if err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Fatalf("err = %v", err)
	}
	if _, err := c.Download(context.Background(), "f"); err == nil || strings.Contains(err.Error(), "SECRET") {
		t.Fatalf("download err = %v", err)
	}
}
