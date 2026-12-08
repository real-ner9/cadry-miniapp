import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowCounterClockwise, CheckCircle, FileArrowUp, Sparkle } from "@phosphor-icons/react";
import type {
  ApiResponse,
  Vacancy,
  VacancyDraft,
  VacancyType,
} from "@cadry/types";
import { MAX_QUESTION_LENGTH, MAX_VACANCY_QUESTIONS } from "@cadry/types";

import { AiThinking } from "@/components/AiThinking/AiThinking";
import { Input } from "@/components/Input/Input";
import { Button } from "@/components/Button/Button";
import { Select } from "@/components/Select/Select";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useFileUpload } from "@/hooks/useFileUpload";
import { useCreateVacancy } from "@/hooks/mutations/useCreateVacancy";
import { useUpdateVacancy } from "@/hooks/mutations/useUpdateVacancy";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import { apiFetch } from "@/lib/api";
import styles from "./CreateVacancy.module.scss";

const TYPES: VacancyType[] = ["fulltime", "parttime", "contract", "freelance"];
const EXAMPLES = ["example1", "example2", "example3"] as const;
const MIN_BRIEF = 3;
/** Job descriptions come as PDF most often, sometimes Word or a text file */
const FILE_TYPES = ".pdf,.docx,.txt,.md,application/pdf,text/plain";

interface CreateVacancyProps {
  /** Where to go after posting or saving (the workspace has its own vacancy page) */
  vacancyPath?: (id: string) => string;
  /** Set to edit an existing vacancy instead of posting a new one */
  vacancy?: Vacancy;
}

/**
 * Posting a vacancy starts with one field: say who you need (or paste a ready
 * job description) and AI writes the whole post, questions included; the form
 * that follows is only for checking it. Editing (`vacancy` given) opens the
 * form straight away, and so does "fill in by hand".
 */
export function CreateVacancy({
  vacancyPath = (id: string) => `/vacancy/${id}`,
  vacancy,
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
  const [brief, setBrief] = useState("");
  const [step, setStep] = useState<"brief" | "writing" | "form">(editing ? "form" : "brief");
  /** The form holds what AI wrote and nobody has checked yet */
  const [written, setWritten] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, uploading } = useFileUpload<{ text: string }>("/api/upload/vacancy-text");

  // A file is read on the server and goes straight to the writer: pick it and that's all
  const writeFromFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const { text } = await upload(file);
      setBrief(text);
      await writeWithAi(text);
    } catch {
      setError(t("draft.fileFailed"));
    }
  };

  const writeWithAi = async (source = brief) => {
    const text = source.trim();
    if (text.length < MIN_BRIEF) return;
    setStep("writing");
    setError(null);
    try {
      const res = await apiFetch<ApiResponse<VacancyDraft>>("/ai/vacancy-draft", {
        method: "POST",
        body: JSON.stringify({ brief: text }),
      });
      const draft = res.data!;
      setTitle(draft.title);
      setDescription(draft.description);
      setType(draft.type);
      setLocation(draft.location);
      setQuestions(Array.from({ length: MAX_VACANCY_QUESTIONS }, (_, i) => draft.questions?.[i] ?? ""));
      setWritten(true);
      setStep("form");
    } catch (err) {
      if (upgradeOnLimit(err)) return;
      // AI is down: nothing typed is lost, it becomes the description to finish by hand
      if (!description.trim()) setDescription(text);
      setWritten(false);
      setError(t("draft.failed"));
      setStep("form");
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

  if (step === "writing" || uploading) {
    return (
      <div className={styles.page}>
        <AiThinking title={uploading ? t("draft.reading") : t("draft.running")} hint={t("draft.runningHint")} />
      </div>
    );
  }

  if (step === "brief") {
    const ready = brief.trim().length >= MIN_BRIEF;
    return (
      <div className={styles.page}>
        <div className={styles.brief}>
          <h1 className={styles.briefTitle}>{t("draft.title")}</h1>
          <p className={styles.subtitle}>{t("draft.subtitle")}</p>
          <button type="button" className={styles.file} onClick={() => fileInput.current?.click()}>
            <FileArrowUp size={22} />
            <span>
              <strong>{t("draft.file")}</strong>
              <small>{t("draft.fileHint")}</small>
            </span>
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={FILE_TYPES}
            hidden
            data-testid="vacancy-file"
            onChange={(e) => {
              void writeFromFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <p className={styles.or}>{t("draft.or")}</p>
          <textarea
            className={`${styles.textarea} ${styles.briefInput}`}
            placeholder={t("draft.placeholder")}
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            rows={4}
          />
          {!brief.trim() && (
            <div className={styles.examples}>
              {EXAMPLES.map((key) => (
                <button key={key} type="button" className={styles.example} onClick={() => setBrief(t(`draft.${key}`))}>
                  {t(`draft.${key}`)}
                </button>
              ))}
            </div>
          )}
          <Button variant="primary" size="lg" onClick={() => writeWithAi()} disabled={!ready}>
            <Sparkle size={18} weight="fill" /> {t("draft.run")}
          </Button>
          {error && <p className={styles.error}>{error}</p>}
          <button type="button" className={styles.manual} onClick={() => setStep("form")}>
            {t("draft.manual")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {written && (
        <div className={styles.written}>
          <CheckCircle size={20} weight="fill" />
          <span>{t("draft.done")}</span>
          <button type="button" onClick={() => setStep("brief")}>
            <ArrowCounterClockwise size={14} weight="bold" /> {t("draft.again")}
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
