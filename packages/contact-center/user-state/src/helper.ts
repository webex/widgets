import {useState, useEffect, useRef, useMemo} from 'react';
import store from '@webex/cc-store';
import {VOICE_CONNECTION_EVENTS} from '@webex/cc-store';
import type {VoiceConnectionState, IContactCenter, IdleCode, ChannelType, ChannelStates} from '@webex/cc-store';
import {VOICE_CONNECTION_STATUS, VoiceLineStatus, VoiceMobiusSocketStatus} from '@webex/cc-store';
import {AGENT_STATE_AVAILABLE} from '@webex/cc-store';
import {
  AGENT_STATE_IDLE,
  AVAILABLE_AUX_CODE_ID,
  buildChannelViews,
  getChannelsToChange,
  getLastSetIdleCode,
  getSelectableIdleCodes,
} from '@webex/cc-components';
import type {ChannelAvailabilityChanges} from '@webex/cc-components';
import {UseUserStateProps, UseGranularAgentStateProps} from './user-state.types';

const VOICE_CONNECTION_LOSS_TIMEOUT_MS = 2000;

const DEFAULT_VOICE_CONNECTION_STATE: VoiceConnectionState = {
  status: VOICE_CONNECTION_STATUS?.NOT_REQUIRED ?? ('not-required' as VoiceConnectionState['status']),
  lineStatus: VoiceLineStatus?.UNKNOWN ?? ('unknown' as VoiceConnectionState['lineStatus']),
  mobiusSocketStatus:
    VoiceMobiusSocketStatus?.NOT_IN_USE ?? ('not-in-use' as VoiceConnectionState['mobiusSocketStatus']),
};

const getVoiceConnectionSnapshot = (cc?: IContactCenter): VoiceConnectionState => {
  if (cc && typeof cc.getVoiceConnectionState === 'function') {
    try {
      return cc.getVoiceConnectionState();
    } catch {
      // Return safe default if snapshot read throws.
    }
  }
  return DEFAULT_VOICE_CONNECTION_STATE;
};

export const useUserState = ({
  idleCodes,
  agentId,
  cc,
  currentState,
  customState,
  lastStateChangeTimestamp,
  logger,
  onStateChange,
  onVoiceReconnect,
  lastIdleCodeChangeTimestamp,
  isCurrentStateExternallyManaged = false,
  wellnessIdleCodeLookupPending = false,
  isBrowserVoiceSession = false,
  isAgentLoggedIn = false,
}: UseUserStateProps) => {
  const [isSettingAgentStatus, setIsSettingAgentStatus] = useState(false);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [lastIdleStateChangeElapsedTime, setLastIdleStateChangeElapsedTime] = useState(0);
  const [voiceConnectionState, setVoiceConnectionState] = useState<VoiceConnectionState>(() =>
    getVoiceConnectionSnapshot(cc)
  );
  const [stateChangeError, setStateChangeError] = useState<string>();
  const [voiceConnectionLossDialogOpen, setVoiceConnectionLossDialogOpen] = useState(false);
  const [voiceReconnectError, setVoiceReconnectError] = useState<string>();
  const workerRef = useRef<Worker | null>(null);

  const prevStateRef = useRef(currentState);
  const externallyManagedStateRef = useRef(isCurrentStateExternallyManaged);
  const pendingUserSelectionRef = useRef<string>();
  const forcedVoiceLossIdleCodeRef = useRef<string | null>(null);
  const canceledForcedIdleCodeRef = useRef<string | null>(null);
  const hasVoiceLossTimeoutElapsedRef = useRef<boolean>(false);
  const hasForcedIdleAttemptedRef = useRef<boolean>(false);
  const previousVoiceStatusRef = useRef(voiceConnectionState.status);
  const currentStateRef = useRef(currentState);
  currentStateRef.current = currentState;
  const voiceConnectionStateRef = useRef(voiceConnectionState);
  voiceConnectionStateRef.current = voiceConnectionState;
  const isAgentLoggedInRef = useRef(isAgentLoggedIn);
  isAgentLoggedInRef.current = isAgentLoggedIn;
  const isBrowserVoiceSessionRef = useRef(isBrowserVoiceSession);
  isBrowserVoiceSessionRef.current = isBrowserVoiceSession;
  const idleCodesRef = useRef(idleCodes);
  idleCodesRef.current = idleCodes;
  const wellnessIdleCodeLookupPendingRef = useRef(wellnessIdleCodeLookupPending);
  wellnessIdleCodeLookupPendingRef.current = wellnessIdleCodeLookupPending;

  useEffect(() => {
    if (!cc || typeof cc.on !== 'function') {
      return;
    }
    const updateVoiceConnectionState = (nextState?: VoiceConnectionState) => {
      if (!nextState) return;
      setVoiceConnectionState((currentState) => {
        const isUnchanged =
          currentState.status === nextState.status &&
          currentState.lineStatus === nextState.lineStatus &&
          currentState.mobiusSocketStatus === nextState.mobiusSocketStatus &&
          currentState.reason === nextState.reason &&
          currentState.retryable === nextState.retryable;
        return isUnchanged ? currentState : nextState;
      });
    };
    const handleVoiceConnectionStateChange = (state: VoiceConnectionState) => updateVoiceConnectionState(state);
    cc.on(VOICE_CONNECTION_EVENTS.STATE_CHANGE, handleVoiceConnectionStateChange);
    // Subscribe before reading the snapshot so a transition during mount cannot be missed.
    updateVoiceConnectionState(getVoiceConnectionSnapshot(cc));
    return () => {
      if (typeof cc.off === 'function') {
        cc.off(VOICE_CONNECTION_EVENTS.STATE_CHANGE, handleVoiceConnectionStateChange);
      }
    };
  }, [cc]);

  useEffect(() => {
    const previousStatus = previousVoiceStatusRef.current;
    previousVoiceStatusRef.current = voiceConnectionState.status;

    if (
      voiceConnectionState.status !== VOICE_CONNECTION_STATUS.UNAVAILABLE ||
      !isAgentLoggedIn ||
      !isBrowserVoiceSession
    ) {
      if (
        forcedVoiceLossIdleCodeRef.current !== null &&
        pendingUserSelectionRef.current === forcedVoiceLossIdleCodeRef.current
      ) {
        canceledForcedIdleCodeRef.current = forcedVoiceLossIdleCodeRef.current;
        pendingUserSelectionRef.current = undefined;
        store.setCurrentState(prevStateRef.current);
      }
      hasVoiceLossTimeoutElapsedRef.current = false;
      hasForcedIdleAttemptedRef.current = false;
      forcedVoiceLossIdleCodeRef.current = null;
      setVoiceConnectionLossDialogOpen(false);
      setVoiceReconnectError(undefined);
    }

    if (
      !isAgentLoggedIn ||
      !isBrowserVoiceSession ||
      previousStatus !== VOICE_CONNECTION_STATUS.READY ||
      voiceConnectionState.status !== VOICE_CONNECTION_STATUS.UNAVAILABLE
    ) {
      return;
    }

    setVoiceReconnectError(undefined);
    const timeoutId = setTimeout(() => {
      try {
        const latestVoiceStatus = getVoiceConnectionSnapshot(cc).status;
        if (latestVoiceStatus !== VOICE_CONNECTION_STATUS.UNAVAILABLE || !isAgentLoggedIn || !isBrowserVoiceSession) {
          return;
        }

        hasVoiceLossTimeoutElapsedRef.current = true;
        const defaultIdleCode = idleCodesRef.current.find((idleCode) => idleCode.isDefault);
        if (defaultIdleCode && currentStateRef.current !== defaultIdleCode.id) {
          hasForcedIdleAttemptedRef.current = true;
          forcedVoiceLossIdleCodeRef.current = defaultIdleCode.id;
          setAgentStatus(defaultIdleCode.id);
        } else {
          setVoiceConnectionLossDialogOpen(true);
        }
      } catch (error) {
        logger.error('CC-Widgets: UserState failed to handle browser voice loss', {
          module: 'useUserState',
          method: 'voiceConnectionLossTimeout',
          error,
        });
      }
    }, VOICE_CONNECTION_LOSS_TIMEOUT_MS);

    return () => clearTimeout(timeoutId);
  }, [voiceConnectionState.status, isAgentLoggedIn, isBrowserVoiceSession, cc]);

  // Handle default idle code arriving after the voice-loss timeout has elapsed
  useEffect(() => {
    if (
      hasVoiceLossTimeoutElapsedRef.current &&
      !hasForcedIdleAttemptedRef.current &&
      voiceConnectionState.status === VOICE_CONNECTION_STATUS.UNAVAILABLE &&
      isAgentLoggedIn &&
      isBrowserVoiceSession
    ) {
      const defaultIdleCode = idleCodes.find((idleCode) => idleCode.isDefault);
      if (defaultIdleCode && currentStateRef.current !== defaultIdleCode.id) {
        hasForcedIdleAttemptedRef.current = true;
        forcedVoiceLossIdleCodeRef.current = defaultIdleCode.id;
        setAgentStatus(defaultIdleCode.id);
      }
    }
  }, [idleCodes, voiceConnectionState.status, isAgentLoggedIn, isBrowserVoiceSession]);

  const handleVoiceReconnect = async () => {
    setVoiceReconnectError(undefined);
    try {
      if (!onVoiceReconnect) {
        setVoiceReconnectError('Reconnect is not configured by the host application.');
        return;
      }
      await onVoiceReconnect();
    } catch (error) {
      setVoiceReconnectError('Unable to reconnect browser calling. Please try again.');
      logger.error('CC-Widgets: UserState reconnect request failed', {
        module: 'useUserState',
        method: 'handleVoiceReconnect',
        error,
      });
    }
  };

  const dismissVoiceConnectionLossDialog = () => setVoiceConnectionLossDialogOpen(false);

  const callOnStateChange = () => {
    try {
      logger.info('CC-Widgets: useUserState callOnStateChange(): invoking onStateChange', {
        module: 'useUserState',
        method: 'callOnStateChange',
      });
      if (onStateChange) {
        if (customState && 'developerName' in customState && customState?.developerName) {
          onStateChange(customState);
          return;
        }
        for (const code of idleCodes) {
          if (code.id === currentState) {
            onStateChange(code);
            break;
          }
        }
      }
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error in callOnStateChange - ${error.message}`, {
        module: 'useUserState',
        method: 'callOnStateChange',
      });
    }
  };

  // Initialize the Web Worker using a Blob
  const workerScript = `
    let intervalId;
    let intervalId2;
    const startTimer = (startTime) => {
      if (intervalId) clearInterval(intervalId);
      intervalId = setInterval(() => {
        const elapsedTime = Math.floor((Date.now() - startTime) / 1000);
        self.postMessage({type: 'elapsedTime', elapsedTime});
      }, 1000);
    };
    const startIdleCodeTimer = (startTime) => {
      if (intervalId2) clearInterval(intervalId2);
      intervalId2 = setInterval(() => {
        const elapsedTime = Math.floor((Date.now() - startTime) / 1000);
        self.postMessage({type: 'lastIdleStateChangeElapsedTime', elapsedTime});
      }, 1000);
    };
    const stopTimer = () => {
      if (intervalId) clearInterval(intervalId);
      self.postMessage({type: 'stop'});
    };
    const stopIdleCodeTimer = () => {
      if (intervalId2) clearInterval(intervalId2);
      self.postMessage({type: 'stopIdleCodeTimer'});
    };
    self.onmessage = (event) => {
      if (event.data.type === 'start') {
        const startTime = event.data.startTime;
        startTimer(startTime);
      }
      if (event.data.type === 'startIdleCode') {
        const startTime = event.data.startTime;
        startIdleCodeTimer(startTime);
      }
      if (event.data.type === 'reset') {
        const startTime = event.data.startTime;
        startTimer(startTime);
      }
      if (event.data.type === 'resetIdleCode') {
        const startTime = event.data.startTime;
        startIdleCodeTimer(startTime);
      }
      if (event.data.type === 'stop') {
        stopTimer();
      }
      if (event.data.type === 'stopIdleCode') {
        stopIdleCodeTimer();
      }
    };
  `;

  useEffect(() => {
    try {
      logger.info(`CC-Widgets: Initializing worker`, {
        module: 'useUserState',
        method: 'useEffect - initial',
      });

      const blob = new Blob([workerScript], {type: 'application/javascript'});
      const workerUrl = URL.createObjectURL(blob);
      workerRef.current = new Worker(workerUrl);
      workerRef.current.postMessage({type: 'start', startTime: Date.now()});
      workerRef.current.postMessage({type: 'startIdleCode', startTime: Date.now()});
      workerRef.current.onmessage = (event) => {
        try {
          if (event.data.type === 'elapsedTime') {
            setElapsedTime(event.data.elapsedTime > 0 ? event.data.elapsedTime : 0);
          } else if (event.data.type === 'lastIdleStateChangeElapsedTime') {
            setLastIdleStateChangeElapsedTime(event.data.elapsedTime > 0 ? event.data.elapsedTime : 0);
          } else if (event.data.type === 'stopIdleCodeTimer') {
            setLastIdleStateChangeElapsedTime(-1);
          }
        } catch (error) {
          logger?.error(`CC-Widgets: UserState: Error in worker onmessage - ${error.message}`, {
            module: 'useUserState',
            method: 'useEffect - initial - onmessage',
          });
        }
      };
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error initializing worker - ${error.message}`, {
        module: 'useUserState',
        method: 'useEffect - initial',
      });
    }

    return () => {
      try {
        logger.log('CC-Widgets: useUserState cleanup: terminating worker', {
          module: 'useUserState',
          method: 'useEffect - initial cleanup',
        });
        if (workerRef.current) {
          workerRef.current.postMessage({type: 'stop'});
          workerRef.current.postMessage({type: 'stopIdleCode'});
          workerRef.current.terminate();
          workerRef.current = null;
        }
      } catch (error) {
        logger?.error(`CC-Widgets: UserState: Error in cleanup - ${error.message}`, {
          module: 'useUserState',
          method: 'useEffect - initial cleanup',
        });
      }
    };
  }, []);

  useEffect(() => {
    try {
      if (isCurrentStateExternallyManaged) externallyManagedStateRef.current = true;
      if (!wellnessIdleCodeLookupPending && pendingUserSelectionRef.current !== currentState) {
        pendingUserSelectionRef.current = undefined;
      }

      // A forced voice-loss transition that was canceled by voice recovery (see the
      // rollback above) must not be persisted even if this effect observes the
      // stale forced-Idle currentState before the rollback's render lands. If this
      // effect runs and currentState no longer matches the canceled target (e.g. the
      // forced value never completed a render before voice recovered and the store
      // stayed on the prior confirmed state), the token is stale — clear it immediately
      // so it cannot later intercept a legitimate, unrelated transition to that same code.
      if (canceledForcedIdleCodeRef.current !== null) {
        const isCanceledTransition = canceledForcedIdleCodeRef.current === currentState;
        canceledForcedIdleCodeRef.current = null;
        if (isCanceledTransition) {
          return;
        }
      }

      const isForcedVoiceLoss = forcedVoiceLossIdleCodeRef.current === currentState;
      if (prevStateRef.current !== currentState || isForcedVoiceLoss) {
        if (wellnessIdleCodeLookupPending) {
          if (pendingUserSelectionRef.current !== currentState) {
            pendingUserSelectionRef.current = undefined;
            prevStateRef.current = currentState;
          }
          return;
        }
        pendingUserSelectionRef.current = undefined;
        logger.info(`CC-Widgets: State change action started: ${prevStateRef.current} -> ${currentState}`, {
          module: 'useUserState',
          method: 'useEffect - currentState',
        });

        // Wellness state is changed by the AI Assistant lifecycle. Reflect its
        // SDK event (and the following restore event) without echoing either
        // transition back through setAgentState. Forced voice-loss transitions
        // are explicitly persisted rather than treated as an SDK restoration.
        const isForcedVoiceLossTransition = isForcedVoiceLoss;
        if (!isForcedVoiceLossTransition && (isCurrentStateExternallyManaged || externallyManagedStateRef.current)) {
          prevStateRef.current = currentState;
          externallyManagedStateRef.current = isCurrentStateExternallyManaged;
          callOnStateChange();
          return;
        }

        // Call setAgentStatus and update prevStateRef after promise resolves
        updateAgentState(currentState)
          .then(() => {
            logger.log(`CC-Widgets: State change updated: ${prevStateRef.current} -> ${currentState}`, {
              module: 'useUserState',
              method: 'useEffect - currentState',
            });
            prevStateRef.current = currentState;
            externallyManagedStateRef.current = false;
            callOnStateChange();

            if (forcedVoiceLossIdleCodeRef.current === currentState) {
              forcedVoiceLossIdleCodeRef.current = null;
              if (
                voiceConnectionStateRef.current?.status === VOICE_CONNECTION_STATUS.UNAVAILABLE &&
                isAgentLoggedInRef.current &&
                isBrowserVoiceSessionRef.current
              ) {
                setVoiceConnectionLossDialogOpen(true);
              }
            }
          })
          .catch((error) => {
            if (forcedVoiceLossIdleCodeRef.current === currentState) {
              forcedVoiceLossIdleCodeRef.current = null;
              if (
                voiceConnectionStateRef.current?.status === VOICE_CONNECTION_STATUS.UNAVAILABLE &&
                isAgentLoggedInRef.current &&
                isBrowserVoiceSessionRef.current
              ) {
                setVoiceConnectionLossDialogOpen(true);
              }
            }
            logger.error(`Failed to update state: ${error.toString()}`, {
              module: 'useUserState',
              method: 'useEffect - currentState',
            });
          });
      }
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error in currentState useEffect - ${error.message}`, {
        module: 'useUserState',
        method: 'useEffect - currentState',
      });
    }
  }, [currentState, isCurrentStateExternallyManaged, wellnessIdleCodeLookupPending]);

  // An older in-flight SDK confirmation can land after the forced voice-loss Idle
  // transition was deferred behind a pending wellness-code lookup, overwriting
  // currentState (via StoreWrapper.handleStateChange) with a value other than the
  // still-outstanding forced target before lookup completes. When that happens the
  // guards above no longer recognize the deferred selection once lookup finishes, so
  // explicitly re-assert the forced target here, independent of what currentState
  // currently reflects, as long as voice remains unavailable.
  useEffect(() => {
    if (
      wellnessIdleCodeLookupPending ||
      forcedVoiceLossIdleCodeRef.current === null ||
      currentState === forcedVoiceLossIdleCodeRef.current ||
      voiceConnectionState.status !== VOICE_CONNECTION_STATUS.UNAVAILABLE ||
      !isAgentLoggedIn ||
      !isBrowserVoiceSession
    ) {
      return;
    }

    setAgentStatus(forcedVoiceLossIdleCodeRef.current);
  }, [
    wellnessIdleCodeLookupPending,
    currentState,
    voiceConnectionState.status,
    isAgentLoggedIn,
    isBrowserVoiceSession,
  ]);

  useEffect(() => {
    try {
      callOnStateChange();
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error in customState useEffect - ${error.message}`, {
        module: 'useUserState',
        method: 'useEffect - customState',
      });
    }
  }, [customState]);

  useEffect(() => {
    try {
      if (workerRef.current && lastStateChangeTimestamp) {
        logger.info('CC-Widgets: useUserState timers reset', {
          module: 'useUserState',
          method: 'useEffect - reset timers',
        });
        workerRef.current.postMessage({type: 'reset', startTime: lastStateChangeTimestamp});

        if (lastIdleCodeChangeTimestamp && lastIdleCodeChangeTimestamp !== lastStateChangeTimestamp) {
          workerRef.current.postMessage({type: 'resetIdleCode', startTime: lastIdleCodeChangeTimestamp});
        } else {
          workerRef.current.postMessage({type: 'stopIdleCode', startTime: lastIdleCodeChangeTimestamp});
        }
      }
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error in timestamp useEffect - ${error.message}`, {
        module: 'useUserState',
        method: 'useEffect - reset timers',
      });
    }
  }, [lastStateChangeTimestamp, lastIdleCodeChangeTimestamp]);

  // UI change calls this method and gets the store updated
  const setAgentStatus = (selectedCode) => {
    try {
      setStateChangeError(undefined);
      logger.info('CC-Widgets: useUserState setAgentStatus(): updating currentState', {
        module: 'useUserState',
        method: 'setAgentStatus',
      });
      if (wellnessIdleCodeLookupPendingRef.current) pendingUserSelectionRef.current = selectedCode;
      store.setCurrentState(selectedCode);
    } catch (error) {
      forcedVoiceLossIdleCodeRef.current = null;
      pendingUserSelectionRef.current = undefined;
      logger?.error(`CC-Widgets: UserState: Error in setAgentStatus - ${error.message}`, {
        module: 'useUserState',
        method: 'setAgentStatus',
      });
    }
  };

  // Store change calls the useEffect above which calls this method
  // This method updates the agent state in the backend
  const updateAgentState = (selectedCode) => {
    try {
      selectedCode = idleCodes?.filter((code) => code.id === selectedCode)[0];

      const {auxCodeId, state} = {
        auxCodeId: selectedCode.id,
        state: selectedCode.name,
      };
      setIsSettingAgentStatus(true);
      const chosenState = state === 'Available' ? 'Available' : 'Idle';

      return cc
        .setAgentState({state: chosenState, auxCodeId, agentId, lastStateChangeReason: state})
        .then((response) => {
          logger.log(`CC-Widgets: Agent state set successfully to ${chosenState}`, {
            module: 'useUserState',
            method: 'updateAgentState',
          });
          if ('data' in response) {
            store.setLastStateChangeTimestamp(response.data.lastStateChangeTimestamp);
            store.setLastIdleCodeChangeTimestamp(response.data.lastIdleCodeChangeTimestamp);
          }
        })
        .catch((error) => {
          setStateChangeError('Unable to update agent state.');
          logger.error(`Error setting agent state: ${error.toString()}`, {
            module: 'useUserState',
            method: 'updateAgentState',
          });
          store.setCurrentState(prevStateRef.current);
          throw error;
        })
        .finally(() => {
          setIsSettingAgentStatus(false);
        });
    } catch (error) {
      logger?.error(`CC-Widgets: UserState: Error in updateAgentState - ${error.message}`, {
        module: 'useUserState',
        method: 'updateAgentState',
      });
      setIsSettingAgentStatus(false);
      throw error;
    }
  };

  return {
    idleCodes,
    setAgentStatus,
    isSettingAgentStatus,
    elapsedTime,
    lastIdleStateChangeElapsedTime,
    currentState,
    onStateChange,
    voiceConnectionState,
    stateChangeError,
    voiceConnectionLossDialogOpen,
    onVoiceReconnect: onVoiceReconnect ? handleVoiceReconnect : undefined,
    onVoiceConnectionLossDialogClose: dismissVoiceConnectionLossDialog,
    voiceReconnectError,
  };
};

const TICK_WORKER_SCRIPT = 'setInterval(() => self.postMessage(Date.now()), 1000);';

/** SDK events. Match `CC_EVENTS` in the store; referenced by name so this package does not depend on a rebuilt store type barrel. */
const AGENT_STATE_CHANGE_SUCCESS = 'agent:stateChangeSuccess';
const AGENT_CHANNEL_STATE_CHANGE_FAILED = 'agent:stateChangeFailed';

/**
 * Granular (per-channel) agent state: builds the channel views from the store's `channelStates`
 * and sends `setAgentState` requests with `channelType`. Channel state updates arrive through
 * the store (`agent:stateChangeSuccess`, and `agent:stateChange` when it carries `channelStates`),
 * so nothing is updated here on success.
 */
type PendingTarget = {state: typeof AGENT_STATE_AVAILABLE | typeof AGENT_STATE_IDLE; auxCodeId: string};

// Outstanding per-request targets must outlive a single widget mount: the SDK keeps settling a
// request across a remount (e.g. a host that unmounts/remounts the widget within the same station
// session), so a hook-instance ref would lose in-flight targets and a late success could override
// the agent's newest choice. Keep this bookkeeping at module scope (one granular widget per
// session) and reset it when the session ends — `channelStates` empties on logout / a V1 relogin.
type GranularRequestBookkeeping = {
  // The station session these targets belong to; a new login/relogin rotates agentSessionId, which
  // is how we tell a genuine session change (reset) from a same-session widget remount (keep).
  sessionId: string | undefined;
  // Each overlapping request owns its pending set, keyed by a monotonic id (newest wins).
  activeRequests: Map<number, Map<ChannelType, PendingTarget>>;
  requestCounter: number;
  // The most recent (foreground) request id, used to attribute failures.
  activeRequestId: number | null;
  // One action at a time. Session-scoped so a widget remount mid-action does not let a new
  // selection start while the previous action's queued continuation (e.g. a mixed Apply's Idle
  // group) is still running on the old hook instance.
  inFlight: boolean;
  // The login/store timestamp captured once at the start of the session, used as the timer fallback
  // for channels that logged in without their own stateChangeTimestamp. Session-scoped so a remount
  // does not recapture it from the store's mutable primary timestamp (which a later per-channel
  // change advances), which would shorten untouched channels' displayed idle duration.
  loginBaseline: number | undefined;
  // Monotonic counter bumped on every reset (session change). An in-flight action captures it and
  // re-checks after each await, so a continuation that outlived its session (logout/relogin on the
  // same cc instance) cannot dispatch a queued group into — or release the guard of — the new one.
  generation: number;
  // Latest confirmed channel states, updated on every render of the currently mounted hook. Kept at
  // session scope (not a per-mount ref) so a queued group whose action outlived a widget remount
  // diffs against the live map from the new mount, not the unmounted hook's frozen snapshot — else
  // a channel the agent switched off could be filtered out as a no-op and left Available/routable.
  latestChannelStates: ChannelStates;
};
const granularRequestBookkeeping: GranularRequestBookkeeping = {
  sessionId: undefined,
  activeRequests: new Map(),
  requestCounter: 0,
  activeRequestId: null,
  inFlight: false,
  loginBaseline: undefined,
  generation: 0,
  latestChannelStates: {},
};
// Detaches the unmounted-gap retire listeners (see attachUnmountedRetireListeners); set while the
// widget is unmounted, undefined otherwise.
let detachUnmountedRetireListeners: (() => void) | undefined;

// Exported for tests to isolate the module-level session bookkeeping between cases; production code
// resets it automatically when the station session changes (see the session-id check in the hook).
export const resetGranularRequestBookkeeping = () => {
  granularRequestBookkeeping.sessionId = undefined;
  granularRequestBookkeeping.activeRequests.clear();
  granularRequestBookkeeping.requestCounter = 0;
  granularRequestBookkeeping.activeRequestId = null;
  granularRequestBookkeeping.inFlight = false;
  granularRequestBookkeeping.loginBaseline = undefined;
  // Bump (never reset to 0) so any in-flight action that captured an earlier generation is detected
  // as stale and cannot act on the new session.
  granularRequestBookkeeping.generation += 1;
  granularRequestBookkeeping.latestChannelStates = {};
  // Drop any session-scoped listeners left attached from a previous (now-ended) session.
  detachUnmountedRetireListeners?.();
};

type CompletionData = {channelType?: ChannelType; agentSessionId?: string};

// A notification whose session id differs from the bookkeeping's session is stale (a previous
// session on the same cc instance) and must not retire a target — mirrors the store's own fence in
// handleStateChange().
const isStaleForSession = (data?: CompletionData): boolean =>
  Boolean(
    data?.agentSessionId &&
      granularRequestBookkeeping.sessionId &&
      data.agentSessionId !== granularRequestBookkeeping.sessionId
  );

// Retire a completed channel from the oldest request still awaiting it (Map insertion order),
// keeping newer pending ownership intact: a drained non-foreground request is dropped. Pure over
// the module bookkeeping so it can run whether or not the widget is mounted.
const retireChannel = (channelType?: ChannelType): void => {
  if (!channelType) return;
  for (const [id, pending] of granularRequestBookkeeping.activeRequests) {
    if (!pending.has(channelType)) continue;
    pending.delete(channelType);
    if (pending.size === 0 && id !== granularRequestBookkeeping.activeRequestId) {
      granularRequestBookkeeping.activeRequests.delete(id);
    }
    return;
  }
};

// While the widget is unmounted its mount-scoped listeners are gone, but the module bookkeeping
// persists; a completion missed during that gap would leave a stale target that blocks a later
// dedup/retry on remount. So keep a session-lifetime, retire-only subscription active whenever no
// hook is mounted. Error reporting stays mount-scoped — there is no UI to surface it while hidden.
const attachUnmountedRetireListeners = (cc: IContactCenter) => {
  if (detachUnmountedRetireListeners) return;
  const onCompletion = (data: CompletionData) => {
    if (!isStaleForSession(data)) retireChannel(data?.channelType);
  };
  cc.on(AGENT_STATE_CHANGE_SUCCESS, onCompletion);
  cc.on(AGENT_CHANNEL_STATE_CHANGE_FAILED, onCompletion);
  detachUnmountedRetireListeners = () => {
    cc.off(AGENT_STATE_CHANGE_SUCCESS, onCompletion);
    cc.off(AGENT_CHANNEL_STATE_CHANGE_FAILED, onCompletion);
    detachUnmountedRetireListeners = undefined;
  };
};

export const useGranularAgentState = ({
  cc,
  agentId,
  channelStates,
  idleCodes,
  logger,
  onStateChange,
  lastStateChangeTimestamp,
  agentSessionId,
}: UseGranularAgentStateProps) => {
  const [now, setNow] = useState(Date.now());
  const [hasStateChangeError, setHasStateChangeError] = useState(false);
  const [isPending, setIsPending] = useState(false);
  // Each overlapping state-change request owns its own pending set, keyed by a monotonic request
  // id, so a late notification from an earlier request cannot retire a channel owned by a newer
  // one. A later agent:stateChangeFailed for a pending channel is a partial failure: setAgentState
  // already resolved on the first channel. activeRequestId is the most recent (foreground) run.
  // Each overlapping request keeps, per still-pending channel, the state it asked that channel to
  // reach. Because setAgentState resolves on the first channel, a later request can start while
  // earlier channels are outstanding; tracking the target lets a new request override a channel
  // whose stored state is stale but still in transit toward a different, superseded target.
  // This bookkeeping is session-scoped (module level) so it survives a widget remount — see above.
  const bookkeeping = granularRequestBookkeeping;
  // The foreground request id for the current action, created lazily on its first real SDK request.
  const pendingRunIdRef = useRef<number | null>(null);
  // The session generation this hook's current action belongs to, captured when the action starts.
  // After an await it may no longer match the bookkeeping if a logout/relogin reset the session, in
  // which case this (now-superseded) continuation must not dispatch further or touch the new guard.
  const actionGenerationRef = useRef(bookkeeping.generation);
  const isActionStale = () => actionGenerationRef.current !== bookkeeping.generation;
  // Reset the module-level bookkeeping when the station session changes. agentSessionId rotates on
  // every login/relogin, so a genuine new session drops the previous session's outstanding targets,
  // while a widget remount within the same session (same id) keeps them — the GranularAgentStateGate
  // unmounts this hook on logout, so we cannot rely on a channelStates-empty render to reset here.
  if (bookkeeping.sessionId !== agentSessionId) {
    resetGranularRequestBookkeeping();
    bookkeeping.sessionId = agentSessionId;
  }
  // Publish the latest confirmed channel states at session scope. A multi-group Apply awaits between
  // the Available and Idle groups, during which a notification can advance the store; and that
  // action can even outlive a widget remount. Reading queued groups from this session-scoped map
  // (updated by whichever hook is currently mounted) rather than a per-mount ref keeps them diffing
  // against the live state instead of an unmounted hook's frozen snapshot.
  bookkeeping.latestChannelStates = channelStates;
  // A fresh login seeds channels without their own stateChangeTimestamp, so their timers run from
  // the login time. Capture that login baseline once per session and use it as the fallback for
  // those channels, instead of the store's mutable primary timestamp: otherwise a later change on
  // one channel (which moves store.lastStateChangeTimestamp) would reset every untouched channel's
  // timer. Session-scoped so a remount keeps the original baseline rather than recapturing the
  // advanced timestamp. Channels keep their own timestamp once they receive one.
  if (bookkeeping.loginBaseline === undefined && Object.keys(channelStates).length > 0) {
    bookkeeping.loginBaseline = lastStateChangeTimestamp;
  }
  const channelStartFallback = bookkeeping.loginBaseline;

  // A worker keeps the timers ticking while the tab is in the background.
  useEffect(() => {
    let worker: Worker | undefined;
    let workerUrl: string | undefined;
    try {
      workerUrl = URL.createObjectURL(new Blob([TICK_WORKER_SCRIPT], {type: 'application/javascript'}));
      worker = new Worker(workerUrl);
      worker.onmessage = (event: MessageEvent<number>) => setNow(event.data);
    } catch (error) {
      logger?.error(`CC-Widgets: GranularAgentState: Error initializing timer worker - ${error.message}`, {
        module: 'useGranularAgentState',
        method: 'useEffect - timer',
      });
    } finally {
      if (workerUrl && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(workerUrl);
    }
    return () => worker?.terminate();
  }, []);

  useEffect(() => {
    // Mounted now: take over retirement from the unmounted-gap listeners so we don't double-handle.
    detachUnmountedRetireListeners?.();
    // Retirement (retireChannel) and the session fence (isStaleForSession) are module-scoped so they
    // behave identically whether handled here or by the unmounted-gap listener. This mount listener
    // adds the only mount-specific concern on top: reporting a failure through React state.
    const onChannelSuccess = (data: CompletionData) => {
      if (isStaleForSession(data)) return;
      retireChannel(data?.channelType);
    };
    const onChannelFailure = (data: CompletionData) => {
      if (isStaleForSession(data)) return;
      // Attribute the failure to its owning request with the same oldest-awaiting rule as
      // retirement, so a late failure for a channel owned by a superseded request never raises a
      // false alarm on the newer foreground request.
      const foreground = bookkeeping.activeRequestId;
      if (!data?.channelType) {
        // No channel in the payload: the failure applies to the foreground request if it still
        // has pending channels.
        const active = foreground !== null ? bookkeeping.activeRequests.get(foreground) : undefined;
        if (active && active.size > 0) setHasStateChangeError(true);
        return;
      }
      const channel = data.channelType;
      // Surface the failure unless a newer request superseded this channel's target. The owner is
      // the oldest request still awaiting the channel; if a newer request also targets it, the
      // owner's target is stale (superseded) and its failure is suppressed. Otherwise the owner
      // holds the agent's latest intent for the channel, so the failure is reported — even when a
      // newer foreground request targets other channels only.
      const ids = [...bookkeeping.activeRequests.keys()].sort((a, b) => a - b);
      const owner = ids.find((id) => bookkeeping.activeRequests.get(id)?.has(channel)) ?? null;
      const supersededByNewer =
        owner !== null && ids.some((id) => id > owner && bookkeeping.activeRequests.get(id)?.has(channel));
      retireChannel(channel);
      if (owner !== null && !supersededByNewer) setHasStateChangeError(true);
    };
    cc.on(AGENT_STATE_CHANGE_SUCCESS, onChannelSuccess);
    cc.on(AGENT_CHANNEL_STATE_CHANGE_FAILED, onChannelFailure);
    return () => {
      cc.off(AGENT_STATE_CHANGE_SUCCESS, onChannelSuccess);
      cc.off(AGENT_CHANNEL_STATE_CHANGE_FAILED, onChannelFailure);
      // Unmounted: keep retiring completions at session scope so a target settled while hidden does
      // not linger and block a later dedup/retry on remount (error reporting resumes on remount).
      attachUnmountedRetireListeners(cc);
    };
  }, [cc]);

  const channels = useMemo(
    () => buildChannelViews(channelStates, idleCodes, channelStartFallback),
    [channelStates, idleCodes, channelStartFallback]
  );
  const selectableIdleCodes = useMemo(() => getSelectableIdleCodes(idleCodes), [idleCodes]);
  const channelTypes = channels.map((channel) => channel.channelType);

  // Stored channel state overlaid with the latest outstanding target per channel (newest request
  // wins), so a channel still settling toward a superseded target is filtered by where it is
  // actually heading, not by its stale stored state.
  const effectiveChannelStates = (): ChannelStates => {
    const latest = bookkeeping.latestChannelStates;
    const effective: ChannelStates = {...latest};
    [...bookkeeping.activeRequests.keys()]
      .sort((a, b) => a - b)
      .forEach((id) => {
        bookkeeping.activeRequests.get(id)?.forEach((target, channel) => {
          effective[channel] = {
            ...latest[channel],
            agentState: target.state,
            auxCodeId: target.auxCodeId,
            pendingIdle: false,
          };
        });
      });
    return effective;
  };

  const requestStateChange = async (
    state: typeof AGENT_STATE_AVAILABLE | typeof AGENT_STATE_IDLE,
    idleCode: IdleCode,
    targetChannels: ChannelType[]
  ) => {
    const channelType = getChannelsToChange(effectiveChannelStates(), targetChannels, state, idleCode.id);
    if (channelType.length === 0) {
      logger.info('CC-Widgets: GranularAgentState: channels already in the requested state', {
        module: 'useGranularAgentState',
        method: 'requestStateChange',
      });
      return;
    }
    // First real request of this action takes foreground ownership now. A fully deduplicated
    // (no-op) action never reaches here, so it never steals ownership from the previous action's
    // still-pending channels. Both Manage groups (Available then Idle) share this one id.
    if (pendingRunIdRef.current === null) {
      bookkeeping.requestCounter += 1;
      pendingRunIdRef.current = bookkeeping.requestCounter;
      bookkeeping.activeRequestId = pendingRunIdRef.current;
      bookkeeping.activeRequests.set(pendingRunIdRef.current, new Map());
    }
    const active = bookkeeping.activeRequests.get(pendingRunIdRef.current);
    channelType.forEach((channel) => active?.set(channel, {state, auxCodeId: idleCode.id}));
    try {
      await cc.setAgentState({state, auxCodeId: idleCode.id, agentId, lastStateChangeReason: '', channelType});
    } catch (error) {
      // Keep this group's targets only for a backend per-channel failure: setAgentState rejects on
      // the first channel's agent:stateChangeFailed while every requested channel still emits its
      // own success/failure notification, so the completion listeners retire each as it settles.
      // Dropping them here would delete still-in-flight siblings and let a later selection treat a
      // channel that is still settling as already done. Any OTHER rejection produces no per-channel
      // notification — a synchronous SDK validation error (NO_ACTIVE_CHANNELS, voice not ready) or a
      // transport/dispatch failure — so nothing else will ever retire these targets; drop them here
      // or an identical retry would be filtered out as a no-op. The SDK tags a backend channel
      // failure with this error id (stateChangeV2's notifFail). Either way, rethrow for
      // runStateChange to flag the error.
      const isBackendChannelFailure = (error as {id?: unknown})?.id === 'Service.aqm.agent.stateChange';
      if (!isBackendChannelFailure) {
        channelType.forEach((channel) => active?.delete(channel));
      }
      throw error;
    }
    // A logout/relogin during the await supersedes this action; don't report its success into the
    // new session.
    if (isActionStale()) return;
    // Isolate the consumer callback: a throw here must not abort a mixed Apply's remaining (queued)
    // SDK requests or be mistaken for a state-change failure (mirrors V1's callOnStateChange).
    try {
      onStateChange?.(idleCode, channelType);
    } catch (error) {
      logger.error(`CC-Widgets: GranularAgentState: Error in onStateChange - ${error?.message ?? error}`, {
        module: 'useGranularAgentState',
        method: 'requestStateChange',
      });
    }
  };

  const runStateChange = async (requests: () => Promise<void>) => {
    if (bookkeeping.inFlight) return;
    bookkeeping.inFlight = true;
    // This action belongs to the current session generation; see isActionStale.
    actionGenerationRef.current = bookkeeping.generation;
    // Prune any earlier request that already drained before starting a new one.
    bookkeeping.activeRequests.forEach((pending, id) => {
      if (pending.size === 0) bookkeeping.activeRequests.delete(id);
    });
    // Ownership for this action is claimed lazily by the first real request (see requestStateChange).
    pendingRunIdRef.current = null;
    setIsPending(true);
    setHasStateChangeError(false);
    try {
      await requests();
    } catch (error) {
      // The failed group already removed its own channels; keep any accepted group's targets.
      setHasStateChangeError(true);
      logger.error(`CC-Widgets: GranularAgentState: Error setting agent state - ${error?.message ?? error}`, {
        module: 'useGranularAgentState',
        method: 'runStateChange',
      });
    } finally {
      // Only release the guard if this action still owns the session; a logout/relogin during an
      // await bumps the generation and the new session owns the guard now.
      if (!isActionStale()) bookkeeping.inFlight = false;
      setIsPending(false);
    }
  };

  const availableIdleCode: IdleCode = idleCodes.find((code) => code.id === AVAILABLE_AUX_CODE_ID) ?? {
    id: AVAILABLE_AUX_CODE_ID,
    name: AGENT_STATE_AVAILABLE,
    isSystem: true,
    isDefault: false,
  };

  const setAllAvailable = () =>
    runStateChange(() => requestStateChange(AGENT_STATE_AVAILABLE, availableIdleCode, channelTypes));

  const setAllIdle = (idleCode: IdleCode) =>
    runStateChange(() => requestStateChange(AGENT_STATE_IDLE, idleCode, channelTypes));

  // Available channels first, then Idle channels with the last used idle code.
  const applyChannelAvailability = (changes: ChannelAvailabilityChanges) =>
    runStateChange(async () => {
      const toAvailable = channelTypes.filter((channelType) => changes[channelType] === true);
      const toIdle = channelTypes.filter((channelType) => changes[channelType] === false);
      await requestStateChange(AGENT_STATE_AVAILABLE, availableIdleCode, toAvailable);
      // A logout/relogin on the same cc instance during the Available group's await starts a new
      // session; do not dispatch this superseded action's Idle group into it.
      if (toIdle.length === 0 || isActionStale()) return;
      // Resolve the idle code from the latest confirmed map (the first group's await may have moved
      // it), consistent with how the second group diffs channel state below.
      const idleCode = getLastSetIdleCode(bookkeeping.latestChannelStates, idleCodes);
      if (!idleCode) throw new Error('No idle code available');
      await requestStateChange(AGENT_STATE_IDLE, idleCode, toIdle);
    });

  return {
    channels,
    idleCodes: selectableIdleCodes,
    now,
    hasStateChangeError,
    isPending,
    setAllAvailable,
    setAllIdle,
    applyChannelAvailability,
  };
};
