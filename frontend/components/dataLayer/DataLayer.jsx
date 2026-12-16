"use client";

import { useState } from "react";
import StepBar from "./StepBar";
import DataDiagram from "./DataDiagram";
import JsonViewer from "./JsonViewer";
import ModelTab from "./ModelTab";
import LiveRun from "./LiveRun";
import { STEPS, CATS, COLLECTIONS, DB } from "./steps";
import { useBlurSwap, useDataLayerTimeline } from "./hooks";
import styles from "./dataLayer.module.css";

const HOLD = 4000;

function DetailCard({ step }) {
  const [docIdx, setDocIdx] = useState(0);
  const [side, setSide] = useState("after");
  const doc = step.documents[Math.min(docIdx, step.documents.length - 1)];
  const cat = CATS[doc.cat];
  const hasBefore = doc.before !== undefined;
  const showing = hasBefore && side === "before" ? doc.before : doc.after;
  const touched = COLLECTIONS.filter((c) => step.touches.collections.includes(c.id));

  return (
    <div className={`${styles.card} ${styles.detailCard}`}>
      <div className={styles.detailLeft}>
        <h2 className={styles.detailTitle}>{step.title}</h2>
        {step.body.map((p, i) => <p key={i} className={styles.detailP}>{p}</p>)}

        <div className={styles.overline}>Collection touched in this step</div>
        {touched.length ? (
          <ul className={styles.touched}>
            {touched.map((c) => (
              <li key={c.id}>
                <i className={styles.swatch} style={{ background: CATS[c.cat].color }} />
                <span className={styles.mono}>{c.name}</span>
                <span className={styles.dbNote}>{CATS[c.cat].label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.detailMuted}>None. This step happens in flight, before anything is stored.</p>
        )}

        <div className={styles.overline}>Operation</div>
        <pre className={styles.op}>{step.operation}</pre>
      </div>

      <div className={styles.detailRight}>
        <div className={styles.docHead}>
          <div>
            <span className={`${styles.mono} ${styles.docName}`}>{doc.collection}</span>
            {doc.collection.startsWith("(") ? null : <span className={styles.dbNote}> · {DB}</span>}
          </div>
          {hasBefore && (
            <div className={styles.seg2} role="group" aria-label="Before or after">
              {["before", "after"].map((s) => (
                <button key={s} className={side === s ? styles.seg2On : ""} aria-pressed={side === s} onClick={() => setSide(s)}>
                  {s === "before" ? "Before" : "After"}
                </button>
              ))}
            </div>
          )}
        </div>

        {step.documents.length > 1 && (
          <div className={styles.docTabs}>
            {step.documents.map((d, i) => (
              <button key={d.id} className={i === docIdx ? styles.docTabOn : ""} onClick={() => setDocIdx(i)}>{d.label}</button>
            ))}
          </div>
        )}

        {showing === null ? (
          <div className={styles.panelNote}>Nothing here yet: this document is created in this step.</div>
        ) : Array.isArray(showing) && showing.length === 0 ? (
          <div className={styles.panelNote}>The collection is empty after this step.</div>
        ) : (
          <JsonViewer
            value={showing}
            before={hasBefore && side === "after" ? doc.before : undefined}
            highlight={doc.highlight}
            tint={cat.tintStrong}
          />
        )}
        <div className={styles.caption}>
          <span className={styles.chipCat} style={{ background: cat.tint, color: cat.color }}>{cat.label}</span>
          <span>{hasBefore && side === "after" ? "Lines marked + are new or changed in this step. " : ""}{doc.caption}</span>
        </div>
      </div>
    </div>
  );
}

export default function DataLayer({ lastRun, onNavigate }) {
  const [mode, setMode] = useState("guided"); // guided | live
  const [tab, setTab] = useState("walk");
  const tl = useDataLayerTimeline(STEPS.length, HOLD);
  const [shownIdx, phase] = useBlurSwap(tl.index);
  const step = STEPS[tl.index];

  return (
    <div className={styles.root}>
      <div className={styles.content}>
        <div className={styles.pageHead}>
          <div>
            <h1 className={styles.h1}>Behind the scenes</h1>
            <p className={styles.sub}>See exactly what happens in MongoDB Atlas while the agents process a claim.</p>
          </div>
          <div className={styles.seg} role="group" aria-label="Mode">
            <button className={mode === "guided" ? styles.segOn : ""} aria-pressed={mode === "guided"} onClick={() => setMode("guided")}>Guided</button>
            <button className={mode === "live" ? styles.segOn : ""} aria-pressed={mode === "live"} onClick={() => setMode("live")}>Live run</button>
          </div>
        </div>

        {mode === "guided" ? (
          <>
            <div className={styles.tabs} role="tablist">
              {[["walk", "Walkthrough"], ["model", "Data model"]].map(([id, label]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? styles.tabOn : ""} onClick={() => setTab(id)}>{label}</button>
              ))}
            </div>
            {tab === "walk" ? (
              <>
                <StepBar tl={tl} hold={HOLD} />
                <DataDiagram step={step} />
                <div key={shownIdx} className={phase === "out" ? styles.swapOut : styles.swapIn}>
                  <DetailCard step={STEPS[shownIdx]} />
                </div>
              </>
            ) : (
              <ModelTab />
            )}
          </>
        ) : (
          <LiveRun run={lastRun} onNavigate={onNavigate} />
        )}
      </div>
    </div>
  );
}
