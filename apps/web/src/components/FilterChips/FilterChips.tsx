import styles from "./FilterChips.module.scss";

export interface FilterChipItem {
  id: string | null;
  label: string;
  badge?: number;
}

interface FilterChipsProps {
  items: FilterChipItem[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
}

export function FilterChips({ items, activeId, onSelect }: FilterChipsProps) {
  return (
    <div className={styles.filters}>
      {items.map((item) => (
        <button
          key={item.id ?? "__all__"}
          className={`${styles.chip} ${activeId === item.id ? styles.chipActive : ""}`}
          onClick={() => onSelect(item.id)}
        >
          {item.label}
          {item.badge != null && item.badge > 0 && (
            <span className={styles.badge}>{item.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}
