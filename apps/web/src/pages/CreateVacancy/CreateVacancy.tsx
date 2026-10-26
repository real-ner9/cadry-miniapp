import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LockSimple, Sparkle } from "@phosphor-icons/react";
import type { ApiResponse, VacancyDraft, VacancyType } from "@cadry/types";
import { MAX_QUESTION_LENGTH, MAX_VACANCY_QUESTIONS } from "@cadry/types";

import { Input } from "@/components/Input/Input";
import { Button } from "@/components/Button/Button";
import { Select } from "@/components/Select/Select";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useCreateVacancy } from "@/hooks/mutations/useCreateVacancy";
import { usePlan } from "@/hooks/useBilling";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import { apiFetch } from "@/lib/api";
import styles from "./CreateVacancy.module.scss";

const TYPES: VacancyType[] = ["fulltime", "parttime", "contract", "freelance"];

/** vacancyPath: where to go after posting (the workspace has its own vacancy page) */
export function CreateVacancy({ vacancyPath = (id: string) => `/vacancy/${id}` }: { vacancyPath?: (id: string) => string } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useBackNavigation("/profile");
  const createVacancy = useCreateVacancy();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<VacancyType>("fulltime");
  const [location, setLocation] = useState("");
  const [questions, setQuestions] = useState<string[]>(() => Array(MAX_VACANCY_QUESTIONS).fill(""));
  const [error, setError] = useState<string | null>(null);
  const { has } = usePlan();
  const upgradeOnLimit = useUpgradeRedirect();
  const [brief, setBrief] = useState("");
  const [drafting, setDrafting] = useState(false);

  const writeWithAi = async () => {
    if (!has("vacancyWriter")) {
      navigate("/plans");
      return;
    }
    setDrafting(true);
    setError(null);
    try {
      const res = await apiFetch<ApiResponse<VacancyDraft>>("/ai/vacancy-draft", {
        method: "POST",
        body: JSON.stringify({ brief }),
      });
      const draft = res.data!;
      setTitle(draft.title);
      setDescription(draft.description);
      setType(draft.type);
      if (draft.location) setLocation(draft.location);
    } catch (err) {
      if (!upgradeOnLimit(err)) setError(t("ai.error"));
    } finally {
      setDrafting(false);
    }
  };

  useHeader({ title: t("jobs.postTitle"), onBack: goBack }, [goBack, t]);

  const canSubmit = title.trim().length > 0 && description.trim().length > 0 && !createVacancy.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    try {
      const vacancy = await createVacancy.mutateAsync({
        title: title.trim(),
        description: description.trim(),
        type,
        location,
        questions: questions.map((q) => q.trim()).filter(Boolean),
      });
      navigate(vacancyPath(vacancy.id), { replace: true });
    } catch (err) {
      if (!upgradeOnLimit(err)) setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <p className={styles.subtitle}>{t("jobs.postSubtitle")}</p>
      </div>

      <section className={styles.aiDraft}>
        <div className={styles.aiDraftHead}>
          {has("vacancyWriter") ? <Sparkle size={18} weight="fill" /> : <LockSimple size={18} />}
          <span>{t("draft.title")}</span>
        </div>
        <textarea
          className={styles.textarea}
          placeholder={t("draft.placeholder")}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={3}
        />
        <div className={styles.aiDraftFoot}>
          <span className={styles.aiDraftHint}>{t("draft.hint")}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={writeWithAi}
            disabled={drafting || (has("vacancyWriter") && brief.trim().length < 10)}
          >
            {drafting ? t("draft.running") : t("draft.run")}
          </Button>
        </div>
      </section>

      <form className={styles.form} onSubmit={handleSubmit}>
        <Input
          label={t("jobs.vacancyTitle")}
          placeholder={t("jobs.vacancyTitlePlaceholder")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <div className={styles.row}>
          <Select
            label={t("jobs.type")}
            value={type}
            onChange={(v) => setType(v as VacancyType)}
            options={TYPES.map((v) => ({ value: v, label: t(`jobs.${v}`) }))}
          />
          <div className={styles.field}>
            <label className={styles.label}>{t("jobs.location")}</label>
            <LocationInput value={location} onChange={setLocation} placeholder="Remote" />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>{t("jobs.description")}</label>
          <textarea
            className={styles.textarea}
            placeholder={t("jobs.descriptionPlaceholder")}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={8}
          />
        </div>

        <fieldset className={styles.questions}>
          <legend className={styles.label}>
            {t("interview.questionsLabel")} <span className={styles.optional}>({t("common.optional")})</span>
          </legend>
          <p className={styles.questionsHint}>{t("interview.questionsHint")}</p>
          {questions.map((q, i) => (
            <Input
              key={i}
              aria-label={t("interview.questionN", { n: i + 1 })}
              placeholder={t(`interview.questionPlaceholder${i + 1}`)}
              value={q}
              maxLength={MAX_QUESTION_LENGTH}
              onChange={(e) => setQuestions((prev) => prev.map((p, j) => (j === i ? e.target.value : p)))}
            />
          ))}
        </fieldset>

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.actions}>
          <Button variant="primary" size="lg" type="submit" disabled={!canSubmit}>
            {createVacancy.isPending ? t("jobs.creating") : t("jobs.create")}
          </Button>
        </div>
      </form>
    </div>
  );
}
