import { Skeleton } from "@/components/Skeleton/Skeleton";
import styles from "./VacancyCard.module.scss";

export function VacancyCardSkeleton() {
  return (
    <div className={styles.card} aria-hidden="true">
      <div className={styles.header}>
        <Skeleton width="55%" height={18} />
        <Skeleton width={72} height={22} radius="sm" />
      </div>
      <div>
        <Skeleton width="100%" height={12} style={{ marginBottom: 6 }} />
        <Skeleton width="90%" height={12} style={{ marginBottom: 6 }} />
        <Skeleton width="70%" height={12} />
      </div>
      <div className={styles.meta}>
        <Skeleton width={120} height={13} />
      </div>
    </div>
  );
}

export function VacancyListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <VacancyCardSkeleton key={i} />
      ))}
    </>
  );
}
