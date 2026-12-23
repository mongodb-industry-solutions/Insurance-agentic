import JsonViewer from "./JsonViewer";
import { CATS } from "./steps";
import styles from "./dataLayer.module.css";

const KIND = { tool_call: "Tool call", tool_result: "Tool result", llm: "Model" };

export default function LiveRun({ run, onNavigate }) {
  if (!run) {
    return (
      <div className={styles.tabBody}>
        <div className={styles.panelNote}>
          No run yet. Submit a claim in the <button className={styles.linkBtn} onClick={() => onNavigate("demo")}>Claim view</button> and its real agent trace appears here.
        </div>
      </div>
    );
  }
  const { claim, description, image } = run;
  const trace = claim?.trace;
  const { trace: _t, ...claimDoc } = claim || {};  // assessment + the full claim
  const retrieval = trace?.retrieval;
  const knowledge = CATS.knowledge;

  return (
    <div className={styles.tabBody}>
      <h2 className={styles.intro}>Latest run</h2>
      <p className={styles.introSub}>
        What the agents actually did for the most recent claim{trace?.mock ? " (mock data: backend not called)" : ""}. Started {new Date(run.at).toLocaleTimeString()}.
      </p>

      <div className={styles.liveGrid}>
        <div className={styles.liveCol}>
          <section className={styles.card}>
            <div className={styles.overline}>1 · Vision agent output</div>
            {image?.filename && <div className={styles.dbNote}>Photo: <span className={styles.mono}>{image.filename}</span> · kept on the claim as <span className={styles.mono}>images[0]</span></div>}
            <p className={styles.liveText}>{description || "(empty)"}</p>
          </section>

          <section className={styles.card}>
            <div className={styles.overline}>2 · Vector search result</div>
            {retrieval ? (
              <>
                <div className={styles.liveScore} style={{ background: knowledge.tint, color: knowledge.color }}>
                  similarity score <strong>{Number(retrieval.score).toFixed(4)}</strong> · k = {retrieval.k ?? 1}
                </div>
                <p className={styles.liveText}>{retrieval.text}</p>
              </>
            ) : (
              <div className={styles.panelNote}>No retrieval data in the trace. Update the backend to the version that returns <code>trace</code>.</div>
            )}
          </section>

          <section className={styles.card}>
            <div className={styles.overline}>3 · Agent timeline{trace?.total_ms ? ` · ${(trace.total_ms / 1000).toFixed(1)}s` : ""}</div>
            {trace?.steps?.length ? (
              <ol className={styles.timeline}>
                {trace.steps.map((s, i) => (
                  <li key={i} className={styles.timelineItem}>
                    <span className={styles.tlTime}>{(s.at_ms / 1000).toFixed(2)}s</span>
                    <span className={`${styles.tlKind} ${styles["tl_" + s.kind]}`}>{KIND[s.kind] || s.kind}</span>
                    <span className={styles.mono}>{s.name || ""}</span>
                    {(s.args || s.content) && (
                      <span className={styles.tlDetail}>
                        {s.args ? JSON.stringify(s.args).slice(0, 140) : String(s.content).slice(0, 140)}
                      </span>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <div className={styles.panelNote}>No steps recorded.</div>
            )}
          </section>
        </div>

        <section className={styles.card}>
          <div className={styles.overline}>4 · Assessment stored in image_claim_description (claim under <span className={styles.mono}>claim</span>)</div>
          <JsonViewer value={claimDoc} highlight={["recommendation"]} tint={CATS.claim.tintStrong} />
        </section>
      </div>
    </div>
  );
}
