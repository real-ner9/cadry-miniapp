package app

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

func TestEffectivePlan(t *testing.T) {
	later, earlier := time.Now().Add(time.Minute), time.Now().Add(-time.Minute)
	cases := []struct {
		plan  string
		until *time.Time
		want  types.Plan
	}{
		{"max", &later, types.PlanMax}, {"max", &earlier, types.PlanFree}, {"pro", nil, types.PlanFree}, {"bogus", &later, types.PlanFree},
	}
	for _, c := range cases {
		if got := effectivePlan(c.plan, c.until); got != c.want {
			t.Errorf("%s/%v: got %s", c.plan, c.until, got)
		}
	}
}

func TestConsumeAiUsage(t *testing.T) {
	a := newTestApp(t, nil)
	ctx := context.Background()
	const tgID = 900004
	deleteTelegramUsers(t, a, tgID)
	t.Cleanup(func() { deleteTelegramUsers(t, a, tgID) })
	id := createUser(t, a, tgID, "Quota", nil)

	// counts up to the daily cap and never past it, even in parallel
	limit := types.Limits[types.PlanFree].Daily.Search
	var wg sync.WaitGroup
	var mu sync.Mutex
	granted := 0
	for range limit + 3 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ok, err := a.consumeAiUsage(ctx, id, types.UsageSearch, types.PlanFree)
			if err != nil {
				t.Error(err)
			}
			if ok {
				mu.Lock()
				granted++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	usage, _ := a.aiUsageToday(ctx, id)
	if granted != limit || usage[types.UsageSearch] != limit {
		t.Fatalf("granted %d, usage %d, cap %d", granted, usage[types.UsageSearch], limit)
	}

	// gives a use back after a failed AI call
	a.refundAiUsage(ctx, id, types.UsageSearch)
	if usage, _ = a.aiUsageToday(ctx, id); usage[types.UsageSearch] != limit-1 {
		t.Fatalf("after refund: %d", usage[types.UsageSearch])
	}
	if ok, _ := a.consumeAiUsage(ctx, id, types.UsageSearch, types.PlanFree); !ok {
		t.Fatal("the refunded use should be available")
	}

	// refuses actions a plan doesn't include
	if ok, _ := a.consumeAiUsage(ctx, id, types.UsageAnalysis, types.PlanFree); ok {
		t.Fatal("free has no analysis")
	}
	if ok, _ := a.consumeAiUsage(ctx, id, types.UsageAnalysis, types.PlanMax); !ok {
		t.Fatal("max has analysis")
	}
}

func TestModeration(t *testing.T) {
	a := newTestApp(t, nil)
	ctx := context.Background()
	tgIDs := []int64{900010, 900011, 900012, 900013}
	deleteTelegramUsers(t, a, tgIDs...)
	ids := make([]string, len(tgIDs))
	for i, tid := range tgIDs {
		ids[i] = createUser(t, a, tid, "Mod"+itoa(i), map[string]any{"onboarded": true})
	}
	target, reporters := ids[0], ids[1:]
	vacancyID := newID()
	mustExec(t, a, `INSERT INTO "Vacancy" ("id", "userId", "title", "description") VALUES ($1, $2, 'Too good to be true', 'Pay 50$ to start')`, vacancyID, target)
	t.Cleanup(func() {
		mustExec(t, a, `DELETE FROM "Report" WHERE "targetId" = ANY($1)`, []string{target, vacancyID})
		deleteTelegramUsers(t, a, tgIDs...)
	})
	visible := func(id string) bool {
		n, _ := a.count(ctx, `SELECT count(*) FROM "User" u WHERE u."id" = $1 AND `+visibleUserSQL, id)
		return n == 1
	}
	vacancyVisible := func() bool {
		n, _ := a.count(ctx, `SELECT count(*) FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE v."id" = $1 AND `+visibleVacancySQL, vacancyID)
		return n == 1
	}
	report := func(reporter, targetType, id, reason string) reportResult {
		r, err := a.fileReport(ctx, reporter, targetType, id, reason, nil)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}

	// refuses self-reports and unknown targets
	if r := report(target, "user", target, "spam"); r.ok || r.err != "self" {
		t.Fatalf("self: %+v", r)
	}
	if r := report(reporters[0], "vacancy", "nope", "spam"); r.ok || r.err != "not_found" {
		t.Fatalf("unknown: %+v", r)
	}

	// one open report per person; the target hides at the threshold
	if r := report(reporters[0], "user", target, "video"); !r.ok || r.openReports != 1 || r.autoHidden || !r.created {
		t.Fatalf("first: %+v", r)
	}
	if r := report(reporters[0], "user", target, "fake"); r.openReports != 1 || r.created {
		t.Fatalf("again: %+v", r)
	}
	report(reporters[1], "user", target, "video")
	if !visible(target) {
		t.Fatal("two reports should not hide")
	}
	if r := report(reporters[2], "user", target, "offensive"); r.openReports != 3 || !r.autoHidden || visible(target) {
		t.Fatalf("third: %+v", r)
	}

	// a moderator's keep closes the reports and restores the profile
	if changed, _ := a.resolveReports(ctx, "user", target, false); !changed || !visible(target) {
		t.Fatal("keep should restore")
	}
	if n, _ := a.count(ctx, `SELECT count(*) FROM "Report" WHERE "targetId" = $1 AND "resolvedAt" IS NULL`, target); n != 0 {
		t.Fatalf("open reports left: %d", n)
	}
	if r := report(reporters[0], "user", target, "spam"); r.openReports != 1 || !r.created || r.autoHidden {
		t.Fatalf("fresh: %+v", r)
	}

	// hiding a user also hides their vacancies
	if !vacancyVisible() {
		t.Fatal("vacancy should be visible")
	}
	a.resolveReports(ctx, "user", target, true)
	if vacancyVisible() {
		t.Fatal("hidden owner hides the vacancy")
	}
	a.resolveReports(ctx, "user", target, false)

	// a vacancy can be hidden on its own
	report(reporters[0], "vacancy", vacancyID, "spam")
	if changed, _ := a.resolveReports(ctx, "vacancy", vacancyID, true); !changed || vacancyVisible() || !visible(target) {
		t.Fatal("vacancy hide")
	}
}

func TestDeleteAccount(t *testing.T) {
	a := newTestApp(t, nil)
	ctx := context.Background()
	const tgID = 900020
	const charge = "account-deletion-charge"
	mustExec(t, a, `DELETE FROM "Payment" WHERE "telegramChargeId" = $1`, charge)
	deleteTelegramUsers(t, a, tgID)
	t.Cleanup(func() { mustExec(t, a, `DELETE FROM "Payment" WHERE "telegramChargeId" = $1`, charge) })
	id := createUser(t, a, tgID, "Leaving", map[string]any{"onboarded": true})

	// Today's files plus an older video note the profile no longer points at
	upload := func(body, key, ct string) string {
		url, err := a.s3.Upload(ctx, []byte(body), key, ct)
		if err != nil {
			t.Fatal(err)
		}
		return url
	}
	old := upload("old note", "video-notes/"+id+"-1.mp4", "video/mp4")
	note := upload("note", "video-notes/"+id+"-2.mp4", "video/mp4")
	avatar := upload("avatar", "images/"+id+"-a.webp", "image/webp")
	resume := upload("%PDF", "resumes/"+id+"-r.pdf", "application/pdf")
	mustExec(t, a, `UPDATE "User" SET "videoNoteUrl" = $2, "thumbnailUrl" = $3, "resumeUrl" = $4 WHERE "id" = $1`, id, note, avatar, resume)
	mustExec(t, a, `INSERT INTO "Vacancy" ("id", "userId", "title", "description") VALUES ($1, $2, 'Gone soon', 'x')`, newID(), id)
	mustExec(t, a, `INSERT INTO "Payment" ("id", "userId", "plan", "stars", "telegramChargeId") VALUES ($1, $2, 'pro', 750, $3)`, newID(), id, charge)

	if err := a.deleteAccount(ctx, id); err != nil {
		t.Fatal(err)
	}
	if n, _ := a.count(ctx, `SELECT count(*) FROM "User" WHERE "id" = $1`, id); n != 0 {
		t.Fatal("user still there")
	}
	if n, _ := a.count(ctx, `SELECT count(*) FROM "Vacancy" WHERE "userId" = $1`, id); n != 0 {
		t.Fatal("vacancy still there")
	}
	for _, url := range []string{old, note, avatar, resume} {
		if _, err := a.s3.Download(ctx, storage.KeyFromMediaURL(url)); err == nil {
			t.Fatalf("file survived: %s", url)
		}
	}
	var payer *string
	var stars int
	a.db.QueryRow(ctx, `SELECT "userId", "stars" FROM "Payment" WHERE "telegramChargeId" = $1`, charge).Scan(&payer, &stars)
	if payer != nil || stars != 750 {
		t.Fatalf("payment: user %v stars %d", payer, stars)
	}
	// unknown ids are a no-op
	if err := a.deleteAccount(ctx, "missing-user"); err != nil {
		t.Fatal(err)
	}
}

func TestToUser(t *testing.T) {
	verified := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	created := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	email := "ann@example.com"
	row := &userRow{ID: "u1", TelegramID: 123456789012, TgUsername: strp("ann"), TgFirstName: "Ann", Language: "ru", Onboarded: true,
		VerifiedAt: &verified, Name: strp("Ann Lee"), Email: &email, Title: "Dev", Location: "Berlin", Skills: []string{"React"},
		Experience: 3, Availability: "immediate", CreatedAt: created, UpdatedAt: created}

	j := func(v any) map[string]any {
		b, _ := json.Marshal(v)
		m := map[string]any{}
		json.Unmarshal(b, &m)
		return m
	}
	u := j(toUser(row, userOpts{}))
	// to anyone else the ways into the person's Telegram stay closed
	if u["telegramId"] != "" || u["tgUsername"] != nil {
		t.Fatalf("contacts must stay private: %v", u)
	}
	if own := j(toUser(row, userOpts{private: true})); own["telegramId"] != "123456789012" || own["tgUsername"] != "ann" {
		t.Fatalf("owner sees their own: %v", own)
	}
	if u["verifiedAt"] != "2026-01-02T03:04:05.000Z" || u["createdAt"] != "2026-01-01T00:00:00.000Z" {
		t.Fatalf("fields: %v", u)
	}
	if _, has := u["email"]; has {
		t.Fatal("email must stay private")
	}
	if _, has := u["shortlist"]; has {
		t.Fatal("no shortlist key without a viewer")
	}
	if j(toUser(row, userOpts{private: true}))["email"] != email {
		t.Fatal("owner sees email")
	}
	offer := "offer"
	if s := j(toUser(row, withStage(&offer)))["shortlist"].(map[string]any); s["stage"] != "offer" {
		t.Fatal("stage")
	}
	if s, has := j(toUser(row, withStage(nil)))["shortlist"]; !has || s != nil {
		t.Fatal("null stage")
	}

	// defaults for missing profile fields
	bare := *row
	bare.Language, bare.Availability = "xx", ""
	if d := toUser(&bare, userOpts{}); d.Language != "en" || d.Availability != "immediate" {
		t.Fatalf("defaults: %+v", d)
	}

	keys := []string{}
	for k := range j(toSummary(&summaryRow{ID: "u1", Skills: nil})) {
		keys = append(keys, k)
	}
	if len(keys) != 8 || strings.Contains(strings.Join(keys, ","), "email") {
		t.Fatalf("summary keys: %v", keys)
	}
}

func TestNormalizeLanguage(t *testing.T) {
	for in, want := range map[string]string{"ru": "ru", "RU-ru": "ru", "en": "en", "de": "en", "": "en"} {
		if got := normalizeLanguage(in); got != want {
			t.Errorf("%q: %s", in, got)
		}
	}
}

func TestPickProfileFields(t *testing.T) {
	p := pickProfileFields(map[string]any{
		"name": "  Ann  ", "title": strings.Repeat("x", 200), "bio": " hi ", "experience": 7.6, "availability": "2weeks",
		"email": "  ann@example.com ", "thumbnailUrl": "/api/media/images/x.jpg", "onboarded": true, "telegramId": "1",
	})
	if *p.name != "Ann" || *p.title != strings.Repeat("x", 80) || *p.bio != "hi" || *p.experience != 8 || *p.availability != "2weeks" ||
		**p.email != "ann@example.com" || **p.thumbnailURL != "/api/media/images/x.jpg" {
		t.Fatalf("picked %+v", p)
	}
	s := &setter{}
	p.apply(s)
	for _, col := range s.cols {
		if strings.Contains(col, "onboarded") || strings.Contains(col, "telegramId") {
			t.Fatalf("not editable: %s", col)
		}
	}

	if pickProfileFields(map[string]any{"availability": "whenever"}).availability != nil {
		t.Fatal("unknown availability")
	}
	if *pickProfileFields(map[string]any{"experience": -3.0}).experience != 0 || *pickProfileFields(map[string]any{"experience": 120.0}).experience != 50 {
		t.Fatal("clamp")
	}
	if pickProfileFields(map[string]any{"experience": "3"}).experience != nil {
		t.Fatal("string experience is ignored")
	}

	skills := []any{"React", " react", "TypeScript", "", 5.0, "typescript "}
	for i := range 30 {
		skills = append(skills, "s"+itoa(i))
	}
	out := pickProfileFields(map[string]any{"skills": skills}).skills
	if out[0] != "React" || out[1] != "TypeScript" || len(out) != 20 {
		t.Fatalf("skills %v", out)
	}

	cleared := pickProfileFields(map[string]any{"email": nil, "thumbnailUrl": nil})
	if cleared.email == nil || *cleared.email != nil || cleared.thumbnailURL == nil || *cleared.thumbnailURL != nil {
		t.Fatal("nullable fields clear")
	}
	if blank := pickProfileFields(map[string]any{"email": "   "}); *blank.email != nil {
		t.Fatal("blank email is null")
	}
}

func TestInvoicePayload(t *testing.T) {
	payload := encodeInvoicePayload("user-1", "pro")
	if len(payload) > 128 {
		t.Fatal("Telegram caps the payload at 128 bytes")
	}
	if u, p, ok := decodeInvoicePayload(payload); !ok || u != "user-1" || p != "pro" {
		t.Fatal("round trip")
	}
	for _, bad := range []string{"nope", `{"u":"x","p":"free"}`, `{"u":1,"p":"pro"}`} {
		if _, _, ok := decodeInvoicePayload(bad); ok {
			t.Fatalf("accepted %s", bad)
		}
	}
	if !isValidCharge("max", "XTR", types.Limits[types.PlanMax].PriceStars, false) || isValidCharge("max", "USD", 2000, false) || isValidCharge("pro", "XTR", 1, false) ||
		// One Star buys a plan only for an admin, who may still pay the full price too
		!isValidCharge("pro", "XTR", 1, true) || !isValidCharge("pro", "XTR", types.Limits[types.PlanPro].PriceStars, true) || isValidCharge("pro", "XTR", 2, true) {
		t.Fatal("charge check")
	}
}

func TestFormatDate(t *testing.T) {
	d := time.Date(2026, 12, 30, 22, 0, 0, 0, time.UTC)
	if got := formatDate(d, "en"); got != "30 December 2026" {
		t.Fatal(got)
	}
	if got := formatDate(d, "ru"); got != "30 декабря 2026 г." {
		t.Fatal(got)
	}
}

func TestNewIDLooksLikeACuid(t *testing.T) {
	seen := map[string]bool{}
	for range 1000 {
		id := newID()
		if len(id) != 25 || id[0] != 'c' || seen[id] {
			t.Fatalf("bad id %q", id)
		}
		seen[id] = true
	}
}
