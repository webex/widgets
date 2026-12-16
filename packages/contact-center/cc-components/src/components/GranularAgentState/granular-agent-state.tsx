import React, {useEffect, useRef, useState} from 'react';
import {Divider, Icon, Searchfield, Text} from '@momentum-design/components/dist/react';
import {withMetrics} from '@webex/cc-ui-logging';
import {ChannelAvailabilityChanges, GranularAgentStateComponentProps} from './granular-agent-state.types';
import ChannelAvatar from './channel-avatar';
import {ChannelStatePreviewItem} from './channel-state-preview';
import ManageChannelAvailability from './manage-channel-availability';
import {granularAgentStateLabels} from './constant';
import {getElapsedSeconds} from './granular-agent-state.utils';
import {formatTime} from '../../utils';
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
    alignPreviewRight,
    previewRef,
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

  // Menu search is local to the open menu view: focus the field when the menu opens (like desktop)
  // and clear the query whenever the menu is closed or switched away, so it reopens fresh.
  const [menuSearchQuery, setMenuSearchQuery] = useState('');
  const menuSearchRef = useRef<React.ElementRef<typeof Searchfield>>(null);
  useEffect(() => {
    if (isOpen && view === 'menu') {
      const search = menuSearchRef.current;
      search?.updateComplete.then(() => search.focus());
    } else {
      setMenuSearchQuery('');
    }
  }, [isOpen, view]);
  const menuQuery = menuSearchQuery.trim().toLowerCase();
  const isSearching = menuQuery.length > 0;
  const isMultiChannel = channels.length > 1;
  // Desktop lists idle reasons alphabetically; the SDK returns them in server order.
  const filteredIdleCodes = idleCodes
    .filter((code) => code.name.toLowerCase().includes(menuQuery))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (channels.length === 0) return null;

  // The pill shows the primary (first) channel's state and timer, plus the other channels' avatars.
  const [primary, ...otherChannels] = channels;
  const primaryStateTime = formatTime(getElapsedSeconds(now, primary.stateChangeTimestamp));
  const primaryTime = primary.hasIdleCodeTimer
    ? `${formatTime(getElapsedSeconds(now, primary.lastIdleCodeChangeTimestamp))}/${primaryStateTime}`
    : primaryStateTime;

  return (
    <div
      ref={containerRef}
      className="granular-agent-state-container"
      onMouseEnter={onContainerMouseEnter}
      onMouseLeave={onContainerMouseLeave}
      onKeyDown={onContainerKeyDown}
      data-testid="granular-agent-state-container"
    >
      <button
        ref={pillRef}
        type="button"
        className={`granular-state-pill${isMultiChannel ? ' multi-channel' : ''}`}
        title={primary.displayState}
        aria-label={`${primary.label}: ${primary.displayState}. ${granularAgentStateLabels.stateSelector}`}
        aria-expanded={isOpen}
        aria-describedby={showPreview ? previewId : undefined}
        onClick={toggle}
        onFocus={onPillFocus}
        onBlur={onPillBlur}
        data-testid="granular-state-pill"
      >
        <span className="granular-state-pill-primary">
          <ChannelAvatar channel={primary} size={24} />
          <span className="granular-state-pill-label">
            <Text
              tagname="span"
              type="body-midsize-medium"
              className="granular-state-pill-name"
              data-testid="granular-state-pill-name"
            >
              {primary.displayState} -
            </Text>
            <Text
              tagname="span"
              type="body-midsize-medium"
              className="granular-state-pill-time"
              data-testid="granular-state-pill-time"
            >
              {primaryTime}
            </Text>
          </span>
        </span>
        {isMultiChannel && (
          <span className="granular-state-pill-channels" data-testid="granular-state-pill-channels">
            <Divider
              orientation="vertical"
              className="granular-state-pill-divider"
              data-testid="granular-state-pill-divider"
            />
            {otherChannels.map((channel) => (
              <ChannelAvatar key={channel.channelType} channel={channel} size={24} />
            ))}
          </span>
        )}
        <Icon name={isOpen ? 'arrow-up-bold' : 'arrow-down-bold'} size={1} title="" />
      </button>
      {showPreview && (
        <ul
          id={previewId}
          ref={previewRef}
          className={`granular-state-preview${alignPreviewRight ? ' granular-state-preview--right' : ''}`}
          role="tooltip"
          data-testid="granular-state-preview"
        >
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
            <div className="granular-state-menu" data-testid="granular-state-menu">
              <Searchfield
                ref={menuSearchRef}
                className="granular-state-search"
                placeholder={granularAgentStateLabels.search}
                dataAriaLabel={granularAgentStateLabels.search}
                value={menuSearchQuery}
                onInput={(event) => setMenuSearchQuery(event.target.value)}
                data-testid="granular-state-search"
              />
              {!isSearching && (
                <button
                  type="button"
                  className="granular-state-menu-item granular-state-set-available"
                  disabled={isPending}
                  onClick={() => runAndClose(setAllAvailable)}
                  data-testid="granular-state-set-available"
                >
                  <Icon
                    name="active-presence-small-filled"
                    className="granular-state-available-icon"
                    size={1}
                    title=""
                  />
                  <Text tagname="span" type="body-midsize-regular">
                    {isMultiChannel
                      ? granularAgentStateLabels.setAvailableAllChannels
                      : granularAgentStateLabels.available}
                  </Text>
                </button>
              )}
              {!isSearching && isMultiChannel && (
                <>
                  <button
                    type="button"
                    className="granular-state-menu-item granular-state-manage-channels"
                    disabled={isPending}
                    onClick={showManageView}
                    data-testid="granular-state-manage-channels"
                  >
                    <Text tagname="span" type="body-midsize-regular">
                      {granularAgentStateLabels.manageChannelAvailability}
                    </Text>
                    <Icon name="arrow-right-bold" size={1} title="" />
                  </button>
                  <Divider />
                  <Text tagname="span" type="body-midsize-bold" className="granular-state-menu-heading">
                    {granularAgentStateLabels.setIdleAllChannels}
                  </Text>
                  <Text tagname="span" type="body-midsize-regular" className="granular-state-menu-subheading">
                    {granularAgentStateLabels.selectReason}
                  </Text>
                </>
              )}
              <div className="granular-state-idle-list" data-testid="granular-state-idle-list">
                {filteredIdleCodes.map((code) => (
                  <button
                    key={code.id}
                    type="button"
                    className="granular-state-menu-item"
                    disabled={isPending}
                    onClick={() => runAndClose(() => setAllIdle(code))}
                    data-testid={`granular-state-idle-code-${code.id}`}
                  >
                    <Icon name="recents-presence-filled" className="granular-state-idle-icon" size={1} title="" />
                    <Text tagname="span" type="body-midsize-regular">
                      {code.name}
                    </Text>
                  </button>
                ))}
                {isSearching && filteredIdleCodes.length === 0 && (
                  <Text tagname="span" type="body-midsize-regular" className="granular-state-no-match">
                    {granularAgentStateLabels.noMatchFound}
                  </Text>
                )}
              </div>
            </div>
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
