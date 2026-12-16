import styles from "./shared.module.css";

export default function SectionHead({ eyebrow, title, lead, light = false }) {
  return (
    <div className={`${styles.sectionHead} ${light ? styles.sectionHeadLight : ""}`}>
      {eyebrow && <div className={styles.eyebrow}>{eyebrow}</div>}
      <h2 className={styles.h2}>{title}</h2>
      {lead && <p className={styles.lead}>{lead}</p>}
    </div>
  );
}
