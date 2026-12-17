import {
  IStoreWrapper,
  IStore,
  InitParams,
  TASK_EVENTS,
  CC_EVENTS,
  IWrapupCode,
  WithWebex,
  ICustomState,
  IdleCode,
  IContactCenter,
  ITask,
  BuddyDetails,
  ENGAGED_LABEL,
  ENGAGED_USERNAME,
  RESERVED_LABEL,
  RESERVED_USERNAME,
  ContactServiceQueuesResponse,
  ContactServiceQueueSearchParams,
  EntryPointListResponse,
  EntryPointSearchParams,
  AddressBookEntriesResponse,
  AddressBookEntrySearchParams,
  Profile,
  AgentLoginProfile,
  ERROR_TRIGGERING_IDLE_CODES,
  RealTimeTranscriptionEventPayload,
  DesktopPreference,
  RealTimeAssistPayload,
  OfferActionErrorDisplay,
  WellnessBreakEvent,
  WellnessBreakState,
  WidgetsBehavioralMetric,
  WELLNESS_BREAK_NOTIFICATION_ACTIONS,
  AI_SUMMARY_EDITABLE_SECTION_KEYS,
  ChannelStates,
} from './store.types';
import type {AISummaryEntry, AISummaryResponseSubmissionResult, AISummaryRole} from './store.types';
import Store from './store';
import type {
  AISummary,
  AISummaryAction,
  AISummaryFeedback,
  AISummaryResponse,
  AISummarySections,
  AISummaryFeatureEnablement,
  Task,
} from '@webex/contact-center';
import {
  DEVICE_TYPE_BROWSER,
  MEDIA_TYPE_TELEPHONY_LOWER,
  AGENT_STATE_AVAILABLE,
  CAMPAIGN_PREVIEW_OUTBOUND_TYPES,
  CAMPAIGN_PREVIEW_CAMPAIGN_TYPES,
} from './store.types';
import {runInAction} from 'mobx';
import {isIncomingTask, isSecondaryAgent} from './task-utils';
import {SUGGESTED_RESPONSE_EVENT, TASK_MULTI_LOGIN_HYDRATE} from './constants';

const EMPTY_AI_SUMMARY_RESPONSE: AISummaryResponse = {
  summary: '',
  feedback: 'none',
  state: 'IGNORED',
  numberOfTimesViewed: 0,
  numberOfTimesEdited: 0,
  numberOfTimesCopied: 0,
};

const CONSULT_TRANSFER_CHANNELS = {
  telephony: 'TELEPHONY',
  chat: 'CHAT',
  social: 'SOCIAL_CHANNEL',
  email: 'EMAIL',
} as const;

const WELLNESS_NOTIFICATION_ACTIONS = new Set(Object.values(WELLNESS_BREAK_NOTIFICATION_ACTIONS));

const DEFAULT_CODE = '0'; // Default aux-code id representing the Available state

/** Same order the SDK uses to pick the primary channel. */
const PRIMARY_CHANNEL_ORDER = ['telephony', 'chat', 'email', 'social'] as const;

const getPrimaryChannelState = (channelStates: ChannelStates) =>
  PRIMARY_CHANNEL_ORDER.map((channel) => channelStates[channel]).find((state) => Boolean(state));

const getSupportedMediaType = (mediaType?: string): keyof typeof CONSULT_TRANSFER_CHANNELS | undefined => {
  const normalizedMediaType = typeof mediaType === 'string' ? mediaType.toLowerCase() : '';
  const channel = CONSULT_TRANSFER_CHANNELS[normalizedMediaType as keyof typeof CONSULT_TRANSFER_CHANNELS];

  return typeof channel === 'string' ? (normalizedMediaType as keyof typeof CONSULT_TRANSFER_CHANNELS) : undefined;
};

const getQueueChannelFilter = (mediaType?: string): string | undefined => {
  const supportedMediaType = getSupportedMediaType(mediaType);
  const channelType = supportedMediaType ? CONSULT_TRANSFER_CHANNELS[supportedMediaType] : undefined;

  if (!channelType) return undefined;

  return `queueType==INBOUND;channelType==${channelType};active==true`;
};

class StoreWrapper implements IStoreWrapper {
  store: IStore;
  onIncomingTask: ({task}: {task: ITask}) => void;
  onTaskRejected?: (task: ITask, reason: string) => void;
  onOutdialFailed?: (reason: string) => void;
  onTaskAssigned?: (task: ITask) => void;
  onTaskSelected?: (task: ITask, isClicked: boolean) => void;
  onErrorCallback?: (widgetName: string, error: Error) => void;
  private realtimeTranscriptionListeners: Record<string, (payload: RealTimeTranscriptionEventPayload) => void> = {};
  private taskListRefreshScheduled = false;
  // Keyed by interactionId; the task is tracked alongside the listener so a
  // replacement task object (task:hydrate / task:merged) gets rebound.
  private realTimeAssistListeners: Record<string, {task: ITask; listener: (payload: RealTimeAssistPayload) => void}> =
    {};
  private wxAppMuteStateListeners: Record<string, {task: ITask; listener: (payload: {muted: boolean}) => void}> = {};
  private taskEndListeners: Record<string, {task: ITask; listener: () => void}> = {};
  private muteStateByInteractionId: Record<string, boolean> = {};
  // Keep the task and callback so replacement, removal, and logout can detach the exact listener.
  private aiSummaryTaskListeners: Record<
    string,
    {
      task: ITask;
      summaryListener: (payload: AISummary) => void;
      enablementListener: (payload: AISummaryFeatureEnablement) => void;
      liveEnablement?: AISummaryFeatureEnablement;
    }
  > = {};
  private aiSummaryRequestGeneration = 0;

  private applyAISummaryEnablement = (task: ITask, enablement: AISummaryFeatureEnablement): boolean => {
    // The public Task class declares this setter, while this SDK's ITask declaration omits it.
    if ('setFeatureEnablement' in task && typeof task.setFeatureEnablement === 'function') {
      (task as ITask & Pick<Task, 'setFeatureEnablement'>).setFeatureEnablement(enablement);
      return true;
    }
    return false;
  };

  private applyAISummaryConfig = (interactionId?: string): void => {
    const entries = interactionId
      ? [this.aiSummaryTaskListeners[interactionId]].filter(Boolean)
      : Object.values(this.aiSummaryTaskListeners);
    entries.forEach((entry) => {
      const taskId = entry.task.data.interactionId;
      // SDK hydration publishes a pending live frame after task:hydrate; let that frame win.
      queueMicrotask(() => {
        if (!entry.liveEnablement && this.aiSummaryTaskListeners[taskId] === entry) {
          if (
            this.applyAISummaryEnablement(entry.task, {
              interactionId: taskId,
              midCallEnabled: this.featureFlags.consultTransferSummariesEnabled === true,
              postCallEnabled: this.featureFlags.wrapUpSummariesEnabled === true,
            })
          ) {
            this.refreshTaskList();
          }
        }
      });
    });
  };

  constructor() {
    this.store = Store.getInstance();
  }

  // Proxy all methods and properties of the original store
  get featureFlags() {
    return this.store.featureFlags;
  }

  get teams() {
    return this.store.teams;
  }
  get loginOptions() {
    return this.store.loginOptions;
  }
  get cc() {
    return this.store.cc;
  }
  get logger() {
    return this.store.logger;
  }
  get idleCodes() {
    return this.store.idleCodes.filter((code) => {
      return Object.values(ERROR_TRIGGERING_IDLE_CODES).includes(code.name) || !code.isSystem;
    });
  }
  get agentId() {
    return this.store.agentId;
  }

  get deviceType() {
    return this.store.deviceType;
  }

  get teamId() {
    return this.store.teamId;
  }

  get dialNumber() {
    return this.store.dialNumber;
  }
  get wrapupCodes() {
    return this.store.wrapupCodes;
  }
  get currentTask() {
    return this.store.currentTask;
  }
  get isAgentLoggedIn() {
    return this.store.isAgentLoggedIn;
  }
  get taskList() {
    return this.store.taskList;
  }

  get currentState() {
    return this.store.currentState;
  }

  get lastStateChangeTimestamp() {
    return this.store.lastStateChangeTimestamp;
  }

  get lastIdleCodeChangeTimestamp() {
    return this.store.lastIdleCodeChangeTimestamp;
  }

  get manageChannelAvailability() {
    return this.store.manageChannelAvailability;
  }

  get channelStates() {
    return this.store.channelStates;
  }

  get isGranularAgentStateActive() {
    // The profile flag is the next login. This session is granular when a login or relogin
    // delivered per-channel state, including when that flag has since changed.
    return Object.keys(this.store.channelStates).length > 0;
  }

  get showMultipleLoginAlert() {
    return this.store.showMultipleLoginAlert;
  }

  get currentTheme() {
    return this.store.currentTheme;
  }

  get customState() {
    return this.store.customState;
  }

  get consultStartTimeStamp() {
    return this.store.consultStartTimeStamp;
  }

  get callControlAudio() {
    return this.store.callControlAudio;
  }

  get isQueueConsultInProgress() {
    return this.store.isQueueConsultInProgress;
  }

  get isDeclineButtonEnabled() {
    return this.store.isDeclineButtonEnabled;
  }

  get isDigitalChannelsInitialized() {
    return this.store.isDigitalChannelsInitialized;
  }

  get dataCenter() {
    return this.store.dataCenter;
  }

  get realtimeTranscriptionData() {
    return this.store.realtimeTranscriptionData;
  }

  get acceptedCampaignIds() {
    return this.store.acceptedCampaignIds;
  }

  get showE911Modal() {
    return this.store.showE911Modal;
  }

  get isEmergencyModalAlreadyDisplayed() {
    return this.store.isEmergencyModalAlreadyDisplayed;
  }

  /** Read-only host init flag — see `webexConfig.cc.enableWxBetterTogether` at init. */
  get enableWxBetterTogether() {
    return this.store.enableWxBetterTogether;
  }

  get realTimeAssist() {
    return this.store.realTimeAssist;
  }

  get aiSummaries() {
    return this.store.aiSummaries;
  }

  get isWellnessBreakEnabled() {
    return this.store.isWellnessBreakEnabled;
  }

  get wellnessAgentSessionId() {
    return this.store.wellnessAgentSessionId;
  }

  get wellbeingBreakIdleCode() {
    return this.store.wellbeingBreakIdleCode;
  }

  get wellnessIdleCodeLookupPending() {
    return this.store.wellnessIdleCodeLookupPending;
  }

  get wellnessBreakState() {
    return this.store.wellnessBreakState;
  }

  get wellnessEventSequence() {
    return this.store.wellnessEventSequence;
  }

  get legacyAgentState() {
    return this.store.legacyAgentState;
  }

  get legacyAuxCodeId() {
    return this.store.legacyAuxCodeId;
  }

  setDataCenter = (value: string): void => {
    this.store.dataCenter = value;
  };

  get currentConsultQueueId() {
    return this.store.currentConsultQueueId;
  }

  get lastConsultDestination() {
    return this.store.lastConsultDestination;
  }

  get isEndConsultEnabled() {
    return this.store.isEndConsultEnabled;
  }

  get allowConsultToQueue() {
    return this.store.allowConsultToQueue;
  }

  get agentProfile() {
    return this.store.agentProfile;
  }

  get isMuted() {
    return this.store.isMuted;
  }

  get isAddressBookEnabled() {
    return this.store.isAddressBookEnabled;
  }

  setDigitalChannelsInitialized = (value: boolean): void => {
    runInAction(() => {
      this.store.isDigitalChannelsInitialized = value;
    });
  };

  setIsMuted = (value: boolean): void => {
    runInAction(() => {
      this.store.isMuted = value;
      this.persistTelephonyMuteCacheForCurrentTask(value);
    });
  };

  private isTelephonyTask(task: ITask | null | undefined): boolean {
    return task?.data?.interaction?.mediaType === MEDIA_TYPE_TELEPHONY_LOWER;
  }

  private persistTelephonyMuteCacheForCurrentTask(value: boolean): void {
    const interactionId = this.currentTask?.data?.interactionId;
    if (!interactionId || !this.isTelephonyTask(this.currentTask)) {
      return;
    }

    this.muteStateByInteractionId[interactionId] = value;
  }

  private clearTelephonyMuteCache(interactionId: string | undefined): void {
    if (!interactionId) {
      return;
    }

    delete this.muteStateByInteractionId[interactionId];
  }

  private setIsMutedForTaskSwitch(value: boolean): void {
    runInAction(() => {
      this.store.isMuted = value;
    });
  }

  private restoreCachedMuteForTelephonyTask(task: ITask): void {
    if (!this.isTelephonyTask(task)) {
      return;
    }

    const interactionId = task.data?.interactionId;
    if (!interactionId) {
      return;
    }

    const cachedMute = this.muteStateByInteractionId[interactionId];
    if (typeof cachedMute !== 'boolean') {
      return;
    }

    runInAction(() => {
      this.store.isMuted = cachedMute;
    });
  }

  get offerActionErrors() {
    return this.store.offerActionErrors;
  }

  setOfferActionError = (interactionId: string, error: OfferActionErrorDisplay | null): void => {
    runInAction(() => {
      const remaining = {...this.store.offerActionErrors};
      delete remaining[interactionId];
      this.store.offerActionErrors = error ? {...remaining, [interactionId]: error} : remaining;
    });
  };

  clearOfferActionError = (interactionId: string): void => {
    this.setOfferActionError(interactionId, null);
  };

  pruneOfferActionErrors = (activeInteractionIds: Set<string>): void => {
    runInAction(() => {
      const currentEntries = Object.entries(this.store.offerActionErrors);
      const hasStaleEntries = currentEntries.some(([interactionId]) => !activeInteractionIds.has(interactionId));

      if (!hasStaleEntries) {
        return;
      }

      this.store.offerActionErrors = Object.fromEntries(
        currentEntries.filter(([interactionId]) => activeInteractionIds.has(interactionId))
      );
    });
  };

  loadWellbeingBreakIdleCode = (): Promise<void> => this.store.loadWellbeingBreakIdleCode();

  setWellnessBreakState = (state: WellnessBreakState): void => {
    runInAction(() => {
      this.store.wellnessBreakState = state;
    });
  };

  submitBehavioralMetric = ({name, agent, target, verb, properties}: WidgetsBehavioralMetric): void => {
    const metrics = this.store.cc?.webex?.internal?.newMetrics;
    if (!metrics) {
      this.store.logger?.warn('CC-Widgets: behavioral metrics transport unavailable', {
        module: 'storeEventsWrapper.ts',
        method: 'submitBehavioralMetric',
      });
      return;
    }

    try {
      metrics.submitBehavioralEvent({
        product: 'wxcc-widgets',
        agent,
        target,
        verb,
        payload: {name, ...properties},
      });
    } catch {
      this.store.logger?.warn('CC-Widgets: behavioral metric submission failed', {
        module: 'storeEventsWrapper.ts',
        method: 'submitBehavioralMetric',
      });
    }
  };

  resetWellnessSession = (): void => {
    runInAction(() => {
      this.store.wellnessAgentSessionId = '';
      this.store.wellbeingBreakIdleCode = undefined;
      this.store.wellnessIdleCodeLookupPending = false;
      this.store.wellnessBreakState = {phase: 'idle'};
      this.store.wellnessEventSequence = (this.store.wellnessEventSequence ?? 0) + 1;
      this.store.legacyAgentState = '';
      this.store.legacyAuxCodeId = '';
    });
  };

  private captureWellnessSession = (payload: AgentLoginProfile): void => {
    const nextSessionId = payload?.agentSessionId;
    if (!nextSessionId) return;

    runInAction(() => {
      const sessionRotated =
        Boolean(this.store.wellnessAgentSessionId) && this.store.wellnessAgentSessionId !== nextSessionId;
      if (sessionRotated) {
        this.store.wellnessBreakState = {phase: 'idle'};
        this.store.wellnessEventSequence = (this.store.wellnessEventSequence ?? 0) + 1;
      }

      this.store.wellnessAgentSessionId = nextSessionId;
      this.store.legacyAgentState = payload.subStatus || this.store.legacyAgentState;
      this.store.legacyAuxCodeId = payload.auxCodeId?.trim() || this.store.legacyAuxCodeId || DEFAULT_CODE;
    });

    void this.loadWellbeingBreakIdleCode();
  };

  handleWellnessBreak = (payload: WellnessBreakEvent): void => {
    if (
      !this.store.isWellnessBreakEnabled ||
      !this.store.isAgentLoggedIn ||
      !payload?.agentSessionId ||
      payload.agentId !== this.store.agentId ||
      !WELLNESS_NOTIFICATION_ACTIONS.has(payload.actionEvent)
    ) {
      this.store.logger?.warn('CC-Widgets: ignored invalid wellness notification', {
        module: 'storeEventsWrapper.ts',
        method: 'handleWellnessBreak',
      });
      return;
    }

    runInAction(() => {
      this.store.wellnessBreakState = {
        ...(this.store.wellnessBreakState ?? {phase: 'idle'}),
        event: payload,
      };
      this.store.wellnessEventSequence = (this.store.wellnessEventSequence ?? 0) + 1;
    });
  };

  requestMidCallSummary = (action: AISummaryAction, task: ITask = this.currentTask): Promise<AISummary | undefined> =>
    this.requestAISummary(action, task);

  requestPostCallSummary = (task: ITask = this.currentTask): Promise<AISummary | undefined> =>
    this.requestAISummary('post-call', task);

  // Both requests share the same lifecycle; the SDK owns transport correlation and timeouts.
  private async requestAISummary(action: AISummaryAction | 'post-call', task: ITask): Promise<AISummary | undefined> {
    const enabled =
      action === 'post-call'
        ? task?.aiSummaryCapabilities?.postCallEnabled
        : task?.aiSummaryCapabilities?.midCallEnabled;
    if (!enabled) {
      return undefined;
    }
    const role = action === 'post-call' ? 'post-call' : 'initiator';
    const midCallAction = action === 'post-call' ? undefined : action;
    const interactionId = task.data.interactionId;
    const requestGeneration = ++this.aiSummaryRequestGeneration;
    const entry = this.store.aiSummaries[interactionId]?.[role];
    runInAction(() => {
      this.store.aiSummaries = {
        ...this.store.aiSummaries,
        [interactionId]: {
          ...this.store.aiSummaries[interactionId],
          [role]: {
            ...entry,
            response: entry?.content
              ? entry.response
              : {...EMPTY_AI_SUMMARY_RESPONSE, state: midCallAction && entry?.excluded ? 'EXCLUDED' : 'IGNORED'},
            status: 'loading',
            requestGeneration,
          },
        },
      };
    });

    let result: AISummary | undefined;
    try {
      result = action === 'post-call' ? await task.requestPostCallSummary() : await task.requestMidCallSummary(action);
    } catch (error) {
      this.store.logger?.error(`CC-Widgets: AI summary request failed: ${error}`, {
        module: 'storeEventsWrapper.ts',
        method: 'request',
      });
    }
    const current = this.store.aiSummaries[interactionId]?.[role];
    // Ignore a superseded request, or one whose task was removed while it loaded.
    if (current?.requestGeneration !== requestGeneration) {
      return undefined;
    }

    // A new result resets edits, copies and feedback; a failed refresh keeps the summary already shown.
    const updated: AISummaryEntry = result
      ? {
          status: 'ready',
          content: result,
          ...(midCallAction ? {excluded: current.excluded, action: midCallAction} : {}),
          response: {
            ...EMPTY_AI_SUMMARY_RESPONSE,
            summary: result.sections ? {} : (result.summaryText ?? ''),
            state: midCallAction && current.excluded ? 'EXCLUDED' : 'DEFAULT',
            numberOfTimesViewed: 1,
          },
        }
      : {
          ...current,
          status: 'error',
          response: current.content ? current.response : {...current.response, state: 'NOT_RECEIVED'},
          ...(midCallAction ? {action: current.action ?? midCallAction} : {}),
        };
    runInAction(() => {
      this.store.aiSummaries = {
        ...this.store.aiSummaries,
        [interactionId]: {...this.store.aiSummaries[interactionId], [role]: updated},
      };
    });
    return result;
  }

  private updateAISummaryResponse(
    role: AISummaryRole,
    expectedSummary: AISummary | undefined,
    update: (response: AISummaryResponse) => AISummaryResponse,
    task: ITask
  ): boolean {
    const entry = task && this.store.aiSummaries[task.data.interactionId]?.[role];
    if (
      this.currentTask !== task ||
      !expectedSummary ||
      expectedSummary.areTranscriptsAvailable === false ||
      entry?.content !== expectedSummary ||
      entry.status === 'loading' ||
      entry.excluded ||
      (role === 'receiver' && entry.feedbackPending)
    ) {
      return false;
    }
    const response = update(entry.response);
    if (response === entry.response) {
      return true;
    }
    const interactionId = task.data.interactionId;
    runInAction(() => {
      this.store.aiSummaries = {
        ...this.store.aiSummaries,
        [interactionId]: {
          ...this.store.aiSummaries[interactionId],
          [role]: {...entry, response},
        },
      };
    });
    return true;
  }

  /** Keeps local edits in the response while retaining the displayed SDK summary as the baseline. */
  editAISummary = (
    role: Exclude<AISummaryRole, 'receiver'>,
    key: keyof AISummarySections | 'summaryText',
    value: string,
    expectedSummary: AISummary | undefined,
    task: ITask = this.currentTask
  ): boolean => {
    const originalValue =
      key === 'summaryText'
        ? expectedSummary && !expectedSummary.sections
          ? (expectedSummary.summaryText ?? '')
          : undefined
        : AI_SUMMARY_EDITABLE_SECTION_KEYS.some((section) => section === key) && expectedSummary?.sections
          ? (expectedSummary.sections[key] ?? '')
          : undefined;
    if (typeof originalValue !== 'string') {
      return false;
    }
    return this.updateAISummaryResponse(
      role,
      expectedSummary,
      (response) => {
        const displayedValue =
          key === 'summaryText'
            ? typeof response.summary === 'string'
              ? response.summary
              : originalValue
            : typeof response.summary === 'object'
              ? (response.summary[key] ?? originalValue)
              : originalValue;
        if (displayedValue === value) {
          return response;
        }
        let summary: AISummaryResponse['summary'] = value;
        if (key !== 'summaryText') {
          const modified = {...(typeof response.summary === 'object' ? response.summary : {})};
          if (value === originalValue) {
            delete modified[key];
          } else {
            modified[key] = value;
          }
          summary = modified;
        }
        return {...response, summary, numberOfTimesEdited: 1};
      },
      task
    );
  };

  recordAISummaryCopied = (
    role: AISummaryRole,
    expectedSummary: AISummary | undefined,
    task: ITask = this.currentTask
  ): boolean => {
    if (role === 'receiver') {
      const receiver = task && this.store.aiSummaries[task.data.interactionId]?.receiver;
      if (
        this.currentTask !== task ||
        !expectedSummary ||
        expectedSummary.areTranscriptsAvailable === false ||
        !receiver ||
        (receiver.content !== expectedSummary && !receiver.history?.includes(expectedSummary)) ||
        receiver.cardFeedback?.some((card) => card.content === expectedSummary && card.pending) ||
        (receiver.content === expectedSummary && receiver.feedbackPending)
      ) {
        return false;
      }
      void this.sendReceiverSummaryAction('copyButton', expectedSummary, task).catch((error) => {
        this.store.logger?.error(`CC-Widgets: AI summary copy action failed: ${error}`, {
          module: 'storeEventsWrapper.ts',
          method: 'recordAISummaryCopied',
        });
      });
      if (receiver.content !== expectedSummary) return true;
    }
    return this.updateAISummaryResponse(
      role,
      expectedSummary,
      (response) => ({...response, numberOfTimesCopied: response.numberOfTimesCopied + 1}),
      task
    );
  };

  /** Initiator and post-call feedback is kept locally until the owning call action submits it. */
  setAISummaryFeedback = (
    role: Exclude<AISummaryRole, 'receiver'>,
    feedback: AISummaryFeedback,
    expectedSummary: AISummary | undefined,
    task: ITask = this.currentTask
  ): boolean => this.updateAISummaryResponse(role, expectedSummary, (response) => ({...response, feedback}), task);

  /** Excluding a summary changes only the next action's local response; the SDK payload stays intact. */
  setAISummaryExcluded = (
    excluded: boolean,
    expectedSummary: AISummary | undefined,
    task: ITask = this.currentTask
  ): boolean => {
    const interactionId = task?.data.interactionId;
    const entry = interactionId && this.store.aiSummaries[interactionId]?.initiator;
    if (
      this.currentTask !== task ||
      (!task?.aiSummaryCapabilities?.midCallEnabled && excluded) ||
      !entry ||
      entry.content !== expectedSummary
    ) {
      return false;
    }
    // Desktop's failed/empty request takes precedence over Exclude; a new request can still retain the choice.
    const state =
      entry.status === 'error' && !entry.content
        ? 'NOT_RECEIVED'
        : excluded
          ? 'EXCLUDED'
          : entry.content
            ? 'DEFAULT'
            : 'IGNORED';
    runInAction(() => {
      this.store.aiSummaries = {
        ...this.store.aiSummaries,
        [interactionId]: {
          ...this.store.aiSummaries[interactionId],
          initiator: {...entry, excluded, response: {...entry.response, state}},
        },
      };
    });
    return true;
  };

  private sendReceiverSummaryAction = async (
    actionId: 'likeButton' | 'dislikeButton' | 'copyButton',
    summary: AISummary,
    task: ITask
  ): Promise<void> => {
    const api = this.cc?.apiAIAssistant;
    if (!summary.adaptiveCardId || !this.agentId || !api?.sendEvent) return;
    await api.sendEvent(
      this.agentId,
      task.data.interactionId,
      'CUSTOM_EVENT',
      // The public SDK forwards event names; its union omits this captured Desktop event.
      'MID_CALL_SUMMARY_USER_ACTION' as Parameters<NonNullable<typeof api.sendEvent>>[3],
      {adaptiveCardId: summary.adaptiveCardId, userAction: {actionType: 'Action.Submit', actionId}},
      summary.languageCode ?? 'en',
      typeof summary.trackingId === 'string' ? summary.trackingId : undefined
    );
  };

  /** Receiver actions belong to the displayed adaptive card, including earlier incoming summaries. */
  setReceiverSummaryFeedback = async (
    feedback: AISummaryFeedback,
    expectedSummary: AISummary,
    task: ITask = this.currentTask
  ): Promise<void> => {
    const entry = task && this.store.aiSummaries[task.data.interactionId]?.receiver;
    const cardId = expectedSummary.adaptiveCardId;
    if (
      this.currentTask !== task ||
      !entry ||
      !cardId ||
      !this.agentId ||
      !this.cc?.apiAIAssistant?.sendEvent ||
      (entry.content !== expectedSummary && !entry.history?.includes(expectedSummary)) ||
      entry.cardFeedback?.some((card) => card.content === expectedSummary && card.pending) ||
      (entry.content === expectedSummary && entry.feedbackPending)
    ) {
      return;
    }
    const interactionId = task.data.interactionId;
    const previousFeedback =
      entry.cardFeedback?.find((card) => card.content === expectedSummary)?.feedback ??
      (entry.content === expectedSummary ? entry.response.feedback : 'none');
    const actionId =
      (feedback === 'none' ? previousFeedback : feedback) === 'thumbs_down' ? 'dislikeButton' : 'likeButton';
    const updateFeedback = (pending: boolean, confirmedFeedback: AISummaryFeedback) => {
      const current = this.store.aiSummaries[interactionId]?.receiver;
      if (!current || (current.content !== expectedSummary && !current.history?.includes(expectedSummary))) return;
      runInAction(() => {
        this.store.aiSummaries = {
          ...this.store.aiSummaries,
          [interactionId]: {
            ...this.store.aiSummaries[interactionId],
            receiver: {
              ...current,
              cardFeedback: [
                ...(current.cardFeedback ?? []).filter((card) => card.content !== expectedSummary),
                {content: expectedSummary, feedback: confirmedFeedback, pending},
              ],
              ...(current.content === expectedSummary
                ? {feedbackPending: pending, response: {...current.response, feedback: confirmedFeedback}}
                : {}),
            },
          },
        };
      });
    };
    updateFeedback(true, previousFeedback);
    try {
      await this.sendReceiverSummaryAction(actionId, expectedSummary, task);
      updateFeedback(false, feedback);
    } catch (error) {
      updateFeedback(false, previousFeedback);
      this.store.logger?.error(`CC-Widgets: AI summary feedback failed: ${error}`, {
        module: 'storeEventsWrapper.ts',
        method: 'feedback',
      });
    }
  };

  /**
   * Reports the initiator's summary for the consult or transfer that is starting and returns the submission outcome.
   * A failed send is reported without rejecting, so the consult or transfer can continue.
   */
  sendMidCallSummaryResponse = async (
    action: AISummaryAction,
    task: ITask = this.currentTask,
    state?: AISummaryResponse['state']
  ): Promise<AISummaryResponseSubmissionResult> => {
    if (!task?.aiSummaryCapabilities?.midCallEnabled) {
      return 'not-applicable';
    }
    try {
      const response =
        this.store.aiSummaries[task.data.interactionId]?.initiator?.response ?? EMPTY_AI_SUMMARY_RESPONSE;
      await task.sendMidCallSummaryResponse(state ? {...response, state} : response, action);
      return 'submitted';
    } catch (error) {
      this.store.logger?.error(`CC-Widgets: AI summary response failed: ${error}`, {
        module: 'storeEventsWrapper.ts',
        method: 'response',
      });
      return 'response-failed';
    }
  };

  /** Adds the wrap-up code to the post-call response and sends it before the task is wrapped up. */
  sendPostCallSummaryResponse = async (wrapUpCode: string, task: ITask): Promise<AISummaryResponseSubmissionResult> => {
    if (!task.aiSummaryCapabilities?.postCallEnabled) {
      return 'not-applicable';
    }
    const entry = this.store.aiSummaries[task.data.interactionId]?.['post-call'];
    const response = {...(entry?.response ?? EMPTY_AI_SUMMARY_RESPONSE), wrapUpCode};
    try {
      await task.sendPostCallSummaryResponse(response);
      return 'submitted';
    } catch (error) {
      this.store.logger?.error(`CC-Widgets: AI summary response failed: ${error}`, {
        module: 'storeEventsWrapper.ts',
        method: 'response',
      });
      return 'response-failed';
    }
  };

  setCurrentTheme = (theme: string): void => {
    this.store.currentTheme = theme;
  };

  setShowMultipleLoginAlert = (value: boolean): void => {
    this.store.showMultipleLoginAlert = value;
  };

  setDeviceType = (option: string): void => {
    this.store.deviceType = option;
  };

  setTeamId = (id: string): void => {
    this.store.teamId = id;
  };

  setDialNumber = (input: string): void => {
    this.store.dialNumber = input;
  };

  setCurrentState = (state: string): void => {
    runInAction(() => {
      this.store.currentState = state;
    });
  };

  setLastStateChangeTimestamp = (timestamp: number): void => {
    runInAction(() => {
      this.store.lastStateChangeTimestamp = timestamp;
    });
  };

  setLastIdleCodeChangeTimestamp = (timestamp: number): void => {
    runInAction(() => {
      this.store.lastIdleCodeChangeTimestamp = timestamp;
    });
  };

  setChannelStates = (channelStates: ChannelStates): void => {
    runInAction(() => {
      this.store.channelStates = channelStates;
    });
  };

  setIsAgentLoggedIn = (value: boolean): void => {
    this.store.isAgentLoggedIn = value;
  };

  private getCanonicalTask(task: ITask): ITask {
    const interactionId = task.data?.interactionId;
    if (!interactionId) {
      return task;
    }

    const tasks = this.store.cc?.taskManager?.getAllTasks?.();
    return tasks?.[interactionId] ?? task;
  }

  private isWxAppEngagedTelephonyTask(task: ITask): boolean {
    if (!this.store.enableWxBetterTogether) {
      return false;
    }

    const canonicalTask = this.getCanonicalTask(task) as ITask & {
      getWebexCallingCallId?: () => string | null | undefined;
    };

    return typeof canonicalTask.getWebexCallingCallId === 'function' && !!canonicalTask.getWebexCallingCallId();
  }

  private seedWxAppMuteFromTask(task: ITask): boolean {
    if (!this.isWxAppEngagedTelephonyTask(task)) {
      return false;
    }

    const interactionId = task.data?.interactionId;
    if (!interactionId) {
      return false;
    }

    const canonicalTask = this.getCanonicalTask(task) as ITask & {
      syncWxAppMuteFromCallDetails?: () => Promise<boolean | undefined>;
      getWxAppMuted?: () => boolean;
    };
    const sync = canonicalTask.syncWxAppMuteFromCallDetails?.bind(canonicalTask);
    if (typeof sync !== 'function') {
      return false;
    }

    void sync()
      .then(() => {
        if (this.currentTask?.data?.interactionId !== interactionId) {
          return;
        }

        const muted = canonicalTask.getWxAppMuted?.();
        if (typeof muted === 'boolean') {
          this.setIsMuted(muted);
        }
      })
      .catch(() => undefined);

    return true;
  }

  setCurrentTask = (task: ITask | null, isClicked: boolean = false): void => {
    // Don't assign the task as current task is incoming
    if (isIncomingTask(task, this.agentId)) return;

    // Don't promote a pending campaign preview as the current task.
    // The agent has joined the telephony reservation but hasn't accepted the
    // campaign preview yet (Accept/Skip/Remove buttons still showing).
    // CallControl should only render after the preview is explicitly accepted.
    // Allow accepted previews through even if the SDK hasn't transitioned the
    // state from 'new' yet — acceptedCampaignIds is the source of truth.
    // Clear currentTask so stale call-control state doesn't linger, but skip
    // the onTaskSelected callback to preserve its ITask contract.
    const isPendingPreview =
      task && this.isCampaignPreview(task) && !this.store.acceptedCampaignIds.has(task.data.interactionId);

    if (isPendingPreview) {
      runInAction(() => {
        this.store.currentTask = null;
      });

      return;
    }

    runInAction(() => {
      // Determine if the new task is the same as the current task.
      let isSameTask = false;
      if (task && this.currentTask) {
        isSameTask = this.getTaskInteractionId(task) === this.getTaskInteractionId(this.currentTask);
      }

      // Update the current task
      this.store.currentTask = task ? Object.assign(Object.create(Object.getPrototypeOf(task)), task) : null;

      if (task && !isSameTask) {
        this.setIsMutedForTaskSwitch(false);
        if (!this.seedWxAppMuteFromTask(task)) {
          this.restoreCachedMuteForTelephonyTask(task);
        }
      }

      if (this.onTaskSelected && !isSameTask && typeof isClicked !== 'undefined') {
        this.onTaskSelected(task, isClicked);
      }
    });
  };

  setOnError = (callback: (widgetName: string, error: Error) => void) => {
    this.onErrorCallback = (widgetName: string, error: Error) => {
      this.store.cc.webex.internal.newMetrics.submitBehavioralEvent({
        product: 'wxcc-widgets',
        agent: 'browser',
        target: 'browser',
        verb: 'error',
        payload: {
          widgets: widgetName,
          name: error.name,
          message: error.message,
        },
      });
      callback(widgetName, error);
    };
  };

  refreshTaskList = (): void => {
    runInAction(() => {
      this.store.taskList = this.store.cc.taskManager.getAllTasks();
      const taskListKeys = Object.keys(this.store.taskList);

      if (taskListKeys.length === 0) {
        if (this.currentTask) {
          this.handleTaskRemove(this.currentTask);
        }
        this.setCurrentTask(null);
        this.setState({reset: true});
        // Only reset to Available when no Idle state is already selected.
        // When the agent selected an Idle state during wrap-up, retain it and
        // let the backend AGENT_STATE_CHANGE event (handleStateChange) remain
        // the authoritative post-wrap-up state source.
        if (!this.currentState || this.currentState === DEFAULT_CODE) {
          this.setCurrentState(DEFAULT_CODE);
        }
      } else if (this.currentTask && this.store.taskList[this.currentTask.data.interactionId]) {
        this.setCurrentTask(this.store.taskList[this.currentTask?.data?.interactionId]);
      } else if (taskListKeys.length > 0) {
        if (this.currentTask) {
          this.handleTaskRemove(this.currentTask);
        }
        this.setCurrentTask(this.store.taskList[taskListKeys[0]]);
      }
    });
  };

  /**
   * Terminal task events are emitted before the SDK removes the task from its collection.
   * Defer and coalesce that authoritative read so ended calls disappear without a page refresh.
   */
  private scheduleTaskListRefresh = (): void => {
    if (this.taskListRefreshScheduled) {
      return;
    }

    this.taskListRefreshScheduled = true;
    queueMicrotask(() => {
      this.taskListRefreshScheduled = false;
      this.refreshTaskList();
    });
  };

  setWrapupCodes = (wrapupCodes: IWrapupCode[]): void => {
    this.store.wrapupCodes = wrapupCodes;
  };

  setConsultStartTimeStamp = (timestamp: number): void => {
    this.store.consultStartTimeStamp = timestamp;
  };

  setCallControlAudio = (audio: MediaStream | null): void => {
    this.store.callControlAudio = audio;
  };

  setIsQueueConsultInProgress = (value: boolean): void => {
    runInAction(() => {
      this.store.isQueueConsultInProgress = value;
    });
  };

  setIsDeclineButtonEnabled = (value: boolean): void => {
    runInAction(() => {
      this.store.isDeclineButtonEnabled = value;
    });
  };

  setCurrentConsultQueueId = (queueId: string | null): void => {
    runInAction(() => {
      this.store.currentConsultQueueId = queueId;
    });
  };

  setLastConsultDestination = (destination: {to: string; destinationType: string} | null): void => {
    runInAction(() => {
      this.store.lastConsultDestination = destination;
    });
  };

  setState = (state: ICustomState | IdleCode): void => {
    if ('reset' in state) {
      runInAction(() => {
        this.store.customState = null;
      });
      return;
    }
    if ('id' in state) {
      runInAction(() => {
        this.setCurrentState(state.id);
      });
    } else {
      runInAction(() => {
        this.store.customState = state;
      });
    }
  };

  setIncomingTaskCb = (callback: ({task}: {task: ITask}) => void): void => {
    this.onIncomingTask = callback;
  };

  setTaskRejected = (callback: ((task: ITask, reason: string) => void) | undefined): void => {
    this.onTaskRejected = callback;
  };

  setOutdialFailed = (callback: ((reason: string) => void) | undefined): void => {
    this.onOutdialFailed = callback;
  };

  setTaskAssigned = (callback: ((task: ITask) => void) | undefined): void => {
    this.onTaskAssigned = callback;
  };

  setTaskSelected = (callback: ((task: ITask, isClicked?: boolean) => void) | undefined): void => {
    if (callback && this.currentTask) {
      callback(this.currentTask);
    }
    this.onTaskSelected = callback;
  };

  setCCCallback = (event: CC_EVENTS | TASK_EVENTS, callback) => {
    if (!callback) return;
    this.store.logger.info(`CC-Widgets: setCCCallback(): registering CC event '${event}'`, {
      module: 'storeEventsWrapper.ts',
      method: 'setCCCallback',
    });
    this.store.cc.on(event, callback);
  };

  setTaskCallback = (event: TASK_EVENTS, callback, taskId: string, task?: ITask) => {
    if (!callback) return;
    const taskToRegister = task ?? this.store.taskList[taskId];
    if (!taskToRegister) return;
    this.store.logger?.info(`CC-Widgets: setTaskCallback(): registering task event '${event}'`, {
      module: 'storeEventsWrapper.ts',
      method: 'setTaskCallback',
    });
    taskToRegister.on(event, callback);
  };

  setAgentProfile = (profile: AgentLoginProfile) => {
    runInAction(() => {
      this.store.agentProfile = {
        ...this.store.agentProfile,
        profileType: profile.profileType || undefined,
        mmProfile: profile.mmProfile || undefined,
        orgId: profile.orgId || undefined,
        roles: profile.roles || undefined,
        deviceType: profile.deviceType || undefined,
        agentProfileID: profile.agentProfileID || undefined,
        agentSessionId: profile.agentSessionId || undefined,
        isTimeoutDesktopInactivityEnabled: profile.isTimeoutDesktopInactivityEnabled || undefined,
        timeoutDesktopInactivityMins: profile.timeoutDesktopInactivityMins || undefined,
      };
    });
  };

  removeCCCallback = (event: CC_EVENTS) => {
    this.store.logger.info(`CC-Widgets: removeCCCallback(): removing CC event '${event}'`, {
      module: 'storeEventsWrapper.ts',
      method: 'removeCCCallback',
    });
    this.store.cc.off(event);
  };

  removeTaskCallback = (event: TASK_EVENTS, callback, taskId: string, task?: ITask) => {
    if (!callback) return;
    const taskToDetach = task ?? this.store.taskList[taskId];
    if (!taskToDetach) return;
    this.store.logger?.info(`CC-Widgets: removeTaskCallback(): removing task event '${event}'`, {
      module: 'storeEventsWrapper.ts',
      method: 'removeTaskCallback',
    });
    taskToDetach.off(event, callback);
  };

  init(options: InitParams): Promise<void> {
    return this.store
      .init(options, this.setupIncomingTaskHandler)
      .then(() => this.applyAISummaryConfig())
      .catch((error) => {
        const err = error instanceof Error ? error : new Error(`Store initialization failed: ${String(error)}`);

        if (this.onErrorCallback) {
          this.onErrorCallback('Store', err);
        }

        throw err;
      });
  }

  registerCC = (webex?: WithWebex['webex']) => {
    return this.store.registerCC(webex).then(() => this.applyAISummaryConfig());
  };

  handleTaskRemove = (taskToRemove: ITask) => {
    if (taskToRemove) {
      const taskId = taskToRemove.data?.interactionId;
      this.clearTelephonyMuteCache(taskId);
      // Clean up accepted/dismissed campaign tracking now that the task is
      // fully removed (after wrapup).  This is safe because the task will
      // no longer render in any component.
      if (taskId && this.store.acceptedCampaignIds.has(taskId)) {
        this.removeAcceptedCampaign(taskId);
      }
      if (taskId && this.realtimeTranscriptionListeners[taskId]) {
        taskToRemove.off(CC_EVENTS.REAL_TIME_TRANSCRIPTION, this.realtimeTranscriptionListeners[taskId]);
        delete this.realtimeTranscriptionListeners[taskId];
      }
      taskToRemove.off(TASK_EVENTS.TASK_ASSIGNED, this.handleTaskAssigned);
      if (taskId && this.taskEndListeners[taskId]) {
        const {task: endTask, listener: endListener} = this.taskEndListeners[taskId];
        (endTask ?? taskToRemove).off(TASK_EVENTS.TASK_END, endListener);
        delete this.taskEndListeners[taskId];
      }
      taskToRemove.off(TASK_EVENTS.TASK_REJECT, (reason) => this.handleTaskReject(taskToRemove, reason));
      taskToRemove.off(TASK_EVENTS.TASK_OUTDIAL_FAILED, (reason) => this.handleOutdialFailed(reason));
      taskToRemove.off(TASK_EVENTS.TASK_UI_CONTROLS_UPDATED, this.handleUIControlsUpdated);
      if (taskId && this.wxAppMuteStateListeners[taskId]) {
        const {task: muteTask, listener: muteListener} = this.wxAppMuteStateListeners[taskId];
        (muteTask ?? taskToRemove).off(TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED, muteListener);
        delete this.wxAppMuteStateListeners[taskId];
      }
      taskToRemove.off(TASK_EVENTS.TASK_WRAPPEDUP, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONSULT_CREATED, this.handleConsultCreated);
      taskToRemove.off(TASK_EVENTS.TASK_OFFER_CONTACT, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONSULT_END, this.handleConsultEnd);
      taskToRemove.off(TASK_EVENTS.TASK_RECORDING_PAUSED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_RECORDING_RESUMED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONSULTING, this.handleConsulting);
      taskToRemove.off(TASK_EVENTS.TASK_OFFER_CONSULT, this.handleConsultOffer);
      taskToRemove.off(TASK_EVENTS.TASK_AUTO_ANSWERED, this.handleAutoAnswer);
      taskToRemove.off(TASK_EVENTS.TASK_CONSULT_ACCEPTED, this.handleConsultAccepted);
      taskToRemove.off(TASK_EVENTS.TASK_CONSULT_QUEUE_CANCELLED, this.handleConsultQueueCancelled);
      taskToRemove.off(TASK_EVENTS.TASK_SWITCH_CALL, this.handleSwitchCall);
      taskToRemove.off(TASK_EVENTS.TASK_HOLD, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_RESUME, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_ENDED, this.handleConferenceEnded);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_END_FAILED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_ESTABLISHING, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_FAILED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_PARTICIPANT_JOINED, this.handleConferenceStarted);
      taskToRemove.off(TASK_EVENTS.TASK_PARTICIPANT_LEFT, this.handleConferenceEnded);
      taskToRemove.off(TASK_EVENTS.TASK_PARTICIPANT_LEFT_FAILED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_STARTED, this.handleConferenceStarted);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_TRANSFERRED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CONFERENCE_TRANSFER_FAILED, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_POST_CALL_ACTIVITY, this.refreshTaskList);
      taskToRemove.off(TASK_EVENTS.TASK_CAMPAIGN_PREVIEW_RESERVATION, this.handleCampaignPreviewReservation);
      taskToRemove.off(TASK_EVENTS.TASK_CAMPAIGN_CONTACT_UPDATED, this.refreshTaskList);
      if (this.deviceType === DEVICE_TYPE_BROWSER) {
        taskToRemove.off(TASK_EVENTS.TASK_MEDIA, this.handleTaskMedia);
        this.setCallControlAudio(null);
      }

      if (taskId && this.realTimeAssistListeners[taskId]) {
        const {task: listenerTask, listener} = this.realTimeAssistListeners[taskId];
        (listenerTask ?? taskToRemove).off(SUGGESTED_RESPONSE_EVENT, listener);
        delete this.realTimeAssistListeners[taskId];
      }
      if (taskId && this.aiSummaryTaskListeners[taskId]) {
        const {task: listenerTask, summaryListener, enablementListener} = this.aiSummaryTaskListeners[taskId];
        listenerTask.off(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, summaryListener);
        listenerTask.off(TASK_EVENTS.TASK_FEATURE_ENABLEMENT, enablementListener);
        delete this.aiSummaryTaskListeners[taskId];
      }
      if (taskId && this.store.realTimeAssist && this.store.realTimeAssist[taskId]) {
        runInAction(() => {
          const next = {...this.store.realTimeAssist};
          delete next[taskId];
          this.store.realTimeAssist = next;
        });
      }
      if (taskId && this.store.aiSummaries[taskId]) {
        runInAction(() => {
          const next = {...this.store.aiSummaries};
          const receiver = next[taskId].receiver;
          const history = [...(receiver?.history ?? []), ...(receiver?.content ? [receiver.content] : [])];
          if (history.length) {
            next[taskId] = {
              receiver: {
                status: 'ready',
                history,
                cardFeedback: receiver?.cardFeedback,
                response: {...EMPTY_AI_SUMMARY_RESPONSE},
              },
            };
          } else {
            delete next[taskId];
          }
          this.store.aiSummaries = next;
        });
      }
    }

    runInAction(() => {
      if (taskToRemove) {
        const removedTaskId = taskToRemove.data?.interactionId;
        if (removedTaskId && this.store.currentTask?.data?.interactionId === removedTaskId) {
          this.store.realtimeTranscriptionData = [];
        }
      }
      if (taskToRemove && this.store.currentTask?.data.interactionId === taskToRemove.data.interactionId) {
        this.setCurrentTask(null);
        this.setIsMuted(false);
      }

      this.setState({
        reset: true,
      });
      this.refreshTaskList();
    });
  };

  handleTaskMuteState = (task: ITask): void => {
    const isTelephony = task?.data?.interaction?.mediaType === MEDIA_TYPE_TELEPHONY_LOWER;

    // Each new telephony offer starts unmuted on Webex App / WebRTC media.
    // Widgets track mute locally in store.isMuted — reset so a prior call's mute
    // state does not leak into the next interaction (WXCC-6026 wxApp thick-client).
    // Background offers must not clobber mute for the currently engaged call.
    if (!isTelephony) {
      return;
    }

    const incomingId = task.data?.interactionId;
    const currentId = this.currentTask?.data?.interactionId;

    if (!currentId || currentId === incomingId) {
      this.setIsMuted(false);
    }
  };

  /**
   * Checks if a task is a campaign preview interaction.
   * Matches agent desktop logic that checks both outboundType and campaignType.
   */
  private isCampaignPreview = (task: ITask): boolean => {
    const outboundType = task.data.interaction.outboundType ?? '';
    const cpd = task.data.interaction.callProcessingDetails as unknown as
      | Record<string, string | undefined>
      | undefined;
    const campaignType = cpd?.campaignType ?? '';

    return (
      CAMPAIGN_PREVIEW_OUTBOUND_TYPES.includes(outboundType) || CAMPAIGN_PREVIEW_CAMPAIGN_TYPES.includes(campaignType)
    );
  };

  /**
   * Handles the campaign preview reservation event (agent accepted the preview).
   * Transitions state from RESERVED to ENGAGED, matching agent desktop behavior.
   */
  addAcceptedCampaign = (interactionId: string): void => {
    runInAction(() => {
      this.store.acceptedCampaignIds = new Set(this.store.acceptedCampaignIds).add(interactionId);
    });
  };

  removeAcceptedCampaign = (interactionId: string): void => {
    runInAction(() => {
      const next = new Set(this.store.acceptedCampaignIds);
      next.delete(interactionId);
      this.store.acceptedCampaignIds = next;
    });
  };

  setShowE911Modal = (value: boolean): void => {
    runInAction(() => {
      this.store.showE911Modal = value;
    });
  };

  setIsEmergencyModalAlreadyDisplayed = (value: boolean): void => {
    runInAction(() => {
      this.store.isEmergencyModalAlreadyDisplayed = value;
    });
  };

  fetchUserPreferences = async (): Promise<void> => {
    try {
      if (!this.store.cc.userPreference) {
        this.store.logger.warn('CC-Widgets: fetchUserPreferences(): userPreference service not available', {
          module: 'storeEventsWrapper.ts',
          method: 'fetchUserPreferences',
        });
        throw new Error('userPreference service not available');
      }

      let response;
      try {
        response = await this.store.cc.userPreference.getUserPreference();
      } catch (getError) {
        if ((getError as {statusCode?: number})?.statusCode === 404) {
          // First-time user: no preference record has been created yet. This is not a failure -
          // treat it the same as "not yet acknowledged" so the E911 modal can still be shown.
          this.store.logger.info('CC-Widgets: fetchUserPreferences(): no user preference record exists yet', {
            module: 'storeEventsWrapper.ts',
            method: 'fetchUserPreferences',
          });
          runInAction(() => {
            this.store.isEmergencyModalAlreadyDisplayed = false;
          });

          return;
        }

        throw getError;
      }

      // The SDK returns the persisted desktopPreference JSON string nested under `preferences`,
      // not as a top-level field - see CAI-7906.
      const desktopPrefString = response?.preferences?.desktopPreference;

      let isEmergencyModalAlreadyDisplayed = false;

      if (desktopPrefString) {
        try {
          const desktopPref = JSON.parse(desktopPrefString) as DesktopPreference;
          isEmergencyModalAlreadyDisplayed = desktopPref.isEmergencyModalAlreadyDisplayed ?? false;
        } catch (parseError) {
          this.store.logger.error('CC-Widgets: fetchUserPreferences(): failed to parse desktopPreference', {
            module: 'storeEventsWrapper.ts',
            method: 'fetchUserPreferences',
            error: parseError,
          });
        }
      }

      runInAction(() => {
        this.store.isEmergencyModalAlreadyDisplayed = isEmergencyModalAlreadyDisplayed;
      });
    } catch (error) {
      this.store.logger.error('CC-Widgets: fetchUserPreferences(): failed to fetch user preferences', {
        module: 'storeEventsWrapper.ts',
        method: 'fetchUserPreferences',
        error,
      });
      throw error;
    }
  };

  updateEmergencyModalAcknowledgment = async (): Promise<void> => {
    try {
      if (!this.store.cc.userPreference) {
        this.store.logger.warn(
          'CC-Widgets: updateEmergencyModalAcknowledgment(): userPreference service not available',
          {
            module: 'storeEventsWrapper.ts',
            method: 'updateEmergencyModalAcknowledgment',
          }
        );
        throw new Error('userPreference service not available');
      }

      let response;
      let hasExistingRecord = true;
      try {
        response = await this.store.cc.userPreference.getUserPreference();
      } catch (getError) {
        if ((getError as {statusCode?: number})?.statusCode === 404) {
          // First-time user: no preference record exists yet, so there's nothing to merge and
          // no userId to reuse. Fall through and create the record below.
          hasExistingRecord = false;
        } else {
          throw getError;
        }
      }

      // The SDK returns the persisted desktopPreference JSON string nested under `preferences`,
      // not as a top-level field - see CAI-7906.
      const existingDesktopPrefString = response?.preferences?.desktopPreference;

      let existingDesktopPref: DesktopPreference = {};
      if (existingDesktopPrefString) {
        try {
          existingDesktopPref = JSON.parse(existingDesktopPrefString) as DesktopPreference;
        } catch (parseError) {
          this.store.logger.error(
            'CC-Widgets: updateEmergencyModalAcknowledgment(): failed to parse existing desktopPreference',
            {
              module: 'storeEventsWrapper.ts',
              method: 'updateEmergencyModalAcknowledgment',
              error: parseError,
            }
          );
        }
      }

      const desktopPreference = JSON.stringify({
        ...existingDesktopPref,
        isEmergencyModalAlreadyDisplayed: true,
      });

      if (hasExistingRecord) {
        await this.store.cc.userPreference.updateUserPreference(response?.userId, {
          desktopPreference,
        });
      } else {
        // createUserPreference's userId must be the CI user id, not the CC agentId - they can
        // differ (see the existing-record update path above, which uses response.userId for the
        // same reason). There's no existing preference record to read the CI id from here, so
        // pull it from the underlying webex SDK instead of guessing with store.agentId.
        // @ts-expect-error - webex internal device API not typed
        const ciUserId: string = this.store.cc.webex.internal.device.userId;

        await this.store.cc.userPreference.createUserPreference({
          userId: ciUserId,
          desktopPreference,
        });
      }

      runInAction(() => {
        this.store.isEmergencyModalAlreadyDisplayed = true;
        this.store.showE911Modal = false;
      });

      this.store.logger.info(
        'CC-Widgets: updateEmergencyModalAcknowledgment(): successfully updated emergency modal acknowledgment',
        {
          module: 'storeEventsWrapper.ts',
          method: 'updateEmergencyModalAcknowledgment',
        }
      );
    } catch (error) {
      this.store.logger.error('CC-Widgets: updateEmergencyModalAcknowledgment(): failed to update user preferences', {
        module: 'storeEventsWrapper.ts',
        method: 'updateEmergencyModalAcknowledgment',
        error,
      });
      throw error;
    }
  };

  handleCampaignPreviewReservation = (event: ITask) => {
    const isCampaignPreview = this.isCampaignPreview(event);

    runInAction(() => {
      if (isCampaignPreview) {
        this.setState({
          developerName: RESERVED_LABEL,
          name: RESERVED_USERNAME,
        });
      } else {
        this.setState({
          developerName: ENGAGED_LABEL,
          name: ENGAGED_USERNAME,
        });
      }
    });
    this.refreshTaskList();
  };

  handleTaskEnd = (endedTask: ITask) => {
    this.setIsDeclineButtonEnabled(false);
    if (this.currentTask?.data?.interactionId === endedTask?.data?.interactionId) {
      this.setIsMuted(false);
    }
    this.scheduleTaskListRefresh();
  };

  handleTaskAssigned = (event) => {
    const task = event;
    if (this.onTaskAssigned) {
      this.onTaskAssigned(task);
    }
    runInAction(() => {
      // For accepted campaign previews (state !== 'new'), record acceptance
      // before promoting to currentTask so setCurrentTask allows it through.
      if (this.isCampaignPreview(task) && task.data.interaction.state !== 'new') {
        this.addAcceptedCampaign(task.data.interactionId);
      }

      this.setCurrentTask(task);

      // Pending (state 'new') campaign previews keep agent in RESERVED
      if (this.isCampaignPreview(task) && task.data.interaction.state === 'new') {
        this.setState({
          developerName: RESERVED_LABEL,
          name: RESERVED_USERNAME,
        });
      } else {
        this.setState({
          developerName: ENGAGED_LABEL,
          name: ENGAGED_USERNAME,
        });
      }
    });
  };

  handleTaskMedia = (track) => {
    this.setCallControlAudio(new MediaStream([track]));
  };

  handleRealTimeAssist = (interactionId: string, payload: RealTimeAssistPayload) => {
    if (!interactionId || !payload?.data) return;
    runInAction(() => {
      const current = (this.store.realTimeAssist && this.store.realTimeAssist[interactionId]) || [];
      this.store.realTimeAssist = {
        ...(this.store.realTimeAssist || {}),
        [interactionId]: [...current, payload],
      };
    });
  };

  clearRealTimeAssist = (interactionId: string): void => {
    if (!interactionId) return;
    runInAction(() => {
      if (this.store.realTimeAssist?.[interactionId]) {
        const next = {...this.store.realTimeAssist};
        delete next[interactionId];
        this.store.realTimeAssist = next;
      }
    });
  };

  // Case to handle multi session
  handleConsultCreated = () => {
    this.refreshTaskList();
    this.setConsultStartTimeStamp(Date.now());
  };

  handleConsulting = () => {
    this.refreshTaskList();
    this.setConsultStartTimeStamp(Date.now());
  };

  handleConsultEnd = () => {
    this.setIsQueueConsultInProgress(false);
    this.setCurrentConsultQueueId(null);
    this.setLastConsultDestination(null);
    this.setConsultStartTimeStamp(null);
    this.scheduleTaskListRefresh();
  };

  handleConsultOffer = () => {
    this.refreshTaskList();
  };

  handleAutoAnswer = () => {
    this.setIsDeclineButtonEnabled(true);
    this.refreshTaskList();
  };

  handleConsultAccepted = (event) => {
    const task = event;
    runInAction(() => {
      this.refreshTaskList();
      this.setConsultStartTimeStamp(Date.now());
      this.setState({
        developerName: ENGAGED_LABEL,
        name: ENGAGED_USERNAME,
      });
      if (this.deviceType === DEVICE_TYPE_BROWSER) {
        task.on(TASK_EVENTS.TASK_MEDIA, this.handleTaskMedia);
      }
    });
  };

  handleConsultQueueCancelled = () => {
    this.setIsQueueConsultInProgress(false);
    this.setCurrentConsultQueueId(null);
    this.setLastConsultDestination(null);
    this.setConsultStartTimeStamp(null);
    this.refreshTaskList();
  };

  handleConferenceStarted = () => {
    runInAction(() => {
      this.setIsQueueConsultInProgress(false);
      this.setCurrentConsultQueueId(null);
      this.setLastConsultDestination(null);
      this.setConsultStartTimeStamp(null);
    });
    this.refreshTaskList();
  };

  handleConferenceEnded = () => {
    this.refreshTaskList();
  };

  /**
   * Register all task event listeners
   * @param task - The task to register event listeners for
   */
  handleUIControlsUpdated = () => {
    this.refreshTaskList();
  };

  handleWxAppMuteStateUpdated = (payload: {muted: boolean}, task: ITask) => {
    if (this.currentTask?.data?.interactionId === task.data?.interactionId) {
      this.setIsMuted(payload.muted);
    }
  };

  handleSwitchCall = () => {
    this.refreshTaskList();
  };

  private registerTaskEventListeners = (task: ITask): void => {
    const taskId = task.data?.interactionId;
    if (taskId) {
      const existingEnd = this.taskEndListeners[taskId];
      if (existingEnd?.task !== task) {
        existingEnd?.task?.off(TASK_EVENTS.TASK_END, existingEnd.listener);
        const endListener = () => this.handleTaskEnd(task);
        this.taskEndListeners[taskId] = {task, listener: endListener};
        task.on(TASK_EVENTS.TASK_END, endListener);
      }
    } else {
      task.on(TASK_EVENTS.TASK_END, () => this.handleTaskEnd(task));
    }
    task.on(TASK_EVENTS.TASK_ASSIGNED, this.handleTaskAssigned);
    task.on(TASK_EVENTS.TASK_REJECT, (reason) => this.handleTaskReject(task, reason));
    task.on(TASK_EVENTS.TASK_OUTDIAL_FAILED, (reason) => this.handleOutdialFailed(reason));

    // SDK-computed UI control updates
    task.on(TASK_EVENTS.TASK_UI_CONTROLS_UPDATED, this.handleUIControlsUpdated);

    // Renamed events (SDK names)
    task.on(TASK_EVENTS.TASK_WRAPPEDUP, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONSULT_CREATED, this.handleConsultCreated);
    task.on(TASK_EVENTS.TASK_OFFER_CONTACT, this.refreshTaskList);

    // Fix: wire handleConsultEnd (was dead code — previously wired to refreshTaskList)
    task.on(TASK_EVENTS.TASK_CONSULT_END, this.handleConsultEnd);

    // Fix: correct event names
    task.on(TASK_EVENTS.TASK_RECORDING_PAUSED, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_RECORDING_RESUMED, this.refreshTaskList);

    task.on(TASK_EVENTS.TASK_AUTO_ANSWERED, this.handleAutoAnswer);
    task.on(TASK_EVENTS.TASK_CONSULTING, this.handleConsulting);
    task.on(TASK_EVENTS.TASK_CONSULT_ACCEPTED, this.handleConsultAccepted);
    task.on(TASK_EVENTS.TASK_CONSULT_QUEUE_CANCELLED, this.handleConsultQueueCancelled);
    task.on(TASK_EVENTS.TASK_PARTICIPANT_JOINED, this.handleConferenceStarted);
    task.on(TASK_EVENTS.TASK_CONFERENCE_STARTED, this.handleConferenceStarted);
    task.on(TASK_EVENTS.TASK_CONFERENCE_ENDED, this.handleConferenceEnded);
    task.on(TASK_EVENTS.TASK_PARTICIPANT_LEFT, this.handleConferenceEnded);
    task.on(TASK_EVENTS.TASK_OFFER_CONSULT, this.handleConsultOffer);

    task.on(TASK_EVENTS.TASK_SWITCH_CALL, this.handleSwitchCall);
    task.on(TASK_EVENTS.TASK_HOLD, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_RESUME, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_POST_CALL_ACTIVITY, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONFERENCE_ESTABLISHING, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONFERENCE_FAILED, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONFERENCE_END_FAILED, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_PARTICIPANT_LEFT_FAILED, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONFERENCE_TRANSFERRED, this.refreshTaskList);
    task.on(TASK_EVENTS.TASK_CONFERENCE_TRANSFER_FAILED, this.refreshTaskList);

    // Campaign preview: transition RESERVED → ENGAGED when the agent accepts
    task.on(TASK_EVENTS.TASK_CAMPAIGN_PREVIEW_RESERVATION, this.handleCampaignPreviewReservation);
    task.on(TASK_EVENTS.TASK_CAMPAIGN_CONTACT_UPDATED, this.refreshTaskList);

    if (taskId) {
      const existingMute = this.wxAppMuteStateListeners[taskId];
      if (existingMute?.task !== task) {
        existingMute?.task?.off(TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED, existingMute.listener);
        const wxAppMuteListener = (payload: {muted: boolean}) => this.handleWxAppMuteStateUpdated(payload, task);
        this.wxAppMuteStateListeners[taskId] = {task, listener: wxAppMuteListener};
        task.on(TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED, wxAppMuteListener);
      }
    }
    if (taskId && !this.realtimeTranscriptionListeners[taskId]) {
      this.realtimeTranscriptionListeners[taskId] = (payload: RealTimeTranscriptionEventPayload) =>
        this.handleRealtimeTranscription(payload);
    }
    if (taskId && this.realtimeTranscriptionListeners[taskId]) {
      task.on(CC_EVENTS.REAL_TIME_TRANSCRIPTION, this.realtimeTranscriptionListeners[taskId]);
    }

    if (this.deviceType === DEVICE_TYPE_BROWSER) {
      task.on(TASK_EVENTS.TASK_MEDIA, this.handleTaskMedia);
    }

    // Avoid duplicate registration when this method is re-entered for the same
    // task, but do rebind when task:hydrate / task:merged supplies a
    // replacement object for the same interaction.
    if (taskId) {
      const existing = this.realTimeAssistListeners[taskId];
      if (existing?.task !== task) {
        existing?.task?.off(SUGGESTED_RESPONSE_EVENT, existing.listener);
        const listener = (payload: RealTimeAssistPayload) => this.handleRealTimeAssist(taskId, payload);
        this.realTimeAssistListeners[taskId] = {task, listener};
        task.on(SUGGESTED_RESPONSE_EVENT, listener);
      }
      const existingSummary = this.aiSummaryTaskListeners[taskId];
      if (existingSummary?.task !== task) {
        existingSummary?.task.off(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, existingSummary.summaryListener);
        existingSummary?.task.off(TASK_EVENTS.TASK_FEATURE_ENABLEMENT, existingSummary.enablementListener);
        // Receiver summaries are pushed regardless of this agent's feature enablement.
        const summaryListener = (payload: AISummary) => {
          const interactionId = task.data.interactionId;
          const previous = this.store.aiSummaries[interactionId]?.receiver;
          const received = [...(previous?.history ?? []), ...(previous?.content ? [previous.content] : [])];
          if (
            received.some(
              (summary) =>
                summary === payload ||
                (Boolean(payload.adaptiveCardId) &&
                  Number.isFinite(payload.timestamp) &&
                  summary.conversationId === payload.conversationId &&
                  summary.adaptiveCardId === payload.adaptiveCardId &&
                  summary.timestamp === payload.timestamp)
            )
          ) {
            return;
          }
          runInAction(() => {
            this.store.aiSummaries = {
              ...this.store.aiSummaries,
              [interactionId]: {
                ...this.store.aiSummaries[interactionId],
                receiver: {
                  status: 'ready',
                  content: payload,
                  history: received,
                  cardFeedback: previous?.cardFeedback,
                  response: {
                    ...EMPTY_AI_SUMMARY_RESPONSE,
                    summary: payload.summaryText ?? '',
                    state: 'DEFAULT',
                    numberOfTimesViewed: 1,
                  },
                  action: isSecondaryAgent(task) ? 'CONSULT' : 'TRANSFER',
                },
              },
            };
          });
        };
        const enablementListener = (payload: AISummaryFeatureEnablement) => {
          if (payload.interactionId !== taskId) return;
          const entry = this.aiSummaryTaskListeners[taskId];
          if (entry?.task !== task) return;
          entry.liveEnablement = payload;
          this.applyAISummaryEnablement(task, payload);
          this.refreshTaskList();
        };
        const liveEnablement = existingSummary?.liveEnablement;
        this.aiSummaryTaskListeners[taskId] = {task, summaryListener, enablementListener, liveEnablement};
        task.on(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, summaryListener);
        task.on(TASK_EVENTS.TASK_FEATURE_ENABLEMENT, enablementListener);
        if (liveEnablement) this.applyAISummaryEnablement(task, liveEnablement);
        this.applyAISummaryConfig(taskId);
      }
    }
  };

  handleIncomingTask = (event) => {
    const task: ITask = event;

    // Register all task event listeners
    this.registerTaskEventListeners(task);

    // In case of consulting we check if the task is already in the task list
    // If it is, we dont have to send the incoming task callback
    if (this.onIncomingTask && !this.taskList[task.data.interactionId]) {
      this.onIncomingTask({task});
      this.handleTaskMuteState(task);
    }

    // We should update the task list in the store after sending the incoming task callback
    this.refreshTaskList();
  };

  /**
   * Handles the initial arrival of a campaign task.
   * The SDK emits TASK_CAMPAIGN_PREVIEW_RESERVATION for all campaign types.
   * Only standard and direct preview campaigns should enter RESERVED state
   * (the agent must explicitly accept/skip the preview contact).
   * Predictive and progressive campaigns go straight to the regular flow —
   * they will transition directly to ENGAGED via handleTaskAssigned.
   */
  handleIncomingCampaignPreview = (event: ITask) => {
    const task: ITask = event;

    this.registerTaskEventListeners(task);

    if (this.onIncomingTask && !this.taskList[task.data.interactionId]) {
      this.onIncomingTask({task});
      this.handleTaskMuteState(task);
    }

    // Only standard/direct preview campaigns enter RESERVED state.
    // Predictive and progressive campaigns skip RESERVED and will
    // transition to ENGAGED when handleTaskAssigned fires.
    if (this.isCampaignPreview(task)) {
      runInAction(() => {
        this.setState({
          developerName: RESERVED_LABEL,
          name: RESERVED_USERNAME,
        });
      });
    }

    this.refreshTaskList();
  };

  // V1 emits this payload on agent:stateChange and again on agent:stateChangeSuccess.
  // V2 emits it only on agent:stateChangeSuccess, once per channel, with channelStates.
  // The success listener below ignores payloads without channelStates, so a V1 change is applied once.
  handleStateChange = (data) => {
    this.store.logger.info('CC-Widgets: handleStateChange(): agent state changed', {
      module: 'storeEventsWrapper.ts',
      method: 'handleStateChange',
    });
    if (data && typeof data === 'object' && data.type === 'AgentStateChangeSuccess') {
      if (
        data.agentSessionId &&
        this.store.wellnessAgentSessionId &&
        data.agentSessionId !== this.store.wellnessAgentSessionId
      ) {
        this.store.logger.warn('CC-Widgets: ignored stale legacy agent state update', {
          module: 'storeEventsWrapper.ts',
          method: 'handleStateChange',
        });
        return;
      }
      if (data.channelStates) {
        this.applyPrimaryChannelState(data.channelStates);
        return;
      }
      this.setCurrentState(data.auxCodeId?.trim() !== '' ? data.auxCodeId : DEFAULT_CODE);

      this.setLastStateChangeTimestamp(data.lastStateChangeTimestamp);
      this.setLastIdleCodeChangeTimestamp(data.lastIdleCodeChangeTimestamp);
      runInAction(() => {
        this.store.legacyAgentState = data.subStatus || '';
        this.store.legacyAuxCodeId = data.auxCodeId?.trim() || DEFAULT_CODE;
      });
    }
  };

  // V2: currentState and the legacy fields stay on the primary channel. A per-channel
  // success carries that channel's aux code at the top level, which is not the session state.
  handleGranularStateChangeSuccess = (data) => {
    if (data && typeof data === 'object' && data.channelStates) this.handleStateChange(data);
  };

  private applyPrimaryChannelState = (channelStates: ChannelStates) => {
    this.setChannelStates(channelStates);
    const primary = getPrimaryChannelState(channelStates);
    if (!primary) return;
    const auxCodeId = primary.auxCodeId?.trim();
    this.setCurrentState(auxCodeId ? auxCodeId : DEFAULT_CODE);
    if (typeof primary.stateChangeTimestamp === 'number') {
      this.setLastStateChangeTimestamp(primary.stateChangeTimestamp);
    }
    if (typeof primary.lastIdleCodeChangeTimestamp === 'number') {
      this.setLastIdleCodeChangeTimestamp(primary.lastIdleCodeChangeTimestamp);
    }
    runInAction(() => {
      this.store.legacyAgentState = primary.agentState || '';
      this.store.legacyAuxCodeId = auxCodeId || DEFAULT_CODE;
    });
  };

  handleMultiLoginCloseSession = (data) => {
    this.store.logger.info('CC-Widgets: handleMultiLoginCloseSession(): multi-login alert', {
      module: 'storeEventsWrapper.ts',
      method: 'handleMultiLoginCloseSession',
    });
    if (data && typeof data === 'object' && data.type === 'AgentMultiLoginCloseSession') {
      if (data.agentSessionId && data.agentSessionId === this.store.wellnessAgentSessionId) {
        this.resetWellnessSession();
      }
      // Don't show the multi-login modal if there's an active task
      // The modal blocks UI interactions and should not interfere with task handling
      if (this.currentTask) {
        this.store.logger.info('CC-Widgets: handleMultiLoginCloseSession(): skipping alert due to active task', {
          module: 'storeEventsWrapper.ts',
          method: 'handleMultiLoginCloseSession',
        });
        return;
      }
      this.setShowMultipleLoginAlert(true);
    }
  };

  handleTaskMerged = (event) => {
    const task = event;
    this.registerTaskEventListeners(task);
    this.refreshTaskList();
  };

  private getTaskInteractionId = (task: ITask | null | undefined): string | undefined => {
    return (
      task?.data?.interactionId ??
      // SDK task-class mode compatibility
      (task as ITask & {getInteractionId?: () => string})?.getInteractionId?.() ??
      (task as ITask & {getInteraction?: () => {id?: string}})?.getInteraction?.()?.id
    );
  };

  private getTaskInteractionState = (task: ITask | null | undefined): string | undefined => {
    return (
      task?.data?.interaction?.state ??
      // SDK task-class mode compatibility
      (task as ITask & {getInteractionState?: () => string})?.getInteractionState?.() ??
      (task as ITask & {getInteraction?: () => {state?: string}})?.getInteraction?.()?.state
    );
  };

  handleMultiLoginHydrate = (event) => {
    const task = event as ITask;
    if (!task) {
      this.store.logger.warn('CC-Widgets: handleMultiLoginHydrate(): task payload missing', {
        module: 'storeEventsWrapper.ts',
        method: 'handleMultiLoginHydrate',
      });
      return;
    }

    const interactionId = this.getTaskInteractionId(task);
    const interactionState = this.getTaskInteractionState(task);

    if (interactionId && this.store.taskList[interactionId] && interactionState === 'new') {
      return;
    }

    this.registerTaskEventListeners(task);

    // Mark accepted campaign previews BEFORE refreshTaskList so that
    // setCurrentTask's isPendingPreview guard allows them through.
    if (this.isCampaignPreview(task) && task.data.interaction.state !== 'new') {
      this.addAcceptedCampaign(task.data.interactionId);
    }

    this.refreshTaskList();
    this.handleTaskAssigned(task);
  };

  handleTaskHydrate = (event) => {
    const task = event;

    // Register all task event listeners
    this.registerTaskEventListeners(task);

    // Mark accepted campaign previews BEFORE refreshTaskList so that
    // setCurrentTask's isPendingPreview guard allows them through when
    // refreshTaskList internally promotes a task from the task list.
    if (this.isCampaignPreview(task) && task.data.interaction.state !== 'new') {
      this.addAcceptedCampaign(task.data.interactionId);
    }

    this.refreshTaskList();

    this.setCurrentTask(task);
    if (task.data.interaction.state === 'consulting') {
      if (task.data.isConsulted) {
        // this.setConsultAccepted(true);
      }
      this.setConsultStartTimeStamp(Date.now());
    }

    if (this.isCampaignPreview(task) && task.data.interaction.state === 'new') {
      this.setState({
        developerName: RESERVED_LABEL,
        name: RESERVED_USERNAME,
      });
    } else if (this.isCampaignPreview(task)) {
      this.setState({
        developerName: ENGAGED_LABEL,
        name: ENGAGED_USERNAME,
      });
    } else if (
      (['wrapUp', 'connected'].includes(task.data.interaction.state) && !task.data.isConsulted) ||
      task.data.wrapUpRequired
    ) {
      this.setState({
        developerName: ENGAGED_LABEL,
        name: ENGAGED_USERNAME,
      });
    }

    const {interaction} = task.data;
    const {isTerminated} = interaction;

    // Update call control states
    if (isTerminated) {
      if (!task.data.wrapUpRequired) {
        this.setState({reset: true});
      }

      return;
    }
  };

  handleTaskReject = (task: ITask, reason: string) => {
    if (this.onTaskRejected) {
      this.onTaskRejected(task, reason || 'No reason provided');
    }
    this.refreshTaskList();
  };

  handleOutdialFailed = (reason: string) => {
    if (this.onOutdialFailed) {
      this.onOutdialFailed(reason || 'No reason provided');
    }
  };

  handleRealtimeTranscription = (payload: RealTimeTranscriptionEventPayload) => {
    const transcriptData = payload.data;
    if (!transcriptData?.messageId) return;

    const content = transcriptData.content || '';
    if (!content) return;

    const role = transcriptData.role.toUpperCase();
    const publishTimestampRaw = transcriptData.publishTimestamp;
    const publishTimestamp =
      typeof publishTimestampRaw === 'number'
        ? publishTimestampRaw
        : Number.parseInt(`${publishTimestampRaw || Date.now()}`, 10);
    const normalizedPublishTimestamp = Number.isNaN(publishTimestamp) ? Date.now() : publishTimestamp;

    runInAction(() => {
      const transcriptLines = this.store.realtimeTranscriptionData || [];
      const newTranscriptData = {
        ...transcriptData,
        role,
        content,
        publishTimestamp: normalizedPublishTimestamp,
      };
      const hasExistingLine = transcriptLines.some((line) => line.messageId === transcriptData.messageId);

      this.store.realtimeTranscriptionData = hasExistingLine
        ? transcriptLines.map((line) =>
            line.messageId === transcriptData.messageId ? {...line, ...newTranscriptData} : line
          )
        : [...transcriptLines, newTranscriptData];
    });
  };

  getBuddyAgents = async (actionOrMediaType?: string): Promise<Array<BuddyDetails>> => {
    try {
      const isAction = actionOrMediaType === 'Consult' || actionOrMediaType === 'Transfer';
      const taskMediaType = getSupportedMediaType(this.currentTask?.data?.interaction?.mediaType);
      const mediaType = isAction ? taskMediaType : (getSupportedMediaType(actionOrMediaType) ?? taskMediaType);
      const response = await this.store.cc.getBuddyAgents(
        isAction
          ? {
              action: actionOrMediaType,
              ...(mediaType ? {mediaType} : {}),
            }
          : {
              mediaType: mediaType ?? MEDIA_TYPE_TELEPHONY_LOWER,
              state: AGENT_STATE_AVAILABLE,
            }
      );
      return 'data' in response ? response.data.agentList : [];
    } catch (error) {
      this.store.logger.error('Error fetching buddy agents:', error);
      throw error;
    }
  };

  getQueues = async (
    mediaTypeOrParams?: string | ContactServiceQueueSearchParams,
    legacyParams?: ContactServiceQueueSearchParams
  ): Promise<ContactServiceQueuesResponse> => {
    try {
      const usesLegacyMediaSignature = typeof mediaTypeOrParams === 'string' || legacyParams !== undefined;
      const params = typeof mediaTypeOrParams === 'string' ? legacyParams : (mediaTypeOrParams ?? legacyParams);
      const mediaType =
        typeof mediaTypeOrParams === 'string' ? mediaTypeOrParams : this.currentTask?.data?.interaction?.mediaType;
      const supportedMediaType = getSupportedMediaType(mediaType);
      const taskFilter =
        usesLegacyMediaSignature || (supportedMediaType && supportedMediaType !== 'telephony')
          ? getQueueChannelFilter(mediaType)
          : undefined;
      const filter = taskFilter && params?.filter ? `${taskFilter};${params.filter}` : (taskFilter ?? params?.filter);

      return await this.store.cc.getQueues({
        ...(params ?? {}),
        ...(filter !== undefined ? {filter} : {}),
      });
    } catch (error) {
      this.store.logger.error('Error fetching queues:', error);
      throw error;
    }
  };

  getEntryPoints = async (params?: EntryPointSearchParams): Promise<EntryPointListResponse> => {
    try {
      const response: EntryPointListResponse = await this.store.cc.getEntryPoints(params);
      return response;
    } catch (error) {
      this.store.logger.error('Error fetching entry points:', error);
      throw error;
    }
  };

  getAddressBookEntries = async (params?: AddressBookEntrySearchParams): Promise<AddressBookEntriesResponse> => {
    try {
      if (!this.store.isAddressBookEnabled) {
        return {data: [], meta: {page: 0, totalPages: 0}};
      }
      const response: AddressBookEntriesResponse = await this.store.cc.addressBook.getEntries(params ?? {});
      return response;
    } catch (error) {
      this.store.logger.error('Error fetching address book entries:', error);
      throw error;
    }
  };

  getAccessToken = async (): Promise<string> => {
    try {
      // @ts-expect-error - webex credentials API not typed
      const tokenInfo = await this.store.cc.webex.credentials.getUserToken();
      return tokenInfo.access_token;
    } catch (error) {
      this.store.logger.error('CC-Widgets: getAccessToken(): failed to get access token', {
        module: 'storeEventsWrapper.ts',
        method: 'getAccessToken',
        error,
      });
      throw error;
    }
  };

  cleanUpStore = () => {
    this.store.logger.info('CC-Widgets: cleanUpStore(): resetting store on logout', {
      module: 'storeEventsWrapper.ts',
      method: 'cleanUpStore',
    });
    runInAction(() => {
      this.setIsAgentLoggedIn(false);
      this.setDeviceType('AGENT_DN');
      this.setDialNumber('');
      this.setCurrentTask(null);
      this.refreshTaskList();
      this.setLastStateChangeTimestamp(undefined);
      this.setLastIdleCodeChangeTimestamp(undefined);
      this.setChannelStates({});
      this.setShowMultipleLoginAlert(false);
      this.setConsultStartTimeStamp(undefined);
      this.setTeamId('');
      this.setDigitalChannelsInitialized(false);
      this.store.realtimeTranscriptionData = [];
      this.store.acceptedCampaignIds = new Set();
      this.realtimeTranscriptionListeners = {};
      this.setLastConsultDestination(null);
      this.setShowE911Modal(false);
      this.setIsEmergencyModalAlreadyDisplayed(false);
      this.store.realTimeAssist = {};
      this.realTimeAssistListeners = {};
      this.resetWellnessSession();

      Object.values(this.aiSummaryTaskListeners).forEach(({task, summaryListener, enablementListener}) => {
        task.off(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, summaryListener);
        task.off(TASK_EVENTS.TASK_FEATURE_ENABLEMENT, enablementListener);
      });
      this.aiSummaryTaskListeners = {};
      this.store.aiSummaries = {};
    });
  };

  setupIncomingTaskHandler = (ccSDK: IContactCenter) => {
    let listenersAdded = false;

    const handleLogOut = () => {
      this.store.logger.log('CC-Widgets: setupIncomingTaskHandler(): logging out agent', {
        module: 'storeEventsWrapper.ts',
        method: 'setupIncomingTaskHandler#handleLogOut',
      });
      this.cleanUpStore();
      this.setAgentProfile({});
      removeEventListeners();
      listenersAdded = false;
    };

    const addEventListeners = () => {
      this.store.logger.info('CC-Widgets: setupIncomingTaskHandler(): adding CC SDK listeners', {
        module: 'storeEventsWrapper.ts',
        method: 'setupIncomingTaskHandler#addEventListeners',
      });
      ccSDK.on(TASK_EVENTS.TASK_HYDRATE, this.handleTaskHydrate);
      ccSDK.on(TASK_MULTI_LOGIN_HYDRATE, this.handleMultiLoginHydrate);
      ccSDK.on(CC_EVENTS.AGENT_STATE_CHANGE, this.handleStateChange);
      ccSDK.on(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS, this.handleGranularStateChangeSuccess);
      ccSDK.on(TASK_EVENTS.TASK_INCOMING, this.handleIncomingTask);
      ccSDK.on(TASK_EVENTS.TASK_CAMPAIGN_PREVIEW_RESERVATION, this.handleIncomingCampaignPreview);
      ccSDK.on(TASK_EVENTS.TASK_MERGED, this.handleTaskMerged);
      ccSDK.on(CC_EVENTS.AGENT_MULTI_LOGIN, this.handleMultiLoginCloseSession);
      ccSDK.on(CC_EVENTS.AGENT_LOGOUT_SUCCESS, handleLogOut);
    };

    const removeEventListeners = () => {
      this.store.logger.info('CC-Widgets: setupIncomingTaskHandler(): removing CC SDK listeners', {
        module: 'storeEventsWrapper.ts',
        method: 'setupIncomingTaskHandler#removeEventListeners',
      });
      ccSDK.off(TASK_EVENTS.TASK_HYDRATE, this.handleTaskHydrate);
      ccSDK.off(TASK_MULTI_LOGIN_HYDRATE, this.handleMultiLoginHydrate);
      ccSDK.off(CC_EVENTS.AGENT_STATE_CHANGE, this.handleStateChange);
      ccSDK.off(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS, this.handleGranularStateChangeSuccess);
      ccSDK.off(TASK_EVENTS.TASK_INCOMING, this.handleIncomingTask);
      ccSDK.off(TASK_EVENTS.TASK_CAMPAIGN_PREVIEW_RESERVATION, this.handleIncomingCampaignPreview);
      ccSDK.off(TASK_EVENTS.TASK_MERGED, this.handleTaskMerged);
      ccSDK.off(CC_EVENTS.AGENT_MULTI_LOGIN, this.handleMultiLoginCloseSession);
      ccSDK.off(CC_EVENTS.AGENT_LOGOUT_SUCCESS, handleLogOut);
    };

    // TODO: https://jira-eng-gpk2.cisco.com/jira/browse/SPARK-626777 Implement the de-register method and close the listener there

    const handleLogin = (payload: Profile) => {
      this.store.logger.log('CC-Widgets: logging in the agent', {
        module: 'storeEventsWrapper.ts',
        method: 'setupIncomingTaskHandler#handleLogin',
      });
      runInAction(() => {
        this.setAgentProfile(payload);
        this.setIsAgentLoggedIn(true);
        this.setDeviceType(payload.deviceType);
        this.setDialNumber(payload.dn);
        // @ts-expect-error To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
        this.setCurrentState(payload.auxCodeId?.trim() !== '' ? payload.auxCodeId : DEFAULT_CODE);
        this.setLastStateChangeTimestamp(payload.lastStateChangeTimestamp);
        this.setLastIdleCodeChangeTimestamp(payload.lastIdleCodeChangeTimestamp);
        // @ts-expect-error To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
        this.setTeamId(payload.teamId);
        this.setChannelStates((payload as Profile & {channelStates?: ChannelStates}).channelStates ?? {});
      });
      this.captureWellnessSession(payload as AgentLoginProfile);
    };

    ccSDK.on(CC_EVENTS.AGENT_STATION_LOGIN_SUCCESS, handleLogin);

    [CC_EVENTS.AGENT_DN_REGISTERED, CC_EVENTS.AGENT_RELOGIN_SUCCESS].forEach((event) => {
      ccSDK.on(`${event}`, (payload) => {
        this.store.logger.info(`CC-Widgets: setupIncomingTaskHandler(): event '${event}' received`, {
          module: 'storeEventsWrapper.ts',
          method: 'setupIncomingTaskHandler',
        });
        runInAction(() => {
          if (event === CC_EVENTS.AGENT_RELOGIN_SUCCESS) {
            this.setAgentProfile(payload);
            this.setTeamId(payload.teamId);
            this.setChannelStates(payload.channelStates ?? {});
            this.captureWellnessSession(payload);
          }
        });
        if (!listenersAdded) {
          addEventListeners();
          listenersAdded = true;
        }
      });
    });

    // Registration-level listeners are deliberately independent of task listeners.
    // Keep these after the established registration order for backwards-compatible
    // listener sequencing in host integrations, and replace exact callbacks so
    // repeated init/register flows remain idempotent.
    ccSDK.off(CC_EVENTS.WELLNESS_BREAK, this.handleWellnessBreak);
    ccSDK.on(CC_EVENTS.WELLNESS_BREAK, this.handleWellnessBreak);
  };
}

// Create and export a single instance of the wrapper
const storeWrapper = new StoreWrapper();
export default storeWrapper;
