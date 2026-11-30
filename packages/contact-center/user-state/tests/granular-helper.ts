import {renderHook, act, waitFor} from '@testing-library/react';
import {mockChannelStates} from '@webex/test-fixtures';
import type {ChannelStates, IContactCenter, IdleCode} from '@webex/cc-store';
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
  let workerMock: {postMessage: jest.Mock; terminate: jest.Mock; onmessage: ((event: {data: number}) => void) | null};

  const renderGranularHook = (channelStates: ChannelStates = mockChannelStates) =>
    renderHook(() =>
      useGranularAgentState({
        cc: {setAgentState} as unknown as IContactCenter,
        agentId: 'agent1',
        channelStates,
        idleCodes,
        logger,
        onStateChange,
      })
    );

  beforeEach(() => {
    setAgentState = jest.fn().mockResolvedValue({data: {}});
    workerMock = {postMessage: jest.fn(), terminate: jest.fn(), onmessage: null};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (global as any).Worker = jest.fn(() => workerMock);
    global.URL.createObjectURL = jest.fn(() => 'blob:granular');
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

  it('should update now from the timer worker and terminate it on unmount', () => {
    const {result, unmount} = renderGranularHook();
    act(() => workerMock.onmessage?.({data: 123456}));
    expect(result.current.now).toBe(123456);
    unmount();
    expect(workerMock.terminate).toHaveBeenCalled();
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
    expect(onStateChange).toHaveBeenCalledWith(idleCodes[0]);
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
  });

  it('should report a failed request, log it and reset the loading flag', async () => {
    setAgentState.mockRejectedValue(new Error('request failed'));
    const {result} = renderGranularHook();
    await act(async () => {
      await result.current.setAllAvailable();
    });
    await waitFor(() => expect(result.current.hasStateChangeError).toBe(true));
    expect(result.current.isSettingAgentState).toBe(false);
    expect(onStateChange).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      'CC-Widgets: GranularAgentState: Error setting agent state - request failed',
      expect.objectContaining({module: 'useGranularAgentState'})
    );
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

  it('should be in progress while the request is pending', async () => {
    let resolveRequest: () => void = () => {};
    setAgentState.mockReturnValue(new Promise<void>((resolve) => (resolveRequest = resolve)));
    const {result} = renderGranularHook();
    act(() => {
      result.current.setAllAvailable();
    });
    expect(result.current.isSettingAgentState).toBe(true);
    await act(async () => resolveRequest());
    expect(result.current.isSettingAgentState).toBe(false);
  });
});
