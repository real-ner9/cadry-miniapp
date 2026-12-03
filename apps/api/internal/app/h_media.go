package app

import (
	"bytes"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/disintegration/imaging"
	"github.com/gen2brain/heic"
	"github.com/gen2brain/webp"
	_ "golang.org/x/image/webp"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/pdftext"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
)

const (
	maxImageSize = 10 << 20
	maxPDFSize   = 5 << 20
	avatarSize   = 512
)

var imageTypes = map[string][]string{
	"image/jpeg": {".jpg", ".jpeg"},
	"image/png":  {".png"},
	"image/webp": {".webp"},
	"image/heic": {".heic"},
	"image/heif": {".heif"},
}

// uploadedFile is the "file" field of a multipart body.
type uploadedFile struct {
	name, contentType string
	data              []byte
}

// readUpload reads the "file" part. file is nil when there is none; tooBig
// when the body is far over the limit (the part never fully arrives).
func readUpload(w http.ResponseWriter, r *http.Request, limit int64) (file *uploadedFile, tooBig bool, err error) {
	r.Body = http.MaxBytesReader(w, r.Body, limit+1<<20)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var maxErr *http.MaxBytesError
		return nil, errors.As(err, &maxErr), nil
	}
	f, header, err := r.FormFile("file")
	if err != nil {
		return nil, false, nil
	}
	defer f.Close()
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, false, err
	}
	return &uploadedFile{name: header.Filename, contentType: partType(header), data: data}, false, nil
}

func partType(h *multipart.FileHeader) string {
	ct := h.Header.Get("Content-Type")
	if i := strings.IndexByte(ct, ';'); i >= 0 {
		ct = ct[:i]
	}
	return strings.TrimSpace(strings.ToLower(ct))
}

// POST /api/upload — images (avatar)
func (a *App) handleUploadImage(w http.ResponseWriter, r *http.Request) {
	file, tooBig, err := readUpload(w, r, maxImageSize)
	if err != nil {
		slog.Error("upload: image failed", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to upload file")
		return
	}
	if tooBig {
		fail(w, http.StatusBadRequest, "Image must be under 10MB")
		return
	}
	if file == nil {
		fail(w, http.StatusBadRequest, "No file provided")
		return
	}
	ext := strings.ToLower(filepath.Ext(file.name))
	if allowed, ok := imageTypes[file.contentType]; !ok || !contains(allowed, ext) {
		fail(w, http.StatusBadRequest, "Only jpg, png, webp or heic images are allowed")
		return
	}
	if len(file.data) > maxImageSize {
		fail(w, http.StatusBadRequest, "Image must be under 10MB")
		return
	}

	// Re-encode to a 512px square webp; the output also drops EXIF (GPS, camera)
	avatar, err := encodeAvatar(file.data, file.contentType)
	if err != nil {
		fail(w, http.StatusBadRequest, "Could not read this image, try a jpg or png")
		return
	}
	filename := "images/" + userID(r) + "-" + uuid() + ".webp"
	url, err := a.s3.Upload(r.Context(), avatar, filename, "image/webp")
	if err != nil {
		slog.Error("upload: image failed", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to upload file")
		return
	}
	ok(w, map[string]string{"url": url, "filename": filename})
}

// encodeAvatar applies the EXIF orientation, crops to a centered square, shrinks
// it to at most 512px (never enlarging) and encodes webp at quality 85.
func encodeAvatar(data []byte, contentType string) ([]byte, error) {
	var img image.Image
	var err error
	if contentType == "image/heic" || contentType == "image/heif" {
		img, err = heic.Decode(bytes.NewReader(data))
	} else {
		img, err = imaging.Decode(bytes.NewReader(data), imaging.AutoOrientation(true))
	}
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	side := min(b.Dx(), b.Dy())
	target := min(side, avatarSize)
	img = imaging.Fill(img, target, target, imaging.Center, imaging.Lanczos)
	var out bytes.Buffer
	if err := webp.Encode(&out, img, webp.Options{Quality: 85}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// POST /api/upload/resume — a PDF resume; stores the file and its extracted text
func (a *App) handleUploadResume(w http.ResponseWriter, r *http.Request) {
	id := userID(r)
	file, tooBig, err := readUpload(w, r, maxPDFSize)
	if err != nil {
		slog.Error("upload: resume failed", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to upload resume")
		return
	}
	if tooBig {
		fail(w, http.StatusBadRequest, "Resume must be under 5MB")
		return
	}
	if file == nil {
		fail(w, http.StatusBadRequest, "No file provided")
		return
	}
	if file.contentType != "application/pdf" || strings.ToLower(filepath.Ext(file.name)) != ".pdf" {
		fail(w, http.StatusBadRequest, "Resume must be a PDF")
		return
	}
	if len(file.data) > maxPDFSize {
		fail(w, http.StatusBadRequest, "Resume must be under 5MB")
		return
	}

	// Unguessable name: /api/media has no auth, the link itself is the access.
	// The user id prefix lets account deletion find every file.
	resumeURL, err := a.s3.Upload(r.Context(), file.data, "resumes/"+id+"-"+uuid()+".pdf", "application/pdf")
	if err != nil {
		slog.Error("upload: resume failed", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to upload resume")
		return
	}
	text, err := pdftext.Extract(file.data, pdftext.DefaultMaxChars)
	if err != nil {
		slog.Error("upload: pdf text extraction failed", "err", err)
	}
	var resumeText *string
	if text != "" {
		resumeText = &text
	}
	s := &setter{}
	s.set("resumeUrl", resumeURL)
	s.set("resumeText", resumeText)
	a.respondUpdatedUser(w, r, s)
}

// Only the prefixes the API writes; keys never change (timestamp or uuid in the
// name), so files are cached for good by browsers and Cloudflare.
var mediaKey = regexp.MustCompile(`^(video-notes|answers|images|resumes|samples)/[A-Za-z0-9._-]+$`)

// GET /api/media/<key> — files from the private bucket, with Range support for video
func (a *App) handleMedia(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if !mediaKey.MatchString(key) {
		fail(w, http.StatusNotFound, "Not found")
		return
	}
	rangeHeader := r.Header.Get("Range")
	obj, err := a.s3.Get(r.Context(), key, rangeHeader)
	if err != nil {
		switch {
		case errors.Is(err, storage.ErrRangeNotSatisfiable):
			w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
		case errors.Is(err, storage.ErrNotFound):
			fail(w, http.StatusNotFound, "Not found")
		default:
			slog.Error("media: read failed", "key", key, "err", err)
			fail(w, http.StatusNotFound, "Not found")
		}
		return
	}
	defer obj.Body.Close()
	h := w.Header()
	h.Set("Content-Type", obj.ContentType)
	h.Set("Cache-Control", "public, max-age=31536000, immutable")
	h.Set("Accept-Ranges", "bytes")
	if obj.Length != nil {
		h.Set("Content-Length", strconv.FormatInt(*obj.Length, 10))
	}
	if obj.ETag != "" {
		h.Set("ETag", obj.ETag)
	}
	status := http.StatusOK
	if obj.ContentRange != "" {
		h.Set("Content-Range", obj.ContentRange)
		if rangeHeader != "" {
			status = http.StatusPartialContent
		}
	}
	w.WriteHeader(status)
	if r.Method != http.MethodHead {
		io.Copy(w, obj.Body)
	}
}
