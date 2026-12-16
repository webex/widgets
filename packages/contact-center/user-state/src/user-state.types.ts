import {IUserState, IGranularAgentState} from '@webex/cc-components';
import type {IContactCenter, IdleCode, ChannelType} from '@webex/cc-store';

export type IUserStateProps = Pick<IUserState, 'onStateChange' | 'onVoiceReconnect'>;

export type UseUserStateProps = Pick<
  IUserState,
  | 'idleCodes'
  | 'agentId'
  | 'cc'
  | 'currentState'
  | 'customState'
  | 'lastStateChangeTimestamp'
  | 'logger'
  | 'onStateChange'
  | 'onVoiceReconnect'
  | 'lastIdleCodeChangeTimestamp'
> & {
  /** True when an SDK-owned lifecycle, rather than the dropdown, changed the current state. */
  isCurrentStateExternallyManaged?: boolean;
  /** True until the SDK identifies the system-owned wellness idle code. */
  wellnessIdleCodeLookupPending?: boolean;
  /** True when the registered agent session is using browser voice. */
  isBrowserVoiceSession?: boolean;
  /** True while the agent remains logged in to Contact Center. */
  isAgentLoggedIn?: boolean;
};

export type IGranularAgentStateProps = {
  /**
   * Called after a state change request succeeds, with the selected idle code (or the Available
   * code) and the channels that request targeted. Manage Channel Availability applies Available and
   * Idle groups separately, so a mixed change invokes this once per group with its own channels.
   */
  onStateChange?: (idleCode: IdleCode, channelTypes: ChannelType[]) => void;
};

export type UseGranularAgentStateProps = Pick<IGranularAgentState, 'channelStates' | 'logger'> &
  IGranularAgentStateProps & {
    cc: IContactCenter;
    agentId: string;
    /** All idle codes from the store; used for names and for the selectable list. */
    idleCodes: IdleCode[];
    /** Login/store timestamp used when a channel has no stateChangeTimestamp of its own. */
    lastStateChangeTimestamp?: number;
    /**
     * Current station-session id. Channel completion notifications carry the session they belong
     * to; a stale notification from a previous session (same `cc` instance) is fenced out so it
     * cannot retire or fail a target in the new session.
     */
    agentSessionId?: string;
  };
