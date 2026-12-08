import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Camera } from "@phosphor-icons/react";
import type { User } from "@cadry/types";

import { Avatar } from "@/components/Avatar/Avatar";
import { ConfirmDialog } from "@/components/ConfirmDialog/ConfirmDialog";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { ResumeUpload } from "@/components/ResumeUpload/ResumeUpload";
import { Select } from "@/components/Select/Select";
import { SkillsEditor } from "@/components/SkillsEditor/SkillsEditor";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useFileUpload } from "@/hooks/useFileUpload";
import { useHeader } from "@/hooks/useHeader";
import { useUpdateProfile } from "@/hooks/mutations/useUpdateProfile";
import { queryKeys } from "@/lib/queryKeys";
import { AVAILABILITY_OPTIONS } from "@/data/availability";
import { useAuthStore } from "@/stores/authStore";
import styles from "./EditProfile.module.scss";

interface FormState {
  name: string;
  email: string;
  title: string;
  location: string;
  bio: string;
  experience: string;
  availability: string;
}

const EMPTY: FormState = { name: "", email: "", title: "", location: "", bio: "", experience: "", availability: "immediate" };

export function EditProfile() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: profile, isLoading } = useApiQuery<User>(queryKeys.profile.me(), "/me/profile");
  const updateProfile = useUpdateProfile();
  const updateUser = useAuthStore((s) => s.updateUser);
  const avatarUpload = useFileUpload();

  const [form, setForm] = useState<FormState>(EMPTY);
  const [skills, setSkills] = useState<string[]>([]);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [resumeUrl, setResumeUrl] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);
  const [showDiscard, setShowDiscard] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const initialRef = useRef({ form: EMPTY, skills: [] as string[], thumbnailUrl: null as string | null });

  useEffect(() => {
    if (profile && !initialized) {
      const init: FormState = {
        name: profile.name ?? "",
        email: profile.email ?? "",
        title: profile.title,
        location: profile.location,
        bio: profile.bio,
        experience: String(profile.experience),
        availability: profile.availability || "immediate",
      };
      setForm(init);
      setSkills(profile.skills);
      setThumbnailUrl(profile.thumbnailUrl);
      setResumeUrl(profile.resumeUrl);
      initialRef.current = { form: init, skills: profile.skills, thumbnailUrl: profile.thumbnailUrl };
      setInitialized(true);
    }
  }, [profile, initialized]);

  const isDirty = useMemo(() => {
    if (!initialized) return false;
    const init = initialRef.current;
    return (
      JSON.stringify(form) !== JSON.stringify(init.form) ||
      JSON.stringify(skills) !== JSON.stringify(init.skills) ||
      thumbnailUrl !== init.thumbnailUrl
    );
  }, [form, skills, thumbnailUrl, initialized]);

  const handleBack = useCallback(() => {
    if (isDirty) setShowDiscard(true);
    else navigate("/profile");
  }, [isDirty, navigate]);

  const saving = updateProfile.isPending;
  const saveBtn = useMemo(
    () => (
      <PageHeader.TextButton disabled={saving} onClick={() => formRef.current?.requestSubmit()}>
        {saving ? t("common.saving") : t("common.save")}
      </PageHeader.TextButton>
    ),
    [saving, t],
  );
  useHeader({ title: t("edit.title"), onBack: handleBack, right: saveBtn }, [handleBack, saveBtn, t]);

  const updateField =
    (field: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const handleAvatarFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;
      if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(URL.createObjectURL(file));
      try {
        const { url } = await avatarUpload.upload(file);
        setThumbnailUrl(url);
      } catch {
        setAvatarPreview(null);
      }
    },
    [avatarUpload, avatarPreview],
  );

  useEffect(
    () => () => {
      if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
    },
    [avatarPreview],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    try {
      await updateProfile.mutateAsync({
        name: form.name,
        email: form.email || null,
        title: form.title,
        location: form.location,
        bio: form.bio,
        experience: parseInt(form.experience, 10) || 0,
        availability: form.availability,
        skills,
        thumbnailUrl,
      });
      navigate("/profile");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : t("edit.saveFailed"));
    }
  };

  if (isLoading || !initialized) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
        <p>{t("common.loading")}</p>
      </div>
    );
  }

  const displayName = form.name || profile?.name || "";

  return (
    <div className={styles.page}>
      <form ref={formRef} className={styles.form} onSubmit={handleSave}>
        <div className={styles.profileCard}>
          <div className={styles.avatarUpload} onClick={() => avatarInputRef.current?.click()}>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className={styles.hiddenInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAvatarFile(file);
              }}
            />
            <div className={styles.avatar}>
              <Avatar src={avatarPreview || thumbnailUrl || profile?.videoNoteThumbUrl} name={displayName} size="lg" />
            </div>
            <div className={styles.avatarOverlay}>
              {avatarUpload.uploading ? (
                <svg className={styles.avatarProgress} viewBox="0 0 36 36" width="28" height="28">
                  <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
                  <circle
                    cx="18" cy="18" r="15" fill="none" stroke="#fff" strokeWidth="3"
                    strokeDasharray={`${avatarUpload.progress * 0.9425} 94.25`}
                    strokeLinecap="round"
                    transform="rotate(-90 18 18)"
                  />
                </svg>
              ) : (
                <Camera size={20} weight="fill" color="#fff" />
              )}
            </div>
          </div>
          <div className={styles.cardInfo}>
            <span className={styles.cardName}>{displayName || t("edit.yourName")}</span>
            <span className={styles.cardTitle}>{form.title || t("edit.yourTitle")}</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.name")}</label>
          <input className={styles.input} value={form.name} onChange={updateField("name")} placeholder={t("edit.namePlaceholder")} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.jobTitle")}</label>
          <input className={styles.input} value={form.title} onChange={updateField("title")} placeholder={t("edit.jobTitlePlaceholder")} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.email")}</label>
          <input className={styles.input} type="email" value={form.email} onChange={updateField("email")} placeholder={t("edit.emailPlaceholder")} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.location")}</label>
          <LocationInput value={form.location} onChange={(v) => setForm((prev) => ({ ...prev, location: v }))} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.bio")}</label>
          <textarea className={styles.textarea} value={form.bio} onChange={updateField("bio")} placeholder={t("edit.bioPlaceholder")} rows={3} />
        </div>

        <div className={styles.fieldRow}>
          <div className={styles.field}>
            <label className={styles.label}>{t("edit.experience")}</label>
            <input className={styles.input} type="number" inputMode="numeric" min={0} max={50} value={form.experience} onChange={updateField("experience")} placeholder="5" />
          </div>
          <div className={styles.field}>
            <label className={styles.label}>{t("edit.availability")}</label>
            <Select
              value={form.availability}
              onChange={(v) => setForm((prev) => ({ ...prev, availability: v }))}
              options={AVAILABILITY_OPTIONS.map((v) => ({ value: v, label: t(`availability.${v}`) }))}
            />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.skills")}</label>
          <SkillsEditor value={skills} onChange={setSkills} />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("edit.resume")}</label>
          <ResumeUpload
            resumeUrl={resumeUrl}
            onUploaded={(user) => {
              setResumeUrl(user.resumeUrl);
              updateUser(user);
            }}
            onProfile={(p) => {
              // Only the empty fields: what the person wrote themselves stays
              const next = { ...form };
              let n = 0;
              if (!next.name.trim() && p.name) ((next.name = p.name), n++);
              if (!next.title.trim() && p.title) ((next.title = p.title), n++);
              if (!next.location.trim() && p.location) ((next.location = p.location), n++);
              if (!next.bio.trim() && p.bio) ((next.bio = p.bio), n++);
              if (!(parseInt(next.experience, 10) > 0) && p.experience > 0) ((next.experience = String(p.experience)), n++);
              if (skills.length === 0 && p.skills.length > 0) (setSkills(p.skills), n++);
              setForm(next);
              return n;
            }}
          />
        </div>

        {saveError && <p className={styles.error}>{saveError}</p>}
      </form>

      {showDiscard && (
        <ConfirmDialog
          title={t("edit.discardTitle")}
          message={t("edit.discardText")}
          confirmLabel={t("edit.discard")}
          cancelLabel={t("edit.keepEditing")}
          onConfirm={() => navigate("/profile")}
          onCancel={() => setShowDiscard(false)}
        />
      )}
    </div>
  );
}
