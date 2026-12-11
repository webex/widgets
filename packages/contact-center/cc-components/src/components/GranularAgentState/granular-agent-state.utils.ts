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

/** Like the desktop: a pending idle channel keeps showing its real state, e.g. "Engaged". */
export const getDisplayState = (state: AgentChannelTypeStates, idleCodes: IdleCode[]): string => {
  if (isIdle(state) && !state.pendingIdle) {
    return getIdleCodeName(state.auxCodeId, idleCodes) ?? granularAgentStateLabels.idle;
  }
  return state.agentState;
};

/** "Pending <code>" for a pending idle channel, shown under its state in the hover preview. */
const getPendingIdleLabel = (state: AgentChannelTypeStates, idleCodes: IdleCode[]): string | undefined =>
  state.pendingIdle
    ? `${granularAgentStateLabels.pending} ${getIdleCodeName(state.auxCodeId, idleCodes) ?? granularAgentStateLabels.idle}`
    : undefined;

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

/**
 * Slots in use out of all slots on a channel, the same way as the desktop: routed slots plus
 * manually assigned slots. Missing counts are 0.
 */
export const getChannelCapacity = (state: AgentChannelTypeStates): {used: number; total: number} => {
  const manualTotal = state.totalManuallyAssignedChannelCount ?? 0;
  const total = (state.totalChannelCount ?? 0) + manualTotal;
  const available = (state.availableChannelCount ?? 0) + (manualTotal - (state.manuallyAssignedChannelCount ?? 0));
  return {used: total - available, total};
};

/** Like the desktop: no capacity for Voice, Idle (RONA included), Available or pending Idle. */
export const shouldShowCapacity = (channelType: ChannelType, state: AgentChannelTypeStates): boolean =>
  channelType !== 'telephony' && !state.pendingIdle && !isIdle(state) && state.agentState !== AGENT_STATE_AVAILABLE;

const getCapacityLabel = (channelType: ChannelType, state: AgentChannelTypeStates): string | undefined => {
  if (!shouldShowCapacity(channelType, state)) return undefined;
  const {used, total} = getChannelCapacity(state);
  return `(${used}/${total})`;
};

/**
 * Builds the display model for every present channel, in CHANNEL_ORDER.
 * A fresh login seeds channel states without timestamps; `fallbackStateChangeTimestamp`
 * is the store's login `lastStateChangeTimestamp` so those timers don't stay at 00:00.
 */
export const buildChannelViews = (
  channelStates: ChannelStates,
  idleCodes: IdleCode[],
  fallbackStateChangeTimestamp?: number
): ChannelView[] =>
  CHANNEL_ORDER.filter((channelType) => channelStates[channelType]).map((channelType) => {
    const state = channelStates[channelType];
    const stateChangeTimestamp = state.stateChangeTimestamp ?? fallbackStateChangeTimestamp;
    return {
      channelType,
      label: CHANNEL_LABELS[channelType],
      agentState: state.agentState,
      displayState: getDisplayState(state, idleCodes),
      pendingIdleLabel: getPendingIdleLabel(state, idleCodes),
      isAvailable: !isIdle(state) && !state.pendingIdle,
      presence: getPresence(state, idleCodes),
      capacity: getCapacityLabel(channelType, state),
      stateChangeTimestamp,
      lastIdleCodeChangeTimestamp: state.lastIdleCodeChangeTimestamp,
      // Like the desktop, but timestamps under a second apart would show two identical timers.
      hasIdleCodeTimer:
        isIdle(state) &&
        Boolean(state.lastIdleCodeChangeTimestamp) &&
        Math.abs(state.lastIdleCodeChangeTimestamp - (stateChangeTimestamp ?? 0)) >= 1000,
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
    // Available matches desktop: every channel that is not already Available, including Engaged,
    // Reserved and WrapUp. Manage Channel Availability sends only the toggles the agent changed.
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

const idleCodeChangedAt = (state: AgentChannelTypeStates): number =>
  state.lastIdleCodeChangeTimestamp ?? state.stateChangeTimestamp ?? Number.NEGATIVE_INFINITY;

/**
 * Idle code used when Manage Channel Availability switches a channel off:
 * the most recently set agent-selectable idle code, then the default idle code, then the first selectable code.
 * Channels with no timestamp keep the previous display-order tie-break (later in CHANNEL_ORDER wins).
 */
export const getLastSetIdleCode = (channelStates: ChannelStates, idleCodes: IdleCode[]): IdleCode | undefined => {
  const selectable = getSelectableIdleCodes(idleCodes);
  let lastIdleCode: IdleCode | undefined;
  let lastChangedAt = Number.NEGATIVE_INFINITY;
  CHANNEL_ORDER.forEach((channelType) => {
    const state = channelStates[channelType];
    if (!state || (!isIdle(state) && !state.pendingIdle)) return;
    const code = selectable.find((idleCode) => idleCode.id === state.auxCodeId);
    if (!code) return;
    const changedAt = idleCodeChangedAt(state);
    if (!lastIdleCode || changedAt >= lastChangedAt) {
      lastIdleCode = code;
      lastChangedAt = changedAt;
    }
  });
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
