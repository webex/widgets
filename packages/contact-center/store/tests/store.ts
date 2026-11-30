import {makeAutoObservable} from 'mobx';
import Webex from '@webex/contact-center';
import store from '../src/store'; // Adjust the import path as necessary
import {IStore} from '../src/store.types';
import {mockProfile} from '@webex/test-fixtures';

let mockShouldCallback = true;
let webexInitSpy;
console.log = jest.fn(); // Mock console.log

jest.mock('mobx', () => ({
  makeAutoObservable: jest.fn(),
  observable: {ref: jest.fn()},
  runInAction: (action: () => void) => action(),
}));

jest.mock('@webex/contact-center', () => ({
  init: jest.fn(() => ({
    once: jest.fn((event, callback) => {
      if (event === 'ready' && mockShouldCallback) {
        callback();
      }
    }),
    cc: {
      register: jest.fn().mockResolvedValue(mockProfile),
      LoggerProxy: {
        error: jest.fn(),
        log: jest.fn(),
        warn: jest.fn(),
        info: jest.fn(),
        trace: jest.fn(),
      },
    },
  })),
}));

describe('Store', () => {
  let mockWebex;
  let storeInstance: IStore;

  beforeEach(() => {
    // Reset store values before each test since store is a singleton
    storeInstance = store.getInstance();
    //@ts-expect-error  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
    mockWebex = Webex.init({
      config: {anyConfig: true},
      credentials: {
        access_token: 'fake_token',
      },
    });

    //@ts-expect-error  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
    webexInitSpy = jest.spyOn(Webex, 'init');
    jest.useFakeTimers(); // Use fake timers for testing setTimeout
  });

  afterEach(() => {
    jest.useRealTimers(); // Restore real timers after each test
  });

  it('should initialize with default values', () => {
    expect(storeInstance.teams).toEqual([]);
    expect(storeInstance.loginOptions).toEqual([]);
    expect(storeInstance.idleCodes).toEqual([]);
    expect(storeInstance.agentId).toBe('');
    expect(storeInstance.dataCenter).toBe('');
    expect(storeInstance.wrapupCodes).toEqual([]);
    expect(storeInstance.currentTask).toBeNull();
    expect(storeInstance.isAgentLoggedIn).toBe(false);
    expect(storeInstance.deviceType).toBe('');
    expect(storeInstance.taskList).toEqual({});
    expect(storeInstance.agentProfile).toEqual({});
    expect(storeInstance.isGranularAgentStateActive).toBe(false);
    expect(storeInstance.channelStatesMap).toEqual({});

    expect(makeAutoObservable).toHaveBeenCalledWith(storeInstance, {
      cc: expect.any(Function),
      aiSummaries: expect.any(Function),
    });
  });

  describe('refreshAgentStateControl', () => {
    const channelState = (agentState: string) => ({
      agentState,
      pendingIdle: false,
      availableChannelCount: 1,
      totalChannelCount: 1,
      stateChangeReason: '',
      stateChangeTimestamp: 0,
    });

    beforeEach(() => {
      storeInstance.isGranularAgentStateActive = false;
      storeInstance.channelStatesMap = {};
    });

    it('replaces the map with a supplied channel snapshot', () => {
      const channelStates = {chat: channelState('Available')};

      storeInstance.refreshAgentStateControl(channelStates);

      expect(storeInstance.isGranularAgentStateActive).toBe(true);
      expect(storeInstance.channelStatesMap).toEqual(channelStates);
      expect(storeInstance.channelStatesMap).not.toBe(channelStates);
    });

    it('treats an empty supplied snapshot as an active V2 session', () => {
      storeInstance.refreshAgentStateControl({});

      expect(storeInstance.isGranularAgentStateActive).toBe(true);
      expect(storeInstance.channelStatesMap).toEqual({});
    });

    it('clears the map when a V1 event has no channel snapshot', () => {
      storeInstance.isGranularAgentStateActive = true;
      storeInstance.channelStatesMap = {telephony: channelState('Idle')};

      storeInstance.refreshAgentStateControl();

      expect(storeInstance.isGranularAgentStateActive).toBe(false);
      expect(storeInstance.channelStatesMap).toEqual({});
    });
  });

  describe('registerCC', () => {
    describe('channel snapshot lifetime', () => {
      let previousAgentProfile: IStore['agentProfile'];

      beforeEach(() => {
        previousAgentProfile = {...storeInstance.agentProfile};
      });

      afterEach(() => {
        storeInstance.agentProfile = previousAgentProfile;
      });

      it('preserves an active relogin snapshot received before register resolves', async () => {
        const channelStates = {
          chat: {
            agentState: 'Engaged',
            pendingIdle: true,
            availableChannelCount: 0,
            totalChannelCount: 2,
            stateChangeReason: '',
            stateChangeTimestamp: 1,
          },
        };
        mockWebex.cc.register.mockImplementation(() => {
          storeInstance.refreshAgentStateControl(channelStates);
          return Promise.resolve(mockProfile);
        });

        await storeInstance.registerCC(mockWebex);

        expect(storeInstance.isGranularAgentStateActive).toBe(true);
        expect(storeInstance.channelStatesMap).toEqual(channelStates);
      });

      it('clears the previous snapshot when registering a different SDK instance', async () => {
        storeInstance.cc = {} as never;
        storeInstance.isGranularAgentStateActive = true;
        storeInstance.channelStatesMap = {telephony: {agentState: 'Available'}} as never;

        await storeInstance.registerCC(mockWebex);

        expect(storeInstance.isGranularAgentStateActive).toBe(false);
        expect(storeInstance.channelStatesMap).toEqual({});
      });
    });

    it('should initialise store values on successful register', async () => {
      const mockAgentName = 'John Doe';
      const date = new Date().getTime();
      const mockResponse = {
        teams: [{id: 'team1', name: 'Team 1'}],
        loginVoiceOptions: ['option1', 'option2'],
        idleCodes: [{id: 'code1', name: 'Code 1', isSystem: false, isDefault: false}],
        agentId: 'agent1',
        isAgentLoggedIn: true,
        deviceType: 'BROWSER',
        dialNumber: '12345',
        lastStateAuxCodeId: 'auxCodeId',
        lastStateChangeTimestamp: date,
        agentName: mockAgentName,
        environment: 'produs1',
        isTimeoutDesktopInactivityEnabled: true,
        timeoutDesktopInactivityMins: 15,
      };
      mockWebex.cc.register.mockResolvedValue(mockResponse);

      await storeInstance.registerCC(mockWebex);

      expect(storeInstance.teams).toEqual(mockResponse.teams);
      expect(storeInstance.loginOptions).toEqual(mockResponse.loginVoiceOptions);
      expect(storeInstance.idleCodes).toEqual(mockResponse.idleCodes);
      expect(storeInstance.agentId).toEqual(mockResponse.agentId);
      expect(storeInstance.isAgentLoggedIn).toEqual(mockResponse.isAgentLoggedIn);
      expect(storeInstance.deviceType).toEqual(mockResponse.deviceType);
      expect(storeInstance.currentState).toEqual(mockResponse.lastStateAuxCodeId);
      expect(storeInstance.lastStateChangeTimestamp).toEqual(date);
      expect(storeInstance.agentProfile).toEqual({
        agentName: mockAgentName,
        isTimeoutDesktopInactivityEnabled: true,
        timeoutDesktopInactivityMins: 15,
      });
      expect(storeInstance.dataCenter).toEqual(mockResponse.environment);
    });

    it('preserves the relogin organization when registration omits it', async () => {
      const previousProfile = storeInstance.agentProfile;
      storeInstance.agentProfile = {orgId: 'relogin-org', agentSessionId: 'relogin-session'};
      mockWebex.cc.register.mockResolvedValue({
        ...mockProfile,
        orgId: undefined,
        isAgentLoggedIn: true,
        agentSessionId: 'relogin-session',
      });

      try {
        await storeInstance.registerCC(mockWebex);

        expect(storeInstance.agentProfile.orgId).toBe('relogin-org');
        expect(storeInstance.agentProfile.agentSessionId).toBe('relogin-session');
      } finally {
        storeInstance.agentProfile = previousProfile;
      }
    });

    it('uses the organization supplied by registration', async () => {
      const previousProfile = storeInstance.agentProfile;
      storeInstance.agentProfile = {orgId: 'previous-org'};
      mockWebex.cc.register.mockResolvedValue({...mockProfile, orgId: 'registered-org'});

      try {
        await storeInstance.registerCC(mockWebex);

        expect(storeInstance.agentProfile.orgId).toBe('registered-org');
      } finally {
        storeInstance.agentProfile = previousProfile;
      }
    });

    it('recovers the organization from SDK credentials after a silent session restore', async () => {
      const previousProfile = storeInstance.agentProfile;
      storeInstance.agentProfile = {};
      mockWebex.credentials = {getOrgId: jest.fn(() => 'sdk-org')};
      mockWebex.cc.register.mockResolvedValue({
        ...mockProfile,
        orgId: undefined,
        isAgentLoggedIn: true,
        agentSessionId: 'restored-session',
      });

      try {
        await storeInstance.registerCC(mockWebex);

        expect(storeInstance.agentProfile.orgId).toBe('sdk-org');
        expect(storeInstance.agentProfile.agentSessionId).toBe('restored-session');
      } finally {
        storeInstance.agentProfile = previousProfile;
      }
    });

    it('should log an error on failed register', async () => {
      const mockError = new Error('Register failed');
      mockWebex.cc.register.mockRejectedValue(mockError);

      try {
        await storeInstance.registerCC(mockWebex);
      } catch (error) {
        expect(error).toEqual(mockError);
        expect(storeInstance.logger.error).toHaveBeenCalledWith(
          'CC-Widgets: Contact-center registerCC(): failed - Error: Register failed',
          {
            method: 'registerCC',
            module: 'cc-store#store.ts',
          }
        );
      }
    });

    it('should throw error if webex and cc object are not present', async () => {
      try {
        storeInstance.cc = undefined;
        await storeInstance.registerCC(undefined);
      } catch (error) {
        expect(error.message).toEqual('Webex SDK not initialized');
      }
    });
  });

  describe('init', () => {
    it('should call eventListenerCallback ', async () => {
      const eventListenerCallback = jest.fn();
      const initParams = {webex: mockWebex};

      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();
      webexInitSpy.mockClear();

      await storeInstance.init(initParams, eventListenerCallback);

      expect(eventListenerCallback).toHaveBeenCalled();
      expect(storeInstance.registerCC).toHaveBeenCalledWith(mockWebex);
      expect(webexInitSpy).not.toHaveBeenCalled();
    });

    it('should call registerCC if webex is in options', async () => {
      const initParams = {webex: mockWebex};
      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();
      webexInitSpy.mockClear();

      await storeInstance.init(initParams, jest.fn());

      expect(storeInstance.registerCC).toHaveBeenCalledWith(mockWebex);
      expect(webexInitSpy).not.toHaveBeenCalled();
    });

    it('sets enableWxBetterTogether from webex.config.cc when init receives a preinitialized webex instance', async () => {
      const preinitializedWebex = {
        ...mockWebex,
        config: {cc: {enableWxBetterTogether: true}},
      };
      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();

      await storeInstance.init({webex: preinitializedWebex}, jest.fn());

      expect(storeInstance.enableWxBetterTogether).toBe(true);
    });

    it('should initialize webex and call registerCC on ready event', async () => {
      //@ts-expect-error  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
      webexInitSpy = jest.spyOn(Webex, 'init').mockReturnValue(mockWebex);
      jest.spyOn(storeInstance, 'registerCC').mockClear();

      const initParams = {
        webexConfig: {anyConfig: true},
        access_token: 'fake_token',
      };

      await storeInstance.init(initParams, jest.fn());

      expect(webexInitSpy).toHaveBeenCalledWith({
        config: initParams.webexConfig,
        credentials: {access_token: initParams.access_token},
      });

      expect(storeInstance.registerCC).toHaveBeenCalledWith(mockWebex);
    });

    it('sets enableWxBetterTogether from webexConfig.cc at init', async () => {
      //@ts-expect-error  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
      webexInitSpy = jest.spyOn(Webex, 'init').mockReturnValue(mockWebex);
      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();

      await storeInstance.init(
        {
          webexConfig: {cc: {enableWxBetterTogether: true}},
          access_token: 'fake_token',
        },
        jest.fn()
      );

      expect(storeInstance.enableWxBetterTogether).toBe(true);
    });

    it('defaults enableWxBetterTogether to false when webexConfig.cc flag is absent', async () => {
      //@ts-expect-error  To be fixed in SDK - https://jira-eng-sjc12.cisco.com/jira/browse/CAI-6762
      webexInitSpy = jest.spyOn(Webex, 'init').mockReturnValue(mockWebex);
      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();

      await storeInstance.init(
        {
          webexConfig: {},
          access_token: 'fake_token',
        },
        jest.fn()
      );

      expect(storeInstance.enableWxBetterTogether).toBe(false);
    });

    it('should log an error and reject the promise if registerCC fails in init method', async () => {
      const initParams = {
        webexConfig: {anyConfig: true},
        access_token: 'fake_token',
      };

      const error = new Error('registerCC failed');
      jest.spyOn(storeInstance, 'registerCC').mockRejectedValue(error);

      // Provide a logger so the init() error handler can log without failing
      storeInstance.logger = {
        error: jest.fn(),
        log: jest.fn(),
        warn: jest.fn(),
        info: jest.fn(),
        trace: jest.fn(),
      };

      await expect(storeInstance.init(initParams, jest.fn())).rejects.toThrow('registerCC failed');

      expect(storeInstance.logger.error).toHaveBeenCalledWith(
        'CC-Widgets: Store init(): registration failed - Error: registerCC failed',
        {
          module: 'cc-store#store.ts',
          method: 'init',
        }
      );
    });

    it('should reject the promise if Webex SDK fails to initialize', async () => {
      const initParams = {
        webexConfig: {anyConfig: true},
        access_token: 'fake_token',
      };

      mockShouldCallback = false;

      jest.spyOn(storeInstance, 'registerCC').mockResolvedValue();

      const initPromise = storeInstance.init(initParams, jest.fn());

      jest.runAllTimers(); // Fast-forward the timers to simulate timeout

      await expect(initPromise).rejects.toThrow('Webex SDK failed to initialize');
    });

    it('should clear timeout and reject if Webex.init throws synchronously', async () => {
      const initParams = {
        webexConfig: {anyConfig: true},
        access_token: 'fake_token',
      };

      const syncError = new Error('sync init error');
      // @ts-expect-error overriding mock implementation for this test
      const initSpy = jest.spyOn(Webex, 'init').mockImplementation(() => {
        throw syncError;
      });

      await expect(storeInstance.init(initParams, jest.fn())).rejects.toThrow('sync init error');

      expect(initSpy).toHaveBeenCalledWith({
        config: initParams.webexConfig,
        credentials: {
          access_token: initParams.access_token,
        },
      });
    });
  });
});
