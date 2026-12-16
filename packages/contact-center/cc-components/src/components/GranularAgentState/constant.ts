import {ChannelType} from '@webex/cc-store';

/** Idle code id the SDK uses for the Available state. */
export const AVAILABLE_AUX_CODE_ID = '0';
export const AGENT_STATE_IDLE = 'Idle';

/** Display order; the first present channel is the primary channel. */
export const CHANNEL_ORDER: ChannelType[] = ['telephony', 'chat', 'email', 'social'];

export const CHANNEL_LABELS: Record<ChannelType, string> = {
  telephony: 'Voice',
  chat: 'Chat',
  email: 'Email',
  social: 'Social',
};

/** Avatar icons (pill and hover preview). */
export const CHANNEL_AVATAR_ICONS: Record<ChannelType, string> = {
  telephony: 'handset-filled',
  chat: 'chat-filled',
  email: 'email-filled',
  social: 'sms-message-filled',
};

/** Row icons in Manage Channel Availability. */
export const CHANNEL_ROW_ICONS: Record<ChannelType, string> = {
  telephony: 'handset-regular',
  chat: 'chat-regular',
  email: 'email-regular',
  social: 'sms-message-regular',
};

export const granularAgentStateLabels = {
  stateSelector: 'State Selector',
  search: 'Search',
  noMatchFound: 'No matches found',
  available: 'Available',
  idle: 'Idle',
  pending: 'Pending',
  setAvailableAllChannels: 'Set as Available (all channels)',
  manageChannelAvailability: 'Manage Channel Availability',
  setIdleAllChannels: 'Set as Idle (all channels)',
  selectReason: 'Select a reason:',
  manageChannelAvailabilityTitle: 'Manage channel availability',
  goBack: 'Go back',
  all: 'All',
  availableOnAllChannels: 'Available on all channels',
  stateLabel: 'State',
  totalIdleDuration: 'Total Idle Duration',
  cancel: 'Cancel',
  apply: 'Apply',
  stateChangeError: 'Unable to change agent state. Try again.',
};
