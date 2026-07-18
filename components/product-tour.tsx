"use client";

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useModalA11y } from "@/lib/use-modal-a11y";

export interface TourStep {
  id: string;
  /** Value of the target element's data-tour attribute, or "" to center the card with no spotlight. */
  target: string;
  title: string;
  body: string;
  placement?: "top" | "bottom" | "left" | "right";
}

interface ProductTourProps {
  steps: TourStep[];
  stepIndex: number;
  active: boolean;
  onStepChange: (index: number) => void;
  onClose: () => void;
}

const MARGIN = 14;
const SPOTLIGHT_PAD = 8;

function measureTarget(target: string): DOMRect | null {
  if (!target) return null;
  const el = document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
  return el ? el.getBoundingClientRect() : null;
}

function sameRect(a: DOMRect | null, b: DOMRect | null) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * A spotlight product tour: the page dims except for a cutout around the
 * current target, and an annotated card explains what it is / what to click.
 * Underlying UI is intentionally inert while active — navigation happens
 * through the tour controls so the highlighted step never drifts out of sync
 * with the live dashboard state driving it.
 */
export function ProductTour({ steps, stepIndex, active, onStepChange, onClose }: ProductTourProps) {
  const step = steps[stepIndex];
  const cardRef = useModalA11y<HTMLDivElement>(active, onClose);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardPos, setCardPos] = useState({ top: 0, left: 0, ready: false });

  const goNext = useCallback(() => {
    if (stepIndex >= steps.length - 1) onClose();
    else onStepChange(stepIndex + 1);
  }, [stepIndex, steps.length, onStepChange, onClose]);

  const goBack = useCallback(() => {
    if (stepIndex > 0) onStepChange(stepIndex - 1);
  }, [stepIndex, onStepChange]);

  // Re-measure every frame while the tour is open. Dashboard panels animate,
  // resize, and swap views under the tour, so a one-shot measurement would
  // drift out of alignment almost immediately.
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      const next = step ? measureTarget(step.target) : null;
      setRect(prev => (sameRect(prev, next) ? prev : next));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, step]);

  useEffect(() => {
    if (!active || !step?.target) return;
    document
      .querySelector(`[data-tour="${step.target}"]`)
      ?.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [active, step, stepIndex]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!active || !card) return;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    if (!rect) {
      setCardPos({ top: vh / 2 - ch / 2, left: vw / 2 - cw / 2, ready: true });
      return;
    }

    const preferred = step?.placement ?? "bottom";
    const order = ([preferred, "bottom", "right", "top", "left"] as const).filter(
      (value, index, all) => all.indexOf(value) === index
    );
    let top = rect.bottom + MARGIN;
    let left = rect.left + rect.width / 2 - cw / 2;
    for (const placement of order) {
      if (placement === "bottom" && rect.bottom + MARGIN + ch <= vh) {
        top = rect.bottom + MARGIN;
        left = rect.left + rect.width / 2 - cw / 2;
        break;
      }
      if (placement === "top" && rect.top - MARGIN - ch >= 0) {
        top = rect.top - MARGIN - ch;
        left = rect.left + rect.width / 2 - cw / 2;
        break;
      }
      if (placement === "right" && rect.right + MARGIN + cw <= vw) {
        top = rect.top + rect.height / 2 - ch / 2;
        left = rect.right + MARGIN;
        break;
      }
      if (placement === "left" && rect.left - MARGIN - cw >= 0) {
        top = rect.top + rect.height / 2 - ch / 2;
        left = rect.left - MARGIN - cw;
        break;
      }
    }
    left = Math.min(Math.max(MARGIN, left), vw - cw - MARGIN);
    top = Math.min(Math.max(MARGIN, top), vh - ch - MARGIN);
    setCardPos({ top, left, ready: true });
  }, [active, rect, step, stepIndex]);

  useEffect(() => {
    if (!active) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight" || event.key === "Enter") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goBack();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, goNext, goBack, onClose]);

  if (!active || !step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  return (
    <div className="tour-layer" role="dialog" aria-modal="true" aria-label={`Guided tour — step ${stepIndex + 1} of ${steps.length}: ${step.title}`}>
      <div className={rect ? "tour-scrim" : "tour-scrim dimmed"} />
      {rect && (
        <div
          className="tour-spotlight"
          style={{
            top: rect.top - SPOTLIGHT_PAD,
            left: rect.left - SPOTLIGHT_PAD,
            width: rect.width + SPOTLIGHT_PAD * 2,
            height: rect.height + SPOTLIGHT_PAD * 2
          }}
        />
      )}
      <div ref={cardRef} className="tour-card" style={{ top: cardPos.top, left: cardPos.left, opacity: cardPos.ready ? 1 : 0 }}>
        <header>
          <span className="tour-step-count">Step {stepIndex + 1} of {steps.length}</span>
          <button type="button" onClick={onClose} aria-label="Close tour"><X size={14} /></button>
        </header>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="tour-track"><i style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} /></div>
        <footer>
          <button type="button" className="tour-skip" onClick={onClose}>Skip tour</button>
          <div className="tour-nav">
            <button type="button" onClick={goBack} disabled={isFirst}><ArrowLeft size={13} />Back</button>
            <button type="button" className="tour-next" onClick={goNext}>
              {isLast ? "Finish" : "Next"}{!isLast && <ArrowRight size={13} />}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
