"use client";

import { useEffect } from "react";

// Catches errors thrown by the root layout itself, where app/error.tsx cannot
// reach. It must render a full document since it replaces the root layout.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("MOSAIC root layout error:", error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: 24,
            textAlign: "center",
            fontFamily: "system-ui, -apple-system, sans-serif",
            background: "#f5f6f8",
            color: "#182338"
          }}
        >
          <div style={{ maxWidth: 440 }}>
            <p style={{ margin: "0 0 8px", fontSize: 11, fontWeight: 650, letterSpacing: "0.08em", textTransform: "uppercase", color: "#8792a3" }}>
              Critical error
            </p>
            <h1 style={{ margin: "0 0 10px", fontSize: 24 }}>MOSAIC failed to load.</h1>
            <p style={{ margin: "0 0 22px", color: "#5b6678", lineHeight: 1.55 }}>
              The application hit an unrecoverable error while rendering. Reloading usually resolves this.
            </p>
            <button
              onClick={reset}
              style={{ minHeight: 40, padding: "0 18px", border: 0, borderRadius: 6, background: "#2b5fc4", color: "#fff", fontSize: 13.5, fontWeight: 620, cursor: "pointer" }}
            >
              Reload MOSAIC
            </button>
            {error.digest && <p style={{ marginTop: 18, color: "#8792a3", fontSize: 11, wordBreak: "break-all" }}>Reference: {error.digest}</p>}
          </div>
        </main>
      </body>
    </html>
  );
}
