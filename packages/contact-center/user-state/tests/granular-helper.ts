import {renderHook, act, waitFor} from '@testing-library/react';
import {mockChannelStates} from '@webex/test-fixtures';
import {mockLoginChannelStates} from '../../test-fixtures/src/fixtures';
import type {ChannelStates, ChannelType, IContactCenter, IdleCode} from '@webex/cc-store';
import {useGranularAgentState} from '../src/helper';

describe('useGranularAgentState', () => {
  const idleCodes: IdleCode[] = [
    {id: '0', name: 'Available', isSystem: true, isDefault: false},
    {id: 'code1', name: 'Tea Break', isSystem: false, isDefault: false},
    {id: 'code2', name: 'Meeting', isSystem: false, isDefault: true},
  ];
  const logger = {log: jest.fn(), info: jest.fn(), error: jest.fn(), warn: jest.fn(), trace: jest.fn()};
  const onStateChange = jest.fn();
  let setAgentState: jest.Mock;
  let workerMock: {terminate: jest.Mock; onmessage: ((event: {data: number}) => void) | null};
  let cc: IContactCenter;
  const listeners = new Map<string, (data: {channelType?: ChannelType}) => void>();

  const renderGranularHook = (channelStates: ChannelStates = mockChannelStates, lastStateChangeTimestamp?: number) =>
    renderHook(() =>
      useGranularAgentState({
        cc,
        agentId: 'agent1',
        channelStates,
        idleCodes,
        logger,
        onStateChange,
        lastStateChangeTimestamp,
      })
    );

  beforeEach(() => {
    setAgentState = jest.fn().mockResolvedValue({data: {}});
    listeners.clear();
    cc = {
      setAgentState,
      on: jest.fn((event: string, callback: (data: {channelType?: ChannelType}) => void) => {
        listeners.set(event, callback);
      }),
      off: jest.fn((event: string) => {
        listeners.delete(event);
      }),
    } as unknown as IContactCenter;
    workerMock = {terminate: jest.fn(), onmessage: null};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (global as any).Worker = jest.fn(() => workerMock);
    global.URL.createObjectURL = jest.fn(() => 'blob:granular');
    global.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should build channel views and selectable idle codes from the store state', () => {
    const {result} = renderGranularHook();
    expect(result.current.channels.map((channel) => channel.channelType)).toEqual([
      'telephony',
      'chat',
      'email',
      'social',
    ]);
    expect(result.current.idleCodes.map((code) => code.id)).toEqual(['code1', 'code2']);
  });

  it('should update now from the timer worker, revoke the blob URL, and terminate it on unmount', () => {
    const {result, unmount} = renderGranularHook();
    act(() => workerMock.onmessage?.({data: 123456}));
    expect(result.current.now).toBe(123456);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:granular');
    unmount();
    expect(workerMock.terminate).toHaveBeenCalled();
  });

  it('should use the login timestamp when channel states have none', () => {
    const {result} = renderGranularHook(mockLoginChannelStates, 5_000);
    expect(result.current.channels[0].stateChangeTimestamp).toBe(5_000);
  });

  it('should keep the login baseline for an untouched channel after another channel changes', () => {
    const login: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result, rerender} = renderHook(
      ({channelStates, lastStateChangeTimestamp}: {channelStates: ChannelStates; lastStateChangeTimestamp?: number}) =>
        useGranularAgentState({
          cc,
          agentId: 'agent1',
          channelStates,
          idleCodes,
          logger,
          onStateChange,
          lastStateChangeTimestamp,
        }),
      {initialProps: {channelStates: login, lastStateChangeTimestamp: 5_000}}
    );
    const chatStart = () =>
      result.current.channels.find((channel) => channel.channelType === 'chat')?.stateChangeTimestamp;
    expect(chatStart()).toBe(5_000);
    // Voice changes: it gains its own timestamp and the store's primary timestamp moves to 9000.
    rerender({
      channelStates: {
        telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0', stateChangeTimestamp: 9_000},
        chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      },
      lastStateChangeTimestamp: 9_000,
    });
    // Chat never changed, so its timer keeps the login baseline, not Voice's new timestamp.
    expect(chatStart()).toBe(5_000);
  });

  it('should set every non-available channel Available and call onStateChange', async () => {
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(setAgentState).toHaveBeenCalledWith({
      state: 'Available',
      auxCodeId: '0',
      agentId: 'agent1',
      lastStateChangeReason: '',
      channelType: ['telephony', 'chat', 'email', 'social'],
    });
    expect(onStateChange).toHaveBeenCalledWith(idleCodes[0], ['telephony', 'chat', 'email', 'social']);
  });

  it('should send only channels not already on the selected idle code', async () => {
    const {result} = renderGranularHook({...mockChannelStates, chat: {...mockChannelStates.chat, auxCodeId: 'code2'}});
    await act(async () => {
      await result.current.setAllIdle(idleCodes[2]);
    });
    expect(setAgentState).toHaveBeenCalledWith(
      expect.objectContaining({state: 'Idle', auxCodeId: 'code2', channelType: ['telephony', 'email', 'social']})
    );
  });

  it('should not call the SDK when every channel is already in the requested state', async () => {
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    expect(setAgentState).not.toHaveBeenCalled();
    expect(onStateChange).not.toHaveBeenCalled();
  });

  it('should idle a channel with the most recently used idle code', async () => {
    const channelStates: ChannelStates = {
      telephony: {
        agentState: 'Idle',
        pendingIdle: false,
        auxCodeId: 'code2',
        lastIdleCodeChangeTimestamp: 9000,
      },
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1', stateChangeTimestamp: 2000},
      email: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
    };
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.applyChannelAvailability({email: false});
    });
    expect(setAgentState).toHaveBeenCalledWith(
      expect.objectContaining({state: 'Idle', auxCodeId: 'code2', channelType: ['email']})
    );
  });

  it('should apply Available channels first, then Idle channels with the last used idle code', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
    };
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.applyChannelAvailability({telephony: true, chat: false});
    });
    expect(setAgentState.mock.calls.map(([data]) => [data.state, data.auxCodeId, data.channelType])).toEqual([
      ['Available', '0', ['telephony']],
      ['Idle', 'code1', ['chat']],
    ]);
    // A mixed change reports each group separately, with the channels that group targeted.
    expect(onStateChange).toHaveBeenNthCalledWith(1, idleCodes[0], ['telephony']);
    expect(onStateChange).toHaveBeenNthCalledWith(2, idleCodes[1], ['chat']);
  });

  it('should report a failed request and log it', async () => {
    setAgentState.mockRejectedValue(new Error('request failed'));
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllAvailable();
    });
    await waitFor(() => expect(result.current.hasStateChangeError).toBe(true));
    expect(onStateChange).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'CC-Widgets: GranularAgentState: Error setting agent state - request failed',
      expect.objectContaining({module: 'useGranularAgentState'})
    );
  });

  it('should report a later channel failure after the request resolves on the first channel', async () => {
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(result.current.hasStateChangeError).toBe(false);
    expect(onStateChange).toHaveBeenCalled();
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'chat'});
    });
    expect(result.current.hasStateChangeError).toBe(true);
  });

  it('should still surface a foreground failure after a late success from a superseded request', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates);
    // First request resolves on the first channel, leaving telephony/chat pending.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    // A second, different request (Idle) becomes the foreground request with its own pending set.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    // A late success for telephony belongs to the oldest request, not the foreground one.
    act(() => {
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'telephony'});
    });
    // The foreground request's telephony then fails: still surfaced, not retired by the old success.
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'telephony'});
    });
    expect(result.current.hasStateChangeError).toBe(true);
  });

  it('should not raise a foreground alert for a failure owned by a superseded request', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates);
    // First request resolves on the first channel, leaving telephony/chat pending.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    // A second, different request (Idle) becomes the foreground request.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    // A late chat failure belongs to the oldest request, not the foreground one, so no alarm.
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'chat'});
    });
    expect(result.current.hasStateChangeError).toBe(false);
    // The foreground request then succeeds on both channels; the alert stays clear.
    act(() => {
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'telephony'});
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'chat'});
    });
    expect(result.current.hasStateChangeError).toBe(false);
  });

  it('should re-target a channel still settling toward a superseded state', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates);
    // Select Available for all; the request resolves on the first channel, leaving both pending.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    // Only Voice actually goes Available; Chat is still settling toward Available.
    act(() => {
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'telephony'});
    });
    setAgentState.mockClear();
    // Now select the Break idle code for all. Chat's stored state still matches Break, but it is
    // in transit toward the superseded Available, so it must be re-sent to honour the latest pick.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.state).toBe('Idle');
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should surface a failure after a no-op re-selection of a still-pending channel', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates);
    // Sends only Chat (Voice already Available); Chat stays pending.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    setAgentState.mockClear();
    // Re-selecting Available is a no-op: Chat is already heading Available. It must not steal
    // foreground ownership from the request that still owns Chat.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(setAgentState).not.toHaveBeenCalled();
    // Chat then fails; the agent's latest (Available) selection is still reported.
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'chat'});
    });
    expect(result.current.hasStateChangeError).toBe(true);
  });

  it('should keep an accepted group target when a later Manage group fails', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      email: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
    };
    // The Available group (telephony/chat) succeeds; the Idle group (email) rejects.
    setAgentState.mockResolvedValueOnce({data: {}}).mockRejectedValueOnce(new Error('idle failed'));
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.applyChannelAvailability({telephony: true, chat: true, email: false});
    });
    expect(result.current.hasStateChangeError).toBe(true);
    setAgentState.mockReset();
    setAgentState.mockResolvedValue({data: {}});
    // Break for all: Chat's retained Available target means it is still re-sent to honour the pick.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should surface a failure for a pending channel a newer edit did not target', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates);
    // All-Available sends only Chat (Voice already Available); Chat stays pending.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    // A Manage edit turns only Voice Idle; it becomes foreground but does not target Chat.
    await act(async () => {
      await result.current.applyChannelAvailability({telephony: false});
    });
    // Chat's original Available then fails; still surfaced since nothing superseded Chat's target.
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'chat'});
    });
    expect(result.current.hasStateChangeError).toBe(true);
  });

  it('should ignore a channel failure that was not part of the request', async () => {
    const {result} = renderGranularHook({
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    });
    await act(async () => {
      await result.current.setAllAvailable();
    });
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'email'});
    });
    expect(result.current.hasStateChangeError).toBe(false);
  });

  it('should ignore a second request while the first is still in flight', async () => {
    let resolveRequest: (value: {data: object}) => void = () => undefined;
    setAgentState.mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      })
    );
    const {result} = renderGranularHook();
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.setAllAvailable();
    });
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(setAgentState).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveRequest({data: {}});
      await first;
    });
    expect(result.current.isPending).toBe(false);
  });

  it('should clear the error on the next request', async () => {
    setAgentState.mockRejectedValueOnce(new Error('request failed'));
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(result.current.hasStateChangeError).toBe(true);
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(result.current.hasStateChangeError).toBe(false);
  });
});
