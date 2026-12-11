import {ChannelStates, ChannelType, IdleCode, ILogger} from '@webex/cc-store';

/** Channel avatar badge: a Momentum presence type, or `wrapup` (archive badge, no Momentum presence type). */
export type ChannelPresence = 'active' | 'away' | 'busy' | 'dnd' | 'wrapup';

/** Display model of one channel's granular agent state. */
export interface ChannelView {
  channelType: ChannelType;
  /** Channel name shown to the agent, e.g. "Voice". */
  label: string;
  /** Raw SDK state, e.g. "Available", "Idle", "Engaged". */
  agentState: string;
  /** Text shown for the state: idle-code name when Idle, otherwise the SDK state (also when pending idle). */
  displayState: string;
  /** "Pending <code>" when the channel goes Idle after its current contact; undefined otherwise. */
  pendingIdleLabel?: string;
  /** Toggle position in Manage Channel Availability: not Idle and not pending Idle. */
  isAvailable: boolean;
  presence: ChannelPresence;
  /** "(used/total)" slots of a busy digital channel, as in the desktop; undefined when not shown. */
  capacity?: string;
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
  /** True when the last state change request failed. */
  hasStateChangeError: boolean;
  /** True while a state change request is waiting for its first response. */
  isPending: boolean;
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
  | 'hasStateChangeError'
  | 'isPending'
  | 'setAllAvailable'
  | 'setAllIdle'
  | 'applyChannelAvailability'
  | 'logger'
>;

export interface ChannelAvatarProps {
  channel: ChannelView;
  /** Desktop: 24 in the pill, 32 in the hover preview. */
  size?: 24 | 32;
}

export interface ChannelStatePillProps {
  channels: ChannelView[];
  now: number;
  isOpen: boolean;
  onClick: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Id of the preview tooltip while it is open. */
  describedBy?: string;
}

export interface ChannelStatePreviewProps {
  channels: ChannelView[];
  now: number;
  id?: string;
}

export interface ChannelStatePreviewItemProps {
  channel: ChannelView;
  now: number;
}

export interface AgentStateMenuProps {
  idleCodes: IdleCode[];
  /** More than one channel: show the "(all channels)" options and Manage Channel Availability. */
  isMultiChannel: boolean;
  /** Disables state changes while a request is in flight. */
  isPending?: boolean;
  onSetAvailable: () => void;
  onSetIdle: (idleCode: IdleCode) => void;
  onManageChannels: () => void;
}

export interface ManageChannelAvailabilityProps {
  channels: ChannelView[];
  /** Disables Apply while a request is in flight. */
  isPending?: boolean;
  onApply: (changes: ChannelAvailabilityChanges) => void;
  onBack: () => void;
}

export interface ChannelAvailabilityRowProps {
  id: string;
  iconName: string;
  title: string;
  subtitle: string;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}
