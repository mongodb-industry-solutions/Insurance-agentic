import styles from "./appHeader.module.css";

export default function AppHeader() {
  return (
    <header className={styles.header}>
      <div className={styles.brand}>
        <img src="/assets/logo_white.png" alt="" className={styles.logo} width="48" height="48" />
        <span className={styles.wordmark}>Visual Claim Agent</span>
      </div>
      <span className={styles.tagline}>AI claims agent on MongoDB Atlas</span>
    </header>
  );
}
