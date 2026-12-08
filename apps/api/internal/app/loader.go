package app

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
)

// loaderFrames is the spinner: the moon going through its phases.
var loaderFrames = []string{"🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"}

const (
	loaderFrameEvery  = 700 * time.Millisecond
	loaderActionEvery = 4 * time.Second // a chat action lasts about five

	reactionSeen   = "👀"
	reactionDone   = "🔥"
	reactionFailed = "💔"
)

// loaderMinShow keeps the loader on screen long enough to be read when the
// work is quick. Tests set it to zero.
var loaderMinShow = 1500 * time.Millisecond

// loader shows that the bot is busy with a message someone sent: a reaction
// on that message at once, "sending a video" under the bot's name, and a
// status line with a moon that turns while the step text changes. It ends by
// turning into the bot's answer, so nothing is left behind in the chat.
//
//	l := b.startLoader(ctx, m, "Looking at your video note…")
//	l.step("Saving…")
//	l.done("Saved ✅", keyboard) // or l.fail("Couldn't save it")
//
// Everything here is best effort: when a call to Telegram fails the loader
// goes quiet and done/fail still deliver the answer as a plain message.
type loader struct {
	bot     *Bot
	chatID  int64
	source  int64 // the message being worked on, gets the reactions
	status  int64 // the status message, 0 when it couldn't be sent
	started time.Time

	mu    sync.Mutex
	text  string
	frame int

	stop chan struct{}
	wg   sync.WaitGroup
}

// startLoader reacts to m and starts the spinner with the first step's text.
func (b *Bot) startLoader(ctx context.Context, m *tg.Message, text string) *loader {
	l := &loader{bot: b, chatID: m.Chat.ID, source: m.MessageID, text: text, started: time.Now(), stop: make(chan struct{})}
	l.react(ctx, reactionSeen)
	l.action(ctx)
	id, err := b.api.Send(ctx, l.chatID, l.line(), tg.SendOptions{})
	if err != nil {
		slog.Warn("bot: loader message failed", "err", err)
	}
	l.status = id

	// The spinner outlives the request's own deadline only as long as the work does
	bg := context.WithoutCancel(ctx)
	l.wg.Add(1)
	go func() {
		defer l.wg.Done()
		frames := time.NewTicker(loaderFrameEvery)
		actions := time.NewTicker(loaderActionEvery)
		defer frames.Stop()
		defer actions.Stop()
		for {
			select {
			case <-l.stop:
				return
			case <-frames.C:
				l.mu.Lock()
				l.frame++
				l.mu.Unlock()
				l.redraw(bg)
			case <-actions.C:
				l.action(bg)
			}
		}
	}()
	return l
}

// step changes the text next to the spinner.
func (l *loader) step(ctx context.Context, text string) {
	l.mu.Lock()
	l.text = text
	l.mu.Unlock()
	l.redraw(ctx)
}

// done replaces the spinner with the answer and marks the source message.
func (l *loader) done(ctx context.Context, text string, markup *tg.InlineKeyboardMarkup) error {
	return l.finish(ctx, text, markup, reactionDone)
}

// fail replaces the spinner with what went wrong.
func (l *loader) fail(ctx context.Context, text string) error {
	return l.finish(ctx, text, nil, reactionFailed)
}

func (l *loader) finish(ctx context.Context, text string, markup *tg.InlineKeyboardMarkup, reaction string) error {
	if wait := loaderMinShow - time.Since(l.started); wait > 0 {
		select {
		case <-time.After(wait):
		case <-ctx.Done():
		}
	}
	close(l.stop)
	l.wg.Wait() // no late frame may land on top of the answer
	l.react(ctx, reaction)
	if l.status != 0 {
		if err := l.bot.api.EditMessage(ctx, l.chatID, l.status, text, markup); err == nil {
			return nil
		}
	}
	return l.bot.api.SendMessage(ctx, l.chatID, text, tg.SendOptions{ReplyMarkup: markup})
}

func (l *loader) line() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return loaderFrames[l.frame%len(loaderFrames)] + " " + l.text
}

func (l *loader) redraw(ctx context.Context) {
	if l.status == 0 {
		return
	}
	// "message is not modified" and rate limits are not worth a log line
	_ = l.bot.api.EditMessage(ctx, l.chatID, l.status, l.line(), nil)
}

func (l *loader) react(ctx context.Context, emoji string) {
	if l.source == 0 {
		return
	}
	_ = l.bot.api.SetMessageReaction(ctx, l.chatID, l.source, emoji)
}

func (l *loader) action(ctx context.Context) {
	_ = l.bot.api.SendChatAction(ctx, l.chatID, "upload_video_note")
}
