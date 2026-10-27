import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CreateVacancy } from "@/pages/CreateVacancy/CreateVacancy";
import { HrTopbar } from "./parts";
import styles from "./Hr.module.scss";

/** Hosts a mini-app page (built for a phone) under a workspace top bar */
export function HrPage({
  title,
  back,
  children,
}: {
  title: string;
  back?: { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <HrTopbar title={title} back={back} />
      <div className={styles.scrollBody}>
        <div className={styles.embedded}>{children}</div>
      </div>
    </div>
  );
}

/** Posting a vacancy from the workspace: the mini-app form, then the workspace's vacancy page */
export function HrNewVacancy() {
  const { t } = useTranslation();
  return (
    <HrPage
      title={t("jobs.postTitle")}
      back={{ to: "/hr", label: t("hr.nav.vacancies") }}
    >
      <CreateVacancy vacancyPath={(id) => `/hr/vacancies/${id}`} />
    </HrPage>
  );
}
