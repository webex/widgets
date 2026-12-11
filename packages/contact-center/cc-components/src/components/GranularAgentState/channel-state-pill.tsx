import React from 'react';
import {Divider, Icon, Text} from '@momentum-design/components/dist/react';
import {formatTime} from '../../utils';
import {ChannelStatePillProps} from './granular-agent-state.types';
import {getElapsedSeconds} from './granular-agent-state.utils';
import {granularAgentStateLabels} from './constant';
import ChannelAvatar from './channel-avatar';

const ChannelStatePill = React.forwardRef<HTMLButtonElement, ChannelStatePillProps>(
  ({channels, now, isOpen, onClick, onFocus, onBlur, describedBy}, ref) => {
    const [primary, ...others] = channels;
    const isMultiChannel = others.length > 0;
    const stateTime = formatTime(getElapsedSeconds(now, primary.stateChangeTimestamp));
    const time = primary.hasIdleCodeTimer
      ? `${formatTime(getElapsedSeconds(now, primary.lastIdleCodeChangeTimestamp))}/${stateTime}`
      : stateTime;

    return (
      <button
        ref={ref}
        type="button"
        className={`granular-state-pill${isMultiChannel ? ' multi-channel' : ''}`}
        title={primary.displayState}
        aria-label={`${primary.label}: ${primary.displayState}. ${granularAgentStateLabels.stateSelector}`}
        aria-expanded={isOpen}
        aria-describedby={describedBy}
        onClick={onClick}
        onFocus={onFocus}
        onBlur={onBlur}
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
              {time}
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
            {others.map((channel) => (
              <ChannelAvatar key={channel.channelType} channel={channel} size={24} />
            ))}
          </span>
        )}
        <Icon name={isOpen ? 'arrow-up-bold' : 'arrow-down-bold'} size={1} title="" />
      </button>
    );
  }
);

ChannelStatePill.displayName = 'ChannelStatePill';

export default ChannelStatePill;
