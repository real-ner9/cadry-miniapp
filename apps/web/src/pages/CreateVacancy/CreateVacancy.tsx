import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChatCircleDots, CheckCircle } from "@phosphor-icons/react";
import type { Vacancy, VacancyDraft, VacancyType } from "@cadry/types";
import { MAX_QUESTION_LENGTH, MAX_VACANCY_QUESTIONS } from "@cadry/types";

import { Input } from "@/components/Input/Input";
import { Button } from "@/components/Button/Button";
import { Select } from "@/components/Select/Select";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useCreateVacancy } from "@/hooks/mutations/useCreateVacancy";
import { useUpdateVacancy } from "@/hooks/mutations/useUpdateVacancy";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import { VacancyChat, useVacancyChat } from "./VacancyChat";
import styles from "./CreateVacancy.module.scss";

const TYPES: VacancyType[] = ["fulltime", "parttime", "contract", "freelance"];
interface CreateVacancyProps {
  /** Where to go after posting or saving (the workspace has its own vacancy page) */
  vacancyPath?: (id: string) => string;
  /** Set to edit an existing vacancy instead of posting a new one */
  vacancy?: Vacancy;
  /** Rendered inside the desktop workspace: no phone tab bar under the page */
  embedded?: boolean;
}

/**
 * Posting a vacancy starts as a dialog (VacancyChat): say who you need, paste a
 * job description or attach its file, and the assistant writes the whole post,
 * questions included; it can be posted from there or opened in the form to
 * change by hand. Editing (`vacancy` given) opens the form straight away, and
 * so does "fill in by hand".
 */
export function CreateVacancy({
  vacancyPath = (id: string) => `/vacancy/${id}`,
  vacancy,
  embedded,
}: CreateVacancyProps = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const editing = !!vacancy;
  const goBack = useBackNavigation(
    vacancy ? vacancyPath(vacancy.id) : "/profile",
  );
  const createVacancy = useCreateVacancy();
  const updateVacancy = useUpdateVacancy();

  const [title, setTitle] = useState(vacancy?.title ?? "");
  const [description, setDescription] = useState(vacancy?.description ?? "");
  const [type, setType] = useState<VacancyType>(vacancy?.type ?? "fulltime");
  const [location, setLocation] = useState(vacancy?.location ?? "");
  const [questions, setQuestions] = useState<string[]>(() =>
    Array.from(
      { length: MAX_VACANCY_QUESTIONS },
      (_, i) => vacancy?.questions[i] ?? "",
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const upgradeOnLimit = useUpgradeRedirect();
  const [step, setStep] = useState<"chat" | "form">(editing ? "form" : "chat");
  /** The form holds what AI wrote and nobody has checked yet */
  const [written, setWritten] = useState(false);
  const chat = useVacancyChat();

  const fillForm = (draft: VacancyDraft) => {
    setTitle(draft.title);
    setDescription(draft.description);
    setType(draft.type);
    setLocation(draft.location);
    setQuestions(Array.from({ length: MAX_VACANCY_QUESTIONS }, (_, i) => draft.questions?.[i] ?? ""));
  };

  const publishDraft = async (draft: VacancyDraft) => {
    setError(null);
    try {
      const saved = await createVacancy.mutateAsync({ ...draft, questions: draft.questions.map((q) => q.trim()).filter(Boolean) });
      navigate(vacancyPath(saved.id), { replace: true });
    } catch (err) {
      if (!upgradeOnLimit(err)) setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  useHeader(
    {
      title: editing ? t("jobs.editTitle") : t("jobs.postTitle"),
      onBack: goBack,
    },
    [goBack, t, editing],
  );

  const pending = createVacancy.isPending || updateVacancy.isPending;
  const canSubmit =
    title.trim().length > 0 && description.trim().length > 0 && !pending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    const payload = {
      title: title.trim(),
      description: description.trim(),
      type,
      location,
      questions: questions.map((q) => q.trim()).filter(Boolean),
    };
    try {
      const saved = vacancy
        ? await updateVacancy.mutateAsync({ id: vacancy.id, ...payload })
        : await createVacancy.mutateAsync(payload);
      navigate(vacancyPath(saved.id), { replace: true });
    } catch (err) {
      if (!upgradeOnLimit(err))
        setError(err instanceof Error ? err.message : t("common.error"));
    }
  };

  if (step === "chat") {
    return (
      <div className={styles.page}>
        <VacancyChat
          chat={chat}
          embedded={embedded}
          error={error}
          publishing={createVacancy.isPending}
          onPublish={publishDraft}
          onOpenForm={(draft) => {
            fillForm(draft);
            setWritten(true);
            setError(null);
            setStep("form");
          }}
          onManual={() => {
            // AI is down or skipped: nothing typed is lost, it becomes the description
            if (!description.trim()) setDescription(chat.typed());
            setWritten(false);
            setError(null);
            setStep("form");
          }}
        />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {written && (
        <div className={styles.written}>
          <CheckCircle size={20} weight="fill" />
          <span>{t("draft.done")}</span>
          <button type="button" onClick={() => setStep("chat")}>
            <ChatCircleDots size={14} weight="bold" /> {t("draft.again")}
          </button>
        </div>
      )}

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
            <LocationInput
              value={location}
              onChange={setLocation}
              placeholder="Remote"
            />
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
            {t("interview.questionsLabel")}{" "}
            <span className={styles.optional}>({t("common.optional")})</span>
          </legend>
          <p className={styles.questionsHint}>{t("interview.questionsHint")}</p>
          {questions.map((q, i) => (
            <Input
              key={i}
              aria-label={t("interview.questionN", { n: i + 1 })}
              placeholder={t(`interview.questionPlaceholder${i + 1}`)}
              value={q}
              maxLength={MAX_QUESTION_LENGTH}
              onChange={(e) =>
                setQuestions((prev) =>
                  prev.map((p, j) => (j === i ? e.target.value : p)),
                )
              }
            />
          ))}
        </fieldset>

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.actions}>
          <Button
            variant="primary"
            size="lg"
            type="submit"
            disabled={!canSubmit}
          >
            {editing
              ? pending
                ? t("jobs.saving")
                : t("jobs.save")
              : pending
                ? t("jobs.creating")
                : t("jobs.create")}
          </Button>
        </div>
      </form>
    </div>
  );
}
