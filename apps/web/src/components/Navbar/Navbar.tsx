import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, Briefcase, MagnifyingGlass } from "@phosphor-icons/react";
import { useAuthStore } from "@/stores/authStore";
import { Avatar } from "@/components/Avatar/Avatar";
import styles from "./Navbar.module.scss";

export function Navbar() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);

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
            <div className={`${styles.avatarWrap} ${isActive ? styles.activeAvatar : ""}`}>
              <Avatar
                src={user?.thumbnailUrl ?? user?.videoNoteThumbUrl ?? user?.tgPhotoUrl}
                name={user?.name || user?.tgFirstName}
                size="sm"
              />
            </div>
          </div>
        )}
      </NavLink>
    </nav>
  );
}
