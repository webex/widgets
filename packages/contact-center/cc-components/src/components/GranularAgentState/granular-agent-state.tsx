import React from 'react';
import {Text} from '@momentum-design/components/dist/react';
import {withMetrics} from '@webex/cc-ui-logging';
import {IdleCode} from '@webex/cc-store';
import {ChannelAvailabilityChanges, GranularAgentStateComponentProps} from './granular-agent-state.types';
import ChannelStatePill from './channel-state-pill';
import {ChannelStatePreviewItem} from './channel-state-preview';
import AgentStateMenu from './agent-state-menu';
import ManageChannelAvailability from './manage-channel-availability';
import {granularAgentStateLabels} from './constant';
import {useGranularAgentStatePanel} from './granular-agent-state-hooks';
import './granular-agent-state.scss';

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
  const {
    containerRef,
    panelRef,
    pillRef,
    previewId,
    view,
    isOpen,
    showPreview,
    alignPanelRight,
    runAndClose,
    toggle,
    showManageView,
    showMenuView,
    onContainerKeyDown,
    onContainerMouseEnter,
    onContainerMouseLeave,
    onPillFocus,
    onPillBlur,
  } = useGranularAgentStatePanel();

  if (channels.length === 0) return null;

  return (
    <div
      ref={containerRef}
      className="granular-agent-state-container"
      onMouseEnter={onContainerMouseEnter}
      onMouseLeave={onContainerMouseLeave}
      onKeyDown={onContainerKeyDown}
      data-testid="granular-agent-state-container"
    >
      <ChannelStatePill
        ref={pillRef}
        channels={channels}
        now={now}
        isOpen={isOpen}
        describedBy={showPreview ? previewId : undefined}
        onClick={toggle}
        onFocus={onPillFocus}
        onBlur={onPillBlur}
      />
      {showPreview && (
        <ul id={previewId} className="granular-state-preview" role="tooltip" data-testid="granular-state-preview">
          {channels.map((channel) => (
            <ChannelStatePreviewItem key={channel.channelType} channel={channel} now={now} />
          ))}
        </ul>
      )}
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
              onManageChannels={showManageView}
            />
          ) : (
            <ManageChannelAvailability
              channels={channels}
              isPending={isPending}
              onApply={(changes: ChannelAvailabilityChanges) => runAndClose(() => applyChannelAvailability(changes))}
              onBack={showMenuView}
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
