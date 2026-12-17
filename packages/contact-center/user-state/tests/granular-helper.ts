import {renderHook, act, waitFor} from '@testing-library/react';
import {mockChannelStates} from '@webex/test-fixtures';
import {mockLoginChannelStates} from '../../test-fixtures/src/fixtures';
import type {ChannelStates, ChannelType, IContactCenter, IdleCode} from '@webex/cc-store';
import {useGranularAgentState, resetGranularRequestBookkeeping} from '../src/helper';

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
  const listeners = new Map<string, (data: {channelType?: ChannelType; agentSessionId?: string}) => void>();

  const renderGranularHook = (
    channelStates: ChannelStates = mockChannelStates,
    lastStateChangeTimestamp?: number,
    agentSessionId?: string
  ) =>
    renderHook(() =>
      useGranularAgentState({
        cc,
        agentId: 'agent1',
        channelStates,
        idleCodes,
        logger,
        onStateChange,
        lastStateChangeTimestamp,
        agentSessionId,
      })
    );

  beforeEach(() => {
    resetGranularRequestBookkeeping();
    setAgentState = jest.fn().mockResolvedValue({data: {}});
    listeners.clear();
    cc = {
      setAgentState,
      on: jest.fn((event: string, callback: (data: {channelType?: ChannelType; agentSessionId?: string}) => void) => {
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

  it('should keep the login baseline for an untouched channel across a widget remount', () => {
    const login: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const renderBaselineHook = (props: {channelStates: ChannelStates; lastStateChangeTimestamp?: number}) =>
      renderHook(
        ({
          channelStates,
          lastStateChangeTimestamp,
        }: {
          channelStates: ChannelStates;
          lastStateChangeTimestamp?: number;
        }) =>
          useGranularAgentState({
            cc,
            agentId: 'agent1',
            channelStates,
            idleCodes,
            logger,
            onStateChange,
            lastStateChangeTimestamp,
            agentSessionId: 'session-a',
          }),
        {initialProps: props}
      );
    const chatStart = (result: {current: {channels: {channelType: ChannelType; stateChangeTimestamp?: number}[]}}) =>
      result.current.channels.find((channel) => channel.channelType === 'chat')?.stateChangeTimestamp;
    const first = renderBaselineHook({channelStates: login, lastStateChangeTimestamp: 5_000});
    expect(chatStart(first.result)).toBe(5_000);
    first.unmount();
    // Voice changed while the widget was hidden: the store's primary timestamp advanced to 9000.
    const advanced: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0', stateChangeTimestamp: 9_000},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const second = renderBaselineHook({channelStates: advanced, lastStateChangeTimestamp: 9_000});
    // Chat still shows the original login baseline, not Voice's advanced timestamp.
    expect(chatStart(second.result)).toBe(5_000);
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

  it('should retain an in-flight sibling after a backend channel failure in the same group', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    // Backend channel failure: the request rejects on the first channel (tagged with the SDK's
    // stateChange error id), telephony's failure arrives as an event, and chat is still settling.
    setAgentState.mockRejectedValueOnce(
      Object.assign(new Error('channel failed'), {id: 'Service.aqm.agent.stateChange'})
    );
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.setAllAvailable();
    });
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'telephony'});
    });
    setAgentState.mockClear();
    setAgentState.mockResolvedValue({data: {}});
    // Break for all before chat settles: chat's retained Available target means it is re-sent.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should drop targets on a transport failure so an identical retry is re-sent', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    // Transport/dispatch failure: rejects with no per-channel notification and no backend error id.
    setAgentState.mockRejectedValueOnce(new Error('network down'));
    const {result} = renderGranularHook(channelStates, undefined, 'session-a');
    await act(async () => {
      await result.current.setAllAvailable();
    });
    expect(result.current.hasStateChangeError).toBe(true);
    setAgentState.mockClear();
    setAgentState.mockResolvedValue({data: {}});
    // The failed submission left no target behind, so retrying All-Available re-sends Chat.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should drop outstanding targets on a synchronous SDK validation error', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const validationError = Object.assign(new Error('NO_ACTIVE_CHANNELS'), {
      details: {type: 'SDK_VALIDATION_ERROR'},
    });
    setAgentState.mockRejectedValueOnce(validationError);
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.setAllAvailable();
    });
    setAgentState.mockClear();
    setAgentState.mockResolvedValue({data: {}});
    // The validation error never reached the backend, so its targets were dropped: requesting
    // Available again re-sends both channels instead of treating them as already heading there.
    await act(async () => {
      await result.current.setAllAvailable();
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toEqual(expect.arrayContaining(['telephony', 'chat']));
  });

  it('should preserve outstanding targets across a widget remount in the same session', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const first = renderGranularHook(channelStates, undefined, 'session-a');
    await act(async () => {
      await first.result.current.setAllAvailable();
    });
    // Both channels are still settling toward Available (no success events yet).
    first.unmount();
    setAgentState.mockClear();
    // Remount within the same session (same session id, so the bookkeeping is not reset).
    const second = renderGranularHook(channelStates, undefined, 'session-a');
    // The retained targets mean both channels are already heading to Available, so a repeat
    // request is a no-op — without cross-remount persistence it would re-send them.
    await act(async () => {
      await second.result.current.setAllAvailable();
    });
    expect(setAgentState).not.toHaveBeenCalled();
  });

  it('should retire a target that settles while the widget is unmounted so a retry is sent on remount', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const first = renderGranularHook(channelStates, undefined, 'session-a');
    // All-Available sends only Chat (Voice already Available); Chat stays pending.
    await act(async () => {
      await first.result.current.setAllAvailable();
    });
    first.unmount();
    // While unmounted, Chat's request fails; the session-scoped listener must still retire its target.
    act(() => {
      listeners.get('agent:stateChangeFailed')?.({channelType: 'chat', agentSessionId: 'session-a'});
    });
    setAgentState.mockClear();
    // Remount the same session and retry All-Available: Chat's stale target is gone, so it is re-sent.
    const second = renderGranularHook(channelStates, undefined, 'session-a');
    await act(async () => {
      await second.result.current.setAllAvailable();
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should drop outstanding targets when the station session changes', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const first = renderGranularHook(channelStates, undefined, 'session-a');
    await act(async () => {
      await first.result.current.setAllAvailable();
    });
    first.unmount();
    setAgentState.mockClear();
    // A relogin rotates the session id: the new session must not inherit the old targets, so the
    // same request is re-sent instead of being deduped as already heading to Available.
    const second = renderGranularHook(channelStates, undefined, 'session-b');
    await act(async () => {
      await second.result.current.setAllAvailable();
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toEqual(expect.arrayContaining(['telephony', 'chat']));
  });

  it('should ignore a channel success from a stale station session', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    const {result} = renderGranularHook(channelStates, undefined, 'session-new');
    await act(async () => {
      await result.current.setAllAvailable();
    });
    setAgentState.mockClear();
    // A delayed success from the previous session must not retire chat's outstanding target.
    act(() => {
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'chat', agentSessionId: 'session-old'});
    });
    // Break for all: chat's retained Available target means it is still re-sent.
    await act(async () => {
      await result.current.setAllIdle(idleCodes[1]);
    });
    const lastCall = setAgentState.mock.calls[setAgentState.mock.calls.length - 1]?.[0];
    expect(lastCall?.channelType).toContain('chat');
  });

  it('should diff the second Manage group against the latest channel state, not the pre-Apply snapshot', async () => {
    const initial: ChannelStates = {
      email: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    let resolveFirst: (value: {data: object}) => void = () => undefined;
    setAgentState
      .mockImplementationOnce(() => new Promise<{data: object}>((resolve) => (resolveFirst = resolve)))
      .mockResolvedValue({data: {}});
    const {result, rerender} = renderHook(
      ({cs}: {cs: ChannelStates}) =>
        useGranularAgentState({
          cc,
          agentId: 'agent1',
          channelStates: cs,
          idleCodes,
          logger,
          onStateChange,
          agentSessionId: 'session-a',
        }),
      {initialProps: {cs: initial}}
    );
    // Turn Email on and Chat off: the Available group (Email) goes out first and stays in flight.
    let applyPromise: Promise<void> = Promise.resolve();
    act(() => {
      applyPromise = result.current.applyChannelAvailability({email: true, chat: false});
    });
    // While the first group awaits, the store confirms Chat became Available (a late success from an
    // earlier request) and re-renders the hook with the advanced map.
    rerender({cs: {email: initial.email, chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'}}});
    await act(async () => {
      resolveFirst({data: {}});
      await applyPromise;
    });
    // The Idle group must send Chat because the latest state has it Available, even though the
    // pre-Apply snapshot had it Idle.
    const idleCall = setAgentState.mock.calls.map(([data]) => data).find((data) => data.state === 'Idle');
    expect(idleCall?.channelType).toContain('chat');
  });

  it('should preserve the action guard across a widget remount so a new selection is not raced in', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    let resolveFirst: (value: {data: object}) => void = () => undefined;
    setAgentState
      .mockImplementationOnce(() => new Promise<{data: object}>((resolve) => (resolveFirst = resolve)))
      .mockResolvedValue({data: {}});
    const first = renderGranularHook(channelStates, undefined, 'session-a');
    let applyPromise: Promise<void> = Promise.resolve();
    act(() => {
      applyPromise = first.result.current.applyChannelAvailability({telephony: true});
    });
    // The Available group is in flight, so the action guard is held.
    first.unmount();
    const second = renderGranularHook(channelStates, undefined, 'session-a');
    setAgentState.mockClear();
    // A new selection during the in-flight action is ignored because the guard survives the remount
    // (otherwise it would race the old continuation and send conflicting requests).
    await act(async () => {
      await second.result.current.setAllIdle(idleCodes[1]);
    });
    expect(setAgentState).not.toHaveBeenCalled();
    // Let the original action finish so its continuation settles.
    await act(async () => {
      resolveFirst({data: {}});
      await applyPromise;
    });
  });

  it('should not dispatch a queued group into a new session after a logout/relogin mid-Apply', async () => {
    const sessionA: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
    };
    let resolveFirst: (value: {data: object}) => void = () => undefined;
    setAgentState
      .mockImplementationOnce(() => new Promise<{data: object}>((resolve) => (resolveFirst = resolve)))
      .mockResolvedValue({data: {}});
    const first = renderGranularHook(sessionA, undefined, 'session-a');
    let applyPromise: Promise<void> = Promise.resolve();
    act(() => {
      applyPromise = first.result.current.applyChannelAvailability({telephony: true, chat: false});
    });
    // The Available group (Voice) is in flight. Logout + relogin on the same cc instance: unmount
    // the old widget and mount a fresh session.
    first.unmount();
    renderGranularHook(
      {
        telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
        chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      },
      undefined,
      'session-b'
    );
    setAgentState.mockClear();
    // The old continuation now resolves its first group and would otherwise dispatch the Idle group.
    await act(async () => {
      resolveFirst({data: {}});
      await applyPromise;
    });
    // The superseded action must not dispatch its queued Idle group into the new session.
    expect(setAgentState).not.toHaveBeenCalled();
  });

  it('should diff a queued group that outlived a remount against the live map, not the unmounted snapshot', async () => {
    const sessionA: ChannelStates = {
      telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      email: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
    };
    let resolveEmail: (value: {data: object}) => void = () => undefined;
    setAgentState
      // Earlier request: Chat -> Available. Resolves on the first channel but Chat keeps settling
      // (no success notification yet), so its outstanding target remains.
      .mockResolvedValueOnce({data: {}})
      // Apply's Available group: Email -> Available, held in flight.
      .mockImplementationOnce(() => new Promise<{data: object}>((resolve) => (resolveEmail = resolve)))
      // Apply's queued Idle group: Chat -> Idle.
      .mockResolvedValue({data: {}});

    const first = renderGranularHook(sessionA, undefined, 'session-a');
    await act(async () => {
      await first.result.current.applyChannelAvailability({chat: true});
    });

    // Agent applies Email on / Chat off; the Available (Email) group is in flight.
    let applyPromise: Promise<void> = Promise.resolve();
    act(() => {
      applyPromise = first.result.current.applyChannelAvailability({email: true, chat: false});
    });

    // Host remounts the widget within the same session while Email is pending.
    first.unmount();
    const second = renderHook(
      ({channelStates}: {channelStates: ChannelStates}) =>
        useGranularAgentState({
          cc,
          agentId: 'agent1',
          channelStates,
          idleCodes,
          logger,
          onStateChange,
          agentSessionId: 'session-a',
        }),
      {initialProps: {channelStates: sessionA}}
    );

    // Chat's success lands on the new mount: it retires the outstanding target, and the store now
    // confirms Chat Available (the new mount re-renders with the live map).
    act(() => {
      listeners.get('agent:stateChangeSuccess')?.({channelType: 'chat', agentSessionId: 'session-a'});
    });
    second.rerender({
      channelStates: {
        telephony: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
        chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
        email: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      },
    });

    setAgentState.mockClear();
    // Email resolves, so the queued Idle group runs. It must diff Chat against the live map
    // (Available) and still send Chat -> Idle, not treat it as a no-op from the unmounted hook's
    // stale Idle snapshot (which would leave Chat Available and routable).
    await act(async () => {
      resolveEmail({data: {}});
      await applyPromise;
    });
    expect(setAgentState).toHaveBeenCalledWith(expect.objectContaining({state: 'Idle', channelType: ['chat']}));
    second.unmount();
  });

  it('should not let a throwing onStateChange abort the queued Idle group or report a failure', async () => {
    const channelStates: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
    };
    // The consumer callback throws after the Available group succeeds.
    onStateChange.mockImplementationOnce(() => {
      throw new Error('consumer boom');
    });
    const {result} = renderGranularHook(channelStates);
    await act(async () => {
      await result.current.applyChannelAvailability({telephony: true, chat: false});
    });
    // The Available group (telephony) went out and its callback threw, but the queued Idle group
    // (chat) is still dispatched and the thrown callback is not surfaced as a state-change failure.
    expect(setAgentState).toHaveBeenCalledWith(
      expect.objectContaining({state: 'Available', channelType: ['telephony']})
    );
    expect(setAgentState).toHaveBeenCalledWith(expect.objectContaining({state: 'Idle', channelType: ['chat']}));
    expect(result.current.hasStateChangeError).toBe(false);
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
