import styles from "./shared.module.css";

export default function Chip({ children, tone = "neutral", mono = false }) {
  return (
    <span className={`${styles.chip} ${styles["chip_" + tone]} ${mono ? styles.chipMono : ""}`}>
      {children}
    </span>
  );
}
