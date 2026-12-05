import React from 'react';
import {Avatar, Icon} from '@momentum-design/components/dist/react';
import {ChannelAvatarProps} from './granular-agent-state.types';
import {CHANNEL_AVATAR_ICONS} from './granular-agent-state.utils';

// Size 32 keeps the channel icon clear of the presence badge.
const ChannelAvatar: React.FunctionComponent<ChannelAvatarProps> = ({channel}) => {
  const {presence} = channel;
  const isWrapUp = presence === 'wrapup';
  const avatar = (
    <Avatar
      className={`granular-channel-avatar granular-channel-avatar-${channel.channelType}`}
      iconName={CHANNEL_AVATAR_ICONS[channel.channelType]}
      presence={presence === 'wrapup' ? undefined : presence}
      size={32}
      title={`${channel.label}: ${channel.displayState}`}
      data-testid={`granular-channel-avatar-${channel.channelType}`}
    />
  );
  if (!isWrapUp) return avatar;

  // Momentum presence has no wrap-up type; draw the desktop's archive badge in the presence position.
  return (
    <span
      className="granular-channel-avatar-wrapup"
      data-testid={`granular-channel-avatar-wrapup-${channel.channelType}`}
    >
      {avatar}
      <span className="granular-channel-avatar-wrapup-badge">
        <Icon name="archive-filled" size={0.875} title="" />
      </span>
    </span>
  );
};

export default ChannelAvatar;
