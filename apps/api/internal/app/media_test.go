package app

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"testing"

	xwebp "golang.org/x/image/webp"
)

func pngOf(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for x := range w {
		for y := range h {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 200, 255})
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func TestEncodeAvatar(t *testing.T) {
	cases := []struct{ w, h, want int }{
		{800, 600, 512}, // cropped to a square, shrunk to 512
		{100, 50, 50},   // never enlarged
	}
	for _, c := range cases {
		out, err := encodeAvatar(pngOf(c.w, c.h), "image/png")
		if err != nil {
			t.Fatal(err)
		}
		cfg, err := xwebp.DecodeConfig(bytes.NewReader(out))
		if err != nil {
			t.Fatalf("not a webp: %v", err)
		}
		if cfg.Width != c.want || cfg.Height != c.want {
			t.Errorf("%dx%d → %dx%d, want %d", c.w, c.h, cfg.Width, cfg.Height, c.want)
		}
	}
	if _, err := encodeAvatar([]byte("not an image"), "image/jpeg"); err == nil {
		t.Fatal("garbage should fail")
	}
}
