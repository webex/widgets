import React from 'react';
import store from '@webex/cc-store';
import {observer} from 'mobx-react-lite';
import {ErrorBoundary} from 'react-error-boundary';

import {useGranularAgentState} from '../helper';
import {GranularAgentStateComponent} from '@webex/cc-components';
import {IGranularAgentStateProps} from '../user-state.types';

const GranularAgentStateInternal: React.FunctionComponent<IGranularAgentStateProps> = observer(({onStateChange}) => {
  const {cc, agentId, channelStates, idleCodes, logger, lastStateChangeTimestamp, wellnessAgentSessionId} = store;
  const props = useGranularAgentState({
    cc,
    agentId,
    channelStates,
    idleCodes,
    logger,
    onStateChange,
    lastStateChangeTimestamp,
    agentSessionId: wellnessAgentSessionId,
  });

  return <GranularAgentStateComponent {...props} />;
});

/** Renders only for granular agent state sessions, so the hook and its timer never run for V1. */
const GranularAgentStateGate: React.FunctionComponent<IGranularAgentStateProps> = observer((props) =>
  store.isGranularAgentStateActive ? <GranularAgentStateInternal {...props} /> : null
);

const GranularAgentState: React.FunctionComponent<IGranularAgentStateProps> = (props) => (
  <ErrorBoundary
    fallbackRender={() => <></>}
    onError={(error: Error) => {
      if (store.onErrorCallback) store.onErrorCallback('GranularAgentState', error);
    }}
  >
    <GranularAgentStateGate {...props} />
  </ErrorBoundary>
);

export {GranularAgentState};
