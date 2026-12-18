"use client";

import { useEffect, useRef, useState } from "react";
import { FaCheck, FaCloudUploadAlt } from "react-icons/fa";
import PillButton from "../shared/PillButton";
import Chip from "../shared/Chip";
import { MOCK, mockDescribe, mockAgent } from "./mock";
import styles from "./demo.module.css";

const STAGES = [
  { id: "describe", name: "Describe the damage", sub: "Vision agent · Claude Sonnet" },
  { id: "agent", name: "Search policies & draft claim", sub: "Claims agent · Atlas Vector Search" },
  { id: "ready", name: "Claim ready for review", sub: "Saved in claims" },
];

function toList(rec) {
  if (Array.isArray(rec)) return rec;
  if (typeof rec === "string") return rec.split(/\n|•|- /).map((s) => s.trim()).filter(Boolean);
  return [];
}

export default function Demo({ onRun, onNavigate }) {
  const [samples, setSamples] = useState([]);
  const [selected, setSelected] = useState(null); // path of a sample image
  const [dropped, setDropped] = useState(null);
  const [preview, setPreview] = useState(null);
  const [phase, setPhase] = useState("idle"); // idle | describing | agent | done | error
  const [description, setDescription] = useState("");
  const [claim, setClaim] = useState(null);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const fileInput = useRef(null);
  const busy = phase === "describing" || phase === "agent";

  useEffect(() => {
    fetch("/api/getSampleImages")
      .then((r) => r.json())
      .then((d) => setSamples(d.images || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!busy) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(((Date.now() - start) / 1000)), 200);
    return () => clearInterval(t);
  }, [busy]);

  const reset = () => {
    setPhase("idle"); setDescription(""); setClaim(null); setError(""); setElapsed(0);
  };

  const pickFile = (file) => {
    if (!file || !file.type.startsWith("image/")) return;
    reset();
    setDropped(file);
    setSelected(null);
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target.result);
    reader.readAsDataURL(file);
  };

  const clearPhoto = () => {
    reset();
    setDropped(null);
    setSelected(null);
    setPreview(null);
    if (fileInput.current) fileInput.current.value = "";
  };

  const pickSample = (path) => {
    reset();
    setSelected(path);
    setDropped(null);
    setPreview(path);
  };

  const run = async () => {
    if (!dropped && !selected) return;
    reset();
    setPhase("describing");
    const filename = dropped?.name || selected?.split("/").pop() || "photo.jpg";
    let text = "";
    try {
      if (MOCK) {
        await mockDescribe((c) => { text += c; setDescription(text); });
      } else {
        const fd = new FormData();
        if (dropped) fd.append("file", dropped);
        else {
          const blob = await (await fetch(selected)).blob();
          fd.append("file", new File([blob], selected.split("/").pop() || "selectedImage.jpg", { type: blob.type }));
        }
        const res = await fetch("/api/image-descriptor", { method: "POST", body: fd });
        if (!res.ok || !res.body) throw new Error(`Image analysis failed (${res.status})`);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          text += dec.decode(value, { stream: true });
          setDescription(text);
        }
      }

      setPhase("agent");
      let result;
      if (MOCK) result = await mockAgent();
      else {
        const res = await fetch("/api/run-agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageDescription: text, imageFilename: filename }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || err.message || `Claims agent failed (${res.status})`);
        }
        result = await res.json();
      }
      setClaim(result);
      setPhase("done");
      onRun?.({ description: text, image: { filename, contentType: dropped?.type || "image/jpeg" }, claim: result, at: new Date().toISOString() });
    } catch (e) {
      console.error(e);
      setError(e.message || "Something went wrong");
      setPhase("error");
    }
  };

  const stageState = (id) => {
    const order = { describe: 0, agent: 1, ready: 2 };
    const cur = { idle: -1, describing: 0, agent: 1, done: 3, error: -1 }[phase];
    const me = order[id];
    if (phase === "error") return "idle";
    if (cur > me) return "done";
    if (cur === me) return "running";
    return "idle";
  };

  const steps = claim?.trace?.steps || [];
  const retrieval = claim?.trace?.retrieval;
  const recs = toList(claim?.recommendation);
  const handler = claim?.claim_handler || "Mark Scout";
  const claimId = claim?.claim?.claimId || claim?.claimId || null;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <h1 className={styles.title}>Claim in, decision-ready file out</h1>
        <p className={styles.sub}>Pick a photo of vehicle damage and watch the agents work. {MOCK && <Chip tone="amber">Mock mode: no backend calls</Chip>}</p>
      </div>

      {/* Process stepper */}
      <ol className={styles.process} aria-label="Claim progress">
        {STAGES.map((s, i) => {
          const st = stageState(s.id);
          return (
            <li key={s.id} className={`${styles.stage} ${styles["stage_" + st]}`}>
              <span className={styles.badge}>{st === "done" ? <FaCheck size={10} /> : i + 1}</span>
              <span className={styles.stageText}>
                <span className={styles.stageName}>{s.name}</span>
                <span className={styles.stageSub}>{s.sub}</span>
              </span>
              <span className={styles.stageState}>
                {st === "running" ? `Working · ${elapsed.toFixed(1)}s` : st === "done" ? "Done" : ""}
              </span>
              <span className={styles.track}>
                <span className={`${styles.fill} ${st === "done" ? styles.fillDone : ""} ${st === "running" ? styles.fillSweep : ""}`} />
              </span>
            </li>
          );
        })}
      </ol>

      <div className={styles.columns}>
        {/* Customer */}
        <section className={styles.panel}>
          <div className={styles.who}>
            <img src="/assets/eddie.png" alt="" className={styles.avatar} />
            <div>
              <div className={styles.name}>Luca Napoli</div>
              <div className={styles.role}>Leafy Insurance customer</div>
            </div>
            <Chip tone="green">Customer</Chip>
          </div>
          <h2 className={styles.h2}>Upload your claim</h2>

          <div
            className={styles.drop}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]); }}
            onClick={() => fileInput.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInput.current?.click(); }}
            aria-label="Choose or drop a damage photo"
          >
            {preview ? (
              <img src={preview} alt="Selected damage" className={styles.preview} />
            ) : (
              <div className={styles.dropHint}><FaCloudUploadAlt size={30} />Drag & drop a photo, or click to browse</div>
            )}
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => pickFile(e.target.files[0])} />
          </div>

          {samples.length > 0 && (
            <>
              <div className={styles.overline}>Or choose a sample</div>
              <div className={styles.samples}>
                {samples.map((img) => {
                  const p = `/sample_photos/${img}`;
                  return (
                    <button key={img} className={`${styles.sample} ${selected === p ? styles.sampleOn : ""}`} aria-pressed={selected === p} onClick={() => pickSample(p)}>
                      <img src={p} alt={img.replace(/[_.].*$/, "")} />
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className={styles.actions}>
            <PillButton onClick={run} disabled={busy || (!dropped && !selected)}>{busy ? "Working…" : phase === "done" ? "Run again" : "Submit claim"}</PillButton>
            <PillButton variant="secondary" onClick={clearPhoto} disabled={busy || !preview}>Clear photo</PillButton>
          </div>

          {phase === "error" && <div className={styles.errorBox}>{error}. Check that the backend is running, or start the frontend with NEXT_PUBLIC_DEMO_MOCK=1.</div>}
        </section>

        {/* Handler */}
        <section className={`${styles.panel} ${!claim ? styles.panelIdle : ""}`}>
          <div className={styles.who}>
            <img src="/assets/rob.png" alt="" className={styles.avatar} />
            <div>
              <div className={styles.name}>{handler}</div>
              <div className={styles.role}>Claims handler</div>
            </div>
            <Chip tone="orange">Human decision</Chip>
          </div>

          {!claim && (description || phase === "describing" || phase === "agent") ? (
            <div className={styles.liveDesc}>
              <div className={styles.overline}>AI-generated description {busy && <span className={styles.live}>· live</span>}</div>
              <p className={styles.desc}>{description || "Looking at the photo…"}</p>
              {phase === "agent" && <p className={styles.emptyHint}>Now searching policy documents and drafting the claim…</p>}
            </div>
          ) : !claim ? (
            <div className={styles.empty}>
              <p>The prepared claim appears here once the agents finish.</p>
              <p className={styles.emptyHint}>Nothing is typed by hand: the summary and next steps come from the photo and your policy documents.</p>
            </div>
          ) : (
            <div className={styles.claim}>
              <div className={styles.successBanner} role="status">
                <span className={styles.successIcon} aria-hidden="true">✓</span>
                <div>
                  <strong>Your claim has been submitted{claimId ? <> (<span className={styles.claimId}>{claimId}</span>)</> : null}.</strong>
                  <p>It has been recorded and {handler} will review it shortly. You don't need to do anything else.</p>
                </div>
              </div>
              {description && (
                <details className={styles.descDetails}>
                  <summary>AI-generated description (from the photo)</summary>
                  <p className={styles.desc}>{description}</p>
                </details>
              )}
              <div className={styles.meta}>
                <div><span>Date created</span>{new Date(claim.date || Date.now()).toLocaleDateString()}</div>
                <div><span>Submitted by</span>{claim.customerName || "Luca Napoli"}</div>
                <div><span>Status</span><Chip tone="amber">In progress</Chip></div>
              </div>

              <h3 className={styles.h3}>Accident summary</h3>
              <p className={styles.body}>{claim.description}</p>

              <h3 className={styles.h3}>Recommended next steps</h3>
              <ol className={styles.recs}>
                {recs.length ? recs.map((r, i) => <li key={i}>{r}</li>) : <li>No recommendations available.</li>}
              </ol>

              <div className={styles.why}>
                <div className={styles.overline}>How the agent got here</div>
                {retrieval ? (
                  <>
                    <p className={styles.whyLine}>
                      Atlas Vector Search matched the description to this guidance
                      {typeof retrieval.score === "number" && <> (similarity <strong>{retrieval.score.toFixed(3)}</strong>)</>}:
                    </p>
                    <blockquote className={styles.quote}>{String(retrieval.text).slice(0, 320)}{String(retrieval.text).length > 320 ? "…" : ""}</blockquote>
                  </>
                ) : (
                  <p className={styles.whyLine}>The agent searched policy documents by meaning and saved this claim to MongoDB.</p>
                )}
                <div className={styles.whyRow}>
                  {steps.length > 0 && <Chip tone="purple">{steps.filter((s) => s.kind === "tool_call").length} tool calls</Chip>}
                  {claim.trace?.total_ms && <Chip tone="neutral">{(claim.trace.total_ms / 1000).toFixed(1)}s agent time</Chip>}
                  <PillButton variant="ghost" onClick={() => onNavigate("data")}>See the database view →</PillButton>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
