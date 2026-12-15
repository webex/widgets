import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Text} from '@momentum-design/components/dist/react';
import {withMetrics} from '@webex/cc-ui-logging';
import {IdleCode} from '@webex/cc-store';
import {ChannelAvailabilityChanges, GranularAgentStateComponentProps} from './granular-agent-state.types';
import ChannelStatePill from './channel-state-pill';
import ChannelStatePreview from './channel-state-preview';
import AgentStateMenu from './agent-state-menu';
import ManageChannelAvailability from './manage-channel-availability';
import {granularAgentStateLabels} from './constant';
import './granular-agent-state.scss';

let previewSequence = 0;

const GranularAgentStateComponent: React.FunctionComponent<GranularAgentStateComponentProps> = ({
  channels,
  idleCodes,
  now,
  hasStateChangeError,
  isPending,
  setAllAvailable,
  setAllIdle,
  applyChannelAvailability,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isPillFocused, setIsPillFocused] = useState(false);
  // Escape dismisses the hover/focus preview; a new hover or focus interaction shows it again.
  const [isPreviewDismissed, setIsPreviewDismissed] = useState(false);
  const [view, setView] = useState<'menu' | 'manage'>('menu');
  // The panel left-aligns by default; in a narrow host docked near the viewport's right edge that
  // would push its 22rem minimum width offscreen, so flip to right-aligned when it fits better.
  const [alignPanelRight, setAlignPanelRight] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const previewIdRef = useRef<string | undefined>(undefined);
  if (!previewIdRef.current) {
    previewSequence += 1;
    previewIdRef.current = `granular-state-preview-${previewSequence}`;
  }
  const previewId = previewIdRef.current;

  const close = (restoreFocus = false) => {
    setIsOpen(false);
    setView('menu');
    if (restoreFocus) pillRef.current?.focus();
  };
  const dismiss = () => close(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !event.composedPath().includes(containerRef.current)) dismiss();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    // Like the desktop menu, close when the window loses focus (another tab or window).
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', dismiss);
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

  if (channels.length === 0) return null;

  const runAndClose = (action: () => void) => {
    close(true);
    action();
  };

  const showPreview = (isHovered || isPillFocused) && !isOpen && !isPreviewDismissed;

  // When the menu is closed, Escape dismisses the preview tooltip (WAI-ARIA tooltip pattern).
  const handleContainerKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && showPreview && !isOpen) setIsPreviewDismissed(true);
  };

  return (
    <div
      ref={containerRef}
      className="granular-agent-state-container"
      onMouseEnter={() => {
        setIsHovered(true);
        setIsPreviewDismissed(false);
      }}
      onMouseLeave={() => setIsHovered(false)}
      onKeyDown={handleContainerKeyDown}
      data-testid="granular-agent-state-container"
    >
      <ChannelStatePill
        ref={pillRef}
        channels={channels}
        now={now}
        isOpen={isOpen}
        describedBy={showPreview ? previewId : undefined}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
        onFocus={() => {
          setIsPillFocused(true);
          setIsPreviewDismissed(false);
        }}
        onBlur={() => setIsPillFocused(false)}
      />
      {showPreview && <ChannelStatePreview id={previewId} channels={channels} now={now} />}
      {isOpen && (
        <div
          ref={panelRef}
          className={`granular-state-panel${alignPanelRight ? ' granular-state-panel--right' : ''}`}
          data-testid="granular-state-panel"
        >
          {view === 'menu' ? (
            <AgentStateMenu
              idleCodes={idleCodes}
              isMultiChannel={channels.length > 1}
              isPending={isPending}
              onSetAvailable={() => runAndClose(setAllAvailable)}
              onSetIdle={(idleCode: IdleCode) => runAndClose(() => setAllIdle(idleCode))}
              onManageChannels={() => setView('manage')}
            />
          ) : (
            <ManageChannelAvailability
              channels={channels}
              isPending={isPending}
              onApply={(changes: ChannelAvailabilityChanges) => runAndClose(() => applyChannelAvailability(changes))}
              onBack={() => setView('menu')}
            />
          )}
        </div>
      )}
      {hasStateChangeError && (
        <div role="alert" aria-live="assertive" className="granular-state-error" data-testid="granular-state-error">
          <Text tagname="small">{granularAgentStateLabels.stateChangeError}</Text>
        </div>
      )}
    </div>
  );
};

const GranularAgentStateComponentWithMetrics = withMetrics(GranularAgentStateComponent, 'GranularAgentState');
export default GranularAgentStateComponentWithMetrics;
