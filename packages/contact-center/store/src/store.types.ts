import {
  AgentLogin,
  Profile,
  BuddyDetails,
  ContactServiceQueue,
  ITask,
  BuddyAgents,
  BuddyAgentsResponse,
  StateChange,
  Logout,
  EntryPointRecord,
  EntryPointListResponse,
  EntryPointSearchParams,
  AddressBookEntry,
  AddressBookEntriesResponse,
  AddressBookEntrySearchParams,
  ContactServiceQueuesResponse,
  ContactServiceQueueSearchParams,
  AddressBook,
  TASK_EVENTS,
  TaskUIControls,
  TaskUIControlState,
  InteractionUIControls,
  TaskUILeg,
  getDefaultUIControls,
  TaskResponse,
  WELLNESS_BREAK_NOTIFICATION_ACTIONS,
  WELLNESS_BREAK_USER_ACTIONS,
  WellnessBreakNotificationAction,
  WellnessBreakUserAction,
  WellnessBreakEvent,
  RespondToWellnessBreakParams,
  VOICE_CONNECTION_EVENTS,
  VOICE_CONNECTION_STATUS,
  VoiceLineStatus,
  VoiceMobiusSocketStatus,
  VoiceConnectionState,
} from '@webex/contact-center';
import type {
  AISummary,
  ApiAIAssistant,
  AISummaryAction,
  AISummaryFeedback,
  AISummaryResponse,
  AISummarySections,
  WebexSDK,
} from '@webex/contact-center';
import type {RealTimeAssistanceParams} from 'node_modules/@webex/contact-center/dist/types/types';
import {
  OutdialAniEntriesResponse,
  OutdialAniParams,
} from 'node_modules/@webex/contact-center/dist/types/services/config/types';
import {
  DestinationType,
  PreviewContactPayload,
} from 'node_modules/@webex/contact-center/dist/types/services/task/types';
import {
  AgentProfileUpdate,
  LogContext,
  SetStateResponse,
  StationLoginResponse,
  StationLogoutResponse,
  Team,
  UpdateDeviceTypeResponse,
} from 'node_modules/@webex/contact-center/dist/types/types';

// V2 SDK contract shapes are kept in the store package so widgets still build
// against published SDK versions that predate the granular-state API. Keep
// these aligned with the public types in @webex/contact-center.
type ChannelType = 'telephony' | 'chat' | 'email' | 'social' | 'workItem' | 'customMessaging';

type AgentChannelTypeStates = {
  agentState: string;
  pendingIdle: boolean;
  auxCodeId?: string;
  availableChannelCount: number;
  totalChannelCount: number;
  manuallyAssignedChannelCount?: number;
  totalManuallyAssignedChannelCount?: number;
  manuallyAssignedAvailableChannelCount?: number | null;
  stateChangeReason: string;
  stateChangeTimestamp: number;
  lastIdleCodeChangeTimestamp?: number;
};

type AgentStateControlStatus = {
  declared: boolean | undefined;
  active: boolean | undefined;
};

type StoreStateChange = StateChange & {channelType?: ChannelType[]};

//  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
interface IContactCenter {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on: (event: string, callback: (data: any) => void) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  off: (event: string, callback?: (data: any) => void) => void;
  updateAgentProfile(data: AgentProfileUpdate): Promise<UpdateDeviceTypeResponse>;
  stationLogin(data: AgentLogin): Promise<StationLoginResponse>;
  deregister(): Promise<void>;
  stationLogout(data: Logout): Promise<StationLogoutResponse>;
  LoggerProxy: ILogger;
  register(): Promise<Profile>;
  getVoiceConnectionState(): VoiceConnectionState;
  taskManager: {
    getAllTasks: () => Record<string, ITask>;
  };
  getBuddyAgents(data: BuddyAgents): Promise<BuddyAgentsResponse>;
  getQueues(params?: ContactServiceQueueSearchParams): Promise<ContactServiceQueuesResponse>;
  getEntryPoints(params?: EntryPointSearchParams): Promise<EntryPointListResponse>;
  addressBook: AddressBook;
  agentConfig?: {
    regexUS: RegExp | string;
    agentId: string;
    outdialANIId: string;
  };
  setAgentState(data: StoreStateChange): Promise<SetStateResponse>;
  /** V2: granular agent-state control status (posture/diagnostics). */
  getAgentStateControl?(): AgentStateControlStatus;
  /** V2: per-channel states; empty for V1 sessions. */
  getChannelStates?(): Partial<Record<ChannelType, AgentChannelTypeStates>>;
  /** V2: per-channel capacity (number of configured queues per channel); empty for V1 sessions. */
  getChannelCapacity?(): Record<ChannelType, number>;
  /** Returns the system-owned `WellbeingBreak` idle code for the active registration. */
  getWellbeingBreakIdleCode(): Promise<IdleCode>;
  getOutdialAniEntries(params: OutdialAniParams): Promise<OutdialAniEntriesResponse>;
  getAccessToken(): Promise<string>;
  startOutdial(destination: string, origin?: string): Promise<TaskResponse>;
  acceptPreviewContact(payload: PreviewContactPayload): Promise<TaskResponse>;
  skipPreviewContact(payload: PreviewContactPayload): Promise<TaskResponse>;
  removePreviewContact(payload: PreviewContactPayload): Promise<TaskResponse>;
  userPreference?: IUserPreferenceService;
  apiAIAssistant?: {
    sendEvent?: ApiAIAssistant['sendEvent'];
    getRealTimeAssistance(params: RealTimeAssistRequestParams & {actionTimeStamp?: number}): Promise<unknown>;
    sendRealTimeAssistanceUserAction(params: RealTimeAssistUserActionParams): Promise<unknown>;
    requestWellnessBreak(): Promise<void>;
    respondToWellnessBreak(params: RespondToWellnessBreakParams): Promise<void>;
  };
  /** SDK-owned transport for widgets behavioral metrics. */
  webex?: {
    internal?: {
      newMetrics?: {
        submitBehavioralEvent: (event: {
          product: 'wxcc-widgets';
          agent: WidgetsBehavioralMetricAgent;
          target: string;
          verb: WidgetsBehavioralMetricVerb;
          payload?: Record<string, string | number | boolean>;
        }) => void;
      };
    };
  };
}

type WidgetsBehavioralMetricVerb =
  | 'accept'
  | 'display'
  | 'dismiss'
  | 'end'
  | 'error'
  | 'expire'
  | 'fail'
  | 'fire'
  | 'ignore'
  | 'load'
  | 'receive'
  | 'reject'
  | 'request'
  | 'retry'
  | 'start';

type WidgetsBehavioralMetricAgent = 'browser' | 'service' | 'system' | 'user';

interface WidgetsBehavioralMetric {
  name: string;
  agent: WidgetsBehavioralMetricAgent;
  target: string;
  verb: WidgetsBehavioralMetricVerb;
  properties?: Record<string, string | number | boolean>;
}

type RealTimeAssistRequestParams = RealTimeAssistanceParams;

type RealTimeAssistUserActionId = string;

type RealTimeAssistUserActionParams = {
  agentId: string;
  interactionId: string;
  adaptiveCardId: string;
  actionId: RealTimeAssistUserActionId;
  languageCode?: string;
};

type RealTimeAssistPayload = {
  agentId?: string;
  data: {
    adaptiveCard: unknown;
    adaptiveCardId?: string;
    title?: string;
    suggestion?: string;
    conversationId?: string;
    trackingId?: string;
    publishTimestamp?: number | string;
    [key: string]: unknown;
  };
  notifDetails?: {
    actionEvent?: string;
  };
  notifType?: string;
  orgId?: string;
};

/** Public Agent Wellness Break lifecycle exposed by the widget package. */
type WellnessBreakPhase =
  | 'idle'
  | 'offer-pending'
  | 'request-pending'
  | 'changing-to-break'
  | 'waiting-for-safe-state'
  | 'starting'
  | 'playing'
  | 'ending'
  | 'restoring'
  | 'error';

/** Stable, non-PII failure categories emitted to widget hosts. */
type WellnessBreakErrorCode =
  | 'FEATURE_DISABLED'
  | 'SESSION_UNAVAILABLE'
  | 'SYSTEM_CODE_UNAVAILABLE'
  | 'ACTION_REQUEST_FAILED'
  | 'STATE_CHANGE_FAILED'
  | 'RESTORE_FAILED'
  | 'INVALID_EVENT'
  | 'MEDIA_UNAVAILABLE';

interface WellnessBreakError {
  code: WellnessBreakErrorCode;
  phase: WellnessBreakPhase;
  recoverable: boolean;
}

interface WellnessBreakState {
  phase: WellnessBreakPhase;
  event?: WellnessBreakEvent;
  responseDeadline?: number;
  errorCode?: WellnessBreakErrorCode;
}

//  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
type IWebex = {
  cc: IContactCenter;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  once: (event: string, callback: (data: any) => void) => void;
};

type ILogger = {
  log: (message: string, context?: LogContext) => void;
  info: (message: string, context?: LogContext) => void;
  warn: (message: string, context?: LogContext) => void;
  trace: (message: string, context?: LogContext) => void;
  error: (message: string, context?: LogContext) => void;
};

type WithWebex = {
  webex: {
    cc: IContactCenter;
    logger: ILogger;
    config?: {cc?: WebexCcInitConfig};
    credentials?: Pick<WebexSDK['credentials'], 'getOrgId'>;
  };
};

/** Host init config read from `webexConfig.cc` before `store.init()`. */
type WebexCcInitConfig = {
  enableWxBetterTogether?: boolean;
};

type WithWebexConfig = {
  webexConfig: {cc?: WebexCcInitConfig; [key: string]: unknown};
  access_token: string;
};

type InitParams = WithWebex | WithWebexConfig;

type OfferActionErrorDisplay = {
  message: string;
  isWxAppTelephonyError?: boolean;
  trackingId?: string;
  status?: number | string;
};

type IdleCode = {
  name: string;
  id: string;
  isSystem: boolean;
  isDefault: boolean;
};

type RealTimeTranscriptionData = {
  content: string;
  conversationId: string;
  isFinal: boolean;
  languageCode?: string;
  messageId: string;
  orgId: string;
  publishTimestamp: number | string;
  role: string;
  trackingId: string;
  utteranceId: string;
};

type RealTimeTranscriptionEventPayload = {
  agentId: string;
  data: RealTimeTranscriptionData;
  notifDetails: {
    actionEvent?: string;
  };
  notifType: string;
  orgId: string;
};

interface IStore {
  featureFlags: {[key: string]: boolean};
  teams: Team[];
  loginOptions: string[];
  cc: IContactCenter;
  idleCodes: IdleCode[];
  agentId: string;
  logger: ILogger;
  wrapupCodes: IWrapupCode[];
  currentTask: ITask;
  taskList: Record<string, ITask>;
  isAgentLoggedIn: boolean;
  deviceType: string;
  teamId: string;
  dialNumber: string;
  currentState: string;
  lastStateChangeTimestamp?: number;
  lastIdleCodeChangeTimestamp?: number;
  showMultipleLoginAlert: boolean;
  currentTheme: string;
  customState: ICustomState;
  isQueueConsultInProgress: boolean;
  isDeclineButtonEnabled: boolean;
  currentConsultQueueId: string;
  lastConsultDestination: {to: string; destinationType: DestinationType} | null;
  consultStartTimeStamp?: number;
  callControlAudio: MediaStream | null;
  isEndConsultEnabled: boolean;
  allowConsultToQueue: boolean;
  agentProfile: AgentLoginProfile;
  isMuted: boolean;
  /** Read-only host init flag — set at `webexConfig.cc.enableWxBetterTogether` before init. */
  enableWxBetterTogether: boolean;
  isAddressBookEnabled: boolean;
  isDigitalChannelsInitialized: boolean;
  dataCenter: string;
  realtimeTranscriptionData: Partial<RealTimeTranscriptionData>[];
  acceptedCampaignIds: Set<string>;
  showE911Modal: boolean;
  isEmergencyModalAlreadyDisplayed: boolean;
  realTimeAssist: Record<string, RealTimeAssistPayload[]>;
  /** Widget-owned AI summary state; SDK payloads retain their original identity. */
  aiSummaries: Record<string, Partial<Record<AISummaryRole, AISummaryEntry>>>;
  offerActionErrors: Record<string, OfferActionErrorDisplay>;
  isWellnessBreakEnabled: boolean;
  wellnessAgentSessionId: string;
  wellbeingBreakIdleCode?: IdleCode;
  wellnessIdleCodeLookupPending: boolean;
  wellnessBreakState: WellnessBreakState;
  wellnessEventSequence: number;
  legacyAgentState: string;
  legacyAuxCodeId: string;
  /** V2: true when the SDK pinned the session to granular agent state. */
  isGranularAgentStateActive: boolean;
  /** V2: per-channel states from the SDK; empty for V1 sessions. */
  channelStatesMap: Partial<Record<ChannelType, AgentChannelTypeStates>>;

  init(params: InitParams, callback: (ccSDK: IContactCenter) => void): Promise<void>;
  registerCC(webex?: WithWebex['webex']): Promise<void>;
  loadWellbeingBreakIdleCode(): Promise<void>;
  /** V2: refresh granular agent-state posture and channel maps from the SDK. */
  refreshAgentStateControl(): void;
}

interface IStoreWrapper extends IStore {
  store: IStore;
  onErrorCallback?: (widgetName: string, error: Error) => void;
  setCurrentTask(task: ITask): void;
  refreshTaskList(): void;
  getBuddyAgents(action: 'Consult' | 'Transfer'): Promise<BuddyDetails[]>;
  getBuddyAgents(mediaType?: string): Promise<BuddyDetails[]>;
  getQueues(params?: ContactServiceQueueSearchParams): Promise<ContactServiceQueuesResponse>;
  getQueues(
    mediaType: string | undefined,
    params?: ContactServiceQueueSearchParams
  ): Promise<ContactServiceQueuesResponse>;
  getEntryPoints(params?: EntryPointSearchParams): Promise<EntryPointListResponse>;
  getAddressBookEntries(params?: AddressBookEntrySearchParams): Promise<AddressBookEntriesResponse>;
  setDeviceType(option: string): void;
  setDialNumber(input: string): void;
  setCurrentState(state: string): void;
  setLastStateChangeTimestamp(timestamp: number): void;
  setLastIdleCodeChangeTimestamp(timestamp: number): void;
  setShowMultipleLoginAlert(value: boolean): void;
  setCurrentTheme(theme: string): void;
  setIsAgentLoggedIn(value: boolean): void;
  setWrapupCodes(wrapupCodes: IWrapupCode[]): void;
  setState(state: IdleCode | ICustomState): void;
  setConsultStartTimeStamp(timestamp: number): void;
  setAgentProfile(profile: Profile): void;
  setTeamId(id: string): void;
  setIsMuted(value: boolean): void;
  setIsDeclineButtonEnabled(value: boolean): void;
  setDigitalChannelsInitialized(value: boolean): void;
  setOnError(callback: (widgetName: string, error: Error) => void): void;
  setDataCenter(value: string): void;
  getAccessToken(): Promise<string>;
  addAcceptedCampaign(interactionId: string): void;
  removeAcceptedCampaign(interactionId: string): void;
  setShowE911Modal(value: boolean): void;
  setIsEmergencyModalAlreadyDisplayed(value: boolean): void;
  fetchUserPreferences(): Promise<void>;
  updateEmergencyModalAcknowledgment(): Promise<void>;
  clearRealTimeAssist(interactionId: string): void;
  setOfferActionError(interactionId: string, error: OfferActionErrorDisplay | null): void;
  clearOfferActionError(interactionId: string): void;
  pruneOfferActionErrors(activeInteractionIds: Set<string>): void;
  loadWellbeingBreakIdleCode(): Promise<void>;
  setWellnessBreakState(state: WellnessBreakState): void;
  submitBehavioralMetric(metric: WidgetsBehavioralMetric): void;
  resetWellnessSession(): void;

  requestMidCallSummary(action: AISummaryAction, task?: ITask): Promise<AISummary | undefined>;
  requestPostCallSummary(task?: ITask): Promise<AISummary | undefined>;
  editAISummary(
    role: Exclude<AISummaryRole, 'receiver'>,
    key: keyof AISummarySections | 'summaryText',
    value: string,
    expectedSummary: AISummary | undefined,
    task?: ITask
  ): boolean;
  recordAISummaryCopied(role: AISummaryRole, expectedSummary: AISummary | undefined, task?: ITask): boolean;
  setAISummaryFeedback(
    role: Exclude<AISummaryRole, 'receiver'>,
    feedback: AISummaryFeedback,
    expectedSummary: AISummary | undefined,
    task?: ITask
  ): boolean;
  setReceiverSummaryFeedback(feedback: AISummaryFeedback, expectedSummary: AISummary, task?: ITask): Promise<void>;
  setAISummaryExcluded(excluded: boolean, expectedSummary: AISummary | undefined, task?: ITask): boolean;
  sendMidCallSummaryResponse(
    action: AISummaryAction,
    task?: ITask,
    state?: AISummaryResponse['state']
  ): Promise<AISummaryResponseSubmissionResult>;
  sendPostCallSummaryResponse(wrapUpCode: string, task: ITask): Promise<AISummaryResponseSubmissionResult>;
}

interface IWrapupCode {
  id: string;
  name: string;
}

// TASK_EVENTS is now imported from @webex/contact-center SDK

// Events that are received on the contact center SDK
// TODO: Export & Import these constants from SDK
enum CC_EVENTS {
  AGENT_DN_REGISTERED = 'agent:dnRegistered',
  AGENT_LOGOUT_SUCCESS = 'agent:logoutSuccess',
  AGENT_STATION_LOGIN_SUCCESS = 'agent:stationLoginSuccess',
  AGENT_MULTI_LOGIN = 'agent:multiLogin',
  AGENT_STATE_CHANGE = 'agent:stateChange',
  AGENT_RELOGIN_SUCCESS = 'agent:reloginSuccess',
  AGENT_OFFER_CONSULT = 'AgentOfferConsult',
  REAL_TIME_TRANSCRIPTION = 'REAL_TIME_TRANSCRIPTION',
  WELLNESS_BREAK = 'WellnessBreak',
}

interface ICustomStateSet {
  name: string;
  developerName: string;
}
interface ICustomStateReset {
  reset: boolean;
}

type ICustomState = ICustomStateSet | ICustomStateReset;

const ENGAGED_LABEL = 'ENGAGED';
const ENGAGED_USERNAME = 'Engaged';

const RESERVED_LABEL = 'RESERVED';
const RESERVED_USERNAME = 'Reserved';

type AgentLoginProfile = {
  agentName?: string;
  orgId?: string;
  profileType?: string;
  deviceType?: string;
  roles?: Array<string>;
  mmProfile?: {
    chat: number;
    email: number;
    social: number;
    telephony: number;
  };
  agentProfileID?: string;
  isTimeoutDesktopInactivityEnabled?: boolean;
  timeoutDesktopInactivityMins?: number;
  agentSessionId?: string;
  auxCodeId?: string;
  subStatus?: string;
};

// Generic pagination params for list-fetching APIs
type PaginatedListParams = {
  page: number;
  pageSize: number;
  search?: string;
};

// Generic fetch helper for paginated APIs
type FetchPaginatedList<T> = (
  params: PaginatedListParams
) => Promise<{data: T[]; meta?: {page?: number; totalPages?: number}}>;

// Generic transform function for paginated APIs
type TransformPaginatedData<T, U> = (item: T, page: number, index: number) => U;

// Utility consts
const DIAL_NUMBER: string = 'AGENT_DN';
const EXTENSION: string = 'EXTENSION';
const DESKTOP: string = 'BROWSER';

// Common string constants used across the store wrapper
const MEDIA_TYPE_TELEPHONY_LOWER = 'telephony';
const MEDIA_TYPE_TELEPHONY_UPPER = 'TELEPHONY';
const DEVICE_TYPE_BROWSER = 'BROWSER';
const AGENT_STATE_AVAILABLE = 'Available';

const LoginOptions: {[key: string]: string} = {
  [DIAL_NUMBER]: 'Dial Number',
  [EXTENSION]: 'Extension',
  [DESKTOP]: 'Desktop',
};

const ERROR_TRIGGERING_IDLE_CODES = {
  INVALID_NUMBER: 'Invalid_Number',
  UNAVAILABLE: 'Agent_Unavailable',
  DECLINED: 'Agent_Declined',
  BUSY: 'Agent_Busy',
  CHANNEL_FAILURE: 'Channel_Failure',
  RONA: 'RONA',
};

export type {
  IContactCenter,
  ITask,
  Profile,
  Team,
  AgentLogin,
  WithWebex,
  WebexCcInitConfig,
  IdleCode,
  InitParams,
  IStore,
  ILogger,
  IWrapupCode,
  IStoreWrapper,
  ICustomState,
  DestinationType,
  BuddyDetails,
  ContactServiceQueue,
  AgentLoginProfile,
  EntryPointRecord,
  EntryPointListResponse,
  EntryPointSearchParams,
  AddressBookEntry,
  AddressBookEntriesResponse,
  AddressBookEntrySearchParams,
  ContactServiceQueuesResponse,
  ContactServiceQueueSearchParams,
  IWebex,
  PaginatedListParams,
  FetchPaginatedList,
  TransformPaginatedData,
  TaskUIControls,
  TaskUIControlState,
  InteractionUIControls,
  TaskUILeg,
  RealTimeTranscriptionData,
  RealTimeTranscriptionEventPayload,
  RealTimeAssistPayload,
  RealTimeAssistRequestParams,
  RealTimeAssistUserActionId,
  RealTimeAssistUserActionParams,
  OfferActionErrorDisplay,
  WellnessBreakNotificationAction,
  WellnessBreakUserAction,
  WellnessBreakEvent,
  RespondToWellnessBreakParams,
  VoiceConnectionState,
  WellnessBreakPhase,
  WellnessBreakErrorCode,
  WellnessBreakError,
  WellnessBreakState,
  WidgetsBehavioralMetric,
  WidgetsBehavioralMetricAgent,
  WidgetsBehavioralMetricVerb,
  AISummaryAction,
  AISummaryFeedback,
  AISummaryResponse,
  AISummarySections,
  ChannelType,
  AgentChannelTypeStates,
  AgentStateControlStatus,
};

export {
  CC_EVENTS,
  TASK_EVENTS,
  ENGAGED_LABEL,
  ENGAGED_USERNAME,
  RESERVED_LABEL,
  RESERVED_USERNAME,
  DIAL_NUMBER,
  EXTENSION,
  DESKTOP,
  MEDIA_TYPE_TELEPHONY_LOWER,
  MEDIA_TYPE_TELEPHONY_UPPER,
  DEVICE_TYPE_BROWSER,
  AGENT_STATE_AVAILABLE,
  LoginOptions,
  ERROR_TRIGGERING_IDLE_CODES,
  getDefaultUIControls,
  WELLNESS_BREAK_NOTIFICATION_ACTIONS,
  WELLNESS_BREAK_USER_ACTIONS,
  VOICE_CONNECTION_EVENTS,
  VOICE_CONNECTION_STATUS,
  VoiceLineStatus,
  VoiceMobiusSocketStatus,
};

// ConsultStatus enum removed — use task.data.consultStatus from SDK instead

export type Participant = {
  id: string;
  pType: 'Customer' | 'Agent' | string;
  name?: string;
};

export type ConferenceParticipantDropType = 'Customer' | 'Agent' | 'EP-DN' | 'Supervisor';

/**
 * Display and authorization data for one participant-drop roster row.
 * `dropTargetId` is passed to the SDK only when `isReadOnly` is false.
 */
export type ConferenceParticipantDropTarget = {
  participantType: ConferenceParticipantDropType;
  displayName: string;
  dropTargetId: string;
  isPrimary: boolean;
  isReadOnly: boolean;
  /** Target is visible with an action, but the conference Drop request is not valid yet. */
  isDropDisabled: boolean;
  requiresConfirmation: boolean;
};

/**
 * Participant-drop roster derived from the authoritative main-call media leg.
 */
export type ConferenceParticipantDropRoster = {
  customer: ConferenceParticipantDropTarget | null;
  participants: ConferenceParticipantDropTarget[];
  isDropDisabled: boolean;
};

/**
 * Desktop preference data structure containing E911 modal acknowledgment.
 * @public
 */
export type DesktopPreference = {
  isEmergencyModalAlreadyDisplayed?: boolean;
};

/**
 * User preference response from the SDK.
 * @public
 */
export type UserPreferenceResponse = {
  id: string;
  organizationId: string;
  userId: string;
  // The SDK returns the persisted desktopPreference JSON string nested under `preferences`,
  // not as a top-level field - see CAI-7906.
  preferences?: {
    desktopPreference?: string;
  };
  createdTime?: number;
  lastUpdatedTime?: number;
};

/**
 * Request payload for creating user preferences.
 * @public
 */
export type CreateUserPreferenceRequest = {
  userId: string;
  desktopPreference: string;
};

/**
 * Request payload for updating user preferences.
 * @public
 */
export type UpdateUserPreferenceRequest = {
  desktopPreference: string;
};

/**
 * Query parameters for fetching user preferences.
 * @public
 */
export type GetUserPreferenceParams = {
  userId?: string;
  page?: number;
  pageSize?: number;
};

/**
 * User Preference service interface.
 * TODO: Remove once SDK exposes this interface - CAI-7906
 * @public
 */
export interface IUserPreferenceService {
  getUserPreference(params?: GetUserPreferenceParams): Promise<UserPreferenceResponse>;
  createUserPreference(data: CreateUserPreferenceRequest): Promise<UserPreferenceResponse>;
  updateUserPreference(userId: string, data: UpdateUserPreferenceRequest): Promise<UserPreferenceResponse>;
}

/** Outbound type values that identify a campaign preview task. */
export const CAMPAIGN_PREVIEW_OUTBOUND_TYPES = ['STANDARD_PREVIEW_CAMPAIGN', 'DIRECT_PREVIEW_CAMPAIGN'];

/** Campaign type values (from callProcessingDetails) that identify a campaign preview task. */
export const CAMPAIGN_PREVIEW_CAMPAIGN_TYPES = ['preview_standard', 'preview_direct'];

/** The consult/transfer initiator's summary, the receiving agent's summary, or the wrap-up summary. */
export type AISummaryRole = 'initiator' | 'receiver' | 'post-call';

/** Editable structured fields declared by the SDK; the separate resolution is read-only. */
export const AI_SUMMARY_EDITABLE_SECTION_KEYS = [
  'initialContactReason',
  'additionalContactReasons',
  'additionalContext',
  'keyActionsTaken',
  'nextSteps',
  'reasonForTransferOrConsult',
] as const satisfies readonly (keyof AISummarySections)[];

/** Latest summary and optional incoming history, stored at `Store.aiSummaries[interactionId][role]`. */
export type AISummaryEntry = {
  /** Lifecycle of the latest request, or of the pushed receiver summary. */
  status: 'loading' | 'ready' | 'error';
  /**
   * The unchanged SDK summary, retained while a newer request loads or after it fails.
   */
  content?: AISummary;
  /** Earlier incoming summaries for this interaction in the current agent session. */
  history?: AISummary[];
  /** Independent feedback for each retained receiver adaptive card. */
  cardFeedback?: Array<{content: AISummary; feedback: AISummaryFeedback; pending: boolean}>;
  /** SDK submission record; edits, copy counts and feedback are updated through store actions. */
  response: AISummaryResponse;
  /** Orders local request promise settlements; SDK transport correlation remains SDK-owned. */
  requestGeneration?: number;
  /** The receiving agent's feedback response is being sent. */
  feedbackPending?: boolean;
  /** The initiator opted out of sending this summary in the current consult/transfer picker. */
  excluded?: boolean;
  /** The consult or transfer a mid-call summary was generated for. */
  action?: AISummaryAction;
};

/** Outcome of sending a mid-call or post-call summary response through the SDK. */
export type AISummaryResponseSubmissionResult = 'submitted' | 'response-failed' | 'not-applicable';
