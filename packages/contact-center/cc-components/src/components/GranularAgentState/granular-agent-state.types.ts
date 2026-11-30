import {ChannelStates, ChannelType, IdleCode, ILogger} from '@webex/cc-store';

/** Momentum presence shown on a channel avatar. */
export type ChannelPresence = 'active' | 'away' | 'busy';

/** Display model of one channel's granular agent state. */
export interface ChannelView {
  channelType: ChannelType;
  /** Channel name shown to the agent, e.g. "Voice". */
  label: string;
  /** Raw SDK state, e.g. "Available", "Idle", "Engaged". */
  agentState: string;
  /** Text shown for the state: idle-code name when Idle, "Pending <code>" when pending idle. */
  displayState: string;
  /** Toggle position in Manage Channel Availability: not Idle and not pending Idle. */
  isAvailable: boolean;
  presence: ChannelPresence;
  stateChangeTimestamp?: number;
  lastIdleCodeChangeTimestamp?: number;
  /** Idle and the idle code changed after the channel went Idle: show idle-code time and total idle time. */
  hasIdleCodeTimer: boolean;
}

/** Requested availability per channel from Manage Channel Availability: true = Available, false = Idle. */
export type ChannelAvailabilityChanges = Partial<Record<ChannelType, boolean>>;

/**
 * Interface for the granular (per-channel) agent state component.
 */
export interface IGranularAgentState {
  /** Per-channel states from the store. */
  channelStates: ChannelStates;
  /** Channels in display order; the first is the primary channel shown in the pill. */
  channels: ChannelView[];
  /** Idle codes the agent can pick (Available and system codes excluded). */
  idleCodes: IdleCode[];
  /** Current time in ms, updated every second, used for the timers. */
  now: number;
  /** True while a state change request is in progress. */
  isSettingAgentState: boolean;
  /** True when the last state change request failed. */
  hasStateChangeError: boolean;
  /** Sets every channel that is not Available to Available. */
  setAllAvailable: () => void;
  /** Sets every channel that is not already on the given idle code to Idle with that code. */
  setAllIdle: (idleCode: IdleCode) => void;
  /** Applies the changed channels from Manage Channel Availability. */
  applyChannelAvailability: (changes: ChannelAvailabilityChanges) => void;
  logger: ILogger;
}

export type GranularAgentStateComponentProps = Pick<
  IGranularAgentState,
  | 'channels'
  | 'idleCodes'
  | 'now'
  | 'isSettingAgentState'
  | 'hasStateChangeError'
  | 'setAllAvailable'
  | 'setAllIdle'
  | 'applyChannelAvailability'
  | 'logger'
>;

export interface ChannelAvatarProps {
  channel: ChannelView;
}

export interface ChannelStatePillProps {
  channels: ChannelView[];
  now: number;
  isOpen: boolean;
  onClick: () => void;
}

export interface ChannelStatePreviewProps {
  channels: ChannelView[];
  now: number;
}

export interface ChannelStatePreviewItemProps {
  channel: ChannelView;
  now: number;
}

export interface AgentStateMenuProps {
  idleCodes: IdleCode[];
  /** More than one channel: show the "(all channels)" options and Manage Channel Availability. */
  isMultiChannel: boolean;
  isSettingAgentState: boolean;
  onSetAvailable: () => void;
  onSetIdle: (idleCode: IdleCode) => void;
  onManageChannels: () => void;
}

export interface ManageChannelAvailabilityProps {
  channels: ChannelView[];
  isSettingAgentState: boolean;
  onApply: (changes: ChannelAvailabilityChanges) => void;
  onBack: () => void;
}

export interface ChannelAvailabilityRowProps {
  id: string;
  iconName: string;
  title: string;
  subtitle: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (checked: boolean) => void;
}
