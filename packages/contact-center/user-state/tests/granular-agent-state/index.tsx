import React from 'react';
import {render, screen} from '@testing-library/react';
import '@testing-library/jest-dom';
import {GranularAgentState} from '../../src';
import * as helper from '../../src/helper';
import store from '@webex/cc-store';

jest.mock('@webex/cc-store', () => ({
  cc: {setAgentState: jest.fn(), on: jest.fn(), off: jest.fn()},
  agentId: 'agent1',
  idleCodes: [{id: 'code1', name: 'Tea Break', isSystem: false, isDefault: false}],
  channelStates: {telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1', stateChangeTimestamp: 1}},
  lastStateChangeTimestamp: 5000,
  isGranularAgentStateActive: true,
  logger: {log: jest.fn(), info: jest.fn(), error: jest.fn(), warn: jest.fn()},
  onErrorCallback: jest.fn(),
  ERROR_TRIGGERING_IDLE_CODES: {RONA: 'RONA'},
  CC_EVENTS: {
    AGENT_STATE_CHANGE_SUCCESS: 'agent:stateChangeSuccess',
    AGENT_STATE_CHANGE_FAILED: 'agent:stateChangeFailed',
  },
}));

const mutableStore = store as unknown as {isGranularAgentStateActive: boolean};

describe('GranularAgentState widget', () => {
  beforeEach(() => {
    mutableStore.isGranularAgentStateActive = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (global as any).Worker = jest.fn(() => ({terminate: jest.fn(), onmessage: null}));
    global.URL.createObjectURL = jest.fn(() => 'blob:granular');
    global.URL.revokeObjectURL = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    if (typeof window.HTMLElement.prototype.attachInternals !== 'function') {
      window.HTMLElement.prototype.attachInternals = jest.fn();
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should render the granular agent state from the store for a granular session', () => {
    const onStateChange = jest.fn();
    const hookSpy = jest.spyOn(helper, 'useGranularAgentState');
    render(<GranularAgentState onStateChange={onStateChange} />);

    expect(hookSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent1',
        channelStates: store.channelStates,
        idleCodes: store.idleCodes,
        onStateChange,
      })
    );
    expect(screen.getByTestId('granular-state-pill')).toHaveTextContent('Tea Break');
  });

  it('should render nothing and not start the hook when the session is not granular', () => {
    mutableStore.isGranularAgentStateActive = false;
    const hookSpy = jest.spyOn(helper, 'useGranularAgentState');
    const {container} = render(<GranularAgentState />);

    expect(container).toBeEmptyDOMElement();
    expect(hookSpy).not.toHaveBeenCalled();
  });

  it('should report render errors through onErrorCallback', () => {
    jest.spyOn(helper, 'useGranularAgentState').mockImplementation(() => {
      throw new Error('render failed');
    });
    const {container} = render(<GranularAgentState />);

    expect(container).toBeEmptyDOMElement();
    expect(store.onErrorCallback).toHaveBeenCalledWith('GranularAgentState', expect.any(Error));
  });
});
