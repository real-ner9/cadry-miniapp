import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  MotionConfig,
  motion,
  type PanInfo,
  type Variants,
} from "motion/react";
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

const EASE = [0.2, 0.8, 0.2, 1] as const;
const SPRING = { type: "spring", stiffness: 260, damping: 30 } as const;

/**
 * The two versions sit side by side: employers on the left, job seekers on
 * the right. `custom` is the direction of travel (1 = towards job seekers,
 * 0 on the first load), so the old page leaves the way the new one arrives.
 */
const pageMotion: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 72 }),
  show: {
    opacity: 1,
    x: 0,
    transition: { ...SPRING, opacity: { duration: 0.25 } },
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir * -72,
    transition: { duration: 0.16, ease: "easeIn" },
  }),
};

/** A block whose pieces come in one after another */
const cascade: Variants = {
  enter: {},
  show: { transition: { staggerChildren: 0.07, delayChildren: 0.08 } },
};

const rise: Variants = {
  enter: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease: EASE } },
};

/** The drawn screen: lifts in, then fills with its content piece by piece */
const screen: Variants = {
  enter: { opacity: 0, y: 36, scale: 0.96 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      ...SPRING,
      delay: 0.18,
      staggerChildren: 0.14,
      delayChildren: 0.45,
    },
  },
};

const pop: Variants = {
  enter: { opacity: 0, scale: 0.6 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { type: "spring", stiffness: 380, damping: 22 },
  },
};

/** Sections further down the page appear as they scroll into view */
const reveal: Variants = {
  hidden: { opacity: 0, y: 28 },
  shown: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: EASE, staggerChildren: 0.08 },
  },
};

const card: Variants = {
  hidden: { opacity: 0, y: 22 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
};

const inView = {
  variants: reveal,
  initial: "hidden",
  whileInView: "shown",
  viewport: { once: true, margin: "0px 0px -12% 0px" },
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
    <motion.span className={styles.note} variants={pop}>
      <span className={styles.ring}>
        <Face tone={1} size={size} />
      </span>
      <span className={styles.duration}>{duration}</span>
    </motion.span>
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
    <motion.figure
      variants={screen}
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
              <motion.li
                key={a.tone}
                variants={rise}
                className={i === 0 ? styles.top : undefined}
              >
                <Face tone={a.tone} size={36} />
                <span className={styles.who}>
                  <b>{t(`landing.demo.c${a.tone}`)}</b>
                  <small>{t(`landing.demo.c${a.tone}Role`)}</small>
                </span>
                <span className={styles.score}>{a.score}%</span>
                {i === 0 && (
                  <p className={styles.reason}>{t("landing.demo.reason")}</p>
                )}
              </motion.li>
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
            <motion.div key={n} variants={rise} className={styles.wsAnswer}>
              <b>
                {n}. {t(`landing.demo.q${n}`)}
              </b>
              <div>
                <VideoNote size={44} duration={n === 1 ? "0:42" : "0:37"} />
                <p>{t(`landing.demo.a${n}`)}</p>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </motion.figure>
  );
}

/** The bot chat on a phone, drawn: a question, the answer as a video note, the next question. */
function ChatDemo() {
  const { t } = useTranslation();
  return (
    <motion.figure
      variants={screen}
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
        <motion.p variants={rise} className={styles.bubble}>
          {t("landing.demo.botQ1")}
        </motion.p>
        <VideoNote size={120} duration="0:42" />
        <motion.p variants={rise} className={styles.bubble}>
          {t("landing.demo.botQ2")}
        </motion.p>
        <VideoNote size={120} duration="0:37" />
        <motion.p variants={rise} className={styles.bubble}>
          {t("landing.demo.botDone")}
        </motion.p>
      </div>
    </motion.figure>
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

  // Nothing slides on the first load; after that the page travels sideways
  const mounted = useRef(false);
  const dir = !mounted.current ? 0 : audience === "candidates" ? 1 : -1;
  useEffect(() => {
    mounted.current = true;
  }, []);
  // Swiping is for fingers: with a mouse it would get in the way of selecting text
  const [touch] = useState(
    () => window.matchMedia("(pointer: coarse)").matches,
  );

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
    if (to === audience) return;
    navigate(`${base}/${to}`);
    window.scrollTo({ top: 0 });
  };

  /** A swipe left opens the job seekers' version, a swipe right the employers'. */
  const onSwipe = (_: unknown, info: PanInfo) => {
    const { offset, velocity } = info;
    if (Math.abs(offset.x) < Math.abs(offset.y) * 1.5) return;
    if (offset.x < -72 || velocity.x < -600) go("candidates");
    else if (offset.x > 72 || velocity.x > 600) go("employers");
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
    <MotionConfig reducedMotion="user">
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
                {audience === a && (
                  <motion.span
                    layoutId="landing-switch"
                    className={styles.switchPill}
                    transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  />
                )}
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

        <AnimatePresence mode="wait" custom={dir}>
          <motion.main
            key={audience}
            className={styles[audience]}
            custom={dir}
            variants={pageMotion}
            initial="enter"
            animate="show"
            exit="exit"
            drag={touch ? "x" : false}
            dragDirectionLock
            dragSnapToOrigin
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.22}
            onDragEnd={onSwipe}
          >
            <section className={styles.hero}>
              <motion.div className={styles.heroCopy} variants={cascade}>
                <motion.p variants={rise} className={styles.eyebrow}>
                  {t(`${k}.hero.eyebrow`)}
                </motion.p>
                <motion.h1 variants={rise} className={styles.title}>
                  {t(`${k}.hero.title`)}
                </motion.h1>
                <motion.p variants={rise} className={styles.lead}>
                  {t(`${k}.hero.text`)}
                </motion.p>
                <motion.div variants={rise}>{actions}</motion.div>
                <motion.p variants={rise} className={styles.heroNote}>
                  {t(`${k}.hero.note`)}
                </motion.p>

                {audience === "candidates" && open && (
                  <motion.div variants={rise} className={styles.qr}>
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
                  </motion.div>
                )}
              </motion.div>

              {audience === "employers" ? <WorkspaceDemo /> : <ChatDemo />}
            </section>

            <motion.section className={styles.section} {...inView}>
              <h2 className={styles.heading}>{t(`${k}.how.title`)}</h2>
              <ol className={styles.steps}>
                {([1, 2, 3] as const).map((n) => (
                  <motion.li key={n} variants={card}>
                    <span className={styles.stepNumber}>{n}</span>
                    <h3>{t(`${k}.how.s${n}Title`)}</h3>
                    <p>{t(`${k}.how.s${n}Text`)}</p>
                  </motion.li>
                ))}
              </ol>
            </motion.section>

            <motion.section className={styles.section} {...inView}>
              <h2 className={styles.heading}>{t(`${k}.features.title`)}</h2>
              <ul className={styles.features}>
                {FEATURE_ICONS[audience].map((Icon, i) => (
                  <motion.li key={i} variants={card}>
                    <Icon size={28} />
                    <h3>{t(`${k}.features.f${i + 1}Title`)}</h3>
                    <p>{t(`${k}.features.f${i + 1}Text`)}</p>
                  </motion.li>
                ))}
              </ul>
            </motion.section>

            <motion.section className={styles.section} {...inView}>
              <h2 className={styles.heading}>
                {t("landing.principles.title")}
              </h2>
              <ul className={styles.principles}>
                {principles.map(({ icon: Icon, n }) => (
                  <motion.li key={n} variants={card}>
                    <Icon size={24} />
                    <h3>{t(`landing.principles.p${n}Title`)}</h3>
                    <p>{t(`landing.principles.p${n}Text`)}</p>
                  </motion.li>
                ))}
              </ul>
            </motion.section>

            <motion.section className={styles.final} {...inView}>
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
            </motion.section>
          </motion.main>
        </AnimatePresence>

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
    </MotionConfig>
  );
}
