import type { CSSProperties } from "react";
import styles from "./Skeleton.module.scss";

interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: "sm" | "md" | "lg" | "full" | "circle";
  className?: string;
  style?: CSSProperties;
}

export function Skeleton({
  width,
  height,
  radius = "md",
  className,
  style,
}: SkeletonProps) {
  const classes = [styles.skeleton, styles[`radius_${radius}`], className]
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
