import { forwardRef, type ReactNode, type InputHTMLAttributes } from "react";
import styles from "./Input.module.scss";

type InputSize = "default" | "sm";

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  error?: string;
  icon?: ReactNode;
  rightSlot?: ReactNode;
  size?: InputSize;
  className?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, icon, rightSlot, size = "default", className, ...rest },
  ref,
) {
  const sizeClass = size === "sm" ? styles.sm : "";
  return (
    <div className={[styles.wrapper, className].filter(Boolean).join(" ")}>
      {label && <label className={styles.label}>{label}</label>}
      <div className={`${styles.inputWrapper} ${sizeClass}`}>
        {icon && <div className={styles.icon}>{icon}</div>}
        <input
          ref={ref}
          className={[
            styles.input,
            icon ? styles.hasIcon : "",
            rightSlot ? styles.hasRight : "",
            error ? styles.error : "",
          ]
            .filter(Boolean)
            .join(" ")}
          {...rest}
        />
        {rightSlot && <div className={styles.rightSlot}>{rightSlot}</div>}
      </div>
      {error && <span className={styles.errorMessage}>{error}</span>}
    </div>
  );
});
