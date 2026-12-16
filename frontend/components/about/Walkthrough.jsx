"use client";

import { useEffect, useState } from "react";
import { STAGES } from "./aboutData";
import PillButton from "../shared/PillButton";
import styles from "./About.module.css";

export default function Walkthrough() {
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % STAGES.length), 3200);
    return () => clearInterval(t);
  }, [playing]);

  const stage = STAGES[idx];
  return (
    <div className={`${styles.card} ${styles.flowCard}`}>
      <div className={styles.stepper} role="tablist" aria-label="Claim stages">
        {STAGES.map((s, i) => {
          const state = i === idx ? "active" : i < idx ? "done" : "";
          return (
            <button
              key={s.name}
              role="tab"
              aria-selected={i === idx}
              className={`${styles.step} ${styles["actor_" + s.actor]} ${state ? styles["step_" + state] : ""}`}
              onClick={() => { setIdx(i); setPlaying(false); }}
            >
              <span className={styles.stepNum}>{i + 1}</span>
              <span className={styles.stepName}>{s.name}</span>
            </button>
          );
        })}
      </div>
      <div className={styles.flowBody}>
        <span className={`${styles.actorPill} ${styles["pill_" + stage.actor]}`}>{stage.actorLabel}</span>
        <p key={idx} className={`${styles.flowText} ${styles.swap}`}>{stage.text}</p>
      </div>
      <div className={styles.flowFooter}>
        <span>Click any step to explore it at your own pace.</span>
        <PillButton variant="ghost" onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</PillButton>
      </div>
    </div>
  );
}
