import { Link, NavLink, Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Briefcase,
  BookmarkSimple,
  MagnifyingGlass,
  SignOut,
} from "@phosphor-icons/react";
import { LEGAL_VERSION } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { usePlan } from "@/hooks/useBilling";
import { useShortlist } from "@/hooks/useShortlist";
import { Consent } from "@/pages/Consent/Consent";
import { useAuthStore } from "@/stores/authStore";
import { HrLogin } from "./HrLogin";
import { useMyVacancies } from "./hooks";
import styles from "./Hr.module.scss";

/** The employers' browser workspace: sign-in through the bot, consent, then the sidebar shell. */
export function HrRoot() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);

  if (status === "guest") return <HrLogin />;
  if (status !== "authed" || !user) return null;
  if (user.consentVersion !== LEGAL_VERSION) return <Consent next="/hr" />;
  return <HrShell />;
}

function HrShell() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user)!;
  const logout = useAuthStore((s) => s.logout);
  const { plan } = usePlan();
  const { data: vacancies } = useMyVacancies();
  const { data: shortlist } = useShortlist();
  const name = user.name || user.tgFirstName;

  const nav = [
    {
      to: "/hr",
      end: true,
      icon: Briefcase,
      label: t("hr.nav.vacancies"),
      count: vacancies?.length,
    },
    {
      to: "/hr/search",
      end: false,
      icon: MagnifyingGlass,
      label: t("hr.nav.search"),
      count: undefined,
    },
    {
      to: "/hr/shortlist",
      end: false,
      icon: BookmarkSimple,
      label: t("hr.nav.shortlist"),
      count: shortlist?.length,
    },
  ];

  return (
    <div className={styles.shell}>
      <div className={styles.sidebar}>
        <div className={styles.brand}>
          <img
            src="/brand/brand-logo.svg"
            alt=""
            className={styles.brandLogo}
          />
          <span>Cadry</span>
          <span className={styles.brandTag}>{t("hr.tag")}</span>
        </div>
        <nav className={styles.nav} aria-label={t("hr.nav.label")}>
          {nav.map(({ to, end, icon: Icon, label, count }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              // On a phone only the icon shows; keep the name for screen readers and tooltips
              aria-label={label}
              title={label}
              className={({ isActive }) =>
                `${styles.navLink} ${isActive ? styles.navActive : ""}`
              }
            >
              <Icon size={20} />
              <span>{label}</span>
              {count !== undefined && count > 0 && (
                <span className={styles.navCount} aria-hidden>
                  {count}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className={styles.account}>
          <Avatar
            src={user.thumbnailUrl ?? user.videoNoteThumbUrl}
            name={name}
            size="md"
          />
          <div className={styles.accountText}>
            <span className={styles.accountName}>{name}</span>
            <Link
              to="/hr/plans"
              className={styles.accountPlan}
              title={t("plans.title")}
            >
              {t(`plans.tiers.${plan}.name`)}
            </Link>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            onClick={logout}
            aria-label={t("hr.logout")}
            title={t("hr.logout")}
          >
            <SignOut size={18} />
          </button>
        </div>
      </div>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
