// Package storage is the private S3 bucket for media (video notes, avatars,
// resumes): SeaweedFS in docker-compose, any S3 works. Nothing is exposed
// directly; the API serves files at /api/media/<key>, so stored links are
// relative and work through the dev tunnel and in production alike.
package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	awshttp "github.com/aws/aws-sdk-go-v2/aws/transport/http"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	s3types "github.com/aws/aws-sdk-go-v2/service/s3/types"
)

// MediaPrefix is where the API serves bucket objects.
const MediaPrefix = "/api/media"

// UserMediaFolders hold a user's files; every key there starts with "<folder>/<userId>-".
var UserMediaFolders = []string{"video-notes", "answers", "images", "resumes"}

// MediaURL is the stored link for a key.
func MediaURL(key string) string { return MediaPrefix + "/" + key }

// KeyFromMediaURL is the object key of a stored link, or "" for anything that isn't ours.
func KeyFromMediaURL(url string) string {
	if strings.HasPrefix(url, MediaPrefix+"/") {
		return url[len(MediaPrefix)+1:]
	}
	return ""
}

type Store struct {
	client *s3.Client
	bucket string
}

// New connects to an S3-compatible endpoint with path-style addressing.
func New(endpoint, bucket, accessKey, secretKey string) *Store {
	client := s3.New(s3.Options{
		BaseEndpoint: aws.String(endpoint),
		Region:       "us-east-1",
		Credentials:  credentials.NewStaticCredentialsProvider(accessKey, secretKey, ""),
		UsePathStyle: true,
		// S3-compatible stores (SeaweedFS, MinIO) reject the newer default checksums
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
		ResponseChecksumValidation: aws.ResponseChecksumValidationWhenRequired,
	})
	return &Store{client: client, bucket: bucket}
}

// EnsureBucket creates the bucket on first start.
func (s *Store) EnsureBucket(ctx context.Context) error {
	if _, err := s.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: &s.bucket}); err == nil {
		return nil
	}
	_, err := s.client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: &s.bucket})
	return err
}

// Upload stores an object and returns its media URL.
func (s *Store) Upload(ctx context.Context, data []byte, key, contentType string) (string, error) {
	_, err := s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:        &s.bucket,
		Key:           &key,
		Body:          bytes.NewReader(data),
		ContentType:   &contentType,
		ContentLength: aws.Int64(int64(len(data))),
	})
	if err != nil {
		return "", err
	}
	return MediaURL(key), nil
}

// Object is a streamed bucket object, possibly a byte range of it.
type Object struct {
	Body         io.ReadCloser
	ContentType  string
	Length       *int64
	ContentRange string
	ETag         string
}

// ErrNotFound is a missing key; ErrRangeNotSatisfiable a bad Range header.
var (
	ErrNotFound            = errors.New("object not found")
	ErrRangeNotSatisfiable = errors.New("range not satisfiable")
)

// Get streams an object, optionally a byte range (video players seek with Range).
func (s *Store) Get(ctx context.Context, key, rangeHeader string) (*Object, error) {
	in := &s3.GetObjectInput{Bucket: &s.bucket, Key: &key}
	if rangeHeader != "" {
		in.Range = &rangeHeader
	}
	out, err := s.client.GetObject(ctx, in)
	if err != nil {
		return nil, classify(err)
	}
	obj := &Object{Body: out.Body, ContentType: "application/octet-stream", Length: out.ContentLength}
	if out.ContentType != nil {
		obj.ContentType = *out.ContentType
	}
	if out.ContentRange != nil {
		obj.ContentRange = *out.ContentRange
	}
	if out.ETag != nil {
		obj.ETag = *out.ETag
	}
	return obj, nil
}

func classify(err error) error {
	var noKey *s3types.NoSuchKey
	if errors.As(err, &noKey) {
		return ErrNotFound
	}
	var re *awshttp.ResponseError
	if errors.As(err, &re) {
		switch re.HTTPStatusCode() {
		case http.StatusNotFound:
			return ErrNotFound
		case http.StatusRequestedRangeNotSatisfiable:
			return ErrRangeNotSatisfiable
		}
	}
	return err
}

// Download reads a whole object into memory (resumes and video notes, a few MB at most).
func (s *Store) Download(ctx context.Context, key string) ([]byte, error) {
	obj, err := s.Get(ctx, key, "")
	if err != nil {
		return nil, err
	}
	defer obj.Body.Close()
	return io.ReadAll(obj.Body)
}

// DeleteByPrefix removes every object whose key starts with prefix and returns how many went.
func (s *Store) DeleteByPrefix(ctx context.Context, prefix string) (int, error) {
	removed := 0
	var token *string
	for {
		page, err := s.client.ListObjectsV2(ctx, &s3.ListObjectsV2Input{Bucket: &s.bucket, Prefix: &prefix, ContinuationToken: token})
		if err != nil {
			return removed, err
		}
		if len(page.Contents) > 0 {
			ids := make([]s3types.ObjectIdentifier, 0, len(page.Contents))
			for _, o := range page.Contents {
				ids = append(ids, s3types.ObjectIdentifier{Key: o.Key})
			}
			_, err := s.client.DeleteObjects(ctx, &s3.DeleteObjectsInput{
				Bucket: &s.bucket,
				Delete: &s3types.Delete{Objects: ids, Quiet: aws.Bool(true)},
			})
			if err != nil {
				return removed, fmt.Errorf("delete %s: %w", prefix, err)
			}
			removed += len(ids)
		}
		if page.NextContinuationToken == nil {
			return removed, nil
		}
		token = page.NextContinuationToken
	}
}
