import React from 'react';
import {Avatar, Icon} from '@momentum-design/components/dist/react';
import {ChannelAvatarProps} from './granular-agent-state.types';
import {CHANNEL_AVATAR_ICONS} from './constant';

const ChannelAvatar: React.FunctionComponent<ChannelAvatarProps> = ({channel, size = 32}) => {
  const {presence} = channel;
  const isWrapUp = presence === 'wrapup';
  const avatar = (
    <Avatar
      className={`granular-channel-avatar granular-channel-avatar-${channel.channelType}`}
      iconName={CHANNEL_AVATAR_ICONS[channel.channelType]}
      presence={isWrapUp ? undefined : presence}
      size={size}
      title={`${channel.label}: ${channel.displayState}`}
      data-testid={`granular-channel-avatar-${channel.channelType}`}
    />
  );

  // Momentum presence has no wrap-up type, so when wrapping up draw the desktop's archive badge in
  // the presence position; otherwise render the avatar on its own.
  return isWrapUp ? (
    <span
      className={`granular-channel-avatar-wrapup granular-channel-avatar-wrapup-${size}`}
      data-testid={`granular-channel-avatar-wrapup-${channel.channelType}`}
    >
      {avatar}
      <span className="granular-channel-avatar-wrapup-badge">
        <Icon name="archive-filled" size={0.875} title="" />
      </span>
    </span>
  ) : (
    avatar
  );
};

export default ChannelAvatar;
