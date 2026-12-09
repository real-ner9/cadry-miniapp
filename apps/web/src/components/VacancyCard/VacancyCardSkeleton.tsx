import { Skeleton } from "@/components/Skeleton/Skeleton";
import styles from "./VacancyCard.module.scss";

/** The card's own outline while it loads; `author` adds the row the jobs feed shows above the title. */
export function VacancyCardSkeleton({ author = false }: { author?: boolean }) {
  return (
    <div className={`${styles.card} ${styles.skeletonCard}`} aria-hidden="true">
      {author && (
        <div className={styles.authorRow}>
          <Skeleton width={32} height={32} radius="circle" />
          <div className={styles.authorInfo}>
            <Skeleton width={120} height={13} radius="full" />
            <Skeleton width={84} height={11} radius="full" style={{ marginTop: 6 }} />
          </div>
        </div>
      )}
      <Skeleton width="62%" height={18} radius="full" />
      <Skeleton width={96} height={22} radius="sm" />
      <div>
        <Skeleton width="100%" height={12} radius="full" style={{ marginBottom: 8 }} />
        <Skeleton width="78%" height={12} radius="full" />
      </div>
      <Skeleton width={110} height={12} radius="full" />
    </div>
  );
}

/** A few cards that fade out down the list, so it reads as "more is coming", not as a wall of blocks. */
export function VacancyListSkeleton({ count = 3, author = false }: { count?: number; author?: boolean }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <VacancyCardSkeleton key={i} author={author} />
      ))}
    </>
  );
}
