"use client";

import { useState } from "react";
import JsonViewer from "./JsonViewer";
import DocDialog from "./DocDialog";
import { CATS, MODEL_CARDS } from "./steps";
import styles from "./dataLayer.module.css";

export default function ModelTab() {
  const [open, setOpen] = useState(null);
  return (
    <div className={styles.tabBody}>
      <h2 className={styles.intro}>One cluster, seven collections</h2>
      <p className={styles.introSub}>
        Customers, policies, knowledge and claims are plain documents in the same database, behind one driver. Hover a document to open it.
      </p>
      <div className={styles.modelGrid}>
        {MODEL_CARDS.map((c) => {
          const cat = CATS[c.cat];
          return (
            <article key={c.title} className={`${styles.card} ${styles.modelCard}`}>
              <span className={styles.chipCat} style={{ background: cat.tint, color: cat.color, alignSelf: "flex-start" }}>{cat.label}</span>
              <h3 className={styles.modelHeading}>{c.heading}</h3>
              <p className={styles.modelBody}>{c.body}</p>
              <div className={styles.monoList}>{c.collections.join(" · ")}</div>
              <button className={styles.preview} onClick={() => setOpen(c)} aria-label={`Open example ${c.title} document`}>
                <div className={styles.previewInner}>
                  <JsonViewer value={c.example} highlight={c.highlight} tint={cat.tintStrong} />
                </div>
                <span className={styles.previewLabel}>Click to view full document</span>
              </button>
            </article>
          );
        })}
      </div>
      {open && <DocDialog card={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
