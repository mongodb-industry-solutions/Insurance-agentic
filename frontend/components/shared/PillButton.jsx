import styles from "./shared.module.css";

// variant: primary | secondary | ghost | white
export default function PillButton({ variant = "primary", children, className = "", ...rest }) {
  return (
    <button type="button" className={`${styles.pill} ${styles[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}
