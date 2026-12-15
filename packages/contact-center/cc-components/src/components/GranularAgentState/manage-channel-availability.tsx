import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Button, Icon, Text, Toggle} from '@momentum-design/components/dist/react';
import {ChannelType} from '@webex/cc-store';
import {
  ChannelAvailabilityChanges,
  ChannelAvailabilityRowProps,
  ManageChannelAvailabilityProps,
} from './granular-agent-state.types';
import {CHANNEL_ROW_ICONS} from './granular-agent-state.utils';
import {granularAgentStateLabels} from './constant';

export const ChannelAvailabilityRow: React.FunctionComponent<ChannelAvailabilityRowProps> = ({
  id,
  iconName,
  title,
  subtitle,
  checked,
  onToggle,
}) => (
  // tabIndex -1: like the desktop list item, a click focuses the row (not reachable by Tab; its toggle is).
  <div className="manage-channel-availability-row" tabIndex={-1} data-testid={`manage-channel-availability-row-${id}`}>
    <Icon name={iconName} size={1} className="manage-channel-availability-row-icon" title="" />
    <div className="manage-channel-availability-row-text">
      <Text tagname="span" type="body-midsize-medium">
        {title}
      </Text>
      <Text tagname="span" type="body-small-regular" className="manage-channel-availability-row-subtitle">
        {subtitle}
      </Text>
    </div>
    <Toggle
      className="manage-channel-availability-toggle"
      checked={checked}
      dataAriaLabel={title}
      onChange={(event) => onToggle(event.target.checked)}
      data-testid={`manage-channel-availability-toggle-${id}`}
    />
  </div>
);

const getAvailability = (channels: ManageChannelAvailabilityProps['channels']): ChannelAvailabilityChanges =>
  Object.fromEntries(channels.map((channel) => [channel.channelType, channel.isAvailable]));

const ManageChannelAvailability: React.FunctionComponent<ManageChannelAvailabilityProps> = ({
  channels,
  isPending = false,
  onApply,
  onBack,
}) => {
  const initial = useMemo(() => getAvailability(channels), [channels]);
  // Re-sync the toggles only when a channel's availability changes, not on every channel update.
  // Channels the agent already changed keep their draft so a RONA does not wipe the form.
  const initialKey = JSON.stringify(initial);
  const touchedRef = useRef<Set<ChannelType>>(new Set());
  const [draft, setDraft] = useState<ChannelAvailabilityChanges>(initial);
  useEffect(() => {
    const nextInitial = JSON.parse(initialKey) as ChannelAvailabilityChanges;
    setDraft((previous) => {
      const next = {...nextInitial};
      touchedRef.current.forEach((channelType) => {
        if (channelType in previous) next[channelType] = previous[channelType];
      });
      return next;
    });
  }, [initialKey]);

  const channelTypes = channels.map((channel) => channel.channelType);
  const allAvailable = channelTypes.every((channelType) => draft[channelType]);
  // Submit every channel the agent explicitly toggled (via All or a row), carrying its draft value
  // even when it matches the stored `initial`. That stored value can be stale while a prior request
  // is still settling (e.g. a channel in transit toward a now-superseded Available), so the hook —
  // which knows the outstanding targets — does the real diffing and drops true no-ops.
  const changes: ChannelAvailabilityChanges = Object.fromEntries(
    channelTypes
      .filter((channelType) => touchedRef.current.has(channelType))
      .map((channelType) => [channelType, draft[channelType]])
  );
  const hasChanges = Object.keys(changes).length > 0;

  // Like the desktop, focus the back button when the panel opens (once it has rendered and is focusable).
  const backButtonRef = useRef<React.ElementRef<typeof Button>>(null);
  useEffect(() => {
    const backButton = backButtonRef.current;
    backButton?.updateComplete.then(() => backButton.focus());
  }, []);

  const setChannel = (channelType: ChannelType, checked: boolean) => {
    touchedRef.current.add(channelType);
    setDraft((previous) => ({...previous, [channelType]: checked}));
  };
  const setAll = (checked: boolean) => {
    channelTypes.forEach((channelType) => touchedRef.current.add(channelType));
    setDraft(Object.fromEntries(channelTypes.map((channelType) => [channelType, checked])));
  };

  return (
    <div className="manage-channel-availability" data-testid="manage-channel-availability">
      <div className="manage-channel-availability-header">
        <Button
          ref={backButtonRef}
          variant="secondary"
          size={32}
          prefixIcon="back-bold"
          className="manage-channel-availability-back-button"
          aria-label={granularAgentStateLabels.goBack}
          onClick={onBack}
          data-testid="manage-channel-availability-back"
        />
        <Text tagname="span" type="body-midsize-bold">
          {granularAgentStateLabels.manageChannelAvailabilityTitle}
        </Text>
      </div>
      <ChannelAvailabilityRow
        id="all"
        iconName="checkbox-group-regular"
        title={granularAgentStateLabels.all}
        subtitle={granularAgentStateLabels.availableOnAllChannels}
        checked={allAvailable}
        onToggle={setAll}
      />
      {channels.map((channel) => (
        <ChannelAvailabilityRow
          key={channel.channelType}
          id={channel.channelType}
          iconName={CHANNEL_ROW_ICONS[channel.channelType]}
          title={channel.label}
          subtitle={`${granularAgentStateLabels.stateLabel} : ${channel.displayState}`}
          checked={Boolean(draft[channel.channelType])}
          onToggle={(checked) => setChannel(channel.channelType, checked)}
        />
      ))}
      <div className="manage-channel-availability-footer">
        <Button variant="secondary" size={28} onClick={onBack} data-testid="manage-channel-availability-cancel">
          {granularAgentStateLabels.cancel}
        </Button>
        <Button
          variant="primary"
          size={28}
          disabled={!hasChanges || isPending}
          onClick={() => onApply(changes)}
          data-testid="manage-channel-availability-apply"
        >
          {granularAgentStateLabels.apply}
        </Button>
      </div>
    </div>
  );
};

export default ManageChannelAvailability;
