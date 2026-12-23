import React from 'react';
import store from '@webex/cc-store';
import {observer} from 'mobx-react-lite';
import {ErrorBoundary} from 'react-error-boundary';

import {useUserState} from '../helper';
import {UserStateComponent, UserStateComponentsProps} from '@webex/cc-components';
import {IUserStateProps} from '../user-state.types';
import {DEVICE_TYPE_BROWSER} from '@webex/cc-store';

const UserStateInternal: React.FunctionComponent<IUserStateProps> = observer(({onStateChange, onVoiceReconnect}) => {
  const {
    cc,
    deviceType,
    isAgentLoggedIn,
    idleCodes,
    agentId,
    currentState,
    lastStateChangeTimestamp,
    lastIdleCodeChangeTimestamp,
    customState,
    logger,
    wellbeingBreakIdleCode,
    wellnessIdleCodeLookupPending,
  } = store;
  const isWellnessBreakState = Boolean(wellbeingBreakIdleCode && currentState === wellbeingBreakIdleCode.id);
  const displayedIdleCodes = React.useMemo(
    () =>
      isWellnessBreakState && wellbeingBreakIdleCode && !idleCodes.some(({id}) => id === wellbeingBreakIdleCode.id)
        ? [...idleCodes, wellbeingBreakIdleCode]
        : idleCodes,
    [isWellnessBreakState, wellbeingBreakIdleCode, idleCodes]
  );
  const props: UserStateComponentsProps = {
    ...useUserState({
      idleCodes: displayedIdleCodes,
      agentId,
      cc,
      currentState,
      customState,
      lastStateChangeTimestamp,
      logger,
      onStateChange,
      onVoiceReconnect,
      lastIdleCodeChangeTimestamp,
      isCurrentStateExternallyManaged: isWellnessBreakState,
      wellnessIdleCodeLookupPending,
      isBrowserVoiceSession: deviceType === DEVICE_TYPE_BROWSER,
      isAgentLoggedIn,
    }),
    customState,
    logger,
  };

  return <UserStateComponent {...props} />;
});

const UserState: React.FunctionComponent<IUserStateProps> = observer((props) => {
  const autoAvailable = store.regionRecoveryState?.autoAvailable;
  if (store.isRecoveryBlocking || autoAvailable === 'waitingForVoice' || autoAvailable === 'requesting') return null;
  return (
    <ErrorBoundary
      fallbackRender={() => <></>}
      onError={(error: Error) => {
        if (store.onErrorCallback) store.onErrorCallback('UserState', error);
      }}
    >
      <UserStateInternal {...props} />
    </ErrorBoundary>
  );
});

export {UserState};
