import { CATS, COLLECTIONS, DB } from "./steps";
import styles from "./dataLayer.module.css";

function Arrow({ dir, active, label }) {
  const horiz = dir === "right" || dir === "left";
  return (
    <div className={`${styles.arrowWrap} ${horiz ? styles.arrowH : styles.arrowV} ${active ? styles.arrowOn : ""}`}>
      {label && <span className={styles.arrowLabel}>{label}</span>}
      {horiz ? (
        <div className={`${styles.hLine} ${dir === "left" ? styles.hLineLeft : ""}`}>
          <span className={styles.hShaft} />
          <svg viewBox="0 0 12 14" width="12" height="14" className={styles.hHead} aria-hidden="true">
            <polygon points={dir === "right" ? "0,0 12,7 0,14" : "12,0 0,7 12,14"} />
          </svg>
        </div>
      ) : (
        <svg viewBox="0 0 24 56" className={styles.arrowSvgV} aria-hidden="true">
          <line x1="12" y1="2" x2="12" y2="44" /><polygon points="5,42 12,54 19,42" />
        </svg>
      )}
    </div>
  );
}

function Block({ id, title, sub, touches }) {
  const on = touches.blocks.includes(id);
  return (
    <div className={`${styles.block} ${on ? styles.blockOn : ""}`}>
      <div className={styles.blockTitle}>{title}</div>
      <div className={styles.blockSub}>{sub}</div>
    </div>
  );
}

export default function DataDiagram({ step }) {
  const t = step.touches;
  const arrowOn = (a) => t.arrows.includes(a);
  return (
    <div className={styles.card}>
      <div className={styles.diagramScroll}>
        <div className={styles.diagram}>
          <div style={{ gridArea: "c" }}><Block id="customer" title="Customer app" sub="Next.js" touches={t} /></div>
          <div style={{ gridArea: "a1" }}><Arrow dir="right" active={arrowOn("a1")} label={t.labels.a1 || "photo"} /></div>
          <div style={{ gridArea: "v" }}><Block id="vision" title="Vision agent" sub="Claude Sonnet · Bedrock" touches={t} /></div>
          <div style={{ gridArea: "a2" }}><Arrow dir="right" active={arrowOn("a2")} label={t.labels.a2 || "description"} /></div>
          <div style={{ gridArea: "g" }}><Block id="claims" title="Claims agent" sub="LangGraph · Claude" touches={t} /></div>
          <div style={{ gridArea: "a3" }}><Arrow dir="down" active={arrowOn("a3")} label={t.labels.a3 || "reads / writes"} /></div>
          <div style={{ gridArea: "h" }}><Block id="handler" title="Claims handler" sub="reviews & decides" touches={t} /></div>
          <div style={{ gridArea: "a4" }}><Arrow dir="left" active={arrowOn("a4")} label={t.labels.a4 || "reads claim"} /></div>
          <div style={{ gridArea: "db" }}>
            <div className={`${styles.block} ${styles.dbBlock}`}>
              <div className={styles.dbHead}>
                <span className={styles.mono}><strong>MongoDB Atlas</strong></span>
                <span className={styles.dbNote}>{DB}</span>
              </div>
              {COLLECTIONS.map((c) => {
                const lit = t.collections.includes(c.id);
                return (
                  <div key={c.id} className={`${styles.dbRow} ${lit ? styles.dbRowOn : ""}`}>
                    <span className={styles.dbName}>
                      <i className={styles.swatch} style={{ background: CATS[c.cat].color }} />
                      <span className={styles.mono}>{c.name}</span>
                    </span>
                    <span className={styles.dbType}>{CATS[c.cat].label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className={styles.legendRow}>
        {Object.entries(CATS).map(([k, c]) => (
          <span key={k}><i className={styles.swatch} style={{ background: c.color }} />{c.label}</span>
        ))}
        <span className={styles.legendNote}>Green marks what this step touches.</span>
      </div>
    </div>
  );
}
