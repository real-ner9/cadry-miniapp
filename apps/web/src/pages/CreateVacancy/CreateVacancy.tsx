import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChatCircleDots, CheckCircle } from "@phosphor-icons/react";
import type { Vacancy, VacancyCurrency, VacancyDraft, VacancyFormat, VacancyGrade, VacancyType } from "@cadry/types";
import {
  MAX_QUESTION_LENGTH,
  MAX_VACANCY_QUESTIONS,
  MAX_VACANCY_SKILLS,
  VACANCY_CURRENCIES,
  VACANCY_FORMATS,
  VACANCY_GRADES,
} from "@cadry/types";
import { SkillsEditor } from "@/components/SkillsEditor/SkillsEditor";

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
const CURRENCY_SIGN: Record<VacancyCurrency, string> = { RUB: "₽", USD: "$", EUR: "€", USDT: "USDT" };
/** Amount fields hold digits only; shown with spaces between thousands */
const digits = (s: string) => s.replace(/\D/g, "").slice(0, 9);
const spaced = (s: string) => s.replace(/\B(?=(\d{3})+$)/g, " ");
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
  const [salaryFrom, setSalaryFrom] = useState(vacancy?.salaryFrom ? String(vacancy.salaryFrom) : "");
  const [salaryTo, setSalaryTo] = useState(vacancy?.salaryTo ? String(vacancy.salaryTo) : "");
  const [currency, setCurrency] = useState<VacancyCurrency>(vacancy?.currency ?? "RUB");
  const [format, setFormat] = useState<VacancyFormat | "">(vacancy?.format ?? "");
  const [grade, setGrade] = useState<VacancyGrade | "">(vacancy?.grade ?? "");
  const [skills, setSkills] = useState<string[]>(vacancy?.skills ?? []);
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
    setSalaryFrom(draft.salaryFrom ? String(draft.salaryFrom) : "");
    setSalaryTo(draft.salaryTo ? String(draft.salaryTo) : "");
    if (draft.currency) setCurrency(draft.currency);
    setFormat(draft.format ?? "");
    setGrade(draft.grade ?? "");
    setSkills(draft.skills ?? []);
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
      salaryFrom: Number(salaryFrom) || 0,
      salaryTo: Number(salaryTo) || 0,
      currency: salaryFrom || salaryTo ? currency : ("" as const),
      format,
      grade,
      skills,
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
              placeholder={t("jobs.locationPlaceholder")}
            />
          </div>
        </div>

        <div className={styles.row}>
          <Select
            label={t("jobs.form.format")}
            value={format}
            onChange={(v) => setFormat(v as VacancyFormat | "")}
            options={[{ value: "", label: t("jobs.form.notSet") }, ...VACANCY_FORMATS.map((v) => ({ value: v, label: t(`jobs.format.${v}`) }))]}
          />
          <Select
            label={t("jobs.form.grade")}
            value={grade}
            onChange={(v) => setGrade(v as VacancyGrade | "")}
            options={[{ value: "", label: t("jobs.form.notSet") }, ...VACANCY_GRADES.map((v) => ({ value: v, label: t(`jobs.grade.${v}`) }))]}
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label}>
            {t("jobs.form.salary")} <span className={styles.optional}>({t("common.optional")})</span>
          </label>
          <div className={styles.salaryRow}>
            <Input
              aria-label={`${t("jobs.form.salary")}: ${t("jobs.form.from")}`}
              placeholder={t("jobs.form.from")}
              inputMode="numeric"
              value={spaced(salaryFrom)}
              onChange={(e) => setSalaryFrom(digits(e.target.value))}
            />
            <Input
              aria-label={`${t("jobs.form.salary")}: ${t("jobs.form.to")}`}
              placeholder={t("jobs.form.to")}
              inputMode="numeric"
              value={spaced(salaryTo)}
              onChange={(e) => setSalaryTo(digits(e.target.value))}
            />
            <Select
              aria-label={t("jobs.form.currency")}
              value={currency}
              onChange={(v) => setCurrency(v as VacancyCurrency)}
              options={VACANCY_CURRENCIES.map((v) => ({ value: v, label: CURRENCY_SIGN[v] }))}
            />
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label}>
            {t("jobs.form.skills")} <span className={styles.optional}>({t("common.optional")})</span>
          </label>
          <SkillsEditor value={skills} onChange={setSkills} max={MAX_VACANCY_SKILLS} />
          <p className={styles.factsHint}>{t("jobs.form.hint")}</p>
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
