"use client";

import { FaCar, FaInfoCircle, FaDatabase } from "react-icons/fa";
import styles from "./sideNav.module.css";

const ITEMS = [
  { id: "demo", label: "Claim view", Icon: FaCar },
  { id: "about", label: "About this demo", Icon: FaInfoCircle },
  { id: "data", label: "Behind the scenes", Icon: FaDatabase },
];

export default function SideNav({ view, onChange }) {
  return (
    <nav className={styles.rail} aria-label="Main views">
      {ITEMS.map(({ id, label, Icon }) => {
        const active = view === id;
        return (
          <button
            key={id}
            type="button"
            className={`${styles.item} ${active ? styles.active : ""}`}
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(id)}
          >
            <span className={styles.icon}><Icon size={18} /></span>
            <span className={styles.label}>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
