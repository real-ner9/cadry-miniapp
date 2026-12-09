import type { ReactNode } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CreateVacancy } from "@/pages/CreateVacancy/CreateVacancy";
import { EditVacancy } from "@/pages/CreateVacancy/EditVacancy";
import { Plans } from "@/pages/Plans/Plans";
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

const vacancyPath = (id: string) => `/hr/vacancies/${id}`;

/** Posting a vacancy from the workspace: the mini-app form, then the workspace's vacancy page */
export function HrNewVacancy() {
  const { t } = useTranslation();
  return (
    <HrPage
      title={t("jobs.postTitle")}
      back={{ to: "/hr", label: t("hr.nav.vacancies") }}
    >
      <CreateVacancy vacancyPath={vacancyPath} embedded />
    </HrPage>
  );
}

/** Editing a vacancy from the workspace */
export function HrEditVacancy() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  return (
    <HrPage
      title={t("jobs.editTitle")}
      back={{ to: vacancyPath(id!), label: t("jobs.vacancy") }}
    >
      <EditVacancy vacancyPath={vacancyPath} />
    </HrPage>
  );
}

/** Plans in the workspace: the invoice opens in Telegram, the page watches the plan change */
export function HrPlans() {
  const { t } = useTranslation();
  return (
    <HrPage
      title={t("plans.title")}
      back={{ to: "/hr", label: t("hr.nav.vacancies") }}
    >
      <Plans />
    </HrPage>
  );
}
