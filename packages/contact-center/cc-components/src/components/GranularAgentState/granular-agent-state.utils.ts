import {
  AGENT_STATE_AVAILABLE,
  AgentChannelTypeStates,
  ChannelStates,
  ChannelType,
  ERROR_TRIGGERING_IDLE_CODES,
  IdleCode,
} from '@webex/cc-store';
import {ChannelPresence, ChannelView} from './granular-agent-state.types';
import {granularAgentStateLabels} from './constant';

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

const isIdle = (state: AgentChannelTypeStates): boolean => state.agentState === AGENT_STATE_IDLE;

const getIdleCodeName = (auxCodeId: string | undefined, idleCodes: IdleCode[]): string | undefined =>
  auxCodeId ? idleCodes.find((code) => code.id === auxCodeId)?.name : undefined;

export const getDisplayState = (state: AgentChannelTypeStates, idleCodes: IdleCode[]): string => {
  const idleCodeName = getIdleCodeName(state.auxCodeId, idleCodes);
  if (state.pendingIdle) {
    return `${granularAgentStateLabels.pending} ${idleCodeName ?? granularAgentStateLabels.idle}`;
  }
  if (isIdle(state)) {
    return idleCodeName ?? granularAgentStateLabels.idle;
  }
  return state.agentState;
};

/** Same mapping as the desktop's `presenceTypeMap`; unknown states fall back to the Idle badge. */
const PRESENCE_BY_AGENT_STATE: Record<string, ChannelPresence> = {
  available: 'active',
  idle: 'away',
  engaged: 'busy',
  engagedother: 'busy',
  reserved: 'busy',
  wrapup: 'wrapup',
};

export const getPresence = (state: AgentChannelTypeStates, idleCodes: IdleCode[]): ChannelPresence => {
  if (isIdle(state) && getIdleCodeName(state.auxCodeId, idleCodes) === ERROR_TRIGGERING_IDLE_CODES.RONA) return 'dnd';
  return PRESENCE_BY_AGENT_STATE[state.agentState.toLowerCase()] ?? 'away';
};

/** Builds the display model for every present channel, in CHANNEL_ORDER. */
export const buildChannelViews = (channelStates: ChannelStates, idleCodes: IdleCode[]): ChannelView[] =>
  CHANNEL_ORDER.filter((channelType) => channelStates[channelType]).map((channelType) => {
    const state = channelStates[channelType];
    return {
      channelType,
      label: CHANNEL_LABELS[channelType],
      agentState: state.agentState,
      displayState: getDisplayState(state, idleCodes),
      isAvailable: !isIdle(state) && !state.pendingIdle,
      presence: getPresence(state, idleCodes),
      stateChangeTimestamp: state.stateChangeTimestamp,
      lastIdleCodeChangeTimestamp: state.lastIdleCodeChangeTimestamp,
      // Like the desktop, but timestamps under a second apart would show two identical timers.
      hasIdleCodeTimer:
        isIdle(state) &&
        Boolean(state.lastIdleCodeChangeTimestamp) &&
        Math.abs(state.lastIdleCodeChangeTimestamp - (state.stateChangeTimestamp ?? 0)) >= 1000,
    };
  });

/** Channels that are not already in the requested state, so no request is sent for them. */
export const getChannelsToChange = (
  channelStates: ChannelStates,
  channelTypes: ChannelType[],
  state: typeof AGENT_STATE_AVAILABLE | typeof AGENT_STATE_IDLE,
  auxCodeId: string
): ChannelType[] =>
  channelTypes.filter((channelType) => {
    const current = channelStates[channelType];
    if (!current) return false;
    if (state === AGENT_STATE_AVAILABLE) return current.agentState !== AGENT_STATE_AVAILABLE;
    return !isIdle(current) || current.pendingIdle || current.auxCodeId !== auxCodeId;
  });

const isSystemIdleCode = (code: IdleCode): boolean =>
  code.isSystem || Object.values(ERROR_TRIGGERING_IDLE_CODES).includes(code.name);

/** Idle codes the agent can pick: Available and system codes (RONA, etc.) excluded. */
export const getSelectableIdleCodes = (idleCodes: IdleCode[]): IdleCode[] =>
  idleCodes.filter(
    (code) => code.id !== AVAILABLE_AUX_CODE_ID && code.name !== AGENT_STATE_AVAILABLE && !isSystemIdleCode(code)
  );

/**
 * Idle code used when Manage Channel Availability switches a channel off:
 * the last idle channel's agent-selectable code, then the default idle code, then the first selectable code.
 */
export const getLastSetIdleCode = (channelStates: ChannelStates, idleCodes: IdleCode[]): IdleCode | undefined => {
  const selectable = getSelectableIdleCodes(idleCodes);
  const lastIdleCode = CHANNEL_ORDER.map((channelType) => channelStates[channelType])
    .filter((state) => state && (isIdle(state) || state.pendingIdle))
    .map((state) => selectable.find((code) => code.id === state.auxCodeId))
    .filter(Boolean)
    .pop();
  return lastIdleCode ?? selectable.find((code) => code.isDefault) ?? selectable[0];
};

/** Whole seconds elapsed since the timestamp (ms), never negative. */
export const getElapsedSeconds = (now: number, timestamp?: number): number =>
  timestamp ? Math.max(0, Math.floor((now - timestamp) / 1000)) : 0;

/** Always hh:mm:ss, as shown in the hover preview. */
export const formatDuration = (seconds: number): string =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((part) => part.toString().padStart(2, '0'))
    .join(':');
