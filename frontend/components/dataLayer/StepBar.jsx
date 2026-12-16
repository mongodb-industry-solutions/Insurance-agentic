import { STEPS } from "./steps";
import styles from "./dataLayer.module.css";

export default function StepBar({ tl, hold }) {
  const n = STEPS.length;
  const { index, playing } = tl;
  const onKey = (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); tl.next(); }
    if (e.key === "ArrowLeft") { e.preventDefault(); tl.prev(); }
  };
  return (
    <div className={`${styles.card} ${styles.stepCard}`} onKeyDown={onKey}>
      <div className={styles.stepTitleBlock}>
        <div className={styles.overline}>Step {index + 1} of {n}</div>
        <div className={styles.stepTitle}>{STEPS[index].name}</div>
      </div>

      <div className={styles.circles} role="tablist" aria-label="Steps">
        <div className={styles.trackWrap} aria-hidden="true">
          <div className={styles.trackBase} />
          <div className={styles.trackDone} style={{ width: `${(index / (n - 1)) * 100}%` }} />
          {playing && index < n - 1 && (
            <div
              key={index}
              className={styles.trackNext}
              style={{ left: `${(index / (n - 1)) * 100}%`, width: `${100 / (n - 1)}%`, animationDuration: `${hold}ms` }}
            />
          )}
        </div>
        {STEPS.map((s, i) => (
          <button
            key={s.id}
            role="tab"
            aria-selected={i === index}
            aria-current={i === index ? "step" : undefined}
            aria-label={`Step ${i + 1}: ${s.name}`}
            title={s.name}
            className={`${styles.circle} ${i < index ? styles.circleDone : ""} ${i === index ? styles.circleActive : ""}`}
            onClick={() => tl.jump(i)}
          >
            {i + 1}
          </button>
        ))}
      </div>

      <div className={styles.stepBtns}>
        <button className={styles.btn} onClick={tl.prev} disabled={index === 0}>Back</button>
        <button className={`${styles.btn} ${styles.btnPrimary}`} onClick={tl.togglePlay}>
          {playing ? "Pause" : index >= n - 1 ? "Replay" : "Play"}
        </button>
        <button className={styles.btn} onClick={tl.next} disabled={index >= n - 1}>Next</button>
      </div>
    </div>
  );
}
