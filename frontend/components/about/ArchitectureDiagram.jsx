"use client";

import { useState } from "react";
import { NODES, EDGES } from "./aboutData";
import styles from "./About.module.css";

export default function ArchitectureDiagram() {
  const [active, setActive] = useState("claims");
  const node = NODES[active];
  const activeEdges = new Set(node.edges);

  return (
    <div className={styles.diagramGrid}>
      <div className={styles.card}>
        <svg viewBox="0 0 900 440" className={styles.svg} role="group" aria-label="Solution architecture">
          <rect x="438" y="8" width="239" height="424" rx="18" className={styles.atlasOutline} />
          <text x="557" y="30" textAnchor="middle" className={styles.atlasLabel}>MongoDB Atlas · insurance_claims</text>

          {Object.entries(EDGES).map(([id, d]) => (
            <path key={id} d={d} className={`${styles.edge} ${activeEdges.has(id) ? styles.edgeOn : ""}`} />
          ))}

          {Object.entries(NODES).map(([id, n]) => {
            const on = id === active;
            return (
              <g
                key={id}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${n.title}: ${n.sub}`}
                className={`${styles.node} ${styles["node_" + n.kind]} ${on ? styles.nodeOn : ""}`}
                onMouseEnter={() => setActive(id)}
                onFocus={() => setActive(id)}
                onClick={() => setActive(id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive(id); }
                }}
              >
                <rect x={n.x} y={n.y} width={n.w} height={n.h} rx={n.kind === "db" ? 14 : 12} />
                <text x={n.x + n.w / 2} y={n.y + n.h / 2 - 3} textAnchor="middle" className={styles.nodeTitle}>{n.title}</text>
                <text x={n.x + n.w / 2} y={n.y + n.h / 2 + 17} textAnchor="middle" className={styles.nodeSub}>{n.sub}</text>
              </g>
            );
          })}
        </svg>
        <p className={styles.hint}>Hover or select a component to see its role.</p>
        <div className={styles.legend}>
          <span><i style={{ background: "#e3fcf7", borderColor: "#00684a" }} />App & agents</span>
          <span><i style={{ background: "#001e2b", borderColor: "#001e2b" }} />Database</span>
          <span><i style={{ background: "#fff7e6", borderColor: "#d9a000" }} />Shared claim record</span>
          <span><i style={{ background: "#fff0e0", borderColor: "#d9650a" }} />Human decision</span>
        </div>
      </div>

      <div className={styles.card}>
        <div key={active} className={styles.swap}>
          <span className={`${styles.kindTag} ${styles["tag_" + node.kind]}`}>
            {{ app: "App", agent: "AI agent", db: "Database", trace: "Shared record", human: "Human" }[node.kind]}
          </span>
          <h3 className={styles.detailTitle}>{node.detail.heading}</h3>
          <p className={styles.detailBody}>{node.detail.body}</p>
        </div>
      </div>
    </div>
  );
}
