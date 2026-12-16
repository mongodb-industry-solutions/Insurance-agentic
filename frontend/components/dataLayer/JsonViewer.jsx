import styles from "./dataLayer.module.css";

const strip = (l) => l.trim().replace(/,$/, "");
const isBracket = (l) => /^[\[\]{}],?$/.test(l.trim());

function renderValue(v) {
  const t = v.trim();
  const comma = t.endsWith(",") ? "," : "";
  const core = comma ? t.slice(0, -1) : t;
  let cls = styles.jPunct;
  if (core.startsWith('"')) cls = styles.jStr;
  else if (/^-?\d/.test(core)) cls = styles.jNum;
  else if (/^(true|false|null)$/.test(core)) cls = styles.jLit;
  return (
    <>
      <span className={cls}>{core}</span>
      {comma && <span className={styles.jPunct}>,</span>}
    </>
  );
}

function renderLine(line) {
  const t = line.trim();
  const m = t.match(/^("(?:[^"\\]|\\.)*")(:\s?)(.*)$/);
  if (m) {
    return (
      <>
        <span className={styles.jKey}>{m[1]}</span>
        <span className={styles.jPunct}>{m[2]}</span>
        {m[3] && renderValue(m[3])}
      </>
    );
  }
  return renderValue(t);
}

// value: the object to show. before: if given (even null), lines not present before are marked "+".
// highlight: keys whose lines get tinted with `tint`.
export default function JsonViewer({ value, before, highlight = [], tint = "#C0FAE6", large = false }) {
  const lines = JSON.stringify(value, null, 2).split("\n");
  const diff = before !== undefined;
  const beforeSet = new Set(before == null ? [] : JSON.stringify(before, null, 2).split("\n").map(strip));

  return (
    <pre className={`${styles.json} ${large ? styles.jsonLarge : ""}`}>
      {lines.map((line, i) => {
        const indent = line.length - line.trimStart().length;
        const added = diff && !isBracket(line) && !beforeSet.has(strip(line));
        const hot = highlight.some((k) => line.trim().startsWith(`"${k}":`));
        const bg = added ? "#C0FAE6" : hot ? tint : undefined;
        return (
          <div key={i} className={styles.jLine} style={bg ? { background: bg } : undefined}>
            {diff && <span className={styles.jGutter}>{added ? "+" : ""}</span>}
            <span style={{ paddingLeft: (indent / 2) * 16 }}>{renderLine(line)}</span>
          </div>
        );
      })}
    </pre>
  );
}
