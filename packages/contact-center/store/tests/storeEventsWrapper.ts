import {act, waitFor} from '@testing-library/react';

// Add a global mock for MediaStreamTrack to avoid undefined errors
// @ts-expect-error: Avoiding to mock the whole MediaStreamTrack class
global.MediaStreamTrack = class MediaStreamTrackMock {
  constructor() {
    // @ts-expect-error: Avoiding to mock the whole MediaStreamTrack class
    this.kind = 'audio';
  }
};

// Add a global mock for MediaStream to avoid undefined errors
// @ts-expect-error: Avoiding to mock the whole MediaStream class
global.MediaStream = class MediaStreamMock {
  constructor(tracks) {
    // @ts-expect-error: Avoiding to mock the whole MediaStream class
    this.tracks = tracks;
  }
};

// Mock console.error to prevent output during tests
console.error = jest.fn();
console.log = jest.fn();

import {CC_EVENTS, TASK_EVENTS} from '../src/store.types';
import type {AISummaryAction, AISummaryRole, RealTimeAssistPayload} from '../src/store.types';
import type {AISummary, AISummaryFeatureEnablement, AISummaryResponse, Task} from '@webex/contact-center';
import {aiSummaryFixtures} from '../../test-fixtures/src/aiSummaryFixtures';
import storeWrapper from '../src/storeEventsWrapper';
import {ITask} from '../src/store.types';
import {getConferenceParticipantDropRoster} from '../src/task-utils';
import {
  mockCC,
  mockTask as mockTaskFixture,
  makeMockTask,
  mockEntryPointsResponse,
  mockAddressBookEntriesResponse,
  mockQueueDetails,
} from '@webex/test-fixtures';

const TASK_MULTI_LOGIN_HYDRATE = 'task:multiLoginHydrate';

type WxAppEngagedMuteTask = ITask & {
  syncWxAppMuteFromCallDetails: jest.Mock;
  getWxAppMuted: jest.Mock;
  getWebexCallingCallId: jest.Mock;
};

const enableWxBetterTogetherInStore = (): void => {
  storeWrapper['store'].enableWxBetterTogether = true;
};

const asWxAppEngagedMuteTask = (task: ITask, options?: {muted?: boolean; callId?: string}): WxAppEngagedMuteTask => {
  const wxAppTask = task as WxAppEngagedMuteTask;
  wxAppTask.syncWxAppMuteFromCallDetails = jest.fn().mockResolvedValue(true);
  wxAppTask.getWxAppMuted = jest.fn().mockReturnValue(options?.muted ?? true);
  wxAppTask.getWebexCallingCallId = jest.fn().mockReturnValue(options?.callId ?? 'wxapp-call-id');

  return wxAppTask;
};

jest.mock('../src/store', () => ({
  getInstance: jest.fn().mockReturnValue({
    teams: 'mockTeams',
    loginOptions: 'mockLoginOptions',
    aiSummaries: {},
    featureFlags: {},
    cc: {
      on: jest.fn(),
      off: jest.fn(),
      addressBook: {
        getEntries: jest.fn(),
      },
      taskManager: {
        getAllTasks: jest.fn().mockReturnValue({}),
      },
      webex: {
        credentials: {
          getUserToken: jest.fn(),
        },
        internal: {
          device: {
            userId: 'mock-ci-user-id',
          },
        },
      },
    },
    logger: {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
      trace: jest.fn(),
    },
    idleCodes: [
      {
        id: 'mockId1',
        name: 'mockName',
        isSystem: false,
        isDefault: false,
      },
      {
        id: 'mockId2',
        name: 'RONA',
        isSystem: true,
        isDefault: false,
      },
      {
        id: 'mockId3',
        name: 'RONA2',
        isSystem: true,
        isDefault: false,
      },
    ],
    agentId: 'mockAgentId',
    wrapupCodes: [],
    currentTask: null,
    isAgentLoggedIn: false,
    deviceType: 'BROWSER',
    dialNumber: '12345',
    itemId: '1234',
    taskList: {},
    incomingTask: 'mockIncomingTask',
    currentState: 'mockCurrentState',
    lastStateChangeTimestamp: 'mockLastStateChangeTimestamp',
    lastIdleCodeChangeTimestamp: 'mockLastIdleCodeChangeTimestamp',
    showMultipleLoginAlert: 'mockShowMultipleLoginAlert',
    currentTheme: 'mockCurrentTheme',
    dataCenter: 'mockDataCenter',
    customState: 'mockCustomState',
    consultStartTimeStamp: null,
    callControlAudio: null,
    isQueueConsultInProgress: false,
    currentConsultQueueId: null,
    isEndConsultEnabled: true,
    allowConsultToQueue: false,
    isDeclineButtonEnabled: false,
    isDigitalChannelsInitialized: false,
    acceptedCampaignIds: new Set<string>(),
    showE911Modal: false,
    isEmergencyModalAlreadyDisplayed: false,
    realTimeAssist: {},
    setShowMultipleLoginAlert: jest.fn(),
    setCurrentState: jest.fn(),
    setLastStateChangeTimestamp: jest.fn(),
    setLastIdleCodeChangeTimestamp: jest.fn(),
    setDeviceType: jest.fn(),
    setDialNumber: jest.fn(),
    setTeamId: jest.fn(),
    init: jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
      setupIncomingTaskHandler(mockCC);
      return Promise.resolve();
    }),
    setCurrentTask: jest.fn(),
    refreshTaskList: jest.fn(),
    setCurrentTheme: jest.fn(),
    setIsAgentLoggedIn: jest.fn(),
    registerCC: jest.fn().mockResolvedValue(undefined),
  }),
}));

const mockAgentProfile = {
  deviceType: 'EXTENSION',
  mmProfile: {chat: 4, email: 5, social: 5, telephony: 1},
  roles: ['agent'],
  orgId: 'mockOrgId',
  profileType: 'BLENDED',
  isTimeoutDesktopInactivityEnabled: true,
  timeoutDesktopInactivityMins: 30,
};

const mockAgentProfilePayload = {
  ...mockAgentProfile,
  agentId: 'c5198251-b0ec-4a7f-b9dd-c29c86915694',
  chatCount: 4,
  deviceId: '1001',
  dn: '1001',
  emailCount: 5,
  eventType: 'AgentDesktopMessage',
  interactionIds: [],
  siteId: 'c6a5451f-5ba7-49a1-aee8-fbef70c19ece',
  type: 'AgentStationLoginSuccess',
  voiceCount: 1,
};

describe('storeEventsWrapper', () => {
  describe('storeEventsWrapper Proxies', () => {
    it('should proxy teams', () => {
      expect(storeWrapper.teams).toBe('mockTeams');
    });

    it('should proxy loginOptions', () => {
      expect(storeWrapper.loginOptions).toBe('mockLoginOptions');
    });

    it('should proxy idleCodes and include RONA', () => {
      expect(storeWrapper.idleCodes.length).toBe(2);
      expect(storeWrapper.idleCodes[1].name).toBe('RONA');
    });

    it('should proxy agentId', () => {
      expect(storeWrapper.agentId).toBe('mockAgentId');
    });

    it('should proxy deviceType', () => {
      expect(storeWrapper.deviceType).toBe('BROWSER');
    });

    it('should proxy wrapupCodes', () => {
      expect(storeWrapper.wrapupCodes).toEqual([]);
    });

    it('should proxy currentTask', () => {
      // Set the store's agentId to match the task's agentId
      storeWrapper['store'].agentId = 'agent1';
      const mockCurrentTask = makeMockTask({
        data: {
          interactionId: 'mockInteractionId',
          interaction: {
            state: 'connected',
            participants: {
              agent1: {
                hasJoined: true,
              },
            },
          },
          agentId: 'agent1',
        },
      });
      storeWrapper.setCurrentTask(mockCurrentTask);
      expect(storeWrapper.currentTask).toEqual(mockCurrentTask);
    });

    it('should proxy isAgentLoggedIn', () => {
      expect(storeWrapper.isAgentLoggedIn).toBe(false);
    });

    it('should proxy deviceType', () => {
      expect(storeWrapper.deviceType).toBe('BROWSER');
    });

    it('should proxy taskList', () => {
      expect(storeWrapper.taskList).toEqual({});
    });

    it('should proxy currentState', () => {
      expect(storeWrapper.currentState).toBe('mockCurrentState');
    });

    it('should proxy customState', () => {
      expect(storeWrapper.customState).toBe('mockCustomState');
    });

    it('should proxy lastStateChangeTimestamp', () => {
      expect(storeWrapper.lastStateChangeTimestamp).toBe('mockLastStateChangeTimestamp');
    });

    it('should proxy showMultipleLoginAlert', () => {
      expect(storeWrapper.showMultipleLoginAlert).toBe('mockShowMultipleLoginAlert');

      storeWrapper.setShowMultipleLoginAlert(true);
      expect(storeWrapper['store'].showMultipleLoginAlert).toBe(true);
    });

    it('should proxy lastIdleCodeChangeTimestamp', () => {
      expect(storeWrapper['store'].lastIdleCodeChangeTimestamp).toBe('mockLastIdleCodeChangeTimestamp');

      storeWrapper.setLastIdleCodeChangeTimestamp(123456678);
      expect(storeWrapper['store'].lastIdleCodeChangeTimestamp).toBe(123456678);
    });

    it('should setShowMultipleLoginAlert', () => {
      expect(storeWrapper.setShowMultipleLoginAlert).toBeInstanceOf(Function);

      storeWrapper.setShowMultipleLoginAlert(true);
      expect(storeWrapper['store'].showMultipleLoginAlert).toBe(true);
    });

    it('should setCurrentState', () => {
      expect(storeWrapper.setCurrentState).toBeInstanceOf(Function);

      storeWrapper.setCurrentState('newState');
      expect(storeWrapper['store'].currentState).toBe('newState');
      expect(storeWrapper['store'].customState).not.toBeNull();
    });

    it('should proxy isQueueConsultInProgress', () => {
      expect(storeWrapper.isQueueConsultInProgress).toBe(false);
    });

    it('should proxy currentConsultQueueId', () => {
      expect(storeWrapper.currentConsultQueueId).toBe(null);
    });

    it('should proxy isEndConsultEnabled', () => {
      expect(storeWrapper.isEndConsultEnabled).toBe(storeWrapper['store'].isEndConsultEnabled);
    });

    it('should proxy allowConsultToQueue', () => {
      expect(storeWrapper.allowConsultToQueue).toBe(storeWrapper['store'].allowConsultToQueue);
    });

    it('should proxy isDeclineButtonEnabled', () => {
      expect(storeWrapper.isDeclineButtonEnabled).toBe(false);
    });

    it('should setIsDeclineButtonEnabled', () => {
      expect(storeWrapper.setIsDeclineButtonEnabled).toBeInstanceOf(Function);

      storeWrapper.setIsDeclineButtonEnabled(true);
      expect(storeWrapper['store'].isDeclineButtonEnabled).toBe(true);

      storeWrapper.setIsDeclineButtonEnabled(false);
      expect(storeWrapper['store'].isDeclineButtonEnabled).toBe(false);
    });

    it('should proxy consultStartTimeStamp', () => {
      expect(storeWrapper.consultStartTimeStamp).toBe(storeWrapper['store'].consultStartTimeStamp);
    });

    it('should proxy callControlAudio', () => {
      expect(storeWrapper.callControlAudio).toBe(storeWrapper['store'].callControlAudio);
    });

    it('should proxy featureFlags', () => {
      expect(storeWrapper.featureFlags).toBe(storeWrapper['store'].featureFlags);
    });

    it('should proxy dialNumber', () => {
      expect(storeWrapper.dialNumber).toBe(storeWrapper['store'].dialNumber);
    });

    it('should proxy teamId', () => {
      expect(storeWrapper.teamId).toBe(storeWrapper['store'].teamId);
    });

    it('should proxy agentProfile', () => {
      expect(storeWrapper.agentProfile).toBe(storeWrapper['store'].agentProfile);
    });

    it('should proxy isDigitalChannelsInitialized', () => {
      expect(storeWrapper.isDigitalChannelsInitialized).toBe(storeWrapper['store'].isDigitalChannelsInitialized);
    });

    it('should setDigitalChannelsInitialized', () => {
      expect(storeWrapper.setDigitalChannelsInitialized).toBeInstanceOf(Function);

      storeWrapper.setDigitalChannelsInitialized(true);
      expect(storeWrapper['store'].isDigitalChannelsInitialized).toBe(true);

      storeWrapper.setDigitalChannelsInitialized(false);
      expect(storeWrapper['store'].isDigitalChannelsInitialized).toBe(false);
    });

    describe('setState', () => {
      it('should call setCurrentState if idleCode is passed', () => {
        const idleCode = storeWrapper.idleCodes[0];
        storeWrapper.setState(idleCode);
        expect(storeWrapper.currentState).toBe(idleCode.id);
      });

      it('should set customState if customState is passed', () => {
        const customState = {
          name: 'customState',
          developerName: 'customState',
        };
        storeWrapper.setState(customState);
        expect(storeWrapper.customState).toBe(customState);
      });

      it('should set customState to null if reset is passed', () => {
        const customState = {
          reset: true,
        };
        storeWrapper.setState(customState);
        expect(storeWrapper.customState).toBe(null);
      });
    });

    it('should call registerCC', async () => {
      const mockRegisterCC = jest.fn().mockResolvedValue(undefined);
      storeWrapper['store'].registerCC = mockRegisterCC;

      await storeWrapper.registerCC();
      expect(mockRegisterCC).toHaveBeenCalled();

      const mockLogger = {log: jest.fn(), warn: jest.fn(), error: jest.fn(), info: jest.fn(), trace: jest.fn()};
      await storeWrapper.registerCC({
        cc: mockCC,
        logger: mockLogger,
      });
      expect(mockRegisterCC).toHaveBeenCalledWith({cc: mockCC, logger: mockLogger});
    });

    it('should setLastStateChangeTimestamp', () => {
      expect(storeWrapper.setLastStateChangeTimestamp).toBeInstanceOf(Function);

      const timestamp = new Date().getTime();
      storeWrapper.setLastStateChangeTimestamp(timestamp);
      expect(storeWrapper['store'].lastStateChangeTimestamp).toBe(timestamp);
    });

    it('should setLastIdleCodeChangeTimestamp', () => {
      expect(storeWrapper.setLastIdleCodeChangeTimestamp).toBeInstanceOf(Function);

      const timestamp = new Date().getTime();
      storeWrapper.setLastIdleCodeChangeTimestamp(timestamp);
      expect(storeWrapper.lastIdleCodeChangeTimestamp).toBe(timestamp);
    });

    it('should currentTheme', () => {
      expect(storeWrapper.currentTheme).toBe('mockCurrentTheme');
    });

    it('should proxy dataCenter', () => {
      expect(storeWrapper.dataCenter).toBe('mockDataCenter');
    });

    it('should setDataCenter', () => {
      expect(storeWrapper.setDataCenter).toBeInstanceOf(Function);

      storeWrapper.setDataCenter('newDataCenter');
      expect(storeWrapper['store'].dataCenter).toBe('newDataCenter');
    });

    it('should setCurrentTheme', () => {
      expect(storeWrapper.setCurrentTheme).toBeInstanceOf(Function);

      storeWrapper.setCurrentTheme('newTheme');
      expect(storeWrapper['store'].currentTheme).toBe('newTheme');
    });

    it('should setIsAgentLoggedIn', () => {
      expect(storeWrapper.setIsAgentLoggedIn).toBeInstanceOf(Function);

      storeWrapper.setIsAgentLoggedIn(false);
      expect(storeWrapper['store'].isAgentLoggedIn).toBe(false);
    });

    it('should setIsAgentLoggedIn', () => {
      expect(storeWrapper.setIsAgentLoggedIn).toBeInstanceOf(Function);

      storeWrapper.setIsAgentLoggedIn(false);
      expect(storeWrapper['store'].isAgentLoggedIn).toBe(false);
    });

    it('should setWrapupCodes', () => {
      const mockCodes = [{id: 'code1', name: 'code1'}];
      expect(storeWrapper.setWrapupCodes).toBeInstanceOf(Function);

      storeWrapper.setWrapupCodes(mockCodes);
      expect(storeWrapper['store'].wrapupCodes).toBe(mockCodes);
    });

    it('should setIsQueueConsultInProgress', () => {
      expect(storeWrapper.setIsQueueConsultInProgress).toBeInstanceOf(Function);

      storeWrapper.setIsQueueConsultInProgress(true);
      expect(storeWrapper['store'].isQueueConsultInProgress).toBe(true);
    });

    it('should setCurrentConsultQueueId', () => {
      expect(storeWrapper.setCurrentConsultQueueId).toBeInstanceOf(Function);

      storeWrapper.setCurrentConsultQueueId('queue-123');
      expect(storeWrapper['store'].currentConsultQueueId).toBe('queue-123');
    });

    describe('setCCCallback/removeCCCallback', () => {
      it('should set cc callback', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.setCCCallback).toBeInstanceOf(Function);

        storeWrapper.setCCCallback(CC_EVENTS.AGENT_DN_REGISTERED, mockCb);
        expect(storeWrapper['store'].cc.on).toHaveBeenCalledWith(CC_EVENTS.AGENT_DN_REGISTERED, mockCb);
      });

      it('should return if callback is not passed or task is ', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.setCCCallback).toBeInstanceOf(Function);

        storeWrapper.setCCCallback(CC_EVENTS.AGENT_DN_REGISTERED, undefined);
        expect(storeWrapper['store'].cc.on).not.toHaveBeenCalledWith(CC_EVENTS.AGENT_DN_REGISTERED, mockCb);
      });

      it('should remove cc callback', () => {
        expect(storeWrapper.removeCCCallback).toBeInstanceOf(Function);

        storeWrapper.removeCCCallback(CC_EVENTS.AGENT_DN_REGISTERED);
        expect(storeWrapper['store'].cc.off).toHaveBeenCalledWith(CC_EVENTS.AGENT_DN_REGISTERED);
      });
    });

    describe('setTaskCallback/removeTaskCallback', () => {
      let mockTask: ITask;
      beforeEach(() => {
        mockTask = mockTaskFixture;
        // Reset currentTask to null before test
        storeWrapper['store'].currentTask = null;
        // mock return the task list from cc.taskManager
        storeWrapper['store'].cc.taskManager.getAllTasks = jest
          .fn()
          .mockReturnValue({[mockTask.data.interactionId]: mockTask});
        storeWrapper.refreshTaskList();
      });

      it('should set task callback using the supplied task object', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.setTaskCallback).toBeInstanceOf(Function);

        storeWrapper.setTaskCallback(TASK_EVENTS.TASK_ASSIGNED, mockCb, mockTask.data.interactionId, mockTask);
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);
      });

      it('should set task callback by resolving the task from store.taskList when no task object is given (legacy string-id callers)', () => {
        const mockCb = jest.fn();

        storeWrapper.setTaskCallback(TASK_EVENTS.TASK_ASSIGNED, mockCb, mockTask.data.interactionId);
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);
      });

      it('should return and not set callback if callback is missing, or the task cannot be resolved', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.setTaskCallback).toBeInstanceOf(Function);

        storeWrapper.setTaskCallback(TASK_EVENTS.TASK_ASSIGNED, undefined, mockTask.data.interactionId, mockTask);
        expect(mockTask.on).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);

        storeWrapper.setTaskCallback(TASK_EVENTS.TASK_ASSIGNED, mockCb, 'unknown-interaction-id');
        expect(mockTask.on).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);
      });

      it('should remove task callback using the supplied task object', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.removeTaskCallback).toBeInstanceOf(Function);

        storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_WRAPPEDUP, mockCb, mockTask.data.interactionId, mockTask);
        expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, mockCb);
      });

      it('should remove task callback by resolving the task from store.taskList when no task object is given (legacy string-id callers)', () => {
        const mockCb = jest.fn();

        storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_WRAPPEDUP, mockCb, mockTask.data.interactionId);
        expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, mockCb);
      });

      it('should return and not remove callback if callback is missing, or the task cannot be resolved', () => {
        const mockCb = jest.fn();
        expect(storeWrapper.removeTaskCallback).toBeInstanceOf(Function);

        storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_ASSIGNED, undefined, mockTask.data.interactionId, mockTask);
        expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);

        storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_ASSIGNED, mockCb, 'unknown-interaction-id');
        expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);
      });

      it('should remove task callback via the supplied task object even when the task is absent from store.taskList', () => {
        const mockCb = jest.fn();
        // Clear taskList so the task is not found by ID lookup
        storeWrapper['store'].taskList = {};

        storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_ASSIGNED, mockCb, mockTask.data.interactionId, mockTask);
        expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, mockCb);
      });
    });
  });

  describe('storeEventsWrapper', () => {
    const mockTask = makeMockTask({
      data: {
        interactionId: 'interaction1',
        interaction: {
          state: 'connected',
          participants: {
            agent1: {
              hasJoined: true,
            },
          },
        },
        agentId: 'agent1',
      },
    });

    beforeEach(() => {
      jest.clearAllMocks();
      storeWrapper['store'].realtimeTranscriptionData = [];
      // mock return the task list from cc.taskManager
    });

    it('should initialize the store and set up incoming task handler', async () => {
      const options = {
        webex: {
          cc: mockCC,
          logger: {
            log: jest.fn(),
            info: jest.fn(),
            warn: jest.fn(),
            trace: jest.fn(),
            error: jest.fn(),
          },
        },
      };
      await storeWrapper.init(options);

      expect(storeWrapper['store'].init).toHaveBeenCalledWith(options, expect.any(Function));
    });

    it('should handle incoming task and call onIncomingTask callback', () => {
      // Set the store's agentId to match the task's agentId
      storeWrapper['store'].agentId = 'agent1';
      storeWrapper.setCurrentTask(null);
      const mockIncomingTaskCallback = jest.fn();
      storeWrapper.setIncomingTaskCb(mockIncomingTaskCallback);
      // Ensure mockTask is properly set up
      const mockTask2 = makeMockTask({
        data: {
          interactionId: 'interaction1',
          interaction: {
            state: 'new',
          },
          agentId: 'agent1',
          // Note: mockTask2 doesn't have hasJoined: true to simulate an incoming task
        },
      });

      // Set up mockTask with hasJoined: true so it can be set as current task
      const mockTaskWithJoined = {
        ...mockTask,
        data: {
          ...mockTask.data,
          interaction: {
            ...mockTask.data.interaction,
            participants: {
              agent1: {
                hasJoined: true,
              },
            },
          },
          agentId: 'agent1',
        },
      } as unknown as ITask;

      storeWrapper['store'].taskList = {interaction2: mockTaskWithJoined};
      storeWrapper.setCurrentTask(mockTaskWithJoined);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        [mockTaskWithJoined.data.interactionId]: mockTaskWithJoined,
        [mockTask2.data.interactionId]: mockTask2,
      });

      // Call the method under test
      storeWrapper.handleIncomingTask(mockTask2);
      expect(mockIncomingTaskCallback).toHaveBeenCalledWith({task: mockTask2});

      // Verify that the correct event handlers were registered
      // Note: currentTask should remain as mockTaskWithJoined because incoming tasks are not set as current
      expect(storeWrapper.currentTask).toBeTruthy();
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_CREATED, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULTING, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_ACCEPTED, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_END, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_QUEUE_CANCELLED, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_AUTO_ANSWERED, expect.any(Function));
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_HOLD, storeWrapper.refreshTaskList);
      expect(mockTask2.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_RESUME, storeWrapper.refreshTaskList);
    });

    it('should handle consulting i.e handleIncomingTask with the task already present in the taskList', () => {
      const mockIncomingTaskCallback = jest.fn();
      storeWrapper.setIncomingTaskCb(mockIncomingTaskCallback);
      // Ensure mockTask is properly set up
      const mockTask = makeMockTask({
        data: {
          interactionId: 'interaction1',
          interaction: {
            state: 'connected',
          },
        },
      });

      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper.refreshTaskList();

      // Add the mock task to the task list
      storeWrapper['store'].taskList = {interaction1: mockTask};

      // Call the method under test
      storeWrapper.handleIncomingTask(mockTask);
      expect(mockIncomingTaskCallback).not.toHaveBeenCalledWith({task: mockTask});

      // Verify that the correct event handlers were registered
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_CREATED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULTING, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_ACCEPTED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_END, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_QUEUE_CANCELLED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, expect.any(Function));
    });

    it('should handle incoming call without onIncomingTask callback', () => {
      const mockIncomingTaskCallback = jest.fn();
      storeWrapper.setIncomingTaskCb(undefined);
      // Ensure mockTask is properly set up
      const mockTask = makeMockTask({
        data: {
          interactionId: 'interaction1',
          interaction: {
            state: 'connected',
          },
        },
      });

      // Add the mock task to the task list
      storeWrapper['store'].taskList = {interaction1: mockTask};

      // Call the method under test
      storeWrapper.handleIncomingTask(mockTask);
      expect(mockIncomingTaskCallback).not.toHaveBeenCalledWith(mockTask);

      // Verify that the correct event handlers were registered
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_CREATED, expect.any(Function));
    });

    describe('handleTaskMuteState', () => {
      it('resets isMuted on new incoming telephony task when there is no current task', () => {
        storeWrapper['store'].deviceType = 'EXTENSION';
        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = null;

        storeWrapper.handleTaskMuteState(mockTask);

        expect(storeWrapper.isMuted).toBe(false);
      });

      it('does not reset isMuted when a background telephony offer arrives during an engaged call', () => {
        const currentTask = makeMockTask({
          data: {
            interactionId: 'current-interaction',
            interaction: {state: 'connected', mediaType: 'telephony'},
          },
        });
        const backgroundOffer = makeMockTask({
          data: {
            interactionId: 'background-offer',
            interaction: {state: 'new', mediaType: 'telephony'},
          },
        });

        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = currentTask;

        storeWrapper.handleTaskMuteState(backgroundOffer);

        expect(storeWrapper.isMuted).toBe(true);
      });

      it('resets isMuted when the incoming telephony task is already current', () => {
        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = mockTask;

        storeWrapper.handleTaskMuteState(mockTask);

        expect(storeWrapper.isMuted).toBe(false);
      });

      it('resets isMuted when current task is removed after ending muted', () => {
        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = mockTask;

        storeWrapper.handleTaskRemove(mockTask);

        expect(storeWrapper.isMuted).toBe(false);
      });

      it('resets isMuted on task end when ended task is current', () => {
        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = mockTask;

        storeWrapper.handleTaskEnd(mockTask);

        expect(storeWrapper.isMuted).toBe(false);
      });

      it('does not reset isMuted when a non-current task ends', () => {
        const otherTask = makeMockTask({
          data: {interactionId: 'other-interaction', interaction: {state: 'connected'}},
        });
        storeWrapper['store'].isMuted = true;
        storeWrapper['store'].currentTask = mockTask;

        storeWrapper.handleTaskEnd(otherTask);

        expect(storeWrapper.isMuted).toBe(true);
      });
    });

    it('should call onErrorCallback and rethrow when store.init rejects with an Error', async () => {
      const cc = storeWrapper['store'].cc;
      const logger = storeWrapper['store'].logger;
      const error = new Error('init failed');
      const onErrorCallback = jest.fn();

      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.reject(error);
      });
      // Directly set onErrorCallback to focus on init error handling behavior
      storeWrapper.onErrorCallback = onErrorCallback;

      const options = {
        webex: {
          cc,
          logger,
        },
      };

      await expect(storeWrapper.init(options)).rejects.toThrow('init failed');

      expect(onErrorCallback).toHaveBeenCalledWith('Store', error);
    });

    it('should wrap non-Error rejections and pass wrapped Error to onErrorCallback', async () => {
      const cc = storeWrapper['store'].cc;
      const logger = storeWrapper['store'].logger;
      const rawError = 'init failed as string';
      const onErrorCallback = jest.fn();

      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.reject(rawError);
      });
      storeWrapper.onErrorCallback = onErrorCallback;

      const options = {
        webex: {
          cc,
          logger,
        },
      };

      await expect(storeWrapper.init(options)).rejects.toThrow('init failed as string');

      expect(onErrorCallback).toHaveBeenCalledWith('Store', expect.any(Error));
      const [, wrappedError] = onErrorCallback.mock.calls[0];
      expect(wrappedError).toBeInstanceOf(Error);
      expect(wrappedError.message).toBe('Store initialization failed: init failed as string');
    });

    it('should handle task assignment and call onTaskAssigned callback', () => {
      const mockTaskAssignedCallback = jest.fn();
      storeWrapper.setTaskAssigned(mockTaskAssignedCallback);

      storeWrapper.handleTaskAssigned(mockTask);
      expect(mockTaskAssignedCallback).toHaveBeenCalledWith(mockTask);
    });

    it('should handle consultAccepted event', () => {
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const setStateSpy = jest.spyOn(storeWrapper, 'setState');

      // Mock getAllTasks to return the mockTask
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper['store'].currentTask = mockTask;

      storeWrapper.handleConsultAccepted(mockTask);
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(mockTask);
      expect(setStateSpy).toHaveBeenCalledWith({
        developerName: 'ENGAGED',
        name: 'Engaged',
      });
    });

    it('should handle consult event', () => {
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');

      // Mock getAllTasks to return the mockTask
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper['store'].currentTask = mockTask;

      storeWrapper.handleConsulting();
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(mockTask);
    });

    it('should handle task media', () => {
      const mockTrack = new MediaStreamTrack();
      const setCallControlAudioSpy = jest.spyOn(storeWrapper, 'setCallControlAudio');

      storeWrapper.handleTaskMedia(mockTrack);

      expect(setCallControlAudioSpy).toHaveBeenCalledWith(new MediaStream([mockTrack]));
    });

    it('should append and then replace realtime transcript content by messageId', () => {
      storeWrapper.handleRealtimeTranscription({
        agentId: 'agent-1',
        data: {
          content: 'Hello',
          conversationId: 'conversation-1',
          isFinal: false,
          messageId: 'message-1',
          orgId: 'org-1',
          publishTimestamp: 101,
          role: 'caller',
          trackingId: 'tracking-1',
          utteranceId: 'utterance-1',
        },
        notifDetails: {actionEvent: 'REAL_TIME_TRANSCRIPTION'},
        notifType: 'REAL_TIME_TRANSCRIPTION',
        orgId: 'org-1',
      });

      expect(storeWrapper['store'].realtimeTranscriptionData).toEqual([
        expect.objectContaining({
          content: 'Hello',
          isFinal: false,
          messageId: 'message-1',
          publishTimestamp: 101,
          role: 'CALLER',
        }),
      ]);

      storeWrapper.handleRealtimeTranscription({
        agentId: 'agent-1',
        data: {
          content: 'Hello there',
          conversationId: 'conversation-1',
          isFinal: true,
          messageId: 'message-1',
          orgId: 'org-1',
          publishTimestamp: 102,
          role: 'caller',
          trackingId: 'tracking-1',
          utteranceId: 'utterance-1',
        },
        notifDetails: {actionEvent: 'REAL_TIME_TRANSCRIPTION'},
        notifType: 'REAL_TIME_TRANSCRIPTION',
        orgId: 'org-1',
      });

      expect(storeWrapper['store'].realtimeTranscriptionData).toEqual([
        expect.objectContaining({
          content: 'Hello there',
          isFinal: true,
          messageId: 'message-1',
          publishTimestamp: 102,
          role: 'CALLER',
        }),
      ]);
    });

    it('should accept wrapped realtime transcript event payloads', () => {
      storeWrapper.handleRealtimeTranscription({
        agentId: 'agent-2',
        data: {
          content: 'Agent speaking',
          conversationId: 'conversation-2',
          isFinal: false,
          messageId: 'message-2',
          orgId: 'org-2',
          publishTimestamp: '201',
          role: 'agent',
          trackingId: 'tracking-2',
          utteranceId: 'utterance-2',
        },
        notifDetails: {actionEvent: 'REAL_TIME_TRANSCRIPTION'},
        notifType: 'REAL_TIME_TRANSCRIPTION',
        orgId: 'org-2',
      });

      expect(storeWrapper['store'].realtimeTranscriptionData).toEqual([
        expect.objectContaining({
          content: 'Agent speaking',
          isFinal: false,
          messageId: 'message-2',
          publishTimestamp: 201,
          role: 'AGENT',
        }),
      ]);
    });

    it('should append real-time assist payloads by interaction id', () => {
      const first: RealTimeAssistPayload = {
        data: {
          adaptiveCard: {type: 'AdaptiveCard'},
          adaptiveCardId: 'card-1',
          suggestion: 'First suggestion',
        },
      };
      const second: RealTimeAssistPayload = {
        data: {
          adaptiveCard: {type: 'AdaptiveCard'},
          adaptiveCardId: 'card-2',
          suggestion: 'Second suggestion',
        },
      };
      storeWrapper['store'].realTimeAssist = {};

      storeWrapper.handleRealTimeAssist('interaction-assist', first);
      storeWrapper.handleRealTimeAssist('interaction-assist', second);

      expect(storeWrapper.realTimeAssist).toEqual({
        'interaction-assist': [first, second],
      });
    });

    it('should ignore invalid real-time assist events and clear only the requested interaction', () => {
      const retained: RealTimeAssistPayload = {
        data: {adaptiveCard: {type: 'AdaptiveCard'}, adaptiveCardId: 'retained-card'},
      };
      const removed: RealTimeAssistPayload = {
        data: {adaptiveCard: {type: 'AdaptiveCard'}, adaptiveCardId: 'removed-card'},
      };
      storeWrapper['store'].realTimeAssist = {
        retained: [retained],
        removed: [removed],
      };

      storeWrapper.handleRealTimeAssist('', removed);
      storeWrapper.handleRealTimeAssist('invalid', {data: undefined} as unknown as RealTimeAssistPayload);
      storeWrapper.clearRealTimeAssist('removed');

      expect(storeWrapper.realTimeAssist).toEqual({retained: [retained]});
    });

    it('should register one suggested-response listener and remove its state with the task', () => {
      const interactionId = 'interaction-listener';
      const task = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const registerTaskEventListeners = storeWrapper as unknown as {
        registerTaskEventListeners: (taskToRegister: ITask) => void;
      };
      storeWrapper['store'].realTimeAssist = {};

      registerTaskEventListeners.registerTaskEventListeners(task);
      registerTaskEventListeners.registerTaskEventListeners(task);

      const listenerCalls = (task.on as jest.Mock).mock.calls.filter(([event]) => event === 'SUGGESTED_RESPONSE');
      expect(listenerCalls).toHaveLength(1);

      const payload: RealTimeAssistPayload = {
        data: {adaptiveCard: {type: 'AdaptiveCard'}, adaptiveCardId: 'card-listener'},
      };
      listenerCalls[0][1](payload);
      expect(storeWrapper.realTimeAssist[interactionId]).toEqual([payload]);

      storeWrapper.handleTaskRemove(task);
      expect(task.off).toHaveBeenCalledWith('SUGGESTED_RESPONSE', listenerCalls[0][1]);
      expect(storeWrapper.realTimeAssist[interactionId]).toBeUndefined();
    });

    it('should update isMuted for current task on TASK_WXAPP_MUTE_STATE_UPDATED', () => {
      const interactionId = 'interaction-wxapp-mute';
      const task = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      storeWrapper['store'].currentTask = task;
      const setIsMutedSpy = jest.spyOn(storeWrapper, 'setIsMuted');

      storeWrapper.handleWxAppMuteStateUpdated({muted: true}, task);

      expect(setIsMutedSpy).toHaveBeenCalledWith(true);
    });

    it('should ignore TASK_WXAPP_MUTE_STATE_UPDATED for non-current task', () => {
      const task = makeMockTask({
        data: {interactionId: 'interaction-wxapp-mute', interaction: {state: 'connected'}},
      });
      storeWrapper['store'].currentTask = makeMockTask({
        data: {interactionId: 'other-interaction', interaction: {state: 'connected'}},
      });
      const setIsMutedSpy = jest.spyOn(storeWrapper, 'setIsMuted');

      storeWrapper.handleWxAppMuteStateUpdated({muted: true}, task);

      expect(setIsMutedSpy).not.toHaveBeenCalled();
    });

    it('should register one wxApp mute listener and remove it with the task', () => {
      const interactionId = 'interaction-wxapp-mute-listener';
      const task = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const registerTaskEventListeners = storeWrapper as unknown as {
        registerTaskEventListeners: (taskToRegister: ITask) => void;
      };

      registerTaskEventListeners.registerTaskEventListeners(task);
      registerTaskEventListeners.registerTaskEventListeners(task);

      const listenerCalls = (task.on as jest.Mock).mock.calls.filter(
        ([event]) => event === TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED
      );
      expect(listenerCalls).toHaveLength(1);

      storeWrapper['store'].currentTask = task;
      const setIsMutedSpy = jest.spyOn(storeWrapper, 'setIsMuted');
      listenerCalls[0][1]({muted: false});
      expect(setIsMutedSpy).toHaveBeenCalledWith(false);

      storeWrapper.handleTaskRemove(task);
      expect(task.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED, listenerCalls[0][1]);
    });

    it('rebinds wxApp mute listener when a replacement task object is registered', () => {
      const interactionId = 'interaction-wxapp-mute-rebind';
      const oldTask = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const newTask = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const registerTaskEventListeners = storeWrapper as unknown as {
        registerTaskEventListeners: (taskToRegister: ITask) => void;
      };

      registerTaskEventListeners.registerTaskEventListeners(oldTask);
      registerTaskEventListeners.registerTaskEventListeners(newTask);

      const oldListenerCalls = (oldTask.on as jest.Mock).mock.calls.filter(
        ([event]) => event === TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED
      );
      const newListenerCalls = (newTask.on as jest.Mock).mock.calls.filter(
        ([event]) => event === TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED
      );

      expect(oldListenerCalls).toHaveLength(1);
      expect(newListenerCalls).toHaveLength(1);
      expect(oldTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_WXAPP_MUTE_STATE_UPDATED, oldListenerCalls[0][1]);
    });

    it('removeTaskCallback detaches from the supplied task object even when taskList has been replaced', () => {
      const interactionId = 'interaction-callback-detach';
      const registeredTask = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const replacementTask = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const callback = jest.fn();

      storeWrapper['store'].taskList = {[interactionId]: replacementTask};
      storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_ASSIGNED, callback, interactionId, registeredTask);

      expect(registeredTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, callback);
      expect(replacementTask.off).not.toHaveBeenCalled();
    });

    it('removeTaskCallback falls back to the store.taskList lookup for legacy string-id-only callers', () => {
      const interactionId = 'interaction-callback-legacy-lookup';
      const listedTask = makeMockTask({
        data: {interactionId, interaction: {state: 'connected'}},
      });
      const callback = jest.fn();

      storeWrapper['store'].taskList = {[interactionId]: listedTask};
      storeWrapper.removeTaskCallback(TASK_EVENTS.TASK_ASSIGNED, callback, interactionId);

      expect(listedTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, callback);
    });

    it('should seed isMuted from syncWxAppMuteFromCallDetails on setCurrentTask', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      const interactionId = 'interaction-wxapp-mute-seed';
      const task = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId,
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: true}
      );

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        [interactionId]: task,
      });

      storeWrapper.setCurrentTask(task);
      await waitFor(() => {
        expect(task.syncWxAppMuteFromCallDetails).toHaveBeenCalled();
      });
      expect(storeWrapper.isMuted).toBe(true);
    });

    it('should reset isMuted synchronously when switching to a different task before mute sync completes', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      let resolveSync!: () => void;
      const taskA = makeMockTask({
        data: {
          interactionId: 'interaction-a',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });
      const taskB = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId: 'interaction-b',
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: true}
      );
      taskB.syncWxAppMuteFromCallDetails = jest.fn(
        () =>
          new Promise<boolean>((resolve) => {
            resolveSync = () => resolve(true);
          })
      );

      storeWrapper['store'].currentTask = taskA;
      storeWrapper['store'].isMuted = true;
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-a': taskA,
        'interaction-b': taskB,
      });

      storeWrapper.setCurrentTask(taskB);

      expect(storeWrapper.isMuted).toBe(false);

      await act(async () => {
        resolveSync();
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(storeWrapper.isMuted).toBe(true);
      });
    });

    it('should keep isMuted false when mute sync rejects after switching tasks', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      const taskA = makeMockTask({
        data: {
          interactionId: 'interaction-a-muted',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });
      const taskB = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId: 'interaction-b-unmuted',
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: true}
      );
      taskB.syncWxAppMuteFromCallDetails = jest.fn().mockRejectedValue(new Error('sync failed'));

      storeWrapper['store'].currentTask = taskA;
      storeWrapper['store'].isMuted = true;
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-a-muted': taskA,
        'interaction-b-unmuted': taskB,
      });

      storeWrapper.setCurrentTask(taskB);

      expect(storeWrapper.isMuted).toBe(false);

      await act(async () => {
        await Promise.resolve();
      });

      expect(storeWrapper.isMuted).toBe(false);
    });

    it('should not re-seed isMuted when setCurrentTask is called with the same interactionId', async () => {
      const interactionId = 'interaction-wxapp-mute-dedupe';
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      const task = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId,
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: true}
      );

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        [interactionId]: task,
      });

      storeWrapper.setCurrentTask(task);
      await waitFor(() => {
        expect(task.syncWxAppMuteFromCallDetails).toHaveBeenCalledTimes(1);
      });

      task.syncWxAppMuteFromCallDetails.mockClear();
      storeWrapper.setCurrentTask(task);
      expect(task.syncWxAppMuteFromCallDetails).not.toHaveBeenCalled();
    });

    it('should not trigger additional mute sync when refreshTaskList re-promotes the same current task', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      const interactionId = 'interaction-wxapp-mute-refresh';
      const task = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId,
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: false}
      );

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        [interactionId]: task,
      });

      storeWrapper.setCurrentTask(task);
      await waitFor(() => {
        expect(task.syncWxAppMuteFromCallDetails).toHaveBeenCalledTimes(1);
      });

      task.syncWxAppMuteFromCallDetails.mockClear();
      storeWrapper.refreshTaskList();
      expect(task.syncWxAppMuteFromCallDetails).not.toHaveBeenCalled();
    });

    it('should restore isMuted from cache for WebRTC telephony when switching back to the same task', () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      const telephonyTask = makeMockTask({
        data: {
          interactionId: 'interaction-webrtc-a',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });
      const digitalTask = makeMockTask({
        data: {
          interactionId: 'interaction-email-b',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'email',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-webrtc-a': telephonyTask,
        'interaction-email-b': digitalTask,
      });

      storeWrapper.setCurrentTask(telephonyTask);
      storeWrapper.setIsMuted(true);
      storeWrapper.setCurrentTask(digitalTask);
      expect(storeWrapper.isMuted).toBe(false);
      storeWrapper.setCurrentTask(telephonyTask);
      expect(storeWrapper.isMuted).toBe(true);
    });

    it('should keep per-interaction mute cache isolated across telephony tasks', () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      const telephonyTaskA = makeMockTask({
        data: {
          interactionId: 'interaction-webrtc-muted',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });
      const telephonyTaskB = makeMockTask({
        data: {
          interactionId: 'interaction-webrtc-unmuted',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-webrtc-muted': telephonyTaskA,
        'interaction-webrtc-unmuted': telephonyTaskB,
      });

      storeWrapper.setCurrentTask(telephonyTaskA);
      storeWrapper.setIsMuted(true);
      storeWrapper.setCurrentTask(telephonyTaskB);
      expect(storeWrapper.isMuted).toBe(false);
      storeWrapper.setCurrentTask(telephonyTaskA);
      expect(storeWrapper.isMuted).toBe(true);
    });

    it('should prefer wxApp mute seed over cached mute when syncWxAppMuteFromCallDetails is available', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      enableWxBetterTogetherInStore();
      const wxAppTask = asWxAppEngagedMuteTask(
        makeMockTask({
          data: {
            interactionId: 'interaction-wxapp-cache',
            agentId: 'mockAgentId',
            interaction: {
              state: 'connected',
              mediaType: 'telephony',
              participants: {
                mockAgentId: {hasJoined: true},
              },
            },
          },
        }),
        {muted: false}
      );
      const digitalTask = makeMockTask({
        data: {
          interactionId: 'interaction-digital',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'email',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-wxapp-cache': wxAppTask,
        'interaction-digital': digitalTask,
      });

      storeWrapper.setCurrentTask(wxAppTask);
      storeWrapper.setIsMuted(true);
      storeWrapper.setCurrentTask(digitalTask);
      storeWrapper.setCurrentTask(wxAppTask);

      expect(storeWrapper.isMuted).toBe(false);

      await waitFor(() => {
        expect(wxAppTask.syncWxAppMuteFromCallDetails).toHaveBeenCalled();
      });
      expect(storeWrapper.isMuted).toBe(false);
    });

    it('should restore cached mute for Voice tasks with sync API but no engaged wxApp call id', async () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      storeWrapper['store'].enableWxBetterTogether = true;
      const voiceTask = makeMockTask({
        data: {
          interactionId: 'interaction-voice-sync-no-wxapp',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      }) as ITask & {
        syncWxAppMuteFromCallDetails: jest.Mock;
        getWxAppMuted: jest.Mock;
      };
      voiceTask.syncWxAppMuteFromCallDetails = jest.fn().mockResolvedValue(true);
      voiceTask.getWxAppMuted = jest.fn().mockReturnValue(false);
      const digitalTask = makeMockTask({
        data: {
          interactionId: 'interaction-digital-voice',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'email',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });

      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({
        'interaction-voice-sync-no-wxapp': voiceTask,
        'interaction-digital-voice': digitalTask,
      });

      storeWrapper.setCurrentTask(voiceTask);
      storeWrapper.setIsMuted(true);
      storeWrapper.setCurrentTask(digitalTask);
      storeWrapper.setCurrentTask(voiceTask);

      expect(voiceTask.syncWxAppMuteFromCallDetails).not.toHaveBeenCalled();
      expect(storeWrapper.isMuted).toBe(true);

      await act(async () => {
        await Promise.resolve();
      });

      expect(storeWrapper.isMuted).toBe(true);
    });

    it('should clear cached mute when a telephony task is removed', () => {
      storeWrapper['store'].agentId = 'mockAgentId';
      const telephonyTask = makeMockTask({
        data: {
          interactionId: 'interaction-webrtc-remove',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });
      const replacementTask = makeMockTask({
        data: {
          interactionId: 'interaction-webrtc-remove',
          agentId: 'mockAgentId',
          interaction: {
            state: 'connected',
            mediaType: 'telephony',
            participants: {
              mockAgentId: {hasJoined: true},
            },
          },
        },
      });

      storeWrapper.setCurrentTask(telephonyTask);
      storeWrapper.setIsMuted(true);
      storeWrapper.handleTaskRemove(telephonyTask);
      storeWrapper.setCurrentTask(replacementTask);
      expect(storeWrapper.isMuted).toBe(false);
    });

    it('should handle task removal', () => {
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const registerTaskEventListeners = storeWrapper as unknown as {
        registerTaskEventListeners: (taskToRegister: ITask) => void;
      };

      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper.refreshTaskList();
      storeWrapper['store'].currentTask = mockTask;
      registerTaskEventListeners.registerTaskEventListeners(mockTask);

      storeWrapper.handleTaskRemove(mockTask);

      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_AUTO_ANSWERED, expect.any(Function));
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_HOLD, storeWrapper.refreshTaskList);
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_RESUME, storeWrapper.refreshTaskList);

      expect(refreshTaskListSpy).toHaveBeenCalledWith();
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(null);
    });

    it('should handle task removal when no task is present', () => {
      storeWrapper['store'].taskList = {};
      storeWrapper['store'].currentTask = null;
      storeWrapper.handleTaskRemove(storeWrapper['store'].currentTask);

      expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');

      storeWrapper.handleTaskRemove(storeWrapper['store'].currentTask);

      expect(refreshTaskListSpy).toHaveBeenCalledWith();
      // When task list is empty and currentTask is null, setCurrentTask(null) is still called to ensure state consistency
      expect(setCurrentTaskSpy).toHaveBeenCalled();
    });

    it('should set selected login option', () => {
      const setDeviceTypeSpy = jest.spyOn(storeWrapper, 'setDeviceType');
      const option = 'newLoginOption';

      storeWrapper.setDeviceType(option);

      expect(setDeviceTypeSpy).toHaveBeenCalledWith(option);
    });

    it('should set selected Id', () => {
      const setTeamIdSpy = jest.spyOn(storeWrapper, 'setTeamId');
      const id = '1234';

      storeWrapper.setTeamId(id);

      expect(setTeamIdSpy).toHaveBeenCalledWith(id);
    });

    it('should return buddy agents list', async () => {
      const buddyAgents = [
        {agentName: 'Zeta Agent', agentId: '3'},
        {agentName: 'Alpha Agent', agentId: '1'},
        {agentName: 'Beta Agent', agentId: '2'},
      ];
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'telephony'}}} as ITask;
      storeWrapper['store'].cc.getBuddyAgents = jest.fn().mockResolvedValue({data: {agentList: buddyAgents}});
      const result = await storeWrapper.getBuddyAgents('Consult');
      expect(result).toEqual(buddyAgents);
      expect(storeWrapper['store'].cc.getBuddyAgents).toHaveBeenCalledWith({
        action: 'Consult',
        mediaType: 'telephony',
      });
    });

    it('should pass the transfer intent to the SDK', async () => {
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'telephony'}}} as ITask;
      storeWrapper['store'].cc.getBuddyAgents = jest.fn().mockResolvedValue({data: {agentList: []}});

      await storeWrapper.getBuddyAgents('Transfer');

      expect(storeWrapper['store'].cc.getBuddyAgents).toHaveBeenCalledWith({
        action: 'Transfer',
        mediaType: 'telephony',
      });
    });

    it('should preserve the legacy media-type buddy-agent call', async () => {
      storeWrapper['store'].cc.getBuddyAgents = jest.fn().mockResolvedValue({data: {agentList: []}});

      await storeWrapper.getBuddyAgents('chat');

      expect(storeWrapper['store'].cc.getBuddyAgents).toHaveBeenCalledWith({
        mediaType: 'chat',
        state: 'Available',
      });
    });

    it('should omit an unsupported task media type and use the SDK default', async () => {
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'video'}}} as ITask;
      storeWrapper['store'].cc.getBuddyAgents = jest.fn().mockResolvedValue({data: {agentList: []}});

      await storeWrapper.getBuddyAgents('Consult');

      expect(storeWrapper['store'].cc.getBuddyAgents).toHaveBeenCalledWith({action: 'Consult'});
    });

    it('should handle error in getBuddyAgents and throw error', async () => {
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.getBuddyAgents = jest.fn().mockRejectedValue(new Error('error'));
      await expect(storeWrapper.getBuddyAgents('Consult')).rejects.toThrow('error');
    });

    it('should return contact service queues list', async () => {
      const queueList = [
        {id: 'queue1', name: 'Queue 1', channelType: 'TELEPHONY'},
        {id: 'queue2', name: 'Queue 2', channelType: 'TELEPHONY'},
        {id: 'queue3', name: 'Queue 3', channelType: 'CHAT'},
      ];
      const response = {data: queueList, meta: {page: 0, totalPages: 1}};
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'telephony'}}} as ITask;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue(response);

      const result = await storeWrapper.getQueues();

      expect(result.data).toEqual(queueList);
      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({});
    });

    it('should pass only runtime context and list inputs when getQueues is called with params', async () => {
      const queueList = [{id: 'queue1', name: 'Queue 1', channelType: 'TELEPHONY'}];
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'telephony'}}} as ITask;
      storeWrapper['store'].cc.getQueues = jest
        .fn()
        .mockResolvedValue({data: queueList, meta: {page: 1, totalPages: 1}});

      await storeWrapper.getQueues({page: 1, pageSize: 25});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({
        page: 1,
        pageSize: 25,
      });
    });

    it('should use the existing queue filter parameter for a non-telephony task', async () => {
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'social'}}} as ITask;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}});

      await storeWrapper.getQueues({page: 0, pageSize: 25});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({
        filter: 'queueType==INBOUND;channelType==SOCIAL_CHANNEL;active==true',
        page: 0,
        pageSize: 25,
      });
    });

    it('should combine a caller filter with the active task channel filter', async () => {
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'chat'}}} as ITask;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}});

      await storeWrapper.getQueues({filter: 'name==Support', page: 0});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({
        filter: 'queueType==INBOUND;channelType==CHAT;active==true;name==Support',
        page: 0,
      });
    });

    it('should preserve the legacy media-type and params queue call', async () => {
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}});

      await storeWrapper.getQueues('social', {page: 2, search: 'support'});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({
        filter: 'queueType==INBOUND;channelType==SOCIAL_CHANNEL;active==true',
        page: 2,
        search: 'support',
      });
    });

    it('should preserve telephony scoping for the legacy queue call when a caller filter is supplied', async () => {
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}});

      await storeWrapper.getQueues('telephony', {filter: 'name==Support'});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({
        filter: 'queueType==INBOUND;channelType==TELEPHONY;active==true;name==Support',
      });
    });

    it('should preserve an explicit empty filter in the params-only queue call', async () => {
      storeWrapper['store'].currentTask = {data: {interaction: {mediaType: 'telephony'}}} as ITask;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}});

      await storeWrapper.getQueues({filter: ''});

      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({filter: ''});
    });

    it('should handle error in getQueues and throw error', async () => {
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.getQueues = jest.fn().mockRejectedValue(new Error('queue error'));

      await expect(storeWrapper.getQueues()).rejects.toThrow('queue error');
    });

    it('should return contact service queues list when SDK returns paginated response', async () => {
      const queueList = [
        {id: mockQueueDetails[0].id, name: mockQueueDetails[0].name},
        {id: mockQueueDetails[1].id, name: mockQueueDetails[1].name},
      ];
      const response = {data: queueList, meta: {page: 1, pageSize: 50, totalRecords: 2, totalPages: 1}};
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.getQueues = jest.fn().mockResolvedValue(response);

      const result = await storeWrapper.getQueues();

      expect(result).toEqual(response);
      expect(storeWrapper['store'].cc.getQueues).toHaveBeenCalledWith({});
    });

    it('should handle consultQueueCancelled event', () => {
      const isQueueConsultInProgressSpy = jest.spyOn(storeWrapper, 'setIsQueueConsultInProgress');
      const currentConsultQueueIdSpy = jest.spyOn(storeWrapper, 'setCurrentConsultQueueId');
      const consultStartTimeStampSpy = jest.spyOn(storeWrapper, 'setConsultStartTimeStamp');

      storeWrapper.handleConsultQueueCancelled();
      expect(isQueueConsultInProgressSpy).toHaveBeenCalledWith(false);
      expect(currentConsultQueueIdSpy).toHaveBeenCalledWith(null);
      expect(consultStartTimeStampSpy).toHaveBeenCalledWith(null);
    });

    it('should fetch entry points successfully', async () => {
      storeWrapper['store'].cc.getEntryPoints = jest.fn().mockResolvedValue(mockEntryPointsResponse);

      const result = await storeWrapper.getEntryPoints({page: 0, pageSize: 25});
      expect(storeWrapper['store'].cc.getEntryPoints).toHaveBeenCalledWith({page: 0, pageSize: 25});
      expect(result).toEqual(mockEntryPointsResponse);
    });

    it('should handle error while fetching entry points', async () => {
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.getEntryPoints = jest.fn().mockRejectedValue(new Error('ep error'));
      await expect(storeWrapper.getEntryPoints({page: 0, pageSize: 25})).rejects.toThrow('ep error');
    });

    it('should fetch address book entries successfully', async () => {
      storeWrapper['store'].isAddressBookEnabled = true;
      jest.spyOn(storeWrapper['store'].cc.addressBook, 'getEntries').mockResolvedValue(mockAddressBookEntriesResponse);

      const result = await storeWrapper.getAddressBookEntries({page: 0, pageSize: 25});
      expect(storeWrapper['store'].cc.addressBook.getEntries).toHaveBeenCalledWith({page: 0, pageSize: 25});
      expect(result).toEqual(mockAddressBookEntriesResponse);
    });

    it('should handle error while fetching address book entries', async () => {
      storeWrapper['store'].isAddressBookEnabled = true;
      jest.spyOn(storeWrapper['store'].cc.addressBook, 'getEntries').mockRejectedValue(new Error('ab error'));
      await expect(storeWrapper.getAddressBookEntries({page: 0, pageSize: 25})).rejects.toThrow('ab error');
    });

    it('should return empty list and not call API when address book is disabled', async () => {
      storeWrapper['store'].isAddressBookEnabled = false;
      const getEntriesSpy = jest.spyOn(storeWrapper['store'].cc.addressBook, 'getEntries');
      const result = await storeWrapper.getAddressBookEntries({page: 0, pageSize: 25});
      expect(result).toEqual({data: [], meta: {page: 0, totalPages: 0}});
      expect(getEntriesSpy).not.toHaveBeenCalled();
    });

    describe('getAccessToken', () => {
      beforeEach(() => {
        jest.clearAllMocks();
      });

      it('should return the access token on success', async () => {
        const mockAccessToken = 'mock-access-token-12345';
        // @ts-expect-error - webex credentials API not typed on IContactCenter
        storeWrapper['store'].cc.webex.credentials.getUserToken = jest
          .fn()
          .mockResolvedValue({access_token: mockAccessToken});

        const result = await storeWrapper.getAccessToken();

        // @ts-expect-error - webex credentials API not typed on IContactCenter
        expect(storeWrapper['store'].cc.webex.credentials.getUserToken).toHaveBeenCalled();
        expect(result).toBe(mockAccessToken);
      });

      it('should log error and rethrow when getUserToken fails', async () => {
        const mockError = new Error('Token retrieval failed');
        // @ts-expect-error - webex credentials API not typed on IContactCenter
        storeWrapper['store'].cc.webex.credentials.getUserToken = jest.fn().mockRejectedValue(mockError);
        const loggerErrorSpy = jest.spyOn(storeWrapper['store'].logger, 'error');

        await expect(storeWrapper.getAccessToken()).rejects.toThrow('Token retrieval failed');

        expect(loggerErrorSpy).toHaveBeenCalledWith('CC-Widgets: getAccessToken(): failed to get access token', {
          module: 'storeEventsWrapper.ts',
          method: 'getAccessToken',
          error: mockError,
        });
      });

      it('should handle non-Error rejection and rethrow', async () => {
        const rawError = 'String error message';
        // @ts-expect-error - webex credentials API not typed on IContactCenter
        storeWrapper['store'].cc.webex.credentials.getUserToken = jest.fn().mockRejectedValue(rawError);
        const loggerErrorSpy = jest.spyOn(storeWrapper['store'].logger, 'error');

        await expect(storeWrapper.getAccessToken()).rejects.toBe(rawError);

        expect(loggerErrorSpy).toHaveBeenCalledWith('CC-Widgets: getAccessToken(): failed to get access token', {
          module: 'storeEventsWrapper.ts',
          method: 'getAccessToken',
          error: rawError,
        });
      });
    });
  });

  describe('storeEventsWrapper events reactions', () => {
    const mockTask = makeMockTask({
      data: {
        interactionId: 'interaction1',
        interaction: {
          state: 'connected',
        },
      },
    });

    const options = {
      webex: {
        cc: mockCC,
        logger: {
          log: jest.fn(),
          info: jest.fn(),
          warn: jest.fn(),
          trace: jest.fn(),
          error: jest.fn(),
        },
      },
    };

    beforeEach(async () => {
      jest.clearAllMocks();
    });

    it('should initialize the store and set up event handlers for login and logout', async () => {
      const cc = storeWrapper['store'].cc;
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      expect(storeWrapper['store'].init).toHaveBeenCalledWith(options, expect.any(Function));

      expect(cc.on).toHaveBeenCalledWith(CC_EVENTS.AGENT_DN_REGISTERED, expect.any(Function));
      expect(cc.on).toHaveBeenCalledWith(CC_EVENTS.AGENT_RELOGIN_SUCCESS, expect.any(Function));
    });

    it('should set agentProfile on Relogin and Login', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      const setAgentProfileSpy = jest.spyOn(storeWrapper, 'setAgentProfile');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      const loginCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_STATION_LOGIN_SUCCESS)[1];
      act(() => {
        loginCb(mockAgentProfilePayload);
      });

      expect(setAgentProfileSpy).toHaveBeenCalledWith(mockAgentProfilePayload);

      const reloginCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_RELOGIN_SUCCESS)[1];

      act(() => {
        reloginCb(mockAgentProfilePayload);
      });
      expect(setAgentProfileSpy).toHaveBeenCalledWith(mockAgentProfilePayload);
      expect(storeWrapper['store'].agentProfile).toEqual(mockAgentProfile);
    });

    it('should handle task:incoming event ', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[0][1](mockTask);
      });

      waitFor(() => {
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
        expect(storeWrapper.refreshTaskList).toHaveBeenCalledWith();
      });
    });

    it('should handle task:end event with wrapupRequired', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      // Login event stag: the agent is logged in
      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      expect(onSpy).toHaveBeenCalledWith(TASK_EVENTS.TASK_HYDRATE, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(TASK_MULTI_LOGIN_HYDRATE, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(TASK_EVENTS.TASK_INCOMING, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(TASK_EVENTS.TASK_MERGED, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(CC_EVENTS.AGENT_STATE_CHANGE, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS, expect.any(Function));
      expect(onSpy).toHaveBeenCalledWith(CC_EVENTS.AGENT_MULTI_LOGIN, expect.any(Function));

      const incomingTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_INCOMING)[1];
      //   Incoming task stage: a task has just reached the agent

      const mockTaskOnSpy = jest.spyOn(mockTask, 'on');
      act(() => {
        incomingTaskCb(mockTask);
      });

      waitFor(() => {
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
        expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
        expect(storeWrapper.refreshTaskList).toHaveBeenCalledWith();
      });

      //  The call is answered and the task is assigned to the agent
      act(() => {
        mockTaskOnSpy.mock.calls[1][1](mockTask);
      });

      waitFor(() => {
        // The task is assigned to the agent
        expect(storeWrapper.setCurrentTask).toHaveBeenCalledWith(mockTask);
      });

      //  Task end stage: the task is completed
      act(() => {
        mockTaskOnSpy.mock.calls[0][1](mockTask);
      });

      waitFor(() => {
        expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
        expect(mockTask.off).not.toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      });
    });

    it('should handle AgentWrappedUp event ', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      // Login event stag: the agent is logged in
      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      const incomingTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_INCOMING)[1];
      //   Incoming task stage: a task has just reached the agent
      const mockTaskOnSpy = jest.spyOn(mockTask, 'on');

      act(() => {
        incomingTaskCb(mockTask);
      });

      // AgentWrappedUp event stage: the agent has wrapped up the task
      act(() => {
        const mockTaskWrappedUpCb = mockTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_WRAPPEDUP)[1];
        mockTaskWrappedUpCb(mockTask.data);
      });

      waitFor(() => {
        // The task is assigned to the agent
        expect(storeWrapper.handleTaskRemove).toHaveBeenCalledWith(mockTask.data.interactionId);
      });
    });

    it('should handle task assignment', () => {
      jest.spyOn(storeWrapper, 'setCurrentTask');

      storeWrapper.handleTaskAssigned(mockTask);

      expect(storeWrapper.setCurrentTask).toHaveBeenCalledWith(mockTask);
    });

    it('should handle task removal', () => {
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');

      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper.refreshTaskList();
      storeWrapper['store'].currentTask = mockTask;
      storeWrapper.handleTaskRemove(mockTask);

      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_AUTO_ANSWERED, expect.any(Function));

      expect(refreshTaskListSpy).toHaveBeenCalledWith();
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(null);
    });

    it('should set selected login option', () => {
      jest.spyOn(storeWrapper, 'setDeviceType');
      const option = 'newLoginOption';
      storeWrapper.setDeviceType(option);

      expect(storeWrapper.setDeviceType).toHaveBeenCalledWith(option);
    });

    it('should handle multilogin session modal with in correct data', async () => {
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      jest.spyOn(storeWrapper, 'setShowMultipleLoginAlert');
      const cc = storeWrapper['store'].cc;
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      expect(storeWrapper.setShowMultipleLoginAlert).not.toHaveBeenCalledWith(true);
    });

    it.skip('should handle multilogin session modal with correct data', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      jest.spyOn(storeWrapper, 'setShowMultipleLoginAlert');

      await storeWrapper.init(options);

      // Login event stag: the agent is logged in
      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const multiLoginCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_MULTI_LOGIN)[1];
        multiLoginCb({type: 'AgentMultiLoginCloseSession'});
      });

      expect(storeWrapper.setShowMultipleLoginAlert).toHaveBeenCalledWith(true);
    });

    it('should set selected login option', () => {
      const option = 'newLoginOption';
      jest.spyOn(storeWrapper, 'setDeviceType');
      storeWrapper.setDeviceType(option);

      expect(storeWrapper.setDeviceType).toHaveBeenCalledWith(option);
    });

    it('should handle state change event  with incorrect data', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      jest.spyOn(storeWrapper, 'setCurrentState');

      await storeWrapper.init(options);
      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      expect(storeWrapper.setCurrentState).not.toHaveBeenCalledWith();
    });

    it('should handle state change event  with correct data and emplty auxcodeId', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      jest.spyOn(storeWrapper, 'setCurrentState');

      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const stateChangeCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_STATE_CHANGE)[1];
        stateChangeCb({type: 'AgentStateChangeSuccess', auxCodeId: ''});
      });

      expect(storeWrapper.setCurrentState).toHaveBeenCalledWith('0');
    });

    it('should handle state change event  with correct data', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      jest.spyOn(storeWrapper, 'setCurrentState');

      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const stateChangeCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_STATE_CHANGE)[1];
        stateChangeCb({type: 'AgentStateChangeSuccess', auxCodeId: 'available'});
      });

      expect(storeWrapper.setCurrentState).toHaveBeenCalledWith('available');
    });

    describe('granular agent state', () => {
      const channelStates = {
        telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1', stateChangeTimestamp: 1000},
        chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0', stateChangeTimestamp: 2000},
      };

      const initAndGetCallback = async (event: string) => {
        const cc = storeWrapper['store'].cc;
        const onSpy = jest.spyOn(cc, 'on');
        storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
          setupIncomingTaskHandler(cc);
          return Promise.resolve();
        });
        await storeWrapper.init(options);
        act(() => {
          onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_DN_REGISTERED)[1]({});
        });
        return onSpy.mock.calls.find((call) => call[0] === event)[1];
      };

      afterEach(() => {
        storeWrapper.setChannelStates({});
        storeWrapper['store'].manageChannelAvailability = false;
      });

      it('should store channelStates from the station login payload', async () => {
        const loginCb = await initAndGetCallback(CC_EVENTS.AGENT_STATION_LOGIN_SUCCESS);
        act(() => {
          loginCb({...mockAgentProfilePayload, channelStates});
        });
        expect(storeWrapper.channelStates).toEqual(channelStates);
      });

      it('should store channelStates from the relogin payload', async () => {
        const reloginCb = await initAndGetCallback(CC_EVENTS.AGENT_RELOGIN_SUCCESS);
        act(() => {
          reloginCb({...mockAgentProfilePayload, channelStates});
        });
        expect(storeWrapper.channelStates).toEqual(channelStates);
      });

      it('should treat a relogin with channelStates as the active granular session when the profile flag is off', async () => {
        storeWrapper['store'].manageChannelAvailability = false;
        const reloginCb = await initAndGetCallback(CC_EVENTS.AGENT_RELOGIN_SUCCESS);
        act(() => {
          reloginCb({...mockAgentProfilePayload, channelStates});
        });
        expect(storeWrapper.isGranularAgentStateActive).toBe(true);
      });

      it('should treat a relogin without channelStates as a V1 session when the profile flag is on', async () => {
        storeWrapper['store'].manageChannelAvailability = true;
        storeWrapper.setChannelStates(channelStates);
        const reloginCb = await initAndGetCallback(CC_EVENTS.AGENT_RELOGIN_SUCCESS);
        act(() => {
          reloginCb({...mockAgentProfilePayload});
        });
        expect(storeWrapper.channelStates).toEqual({});
        expect(storeWrapper.isGranularAgentStateActive).toBe(false);
        expect(storeWrapper.manageChannelAvailability).toBe(true);
      });

      it('should replace channelStates from a per-channel agent:stateChange event', async () => {
        const stateChangeCb = await initAndGetCallback(CC_EVENTS.AGENT_STATE_CHANGE);
        const updated = {...channelStates, telephony: {...channelStates.telephony, agentState: 'Available'}};
        act(() => {
          stateChangeCb({
            type: 'AgentStateChangeSuccess',
            auxCodeId: '0',
            channelType: 'telephony',
            channelStates: updated,
          });
        });
        expect(storeWrapper.channelStates).toEqual(updated);
      });

      it('should replace channelStates from a V2 agent:stateChangeSuccess event', async () => {
        const stateChangeCb = await initAndGetCallback(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS);
        const updated = {...channelStates, telephony: {...channelStates.telephony, agentState: 'Available'}};
        act(() => {
          stateChangeCb({
            type: 'AgentStateChangeSuccess',
            auxCodeId: 'code9',
            subStatus: 'Idle',
            channelType: 'telephony',
            channelStates: updated,
          });
        });
        expect(storeWrapper.channelStates).toEqual(updated);
        expect(storeWrapper.currentState).toBe('code1');
        expect(storeWrapper['store'].legacyAgentState).toBe('Available');
        expect(storeWrapper.lastStateChangeTimestamp).toBe(1000);
      });

      it('should keep currentState on the primary channel when a later channel changes', async () => {
        const stateChangeCb = await initAndGetCallback(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS);
        const updated = {
          ...channelStates,
          chat: {...channelStates.chat, agentState: 'Idle', auxCodeId: 'code9', stateChangeTimestamp: 3000},
        };
        act(() => {
          stateChangeCb({
            type: 'AgentStateChangeSuccess',
            auxCodeId: 'code9',
            subStatus: 'Idle',
            channelType: 'chat',
            channelStates: updated,
          });
        });
        expect(storeWrapper.channelStates).toEqual(updated);
        expect(storeWrapper.currentState).toBe('code1');
        expect(storeWrapper.lastStateChangeTimestamp).toBe(1000);
      });

      it('should keep channelStates when a V1 agent:stateChangeSuccess event has none', async () => {
        storeWrapper.setChannelStates(channelStates);
        const setCurrentStateSpy = jest.spyOn(storeWrapper, 'setCurrentState');
        const stateChangeCb = await initAndGetCallback(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS);
        setCurrentStateSpy.mockClear();
        const before = storeWrapper.currentState;
        act(() => {
          stateChangeCb({type: 'AgentStateChangeSuccess', auxCodeId: 'code9', subStatus: 'Idle'});
        });
        expect(storeWrapper.channelStates).toEqual(channelStates);
        expect(storeWrapper.currentState).toBe(before);
        expect(setCurrentStateSpy).not.toHaveBeenCalled();
      });

      it('should apply a V1 state change once when stateChange and stateChangeSuccess both fire', async () => {
        const cc = storeWrapper['store'].cc;
        const onSpy = jest.spyOn(cc, 'on');
        storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
          setupIncomingTaskHandler(cc);
          return Promise.resolve();
        });
        const setCurrentStateSpy = jest.spyOn(storeWrapper, 'setCurrentState');
        await storeWrapper.init(options);
        act(() => {
          onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_DN_REGISTERED)[1]({});
        });
        const payload = {type: 'AgentStateChangeSuccess', auxCodeId: 'available'};
        act(() => {
          onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_STATE_CHANGE)[1](payload);
          onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS)[1](payload);
        });
        expect(setCurrentStateSpy).toHaveBeenCalledTimes(1);
        expect(setCurrentStateSpy).toHaveBeenCalledWith('available');
      });

      it('should keep channelStates when a V1 agent:stateChange event has none', async () => {
        storeWrapper.setChannelStates(channelStates);
        const stateChangeCb = await initAndGetCallback(CC_EVENTS.AGENT_STATE_CHANGE);
        act(() => {
          stateChangeCb({type: 'AgentStateChangeSuccess', auxCodeId: '0'});
        });
        expect(storeWrapper.channelStates).toEqual(channelStates);
      });

      it('should clear channelStates when the store is cleaned up on logout', () => {
        storeWrapper.setChannelStates(channelStates);
        storeWrapper.cleanUpStore();
        expect(storeWrapper.channelStates).toEqual({});
      });

      it.each([
        [false, {}, false],
        [false, channelStates, true],
        [true, {}, false],
        [true, channelStates, true],
      ])(
        'should report isGranularAgentStateActive from channelStates when manageChannelAvailability is %s and channelStates is %j',
        (manageChannelAvailability, states, expected) => {
          storeWrapper['store'].manageChannelAvailability = manageChannelAvailability as boolean;
          storeWrapper.setChannelStates(states);
          expect(storeWrapper.isGranularAgentStateActive).toBe(expected);
        }
      );
    });

    it('should handle hydrating the store with correct data', async () => {
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const handleTaskRemoveSpy = jest.spyOn(storeWrapper, 'handleTaskRemove');

      const cc = storeWrapper['store'].cc;
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);
      storeWrapper['store'].taskList = {};

      const mockTask = {
        data: {
          interactionId: 'interaction1',
          interaction: {
            isTerminated: true,
            state: 'wrapUp',
            participants: {
              agent1: {
                isWrappedUp: false,
              },
            },
          },
          agentId: 'agent1',
        },
        on: jest.fn(),
        off: jest.fn(),
      };

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const hydrateTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_HYDRATE)[1];
        hydrateTaskCb(mockTask);
      });

      expect(setCurrentTaskSpy).toHaveBeenCalledWith(mockTask);
      expect(refreshTaskListSpy).toHaveBeenCalled();

      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_REJECT, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_OUTDIAL_FAILED, expect.any(Function));
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_HOLD, storeWrapper.refreshTaskList);
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_RESUME, storeWrapper.refreshTaskList);

      // Simulate task removal from task manager after wrapup
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

      act(() => {
        const mockWrapupCb = mockTask.on.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_WRAPPEDUP)[1];
        mockWrapupCb(mockTask);
      });

      expect(handleTaskRemoveSpy).toHaveBeenCalledWith(mockTask);
    });

    it('should handle task merged event', async () => {
      const onSpy = jest.spyOn(storeWrapper['cc'], 'on');
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

      const cc = storeWrapper['store'].cc;
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      const mockMergedTask = {
        data: {
          interactionId: 'mergedTask1',
          interaction: {
            state: 'connected',
          },
        },
        on: jest.fn(),
        off: jest.fn(),
      };

      expect(onSpy).toHaveBeenCalledWith(TASK_EVENTS.TASK_MERGED, expect.any(Function));

      const taskMergedCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_MERGED)[1];

      act(() => {
        taskMergedCb(mockMergedTask);
      });

      expect(refreshTaskListSpy).toHaveBeenCalled();
      expect(mockMergedTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_END, expect.any(Function));
      expect(mockMergedTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_ASSIGNED, expect.any(Function));
      expect(mockMergedTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_WRAPPEDUP, expect.any(Function));
      expect(mockMergedTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_REJECT, expect.any(Function));
      expect(mockMergedTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_OUTDIAL_FAILED, expect.any(Function));
    });

    describe('customStates on hydration', () => {
      it('should handle custom state correctly when wrapup required', async () => {
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        const cc = storeWrapper['store'].cc;
        const onSpy = jest.spyOn(cc, 'on');
        storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
          setupIncomingTaskHandler(cc);
          return Promise.resolve();
        });

        await storeWrapper.init(options);
        storeWrapper['store'].taskList = {};

        const mockTask = {
          data: {
            interaction: {
              isTerminated: true,
              state: 'wrapUp',
              participants: {
                agent1: {
                  isWrappedUp: false,
                },
              },
            },
            agentId: 'agent1',
          },
          on: jest.fn(),
          off: jest.fn(),
        };

        act(() => {
          onSpy.mock.calls[1][1]({});
        });

        act(() => {
          const hydrateTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_HYDRATE)[1];
          hydrateTaskCb(mockTask);
        });

        expect(setStateSpy).toHaveBeenCalledWith({
          name: 'Engaged',
          developerName: 'ENGAGED',
        });
      });

      it('should handle custom state correctly when wrapup is not required', async () => {
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');
        storeWrapper['store'].cc = mockCC;
        const cc = mockCC;
        const onSpy = jest.spyOn(cc, 'on');

        storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
          setupIncomingTaskHandler(cc);
          return Promise.resolve();
        });

        // Set the store's agentId to match the task's agentId
        storeWrapper['store'].agentId = 'agent1';
        await storeWrapper.init(options);

        storeWrapper['store'].taskList = {};

        const mockTask = {
          data: {
            interaction: {
              isTerminated: true,
              state: 'wrapUp',
              participants: {
                agent1: {
                  isWrappedUp: true,
                },
              },
            },
            agentId: 'agent1',
          },
          on: jest.fn(),
          off: jest.fn(),
        };

        act(() => {
          onSpy.mock.calls[1][1]({});
        });

        act(() => {
          const hydrateTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_HYDRATE)[1];
          hydrateTaskCb(mockTask);
        });

        // Note: setState may be called an additional time due to task hydration and refresh logic
        expect(setStateSpy).toHaveBeenCalledWith({
          reset: true,
        });
      });
    });

    it('should skip multiLoginHydrate when interaction already exists in taskList with new state', () => {
      const interactionId = 'multi-hydrate-skip-1';
      const task = {
        data: {
          interactionId,
          interaction: {state: 'new'},
        },
        on: jest.fn(),
        off: jest.fn(),
      } as unknown as ITask;

      storeWrapper['store'].taskList = {[interactionId]: task};

      const registerSpy = jest.spyOn(
        storeWrapper as unknown as {registerTaskEventListeners: (task: ITask) => void},
        'registerTaskEventListeners'
      );
      const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const assignedSpy = jest.spyOn(storeWrapper, 'handleTaskAssigned');

      storeWrapper.handleMultiLoginHydrate(task);

      expect(registerSpy).not.toHaveBeenCalled();
      expect(refreshSpy).not.toHaveBeenCalled();
      expect(assignedSpy).not.toHaveBeenCalled();
    });

    it('should process multiLoginHydrate when interaction state is connected', () => {
      const interactionId = 'multi-hydrate-connected-1';
      const task = {
        data: {
          interactionId,
          interaction: {state: 'connected'},
        },
        on: jest.fn(),
        off: jest.fn(),
      } as unknown as ITask;

      storeWrapper['store'].taskList = {[interactionId]: task};

      const registerSpy = jest.spyOn(
        storeWrapper as unknown as {registerTaskEventListeners: (task: ITask) => void},
        'registerTaskEventListeners'
      );
      const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
      const assignedSpy = jest.spyOn(storeWrapper, 'handleTaskAssigned');

      storeWrapper.handleMultiLoginHydrate(task);

      expect(registerSpy).toHaveBeenCalledWith(task);
      expect(refreshSpy).toHaveBeenCalled();
      expect(assignedSpy).toHaveBeenCalledWith(task);
    });

    it('should handle hydrating the store with correct data', async () => {
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);
      storeWrapper['store'].taskList = {};

      const mockTask = {
        data: {
          interaction: {
            isTerminated: false,
            state: 'wrapUp',
            participants: {
              agent1: {
                isWrappedUp: false,
              },
            },
          },
          agentId: 'agent1',
        },
        on: jest.fn(),
      };

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const hydrateTaskCb = onSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_HYDRATE)[1];
        hydrateTaskCb(mockTask);
      });

      expect(setCurrentTaskSpy).toHaveBeenCalledWith(mockTask);
      expect(refreshTaskListSpy).toHaveBeenCalled();
    });

    it('should remove event listeners on successful logout and clear agentProfile', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });
      const setAgentProfileSpy = jest.spyOn(storeWrapper, 'setAgentProfile');

      await storeWrapper.init(options);

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const logOutCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_LOGOUT_SUCCESS)[1];
        logOutCb({});
      });

      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(TASK_EVENTS.TASK_HYDRATE, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(TASK_MULTI_LOGIN_HYDRATE, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(TASK_EVENTS.TASK_INCOMING, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(TASK_EVENTS.TASK_MERGED, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(CC_EVENTS.AGENT_STATE_CHANGE, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(CC_EVENTS.AGENT_STATE_CHANGE_SUCCESS, expect.any(Function));
      expect(storeWrapper['cc'].off).toHaveBeenCalledWith(CC_EVENTS.AGENT_MULTI_LOGIN, expect.any(Function));
      expect(setAgentProfileSpy).toHaveBeenCalledWith({});
      expect(storeWrapper['store'].agentProfile).toEqual({});
    });

    it('should reset showE911Modal and isEmergencyModalAlreadyDisplayed on logout', async () => {
      const cc = storeWrapper['store'].cc;
      const onSpy = jest.spyOn(cc, 'on');
      storeWrapper['store'].init = jest.fn().mockImplementation((_options, setupIncomingTaskHandler) => {
        setupIncomingTaskHandler(cc);
        return Promise.resolve();
      });

      await storeWrapper.init(options);

      storeWrapper['store'].showE911Modal = true;
      storeWrapper['store'].isEmergencyModalAlreadyDisplayed = true;

      act(() => {
        onSpy.mock.calls[1][1]({});
      });

      act(() => {
        const logOutCb = onSpy.mock.calls.find((call) => call[0] === CC_EVENTS.AGENT_LOGOUT_SUCCESS)[1];
        logOutCb({});
      });

      expect(storeWrapper['store'].showE911Modal).toBe(false);
      expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
    });

    it('should handle task rejection event and call onTaskRejected with the provided reason', () => {
      const rejectTask = makeMockTask({
        data: {interactionId: 'rejectTest', interaction: {state: 'connected'}},
      });

      const rejectTaskOnSpy = jest.spyOn(rejectTask, 'on');
      const onTaskRejectedMock = jest.fn();

      storeWrapper.setTaskRejected(onTaskRejectedMock);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[rejectTask.data.interactionId]: rejectTask});
      storeWrapper.refreshTaskList();
      storeWrapper.handleIncomingTask(rejectTask);

      // Set up spy after handleIncomingTask to avoid capturing unrelated calls
      const removeSpy = jest.spyOn(storeWrapper, 'handleTaskRemove');

      const taskRejectCall = rejectTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_REJECT);

      expect(taskRejectCall).toBeDefined();

      const rejectCallback = taskRejectCall[1];
      const reason = 'Task Rejected Reason';

      // Ensure currentTask is set to rejectTask before rejection
      storeWrapper['store'].currentTask = rejectTask;

      // Simulate task removal from task manager after rejection
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

      rejectCallback(reason);

      // Ensure the correct arguments are passed to onTaskRejectedMock
      expect(onTaskRejectedMock).toHaveBeenCalledWith(rejectTask, reason);

      // Ensure handleTaskRemove is called with the correct task object
      expect(removeSpy).toHaveBeenCalledWith(rejectTask);
    });

    it('should handle task rejection event and call onTaskRejected with no reason', () => {
      const rejectTask = makeMockTask({
        data: {interactionId: 'rejectTest', interaction: {state: 'connected'}},
      });
      const rejectTaskOnSpy = jest.spyOn(rejectTask, 'on');

      const onTaskRejectedMock = jest.fn();
      storeWrapper.setTaskRejected(onTaskRejectedMock);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[rejectTask.data.interactionId]: rejectTask});
      storeWrapper.refreshTaskList();
      storeWrapper.handleIncomingTask(rejectTask);

      // Set up spy after handleIncomingTask to avoid capturing unrelated calls
      const removeSpy = jest.spyOn(storeWrapper, 'handleTaskRemove');

      const taskRejectCall = rejectTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_REJECT);
      expect(taskRejectCall).toBeDefined();
      const rejectCallback = taskRejectCall[1];

      // Ensure currentTask is set to rejectTask before rejection
      storeWrapper['store'].currentTask = rejectTask;

      // Simulate task removal from task manager after rejection
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

      rejectCallback();

      // Ensure the correct arguments are passed to onTaskRejectedMock
      expect(onTaskRejectedMock).toHaveBeenCalledWith(rejectTask, 'No reason provided');
      onTaskRejectedMock.mockClear();

      expect(removeSpy).toHaveBeenCalledWith(rejectTask);

      storeWrapper.setTaskRejected(undefined);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[rejectTask.data.interactionId]: rejectTask});
      storeWrapper.refreshTaskList();
      storeWrapper.handleIncomingTask(rejectTask);

      expect(taskRejectCall).toBeDefined();

      rejectCallback();

      // Ensure the correct arguments are passed to onTaskRejectedMock
      expect(onTaskRejectedMock).not.toHaveBeenCalledWith(rejectTask, 'No reason provided');

      // Ensure handleTaskRemove is called with the correct task object
      expect(removeSpy).toHaveBeenCalledWith(rejectTask);
    });

    it('should handle outdial failed event and call onOutdialFailed with the provided reason', () => {
      const outdialTask = makeMockTask({
        data: {interactionId: 'outdialTest', interaction: {state: 'connected'}},
      });

      const outdialTaskOnSpy = jest.spyOn(outdialTask, 'on');
      const onOutdialFailedMock = jest.fn();

      storeWrapper.setOutdialFailed(onOutdialFailedMock);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[outdialTask.data.interactionId]: outdialTask});
      storeWrapper.refreshTaskList();
      storeWrapper.handleIncomingTask(outdialTask);

      const outdialFailedCall = outdialTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_OUTDIAL_FAILED);

      expect(outdialFailedCall).toBeDefined();

      const outdialFailedCallback = outdialFailedCall[1];
      const reason = 'Outdial Failed Reason';

      outdialFailedCallback(reason);

      expect(onOutdialFailedMock).toHaveBeenCalledWith(reason);
    });

    it('should handle consultEnd event and reset queue consult state', () => {
      const isQueueConsultInProgressSpy = jest.spyOn(storeWrapper, 'setIsQueueConsultInProgress');
      const currentConsultQueueIdSpy = jest.spyOn(storeWrapper, 'setCurrentConsultQueueId');

      storeWrapper.handleConsultEnd();

      expect(isQueueConsultInProgressSpy).toHaveBeenCalledWith(false);
      expect(currentConsultQueueIdSpy).toHaveBeenCalledWith(null);
    });

    it('should register TASK_CONSULT_QUEUE_CANCELLED handler on incoming task', () => {
      const mockTask = makeMockTask({
        data: {
          interactionId: 'interaction1',
          interaction: {
            state: 'connected',
          },
        },
      });

      storeWrapper['store'].taskList = {};
      storeWrapper.handleIncomingTask(mockTask);

      // Verify the TASK_CONSULT_QUEUE_CANCELLED handler was registered
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_CONSULT_QUEUE_CANCELLED, expect.any(Function));
    });

    it('should register TASK_AUTO_ANSWERED handler on incoming task', () => {
      const mockTask = makeMockTask({
        data: {
          interactionId: 'interaction1',
          interaction: {
            state: 'connected',
          },
        },
      });

      storeWrapper['store'].taskList = {};
      storeWrapper.handleIncomingTask(mockTask);

      // Verify the TASK_AUTO_ANSWERED handler was registered
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_AUTO_ANSWERED, expect.any(Function));
    });

    it('should handle auto answer event and enable decline button', () => {
      const autoAnswerTask = makeMockTask({
        data: {interactionId: 'autoAnswerTest', interaction: {state: 'connected'}},
      });

      const autoAnswerTaskOnSpy = jest.spyOn(autoAnswerTask, 'on');
      const setIsDeclineButtonEnabledSpy = jest.spyOn(storeWrapper, 'setIsDeclineButtonEnabled');
      const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[autoAnswerTask.data.interactionId]: autoAnswerTask});
      storeWrapper.refreshTaskList();
      storeWrapper.handleIncomingTask(autoAnswerTask);

      const autoAnswerCall = autoAnswerTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_AUTO_ANSWERED);

      expect(autoAnswerCall).toBeDefined();

      const autoAnswerCallback = autoAnswerCall[1];

      autoAnswerCallback();

      expect(setIsDeclineButtonEnabledSpy).toHaveBeenCalledWith(true);
      expect(refreshTaskListSpy).toHaveBeenCalled();
    });
  });

  describe('task:media conditionally attached based on deviceType', () => {
    const mockTask = makeMockTask({
      data: {
        interactionId: 'interaction1',
        interaction: {
          state: 'connected',
        },
      },
    });

    beforeEach(() => {
      jest.clearAllMocks();
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({[mockTask.data.interactionId]: mockTask});
      storeWrapper.refreshTaskList();
    });

    it('should attach TASK_MEDIA handler when deviceType is BROWSER', () => {
      // Set deviceType to BROWSER
      storeWrapper['store'].deviceType = 'BROWSER';

      // Call handleIncomingTask
      storeWrapper.handleIncomingTask(mockTask);

      // Verify TASK_MEDIA handler was attached
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
    });

    describe('should set consult states when we recieve TASK_HYDRATE event', () => {
      it('should set states when state is consulting and isConsulting is true', () => {
        const consultingMockTask = {
          ...mockTask,
          data: {
            ...mockTask.data,
            interaction: {
              ...mockTask.data.interaction,
              state: 'consulting',
            },
            isConsulted: true,
          },
        };
        const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
        const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');

        storeWrapper['store'].deviceType = 'EXTENSION';

        // Call handleTaskHydrate
        storeWrapper.handleTaskHydrate(consultingMockTask);

        expect(refreshTaskListSpy).toHaveBeenCalled();
        expect(setCurrentTaskSpy).toHaveBeenCalledWith(consultingMockTask);
      });

      it('should set states when state is consulting and isConsulting is false', () => {
        const consultingMockTask = {
          ...mockTask,
          data: {
            ...mockTask.data,
            interaction: {
              ...mockTask.data.interaction,
              state: 'consulting',
              isTerminated: true,
            },
            isConsulted: false,
            wrapUpRequired: true,
          },
        };
        const refreshTaskListSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
        const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper['store'].deviceType = 'EXTENSION';

        // Call handleTaskHydrate
        storeWrapper.handleTaskHydrate(consultingMockTask);

        expect(refreshTaskListSpy).toHaveBeenCalled();
        expect(setCurrentTaskSpy).toHaveBeenCalledWith(consultingMockTask);
        expect(setStateSpy).not.toHaveBeenCalledWith({reset: true});
      });
    });

    it('should attach TASK_MEDIA handler in handleTaskHydrate when deviceType is BROWSER', () => {
      // Set deviceType to BROWSER
      storeWrapper['store'].deviceType = 'BROWSER';

      // Call handleTaskHydrate
      storeWrapper.handleTaskHydrate(mockTask);

      // Verify TASK_MEDIA handler was attached
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
    });

    it('should not attach TASK_MEDIA handler when deviceType is not BROWSER', () => {
      const mockTaskOnSpy = jest.spyOn(mockTask, 'on');
      // Set deviceType to something other than BROWSER
      storeWrapper['store'].deviceType = 'DESKTOP';

      // Call handleIncomingTask
      storeWrapper.handleIncomingTask(mockTask);

      // Verify TASK_MEDIA handler was not attached
      const taskMediaCall = mockTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_MEDIA);
      expect(taskMediaCall).toBeUndefined();
    });

    it('should not attach TASK_MEDIA handler in handleTaskHydrate when deviceType is not BROWSER', () => {
      const mockTaskOnSpy = jest.spyOn(mockTask, 'on');
      // Set deviceType to something other than BROWSER
      storeWrapper['store'].deviceType = 'DESKTOP';

      // Call handleTaskHydrate
      storeWrapper.handleTaskHydrate(mockTask);

      // Verify TASK_MEDIA handler was not attached
      const taskMediaCall = mockTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_MEDIA);
      expect(taskMediaCall).toBeUndefined();
    });

    it('should remove TASK_MEDIA handler on task removal when deviceType is BROWSER', () => {
      // Set deviceType to BROWSER
      storeWrapper['store'].deviceType = 'BROWSER';

      // Call handleTaskRemove
      storeWrapper.handleTaskRemove(mockTask);

      // Verify TASK_MEDIA handler was removed
      expect(mockTask.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
      expect(storeWrapper.setCallControlAudio).toHaveBeenCalledWith(null);
    });

    it('should not try to remove TASK_MEDIA handler on task removal when deviceType is not BROWSER', () => {
      const mockTaskOffSpy = jest.spyOn(mockTask, 'off');
      // Set deviceType to something other than BROWSER
      storeWrapper['store'].deviceType = 'DESKTOP';

      // Add the task to taskList
      storeWrapper['store'].taskList = {mockTask: mockTask};

      // Call handleTaskRemove
      storeWrapper.handleTaskRemove(mockTask);

      // Verify TASK_MEDIA handler was not removed
      const taskMediaOffCall = mockTaskOffSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_MEDIA);
      expect(taskMediaOffCall).toBeUndefined();
      expect(storeWrapper.setCallControlAudio).not.toHaveBeenCalled();
    });

    it('should attach TASK_MEDIA handler in handleConsultAccepted when deviceType is BROWSER', () => {
      // Set deviceType to BROWSER
      storeWrapper['store'].deviceType = 'BROWSER';

      // Call handleConsultAccepted
      storeWrapper.handleConsultAccepted(mockTask);

      // Verify TASK_MEDIA handler was attached
      expect(mockTask.on).toHaveBeenCalledWith(TASK_EVENTS.TASK_MEDIA, expect.any(Function));
    });

    it('should not attach TASK_MEDIA handler in handleConsultAccepted when deviceType is not BROWSER', () => {
      const mockTaskOnSpy = jest.spyOn(mockTask, 'on');
      // Set deviceType to something other than BROWSER
      storeWrapper['store'].deviceType = 'DESKTOP';

      // Call handleConsultAccepted
      storeWrapper.handleConsultAccepted(mockTask);

      // Verify TASK_MEDIA handler was not attached
      const taskMediaCall = mockTaskOnSpy.mock.calls.find((call) => call[0] === TASK_EVENTS.TASK_MEDIA);
      expect(taskMediaCall).toBeUndefined();
    });
  });

  describe('refreshTaskList', () => {
    it('should call getAllTasks and setTaskList', () => {
      jest.clearAllMocks();
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      storeWrapper['store'].currentTask = null;
      const mockTask = {data: {interactionId: 'interaction2', interaction: {state: 'connected'}}};
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue([mockTask]);

      storeWrapper.refreshTaskList();

      expect(storeWrapper['store'].cc.taskManager.getAllTasks).toHaveBeenCalled();
      expect(setCurrentTaskSpy).toHaveBeenCalledTimes(1);
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(mockTask);
    });

    it('retains agent-selected Idle state when task list empties after wrap-up', () => {
      jest.clearAllMocks();
      const IDLE_AUX_CODE_ID = 'idle-aux-code-uuid-1234';
      storeWrapper['store'].currentState = IDLE_AUX_CODE_ID;
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});
      const setCurrentStateSpy = jest.spyOn(storeWrapper, 'setCurrentState');

      storeWrapper.refreshTaskList();

      expect(setCurrentStateSpy).not.toHaveBeenCalledWith('0');
      expect(storeWrapper['store'].currentState).toBe(IDLE_AUX_CODE_ID);
    });

    it('still resets to Available when no Idle state was selected and task list empties', () => {
      jest.clearAllMocks();
      storeWrapper['store'].currentState = '0';
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const setStateSpy = jest.spyOn(storeWrapper, 'setState');

      storeWrapper.refreshTaskList();

      expect(storeWrapper['store'].currentState).toBe('0');
      expect(setCurrentTaskSpy).toHaveBeenCalledWith(null);
      expect(setStateSpy).toHaveBeenCalledWith({reset: true});
    });

    it('promotes remaining task without altering agent state when tasks remain', () => {
      jest.clearAllMocks();
      const IDLE_AUX_CODE_ID = 'idle-aux-code-uuid-5678';
      const remainingTask = {data: {interactionId: 'remaining-task-id', interaction: {state: 'connected'}}};
      storeWrapper['store'].currentState = IDLE_AUX_CODE_ID;
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].cc.taskManager.getAllTasks = jest
        .fn()
        .mockReturnValue({'remaining-task-id': remainingTask});
      const setCurrentTaskSpy = jest.spyOn(storeWrapper, 'setCurrentTask');
      const setCurrentStateSpy = jest.spyOn(storeWrapper, 'setCurrentState');

      storeWrapper.refreshTaskList();

      expect(setCurrentTaskSpy).toHaveBeenCalledWith(remainingTask);
      expect(setCurrentStateSpy).not.toHaveBeenCalledWith('0');
    });
  });

  describe('owner-change hydration', () => {
    const interactionId = 'owner-change-main';
    const oldOwnerId = 'agent1';
    const promotedOwnerId = 'agent2';
    const survivingSecondaryId = 'agent3';
    let originalAgentId: (typeof storeWrapper)['store']['agentId'];
    let originalCurrentTask: (typeof storeWrapper)['store']['currentTask'];
    let originalDeviceType: (typeof storeWrapper)['store']['deviceType'];
    let originalGetAllTasks: (typeof storeWrapper)['store']['cc']['taskManager']['getAllTasks'];
    let originalTaskList: (typeof storeWrapper)['store']['taskList'];

    const participant = (id: string, name: string, hasLeft = false) => ({
      id,
      name,
      pType: 'Agent',
      type: 'Agent',
      hasJoined: true,
      hasLeft,
      isInPredial: false,
    });

    const createOwnerTask = (owner: string, oldOwnerHasLeft = false): ITask =>
      makeMockTask({
        data: {
          interactionId,
          agentId: survivingSecondaryId,
          isConferenceInProgress: true,
          interaction: {
            interactionId,
            mediaType: 'telephony',
            state: 'conference',
            owner,
            contactDirection: {type: 'inbound'},
            callAssociatedDetails: {ani: '+15550000001'},
            participants: {
              [oldOwnerId]: participant(oldOwnerId, 'Original Owner', oldOwnerHasLeft),
              [promotedOwnerId]: participant(promotedOwnerId, 'Promoted Owner'),
              [survivingSecondaryId]: participant(survivingSecondaryId, 'Surviving Secondary'),
              customer1: {
                id: 'customer1',
                name: 'Customer',
                pType: 'Customer',
                type: 'Customer',
                hasJoined: true,
                hasLeft: false,
                isInPredial: false,
              },
            },
            media: {
              [interactionId]: {
                mediaResourceId: interactionId,
                mediaType: 'telephony',
                mediaMgr: 'aqm',
                mType: 'mainCall',
                isHold: false,
                holdTimestamp: null,
                participants: oldOwnerHasLeft
                  ? [promotedOwnerId, survivingSecondaryId, 'customer1']
                  : [oldOwnerId, promotedOwnerId, survivingSecondaryId, 'customer1'],
              },
            },
          },
        },
      });

    beforeEach(() => {
      jest.clearAllMocks();
      originalAgentId = storeWrapper['store'].agentId;
      originalCurrentTask = storeWrapper['store'].currentTask;
      originalDeviceType = storeWrapper['store'].deviceType;
      originalGetAllTasks = storeWrapper['store'].cc.taskManager.getAllTasks;
      originalTaskList = storeWrapper['store'].taskList;

      storeWrapper['store'].agentId = survivingSecondaryId;
      storeWrapper['store'].currentTask = null;
      storeWrapper['store'].taskList = {};
      storeWrapper['store'].deviceType = 'EXTENSION';
    });

    afterEach(() => {
      storeWrapper['store'].agentId = originalAgentId;
      storeWrapper['store'].currentTask = originalCurrentTask;
      storeWrapper['store'].deviceType = originalDeviceType;
      storeWrapper['store'].cc.taskManager.getAllTasks = originalGetAllTasks;
      storeWrapper['store'].taskList = originalTaskList;
    });

    it('immediately replaces the cloned task and derives the authoritative promoted owner', () => {
      const staleTask = createOwnerTask(oldOwnerId);
      const hydratedTask = createOwnerTask(promotedOwnerId, true);
      storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({[interactionId]: staleTask});

      storeWrapper.setCurrentTask(staleTask);
      const staleCurrentTask = storeWrapper.currentTask as ITask;
      const staleSecondaryRoster = getConferenceParticipantDropRoster(staleCurrentTask, survivingSecondaryId);

      expect(staleCurrentTask).not.toBe(staleTask);
      expect(staleSecondaryRoster?.participants.find(({dropTargetId}) => dropTargetId === oldOwnerId)?.isPrimary).toBe(
        true
      );

      // An owner-change task:hydrate is sufficient; no participant-join event or page refresh is needed.
      storeWrapper.handleTaskHydrate(hydratedTask);

      const currentTask = storeWrapper.currentTask as ITask;
      const secondaryRoster = getConferenceParticipantDropRoster(currentTask, survivingSecondaryId);
      const promotedOwnerRoster = getConferenceParticipantDropRoster(currentTask, promotedOwnerId);

      expect(currentTask).not.toBe(staleCurrentTask);
      expect(currentTask).not.toBe(hydratedTask);
      expect(currentTask.data.interaction.owner).toBe(promotedOwnerId);
      expect(secondaryRoster?.participants).not.toEqual(
        expect.arrayContaining([expect.objectContaining({dropTargetId: oldOwnerId})])
      );
      expect(secondaryRoster?.participants.find(({dropTargetId}) => dropTargetId === promotedOwnerId)).toMatchObject({
        isPrimary: true,
        isReadOnly: true,
      });
      expect(secondaryRoster?.customer?.isReadOnly).toBe(true);
      expect(
        promotedOwnerRoster?.participants.find(({dropTargetId}) => dropTargetId === survivingSecondaryId)
      ).toMatchObject({isPrimary: false, isReadOnly: false});
      expect(promotedOwnerRoster?.customer?.isReadOnly).toBe(false);
    });
  });

  it('set TaskAssigned', () => {
    const setTaskAssignedSpy = jest.spyOn(storeWrapper, 'setTaskAssigned');
    const mockTaskAssignedCallback = jest.fn();
    storeWrapper.setTaskAssigned(mockTaskAssignedCallback);

    expect(setTaskAssignedSpy).toHaveBeenCalledWith(mockTaskAssignedCallback);
    expect(storeWrapper.onTaskAssigned).toBe(mockTaskAssignedCallback);
  });

  it('call handleConsultCreated and set states in store', () => {
    Date.now = jest.fn(() => 1234567890);

    const setConsultStartTimeStampSpy = jest.spyOn(storeWrapper, 'setConsultStartTimeStamp');

    storeWrapper.handleConsultCreated();

    expect(setConsultStartTimeStampSpy).toHaveBeenCalledWith(1234567890);
    jest.clearAllMocks();
  });

  describe('setCurrentTask', () => {
    let mockTaskA: ITask;
    let mockTaskB: ITask;

    beforeEach(() => {
      // Set the store's agentId to match the tasks' agentId
      storeWrapper['store'].agentId = 'agent1';
      mockTaskA = makeMockTask({
        data: {
          interactionId: 'taskA',
          interaction: {
            state: 'connected',
            participants: {
              agent1: {
                hasJoined: true,
              },
            },
          },
          agentId: 'agent1',
        },
      });
      mockTaskB = makeMockTask({
        data: {
          interactionId: 'taskB',
          interaction: {
            state: 'connected',
            participants: {
              agent1: {
                hasJoined: true,
              },
            },
          },
          agentId: 'agent1',
        },
      });
      storeWrapper['store'].isQueueConsultInProgress = true;
      storeWrapper['store'].currentConsultQueueId = 'queue1';
      storeWrapper['store'].consultStartTimeStamp = 123;
      storeWrapper['store'].currentTask = null;
      storeWrapper.onTaskSelected = undefined;
    });

    it('should set currentTask', () => {
      // Set an initial task
      storeWrapper.setCurrentTask(mockTaskA);
      expect(storeWrapper.currentTask).toEqual(mockTaskA);

      // Change to a new task, should save metadata for previous
      storeWrapper.setCurrentTask(mockTaskB);
      expect(storeWrapper.currentTask).toEqual(mockTaskB);
    });

    it('should call onTaskSelected if task changes', () => {
      const onTaskSelected = jest.fn();
      storeWrapper.onTaskSelected = onTaskSelected;
      storeWrapper.setCurrentTask(mockTaskA, false);
      expect(onTaskSelected).toHaveBeenCalledWith(mockTaskA, false);

      // Should not call again if same task is set
      onTaskSelected.mockClear();
      storeWrapper.setCurrentTask(mockTaskA);
      expect(onTaskSelected).not.toHaveBeenCalled();

      // Should call if task changes
      storeWrapper.setCurrentTask(mockTaskB, true);
      expect(onTaskSelected).toHaveBeenCalledWith(mockTaskB, true);
    });

    it('should set currentTask to null if passed null', () => {
      storeWrapper.setCurrentTask(mockTaskA);
      expect(storeWrapper.currentTask).toEqual(mockTaskA);
      storeWrapper.setCurrentTask(null);
      expect(storeWrapper.currentTask).toBeNull();
    });

    it('should not change currentTask when task is incoming (hasJoined is false)', () => {
      // Set an initial task that can be set as current task
      storeWrapper.setCurrentTask(mockTaskA);
      expect(storeWrapper.currentTask).toEqual(mockTaskA);

      // Create an incoming task (without hasJoined: true)
      const incomingTask = makeMockTask({
        data: {
          interactionId: 'incomingTask',
          interaction: {
            state: 'new',
            participants: {},
          },
          agentId: 'agent1',
        },
      });

      // Try to set the incoming task as current task
      storeWrapper.setCurrentTask(incomingTask);

      // Current task should remain unchanged (still mockTaskA)
      expect(storeWrapper.currentTask).toEqual(mockTaskA);
      expect(storeWrapper.currentTask).not.toEqual(incomingTask);
    });

    it('should not change currentTask when task has hasJoined false', () => {
      // This is the case where we transfer the call but agent has not accepted it yet.
      storeWrapper.setCurrentTask(mockTaskA);
      expect(storeWrapper.currentTask).toEqual(mockTaskA);

      // Create a task with explicitly hasJoined: false
      const taskWithoutJoined = makeMockTask({
        data: {
          interactionId: 'taskWithoutJoined',
          interaction: {
            state: 'connected',
            participants: {
              agent1: {
                hasJoined: false,
              },
            },
          },
          agentId: 'agent1',
        },
      });

      // Try to set the task without joined as current task
      storeWrapper.setCurrentTask(taskWithoutJoined);

      // Current task should remain unchanged (still mockTaskA)
      expect(storeWrapper.currentTask).toEqual(mockTaskA);
      expect(storeWrapper.currentTask).not.toEqual(taskWithoutJoined);
    });
  });

  describe('campaign preview task lifecycle', () => {
    const createCampaignPreviewTask = (interactionId: string): ITask =>
      makeMockTask({
        data: {
          interactionId,
          interaction: {
            state: 'new',
            outboundType: 'STANDARD_PREVIEW_CAMPAIGN',
            callProcessingDetails: {
              campaignType: 'preview_standard',
            },
          },
        },
      });

    beforeEach(() => {
      jest.clearAllMocks();
      storeWrapper['store'].acceptedCampaignIds = new Set<string>();
      storeWrapper['store'].taskList = {};
      storeWrapper['store'].currentTask = null;
    });

    describe('handleTaskEnd — campaign preview (unaccepted)', () => {
      it('should defer refreshTaskList so SDK cleanup completes first', async () => {
        const task = createCampaignPreviewTask('campaign-1');
        storeWrapper['store'].taskList = {'campaign-1': task};
        storeWrapper['store'].currentTask = task;
        // SDK still returns the task — refreshTaskList will keep it in taskList
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({'campaign-1': task});

        const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

        storeWrapper.handleTaskEnd(task);

        expect(refreshSpy).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(refreshSpy).toHaveBeenCalledTimes(1);
      });
    });

    describe('handleTaskEnd — accepted campaign preview', () => {
      it('should defer refreshTaskList for accepted campaign', async () => {
        const task = createCampaignPreviewTask('campaign-accepted');
        storeWrapper['store'].acceptedCampaignIds = new Set(['campaign-accepted']);
        storeWrapper['store'].taskList = {'campaign-accepted': task};
        storeWrapper['store'].currentTask = task;
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({'campaign-accepted': task});

        const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

        storeWrapper.handleTaskEnd(task);

        // acceptedCampaignIds should NOT be cleaned up here (deferred to handleTaskRemove)
        expect(storeWrapper['store'].acceptedCampaignIds.has('campaign-accepted')).toBe(true);
        expect(refreshSpy).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(refreshSpy).toHaveBeenCalledTimes(1);
      });
    });

    describe('handleTaskRemove — campaign ID cleanup', () => {
      it('should remove interactionId from acceptedCampaignIds on task removal', () => {
        const task = createCampaignPreviewTask('campaign-remove');
        storeWrapper['store'].acceptedCampaignIds = new Set(['campaign-remove']);
        storeWrapper['store'].taskList = {'campaign-remove': task};
        storeWrapper['store'].currentTask = task;
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

        storeWrapper.handleTaskRemove(task);

        expect(storeWrapper['store'].acceptedCampaignIds.has('campaign-remove')).toBe(false);
      });

      it('should not affect acceptedCampaignIds when task is not an accepted campaign', () => {
        const task = createCampaignPreviewTask('campaign-notaccepted');
        storeWrapper['store'].acceptedCampaignIds = new Set(['some-other-id']);
        storeWrapper['store'].taskList = {'campaign-notaccepted': task};
        storeWrapper['store'].currentTask = task;
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

        storeWrapper.handleTaskRemove(task);

        // The other accepted campaign should remain
        expect(storeWrapper['store'].acceptedCampaignIds.has('some-other-id')).toBe(true);
      });
    });

    describe('handleTaskEnd — non-campaign tasks', () => {
      it('should refresh a regular task after SDK terminal cleanup', async () => {
        const regularTask = makeMockTask({
          data: {
            interactionId: 'regular-1',
            interaction: {
              state: 'connected',
              outboundType: 'OUTDIAL',
            },
          },
        });

        storeWrapper['store'].taskList = {'regular-1': regularTask};
        storeWrapper['store'].currentTask = regularTask;
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({'regular-1': regularTask});

        const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

        storeWrapper.handleTaskEnd(regularTask);

        expect(refreshSpy).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(refreshSpy).toHaveBeenCalledTimes(1);
        // taskList should still contain the task (SDK still returns it)
        expect(storeWrapper['store'].taskList['regular-1']).toBeDefined();
      });

      it('coalesces consult-end and task-end into one deferred refresh', async () => {
        const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');
        const setQueueProgressSpy = jest.spyOn(storeWrapper, 'setIsQueueConsultInProgress');
        const endedTask = makeMockTask({
          data: {interactionId: 'coalesced-end', interaction: {state: 'connected'}},
        });

        storeWrapper.handleConsultEnd();
        storeWrapper.handleTaskEnd(endedTask);

        expect(setQueueProgressSpy).toHaveBeenCalledWith(false);
        expect(storeWrapper.consultStartTimeStamp).toBeNull();
        expect(refreshSpy).not.toHaveBeenCalled();

        await Promise.resolve();

        expect(refreshSpy).toHaveBeenCalledTimes(1);
      });

      it('clears the ended current task after SDK cleanup removes it', async () => {
        const regularTask = makeMockTask({
          data: {interactionId: 'ended-task', interaction: {state: 'connected'}},
        });
        storeWrapper['store'].taskList = {'ended-task': regularTask};
        storeWrapper['store'].currentTask = regularTask;
        storeWrapper['store'].cc.taskManager.getAllTasks = jest.fn().mockReturnValue({});

        storeWrapper.handleTaskEnd(regularTask);

        expect(storeWrapper.currentTask).toBe(regularTask);
        await Promise.resolve();
        expect(storeWrapper.currentTask).toBeNull();
      });
    });

    describe('handleIncomingCampaignPreview — campaign type branching', () => {
      it('should set RESERVED state for standard preview campaign', () => {
        const task = createCampaignPreviewTask('preview-standard-1');
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper.handleIncomingCampaignPreview(task);

        expect(setStateSpy).toHaveBeenCalledWith({
          developerName: 'RESERVED',
          name: 'Reserved',
        });
      });

      it('should set RESERVED state for direct preview campaign', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'preview-direct-1',
            interaction: {
              state: 'new',
              outboundType: 'DIRECT_PREVIEW_CAMPAIGN',
              callProcessingDetails: {
                campaignType: 'preview_direct',
              },
            },
          },
        });
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper.handleIncomingCampaignPreview(task);

        expect(setStateSpy).toHaveBeenCalledWith({
          developerName: 'RESERVED',
          name: 'Reserved',
        });
      });

      it('should NOT set RESERVED state for predictive campaign', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'predictive-1',
            interaction: {
              state: 'new',
              outboundType: 'PREDICTIVE_CAMPAIGN',
              callProcessingDetails: {
                campaignType: 'predictive',
              },
            },
          },
        });
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper.handleIncomingCampaignPreview(task);

        expect(setStateSpy).not.toHaveBeenCalledWith({
          developerName: 'RESERVED',
          name: 'Reserved',
        });
      });

      it('should NOT set RESERVED state for progressive campaign', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'progressive-1',
            interaction: {
              state: 'new',
              outboundType: 'PROGRESSIVE_CAMPAIGN',
              callProcessingDetails: {
                campaignType: 'progressive',
              },
            },
          },
        });
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper.handleIncomingCampaignPreview(task);

        expect(setStateSpy).not.toHaveBeenCalledWith({
          developerName: 'RESERVED',
          name: 'Reserved',
        });
      });

      it('should still call refreshTaskList for non-preview campaigns', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'progressive-2',
            interaction: {
              state: 'new',
              outboundType: 'PROGRESSIVE_CAMPAIGN',
            },
          },
        });
        const refreshSpy = jest.spyOn(storeWrapper, 'refreshTaskList');

        storeWrapper.handleIncomingCampaignPreview(task);

        expect(refreshSpy).toHaveBeenCalled();
      });
    });

    describe('handleCampaignPreviewReservation — campaign type branching', () => {
      it.skip('should add to acceptedCampaignIds for standard preview campaign', () => {
        const task = createCampaignPreviewTask('preview-accept-1');

        storeWrapper.handleCampaignPreviewReservation(task);

        expect(storeWrapper['store'].acceptedCampaignIds.has('preview-accept-1')).toBe(true);
      });

      it.skip('should NOT add to acceptedCampaignIds for predictive campaign', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'predictive-accept-1',
            interaction: {
              state: 'new',
              outboundType: 'PREDICTIVE_CAMPAIGN',
              callProcessingDetails: {
                campaignType: 'predictive',
              },
            },
          },
        });

        storeWrapper.handleCampaignPreviewReservation(task);

        expect(storeWrapper['store'].acceptedCampaignIds.has('predictive-accept-1')).toBe(false);
      });

      it('should NOT add to acceptedCampaignIds for progressive campaign', () => {
        const task = makeMockTask({
          data: {
            interactionId: 'progressive-accept-1',
            interaction: {
              state: 'new',
              outboundType: 'PROGRESSIVE_CAMPAIGN',
              callProcessingDetails: {
                campaignType: 'progressive',
              },
            },
          },
        });

        storeWrapper.handleCampaignPreviewReservation(task);

        expect(storeWrapper['store'].acceptedCampaignIds.has('progressive-accept-1')).toBe(false);
      });

      it('should still set ENGAGED state for all campaign types', () => {
        const predictiveTask = makeMockTask({
          data: {
            interactionId: 'predictive-engaged-1',
            interaction: {
              state: 'new',
              outboundType: 'PREDICTIVE_CAMPAIGN',
            },
          },
        });
        const setStateSpy = jest.spyOn(storeWrapper, 'setState');

        storeWrapper.handleCampaignPreviewReservation(predictiveTask);

        expect(setStateSpy).toHaveBeenCalledWith({
          developerName: 'ENGAGED',
          name: 'Engaged',
        });
      });
    });
  });

  describe('E911 Modal Methods', () => {
    describe('setShowE911Modal', () => {
      it('should set showE911Modal to true', () => {
        storeWrapper.setShowE911Modal(true);
        expect(storeWrapper['store'].showE911Modal).toBe(true);
      });

      it('should set showE911Modal to false', () => {
        storeWrapper.setShowE911Modal(false);
        expect(storeWrapper['store'].showE911Modal).toBe(false);
      });
    });

    describe('setIsEmergencyModalAlreadyDisplayed', () => {
      it('should set isEmergencyModalAlreadyDisplayed to true', () => {
        storeWrapper.setIsEmergencyModalAlreadyDisplayed(true);
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(true);
      });

      it('should set isEmergencyModalAlreadyDisplayed to false', () => {
        storeWrapper.setIsEmergencyModalAlreadyDisplayed(false);
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
      });
    });

    describe('fetchUserPreferences', () => {
      it('should throw and warn if userPreference service is not available', async () => {
        storeWrapper['store'].cc.userPreference = undefined;

        await expect(storeWrapper.fetchUserPreferences()).rejects.toThrow('userPreference service not available');

        expect(storeWrapper['store'].logger.warn).toHaveBeenCalledWith(
          'CC-Widgets: fetchUserPreferences(): userPreference service not available',
          expect.any(Object)
        );
      });

      it('should fetch and parse user preferences successfully', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            preferences: {desktopPreference: JSON.stringify({isEmergencyModalAlreadyDisplayed: true})},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await storeWrapper.fetchUserPreferences();

        expect(mockUserPreference.getUserPreference).toHaveBeenCalled();
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(true);
      });

      it('should handle empty desktopPreference', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            preferences: {desktopPreference: null},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await storeWrapper.fetchUserPreferences();

        expect(mockUserPreference.getUserPreference).toHaveBeenCalled();
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
      });

      it('should reset isEmergencyModalAlreadyDisplayed to false when desktopPreference is missing, even if previously true', async () => {
        storeWrapper['store'].isEmergencyModalAlreadyDisplayed = true;
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            preferences: {desktopPreference: null},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await storeWrapper.fetchUserPreferences();

        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
      });

      it('should handle parse error gracefully', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            preferences: {desktopPreference: 'invalid-json'},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await storeWrapper.fetchUserPreferences();

        expect(storeWrapper['store'].logger.error).toHaveBeenCalledWith(
          'CC-Widgets: fetchUserPreferences(): failed to parse desktopPreference',
          expect.any(Object)
        );
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
      });

      it('should throw error on API failure', async () => {
        const mockError = new Error('API Error');
        const mockUserPreference = {
          getUserPreference: jest.fn().mockRejectedValue(mockError),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await expect(storeWrapper.fetchUserPreferences()).rejects.toThrow('API Error');
      });

      it('should treat a missing (404) preference record as not-yet-acknowledged instead of throwing', async () => {
        const notFoundError = Object.assign(new Error('Not Found'), {statusCode: 404});
        const mockUserPreference = {
          getUserPreference: jest.fn().mockRejectedValue(notFoundError),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        storeWrapper['store'].isEmergencyModalAlreadyDisplayed = true;
        const errorCallCountBefore = (storeWrapper['store'].logger.error as jest.Mock).mock.calls.length;

        await expect(storeWrapper.fetchUserPreferences()).resolves.toBeUndefined();

        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(false);
        expect((storeWrapper['store'].logger.error as jest.Mock).mock.calls.length).toBe(errorCallCountBefore);
      });
    });

    describe('updateEmergencyModalAcknowledgment', () => {
      it('should throw and warn if userPreference service is not available', async () => {
        storeWrapper['store'].cc.userPreference = undefined;

        await expect(storeWrapper.updateEmergencyModalAcknowledgment()).rejects.toThrow(
          'userPreference service not available'
        );

        expect(storeWrapper['store'].logger.warn).toHaveBeenCalledWith(
          'CC-Widgets: updateEmergencyModalAcknowledgment(): userPreference service not available',
          expect.any(Object)
        );
      });

      it('should update user preferences and store state successfully', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({userId: 'test-preference-user-id'}),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn().mockResolvedValue({}),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        // agentId (CC identifier) intentionally differs from the preference service's userId
        storeWrapper['store'].agentId = 'test-agent-id';

        await storeWrapper.updateEmergencyModalAcknowledgment();

        expect(mockUserPreference.updateUserPreference).toHaveBeenCalledWith('test-preference-user-id', {
          desktopPreference: JSON.stringify({isEmergencyModalAlreadyDisplayed: true}),
        });
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(true);
        expect(storeWrapper['store'].showE911Modal).toBe(false);
      });

      it('should merge the E911 flag into existing desktopPreference instead of overwriting it', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            userId: 'test-preference-user-id',
            preferences: {desktopPreference: JSON.stringify({someOtherSetting: 'value'})},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn().mockResolvedValue({}),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        storeWrapper['store'].agentId = 'test-agent-id';

        await storeWrapper.updateEmergencyModalAcknowledgment();

        expect(mockUserPreference.updateUserPreference).toHaveBeenCalledWith('test-preference-user-id', {
          desktopPreference: JSON.stringify({someOtherSetting: 'value', isEmergencyModalAlreadyDisplayed: true}),
        });
      });

      it('should handle unparsable existing desktopPreference gracefully when merging', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({
            userId: 'test-preference-user-id',
            preferences: {desktopPreference: 'invalid-json'},
          }),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn().mockResolvedValue({}),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        storeWrapper['store'].agentId = 'test-agent-id';

        await storeWrapper.updateEmergencyModalAcknowledgment();

        expect(storeWrapper['store'].logger.error).toHaveBeenCalledWith(
          'CC-Widgets: updateEmergencyModalAcknowledgment(): failed to parse existing desktopPreference',
          expect.any(Object)
        );
        expect(mockUserPreference.updateUserPreference).toHaveBeenCalledWith('test-preference-user-id', {
          desktopPreference: JSON.stringify({isEmergencyModalAlreadyDisplayed: true}),
        });
      });

      it('should throw error on API failure', async () => {
        const mockError = new Error('Update Error');
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({userId: 'test-preference-user-id'}),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn().mockRejectedValue(mockError),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await expect(storeWrapper.updateEmergencyModalAcknowledgment()).rejects.toThrow('Update Error');
      });

      it('should use the preference service userId, not the CC agentId, when updating', async () => {
        const mockUserPreference = {
          getUserPreference: jest.fn().mockResolvedValue({userId: 'preference-user-id'}),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn().mockResolvedValue({}),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        storeWrapper['store'].agentId = 'cc-agent-id';

        await storeWrapper.updateEmergencyModalAcknowledgment();

        expect(mockUserPreference.updateUserPreference).toHaveBeenCalledWith('preference-user-id', expect.any(Object));
        expect(mockUserPreference.updateUserPreference).not.toHaveBeenCalledWith('cc-agent-id', expect.any(Object));
      });

      it('should create a new preference record using the CI user id (not the CC agentId) when the user has none yet (404 on getUserPreference)', async () => {
        const notFoundError = Object.assign(new Error('Not Found'), {statusCode: 404});
        const mockUserPreference = {
          getUserPreference: jest.fn().mockRejectedValue(notFoundError),
          createUserPreference: jest.fn().mockResolvedValue({}),
          updateUserPreference: jest.fn().mockResolvedValue({}),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;
        // agentId (CC identifier) intentionally differs from the CI user id used by the
        // preference service - createUserPreference must use the latter.
        storeWrapper['store'].agentId = 'first-time-agent-id';
        // @ts-expect-error - webex internal device API not typed on IContactCenter
        storeWrapper['store'].cc.webex = {internal: {device: {userId: 'first-time-ci-user-id'}}};

        await storeWrapper.updateEmergencyModalAcknowledgment();

        expect(mockUserPreference.createUserPreference).toHaveBeenCalledWith({
          userId: 'first-time-ci-user-id',
          desktopPreference: JSON.stringify({isEmergencyModalAlreadyDisplayed: true}),
        });
        expect(mockUserPreference.createUserPreference).not.toHaveBeenCalledWith(
          expect.objectContaining({userId: 'first-time-agent-id'})
        );
        expect(mockUserPreference.updateUserPreference).not.toHaveBeenCalled();
        expect(storeWrapper['store'].isEmergencyModalAlreadyDisplayed).toBe(true);
        expect(storeWrapper['store'].showE911Modal).toBe(false);
      });

      it('should rethrow non-404 errors from getUserPreference without creating a record', async () => {
        const mockError = new Error('Server Error');
        const mockUserPreference = {
          getUserPreference: jest.fn().mockRejectedValue(mockError),
          createUserPreference: jest.fn(),
          updateUserPreference: jest.fn(),
        };
        storeWrapper['store'].cc.userPreference = mockUserPreference;

        await expect(storeWrapper.updateEmergencyModalAcknowledgment()).rejects.toThrow('Server Error');

        expect(mockUserPreference.createUserPreference).not.toHaveBeenCalled();
        expect(mockUserPreference.updateUserPreference).not.toHaveBeenCalled();
      });
    });
  });

  describe('AI summaries', () => {
    const INTERACTION_ID = 'interaction-main-1';
    const sendReceiverEvent = jest.fn().mockResolvedValue({});

    type AISummaryTestTask = jest.Mocked<ITask & Pick<Task, 'setFeatureEnablement'>>;

    const makeAISummaryTask = (
      interaction: Record<string, unknown> = {},
      aiSummaryCapabilities = {midCallEnabled: true, postCallEnabled: true}
    ): AISummaryTestTask =>
      ({
        data: {
          interactionId: INTERACTION_ID,
          interaction: {interactionId: INTERACTION_ID, mediaType: 'telephony', ...interaction},
        },
        aiSummaryCapabilities,
        setFeatureEnablement: jest.fn(function (this: AISummaryTestTask, enablement: AISummaryFeatureEnablement) {
          Object.assign(this, {
            aiSummaryCapabilities: {
              midCallEnabled: enablement.midCallEnabled === true,
              postCallEnabled: enablement.postCallEnabled === true,
            },
          });
        }),
        on: jest.fn(),
        off: jest.fn(),
        requestMidCallSummary: jest.fn().mockResolvedValue(aiSummaryFixtures.initiatingMidCall.typedSections),
        requestPostCallSummary: jest.fn().mockResolvedValue(aiSummaryFixtures.postCall.plainText),
        sendMidCallSummaryResponse: jest.fn().mockResolvedValue(undefined),
        sendPostCallSummaryResponse: jest.fn().mockResolvedValue(undefined),
      }) as unknown as AISummaryTestTask;

    const deferred = <T = void>() => {
      let resolve: (value: T) => void = () => undefined;
      let reject: (reason?: unknown) => void = () => undefined;
      const promise = new Promise<T>((promiseResolve, promiseReject) => {
        resolve = promiseResolve;
        reject = promiseReject;
      });
      return {promise, resolve, reject};
    };

    const summaryError = (errorCode: string) => Object.assign(new Error(errorCode), {data: {errorCode}});

    const entryFor = (role: AISummaryRole) => storeWrapper.aiSummaries[INTERACTION_ID]?.[role];

    const registerTaskEventListeners = (task: ITask) =>
      (storeWrapper as unknown as {registerTaskEventListeners: (t: ITask) => void}).registerTaskEventListeners(task);

    const receivedListenerOf = (task: AISummaryTestTask) =>
      task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED)?.[1];

    beforeEach(() => {
      storeWrapper['store'].aiSummaries = {};
      storeWrapper['aiSummaryTaskListeners'] = {};
      sendReceiverEvent.mockReset().mockResolvedValue({});
      Object.assign(storeWrapper['store'].cc, {apiAIAssistant: {sendEvent: sendReceiverEvent}});
    });

    afterEach(() => {
      storeWrapper['store'].aiSummaries = {};
    });

    describe('requests', () => {
      it('should store the initiator summary and its action once the request settles', async () => {
        const task = makeAISummaryTask();
        const reply = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValue(reply.promise);

        const request = storeWrapper.requestMidCallSummary('CONSULT', task);

        expect(task.requestMidCallSummary).toHaveBeenCalledWith('CONSULT');
        expect(entryFor('initiator')).toMatchObject({status: 'loading'});

        reply.resolve(aiSummaryFixtures.initiatingMidCall.typedSections);
        await request;

        expect(entryFor('initiator')).toMatchObject({
          status: 'ready',
          action: 'CONSULT',
          content: {sections: expect.any(Object)},
        });
        expect(entryFor('initiator').content).toEqual(aiSummaryFixtures.initiatingMidCall.typedSections);
      });

      it('should preserve SDK fields without filtering sections or choosing a display format', async () => {
        const task = makeAISummaryTask();
        const payload: AISummary = {
          ...aiSummaryFixtures.initiatingMidCall.typedSections,
          sections: {reasonForTransferOrConsult: '', nextSteps: 'Follow up tomorrow.'},
          editAdaptiveCard: {type: 'AdaptiveCard'},
          suggestedWrapUpCodes: [{name: 'Billing'}],
        };
        task.requestMidCallSummary.mockResolvedValueOnce(payload);

        await storeWrapper.requestMidCallSummary('CONSULT', task);

        expect(entryFor('initiator').content).toBe(payload);
      });

      it('should not request a summary kind the SDK reports as disabled for the task', async () => {
        const postCallOnly = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: true});
        const midCallOnly = makeAISummaryTask({}, {midCallEnabled: true, postCallEnabled: false});

        await storeWrapper.requestMidCallSummary('TRANSFER', postCallOnly);
        await storeWrapper.requestPostCallSummary(midCallOnly);

        expect(postCallOnly.requestMidCallSummary).not.toHaveBeenCalled();
        expect(midCallOnly.requestPostCallSummary).not.toHaveBeenCalled();
        expect(storeWrapper.aiSummaries).toEqual({});
      });

      it('should use SDK summary enablement without filtering the task media type', async () => {
        const task = makeAISummaryTask({mediaType: 'chat'});

        await storeWrapper.requestMidCallSummary('CONSULT', task);
        await storeWrapper.requestPostCallSummary(task);
        await storeWrapper.sendMidCallSummaryResponse('CONSULT', task);

        expect(task.requestMidCallSummary).toHaveBeenCalledWith('CONSULT');
        expect(task.requestPostCallSummary).toHaveBeenCalledTimes(1);
        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(entryFor('initiator').response, 'CONSULT');
        expect(entryFor('post-call').response.wrapUpCode).toBeUndefined();
      });

      it('should retain the newest summary when an older request fails to publish', async () => {
        const task = makeAISummaryTask();
        const replaced = deferred<AISummary>();
        task.requestMidCallSummary
          .mockReturnValueOnce(replaced.promise)
          .mockResolvedValueOnce(aiSummaryFixtures.initiatingMidCall.plainText);

        const first = storeWrapper.requestMidCallSummary('CONSULT', task);
        await storeWrapper.requestMidCallSummary('TRANSFER', task);

        expect(entryFor('initiator')).toMatchObject({
          status: 'ready',
          action: 'TRANSFER',
          content: {summaryText: expect.any(String)},
        });

        replaced.reject(new Error('Publishing the replaced SDK request failed'));
        await first;

        expect(entryFor('initiator')).toMatchObject({status: 'ready', action: 'TRANSFER'});
      });

      it('should keep the summary already shown when a refresh fails', async () => {
        const task = makeAISummaryTask();
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const shown = entryFor('initiator');
        task.requestMidCallSummary.mockRejectedValueOnce(summaryError('MID_CALL_SUMMARY_TIMEOUT'));

        await storeWrapper.requestMidCallSummary('TRANSFER', task);

        expect(entryFor('initiator')).toMatchObject({
          status: 'error',
          content: shown.content,
          response: shown.response,
          action: 'CONSULT',
        });
      });

      it.each(['initiator', 'post-call'] as const)(
        'should ignore an older %s publishing failure while the newest request is still loading',
        async (role) => {
          const task = makeAISummaryTask();
          const older = deferred<AISummary>();
          const newer = deferred<AISummary>();
          const sdkRequest = role === 'initiator' ? task.requestMidCallSummary : task.requestPostCallSummary;
          sdkRequest.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
          const request = (action: AISummaryAction) =>
            role === 'initiator'
              ? storeWrapper.requestMidCallSummary(action, task)
              : storeWrapper.requestPostCallSummary(task);

          const first = request('CONSULT');
          const latest = request('TRANSFER');
          older.reject(new Error('Publishing the replaced SDK request failed'));
          await first;

          expect(entryFor(role)).toMatchObject({status: 'loading'});

          newer.resolve(aiSummaryFixtures.initiatingMidCall.plainText);
          await latest;

          expect(entryFor(role)).toMatchObject({
            status: 'ready',
            content: {summaryText: aiSummaryFixtures.initiatingMidCall.plainText.summaryText},
          });
        }
      );

      it('should record a failed first request', async () => {
        const task = makeAISummaryTask();
        task.requestPostCallSummary.mockRejectedValueOnce(summaryError('POST_CALL_SUMMARY_TIMEOUT'));

        await storeWrapper.requestPostCallSummary(task);

        expect(entryFor('post-call')).toMatchObject({status: 'error', response: {state: 'NOT_RECEIVED'}});
        expect(storeWrapper['store'].logger.error).toHaveBeenCalledWith(
          'CC-Widgets: AI summary request failed: Error: POST_CALL_SUMMARY_TIMEOUT',
          {module: 'storeEventsWrapper.ts', method: 'request'}
        );
      });

      it('should retain a card-only SDK reply for the UI to render', async () => {
        const task = makeAISummaryTask();
        task.requestPostCallSummary.mockResolvedValueOnce(aiSummaryFixtures.postCall.cardOnlyUnsupported);

        await storeWrapper.requestPostCallSummary(task);

        expect(entryFor('post-call')).toMatchObject({
          status: 'ready',
          content: aiSummaryFixtures.postCall.cardOnlyUnsupported,
        });
      });

      it('should retain the SDK reply when transcripts are unavailable', async () => {
        const task = makeAISummaryTask();
        const payload: AISummary = {conversationId: INTERACTION_ID, areTranscriptsAvailable: false};
        task.requestPostCallSummary.mockResolvedValueOnce(payload);

        await storeWrapper.requestPostCallSummary(task);

        expect(entryFor('post-call')).toMatchObject({status: 'ready', content: payload});
      });

      it('should drop a reply that arrives after the task was removed', async () => {
        const task = makeAISummaryTask();
        const reply = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValue(reply.promise);

        const request = storeWrapper.requestMidCallSummary('CONSULT', task);
        storeWrapper.handleTaskRemove(task);
        reply.resolve(aiSummaryFixtures.initiatingMidCall.typedSections);
        await request;

        expect(storeWrapper.aiSummaries[INTERACTION_ID]).toBeUndefined();
      });

      it('should do nothing without a task', async () => {
        await storeWrapper.requestPostCallSummary(undefined);

        expect(storeWrapper.aiSummaries).toEqual({});
      });
    });

    describe('receiving agent summary', () => {
      it('should retain distinct summaries across ended and repeated consults without archiving replays', () => {
        const task = makeAISummaryTask();
        registerTaskEventListeners(task);
        const first = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(first);
        receivedListenerOf(task)({...first});
        expect(entryFor('receiver').history ?? []).toEqual([]);

        storeWrapper.handleTaskRemove(task);
        storeWrapper.handleTaskRemove(task);
        expect(entryFor('receiver')).toMatchObject({history: [first]});
        expect(entryFor('receiver').content).toBeUndefined();
        expect(entryFor('receiver').action).toBeUndefined();

        const nextConsult = makeAISummaryTask();
        registerTaskEventListeners(nextConsult);
        receivedListenerOf(nextConsult)({...first});
        expect(entryFor('receiver').content).toBeUndefined();
        const second = {...first, timestamp: first.timestamp + 1};
        receivedListenerOf(nextConsult)(second);
        expect(entryFor('receiver').history).toEqual([first]);
        expect(entryFor('receiver').content).toBe(second);

        const third = {...second, timestamp: second.timestamp + 1};
        receivedListenerOf(nextConsult)(third);
        expect(entryFor('receiver').history).toEqual([first, second]);
        expect(entryFor('receiver').content).toBe(third);
      });

      it('should keep equal text as distinct summaries when the SDK provides no replay identity', () => {
        const task = makeAISummaryTask();
        registerTaskEventListeners(task);
        const first: AISummary = {conversationId: INTERACTION_ID, summaryText: 'Same summary'};
        const second = {...first};
        receivedListenerOf(task)(first);
        receivedListenerOf(task)(second);
        expect(entryFor('receiver').history).toEqual([first]);
        expect(entryFor('receiver').content).toBe(second);
      });

      it('should store the adaptive card pushed for the task with the consult or transfer it belongs to', () => {
        const transferTask = makeAISummaryTask();
        registerTaskEventListeners(transferTask);

        receivedListenerOf(transferTask)(aiSummaryFixtures.receivingMidCall.adaptiveCard);

        expect(entryFor('receiver')).toMatchObject({
          status: 'ready',
          action: 'TRANSFER',
          content: {adaptiveCard: expect.any(Object)},
        });
        expect(entryFor('receiver').content).toBe(aiSummaryFixtures.receivingMidCall.adaptiveCard);

        const consultTask = makeAISummaryTask({
          callProcessingDetails: {relationshipType: 'consult', parentInteractionId: 'parent-interaction'},
        });
        registerTaskEventListeners(consultTask);
        receivedListenerOf(consultTask)({...aiSummaryFixtures.receivingMidCall.adaptiveCard, timestamp: 2101});

        expect(entryFor('receiver')).toMatchObject({action: 'CONSULT'});
      });

      it('should retain a pushed SDK summary without requiring an adaptive card', () => {
        const task = makeAISummaryTask();
        registerTaskEventListeners(task);

        receivedListenerOf(task)(aiSummaryFixtures.receivingMidCall.typedOnlyUnsupported);

        expect(entryFor('receiver')).toMatchObject({
          status: 'ready',
          content: aiSummaryFixtures.receivingMidCall.typedOnlyUnsupported,
        });
      });

      it('should rebind the listener for a replacement task object and remove it with the task', () => {
        const task = makeAISummaryTask();
        const replacement = makeAISummaryTask();
        registerTaskEventListeners(task);
        registerTaskEventListeners(task);
        const listener = receivedListenerOf(task);

        registerTaskEventListeners(replacement);

        expect(
          task.on.mock.calls.filter(([event]) => event === TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED)
        ).toHaveLength(1);
        expect(task.on.mock.calls.filter(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)).toHaveLength(1);
        expect(task.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, listener);
        expect(task.off).toHaveBeenCalledWith(
          TASK_EVENTS.TASK_FEATURE_ENABLEMENT,
          task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)?.[1]
        );

        storeWrapper.handleTaskRemove(replacement);

        expect(replacement.off).toHaveBeenCalledWith(
          TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED,
          receivedListenerOf(replacement)
        );
        expect(storeWrapper['aiSummaryTaskListeners'][INTERACTION_ID]).toBeUndefined();
      });

      it('should detach both summary listeners on logout', () => {
        const task = makeAISummaryTask();
        registerTaskEventListeners(task);
        const listener = receivedListenerOf(task);

        storeWrapper.cleanUpStore();

        expect(task.off).toHaveBeenCalledWith(TASK_EVENTS.TASK_MID_CALL_SUMMARY_RECEIVED, listener);
        expect(task.off).toHaveBeenCalledWith(
          TASK_EVENTS.TASK_FEATURE_ENABLEMENT,
          task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)?.[1]
        );
        expect(storeWrapper['aiSummaryTaskListeners']).toEqual({});
      });
    });

    describe('summary enablement from SDK configuration', () => {
      let previousFeatureFlags: typeof storeWrapper.featureFlags;
      let previousGetAllTasks: typeof storeWrapper.cc.taskManager.getAllTasks;
      let activeTask: AISummaryTestTask;
      const featureListenerOf = (task: AISummaryTestTask) =>
        task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)?.[1];
      const configureSummaries = (midCallEnabled: boolean, postCallEnabled: boolean) => {
        storeWrapper['store'].featureFlags = {
          consultTransferSummariesEnabled: midCallEnabled,
          wrapUpSummariesEnabled: postCallEnabled,
        };
      };

      beforeEach(() => {
        previousFeatureFlags = storeWrapper.featureFlags;
        previousGetAllTasks = storeWrapper.cc.taskManager.getAllTasks;
        storeWrapper['store'].featureFlags = {};
        activeTask = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: false});
        storeWrapper.cc.taskManager.getAllTasks = jest.fn(() => ({[INTERACTION_ID]: activeTask}));
      });

      afterEach(() => {
        storeWrapper['store'].featureFlags = previousFeatureFlags;
        storeWrapper.cc.taskManager.getAllTasks = previousGetAllTasks;
      });

      it.each([
        {midCallEnabled: true, postCallEnabled: false},
        {midCallEnabled: false, postCallEnabled: true},
        {midCallEnabled: false, postCallEnabled: false},
      ])('should hydrate task capabilities from the configured flags %j', async (flags) => {
        configureSummaries(flags.midCallEnabled, flags.postCallEnabled);
        activeTask = makeAISummaryTask(
          {},
          {midCallEnabled: !flags.midCallEnabled, postCallEnabled: !flags.postCallEnabled}
        );

        storeWrapper.handleTaskHydrate(activeTask);
        await Promise.resolve();

        expect(activeTask.aiSummaryCapabilities).toEqual(flags);
        expect(storeWrapper.currentTask.aiSummaryCapabilities).toEqual(flags);
      });

      it('should leave summaries disabled when configuration does not enable them', async () => {
        storeWrapper.handleTaskHydrate(activeTask);
        await Promise.resolve();

        expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: false, postCallEnabled: false});
        await storeWrapper.requestMidCallSummary('CONSULT', activeTask);
        await storeWrapper.requestPostCallSummary(activeTask);
        expect(activeTask.requestMidCallSummary).not.toHaveBeenCalled();
        expect(activeTask.requestPostCallSummary).not.toHaveBeenCalled();
      });

      it.each([true, false])(
        'should prefer a live %s frame over configuration and retain it for a replacement task',
        async (enabled) => {
          configureSummaries(!enabled, !enabled);
          storeWrapper.handleTaskHydrate(activeTask);
          featureListenerOf(activeTask)({
            interactionId: INTERACTION_ID,
            midCallEnabled: enabled,
            postCallEnabled: enabled,
          });
          await Promise.resolve();
          expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: enabled, postCallEnabled: enabled});

          activeTask = makeAISummaryTask({}, {midCallEnabled: !enabled, postCallEnabled: !enabled});
          storeWrapper.handleTaskHydrate(activeTask);
          await Promise.resolve();
          expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: enabled, postCallEnabled: enabled});
        }
      );

      it.each([false, true])(
        'should apply configuration received after hydration unless a live disabled frame already arrived (%s)',
        async (liveFrame) => {
          storeWrapper.handleTaskHydrate(activeTask);
          if (liveFrame) {
            featureListenerOf(activeTask)({
              interactionId: INTERACTION_ID,
              midCallEnabled: false,
              postCallEnabled: false,
            });
          }
          await Promise.resolve();
          const registerCC = jest.spyOn(storeWrapper['store'], 'registerCC').mockImplementation(async () => {
            configureSummaries(true, true);
          });
          try {
            await storeWrapper.registerCC();
            await Promise.resolve();
            expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: !liveFrame, postCallEnabled: !liveFrame});
          } finally {
            registerCC.mockRestore();
          }
        }
      );

      it('should ignore enabling frames from a replaced task or a different interaction', async () => {
        storeWrapper.handleTaskHydrate(activeTask);
        const staleListener = featureListenerOf(activeTask);
        activeTask = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: false});
        storeWrapper.handleTaskHydrate(activeTask);
        await Promise.resolve();
        activeTask.setFeatureEnablement.mockClear();

        staleListener({interactionId: INTERACTION_ID, midCallEnabled: true, postCallEnabled: true});
        featureListenerOf(activeTask)({
          interactionId: 'another-interaction',
          midCallEnabled: true,
          postCallEnabled: true,
        });
        await Promise.resolve();

        expect(activeTask.setFeatureEnablement).not.toHaveBeenCalled();
        expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: false, postCallEnabled: false});
        activeTask = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: false});
        storeWrapper.handleTaskHydrate(activeTask);
        await Promise.resolve();
        expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: false, postCallEnabled: false});
      });

      it('should discard live enablement on logout and seed the new task from configuration', async () => {
        configureSummaries(true, true);
        storeWrapper.handleTaskHydrate(activeTask);
        featureListenerOf(activeTask)({interactionId: INTERACTION_ID, midCallEnabled: false, postCallEnabled: false});
        storeWrapper.cleanUpStore();
        activeTask = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: false});

        storeWrapper.handleTaskHydrate(activeTask);
        await Promise.resolve();

        expect(activeTask.aiSummaryCapabilities).toEqual({midCallEnabled: true, postCallEnabled: true});
      });
    });

    it('should use the latest SDK flags after task:featureEnablement refreshes the task', async () => {
      const disabled = {midCallEnabled: false, postCallEnabled: false};
      const enabled = {midCallEnabled: true, postCallEnabled: true};
      const task = makeAISummaryTask({}, disabled);
      const previousTask = storeWrapper.currentTask;
      const previousTaskList = storeWrapper.taskList;
      const taskManager = storeWrapper['store'].cc.taskManager;
      const previousGetAllTasks = taskManager.getAllTasks;
      const getAllTasks = jest.fn().mockReturnValue({[INTERACTION_ID]: task});
      taskManager.getAllTasks = getAllTasks;

      try {
        registerTaskEventListeners(task);
        storeWrapper.setCurrentTask(task);
        const shownTask = storeWrapper.currentTask;
        const featureListener = task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)[1];

        await storeWrapper.requestMidCallSummary('CONSULT');
        await storeWrapper.requestPostCallSummary();
        expect(task.requestMidCallSummary).not.toHaveBeenCalled();
        expect(task.requestPostCallSummary).not.toHaveBeenCalled();

        // SDK updates its flags before emitting the event; the store reads those flags after refresh.
        Object.assign(task, {aiSummaryCapabilities: enabled});
        featureListener({interactionId: INTERACTION_ID, ...enabled});
        expect(storeWrapper.currentTask).not.toBe(shownTask);
        expect(storeWrapper.currentTask.aiSummaryCapabilities).toEqual(enabled);

        await storeWrapper.requestMidCallSummary('CONSULT');
        await storeWrapper.requestPostCallSummary();
        await storeWrapper.sendMidCallSummaryResponse('CONSULT');
        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', task)).resolves.toBe('submitted');

        Object.assign(task, {aiSummaryCapabilities: disabled});
        featureListener({interactionId: INTERACTION_ID, ...disabled});
        expect(storeWrapper.currentTask.aiSummaryCapabilities).toEqual(disabled);
        await storeWrapper.requestMidCallSummary('CONSULT');
        await storeWrapper.requestPostCallSummary();
        await storeWrapper.sendMidCallSummaryResponse('CONSULT');

        expect(task.requestMidCallSummary).toHaveBeenCalledTimes(1);
        expect(task.requestPostCallSummary).toHaveBeenCalledTimes(1);
        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledTimes(1);
        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', task)).resolves.toBe('not-applicable');

        getAllTasks.mockReturnValue({});
        storeWrapper.handleTaskRemove(task);
        expect(task.off).toHaveBeenCalledWith(
          TASK_EVENTS.TASK_FEATURE_ENABLEMENT,
          task.on.mock.calls.find(([event]) => event === TASK_EVENTS.TASK_FEATURE_ENABLEMENT)?.[1]
        );
      } finally {
        taskManager.getAllTasks = previousGetAllTasks;
        storeWrapper['store'].currentTask = previousTask;
        storeWrapper['store'].taskList = previousTaskList;
      }
    });

    describe('caller-owned response records', () => {
      it('should forward the initiator response without changing caller-owned edits, counts or feedback', async () => {
        const task = makeAISummaryTask();
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const response: AISummaryResponse = {
          summary: {additionalContext: '', keyActionsTaken: 'Edited actions'},
          feedback: 'thumbs_up',
          state: 'DEFAULT',
          numberOfTimesViewed: 2,
          numberOfTimesEdited: 1,
          numberOfTimesCopied: 3,
        };
        entryFor('initiator').response = response;

        await storeWrapper.sendMidCallSummaryResponse('TRANSFER', task);

        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(response, 'TRANSFER');
        expect(task.sendMidCallSummaryResponse.mock.calls[0][0]).toBe(response);
        expect(entryFor('initiator').content).toBe(aiSummaryFixtures.initiatingMidCall.typedSections);
      });

      it('should start a refreshed summary with a new response while retaining the raw SDK payload', async () => {
        const task = makeAISummaryTask();
        await storeWrapper.requestPostCallSummary(task);
        entryFor('post-call').response = {
          ...entryFor('post-call').response,
          summary: 'Caller-edited text',
          numberOfTimesCopied: 2,
          numberOfTimesEdited: 1,
          feedback: 'thumbs_up',
        };
        const refreshed: AISummary = {...aiSummaryFixtures.postCall.plainText, timestamp: 3002};
        task.requestPostCallSummary.mockResolvedValueOnce(refreshed);

        await storeWrapper.requestPostCallSummary(task);

        expect(entryFor('post-call')).toMatchObject({
          status: 'ready',
          response: {numberOfTimesCopied: 0, numberOfTimesEdited: 0, feedback: 'none'},
        });
        expect(entryFor('post-call').content).toBe(refreshed);
      });
    });

    describe('editable summary fields', () => {
      it('should edit plain text with an empty baseline when the SDK supplies a card without summaryText', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        const content: AISummary = {
          conversationId: INTERACTION_ID,
          editAdaptiveCard: {type: 'AdaptiveCard', body: [{type: 'Input.Text', id: 'conversationSummaryTextInput'}]},
        };
        task.requestMidCallSummary.mockResolvedValueOnce(content);
        await storeWrapper.requestMidCallSummary('CONSULT', task);

        expect(storeWrapper.editAISummary('initiator', 'summaryText', 'New summary', content, task)).toBe(true);
        expect(entryFor('initiator').response).toMatchObject({summary: 'New summary', numberOfTimesEdited: 1});
        expect(content.summaryText).toBeUndefined();
        expect(entryFor('initiator').content).toBe(content);
      });

      it.each(['initialContactReason', 'nextSteps'] as const)(
        'should accept a missing optional %s section with an empty baseline and remove a reverted override',
        async (key) => {
          const task = makeAISummaryTask();
          storeWrapper['store'].currentTask = task;
          const content: AISummary = {conversationId: INTERACTION_ID, sections: {keyActionsTaken: 'Verified account'}};
          task.requestMidCallSummary.mockResolvedValueOnce(content);
          await storeWrapper.requestMidCallSummary('CONSULT', task);
          const initialResponse = entryFor('initiator').response;

          expect(storeWrapper.editAISummary('initiator', key, '', content, task)).toBe(true);
          expect(entryFor('initiator').response).toBe(initialResponse);
          expect(storeWrapper.editAISummary('initiator', key, 'Newly entered value', content, task)).toBe(true);
          expect(entryFor('initiator').response).toMatchObject({
            summary: {[key]: 'Newly entered value'},
            numberOfTimesEdited: 1,
          });
          expect(entryFor('initiator').content).toBe(content);
          expect(content.sections[key]).toBeUndefined();
          expect(storeWrapper.editAISummary('initiator', key, '', content, task)).toBe(true);
          expect(entryFor('initiator').response).toMatchObject({summary: {}, numberOfTimesEdited: 1});
          expect(
            storeWrapper.editAISummary('initiator', 'resolution' as 'initialContactReason', 'Read only', content, task)
          ).toBe(false);
          expect(
            storeWrapper.editAISummary('initiator', 'unknownField' as 'initialContactReason', 'Unknown', content, task)
          ).toBe(false);
          expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();
        }
      );
    });

    describe('mid-call summary exclusion', () => {
      it('should exclude and restore the summary locally without changing its content or edits', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const content = entryFor('initiator').content;
        storeWrapper.editAISummary('initiator', 'reasonForTransferOrConsult', 'Edited reason', content, task);
        const response = entryFor('initiator').response;

        expect(storeWrapper.setAISummaryExcluded(true, content, task)).toBe(true);
        expect(entryFor('initiator')).toMatchObject({excluded: true, response: {...response, state: 'EXCLUDED'}});
        expect(entryFor('initiator').content).toBe(content);
        expect(
          storeWrapper.editAISummary('initiator', 'reasonForTransferOrConsult', 'Blocked edit', content, task)
        ).toBe(false);
        expect(storeWrapper.recordAISummaryCopied('initiator', content, task)).toBe(false);
        expect(storeWrapper.setAISummaryFeedback('initiator', 'thumbs_up', content, task)).toBe(false);
        expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();

        await storeWrapper.sendMidCallSummaryResponse('CONSULT', task);
        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(
          expect.objectContaining({state: 'EXCLUDED'}),
          'CONSULT'
        );
        expect(storeWrapper.setAISummaryExcluded(false, content, task)).toBe(true);
        expect(entryFor('initiator')).toMatchObject({excluded: false, response});
      });

      it('should retain exclusion selected during generation and give a failed empty request precedence', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        const pending = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValueOnce(pending.promise);
        const request = storeWrapper.requestMidCallSummary('CONSULT', task);
        expect(storeWrapper.setAISummaryExcluded(true, undefined, task)).toBe(true);
        expect(entryFor('initiator').response.state).toBe('EXCLUDED');
        expect(storeWrapper.setAISummaryExcluded(false, undefined, task)).toBe(true);
        expect(entryFor('initiator').response.state).toBe('IGNORED');
        expect(storeWrapper.setAISummaryExcluded(true, undefined, task)).toBe(true);
        pending.resolve(aiSummaryFixtures.initiatingMidCall.typedSections);
        await request;
        expect(entryFor('initiator')).toMatchObject({excluded: true, response: {state: 'EXCLUDED'}});

        const replacement = {...aiSummaryFixtures.initiatingMidCall.typedSections};
        task.requestMidCallSummary.mockResolvedValueOnce(replacement);
        await storeWrapper.requestMidCallSummary('TRANSFER', task);
        expect(entryFor('initiator')).toMatchObject({excluded: true, response: {state: 'EXCLUDED'}});
        expect(entryFor('initiator').content).toBe(replacement);

        storeWrapper['store'].aiSummaries = {};
        const failure = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValueOnce(failure.promise);
        const failedRequest = storeWrapper.requestMidCallSummary('CONSULT', task);
        storeWrapper.setAISummaryExcluded(true, undefined, task);
        failure.reject(summaryError('MID_CALL_SUMMARY_TIMEOUT'));
        await failedRequest;
        expect(entryFor('initiator')).toMatchObject({excluded: true, response: {state: 'NOT_RECEIVED'}});
        expect(storeWrapper.setAISummaryExcluded(false, undefined, task)).toBe(true);
        expect(entryFor('initiator').response.state).toBe('NOT_RECEIVED');
        expect(storeWrapper.setAISummaryExcluded(true, undefined, task)).toBe(true);
        expect(entryFor('initiator').response.state).toBe('NOT_RECEIVED');
      });

      it('should reject stale exclusion controls and never recreate a removed summary', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const content = entryFor('initiator').content;
        task.requestMidCallSummary.mockResolvedValueOnce({...aiSummaryFixtures.initiatingMidCall.typedSections});
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        expect(storeWrapper.setAISummaryExcluded(true, content, task)).toBe(false);
        storeWrapper['store'].currentTask = makeAISummaryTask();
        expect(storeWrapper.setAISummaryExcluded(true, entryFor('initiator').content, task)).toBe(false);
        storeWrapper['store'].currentTask = task;
        storeWrapper['store'].aiSummaries = {};
        expect(storeWrapper.setAISummaryExcluded(true, undefined, task)).toBe(false);
        expect(storeWrapper.aiSummaries).toEqual({});
      });

      it('should clear a closed picker choice after mid-call capability is revoked', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const content = entryFor('initiator').content;
        storeWrapper.setAISummaryExcluded(true, content, task);
        Object.assign(task, {aiSummaryCapabilities: {midCallEnabled: false, postCallEnabled: true}});

        expect(storeWrapper.setAISummaryExcluded(false, content, task)).toBe(true);
        expect(entryFor('initiator')).toMatchObject({excluded: false, response: {state: 'DEFAULT'}});
        expect(storeWrapper.setAISummaryExcluded(true, content, task)).toBe(false);
        expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();
      });

      it('should send cancellation as a response snapshot before resetting exclusion', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const content = entryFor('initiator').content;
        storeWrapper.setAISummaryExcluded(true, content, task);
        const response = entryFor('initiator').response;
        const sent = deferred();
        task.sendMidCallSummaryResponse.mockReturnValueOnce(sent.promise);

        const cancellation = storeWrapper.sendMidCallSummaryResponse('CONSULT', task, 'MID_CALL_CANCELLED');
        storeWrapper.setAISummaryExcluded(false, content, task);
        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(
          {...response, state: 'MID_CALL_CANCELLED'},
          'CONSULT'
        );
        expect(entryFor('initiator').response.state).toBe('DEFAULT');
        sent.resolve();
        await expect(cancellation).resolves.toBe('submitted');
      });
    });

    describe('feedback', () => {
      let previousGetAllTasks: typeof storeWrapper.cc.taskManager.getAllTasks;
      beforeEach(() => {
        previousGetAllTasks = storeWrapper.cc.taskManager.getAllTasks;
      });
      afterEach(() => {
        storeWrapper.cc.taskManager.getAllTasks = previousGetAllTasks;
      });
      const activateSummaryTask = async (): Promise<AISummaryTestTask> => {
        const sdkTask = makeAISummaryTask();
        storeWrapper.cc.taskManager.getAllTasks = jest.fn(() => ({[INTERACTION_ID]: sdkTask}));
        storeWrapper['store'].currentTask = sdkTask;
        registerTaskEventListeners(sdkTask);
        await Promise.resolve();
        // Bind actions to the displayed task after the configured flags refresh it.
        return storeWrapper.currentTask as AISummaryTestTask;
      };

      it.each([false, true])('does not report copying a pending receiver card (historical: %s)', async (historical) => {
        const task = await activateSummaryTask();
        const first = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(first);
        if (historical) receivedListenerOf(task)({...first, timestamp: first.timestamp + 1});
        const send = deferred();
        sendReceiverEvent.mockReturnValueOnce(send.promise);
        const feedback = storeWrapper.setReceiverSummaryFeedback('thumbs_up', first, task);

        expect(storeWrapper.recordAISummaryCopied('receiver', first, task)).toBe(false);
        expect(sendReceiverEvent).toHaveBeenCalledTimes(1);

        send.resolve();
        await feedback;
        expect(storeWrapper.recordAISummaryCopied('receiver', first, task)).toBe(true);
        expect(sendReceiverEvent).toHaveBeenCalledTimes(2);
      });

      it('sends incoming-card actions for the selected historical card without reporting a new transfer', async () => {
        const sendEvent = jest.fn().mockResolvedValue({});
        Object.assign(storeWrapper['store'].cc, {apiAIAssistant: {sendEvent}});
        const task = await activateSummaryTask();
        const first = {...aiSummaryFixtures.receivingMidCall.adaptiveCard, trackingId: 'incoming-card-tracking'};
        const second = {...first, adaptiveCardId: 'second-card', timestamp: first.timestamp + 1};
        receivedListenerOf(task)(first);
        receivedListenerOf(task)(second);

        await storeWrapper.setReceiverSummaryFeedback('thumbs_up', first, task);

        expect(sendEvent).toHaveBeenCalledWith(
          storeWrapper.agentId,
          INTERACTION_ID,
          'CUSTOM_EVENT',
          'MID_CALL_SUMMARY_USER_ACTION',
          {adaptiveCardId: first.adaptiveCardId, userAction: {actionType: 'Action.Submit', actionId: 'likeButton'}},
          first.languageCode,
          first.trackingId
        );
        expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();
        expect(entryFor('receiver').response.feedback).toBe('none');
        expect(entryFor('receiver')).toMatchObject({
          cardFeedback: [{content: first, feedback: 'thumbs_up', pending: false}],
        });
        expect(storeWrapper.recordAISummaryCopied('receiver', first, task)).toBe(true);
        expect(sendEvent).toHaveBeenLastCalledWith(
          storeWrapper.agentId,
          INTERACTION_ID,
          'CUSTOM_EVENT',
          'MID_CALL_SUMMARY_USER_ACTION',
          {adaptiveCardId: first.adaptiveCardId, userAction: {actionType: 'Action.Submit', actionId: 'copyButton'}},
          first.languageCode,
          first.trackingId
        );
      });

      it('retains independent feedback when incoming cards reuse a backend card ID and retries only a failed card', async () => {
        const task = await activateSummaryTask();
        const first = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        const second = {...first, timestamp: first.timestamp + 1};
        receivedListenerOf(task)(first);
        await storeWrapper.setReceiverSummaryFeedback('thumbs_up', first, task);
        receivedListenerOf(task)(second);
        sendReceiverEvent.mockRejectedValueOnce(new Error('503'));

        await storeWrapper.setReceiverSummaryFeedback('thumbs_down', second, task);
        expect(entryFor('receiver').response.feedback).toBe('none');
        expect(entryFor('receiver').cardFeedback).toEqual([
          {content: first, feedback: 'thumbs_up', pending: false},
          {content: second, feedback: 'none', pending: false},
        ]);
        await storeWrapper.setReceiverSummaryFeedback('thumbs_down', second, task);
        expect(entryFor('receiver').response.feedback).toBe('thumbs_down');
        expect(entryFor('receiver').cardFeedback).toContainEqual({
          content: first,
          feedback: 'thumbs_up',
          pending: false,
        });
      });

      it('should clear deferred feedback without changing summary content, edits or copy counts', async () => {
        const task = makeAISummaryTask();
        storeWrapper['store'].currentTask = task;
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        const content = entryFor('initiator').content;
        storeWrapper.setAISummaryFeedback('initiator', 'thumbs_up', content, task);
        storeWrapper.editAISummary('initiator', 'reasonForTransferOrConsult', 'Edited reason', content, task);
        storeWrapper.recordAISummaryCopied('initiator', content, task);
        const response = entryFor('initiator').response;

        expect(storeWrapper.setAISummaryFeedback('initiator', 'none', content, task)).toBe(true);

        expect(entryFor('initiator').content).toBe(content);
        expect(entryFor('initiator').response).toEqual({...response, feedback: 'none'});
        expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();
      });

      it('should send receiver feedback deselection and keep the previous selection until confirmed', async () => {
        const task = await activateSummaryTask();
        const content = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(content);
        await storeWrapper.setReceiverSummaryFeedback('thumbs_up', content, task);
        const response = entryFor('receiver').response;
        const send = deferred();
        sendReceiverEvent.mockReturnValueOnce(send.promise);

        const clear = storeWrapper.setReceiverSummaryFeedback('none', content, task);

        expect(sendReceiverEvent).toHaveBeenLastCalledWith(
          storeWrapper.agentId,
          INTERACTION_ID,
          'CUSTOM_EVENT',
          'MID_CALL_SUMMARY_USER_ACTION',
          {adaptiveCardId: content.adaptiveCardId, userAction: {actionType: 'Action.Submit', actionId: 'likeButton'}},
          content.languageCode,
          undefined
        );
        expect(entryFor('receiver')).toMatchObject({feedbackPending: true, response: {feedback: 'thumbs_up'}});
        send.resolve();
        await clear;

        expect(entryFor('receiver').content).toBe(content);
        expect(entryFor('receiver')).toMatchObject({feedbackPending: false, response: {...response, feedback: 'none'}});
      });

      it('should send the receiving card identity and keep feedback once the SDK confirms it', async () => {
        const task = await activateSummaryTask();
        receivedListenerOf(task)(aiSummaryFixtures.receivingMidCall.adaptiveCard);
        const send = deferred();
        sendReceiverEvent.mockReturnValue(send.promise);

        const feedback = storeWrapper.setReceiverSummaryFeedback(
          'thumbs_up',
          aiSummaryFixtures.receivingMidCall.adaptiveCard,
          task
        );

        expect(entryFor('receiver')).toMatchObject({feedbackPending: true, response: {feedback: 'none'}});
        expect(sendReceiverEvent).toHaveBeenCalledWith(
          storeWrapper.agentId,
          INTERACTION_ID,
          'CUSTOM_EVENT',
          'MID_CALL_SUMMARY_USER_ACTION',
          {
            adaptiveCardId: aiSummaryFixtures.receivingMidCall.adaptiveCard.adaptiveCardId,
            userAction: {actionType: 'Action.Submit', actionId: 'likeButton'},
          },
          aiSummaryFixtures.receivingMidCall.adaptiveCard.languageCode,
          undefined
        );

        const current = entryFor('receiver');
        storeWrapper['store'].aiSummaries[INTERACTION_ID].receiver = {
          ...current,
          response: {...current.response, summary: 'Caller-owned text', numberOfTimesCopied: 1},
        };
        send.resolve();
        await feedback;
        expect(entryFor('receiver')).toMatchObject({
          feedbackPending: false,
          response: {feedback: 'thumbs_up', summary: 'Caller-owned text', numberOfTimesCopied: 1},
        });
      });

      it('should ignore feedback when the receiver payload has no adaptive card identity', async () => {
        const task = await activateSummaryTask();
        const payload: AISummary = {
          conversationId: INTERACTION_ID,
          adaptiveCard: aiSummaryFixtures.receivingMidCall.adaptiveCard.adaptiveCard,
        };
        receivedListenerOf(task)(payload);

        await storeWrapper.setReceiverSummaryFeedback('thumbs_up', payload, task);

        expect(sendReceiverEvent).not.toHaveBeenCalled();
        expect(entryFor('receiver').response.feedback).toBe('none');
      });

      it.each(['thumbs_down', 'none'] as const)(
        'should keep the previous receiver selection when %s feedback fails',
        async (feedback) => {
          const task = await activateSummaryTask();
          receivedListenerOf(task)(aiSummaryFixtures.receivingMidCall.adaptiveCard);
          await storeWrapper.setReceiverSummaryFeedback(
            'thumbs_up',
            aiSummaryFixtures.receivingMidCall.adaptiveCard,
            task
          );
          sendReceiverEvent.mockRejectedValueOnce(new Error('503'));

          await storeWrapper.setReceiverSummaryFeedback(
            feedback,
            aiSummaryFixtures.receivingMidCall.adaptiveCard,
            task
          );

          expect(entryFor('receiver')).toMatchObject({feedbackPending: false, response: {feedback: 'thumbs_up'}});
        }
      );

      it('should ignore overlapping or stale receiver feedback', async () => {
        const task = await activateSummaryTask();
        receivedListenerOf(task)(aiSummaryFixtures.receivingMidCall.adaptiveCard);
        sendReceiverEvent.mockReturnValue(deferred().promise);

        await storeWrapper.setReceiverSummaryFeedback(
          'thumbs_up',
          {...aiSummaryFixtures.receivingMidCall.adaptiveCard},
          task
        );
        expect(sendReceiverEvent).not.toHaveBeenCalled();

        void storeWrapper.setReceiverSummaryFeedback(
          'thumbs_up',
          aiSummaryFixtures.receivingMidCall.adaptiveCard,
          task
        );
        await storeWrapper.setReceiverSummaryFeedback(
          'thumbs_up',
          aiSummaryFixtures.receivingMidCall.adaptiveCard,
          task
        );

        expect(sendReceiverEvent).toHaveBeenCalledTimes(1);
      });

      it('should not apply confirmed receiver feedback to a summary that replaced it in flight', async () => {
        const task = await activateSummaryTask();
        const original = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(original);
        const send = deferred();
        sendReceiverEvent.mockReturnValue(send.promise);

        const feedback = storeWrapper.setReceiverSummaryFeedback('thumbs_up', original, task);
        const replacement: AISummary = {
          ...original,
          timestamp: original.timestamp + 1,
          summaryText: 'A newly received summary',
        };
        receivedListenerOf(task)(replacement);
        send.resolve();
        await feedback;

        expect(entryFor('receiver').content).toBe(replacement);
        expect(entryFor('receiver')).toMatchObject({response: {feedback: 'none'}});
        expect(entryFor('receiver').feedbackPending).toBeFalsy();
        expect(entryFor('receiver').cardFeedback).toContainEqual({
          content: original,
          feedback: 'thumbs_up',
          pending: false,
        });
      });

      it('should not restore live summary actions when receiver feedback completes after removal', async () => {
        const task = await activateSummaryTask();
        const original = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(original);
        const send = deferred();
        sendReceiverEvent.mockReturnValue(send.promise);
        const feedback = storeWrapper.setReceiverSummaryFeedback('thumbs_up', original, task);

        storeWrapper.handleTaskRemove(task);
        send.resolve();
        await feedback;

        expect(entryFor('receiver').content).toBeUndefined();
        expect(entryFor('receiver').history).toEqual([original]);
        expect(entryFor('receiver').response.feedback).toBe('none');
      });

      it('should not apply old feedback after the interaction is removed and recreated with a new payload', async () => {
        const task = await activateSummaryTask();
        const original = aiSummaryFixtures.receivingMidCall.adaptiveCard;
        receivedListenerOf(task)(original);
        const send = deferred();
        sendReceiverEvent.mockReturnValue(send.promise);
        const feedback = storeWrapper.setReceiverSummaryFeedback('thumbs_up', original, task);

        storeWrapper.handleTaskRemove(task);
        const replacementTask = await activateSummaryTask();
        const replacement: AISummary = {
          ...original,
          timestamp: original.timestamp + 1,
          summaryText: 'Summary for the recreated interaction',
        };
        receivedListenerOf(replacementTask)(replacement);
        send.resolve();
        await feedback;

        expect(entryFor('receiver').content).toBe(replacement);
        expect(entryFor('receiver')).toMatchObject({response: {feedback: 'none'}});
        expect(entryFor('receiver').feedbackPending).toBeFalsy();
        expect(replacementTask.sendMidCallSummaryResponse).not.toHaveBeenCalled();
      });
    });

    describe('sendMidCallSummaryResponse', () => {
      it('should report the shown initiator summary for the consult or transfer that is starting', async () => {
        const task = makeAISummaryTask();
        await storeWrapper.requestMidCallSummary('CONSULT', task);

        await expect(storeWrapper.sendMidCallSummaryResponse('TRANSFER', task)).resolves.toBe('submitted');

        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(
          expect.objectContaining({state: 'DEFAULT', numberOfTimesViewed: 1}),
          'TRANSFER'
        );
      });

      it('should report a failed summary as not received and a pending one as ignored', async () => {
        const task = makeAISummaryTask();
        const reply = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValueOnce(reply.promise);
        const request = storeWrapper.requestMidCallSummary('CONSULT', task);

        await storeWrapper.sendMidCallSummaryResponse('CONSULT', task);
        reply.reject(summaryError('MID_CALL_SUMMARY_TIMEOUT'));
        await request;
        await storeWrapper.sendMidCallSummaryResponse('CONSULT', task);

        expect(task.sendMidCallSummaryResponse).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({summary: '', state: 'IGNORED', numberOfTimesViewed: 0}),
          'CONSULT'
        );
        expect(task.sendMidCallSummaryResponse).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({summary: '', state: 'NOT_RECEIVED', numberOfTimesViewed: 0}),
          'CONSULT'
        );
      });

      it('should send nothing when mid-call summaries are disabled for the task', async () => {
        const task = makeAISummaryTask({}, {midCallEnabled: false, postCallEnabled: true});

        await expect(storeWrapper.sendMidCallSummaryResponse('CONSULT', task)).resolves.toBe('not-applicable');

        expect(task.sendMidCallSummaryResponse).not.toHaveBeenCalled();
      });

      it('should report a retry without received content as ignored until it settles', async () => {
        const task = makeAISummaryTask();
        task.requestMidCallSummary.mockRejectedValueOnce(summaryError('MID_CALL_SUMMARY_TIMEOUT'));
        await storeWrapper.requestMidCallSummary('CONSULT', task);
        expect(entryFor('initiator').response.state).toBe('NOT_RECEIVED');

        const reply = deferred<AISummary>();
        task.requestMidCallSummary.mockReturnValueOnce(reply.promise);
        const request = storeWrapper.requestMidCallSummary('CONSULT', task);
        await storeWrapper.sendMidCallSummaryResponse('CONSULT', task);

        expect(task.sendMidCallSummaryResponse).toHaveBeenCalledWith(
          expect.objectContaining({state: 'IGNORED', numberOfTimesViewed: 0}),
          'CONSULT'
        );

        reply.resolve(aiSummaryFixtures.initiatingMidCall.plainText);
        await request;
        expect(entryFor('initiator').response.state).toBe('DEFAULT');
      });

      it('should return a failed outcome without rejecting so the action can continue', async () => {
        const task = makeAISummaryTask();
        task.sendMidCallSummaryResponse.mockRejectedValueOnce(new Error('503'));

        await expect(storeWrapper.sendMidCallSummaryResponse('CONSULT', task)).resolves.toBe('response-failed');
      });
    });

    describe('post-call submission', () => {
      it('should send the wrap-up code without changing the stored summary response', async () => {
        const task = makeAISummaryTask();

        await storeWrapper.requestPostCallSummary(task);
        const response: AISummaryResponse = {
          summary: {nextSteps: '', additionalContext: 'Caller-edited context'},
          feedback: 'thumbs_down',
          state: 'DEFAULT',
          numberOfTimesViewed: 2,
          numberOfTimesEdited: 1,
          numberOfTimesCopied: 3,
        };
        entryFor('post-call').response = response;
        const summaries = storeWrapper.aiSummaries;
        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', task)).resolves.toBe('submitted');

        expect(storeWrapper.aiSummaries).toBe(summaries);
        expect(entryFor('post-call').response).toBe(response);
        expect(task.sendPostCallSummaryResponse).toHaveBeenCalledWith({...response, wrapUpCode: 'aux-billing'});
        expect(entryFor('post-call').content).toBe(aiSummaryFixtures.postCall.plainText);

        const disabledTask = makeAISummaryTask({}, {midCallEnabled: true, postCallEnabled: false});
        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', disabledTask)).resolves.toBe(
          'not-applicable'
        );
        expect(disabledTask.sendPostCallSummaryResponse).not.toHaveBeenCalled();
      });

      it('should report a failed final response without retrying it', async () => {
        const task = makeAISummaryTask();
        await storeWrapper.requestPostCallSummary(task);
        task.sendPostCallSummaryResponse.mockRejectedValueOnce(new Error('503'));

        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', task)).resolves.toBe('response-failed');

        expect(task.sendPostCallSummaryResponse).toHaveBeenCalledTimes(1);
        expect(task.sendPostCallSummaryResponse).toHaveBeenCalledWith(
          expect.objectContaining({wrapUpCode: 'aux-billing'})
        );
      });

      it('should update only the post-call response for the submitted task', async () => {
        const task = makeAISummaryTask();
        const nextTask = makeAISummaryTask();
        nextTask.data.interactionId = 'next-interaction';
        await storeWrapper.requestPostCallSummary(task);
        storeWrapper['store'].currentTask = nextTask;

        await expect(storeWrapper.sendPostCallSummaryResponse('aux-billing', task)).resolves.toBe('submitted');

        expect(task.sendPostCallSummaryResponse).toHaveBeenCalledWith(
          expect.objectContaining({wrapUpCode: 'aux-billing'})
        );
        expect(nextTask.sendPostCallSummaryResponse).not.toHaveBeenCalled();
      });
    });

    it('should clear only the removed interaction summaries', async () => {
      const task = makeAISummaryTask();
      await storeWrapper.requestMidCallSummary('CONSULT', task);
      storeWrapper['store'].aiSummaries = {
        ...storeWrapper['store'].aiSummaries,
        'other-interaction': {'post-call': entryFor('initiator')},
      };

      storeWrapper.handleTaskRemove(task);

      expect(Object.keys(storeWrapper.aiSummaries)).toEqual(['other-interaction']);
    });
  });

  describe('offerActionErrors', () => {
    beforeEach(() => {
      storeWrapper['store'].offerActionErrors = {};
    });

    it('setOfferActionError stores and clears display errors by interactionId', () => {
      const initialRef = storeWrapper.offerActionErrors;

      storeWrapper.setOfferActionError('interaction-1', {
        message: 'Unable to answer the Call. Please try again',
        isWxAppTelephonyError: true,
      });

      expect(storeWrapper.offerActionErrors).not.toBe(initialRef);
      expect(storeWrapper.offerActionErrors['interaction-1']).toMatchObject({
        message: 'Unable to answer the Call. Please try again',
      });

      const withErrorRef = storeWrapper.offerActionErrors;
      storeWrapper.clearOfferActionError('interaction-1');

      expect(storeWrapper.offerActionErrors).not.toBe(withErrorRef);
      expect(storeWrapper.offerActionErrors['interaction-1']).toBeUndefined();
    });

    it('pruneOfferActionErrors removes stale interaction entries and replaces the map reference', () => {
      storeWrapper.setOfferActionError('active-id', {message: 'Active error'});
      storeWrapper.setOfferActionError('stale-id', {message: 'Stale error'});

      const beforePruneRef = storeWrapper.offerActionErrors;
      storeWrapper.pruneOfferActionErrors(new Set(['active-id']));

      expect(storeWrapper.offerActionErrors).not.toBe(beforePruneRef);
      expect(storeWrapper.offerActionErrors['active-id']).toBeDefined();
      expect(storeWrapper.offerActionErrors['stale-id']).toBeUndefined();
    });

    it('pruneOfferActionErrors keeps the map reference when no stale entries exist', () => {
      storeWrapper.setOfferActionError('active-id', {message: 'Active error'});

      const beforePruneRef = storeWrapper.offerActionErrors;
      storeWrapper.pruneOfferActionErrors(new Set(['active-id']));

      expect(storeWrapper.offerActionErrors).toBe(beforePruneRef);
      expect(storeWrapper.offerActionErrors['active-id']).toBeDefined();
    });
  });
});
