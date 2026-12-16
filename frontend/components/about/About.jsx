"use client";

import Reveal from "../shared/Reveal";
import SectionHead from "../shared/SectionHead";
import PillButton from "../shared/PillButton";
import StatCard from "../shared/StatCard";
import ArchitectureDiagram from "./ArchitectureDiagram";
import Walkthrough from "./Walkthrough";
import FeatureExplorer from "./FeatureExplorer";
import { PROBLEMS, STACK } from "./aboutData";
import styles from "./About.module.css";

export default function About({ onNavigate }) {
  return (
    <div className={styles.page}>
      {/* HERO */}
      <section className={styles.hero}>
        <div className={styles.container}>
          <Reveal>
            <div className={styles.eyebrow}>Agentic AI · Insurance · MongoDB Atlas</div>
            <h1 className={styles.h1}>From a photo of the damage to a claim a handler can act on</h1>
            <p className={styles.heroLead}>
              An AI agent describes the accident, finds the policy guidance that applies using Atlas Vector Search,
              and writes a structured claim, all on one data platform.
            </p>
            <div className={styles.ctaRow}>
              <PillButton onClick={() => onNavigate("demo")}>Try the demo →</PillButton>
              <PillButton variant="secondary" onClick={() => onNavigate("data")}>See what happens in the database</PillButton>
            </div>
          </Reveal>
          <div className={styles.statsGrid}>
            <Reveal delay={0}><StatCard value="1" label="platform for claims, policies, vectors and agent state" /></Reveal>
            <Reveal delay={80}><StatCard value="1024" label="dimensions per policy embedding, stored beside the text" /></Reveal>
            <Reveal delay={160}><StatCard value="3" label="collections power the whole workflow" /></Reveal>
            <Reveal delay={240}><StatCard value="0" label="separate vector databases or sync jobs" /></Reveal>
          </div>
        </div>
      </section>

      {/* PROBLEM */}
      <section className={styles.section}>
        <div className={styles.container}>
          <SectionHead eyebrow="The problem" title="Claims intake is slow, manual and fragmented" lead="The information exists, but it is trapped in photos, PDFs and disconnected systems." />
          <div className={styles.threeGrid}>
            {PROBLEMS.map((p, i) => (
              <Reveal key={p.title} delay={i * 100}>
                <div className={styles.problemCard}>
                  <h3>{p.title}</h3>
                  <p>{p.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ARCHITECTURE */}
      <section className={`${styles.section} ${styles.tinted}`}>
        <div className={styles.container}>
          <SectionHead eyebrow="Architecture" title="Every component, and where MongoDB sits" lead="Select a component to see its role and the data it exchanges." />
          <Reveal><ArchitectureDiagram /></Reveal>
        </div>
      </section>

      {/* WALKTHROUGH */}
      <section className={styles.section}>
        <div className={styles.container}>
          <SectionHead eyebrow="How it works" title="One claim, six steps" />
          <Reveal><Walkthrough /></Reveal>
          <div className={styles.legend} style={{ marginTop: 16 }}>
            <span><i style={{ background: "#e3fcf7", borderColor: "#00684a" }} />Customer</span>
            <span><i style={{ background: "#efe9ff", borderColor: "#7c4dff" }} />AI agent</span>
            <span><i style={{ background: "#fff0e0", borderColor: "#d9650a" }} />Human decision</span>
          </div>
        </div>
      </section>

      {/* WHY MONGODB */}
      <section className={`${styles.section} ${styles.dark}`}>
        <div className={styles.container}>
          <SectionHead light eyebrow="Why MongoDB" title="Where MongoDB shines in agentic AI" lead="Four capabilities this demo depends on." />
          <Reveal><FeatureExplorer /></Reveal>
        </div>
      </section>

      {/* DATA MODEL */}
      <section className={styles.section}>
        <div className={styles.container}>
          <SectionHead eyebrow="Data model" title="Knowledge and claims, one query away" lead="Policies and claims live in one database, so the agent never leaves the platform." />
          <Reveal>
            <div className={styles.modelGrid}>
              <div className={`${styles.modelCard} ${styles.modelGreen}`}>
                <h3>Knowledge</h3>
                <p className={styles.who}>Read by the claims agent</p>
                <div className={styles.chips}><span className={styles.monoChip}>policy_documents</span><span className={styles.monoChip}>historical_claims</span></div>
                <p className={styles.modelNote}>Policy wording and past claims, each with its embedding in the same document, indexed for vector search.</p>
              </div>
              <div className={styles.bridge} aria-hidden="true">
                <div className={styles.bridgeLine} />
                <span className={styles.bridgeLabel}>$vectorSearch</span>
              </div>
              <div className={`${styles.modelCard} ${styles.modelPurple}`}>
                <h3>Claims</h3>
                <p className={styles.who}>Created by the agent, read by the handler</p>
                <div className={styles.chips}>
                  <span className={`${styles.monoChip} ${styles.monoHot}`}>claims</span>
                  <span className={styles.monoChip}>image_claim_description</span>
                </div>
                <p className={styles.modelNote}>The claim case the handler opens, plus the agent&apos;s assessment of the photo.</p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* STACK + CTA */}
      <section className={`${styles.section} ${styles.tinted}`}>
        <div className={styles.container}>
          <SectionHead eyebrow="Tech stack" title="Built with" />
          <div className={styles.stack}>
            {STACK.map((s) => <span key={s} className={styles.stackChip}>{s}</span>)}
          </div>
          <Reveal>
            <div className={styles.cta}>
              <h3>See it run, then look inside the database</h3>
              <PillButton variant="white" onClick={() => onNavigate("demo")}>Open the demo →</PillButton>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
