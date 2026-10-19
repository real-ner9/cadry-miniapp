import styles from "./Avatar.module.scss";

interface AvatarProps {
  src?: string | null;
  name?: string | null;
  size?: "sm" | "md" | "lg";
  onClick?: () => void;
  className?: string;
}

export function Avatar({
  src,
  name,
  size = "md",
  onClick,
  className,
}: AvatarProps) {
  const sizeClass = styles[size];
  const clickableClass = onClick ? styles.clickable : "";
  const combinedClassName = [styles.avatar, sizeClass, clickableClass, className]
    .filter(Boolean)
    .join(" ");

  return (
    <img
      src={src || "/assets/avatar.svg"}
      alt={name || "User avatar"}
      className={combinedClassName}
      onClick={onClick}
    />
  );
}
