"use client";

import { useEffect, useRef } from "react";
import JsonViewer from "./JsonViewer";
import { CATS, DB } from "./steps";
import styles from "./dataLayer.module.css";

export default function DocDialog({ card, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    const opener = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [onClose]);

  const cat = CATS[card.cat];
  return (
    <div className={styles.veil} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={card.title}>
        <div className={styles.dialogHead}>
          <div>
            <h3 className={styles.dialogTitle}>{card.title}</h3>
            <div className={styles.dialogMeta}>
              <span className={styles.chipCat} style={{ background: cat.tint, color: cat.color }}>{cat.label}</span>
              <span className={styles.mono}>{DB}.{card.collection}</span>
              <span className={styles.dbNote}>Illustrative document</span>
            </div>
          </div>
          <button ref={closeRef} className={styles.closeBtn} onClick={onClose} aria-label="Close">×</button>
        </div>
        <JsonViewer value={card.example} highlight={card.highlight} tint={cat.tintStrong} large />
      </div>
    </div>
  );
}
