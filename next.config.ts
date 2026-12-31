import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "pdfjs-dist"],
  poweredByHeader: false,
};
export default config;
