"use client";

import { useEffect, useState } from "react";
import AppHeader from "./appHeader/AppHeader";
import SideNav from "./appHeader/SideNav";
import styles from "./appShell.module.css";
import About from "./about/About";
import Demo from "./demo/Demo";
import DataLayer from "./dataLayer/DataLayer";

const VIEWS = ["about", "demo", "data"];

// All three views stay mounted (hidden when inactive) so a demo run is never lost when switching.
export default function AppShell() {
  const [view, setView] = useState("demo");
  const [lastRun, setLastRun] = useState(null);

  useEffect(() => {
    const h = window.location.hash.replace("#", "");
    if (VIEWS.includes(h)) setView(h);
  }, []);

  const go = (v) => {
    setView(v);
    window.history.replaceState(null, "", `#${v}`);
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <AppHeader />
      <div className={styles.shell}>
        <SideNav view={view} onChange={go} />
        <main className={styles.main}>
        <div hidden={view !== "about"}><About onNavigate={go} /></div>
        <div hidden={view !== "demo"}><Demo onRun={setLastRun} onNavigate={go} /></div>
        <div hidden={view !== "data"}><DataLayer lastRun={lastRun} onNavigate={go} /></div>
        </main>
      </div>
    </>
  );
}
