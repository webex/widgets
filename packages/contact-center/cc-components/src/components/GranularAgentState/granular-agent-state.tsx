import React, {useEffect, useRef, useState} from 'react';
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

const GranularAgentStateComponent: React.FunctionComponent<GranularAgentStateComponentProps> = ({
  channels,
  idleCodes,
  now,
  hasStateChangeError,
  setAllAvailable,
  setAllIdle,
  applyChannelAvailability,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [view, setView] = useState<'menu' | 'manage'>('menu');
  const containerRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setIsOpen(false);
    setView('menu');
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !event.composedPath().includes(containerRef.current)) close();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    // Like the desktop menu, close when the window loses focus (another tab or window).
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', close);
    };
  }, [isOpen]);

  if (channels.length === 0) return null;

  const runAndClose = (action: () => void) => {
    close();
    action();
  };

  return (
    <div
      ref={containerRef}
      className="granular-agent-state-container"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      data-testid="granular-agent-state-container"
    >
      <ChannelStatePill
        channels={channels}
        now={now}
        isOpen={isOpen}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      />
      {isHovered && !isOpen && <ChannelStatePreview channels={channels} now={now} />}
      {isOpen && (
        <div className="granular-state-panel" data-testid="granular-state-panel">
          {view === 'menu' ? (
            <AgentStateMenu
              idleCodes={idleCodes}
              isMultiChannel={channels.length > 1}
              onSetAvailable={() => runAndClose(setAllAvailable)}
              onSetIdle={(idleCode: IdleCode) => runAndClose(() => setAllIdle(idleCode))}
              onManageChannels={() => setView('manage')}
            />
          ) : (
            <ManageChannelAvailability
              channels={channels}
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
