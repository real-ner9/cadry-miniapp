import type { CSSProperties } from "react";
import styles from "./Skeleton.module.scss";

interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: "sm" | "md" | "lg" | "full" | "circle";
  className?: string;
  style?: CSSProperties;
}

// CSS module class names are camelCase only here, so the radius is mapped, not built from the prop
const RADIUS = { sm: "radiusSm", md: "radiusMd", lg: "radiusLg", full: "radiusFull", circle: "radiusCircle" } as const;

export function Skeleton({
  width,
  height,
  radius = "md",
  className,
  style,
}: SkeletonProps) {
  const classes = [styles.skeleton, styles[RADIUS[radius]], className]
    .filter(Boolean)
    .join(" ");
  return (
    <span
      className={classes}
      style={{ width, height, ...style }}
      aria-hidden="true"
    />
  );
}
