import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUp,
  FileText,
  MapPin,
  Paperclip,
  PencilSimpleLine,
  Sparkle,
} from "@phosphor-icons/react";
import type {
  ApiResponse,
  VacancyChatMessage,
  VacancyChatTurn,
  VacancyDraft,
} from "@cadry/types";

import { useFileUpload } from "@/hooks/useFileUpload";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import { apiFetch } from "@/lib/api";
import { VacancyFacts } from "@/components/VacancyFacts/VacancyFacts";
import styles from "./VacancyChat.module.scss";

/** Job descriptions come as PDF most often, sometimes Word or a text file */
const FILE_TYPES = ".pdf,.docx,.txt,.md,application/pdf,text/plain";

interface ChatItem {
  id: number;
  role: "user" | "assistant";
  text: string;
  /** A user message that is a file: the bubble shows its name, the model gets its text */
  file?: string;
  /** The vacancy the assistant wrote in this turn */
  draft?: VacancyDraft;
  /** AI could not answer: the bubble offers the form instead */
  failed?: boolean;
}

export interface VacancyChatState {
  items: ChatItem[];
  draft: VacancyDraft | null;
  busy: "thinking" | "reading" | null;
  send: (text: string) => void;
  sendFile: (file: File | undefined) => void;
  /** Everything the recruiter typed or uploaded, for the form when AI is down */
  typed: () => string;
}

/**
 * The dialog itself: the page keeps the messages, the server answers a turn
 * at a time and returns the whole vacancy whenever it writes or changes it.
 * Lives in the parent so that going to the form and back keeps the dialog.
 */
export function useVacancyChat(): VacancyChatState {
  const { t } = useTranslation();
  const upgradeOnLimit = useUpgradeRedirect();
  const { upload } = useFileUpload<{ text: string }>(
    "/api/upload/vacancy-text",
  );
  const [items, setItems] = useState<ChatItem[]>([]);
  const [draft, setDraft] = useState<VacancyDraft | null>(null);
  const [busy, setBusy] = useState<VacancyChatState["busy"]>(null);
  const session = useRef("");
  const nextId = useRef(1);
  // The latest list, for calls that start before React has rendered it
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const push = (item: Omit<ChatItem, "id">) => {
    const next = [...itemsRef.current, { ...item, id: nextId.current++ }];
    itemsRef.current = next;
    setItems(next);
    return next;
  };

  const ask = async (list: ChatItem[]) => {
    setBusy("thinking");
    const messages: VacancyChatMessage[] = list
      .filter((m) => !m.failed)
      .map((m) => ({
        role: m.role,
        content: m.file
          ? `[file: ${m.file}]\n${m.text}`
          : m.draft
            ? `${m.text}\n[vacancy written: ${m.draft.title}]`
            : m.text,
      }));
    try {
      const res = await apiFetch<ApiResponse<VacancyChatTurn>>(
        "/ai/vacancy-chat",
        {
          method: "POST",
          body: JSON.stringify({ messages, draft, session: session.current }),
        },
      );
      const turn = res.data!;
      session.current = turn.session;
      if (turn.draft) setDraft(turn.draft);
      push({
        role: "assistant",
        text: turn.reply,
        draft: turn.draft ?? undefined,
      });
    } catch (err) {
      if (!upgradeOnLimit(err))
        push({ role: "assistant", text: t("vchat.failed"), failed: true });
    } finally {
      setBusy(null);
    }
  };

  return {
    items,
    draft,
    busy,
    send: (text) => {
      const clean = text.trim();
      if (!clean || busy) return;
      void ask(push({ role: "user", text: clean }));
    },
    sendFile: async (file) => {
      if (!file || busy) return;
      setBusy("reading");
      try {
        const { text } = await upload(file);
        await ask(push({ role: "user", text, file: file.name }));
      } catch {
        setBusy(null);
        push({ role: "assistant", text: t("vchat.fileFailed"), failed: true });
      }
    },
    typed: () =>
      itemsRef.current
        .filter((m) => m.role === "user")
        .map((m) => m.text)
        .join("\n\n"),
  };
}

interface VacancyChatProps {
  chat: VacancyChatState;
  /** Post the vacancy as the assistant wrote it */
  onPublish: (draft: VacancyDraft) => void;
  publishing: boolean;
  /** Open the form with the vacancy in it, to change something by hand */
  onOpenForm: (draft: VacancyDraft) => void;
  /** Skip the assistant: an empty form, or one with what was typed when AI is down */
  onManual: () => void;
  error?: string | null;
  /** Inside the desktop workspace there is no tab bar under the field */
  embedded?: boolean;
}

/**
 * Posting a vacancy by talking: say who you need, paste a job description or
 * attach its file; the assistant asks if it must and writes the vacancy.
 * Anything typed after that is a correction to it.
 */
export function VacancyChat({
  chat,
  onPublish,
  publishing,
  onOpenForm,
  onManual,
  error,
  embedded,
}: VacancyChatProps) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const { items, draft, busy } = chat;
  const lastDraftId = [...items].reverse().find((m) => m.draft)?.id;

  // The field grows with the text, up to a few lines
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [text]);

  useEffect(() => {
    if (items.length > 0 || busy)
      end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [items.length, busy]);

  const submit = () => {
    if (!text.trim() || busy) return;
    chat.send(text);
    setText("");
  };

  return (
    <div className={`${styles.chat} ${embedded ? styles.embedded : ""}`}>
      <div className={styles.messages} role="log" aria-live="polite">
        <Bubble role="assistant">{t("vchat.hello")}</Bubble>
        {items.length === 0 && (
          <button type="button" className={styles.manual} onClick={onManual}>
            <PencilSimpleLine size={16} />
            {t("draft.manual")}
          </button>
        )}

        {items.map((m) =>
          m.role === "user" ? (
            <Bubble key={m.id} role="user">
              {m.file ? (
                <span className={styles.fileChip}>
                  <FileText size={18} />
                  <span>{m.file}</span>
                </span>
              ) : (
                m.text
              )}
            </Bubble>
          ) : (
            <div key={m.id} className={styles.turn}>
              <Bubble role="assistant">{m.text}</Bubble>
              {m.failed && (
                <button
                  type="button"
                  className={styles.manual}
                  onClick={onManual}
                >
                  <PencilSimpleLine size={16} />
                  {t("draft.manual")}
                </button>
              )}
              {m.draft && (
                <DraftCard
                  draft={m.draft}
                  latest={m.id === lastDraftId}
                  publishing={publishing}
                  onPublish={() => onPublish(m.draft!)}
                  onOpenForm={() => onOpenForm(m.draft!)}
                />
              )}
            </div>
          ),
        )}

        {busy && (
          <div className={styles.thinking} role="status">
            <Sparkle size={16} weight="fill" className={styles.spark} />
            <span>
              {busy === "reading"
                ? t("vchat.reading")
                : draft
                  ? t("vchat.editing")
                  : t("vchat.thinking")}
            </span>
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}
        <div ref={end} className={styles.end} />
      </div>

      <div className={styles.dock}>
        <div className={styles.field}>
          <button
            type="button"
            className={styles.attach}
            onClick={() => fileInput.current?.click()}
            disabled={!!busy}
            aria-label={t("vchat.attach")}
            title={t("vchat.attachHint")}
          >
            <Paperclip size={20} />
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={FILE_TYPES}
            hidden
            data-testid="vacancy-file"
            onChange={(e) => {
              void chat.sendFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <textarea
            ref={input}
            className={styles.input}
            rows={1}
            value={text}
            placeholder={
              draft ? t("vchat.placeholderEdit") : t("vchat.placeholder")
            }
            aria-label={
              draft ? t("vchat.placeholderEdit") : t("vchat.placeholder")
            }
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends with a keyboard; on a phone it stays a new line
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                window.matchMedia("(pointer: fine)").matches
              ) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button
            type="button"
            className={styles.send}
            onClick={submit}
            disabled={!text.trim() || !!busy}
            aria-label={t("vchat.send")}
          >
            <ArrowUp size={18} weight="bold" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Bubble({
  role,
  children,
}: {
  role: "user" | "assistant";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`${styles.bubble} ${role === "user" ? styles.mine : styles.theirs}`}
    >
      {children}
    </div>
  );
}

/** The vacancy as the assistant wrote it. Only the newest one can be posted; older ones fold to a line. */
function DraftCard({
  draft,
  latest,
  publishing,
  onPublish,
  onOpenForm,
}: {
  draft: VacancyDraft;
  latest: boolean;
  publishing: boolean;
  onPublish: () => void;
  onOpenForm: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  if (!latest) {
    return (
      <div className={`${styles.card} ${styles.cardOld}`}>
        <span className={styles.cardOldLabel}>{t("vchat.older")}</span>
        <span className={styles.cardOldTitle}>{draft.title}</span>
      </div>
    );
  }

  return (
    <article className={styles.card} aria-label={draft.title}>
      <h2 className={styles.cardTitle}>{draft.title}</h2>
      <div className={styles.cardMeta}>
        <span className={styles.cardType}>{t(`jobs.${draft.type}`)}</span>
        {draft.location && (
          <span className={styles.cardLocation}>
            <MapPin size={14} />
            {draft.location}
          </span>
        )}
      </div>
      <VacancyFacts vacancy={draft} maxSkills={open ? 12 : 5} />
      {/* Folded, the card fits on the screen with its buttons; the whole text is one tap away */}
      <p className={`${styles.cardText} ${open ? "" : styles.cardTextFolded}`}>{draft.description}</p>
      {open && draft.questions.length > 0 && (
        <div className={styles.questions}>
          <h3 className={styles.questionsTitle}>{t("vchat.questions")}</h3>
          <ol>
            {draft.questions.map((q, i) => (
              <li key={i}>
                <span>{i + 1}.</span>
                {q}
              </li>
            ))}
          </ol>
        </div>
      )}
      <button type="button" className={styles.more} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? t("vchat.collapse") : draft.questions.length > 0 ? t("vchat.showAllWithQuestions", { count: draft.questions.length }) : t("vchat.showAll")}
      </button>
      <div className={styles.cardActions}>
        <button
          type="button"
          className={styles.publish}
          onClick={onPublish}
          disabled={publishing}
        >
          {publishing ? t("jobs.creating") : t("vchat.publish")}
        </button>
        <button
          type="button"
          className={styles.openForm}
          onClick={onOpenForm}
          disabled={publishing}
        >
          {t("vchat.openForm")}
        </button>
      </div>
      <p className={styles.cardHint}>{t("vchat.editHint")}</p>
    </article>
  );
}
