import React, {useEffect, useLayoutEffect, useRef, useState, KeyboardEvent as ReactKeyboardEvent} from 'react';
import {Buttonsimple} from '@momentum-design/components/dist/react';

let previewSequence = 0;

/**
 * Owns the presentational interaction state for the granular agent state widget: open/closed panel,
 * which view is showing, the hover/focus preview, Escape handling, and collision-aware positioning.
 * All SDK/store business logic lives in the widget's `useGranularAgentState` hook; this keeps it out
 * of the component body so the `.tsx` only renders.
 */
export const useGranularAgentStatePanel = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isPillFocused, setIsPillFocused] = useState(false);
  // Escape dismisses the hover/focus preview; a new hover or focus interaction shows it again.
  const [isPreviewDismissed, setIsPreviewDismissed] = useState(false);
  const [view, setView] = useState<'menu' | 'manage'>('menu');
  // The panel left-aligns by default; in a narrow host docked near the viewport's right edge that
  // would push its 22rem minimum width offscreen, so flip to right-aligned when it fits better.
  const [alignPanelRight, setAlignPanelRight] = useState(false);
  // The hover/focus preview has the same risk: at 26.25rem it can run past the viewport's right
  // edge in a narrow right-docked host, hiding its right-aligned timers. Flip it the same way.
  const [alignPreviewRight, setAlignPreviewRight] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLUListElement>(null);
  const pillRef = useRef<React.ElementRef<typeof Buttonsimple>>(null);
  // Closing the panel refocuses the pill; that programmatic focus must not reopen the hover preview.
  const closingRef = useRef(false);

  // Buttonsimple exposes a focus event (onPillFocus) but no blur event, so hide the preview when
  // focus leaves the pill by listening for focusout, which crosses the web component's shadow
  // boundary (composed + bubbling) unlike a plain blur.
  useEffect(() => {
    const pill = pillRef.current;
    if (!pill) return undefined;
    const handleFocusOut = () => setIsPillFocused(false);
    pill.addEventListener('focusout', handleFocusOut);
    return () => pill.removeEventListener('focusout', handleFocusOut);
  }, []);

  const previewIdRef = useRef<string | undefined>(undefined);
  if (!previewIdRef.current) {
    previewSequence += 1;
    previewIdRef.current = `granular-state-preview-${previewSequence}`;
  }
  const previewId = previewIdRef.current;

  const close = (restoreFocus = false) => {
    setIsOpen(false);
    setView('menu');
    // Keep the preview hidden after closing; it reopens only on a fresh hover or keyboard focus.
    setIsPreviewDismissed(true);
    if (restoreFocus) {
      closingRef.current = true;
      pillRef.current?.focus();
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !event.composedPath().includes(containerRef.current)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    // Like the desktop menu, close when the window loses focus (another tab or window).
    const handleWindowBlur = () => close();
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [isOpen]);

  // Keep the open panel within the viewport: if the default left-aligned panel would overflow the
  // right edge and right-aligning fits, flip it. Re-measured on open, view switch, and resize.
  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const align = () => {
      const container = containerRef.current?.getBoundingClientRect();
      const panelWidth = panelRef.current?.offsetWidth ?? 0;
      if (!container || panelWidth === 0) return;
      const margin = 16; // matches the stylesheet's calc(100vw - 2rem) breathing room
      const overflowsRightWhenLeftAligned = container.left + panelWidth > window.innerWidth - margin;
      const fitsWhenRightAligned = container.right - panelWidth >= margin;
      setAlignPanelRight(overflowsRightWhenLeftAligned && fitsWhenRightAligned);
    };
    align();
    window.addEventListener('resize', align);
    return () => window.removeEventListener('resize', align);
  }, [isOpen, view]);

  const showPreview = (isHovered || isPillFocused) && !isOpen && !isPreviewDismissed;

  // Keep the preview within the viewport with the same container-based flip the panel uses, so a
  // narrow right-docked host does not push its right-aligned timers offscreen. Re-measured whenever
  // the preview is shown and on resize.
  useLayoutEffect(() => {
    if (!showPreview) return undefined;
    const align = () => {
      const container = containerRef.current?.getBoundingClientRect();
      const previewWidth = previewRef.current?.offsetWidth ?? 0;
      if (!container || previewWidth === 0) return;
      const margin = 16; // matches the stylesheet's calc(100vw - 2rem) breathing room
      const overflowsRightWhenLeftAligned = container.left + previewWidth > window.innerWidth - margin;
      const fitsWhenRightAligned = container.right - previewWidth >= margin;
      setAlignPreviewRight(overflowsRightWhenLeftAligned && fitsWhenRightAligned);
    };
    align();
    window.addEventListener('resize', align);
    return () => window.removeEventListener('resize', align);
  }, [showPreview]);

  // Closes the panel (restoring focus) and then runs the selected action from the data hook, which
  // has no knowledge of the panel's open/closed state and so cannot close itself.
  const runAndClose = (action: () => void) => {
    close(true);
    action();
  };

  return {
    containerRef,
    panelRef,
    previewRef,
    pillRef,
    previewId,
    view,
    isOpen,
    showPreview,
    alignPanelRight,
    alignPreviewRight,
    runAndClose,
    toggle: () => (isOpen ? close() : setIsOpen(true)),
    showManageView: () => setView('manage'),
    showMenuView: () => setView('menu'),
    // When the menu is closed, Escape dismisses the preview tooltip (WAI-ARIA tooltip pattern).
    onContainerKeyDown: (event: ReactKeyboardEvent) => {
      if (event.key === 'Escape' && showPreview && !isOpen) setIsPreviewDismissed(true);
    },
    onContainerMouseEnter: () => {
      setIsHovered(true);
      setIsPreviewDismissed(false);
    },
    onContainerMouseLeave: () => setIsHovered(false),
    onPillFocus: () => {
      setIsPillFocused(true);
      // Don't reopen the preview for the focus that closing the panel restored to the pill.
      if (closingRef.current) closingRef.current = false;
      else setIsPreviewDismissed(false);
    },
  };
};
