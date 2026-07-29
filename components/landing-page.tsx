"use client";

import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Clock3,
  GitMerge,
  MapPin,
  Menu,
  MessageSquareText,
  Mic,
  Radio,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Users,
  X
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

function MosaicLogo() {
  return <span className="landing-logo-mark" aria-hidden><i /><i /><i /><i /></span>;
}

const evidence = [
  { time: "08:01", source: "Voice call", icon: Mic, text: "Water is above the porch near Cedar Bridge." },
  { time: "08:03", source: "Photo", icon: Camera, text: "Image confirms a stranded family on the roof." },
  { time: "08:06", source: "Text message", icon: MessageSquareText, text: "Eight to twelve people need evacuation." }
];

const capabilities = [
  {
    title: "Keep every report in one queue",
    copy: "Texts, photos, voice notes, transcripts, and field notes arrive together. Operators can open the original report at any time.",
    icon: Radio,
    detail: "Text · voice · photo · transcript"
  },
  {
    title: "Group reports about the same incident",
    copy: "MOSAIC compares location, time, landmarks, and content. It merges strong matches and sends uncertain ones to review.",
    icon: GitMerge,
    detail: "Place · time · landmarks · meaning"
  },
  {
    title: "Prepare a response for review",
    copy: "The playbook sets the resource quantities. MOSAIC checks what is available before an operator approves the plan.",
    icon: ShieldCheck,
    detail: "Playbook rules · inventory · approval"
  }
];

const reportGuidance = [
  { label: "Precise location", icon: MapPin },
  { label: "Visible hazards", icon: TriangleAlert },
  { label: "People affected", icon: Users },
  { label: "Photo or voice note", icon: Camera }
];

const workflow = [
  ["A report comes in", "People can submit a text, recording, photo, transcript, or field note."],
  ["MOSAIC pulls out the facts", "The report becomes editable fields for location, incident type, victims, hazards, and access problems."],
  ["Related reports are grouped", "MOSAIC explains the match and keeps conflicting details visible."],
  ["An operator decides what happens next", "The action card uses playbook rules and current inventory. An operator can edit or reject it."]
] as const;

type LandingTab = "overview" | "capabilities" | "workflow" | "report";

const landingTabs: Array<{ id: LandingTab; label: string; href: string }> = [
  { id: "overview", label: "Home", href: "#overview" },
  { id: "capabilities", label: "What it does", href: "#capabilities" },
  { id: "workflow", label: "How it works", href: "#workflow" },
  { id: "report", label: "Report safely", href: "#report-guidance" }
];

const reveal = {
  initial: { opacity: 0, y: 22 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: "-80px" },
  transition: { duration: 0.55, ease: [0.22, 0.08, 0.16, 1] as const }
};

export function LandingPage() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  const [activeTab, setActiveTab] = useState<LandingTab>("overview");
  const reducedMotion = useReducedMotion();
  const navigationTarget = useRef<LandingTab | null>(null);
  const navigationTimer = useRef<number | null>(null);
  const scrollFrame = useRef<number | null>(null);
  const activeTabRef = useRef<LandingTab>("overview");
  const scrolledRef = useRef(false);
  const heroRef = useRef<HTMLElement>(null);
  const [heroInView, setHeroInView] = useState(true);

  function setCurrentTab(nextTab: LandingTab) {
    if (activeTabRef.current === nextTab) return;
    activeTabRef.current = nextTab;
    setActiveTab(nextTab);
  }

  function setNavigationScrolled(nextScrolled: boolean) {
    if (scrolledRef.current === nextScrolled) return;
    scrolledRef.current = nextScrolled;
    setScrolled(nextScrolled);
  }

  useEffect(() => {
    const updateActiveTab = () => {
      // Keep Overview active until the next section reaches the fixed navigation,
      // rather than switching while that section is still far down the viewport.
      const marker = window.scrollY + 86;
      let nextTab: LandingTab = "overview";
      for (const tab of landingTabs.slice(1)) {
        const section = document.getElementById(tab.id === "report" ? "report-guidance" : tab.id);
        if (section && marker >= section.offsetTop) nextTab = tab.id;
      }
      // The final section can be shorter than the viewport, so its heading may
      // never reach the nav. At the end of the document it is still the active section.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) nextTab = "report";
      setCurrentTab(nextTab);
    };

    const updateFromScroll = () => {
      scrollFrame.current = null;
      setNavigationScrolled(window.scrollY > 12);
      if (!navigationTarget.current) updateActiveTab();
    };
    const onScroll = () => {
      if (scrollFrame.current !== null) return;
      scrollFrame.current = window.requestAnimationFrame(updateFromScroll);
    };
    const onScrollEnd = () => {
      navigationTarget.current = null;
      if (navigationTimer.current) window.clearTimeout(navigationTimer.current);
      if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = null;
      setNavigationScrolled(window.scrollY > 12);
      updateActiveTab();
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", onScrollEnd);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", onScrollEnd);
      if (navigationTimer.current) window.clearTimeout(navigationTimer.current);
      if (scrollFrame.current !== null) window.cancelAnimationFrame(scrollFrame.current);
    };
  }, []);

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setHeroInView(entry.isIntersecting), { threshold: 0.08 });
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("denied")) {
      setDenied(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  function navigateToTab(event: React.MouseEvent<HTMLAnchorElement>, tab: LandingTab) {
    event.preventDefault();
    setOpen(false);
    setCurrentTab(tab);
    navigationTarget.current = tab;
    if (navigationTimer.current) window.clearTimeout(navigationTimer.current);
    window.history.replaceState(null, "", landingTabs.find(item => item.id === tab)?.href || "#overview");
    const target = document.getElementById(tab === "report" ? "report-guidance" : tab);
    target?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    navigationTimer.current = window.setTimeout(() => {
      navigationTarget.current = null;
      window.dispatchEvent(new Event("scrollend"));
    }, reducedMotion ? 0 : 1600);
  }

  return (
    <MotionConfig reducedMotion="user">
      <main className="landing">
        <div className="landing-atmosphere" aria-hidden />

        <nav className={scrolled ? "landing-nav scrolled" : "landing-nav"}>
          <Link href="/" className="landing-brand"><MosaicLogo /><b>MOSAIC</b></Link>
          <div className="landing-links">
            {landingTabs.map(tab => (
              <a
                key={tab.id}
                href={tab.href}
                className={activeTab === tab.id ? "active" : ""}
                onClick={event => navigateToTab(event, tab.id)}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <motion.span
                    layoutId="landing-tab-indicator"
                    className="landing-tab-indicator"
                    transition={{ type: "spring", damping: 22, stiffness: 200 }}
                  />
                )}
              </a>
            ))}
          </div>
          <Link className="launch-link" href="/login">Command center <ArrowUpRight size={15} /></Link>
          <button className="landing-menu" onClick={() => setOpen(value => !value)} aria-label="Toggle menu" aria-expanded={open}>
            {open ? <X /> : <Menu />}
          </button>
          {open && (
            <div className="mobile-landing-links">
              {landingTabs.map(tab => <a key={tab.id} href={tab.href} className={activeTab === tab.id ? "active" : ""} onClick={event => navigateToTab(event, tab.id)}>{tab.label}</a>)}
              <Link href="/login">Command center</Link>
            </div>
          )}
        </nav>

        {denied && (
          <div className="denied-banner" role="status">
            <ShieldAlert size={15} />
            Your account does not have command-center access. An administrator can grant it.
            <button onClick={() => setDenied(false)} aria-label="Dismiss"><X size={14} /></button>
          </div>
        )}

        <section ref={heroRef} id="overview" className="landing-hero">
          <motion.div
            className="hero-copy"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 0.08, 0.16, 1] }}
          >
            <p className="hero-kicker">For teams sorting incoming emergency reports</p>
            <h1>From reports to response.</h1>
            <p className="hero-lede">
              MOSAIC groups texts, photos, voice notes, and field updates that describe the same emergency.
              Operators review the evidence and approve the response plan.
            </p>
            <div className="hero-actions">
              <Link href="/login">Open Command Center <ArrowRight size={17} /></Link>
              <Link href="/report">Report an emergency</Link>
            </div>
            <p className="hero-campus-route"><Link href="/report/seattleu">Seattle U campus reporting</Link><span>Seattle University pilot workspace</span></p>
            <div className="hero-proof">
              <span><Check />Keeps every original report</span>
              <span><Check />Operators approve each response</span>
            </div>
          </motion.div>

          <div className="hero-stage">
            <SignalFire reducedMotion={!!reducedMotion || !heroInView} />
            <IncidentAssembly reducedMotion={!!reducedMotion} />
          </div>
        </section>

        <motion.section
          className="operations-ribbon"
          aria-label="MOSAIC operating model"
          initial={{ opacity: 0, y: 12 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-40px" }}
          transition={{ duration: 0.42, ease: [0.22, 0.08, 0.16, 1] }}
        >
          <div><Radio /><span><small>Step 1</small><b>Receive public reports</b></span></div>
          <i aria-hidden />
          <div><GitMerge /><span><small>Step 2</small><b>Resolve one incident</b></span></div>
          <i aria-hidden />
          <div><ShieldCheck /><span><small>Step 3</small><b>Approve the response</b></span></div>
        </motion.section>

        <section id="capabilities" className="landing-section">
          <motion.header className="section-intro" {...reveal}>
            <p>What MOSAIC does</p>
            <h2>See what happened and why reports were grouped.</h2>
          </motion.header>
          <div className="capability-list">
            {capabilities.map(({ title, copy, icon: Icon, detail }, index) => (
              <motion.article
                key={title}
                {...reveal}
                whileHover={reducedMotion ? undefined : { y: -4 }}
                transition={{ type: "spring", duration: 0.3, bounce: 0, delay: index * 0.06 }}
              >
                <span className="capability-glyph"><Icon /></span>
                <h3>{title}</h3>
                <p>{copy}</p>
                <small>{detail}</small>
              </motion.article>
            ))}
          </div>

          <section className="decision-proof">
            <motion.div className="decision-proof-copy" {...reveal}>
              <span>What operators see</span>
              <h2>See why reports were grouped.</h2>
              <p>
                The incident record lists the matches and conflicts. It also shows the playbook rule
                behind each resource request.
              </p>
              <Link href="/login">Open an incident record <ArrowRight size={16} /></Link>
            </motion.div>

            <motion.div
              className="decision-record"
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-90px" }}
              transition={{ duration: 0.52, ease: [0.22, 0.08, 0.16, 1] }}
            >
              <header>
                <span><i />Incident formation</span>
                <b>MOSAIC-107</b>
              </header>
              <div className="decision-record-body">
                <section className="formation-reasons">
                  <small>INCIDENT FORMATION</small>
                  <p><Users /><span><b>4 independent reports</b><em>Voice, photo, SMS, field note</em></span></p>
                  <p><MapPin /><span><b>Same landmark</b><em>Cedar Bridge · North District</em></span></p>
                  <p><Clock3 /><span><b>Within 11 minutes</b><em>08:01 to 08:12</em></span></p>
                  <p className="record-warning"><TriangleAlert /><span><b>Victim counts conflict</b><em>Reported range: 8 to 12 people</em></span></p>
                </section>
                <div className="decision-bridge" aria-hidden>
                  <motion.i
                    initial={{ scaleY: 0 }}
                    whileInView={{ scaleY: 1 }}
                    viewport={{ once: true, margin: "-100px" }}
                    transition={{ duration: 0.72, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  />
                  <GitMerge />
                </div>
                <section className="response-reason">
                  <small>ACTION CARD</small>
                  <h3>Roof rescue · High priority</h3>
                  <ul>
                    <li><Check />2 rescue boats</li>
                    <li><Check />1 EMS team</li>
                    <li>Helicopter not currently required</li>
                  </ul>
                  <p><ShieldCheck />Flood response playbook §2.1</p>
                </section>
              </div>
            </motion.div>
          </section>
        </section>

        <section id="workflow" className="workflow-section">
          <motion.div className="workflow-copy" {...reveal}>
            <p>How it works</p>
            <h2>Track each report through the command center.</h2>
            <p>
              Public reports, items waiting for review, and incidents stay in separate queues.
              Operators can inspect every suggestion before they act.
            </p>
            <Link href="/login">Open the command center <ArrowRight size={16} /></Link>
          </motion.div>
          <div className="workflow-track">
            <motion.i
              className="workflow-progress"
              initial={{ scaleY: 0 }}
              whileInView={{ scaleY: 1 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
            />
            <ol className="workflow-list">
              {workflow.map(([title, copy], index) => (
                <motion.li key={title} {...reveal} transition={{ ...reveal.transition, delay: index * 0.06 }}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <div><b>{title}</b><p>{copy}</p></div>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        <section id="report-guidance" className="report-guidance">
          <div>
            <p>Report safely</p>
            <h2>Call 911 for immediate help. Send MOSAIC the details responders may need.</h2>
          </div>
          <div className="report-guidance-copy">
            <p>MOSAIC helps a command center compare reports about the same event.</p>
            <p>If someone needs help now, call 911 first. Use MOSAIC only when it is safe to share the location, hazards, people affected, and supporting media.</p>
            <div className="report-guidance-list">
              {reportGuidance.map(({ label, icon: Icon }) => <span key={label}><Icon />{label}</span>)}
            </div>
            <Link href="/report">Start a report <ArrowRight size={16} /></Link>
          </div>
        </section>

        <footer className="landing-footer">
          <Link href="/" className="landing-brand"><MosaicLogo /><b>MOSAIC</b></Link>
          <Link href="/report">Report an emergency <ArrowRight size={15} /></Link>
        </footer>
      </main>
    </MotionConfig>
  );
}

/**
 * A signal fire made from operational data: three heat contours converge on the
 * incident record while embers rise as tiny telemetry packets. It is decorative,
 * composited, and fully disabled for people who prefer reduced motion.
 */
function SignalFire({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <div className={reducedMotion ? "signal-fire still" : "signal-fire"} aria-hidden="true">
      <div className="fire-orbit fire-orbit-one" />
      <div className="fire-orbit fire-orbit-two" />
      <svg className="fire-contours" viewBox="0 0 600 540" preserveAspectRatio="none">
        <motion.path
          d="M46 454C122 387 93 303 184 253C248 218 251 124 300 62C337 126 342 198 407 243C504 311 460 393 556 454"
          initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: reducedMotion ? 0 : 2.2, delay: 0.15, ease: [0.22, 0.08, 0.16, 1] }}
        />
        <motion.path
          d="M104 462C171 407 148 336 224 293C273 265 279 197 301 146C328 198 333 252 385 287C465 341 425 410 497 462"
          initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 0.75 }}
          transition={{ duration: reducedMotion ? 0 : 1.9, delay: 0.5, ease: [0.22, 0.08, 0.16, 1] }}
        />
        <motion.path
          d="M166 470C217 430 205 380 252 348C287 324 291 281 303 244C320 282 323 321 358 347C410 386 391 431 438 470"
          initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 0.55 }}
          transition={{ duration: reducedMotion ? 0 : 1.6, delay: 0.82, ease: [0.22, 0.08, 0.16, 1] }}
        />
      </svg>
    </div>
  );
}

/**
 * Signature moment: three raw reports assemble into a single confirmed incident,
 * mirroring exactly what the product does with real evidence.
 */
function IncidentAssembly({ reducedMotion }: { reducedMotion: boolean }) {
  const [fused, setFused] = useState(reducedMotion);

  useEffect(() => {
    if (reducedMotion) return;
    const timer = setTimeout(() => setFused(true), 2350);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  return (
    <motion.div
      className="incident-preview"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.15, ease: [0.22, 0.08, 0.16, 1] }}
    >
      <header>
        <div><i className={fused ? "confirmed" : ""} />{fused ? "Incident confirmed" : "Incident forming"}</div>
        <span>{evidence.length} reports</span>
      </header>

      <div className="preview-timeline">
        {evidence.map(({ time, source, icon: Icon, text }, index) => (
          <motion.article
            key={time}
            initial={{ opacity: 0, x: -14 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.45, delay: 0.55 + index * 0.55, ease: [0.22, 0.08, 0.16, 1] }}
          >
            <time>{time}</time>
            <span className="preview-source"><Icon /></span>
            <div><small>{source}</small><p>{text}</p></div>
          </motion.article>
        ))}
        <span className="fuse-rail" aria-hidden><motion.i initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 1.8, delay: 0.7, ease: "easeInOut" }} /></span>
      </div>

      <motion.section
        className={fused ? "preview-incident fused" : "preview-incident"}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: fused ? 1 : 0.35, y: fused ? 0 : 12 }}
        transition={{ duration: 0.5, ease: [0.22, 0.08, 0.16, 1] }}
      >
        <div className="preview-place">
          <MapPin />
          <span><small>Cedar Bridge · North District</small><b>Roof rescue</b></span>
        </div>
        <div className="preview-verdict">
          <span className="preview-priority">High priority</span>
          <span className="preview-plan">2 rescue boats · 1 EMS team</span>
        </div>
      </motion.section>
    </motion.div>
  );
}
