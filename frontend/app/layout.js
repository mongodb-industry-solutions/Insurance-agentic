import { PT_Serif, Inter, Source_Code_Pro } from "next/font/google";
import "./globals.css";

const ptSerif = PT_Serif({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-pt-serif",
  display: "swap",
});
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const sourceCode = Source_Code_Pro({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--font-source-code",
  display: "swap",
});

export const metadata = {
  title: "Visual Claim Agent | AI claims agent on MongoDB Atlas",
  description:
    "An agentic claims assistant: image understanding, Atlas Vector Search over policies and a persisted claim record, all on one platform.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${ptSerif.variable} ${inter.variable} ${sourceCode.variable}`}>
      <body>{children}</body>
    </html>
  );
}
