"use client";

import { useState } from "react";
import { FEATURES } from "./aboutData";
import styles from "./About.module.css";

export default function FeatureExplorer() {
  const [active, setActive] = useState(FEATURES[0].id);
  const f = FEATURES.find((x) => x.id === active);
  const Big = f.Icon;
  return (
    <div className={styles.featureGrid}>
      <div role="tablist" aria-orientation="vertical" className={styles.featureTabs}>
        {FEATURES.map(({ id, Icon, title, summary }) => (
          <button
            key={id}
            role="tab"
            aria-selected={id === active}
            className={`${styles.featureTab} ${id === active ? styles.featureTabOn : ""}`}
            onClick={() => setActive(id)}
            onMouseEnter={() => setActive(id)}
          >
            <span className={styles.featureIcon}><Icon size={18} /></span>
            <span>
              <span className={styles.featureTitle}>{title}</span>
              <span className={styles.featureSummary}>{summary}</span>
            </span>
          </button>
        ))}
      </div>
      <div className={styles.featurePanel}>
        <Big className={styles.bigGlyph} aria-hidden="true" />
        <div key={active} className={styles.swap}>
          <h3 className={styles.featureHeading}>{f.heading}</h3>
          <p className={styles.featureBody}>{f.body}</p>
          <div className={styles.demoRow}>
            <span className={styles.demoLabel}>In this demo</span>
            <code className={styles.demoCode}>{f.demo}</code>
          </div>
        </div>
      </div>
    </div>
  );
}
