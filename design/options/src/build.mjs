// Joins core.js, base.css and one option into a self-contained HTML file. Run: node design/options/src/build.mjs
import { readFileSync as r, writeFileSync as w } from "node:fs";
const d = new URL(".", import.meta.url), rd = f => r(new URL(f, d), "utf8");
// B2 has its own copy of the core. A, B and C are frozen: pass "all" to rebuild them too.
const list = [["b3-workbench", "Workbench, third version", "core3.js"], ["b2-workbench", "Workbench, second version", "core2.js"], ...(process.argv[2] === "all" ? [["a-monthly-letter", "Monthly Letter"], ["b-workbench", "Workbench"], ["c-interchange", "Interchange"]] : [])];
// B3 carries its font inside the file (open licence), so it needs no network.
const face = (n, f) => `@font-face{font-family:"${n} Variable";font-weight:100 900;src:url(data:font/woff2;base64,${r(new URL(`../../../node_modules/@fontsource-variable/${f}/files/${f}-latin-wght-normal.woff2`, d)).toString("base64")}) format("woff2")}`;
const fonts = f => f === "b3-workbench" ? [["Figtree", "figtree"]].map(a => face(...a)).join("\n") + "\n" : "";
for (const [f, t, core = "core.js"] of list)
  w(new URL(`../${f}.html`, d), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Trackspend mockup: ${t}</title>\n<link rel="icon" href="data:,">\n<style>\n${fonts(f)}${rd("base.css")}\n${rd(f + ".css")}</style>\n</head>\n<body>\n<div id="app"></div>\n${core !== "core.js" ? '<dialog id="flow"></dialog>\n' : ""}<dialog id="drawer" aria-label="Transactions"></dialog>\n<div id="tip" role="tooltip"></div>\n<div id="toast" role="status"></div>\n<script>\n${rd(core)}\n${f === "b3-workbench" ? rd("b3-dropdown.js") : ""}${rd(f + ".js")}</script>\n</body>\n</html>\n`);
