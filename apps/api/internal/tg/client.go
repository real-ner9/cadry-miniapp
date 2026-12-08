package tg

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// DefaultBaseURL is the public Bot API.
const DefaultBaseURL = "https://api.telegram.org"

// Client calls the Bot API for one bot token.
type Client struct {
	Token   string
	BaseURL string
	HTTP    *http.Client
}

// New returns a client for the public Bot API.
func New(token string) *Client {
	return &Client{Token: token, BaseURL: DefaultBaseURL, HTTP: &http.Client{Timeout: 60 * time.Second}}
}

// APIError is an error answer from Telegram (ok: false).
type APIError struct {
	Code        int
	Description string
}

func (e *APIError) Error() string { return fmt.Sprintf("telegram: %d %s", e.Code, e.Description) }

// IsAPIError reports whether err is a Telegram error with one of the codes.
func IsAPIError(err error, codes ...int) bool {
	var e *APIError
	if !errors.As(err, &e) {
		return false
	}
	for _, c := range codes {
		if e.Code == c {
			return true
		}
	}
	return len(codes) == 0
}

type envelope struct {
	OK          bool            `json:"ok"`
	Result      json.RawMessage `json:"result"`
	ErrorCode   int             `json:"error_code"`
	Description string          `json:"description"`
}

// Call invokes a method with JSON params and decodes the result into out (may be nil).
func (c *Client) Call(ctx context.Context, method string, params any, out any) error {
	body, err := json.Marshal(params)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("%s/bot%s/%s", strings.TrimRight(c.BaseURL, "/"), c.Token, method), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.HTTP.Do(req)
	if err != nil {
		return fmt.Errorf("telegram %s: %w", method, stripURL(err))
	}
	defer res.Body.Close()
	var env envelope
	if err := json.NewDecoder(res.Body).Decode(&env); err != nil {
		return fmt.Errorf("telegram %s: bad response (%d): %w", method, res.StatusCode, err)
	}
	if !env.OK {
		return &APIError{Code: env.ErrorCode, Description: env.Description}
	}
	if out != nil {
		return json.Unmarshal(env.Result, out)
	}
	return nil
}

// GetMe returns the bot's own account.
func (c *Client) GetMe(ctx context.Context) (*User, error) {
	var u User
	return &u, c.Call(ctx, "getMe", struct{}{}, &u)
}

// GetFile resolves a file id to a downloadable path.
func (c *Client) GetFile(ctx context.Context, fileID string) (*File, error) {
	var f File
	return &f, c.Call(ctx, "getFile", map[string]any{"file_id": fileID}, &f)
}

// Download fetches a file by id. Telegram file links carry the token, so
// files are always copied into our own storage, never linked.
func (c *Client) Download(ctx context.Context, fileID string) ([]byte, error) {
	f, err := c.GetFile(ctx, fileID)
	if err != nil {
		return nil, err
	}
	if f.FilePath == "" {
		return nil, fmt.Errorf("telegram returned no file_path for %s", fileID)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/file/bot%s/%s", strings.TrimRight(c.BaseURL, "/"), c.Token, f.FilePath), nil)
	if err != nil {
		return nil, err
	}
	res, err := c.HTTP.Do(req)
	if err != nil {
		return nil, fmt.Errorf("telegram file download: %w", stripURL(err))
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("telegram file download failed: %d", res.StatusCode)
	}
	return io.ReadAll(res.Body)
}

// SendOptions are the optional sendMessage fields this bot uses.
type SendOptions struct {
	ReplyMarkup        *InlineKeyboardMarkup
	DisableLinkPreview bool
}

// SendMessage sends a text message.
func (c *Client) SendMessage(ctx context.Context, chatID int64, text string, opts SendOptions) error {
	_, err := c.Send(ctx, chatID, text, opts)
	return err
}

// Send sends a text message and returns its id, for editing it later.
func (c *Client) Send(ctx context.Context, chatID int64, text string, opts SendOptions) (int64, error) {
	p := map[string]any{"chat_id": chatID, "text": text}
	if opts.ReplyMarkup != nil {
		p["reply_markup"] = opts.ReplyMarkup
	}
	if opts.DisableLinkPreview {
		p["link_preview_options"] = map[string]any{"is_disabled": true}
	}
	var sent Message
	if err := c.Call(ctx, "sendMessage", p, &sent); err != nil {
		return 0, err
	}
	return sent.MessageID, nil
}

// EditMessage replaces a message's text and keyboard (nil removes the keyboard).
func (c *Client) EditMessage(ctx context.Context, chatID, messageID int64, text string, markup *InlineKeyboardMarkup) error {
	p := map[string]any{"chat_id": chatID, "message_id": messageID, "text": text}
	if markup != nil {
		p["reply_markup"] = markup
	}
	return c.Call(ctx, "editMessageText", p, nil)
}

// SetMessageReaction puts one emoji reaction on a message, replacing the bot's
// previous one. Telegram accepts only its standard reaction emoji.
func (c *Client) SetMessageReaction(ctx context.Context, chatID, messageID int64, emoji string) error {
	return c.Call(ctx, "setMessageReaction", map[string]any{
		"chat_id": chatID, "message_id": messageID,
		"reaction": []map[string]string{{"type": "emoji", "emoji": emoji}},
	}, nil)
}

// SendChatAction shows "typing", "upload_video_note" and the like under the
// bot's name for about five seconds.
func (c *Client) SendChatAction(ctx context.Context, chatID int64, action string) error {
	return c.Call(ctx, "sendChatAction", map[string]any{"chat_id": chatID, "action": action}, nil)
}

// Photo is a picture to send: a file id Telegram already has, or bytes to upload.
type Photo struct {
	FileID string
	Name   string
	Data   []byte
}

// SendPhoto sends a picture with a caption and returns its file id, which
// sends the same picture again without another upload.
func (c *Client) SendPhoto(ctx context.Context, chatID int64, photo Photo, caption string, opts SendOptions) (string, error) {
	var sent Message
	if photo.FileID != "" {
		p := map[string]any{"chat_id": chatID, "photo": photo.FileID, "caption": caption}
		if opts.ReplyMarkup != nil {
			p["reply_markup"] = opts.ReplyMarkup
		}
		if err := c.Call(ctx, "sendPhoto", p, &sent); err != nil {
			return "", err
		}
		return largestPhoto(&sent, photo.FileID), nil
	}

	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	form.WriteField("chat_id", strconv.FormatInt(chatID, 10))
	form.WriteField("caption", caption)
	if opts.ReplyMarkup != nil {
		markup, err := json.Marshal(opts.ReplyMarkup)
		if err != nil {
			return "", err
		}
		form.WriteField("reply_markup", string(markup))
	}
	file, err := form.CreateFormFile("photo", photo.Name)
	if err != nil {
		return "", err
	}
	file.Write(photo.Data)
	form.Close()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("%s/bot%s/sendPhoto", strings.TrimRight(c.BaseURL, "/"), c.Token), &body)
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	res, err := c.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("telegram sendPhoto: %w", stripURL(err))
	}
	defer res.Body.Close()
	var env envelope
	if err := json.NewDecoder(res.Body).Decode(&env); err != nil {
		return "", fmt.Errorf("telegram sendPhoto: bad response (%d): %w", res.StatusCode, err)
	}
	if !env.OK {
		return "", &APIError{Code: env.ErrorCode, Description: env.Description}
	}
	json.Unmarshal(env.Result, &sent)
	return largestPhoto(&sent, ""), nil
}

// largestPhoto is the file id of the biggest size Telegram stored.
func largestPhoto(m *Message, fallback string) string {
	if len(m.Photo) == 0 {
		return fallback
	}
	return m.Photo[len(m.Photo)-1].FileID
}

// SetMyDescription sets the text an empty chat with the bot shows ("What can
// this bot do?"), up to 512 characters. languageCode "" is the default.
func (c *Client) SetMyDescription(ctx context.Context, text, languageCode string) error {
	p := map[string]any{"description": text}
	if languageCode != "" {
		p["language_code"] = languageCode
	}
	return c.Call(ctx, "setMyDescription", p, nil)
}

// SetMyShortDescription sets the line on the bot's profile and in shared
// links, up to 120 characters.
func (c *Client) SetMyShortDescription(ctx context.Context, text, languageCode string) error {
	p := map[string]any{"short_description": text}
	if languageCode != "" {
		p["language_code"] = languageCode
	}
	return c.Call(ctx, "setMyShortDescription", p, nil)
}

// AnswerCallbackQuery stops the button's spinner, optionally with a toast.
func (c *Client) AnswerCallbackQuery(ctx context.Context, id, text string) error {
	p := map[string]any{"callback_query_id": id}
	if text != "" {
		p["text"] = text
	}
	return c.Call(ctx, "answerCallbackQuery", p, nil)
}

// EditMessageText replaces a message's text (and drops its keyboard).
func (c *Client) EditMessageText(ctx context.Context, chatID, messageID int64, text string) error {
	return c.Call(ctx, "editMessageText", map[string]any{"chat_id": chatID, "message_id": messageID, "text": text}, nil)
}

// RemoveReplyMarkup takes the inline keyboard off a message.
func (c *Client) RemoveReplyMarkup(ctx context.Context, chatID, messageID int64) error {
	return c.Call(ctx, "editMessageReplyMarkup", map[string]any{"chat_id": chatID, "message_id": messageID}, nil)
}

// AnswerPreCheckoutQuery approves or declines a payment before it happens.
func (c *Client) AnswerPreCheckoutQuery(ctx context.Context, id string, ok bool, errorMessage string) error {
	p := map[string]any{"pre_checkout_query_id": id, "ok": ok}
	if !ok {
		p["error_message"] = errorMessage
	}
	return c.Call(ctx, "answerPreCheckoutQuery", p, nil)
}

// CreateInvoiceLink makes a Stars invoice link; a subscription period makes it renew.
func (c *Client) CreateInvoiceLink(ctx context.Context, title, description, payload, currency string, prices []LabeledPrice, subscriptionPeriod int) (string, error) {
	p := map[string]any{
		"title":          title,
		"description":    description,
		"payload":        payload,
		"provider_token": "", // Stars need no payment provider
		"currency":       currency,
		"prices":         prices,
	}
	if subscriptionPeriod > 0 {
		p["subscription_period"] = subscriptionPeriod
	}
	var link string
	return link, c.Call(ctx, "createInvoiceLink", p, &link)
}

// EditUserStarSubscription cancels (or re-enables) a user's Stars subscription.
func (c *Client) EditUserStarSubscription(ctx context.Context, userID int64, chargeID string, canceled bool) error {
	return c.Call(ctx, "editUserStarSubscription", map[string]any{
		"user_id": userID, "telegram_payment_charge_id": chargeID, "is_canceled": canceled,
	}, nil)
}

// SetMyCommands sets the command list, for one language when languageCode isn't empty.
func (c *Client) SetMyCommands(ctx context.Context, commands []BotCommand, languageCode string) error {
	p := map[string]any{"commands": commands}
	if languageCode != "" {
		p["language_code"] = languageCode
	}
	return c.Call(ctx, "setMyCommands", p, nil)
}

// SetWebAppMenuButton makes the chat's menu button open the mini app.
func (c *Client) SetWebAppMenuButton(ctx context.Context, text, url string) error {
	return c.Call(ctx, "setChatMenuButton", map[string]any{
		"menu_button": map[string]any{"type": "web_app", "text": text, "web_app": WebAppInfo{URL: url}},
	}, nil)
}

// DeleteWebhook switches the bot to long polling.
func (c *Client) DeleteWebhook(ctx context.Context) error {
	return c.Call(ctx, "deleteWebhook", map[string]any{"drop_pending_updates": false}, nil)
}

// SetWebhook points Telegram at our webhook with a secret header.
func (c *Client) SetWebhook(ctx context.Context, url, secret string) error {
	return c.Call(ctx, "setWebhook", map[string]any{"url": url, "secret_token": secret}, nil)
}

// GetUpdates long-polls for updates after offset.
func (c *Client) GetUpdates(ctx context.Context, offset int64, timeoutSec int) ([]Update, error) {
	var updates []Update
	return updates, c.Call(ctx, "getUpdates", map[string]any{"offset": offset, "timeout": timeoutSec}, &updates)
}

// stripURL drops the request URL from a transport error: Bot API URLs carry
// the token, and these errors end up in logs.
func stripURL(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		return ue.Err
	}
	return err
}
