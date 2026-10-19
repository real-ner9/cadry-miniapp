import styles from "./Logo.module.scss";

interface LogoProps {
  size?: "sm" | "md" | "lg";
}

export function Logo({ size = "md" }: LogoProps) {
  return (
    <img
      src="/brand/brand-full.svg"
      alt="Cadry"
      className={`${styles.logo} ${styles[size]}`}
    />
  );
}
