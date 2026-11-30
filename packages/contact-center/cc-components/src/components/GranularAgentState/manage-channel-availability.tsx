import React, {useEffect, useMemo, useState} from 'react';
import {Button, Divider, Icon, Text, Toggle} from '@momentum-design/components/dist/react';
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
  disabled,
  onToggle,
}) => (
  <div className="manage-channel-availability-row" data-testid={`manage-channel-availability-row-${id}`}>
    <Icon name={iconName} title="" />
    <div className="manage-channel-availability-row-text">
      <Text tagname="span" type="body-large-medium">
        {title}
      </Text>
      <Text tagname="span" type="body-midsize-regular" className="manage-channel-availability-row-subtitle">
        {subtitle}
      </Text>
    </div>
    <Toggle
      checked={checked}
      disabled={disabled}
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
  isSettingAgentState,
  onApply,
  onBack,
}) => {
  const initial = useMemo(() => getAvailability(channels), [channels]);
  // Re-sync the toggles only when a channel's availability changes, not on every channel update.
  const initialKey = JSON.stringify(initial);
  const [draft, setDraft] = useState<ChannelAvailabilityChanges>(initial);
  useEffect(() => setDraft(initial), [initialKey]);

  const channelTypes = channels.map((channel) => channel.channelType);
  const allAvailable = channelTypes.every((channelType) => draft[channelType]);
  const changes: ChannelAvailabilityChanges = Object.fromEntries(
    channelTypes
      .filter((channelType) => draft[channelType] !== initial[channelType])
      .map((channelType) => [channelType, draft[channelType]])
  );
  const hasChanges = Object.keys(changes).length > 0;

  const setChannel = (channelType: ChannelType, checked: boolean) =>
    setDraft((previous) => ({...previous, [channelType]: checked}));
  const setAll = (checked: boolean) =>
    setDraft(Object.fromEntries(channelTypes.map((channelType) => [channelType, checked])));

  return (
    <div className="manage-channel-availability" data-testid="manage-channel-availability">
      <div className="manage-channel-availability-header">
        <Button
          variant="tertiary"
          prefixIcon="back-bold"
          aria-label={granularAgentStateLabels.goBack}
          onClick={onBack}
          data-testid="manage-channel-availability-back"
        />
        <Text tagname="span" type="body-large-bold">
          {granularAgentStateLabels.manageChannelAvailabilityTitle}
        </Text>
      </div>
      <ChannelAvailabilityRow
        id="all"
        iconName="checkbox-group-regular"
        title={granularAgentStateLabels.all}
        subtitle={granularAgentStateLabels.availableOnAllChannels}
        checked={allAvailable}
        disabled={isSettingAgentState}
        onToggle={setAll}
      />
      <Divider />
      {channels.map((channel) => (
        <ChannelAvailabilityRow
          key={channel.channelType}
          id={channel.channelType}
          iconName={CHANNEL_ROW_ICONS[channel.channelType]}
          title={channel.label}
          subtitle={`${granularAgentStateLabels.stateLabel} : ${channel.displayState}`}
          checked={Boolean(draft[channel.channelType])}
          disabled={isSettingAgentState}
          onToggle={(checked) => setChannel(channel.channelType, checked)}
        />
      ))}
      <div className="manage-channel-availability-footer">
        <Button variant="secondary" onClick={onBack} data-testid="manage-channel-availability-cancel">
          {granularAgentStateLabels.cancel}
        </Button>
        <Button
          variant="primary"
          disabled={!hasChanges || isSettingAgentState}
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
