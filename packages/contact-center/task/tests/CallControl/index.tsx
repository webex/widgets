import React from 'react';
import {render} from '@testing-library/react';
import * as helper from '../../src/helper';
import {CallControl} from '../../src';
import store from '@webex/cc-store';
import {createEnabledMainTaskUIControls, mockTask} from '@webex/test-fixtures';
import {TARGET_TYPE} from '../../src/task.types';
import '@testing-library/jest-dom';

const onHoldResumeCb = jest.fn();
const onEndCb = jest.fn();
const onWrapUpCb = jest.fn();
const onRecordingToggleCb = jest.fn();

describe('CallControl Component', () => {
  it.each(['recovering', 'stationLoginRequired', 'unavailable'] as const)(
    'pauses call controls and their hooks while recovery is %s',
    (status) => {
      const hook = jest.spyOn(helper, 'useCallControl');
      store.store.regionRecoveryState = {status, reason: 'region-switch'};
      const {container} = render(<CallControl />);
      expect(container).toBeEmptyDOMElement();
      expect(hook).not.toHaveBeenCalled();
      store.store.regionRecoveryState = undefined;
    }
  );
  beforeEach(() => {
    jest.clearAllMocks();
    // Suppress console.error for error boundary tests
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders CallControlPresentational with correct props', () => {
    const useCallControlSpy = jest.spyOn(helper, 'useCallControl').mockReturnValue({
      currentTask: mockTask,
      endCall: jest.fn(),
      toggleHold: jest.fn(),
      toggleRecording: jest.fn(),
      wrapupCall: jest.fn(),
      isRecording: false,
      setIsRecording: jest.fn(),
      buddyAgents: [],
      loadBuddyAgents: jest.fn(),
      loadingBuddyAgents: false,
      transferCall: jest.fn(),
      consultCall: jest.fn(),
      endConsultCall: jest.fn(),
      consultTransfer: jest.fn(),
      consultAgentName: 'Consult Agent',
      setConsultAgentName: jest.fn(),
      holdTime: 0,
      startTimestamp: 0,
      lastTargetType: TARGET_TYPE.AGENT,
      setLastTargetType: jest.fn(),
      controls: createEnabledMainTaskUIControls(),
      isHeld: false,
      conferenceEnabled: true,
      switchToMainCall: jest.fn(),
      switchToConsult: jest.fn(),
      secondsUntilAutoWrapup: 0,
      cancelAutoWrapup: jest.fn(),
      toggleMute: jest.fn(),
      sendDtmf: jest.fn(),
      isMuted: false,
      consultConference: jest.fn(),
      exitConference: jest.fn(),
      conferenceParticipants: [],
      conferenceParticipantDropRoster: null,
      pendingParticipantDropId: null,
      participantDropAnnouncement: null,
      participantDropConfirmationTarget: null,
      participantDropConfirmationDisabled: true,
      requestParticipantDrop: jest.fn(),
      confirmParticipantDrop: jest.fn(),
      cancelParticipantDropConfirmation: jest.fn(),
      getAddressBookEntries: jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}}),
      getEntryPoints: jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}}),
      getQueuesFetcher: jest.fn().mockResolvedValue({data: [], meta: {page: 0, totalPages: 0}}),
      stateTimerLabel: null,
      stateTimerTimestamp: 0,
      consultTimerLabel: 'Consulting',
      consultTimerTimestamp: 0,
      isCampaignCall: false,
      telephonyToast: null,
      dismissTelephonyToast: jest.fn(),
    });

    render(
      <CallControl
        onHoldResume={onHoldResumeCb}
        onEnd={onEndCb}
        onWrapUp={onWrapUpCb}
        onRecordingToggle={onRecordingToggleCb}
      />
    );

    // Assert that the useCallControl hook is called with the correct arguments
    expect(useCallControlSpy).toHaveBeenCalledWith({
      currentTask: null,
      onHoldResume: onHoldResumeCb,
      conferenceEnabled: undefined,
      onEnd: onEndCb,
      onWrapUp: onWrapUpCb,
      onRecordingToggle: onRecordingToggleCb,
      logger: store.logger,
      isMuted: false,
      onToggleMute: undefined,
      agentId: store.agentId,
      enableWxBetterTogether: false,
      widgetName: 'CallControl',
    });
  });

  describe('ErrorBoundary Tests', () => {
    it('should render empty fragment when ErrorBoundary catches an error', () => {
      const mockOnErrorCallback = jest.fn();
      store.onErrorCallback = mockOnErrorCallback;

      // Mock the useCallControl to throw an error
      jest.spyOn(helper, 'useCallControl').mockImplementation(() => {
        throw new Error('Test error in useCallControl');
      });

      const {container} = render(
        <CallControl
          onHoldResume={onHoldResumeCb}
          onEnd={onEndCb}
          onWrapUp={onWrapUpCb}
          onRecordingToggle={onRecordingToggleCb}
        />
      );

      // The fallback should render an empty fragment (no content)
      expect(container.firstChild).toBeNull();
      expect(mockOnErrorCallback).toHaveBeenCalledWith('CallControl', Error('Test error in useCallControl'));
    });

    it('should not throw when onErrorCallback is not set', () => {
      store.onErrorCallback = undefined;

      // Mock the useCallControl to throw an error
      jest.spyOn(helper, 'useCallControl').mockImplementation(() => {
        throw new Error('Test error in useCallControl');
      });

      const {container} = render(<CallControl onHoldResume={onHoldResumeCb} onEnd={onEndCb} onWrapUp={onWrapUpCb} />);

      // The fallback should still render an empty fragment
      expect(container.firstChild).toBeNull();
    });
  });
});
