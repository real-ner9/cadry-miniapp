import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowsClockwise, CaretRight, Eye, FileText, GearSix, LockSimple, Desktop, PaperPlaneTilt, Plus, ShieldCheck, Sparkle, Clock, ChatsCircle } from "@phosphor-icons/react";
import type { ApiResponse, ContactRequest, ContactResult, Plan, ProfileViewsSummary, User, Vacancy } from "@cadry/types";
import { PLANS } from "@cadry/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { Avatar } from "@/components/Avatar/Avatar";
import { Button } from "@/components/Button/Button";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { ShortlistButton } from "@/components/ShortlistButton/ShortlistButton";
import { Skeleton } from "@/components/Skeleton/Skeleton";
import { SkillTag } from "@/components/SkillTag/SkillTag";
import { VacancyCard } from "@/components/VacancyCard/VacancyCard";
import { VacancyListSkeleton } from "@/components/VacancyCard/VacancyCardSkeleton";
import { VideoNoteCircle } from "@/components/VideoNoteCircle/VideoNoteCircle";
import { useApiQuery } from "@/hooks/useApiQuery";
import { usePlan } from "@/hooks/useBilling";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { goToBotChat, openInBrowser, openTelegramLink } from "@/telegram/init";
import { useAdmin } from "@/stores/adminStore";
import { useOpenPlans } from "@/hooks/useOpenPlans";
import { useWriteTo } from "@/hooks/useWriteTo";
import { useAuthStore } from "@/stores/authStore";
import { CopyHandle } from "@/components/CopyHandle/CopyHandle";
import { ReportButton } from "@/components/ReportButton/ReportButton";
import styles from "./Profile.module.scss";

/** A couple of lines read fine centred; a paragraph needs a straight left edge. */
const LONG_BIO = 140;

export function Profile() {
  const { t } = useTranslation();
  const { id: paramId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const openPlans = useOpenPlans();
  const goBack = useBackNavigation("/");
  const authUser = useAuthStore((s) => s.user);
  const { has } = usePlan();
  // Opened from a search by a vacancy or from its applicants: "write" is about that vacancy
  const [searchParams] = useSearchParams();
  const { write, sheet: writeSheet } = useWriteTo(searchParams.get("vacancy"));

  const isOwn = !paramId || paramId === authUser?.id;
  const apiUrl = isOwn ? "/me/profile" : `/users/${paramId}`;

  const { data: profile, isLoading, error } = useApiQuery<User>(
    isOwn ? queryKeys.profile.me() : queryKeys.profile.byId(paramId!),
    apiUrl,
  );

  const userId = profile?.id ?? (isOwn ? authUser?.id : paramId);
  const { data: vacancies, isLoading: vacanciesLoading } = useApiQuery<Vacancy[]>(
    queryKeys.vacancies.byUser(userId ?? ""),
    `/vacancies?userId=${userId}`,
    { enabled: !!userId },
  );

  // They asked first: answering opens contacts and goes straight to the chat
  const qc = useQueryClient();
  const answer = useMutation({
    mutationFn: () =>
      apiFetch<ApiResponse<ContactResult>>("/contacts", { method: "POST", body: JSON.stringify({ userId: paramId }) }).then((r) => r.data!),
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: queryKeys.profile.all });
      void qc.invalidateQueries({ queryKey: queryKeys.contacts });
      if (result.tgUsername) openTelegramLink(`https://t.me/${result.tgUsername}`);
    },
  });

  const settingsBtn = useMemo(
    () => (
      <PageHeader.IconButton onClick={() => navigate("/profile/settings")} aria-label={t("profile.settings")}>
        <GearSix size={22} />
      </PageHeader.IconButton>
    ),
    [navigate, t],
  );

  // The Telegram username is the page's title, as on any social profile; a tap copies it
  const handle = useMemo(() => (profile?.tgUsername ? <CopyHandle username={profile.tgUsername} /> : undefined), [profile?.tgUsername]);
  useHeader(
    isOwn
      ? { title: profile?.name || t("nav.profile"), center: handle, right: settingsBtn }
      : { title: profile?.name || t("nav.profile"), center: handle, onBack: goBack },
    [isOwn, profile?.name, handle, goBack, settingsBtn, t],
  );

  if (isLoading) return <ProfileSkeleton />;

  if (error || !profile) {
    return (
      <div className={styles.error}>
        <h2>{t("profile.notFound")}</h2>
        <p>{t("profile.notFoundText")}</p>
        <Button variant="secondary" onClick={() => navigate("/")}>
          {t("profile.backToSearch")}
        </Button>
      </div>
    );
  }

  const displayName = profile.name || profile.tgUsername || t("common.unknown");
  const contact = profile.contact?.status ?? "none";
  const metaItems = [
    profile.location,
    profile.experience ? t("common.yearsExp", { count: profile.experience }) : null,
  ].filter(Boolean) as string[];
  const hasResume = !!(profile.resumeText || profile.resumeUrl);

  return (
    <div className={styles.profile}>
      <div className={styles.hero}>
        {profile.videoNoteUrl ? (
          <VideoNoteCircle src={profile.videoNoteUrl} poster={profile.videoNoteThumbUrl} size="lg" />
        ) : (
          <div className={styles.avatarFallback}>
            <Avatar src={profile.thumbnailUrl ?? profile.tgPhotoUrl} name={displayName} className={styles.avatarImg} />
          </div>
        )}
        <h1 className={styles.name}>{displayName}</h1>
        {profile.title && <p className={styles.role}>{profile.title}</p>}
        {metaItems.length > 0 && (
          <div className={styles.meta}>
            {metaItems.map((item, i) => (
              <span key={i}>
                {i > 0 && <span className={styles.dot} />}
                {item}
              </span>
            ))}
          </div>
        )}
      </div>

      {profile.bio && <p className={`${styles.bio} ${profile.bio.length > LONG_BIO ? styles.bioLong : ""}`}>{profile.bio}</p>}

      {profile.skills.length > 0 && (
        <div className={styles.skills}>
          {profile.skills.map((skill) => (
            <SkillTag key={skill} skill={skill} size="md" />
          ))}
        </div>
      )}

      <div className={styles.actions}>
        {isOwn ? (
          <>
            <Button variant="primary" size="md" onClick={() => navigate("/profile/edit")}>
              {t("profile.edit")}
            </Button>
            {hasResume && (
              <Link to={`/user/${profile.id}/resume`} className={styles.secondaryLink}>
                <FileText size={16} />
                {t("profile.resume")}
              </Link>
            )}
            <RerecordButton />
          </>
        ) : (
          <>
            {/* Their username is hidden until contacts are open, so the button follows the request's state */}
            {contact === "sent" ? (
              <Button variant="secondary" size="md" disabled>
                <Clock size={16} /> {t("contact.sentButton")}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                disabled={answer.isPending}
                onClick={() =>
                  contact === "incoming" || contact === "declined"
                    ? answer.mutate()
                    : write({ id: profile.id, name: displayName, tgUsername: profile.tgUsername })
                }
              >
                <PaperPlaneTilt size={16} weight="fill" />{" "}
                {contact === "open"
                  ? t("profile.writeInTelegram")
                  : contact === "incoming" || contact === "declined"
                    ? t("contact.answer")
                    : t("contact.write")}
              </Button>
            )}
            <ShortlistButton candidateId={profile.id} stage={profile.shortlist?.stage} variant="full" />
            <button
              type="button"
              className={styles.secondaryLink}
              onClick={() => (has("deepAnalysis") ? navigate(`/user/${profile.id}/analysis`) : openPlans())}
            >
              {has("deepAnalysis") ? <Sparkle size={16} weight="fill" /> : <LockSimple size={16} />}
              {t("ai.analyze")}
            </button>
            {hasResume && (
              <Link to={`/user/${profile.id}/resume`} className={styles.secondaryLink}>
                <FileText size={16} />
                {t("profile.resume")}
              </Link>
            )}
          </>
        )}
      </div>
      {!isOwn && contact === "sent" && <p className={styles.hint}>{t("contact.sentHint")}</p>}
      {!isOwn && contact === "incoming" && <p className={styles.hint}>{t("contact.incomingHint", { name: displayName })}</p>}

      {isOwn && <ProfileInsights />}

      {(isOwn || (vacancies && vacancies.length > 0)) && (
        <section className={styles.section}>
          <div className={styles.sectionHeader}>
            <h2 className={styles.sectionTitle}>{isOwn ? t("profile.myVacancies") : t("profile.vacancies")}</h2>
            {isOwn && (
              <button type="button" className={styles.sectionAction} onClick={() => navigate("/vacancy/new")}>
                <Plus size={16} weight="bold" />
                {t("profile.postVacancy")}
              </button>
            )}
          </div>
          <div className={styles.vacancyList}>
            {vacanciesLoading ? (
              <VacancyListSkeleton />
            ) : vacancies && vacancies.length > 0 ? (
              vacancies.map((v) => (
                <VacancyCard key={v.id} vacancy={v} onClick={() => navigate(`/vacancy/${v.id}`)} showActions={isOwn} />
              ))
            ) : (
              <div className={styles.empty}>{t("profile.noVacancies")}</div>
            )}
          </div>
        </section>
      )}

      {!isOwn && <ReportButton targetType="user" targetId={profile.id} />}
      {writeSheet}
    </div>
  );
}

/** Own profile: who looked at me, and the way into the AI profile review. */
function ProfileInsights() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openPlans = useOpenPlans();
  const { data: views } = useApiQuery<ProfileViewsSummary>(queryKeys.profileViews, "/me/views");
  const { data: requests } = useApiQuery<ContactRequest[]>(queryKeys.contacts, "/contacts");
  const waiting = (requests ?? []).filter((r) => r.status === "incoming").length;
  // The real answer, not how the app is looked at: the block holds the switch back
  const isAdmin = useAdmin().isAdmin;

  return (
    <section className={styles.insights}>
      {isAdmin && <AdminPlan />}
      <button type="button" className={styles.insightRow} onClick={() => navigate("/profile/review")}>
        <Sparkle size={20} weight="fill" className={styles.insightIcon} />
        <span className={styles.insightText}>
          <strong>{t("review.cta")}</strong>
          <span>{t("review.ctaHint")}</span>
        </span>
        <CaretRight size={16} />
      </button>

      <button type="button" className={styles.insightRow} onClick={() => navigate("/requests")}>
        <ChatsCircle size={20} className={styles.insightIcon} />
        <span className={styles.insightText}>
          <strong>{t("requests.title")}</strong>
          <span>{waiting > 0 ? t("requests.waitingCount", { count: waiting }) : t("requests.cta")}</span>
        </span>
        {waiting > 0 && <span className={styles.insightBadge}>{waiting}</span>}
        <CaretRight size={16} />
      </button>

      {views && (
        <div className={styles.insightBlock}>
          <div className={styles.insightRowStatic}>
            <Eye size={20} className={styles.insightIcon} />
            <span className={styles.insightText}>
              <strong>{t("views.views30d", { count: views.views30d })}</strong>
              <span>{t("views.shortlisted", { count: views.shortlistedBy })}</span>
            </span>
          </div>
          {views.viewers === null ? (
            <button type="button" className={styles.insightLock} onClick={() => openPlans()}>
              <LockSimple size={14} weight="bold" />
              {t("views.locked")}
            </button>
          ) : views.viewers.length > 0 ? (
            <div className={styles.viewers}>
              <span className={styles.viewersLabel}>{t("views.whoViewed")}</span>
              {views.viewers.slice(0, 8).map((v) => (
                <button key={v.id} type="button" className={styles.viewer} onClick={() => navigate(`/user/${v.id}`)}>
                  <Avatar src={v.thumbnailUrl} name={v.name || v.tgUsername || "?"} size="sm" />
                  <span>{v.name || v.tgUsername}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** Own profile: ask the bot for a new video note and jump to the chat. */
function RerecordButton() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<ApiResponse<{ botUrl: string | null }>>("/onboarding/request-video-note", {
        method: "POST",
      });
      if (res.data?.botUrl) goToBotChat(res.data.botUrl);
    } catch {
      /* bot may be disabled in dev */
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={styles.secondaryLink} onClick={handleClick} disabled={busy}>
      <ArrowsClockwise size={16} />
      {t("profile.rerecord")}
    </button>
  );
}

function ProfileSkeleton() {
  // Keep hooks-free so the parent can early-return before its own hooks settle
  useEffect(() => {}, []);
  return (
    <div className={styles.profile}>
      <div className={styles.hero}>
        <Skeleton width={160} height={160} radius="circle" />
        <Skeleton width={180} height={24} />
        <Skeleton width={220} height={14} />
      </div>
      <div className={styles.skills}>
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} width={64 + ((i * 13) % 40)} height={24} radius="full" />
        ))}
      </div>
      <div className={styles.actions}>
        <Skeleton width={140} height={40} radius="md" />
        <Skeleton width={100} height={40} radius="md" />
      </div>
    </div>
  );
}

/**
 * For the people who run the service: put your own account on any plan, without paying, to see the app
 * the way each plan sees it. The API lets only ADMIN_TELEGRAM_IDS do this.
 */
function AdminPlan() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { plan } = usePlan();
  const [busy, setBusy] = useState<Plan | null>(null);
  const { active, setViewAs } = useAdmin();

  const choose = async (next: Plan) => {
    if (next === plan || busy) return;
    setBusy(next);
    try {
      await apiFetch("/admin/plan", { method: "POST", body: JSON.stringify({ plan: next }) });
      // Limits, locks and the plans page all read the billing status
      await queryClient.invalidateQueries({ queryKey: queryKeys.billing });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.admin}>
      <div className={styles.adminHead}>
        <ShieldCheck size={18} weight="fill" className={styles.insightIcon} />
        <strong>{t("admin.title")}</strong>
      </div>

      {/* The switch is always here, whichever way the app is looked at: it is the way back */}
      <span className={styles.adminLabel}>{t("admin.viewAs")}</span>
      <div className={`${styles.adminPlans} ${styles.adminTwo}`} role="group" aria-label={t("admin.viewAs")}>
        <button type="button" className={`${styles.adminPlan} ${active ? styles.adminPlanOn : ""}`} aria-pressed={active} onClick={() => setViewAs("admin")}>
          {t("admin.asAdmin")}
        </button>
        <button type="button" className={`${styles.adminPlan} ${active ? "" : styles.adminPlanOn}`} aria-pressed={!active} onClick={() => setViewAs("user")}>
          {t("admin.asUser")}
        </button>
      </div>
      <span className={styles.adminHint}>{t(active ? "admin.viewAsHint" : "admin.asUserHint")}</span>

      <span className={styles.adminLabel}>{t("admin.plan")}</span>
      <div className={styles.adminPlans} role="group" aria-label={t("admin.plan")}>
        {PLANS.map((p) => (
          <button key={p} type="button" className={`${styles.adminPlan} ${p === plan ? styles.adminPlanOn : ""}`} aria-pressed={p === plan} disabled={!!busy} onClick={() => choose(p)}>
            {t(`plans.tiers.${p}.name`)}
          </button>
        ))}
      </div>
      <span className={styles.adminHint}>{t(active ? "admin.planHint" : "admin.planHintUser")}</span>

      <button type="button" className={styles.adminLink} onClick={() => openInBrowser(`${window.location.origin}/hr`)}>
        <Desktop size={18} />
        <span>{t("admin.openHr")}</span>
        <CaretRight size={14} />
      </button>
    </div>
  );
}
