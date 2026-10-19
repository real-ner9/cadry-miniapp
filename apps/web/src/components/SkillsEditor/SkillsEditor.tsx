import { useState } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import styles from "./SkillsEditor.module.scss";

interface SkillsEditorProps {
  value: string[];
  onChange: (skills: string[]) => void;
  max?: number;
}

/** Chip list + "type and press Enter" input. Order is preserved (first = most important). */
export function SkillsEditor({ value, onChange, max = 20 }: SkillsEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const full = value.length >= max;

  const add = (raw: string) => {
    const skill = raw.trim().replace(/,+$/, "");
    if (!skill || full) return;
    if (value.some((s) => s.toLowerCase() === skill.toLowerCase())) return;
    onChange([...value, skill]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === "Enter" || e.key === ",") && draft.trim()) {
      e.preventDefault();
      add(draft);
      setDraft("");
    } else if (e.key === "Backspace" && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div className={styles.editor}>
      <div className={styles.list}>
        {value.map((skill, i) => (
          <span key={skill} className={styles.chip}>
            {skill}
            <button
              type="button"
              className={styles.remove}
              onClick={() => onChange(value.filter((_, idx) => idx !== i))}
              aria-label={t("common.remove")}
            >
              <X size={12} weight="bold" />
            </button>
          </span>
        ))}
        <input
          className={styles.input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) {
              add(draft);
              setDraft("");
            }
          }}
          placeholder={full ? t("edit.maxSkills", { count: max }) : t("edit.skillPlaceholder")}
          disabled={full}
        />
      </div>
      <span className={styles.count}>
        {value.length} / {max}
      </span>
    </div>
  );
}
