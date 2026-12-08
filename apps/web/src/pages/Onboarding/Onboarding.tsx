import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle, VideoCamera } from "@phosphor-icons/react";
import type { ApiResponse, User } from "@cadry/types";

import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { Select } from "@/components/Select/Select";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { SkillsEditor } from "@/components/SkillsEditor/SkillsEditor";
import { VideoNoteCircle } from "@/components/VideoNoteCircle/VideoNoteCircle";
import { ResumeUpload } from "@/components/ResumeUpload/ResumeUpload";
import { useAuthStore } from "@/stores/authStore";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { goToBotChat } from "@/telegram/init";
import { AVAILABILITY_OPTIONS } from "@/data/availability";
import styles from "./Onboarding.module.scss";
import { testMode } from "@/lib/testMode";

export function Onboarding() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    if (user?.onboarded) navigate("/", { replace: true });
  }, [user?.onboarded, navigate]);

  if (!user) return null;
  return user.verifiedAt ? <ProfileStep user={user} /> : <VideoNoteStep />;
}

// ── Step 1: record the video note in the bot chat ──────────────────────

function VideoNoteStep() {
  const { t } = useTranslation();
  const refresh = useAuthStore((s) => s.refresh);
  const updateUser = useAuthStore((s) => s.updateUser);
  const [requesting, setRequesting] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The bot updates the user row when the video note arrives; poll until then.
  useEffect(() => {
    const id = setInterval(() => void refresh(), 3000);
    return () => clearInterval(id);
  }, [refresh]);

  const handleOpenBot = async () => {
    setRequesting(true);
    setError(null);
    try {
      const res = await apiFetch<ApiResponse<{ botUrl: string | null }>>("/onboarding/request-video-note", {
        method: "POST",
      });
      setWaiting(true);
      if (res.data?.botUrl) goToBotChat(res.data.botUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg === "bot_unavailable" ? t("onboarding.botUnavailable") : msg || t("common.error"));
    } finally {
      setRequesting(false);
    }
  };

  const handleDevVerify = async () => {
    const res = await apiFetch<ApiResponse<User>>("/onboarding/dev-verify", { method: "POST" });
    if (res.data) updateUser(res.data);
  };

  return (
    <div className={styles.page}>
      <img src="/brand/brand-logo.svg" alt="Cadry" className={styles.logo} />
      <div className={styles.iconWrap}>
        <VideoCamera size={40} weight="fill" />
      </div>
      <h1 className={styles.title}>{t("onboarding.videoTitle")}</h1>
      <p className={styles.text}>{t("onboarding.videoText")}</p>

      <ol className={styles.steps}>
        <li>{t("onboarding.step1")}</li>
        <li>{t("onboarding.step2")}</li>
        <li>{t("onboarding.step3")}</li>
      </ol>

      <div className={styles.actions}>
        <Button variant="primary" size="lg" onClick={handleOpenBot} disabled={requesting}>
          {t("onboarding.openBot")}
        </Button>
        {waiting && (
          <div className={styles.waiting}>
            <span className={styles.spinner} />
            {t("onboarding.waiting")}
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}
        {testMode && (
          <button type="button" className={styles.devLink} onClick={handleDevVerify}>
            {t("onboarding.devVerify")}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Step 2: mini profile form ──────────────────────────────────────────

function ProfileStep({ user }: { user: User }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const updateUser = useAuthStore((s) => s.updateUser);

  const [name, setName] = useState(user.name ?? [user.tgFirstName, user.tgLastName].filter(Boolean).join(" "));
  const [title, setTitle] = useState(user.title);
  const [location, setLocation] = useState(user.location);
  const [experience, setExperience] = useState(String(user.experience || ""));
  const [availability, setAvailability] = useState(user.availability || "immediate");
  const [skills, setSkills] = useState<string[]>(user.skills);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = name.trim().length > 0 && title.trim().length > 0 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<ApiResponse<User>>("/onboarding/complete", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          title: title.trim(),
          location,
          experience: parseInt(experience, 10) || 0,
          availability,
          skills,
        }),
      });
      if (res.data) {
        updateUser(res.data);
        qc.setQueryData(queryKeys.profile.me(), res.data);
        navigate("/", { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg === "profile_incomplete" ? t("onboarding.errIncomplete") : msg || t("common.error"));
      setSubmitting(false);
    }
  };

  return (
    <form className={styles.page} onSubmit={handleSubmit}>
      {user.videoNoteUrl && (
        <VideoNoteCircle src={user.videoNoteUrl} poster={user.videoNoteThumbUrl} size="md" />
      )}
      <div className={styles.verified}>
        <CheckCircle size={18} weight="fill" />
        {t("onboarding.verified")}
      </div>
      <h1 className={styles.title}>{t("onboarding.formTitle")}</h1>
      <p className={styles.text}>{t("onboarding.formText")}</p>

      <div className={styles.form}>
        <Input label={t("edit.name")} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("edit.namePlaceholder")} required />
        <Input label={t("edit.jobTitle")} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("edit.jobTitlePlaceholder")} required />

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.location")}</label>
          <LocationInput value={location} onChange={setLocation} />
        </div>

        <div className={styles.row}>
          <Input
            label={t("edit.experience")}
            type="number"
            inputMode="numeric"
            min={0}
            max={50}
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
            placeholder="3"
          />
          <Select
            label={t("edit.availability")}
            value={availability}
            onChange={setAvailability}
            options={AVAILABILITY_OPTIONS.map((v) => ({ value: v, label: t(`availability.${v}`) }))}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.skills")}</label>
          <SkillsEditor value={skills} onChange={setSkills} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>
            {t("edit.resume")} <span className={styles.optional}>({t("common.optional")})</span>
          </label>
          <ResumeUpload resumeUrl={user.resumeUrl} onUploaded={updateUser} />
        </div>
      </div>

      {error && <p className={styles.error}>{error}</p>}

      <div className={styles.actions}>
        <Button variant="primary" size="lg" type="submit" disabled={!canSubmit}>
          {submitting ? t("onboarding.finishing") : t("onboarding.finish")}
        </Button>
      </div>
    </form>
  );
}
