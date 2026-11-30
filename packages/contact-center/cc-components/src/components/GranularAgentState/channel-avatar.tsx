import React from 'react';
import {Avatar} from '@momentum-design/components/dist/react';
import {ChannelAvatarProps} from './granular-agent-state.types';
import {CHANNEL_AVATAR_ICONS} from './granular-agent-state.utils';

// Size 32 keeps the channel icon clear of the presence badge.
const ChannelAvatar: React.FunctionComponent<ChannelAvatarProps> = ({channel}) => (
  <Avatar
    className={`granular-channel-avatar granular-channel-avatar-${channel.channelType}`}
    iconName={CHANNEL_AVATAR_ICONS[channel.channelType]}
    presence={channel.presence}
    size={32}
    title={`${channel.label}: ${channel.displayState}`}
    data-testid={`granular-channel-avatar-${channel.channelType}`}
  />
);

export default ChannelAvatar;
