import React from 'react';
import {Text} from '@momentum-design/components/dist/react';
import {ChannelStatePreviewItemProps, ChannelStatePreviewProps} from './granular-agent-state.types';
import {formatDuration, getElapsedSeconds} from './granular-agent-state.utils';
import {granularAgentStateLabels} from './constant';
import ChannelAvatar from './channel-avatar';

export const ChannelStatePreviewItem: React.FunctionComponent<ChannelStatePreviewItemProps> = ({channel, now}) => {
  const stateDuration = formatDuration(getElapsedSeconds(now, channel.stateChangeTimestamp));
  const mainDuration = channel.hasIdleCodeTimer
    ? formatDuration(getElapsedSeconds(now, channel.lastIdleCodeChangeTimestamp))
    : stateDuration;

  return (
    <li className="granular-state-preview-item" data-testid={`granular-state-preview-item-${channel.channelType}`}>
      <ChannelAvatar channel={channel} />
      <div className="granular-state-preview-text">
        <div className="granular-state-preview-row">
          <Text tagname="span" type="body-midsize-regular">
            <b>{channel.label}</b> : {channel.displayState}
            {channel.capacity && (
              <span className="granular-state-capacity" data-testid={`granular-state-capacity-${channel.channelType}`}>
                {channel.capacity}
              </span>
            )}
          </Text>
          <Text tagname="span" type="body-midsize-regular" className="granular-state-timer">
            {mainDuration}
          </Text>
        </div>
        {channel.pendingIdleLabel && (
          <div className="granular-state-preview-row">
            <Text
              tagname="span"
              type="body-small-regular"
              data-testid={`granular-state-pending-${channel.channelType}`}
            >
              {channel.pendingIdleLabel}
            </Text>
          </div>
        )}
        {channel.hasIdleCodeTimer && (
          <div className="granular-state-preview-row">
            <Text tagname="span" type="body-small-regular">
              {granularAgentStateLabels.totalIdleDuration}
            </Text>
            <Text tagname="span" type="body-small-regular" className="granular-state-timer">
              {stateDuration}
            </Text>
          </div>
        )}
      </div>
    </li>
  );
};

const ChannelStatePreview: React.FunctionComponent<ChannelStatePreviewProps> = ({channels, now, id}) => (
  <ul id={id} className="granular-state-preview" role="tooltip" data-testid="granular-state-preview">
    {channels.map((channel) => (
      <ChannelStatePreviewItem key={channel.channelType} channel={channel} now={now} />
    ))}
  </ul>
);

export default ChannelStatePreview;
