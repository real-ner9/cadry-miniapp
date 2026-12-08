import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  ChatsCircle,
  Code,
  Eye,
  GithubLogo,
  TelegramLogo,
  Trash,
} from "@phosphor-icons/react";
import type { ApiResponse } from "@cadry/types";
import { setLanguage } from "@/i18n";
import { LEGAL_CONTACT } from "@/legal/config";
import styles from "./Landing.module.scss";

const REPO_URL = "https://github.com/real-ner9/cadry-miniapp";

/** A drawn stand-in for a person's video note: no real faces on a public page. */
function Face({ tone, size }: { tone: 1 | 2 | 3; size: number }) {
  return (
    <span
      className={`${styles.face} ${styles[`tone${tone}`]}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40">
        <circle cx="20" cy="15" r="7" />
        <path d="M6 40c0-9 6-15 14-15s14 6 14 15z" />
      </svg>
    </span>
  );
}

/**
 * The public page for a browser outside Telegram: what Cadry is and the two
 * ways in (the bot, the employers' workspace). No sign-in, no user data.
 */
export function Landing() {
  const { t, i18n } = useTranslation();
  const [botUrl, setBotUrl] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/public/config")
      .then((r) => r.json() as Promise<ApiResponse<{ botUrl: string | null }>>)
      .then((json) => setBotUrl(json.data?.botUrl ?? null))
      .catch(() => setBotUrl(null));
  }, []);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
  }, [i18n.language]);

  const open = botUrl ? `${botUrl}?start=web` : undefined;
  const contact = `https://t.me/${LEGAL_CONTACT.replace(/^@/, "")}`;
  const steps = [1, 2, 3] as const;
  const applicants = [
    { tone: 1, score: 92 },
    { tone: 2, score: 71 },
    { tone: 3, score: 48 },
  ] as const;
  const principles = [
    { icon: Eye, n: 1 },
    { icon: ChatsCircle, n: 2 },
    { icon: Trash, n: 3 },
    { icon: Code, n: 4 },
  ] as const;

  const openButton = (label: string, extra = "") =>
    open ? (
      <a
        className={`${styles.primary} ${extra}`}
        href={open}
        target="_blank"
        rel="noopener noreferrer"
      >
        <TelegramLogo size={20} weight="fill" />
        {label}
      </a>
    ) : null;

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <a href="/" className={styles.brand}>
          <img src="/brand/brand-logo.svg" alt="" />
          Cadry
        </a>
        <nav className={styles.navLinks}>
          <button
            type="button"
            className={styles.navLink}
            onClick={() => setLanguage(i18n.language === "ru" ? "en" : "ru")}
          >
            {t("landing.nav.language")}
          </button>
          <a href="/hr" className={`${styles.navLink} ${styles.navEmployers}`}>
            {t("landing.nav.employers")}
          </a>
          {openButton(t("landing.nav.open"), styles.navCta)}
        </nav>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>{t("landing.hero.eyebrow")}</p>
            <h1 className={styles.title}>{t("landing.hero.title")}</h1>
            <p className={styles.lead}>{t("landing.hero.text")}</p>
            <div className={styles.actions}>
              {openButton(t("landing.hero.cta"))}
              <a href="/hr" className={styles.secondary}>
                {t("landing.hero.ctaEmployer")}
                <ArrowRight size={18} weight="bold" />
              </a>
            </div>
            <p className={styles.note}>{t("landing.hero.note")}</p>
          </div>

          <figure className={styles.demo} aria-label={t("landing.demo.label")}>
            <div className={styles.chat}>
              <p className={styles.chatHead}>{t("landing.demo.vacancy")}</p>
              <p className={styles.bubble}>{t("landing.demo.question")}</p>
              <div className={styles.answer}>
                <span className={styles.ring}>
                  <Face tone={1} size={132} />
                </span>
                <span className={styles.duration}>0:42</span>
              </div>
              <div className={styles.transcript}>
                <span>{t("landing.demo.transcriptLabel")}</span>
                <p>{t("landing.demo.transcript")}</p>
              </div>
            </div>

            <div className={styles.rank}>
              <p className={styles.rankTitle}>{t("landing.demo.rankTitle")}</p>
              <ul>
                {applicants.map((a, i) => (
                  <li key={a.tone} className={i === 0 ? styles.top : undefined}>
                    <Face tone={a.tone} size={36} />
                    <span className={styles.who}>
                      <b>{t(`landing.demo.c${a.tone}`)}</b>
                      <small>{t(`landing.demo.c${a.tone}Role`)}</small>
                    </span>
                    <span className={styles.score}>{a.score}%</span>
                    {i === 0 && (
                      <p className={styles.reason}>
                        {t("landing.demo.reason")}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <figcaption>{t("landing.demo.label")}</figcaption>
          </figure>
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>{t("landing.how.title")}</h2>
          <ol className={styles.steps}>
            {steps.map((n) => (
              <li key={n}>
                <span className={styles.stepNumber}>{n}</span>
                <h3>{t(`landing.how.s${n}Title`)}</h3>
                <p>{t(`landing.how.s${n}Text`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={`${styles.section} ${styles.sides}`}>
          <div className={styles.side}>
            <h2>{t("landing.sides.candidatesTitle")}</h2>
            <ul>
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{t(`landing.sides.c${n}`)}</li>
              ))}
            </ul>
            {open && (
              <a
                className={styles.sideLink}
                href={open}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("landing.sides.candidatesCta")}
                <ArrowRight size={16} weight="bold" />
              </a>
            )}
          </div>
          <div className={`${styles.side} ${styles.sideAccent}`}>
            <h2>{t("landing.sides.employersTitle")}</h2>
            <ul>
              {[1, 2, 3, 4].map((n) => (
                <li key={n}>{t(`landing.sides.e${n}`)}</li>
              ))}
            </ul>
            <a className={styles.sideLink} href="/hr">
              {t("landing.sides.employersCta")}
              <ArrowRight size={16} weight="bold" />
            </a>
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>{t("landing.principles.title")}</h2>
          <ul className={styles.principles}>
            {principles.map(({ icon: Icon, n }) => (
              <li key={n}>
                <Icon size={24} />
                <h3>{t(`landing.principles.p${n}Title`)}</h3>
                <p>{t(`landing.principles.p${n}Text`)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={styles.final}>
          <h2>{t("landing.final.title")}</h2>
          <p>{t("landing.final.text")}</p>
          <div className={styles.actions}>
            {openButton(t("landing.hero.cta"))}
            <a href="/hr" className={styles.secondary}>
              {t("landing.hero.ctaEmployer")}
              <ArrowRight size={18} weight="bold" />
            </a>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <span className={styles.brand}>
          <img src="/brand/brand-logo.svg" alt="" />
          Cadry
        </span>
        <nav>
          <a href="/legal/privacy">{t("landing.footer.privacy")}</a>
          <a href="/legal/terms">{t("landing.footer.terms")}</a>
          <a href={contact} target="_blank" rel="noopener noreferrer">
            {t("landing.footer.contact")}
          </a>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
            <GithubLogo size={16} /> {t("landing.footer.source")}
          </a>
        </nav>
      </footer>
    </div>
  );
}
