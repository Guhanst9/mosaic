# Gemini prompt — Slide 7: System Architecture

Paste the block below into Gemini (image generation). Aspect ratio 16:9, target ~1280x720 for direct drop-in.

---

Generate a clean, technical system-architecture diagram for a software product, in a flat vector infographic style — no photorealism, no 3D, no drop shadows, no gradients other than subtle flat fills. 16:9 landscape composition, plenty of breathing room, nothing bleeding off the edges.

**Palette (use exactly):**
- Background: off-white/light gray, hex #f5f6f8
- Primary ink / box borders / text: deep navy, hex #182338
- Accent (primary flow arrows, default box borders): blue, hex #2b5fc4
- Gold/amber (use ONLY for two specific boxes noted below): hex #a26312
- Card fill: white #ffffff with a thin 1.5px navy-tinted border, very subtle flat shadow (no glow, no neon)

**Typography:** geometric sans-serif headers (Space Grotesk-like — bold, slightly rounded geometric letterforms), regular sans-serif body labels (Inter-like). All text must be short, legible, and rendered as clean typeset labels, not hand-lettered.

**Layout — six connected boxes in a left-to-right data-flow diagram:**

1. **FRONTEND** (top-left) — label "Next.js frontend". Sub-label: "/report intake · operator dashboard". Standard blue-bordered box.
2. **BACKEND** (center-left, below/right of Frontend) — label "Backend API routes". Sub-label: "Submission handling · orchestration". Standard blue-bordered box.
3. **AI** (top-center-right) — label "AI extraction". Sub-label, exact text: "OpenAI Responses API structured extraction + gpt-4o-mini-transcribe for audio". Standard blue-bordered box. Do NOT include the word "Whisper" anywhere in this diagram.
4. **FUSION ENGINE** (center, visually the largest and most prominent box) — this box gets a **gold/amber border** (#a26312), thicker than the others, to signal it's the core differentiator. Label: "Fusion Engine". Sub-label, exact text: "0–100 match score · geography + semantics + recency + landmark". Include three small tick-mark annotations inside or beneath this box, styled like a horizontal scale/gauge from 0 to 100:
   - "< 62 → new incident"
   - "62–82 → flagged for review"
   - "≥ 82 → auto-fused"
5. **STORAGE** (bottom-center-left) — label "Storage". Sub-label: "Supabase / SQLite". Standard blue-bordered box.
6. **MESSAGING** (bottom-center) — label "Messaging". Sub-label: "Twilio SMS/MMS + voice". Standard blue-bordered box.
7. **SEARCH** (bottom-right) — this box ALSO gets the gold/amber border like Fusion Engine (it's a rubric bonus feature). Label: "Search". Sub-label: "Typesense".

**Arrows / flow:**
- Solid navy arrows connecting: Frontend → Backend → AI → Fusion Engine → (branches to) Storage, Messaging, and Search.
- One additional dashed/distinct arrow entering the Fusion Engine box from the left or top, separate from the main pipeline, labeled: "External feeds (USGS / NASA EONET / NWS)" — with a small caption beneath it reading exactly: "enters the same fusion engine as a witness report."

**Header text at the top of the composition** (small eyebrow label, not a huge title): "ARCHITECTURE" in uppercase letter-spaced navy text, with a smaller row beneath listing the six category names as plain text tags: "FRONTEND · BACKEND · FUSION ENGINE · AI · STORAGE · MESSAGING · SEARCH".

**Do not include:** any UI screenshots, browser chrome, isometric 3D boxes, neon glow effects, dark backgrounds, or invented technology names not listed above (e.g. do not add Kubernetes, Docker, Redis, Kafka, etc. — this system does not use them).

**Overall tone:** boardroom-clean technical diagram for a hackathon judge audience — precise, confident, no clutter, matches a navy/blue/gold enterprise dashboard aesthetic.

---

## After generating

1. Save the output as `pitch-deck/slides/slide-07-architecture.png` (or re-export at 1280×720 if Gemini returns a different size).
2. If the gold border, threshold ticks, or the `gpt-4o-mini-transcribe` label don't render legibly as text, regenerate with the same prompt plus: "render all text labels as crisp, legible typeset text — this is a technical diagram, not decorative art."
3. Drop the image into an `<img>` in a `slide-07-architecture.html` wrapper (same 1280×720 slide frame/kicker/index chrome as the other 9 slides) so it matches the deck visually, or embed directly in your slide tool of choice.
