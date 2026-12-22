import {reaction, runInAction} from 'mobx';
import {mockCC, mockProfile} from '@webex/test-fixtures';
import Store from '../src/store';
import {REGION_RECOVERY_EVENTS} from '@webex/contact-center';
import type {RegionRecoveryState} from '../src/store.types';

describe('SDK region recovery', () => {
  const store = Store.getInstance();
  const makeWebex = () => ({
    logger: mockCC.LoggerProxy,
    cc: {
      ...mockCC,
      on: jest.fn(),
      off: jest.fn(),
      register: jest.fn().mockResolvedValue(mockProfile),
    },
  });

  afterEach(() => {
    runInAction(() => {
      store.regionRecoveryState = undefined;
    });
  });

  it('subscribes before registration and keeps one listener for the current SDK', async () => {
    const webex = makeWebex();
    await store.registerCC(webex);
    await store.registerCC(webex);

    expect(webex.cc.on).toHaveBeenCalledTimes(1);
    expect(webex.cc.on).toHaveBeenCalledWith(REGION_RECOVERY_EVENTS.STATE_CHANGE, expect.any(Function));
    expect(webex.cc.on.mock.invocationCallOrder[0]).toBeLessThan(webex.cc.register.mock.invocationCallOrder[0]);

    const replacement = makeWebex();
    await store.registerCC(replacement);
    expect(webex.cc.off).toHaveBeenCalledWith(REGION_RECOVERY_EVENTS.STATE_CHANGE, webex.cc.on.mock.calls[0][1]);
    expect(replacement.cc.on).toHaveBeenCalledTimes(1);
  });

  it('replaces complete snapshots and reactively resumes controls on ready', async () => {
    const webex = makeWebex();
    await store.registerCC(webex);
    const listener = webex.cc.on.mock.calls[0][1] as (state: RegionRecoveryState) => void;
    const blocked: boolean[] = [];
    const dispose = reaction(
      () => store.isRecoveryBlocking,
      (value) => blocked.push(value)
    );
    const recovering: RegionRecoveryState = Object.freeze({
      status: 'recovering',
      reason: 'region-switch',
      operation: 'FAILOVER',
      scope: 'ORG',
      retryAfterMs: 50000,
    });
    listener(recovering);
    expect(store.regionRecoveryState).toBe(recovering);
    const ready: RegionRecoveryState = Object.freeze({status: 'ready', reason: 'region-switch'});
    listener(ready);

    expect(store.regionRecoveryState).toBe(ready);
    expect(store.regionRecoveryState.retryAfterMs).toBeUndefined();
    expect(store.regionRecoveryState.operation).toBeUndefined();
    expect(blocked).toEqual([true, false]);
    dispose();
  });

  it.each([
    ['recovering', true],
    ['ready', false],
    ['stationLoginRequired', true],
    ['unavailable', true],
  ] as const)('projects %s without starting another recovery flow', async (status, blocked) => {
    const webex = makeWebex();
    await store.registerCC(webex);
    runInAction(() => {
      store.isAgentLoggedIn = true;
    });
    const listener = webex.cc.on.mock.calls[0][1] as (state: RegionRecoveryState) => void;
    listener({status, reason: 'region-switch'});

    expect(store.isRecoveryBlocking).toBe(blocked);
    expect(store.isAgentLoggedIn).toBe(status !== 'stationLoginRequired');
    expect(webex.cc.register).toHaveBeenCalledTimes(1);
  });

  it('clears the old unavailable display after a successful explicit registration', async () => {
    const webex = makeWebex();
    await store.registerCC(webex);
    const listener = webex.cc.on.mock.calls[0][1] as (state: RegionRecoveryState) => void;
    listener({status: 'unavailable', reason: 'recovery-failed'});

    await store.registerCC();
    expect(store.regionRecoveryState).toBeUndefined();
  });
});
