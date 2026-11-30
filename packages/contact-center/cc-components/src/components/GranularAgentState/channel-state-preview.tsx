import React from 'react';
import {Text} from '@momentum-design/components/dist/react';
import ChannelAvatar from './channel-avatar';
import {ChannelStatePreviewProps} from './granular-agent-state.types';
import {formatDuration} from './granular-agent-state.utils';
import {granularAgentStateLabels} from './constant';

const ChannelStatePreview: React.FunctionComponent<ChannelStatePreviewProps> = ({channels}) => (
  <div className="granular-state-preview" role="tooltip" data-testid="granular-state-preview">
    {channels.map((channel) => (
      <div
        key={channel.channelType}
        className="granular-state-preview-item"
        data-testid={`granular-state-preview-item-${channel.channelType}`}
      >
        <ChannelAvatar channel={channel} size={32} />
        <div className="granular-state-preview-details">
          <Text tagname="span" type="body-large-regular" className="granular-state-preview-label">
            <strong>{channel.label}</strong> : {channel.displayState}
          </Text>
          {channel.pendingIdle && (
            <Text
              tagname="span"
              type="body-midsize-regular"
              className="granular-state-preview-sublabel"
              data-testid={`granular-state-preview-sublabel-${channel.channelType}`}
            >
              {channel.displayState}
            </Text>
          )}
          {!channel.pendingIdle && channel.totalIdleDuration !== undefined && (
            <Text
              tagname="span"
              type="body-midsize-regular"
              className="granular-state-preview-sublabel"
              data-testid={`granular-state-preview-sublabel-${channel.channelType}`}
            >
              {granularAgentStateLabels.totalIdleDuration}
            </Text>
          )}
        </div>
        <div className="granular-state-preview-timers">
          <Text tagname="span" type="body-large-regular" className="granular-state-preview-time">
            {formatDuration(channel.elapsedTime)}
          </Text>
          {channel.totalIdleDuration !== undefined && (
            <Text
              tagname="span"
              type="body-midsize-regular"
              className="granular-state-preview-time"
              data-testid={`granular-state-preview-total-idle-${channel.channelType}`}
            >
              {formatDuration(channel.totalIdleDuration)}
            </Text>
          )}
        </div>
      </div>
    ))}
  </div>
);

export default ChannelStatePreview;
