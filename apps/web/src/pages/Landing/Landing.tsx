import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  BellRinging,
  BookmarkSimple,
  Briefcase,
  ChatsCircle,
  Code,
  CursorClick,
  Desktop,
  Eye,
  GithubLogo,
  Kanban,
  LockKeyOpen,
  MagnifyingGlass,
  Sparkle,
  TelegramLogo,
  Trash,
  VideoCamera,
} from "@phosphor-icons/react";
import { QRCodeSVG } from "qrcode.react";
import type { ApiResponse } from "@cadry/types";
import { setLanguage } from "@/i18n";
import { LEGAL_CONTACT } from "@/legal/config";
import styles from "./Landing.module.scss";

const REPO_URL = "https://github.com/real-ner9/cadry-miniapp";

/** The page has two versions with their own address: one per audience. */
type Audience = "employers" | "candidates";

const FEATURE_ICONS = {
  employers: [Desktop, Sparkle, Kanban, BellRinging],
  candidates: [LockKeyOpen, VideoCamera, CursorClick, Sparkle],
} as const;

/** Employers mostly come from a computer, job seekers from a phone. */
function audienceOf(pathname: string): Audience {
  if (pathname.endsWith("/employers")) return "employers";
  if (pathname.endsWith("/candidates")) return "candidates";
  return window.matchMedia("(min-width: 900px)").matches
    ? "employers"
    : "candidates";
}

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

/** A video note as Telegram shows it: a circle with a progress ring and a duration. */
function VideoNote({ size, duration }: { size: number; duration: string }) {
  return (
    <span className={styles.note}>
      <span className={styles.ring}>
        <Face tone={1} size={size} />
      </span>
      <span className={styles.duration}>{duration}</span>
    </span>
  );
}

/** The employers' workspace, drawn: applicants on the left, one candidate's answers on the right. */
function WorkspaceDemo() {
  const { t } = useTranslation();
  const applicants = [
    { tone: 1, score: 92 },
    { tone: 2, score: 71 },
    { tone: 3, score: 48 },
  ] as const;
  const nav = [
    { icon: Briefcase, label: t("hr.nav.vacancies"), active: true },
    { icon: MagnifyingGlass, label: t("hr.nav.search"), active: false },
    { icon: BookmarkSimple, label: t("hr.nav.shortlist"), active: false },
  ];

  return (
    <figure
      className={styles.browser}
      aria-label={t("landing.demo.employersLabel")}
    >
      <div className={styles.browserBar}>
        <i />
        <i />
        <i />
        <span>cadry / hr</span>
      </div>
      <div className={styles.workspace}>
        <div className={styles.wsNav}>
          {nav.map(({ icon: Icon, label, active }) => (
            <span
              key={label}
              className={active ? styles.wsNavActive : undefined}
            >
              <Icon size={16} />
              {label}
            </span>
          ))}
        </div>

        <div className={styles.wsList}>
          <p className={styles.wsTitle}>{t("landing.demo.vacancy")}</p>
          <p className={styles.wsMeta}>{t("landing.demo.applicants")}</p>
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
                  <p className={styles.reason}>{t("landing.demo.reason")}</p>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.wsPanel}>
          <div className={styles.wsPerson}>
            <Face tone={1} size={44} />
            <span className={styles.who}>
              <b>{t("landing.demo.c1")}</b>
              <small>{t("landing.demo.c1Role")}</small>
            </span>
          </div>
          <span className={styles.wsWrite}>
            <TelegramLogo size={14} weight="fill" />
            {t("landing.demo.write")}
          </span>
          <p className={styles.wsStages}>{t("landing.demo.stages")}</p>
          <p className={styles.wsLabel}>{t("landing.demo.answers")}</p>
          {[1, 2].map((n) => (
            <div key={n} className={styles.wsAnswer}>
              <b>
                {n}. {t(`landing.demo.q${n}`)}
              </b>
              <div>
                <VideoNote size={44} duration={n === 1 ? "0:42" : "0:37"} />
                <p>{t(`landing.demo.a${n}`)}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

/** The bot chat on a phone, drawn: a question, the answer as a video note, the next question. */
function ChatDemo() {
  const { t } = useTranslation();
  return (
    <figure
      className={styles.phone}
      aria-label={t("landing.demo.candidatesLabel")}
    >
      <div className={styles.phoneHead}>
        <span className={styles.botAvatar}>
          <img src="/brand/brand-logo.svg" alt="" />
        </span>
        <span className={styles.who}>
          <b>{t("landing.demo.bot")}</b>
          <small>{t("landing.demo.botStatus")}</small>
        </span>
      </div>
      <div className={styles.phoneChat}>
        <p className={styles.bubble}>{t("landing.demo.botQ1")}</p>
        <VideoNote size={120} duration="0:42" />
        <p className={styles.bubble}>{t("landing.demo.botQ2")}</p>
        <VideoNote size={120} duration="0:37" />
        <p className={styles.bubble}>{t("landing.demo.botDone")}</p>
      </div>
    </figure>
  );
}

/**
 * The public page for a browser outside Telegram, in two versions: for
 * employers (the way in is the browser workspace) and for job seekers (the
 * way in is the bot). No sign-in, no user data.
 */
export function Landing() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [botUrl, setBotUrl] = useState<string | null>(null);

  const audience = audienceOf(pathname);
  // Dev serves the page under /landing; in production it owns the root
  const base = pathname.startsWith("/landing") ? "/landing" : "";
  const k = `landing.${audience}` as const;
  const other: Audience = audience === "employers" ? "candidates" : "employers";

  useEffect(() => {
    fetch("/api/public/config")
      .then((r) => r.json() as Promise<ApiResponse<{ botUrl: string | null }>>)
      .then((json) => setBotUrl(json.data?.botUrl ?? null))
      .catch(() => setBotUrl(null));
  }, []);

  useEffect(() => {
    document.documentElement.lang = i18n.language;
    document.title = t(`${k}.pageTitle`);
  }, [i18n.language, k, t]);

  const go = (to: Audience) => {
    navigate(`${base}/${to}`);
    window.scrollTo({ top: 0 });
  };

  const open = botUrl ? `${botUrl}?start=web` : undefined;
  const contact = `https://t.me/${LEGAL_CONTACT.replace(/^@/, "")}`;
  const principles = [
    { icon: Eye, n: 1 },
    { icon: ChatsCircle, n: 2 },
    { icon: Trash, n: 3 },
    { icon: Code, n: 4 },
  ] as const;

  const telegramButton = (label: string, className: string) =>
    open ? (
      <a
        className={className}
        href={open}
        target="_blank"
        rel="noopener noreferrer"
      >
        <TelegramLogo size={20} weight="fill" />
        {label}
      </a>
    ) : null;

  // Employers start in the browser workspace, job seekers in the bot
  const actions =
    audience === "employers" ? (
      <div className={styles.actions}>
        <a href="/hr" className={styles.primary}>
          {t(`${k}.hero.cta`)}
          <ArrowRight size={18} weight="bold" />
        </a>
        {telegramButton(t(`${k}.hero.cta2`), styles.secondary)}
      </div>
    ) : (
      <div className={styles.actions}>
        {telegramButton(t(`${k}.hero.cta`), styles.primary)}
      </div>
    );

  return (
    <div className={styles.page}>
      <header className={styles.nav}>
        <a href={base || "/"} className={styles.brand}>
          <img src="/brand/brand-logo.svg" alt="" />
          Cadry
        </a>

        <div
          className={styles.switch}
          role="group"
          aria-label={t("landing.switch.label")}
        >
          {(["employers", "candidates"] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={audience === a}
              className={audience === a ? styles.switchOn : undefined}
              onClick={() => go(a)}
            >
              {t(`landing.switch.${a}`)}
            </button>
          ))}
        </div>

        <nav className={styles.navLinks}>
          <button
            type="button"
            className={styles.navLink}
            onClick={() => setLanguage(i18n.language === "ru" ? "en" : "ru")}
          >
            {t("landing.nav.language")}
          </button>
          {audience === "employers" ? (
            <a href="/hr" className={`${styles.secondary} ${styles.navCta}`}>
              {t("landing.nav.workspace")}
            </a>
          ) : (
            telegramButton(
              t("landing.nav.open"),
              `${styles.primary} ${styles.navCta}`,
            )
          )}
        </nav>
      </header>

      <main key={audience} className={styles[audience]}>
        <section className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>{t(`${k}.hero.eyebrow`)}</p>
            <h1 className={styles.title}>{t(`${k}.hero.title`)}</h1>
            <p className={styles.lead}>{t(`${k}.hero.text`)}</p>
            {actions}
            <p className={styles.heroNote}>{t(`${k}.hero.note`)}</p>

            {audience === "candidates" && open && (
              <div className={styles.qr}>
                <QRCodeSVG
                  value={open}
                  size={104}
                  bgColor="#ffffff"
                  fgColor="#111111"
                  marginSize={0}
                />
                <div>
                  <b>{t("landing.candidates.qrTitle")}</b>
                  <p>{t("landing.candidates.qrText")}</p>
                </div>
              </div>
            )}
          </div>

          {audience === "employers" ? <WorkspaceDemo /> : <ChatDemo />}
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>{t(`${k}.how.title`)}</h2>
          <ol className={styles.steps}>
            {([1, 2, 3] as const).map((n) => (
              <li key={n}>
                <span className={styles.stepNumber}>{n}</span>
                <h3>{t(`${k}.how.s${n}Title`)}</h3>
                <p>{t(`${k}.how.s${n}Text`)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>{t(`${k}.features.title`)}</h2>
          <ul className={styles.features}>
            {FEATURE_ICONS[audience].map((Icon, i) => (
              <li key={i}>
                <Icon size={28} />
                <h3>{t(`${k}.features.f${i + 1}Title`)}</h3>
                <p>{t(`${k}.features.f${i + 1}Text`)}</p>
              </li>
            ))}
          </ul>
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
          <h2>{t(`${k}.final.title`)}</h2>
          <p>{t(`${k}.final.text`)}</p>
          {actions}
          <button
            type="button"
            className={styles.otherLink}
            onClick={() => go(other)}
          >
            {t(`${k}.other`)}
            <ArrowRight size={16} weight="bold" />
          </button>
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
