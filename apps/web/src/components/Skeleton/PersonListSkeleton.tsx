import { Skeleton } from "./Skeleton";
import styles from "./PersonListSkeleton.module.scss";

const NAME_WIDTHS = [132, 108, 150, 120, 140];
const TITLE_WIDTHS = [196, 168, 210, 150, 184];

/**
 * A list of people while it loads: the rows' own outline (avatar, name, title),
 * fading out down the list. For favourites, people search, applicants, requests.
 */
export function PersonListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div className={styles.list} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={styles.row}>
          <Skeleton width={40} height={40} radius="circle" className={styles.avatar} />
          <div className={styles.lines}>
            <Skeleton width={NAME_WIDTHS[i % NAME_WIDTHS.length]} height={14} radius="full" />
            <Skeleton width={TITLE_WIDTHS[i % TITLE_WIDTHS.length]} height={12} radius="full" />
          </div>
        </div>
      ))}
    </div>
  );
}
