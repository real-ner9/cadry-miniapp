import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, Briefcase, MagnifyingGlass, User } from "@phosphor-icons/react";
import styles from "./Navbar.module.scss";

export function Navbar() {
  const { t } = useTranslation();

  return (
    <nav className={styles.bottomNav}>
      <NavLink to="/" end className={styles.bottomTab} aria-label={t("nav.search")}>
        {({ isActive }) => (
          <div className={`${styles.bottomTabInner} ${isActive ? styles.bottomActive : ""}`}>
            <MagnifyingGlass size={26} weight={isActive ? "bold" : "regular"} />
          </div>
        )}
      </NavLink>

      <NavLink to="/jobs" className={styles.bottomTab} aria-label={t("nav.jobs")}>
        {({ isActive }) => (
          <div className={`${styles.bottomTabInner} ${isActive ? styles.bottomActive : ""}`}>
            <Briefcase size={26} weight={isActive ? "fill" : "regular"} />
          </div>
        )}
      </NavLink>

      <NavLink to="/shortlist" className={styles.bottomTab} aria-label={t("nav.shortlist")}>
        {({ isActive }) => (
          <div className={`${styles.bottomTabInner} ${isActive ? styles.bottomActive : ""}`}>
            <BookmarkSimple size={26} weight={isActive ? "fill" : "regular"} />
          </div>
        )}
      </NavLink>

      <NavLink to="/profile" className={styles.bottomTab} aria-label={t("nav.profile")}>
        {({ isActive }) => (
          <div className={`${styles.bottomTabInner} ${isActive ? styles.bottomActive : ""}`}>
            <User size={26} weight={isActive ? "fill" : "regular"} />
          </div>
        )}
      </NavLink>
    </nav>
  );
}
