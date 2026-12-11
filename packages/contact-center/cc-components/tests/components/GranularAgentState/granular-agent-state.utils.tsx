import {ChannelStates, IdleCode} from '@webex/cc-store';
import {mockChannelStates} from '@webex/test-fixtures';
import {mockLoginChannelStates} from '../../../../test-fixtures/src/fixtures';
import {
  buildChannelViews,
  formatDuration,
  getChannelCapacity,
  getChannelsToChange,
  getElapsedSeconds,
  getLastSetIdleCode,
  getSelectableIdleCodes,
  shouldShowCapacity,
} from '../../../src/components/GranularAgentState/granular-agent-state.utils';

const idleCodes: IdleCode[] = [
  {id: '0', name: 'Available', isSystem: true, isDefault: false},
  {id: 'code1', name: 'Tea Break', isSystem: false, isDefault: false},
  {id: 'code2', name: 'Meeting', isSystem: false, isDefault: true},
  {id: 'rona', name: 'RONA', isSystem: true, isDefault: false},
];

describe('GranularAgentState utils', () => {
  describe('buildChannelViews', () => {
    it('should order channels Voice, Chat, Email, Social and skip missing channels', () => {
      const views = buildChannelViews(
        {social: mockChannelStates.social, telephony: mockChannelStates.telephony},
        idleCodes
      );
      expect(views.map((view) => view.channelType)).toEqual(['telephony', 'social']);
      expect(views.map((view) => view.label)).toEqual(['Voice', 'Social']);
    });

    it('should show the idle code name, away presence and the idle code timer for an Idle channel', () => {
      const [voice] = buildChannelViews({telephony: mockChannelStates.telephony}, idleCodes);
      expect(voice).toMatchObject({
        displayState: 'Tea Break',
        isAvailable: false,
        presence: 'away',
        hasIdleCodeTimer: true,
      });
    });

    it('should not show the idle code timer when the idle code did not change after going Idle', () => {
      const [voice] = buildChannelViews(
        {telephony: {...mockChannelStates.telephony, lastIdleCodeChangeTimestamp: 1000}},
        idleCodes
      );
      expect(voice.hasIdleCodeTimer).toBe(false);
    });

    it('should not show the idle code timer when both timestamps are less than a second apart', () => {
      const [voice] = buildChannelViews(
        {telephony: {...mockChannelStates.telephony, stateChangeTimestamp: 1000, lastIdleCodeChangeTimestamp: 1012}},
        idleCodes
      );
      expect(voice.hasIdleCodeTimer).toBe(false);
    });

    it('should fall back to the login timestamp when a fresh login channel has none', () => {
      const [voice] = buildChannelViews(mockLoginChannelStates, idleCodes, 5_000);
      expect(voice.stateChangeTimestamp).toBe(5_000);
      expect(getElapsedSeconds(8_000, voice.stateChangeTimestamp)).toBe(3);
      expect(buildChannelViews(mockLoginChannelStates, idleCodes)[0].stateChangeTimestamp).toBeUndefined();
    });

    it('should show Available with active presence', () => {
      const [chat] = buildChannelViews(
        {chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'}},
        idleCodes
      );
      expect(chat).toMatchObject({displayState: 'Available', isAvailable: true, presence: 'active'});
    });

    it('should keep the real state, add "Pending <code>" and treat a pending idle channel as not available', () => {
      const [chat] = buildChannelViews(
        {chat: {agentState: 'Engaged', pendingIdle: true, auxCodeId: 'code2'}},
        idleCodes
      );
      expect(chat).toMatchObject({
        displayState: 'Engaged',
        pendingIdleLabel: 'Pending Meeting',
        isAvailable: false,
        presence: 'busy',
      });
    });

    it.each([
      ['WrapUp', undefined, 'wrapup'],
      ['Engaged', undefined, 'busy'],
      ['EngagedOther', undefined, 'busy'],
      ['Reserved', undefined, 'busy'],
      ['Idle', 'rona', 'dnd'],
      ['Idle', 'code1', 'away'],
      ['Unknown', undefined, 'away'],
    ])(
      'should map agent state %s with idle code %s to %s presence like the desktop',
      (agentState, auxCodeId, presence) => {
        const [voice] = buildChannelViews({telephony: {agentState, pendingIdle: false, auxCodeId}}, idleCodes);
        expect(voice.presence).toBe(presence);
      }
    );

    it('should fall back to "Idle" when the idle code is unknown', () => {
      const [voice] = buildChannelViews(
        {telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'x'}},
        idleCodes
      );
      expect(voice.displayState).toBe('Idle');
    });
  });

  describe('getChannelCapacity', () => {
    it.each([
      ['routed slots only', {availableChannelCount: 3, totalChannelCount: 5}, {used: 2, total: 5}],
      [
        'routed and manually assigned slots',
        {
          availableChannelCount: 3,
          totalChannelCount: 5,
          manuallyAssignedChannelCount: 1,
          totalManuallyAssignedChannelCount: 2,
        },
        {used: 3, total: 7},
      ],
      ['no counts', {}, {used: 0, total: 0}],
    ])('should count used and total slots with %s like the desktop', (_, counts, expected) => {
      expect(getChannelCapacity({agentState: 'Engaged', pendingIdle: false, ...counts})).toEqual(expected);
    });
  });

  describe('shouldShowCapacity', () => {
    it.each([
      ['email', 'Engaged', false, true],
      ['chat', 'Reserved', false, true],
      ['social', 'WrapUp', false, true],
      ['email', 'EngagedOther', false, true],
      ['telephony', 'Engaged', false, false],
      ['email', 'Idle', false, false],
      ['email', 'Available', false, false],
      ['email', 'Engaged', true, false],
    ] as const)(
      'should decide for a %s channel in %s with pendingIdle %s that capacity is shown: %s',
      (channelType, agentState, pendingIdle, shown) => {
        expect(shouldShowCapacity(channelType, {agentState, pendingIdle})).toBe(shown);
      }
    );

    it('should put "(used/total)" in the channel view only when the capacity is shown', () => {
      const views = buildChannelViews(
        {
          telephony: {agentState: 'Engaged', pendingIdle: false, availableChannelCount: 0, totalChannelCount: 1},
          email: {agentState: 'Engaged', pendingIdle: false, availableChannelCount: 3, totalChannelCount: 5},
        },
        idleCodes
      );
      expect(views.map((view) => view.capacity)).toEqual([undefined, '(2/5)']);
    });
  });

  describe('getChannelsToChange', () => {
    const states: ChannelStates = {
      telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
      chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
      email: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code2'},
    };

    it('should return only channels that are not Available for an Available request', () => {
      expect(getChannelsToChange(states, ['telephony', 'chat', 'email'], 'Available', '0')).toEqual([
        'telephony',
        'email',
      ]);
    });

    it('should include an Engaged channel in an Available request, matching desktop', () => {
      expect(
        getChannelsToChange(
          {telephony: {agentState: 'Engaged', pendingIdle: false, auxCodeId: '0'}},
          ['telephony'],
          'Available',
          '0'
        )
      ).toEqual(['telephony']);
    });

    it('should return only channels not already Idle on the same code for an Idle request', () => {
      expect(getChannelsToChange(states, ['telephony', 'chat', 'email'], 'Idle', 'code1')).toEqual(['chat', 'email']);
    });

    it('should include a pending idle channel for an Idle request', () => {
      expect(
        getChannelsToChange(
          {chat: {agentState: 'Idle', pendingIdle: true, auxCodeId: 'code1'}},
          ['chat'],
          'Idle',
          'code1'
        )
      ).toEqual(['chat']);
    });
  });

  describe('getSelectableIdleCodes', () => {
    it('should exclude Available and system idle codes', () => {
      expect(getSelectableIdleCodes(idleCodes).map((code) => code.id)).toEqual(['code1', 'code2']);
    });
  });

  describe('getLastSetIdleCode', () => {
    it('should use the later channel in display order when idle codes have no timestamps', () => {
      const states: ChannelStates = {
        telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1'},
        chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code2'},
      };
      expect(getLastSetIdleCode(states, idleCodes)?.id).toBe('code2');
    });

    it('should use the idle code with the latest change timestamp, not display order', () => {
      const states: ChannelStates = {
        telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code2', lastIdleCodeChangeTimestamp: 9000},
        chat: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'code1', stateChangeTimestamp: 2000},
      };
      expect(getLastSetIdleCode(states, idleCodes)?.id).toBe('code2');
    });

    it('should skip system codes and fall back to the default idle code', () => {
      const states: ChannelStates = {telephony: {agentState: 'Idle', pendingIdle: false, auxCodeId: 'rona'}};
      expect(getLastSetIdleCode(states, idleCodes)?.id).toBe('code2');
    });

    it('should fall back to the first selectable code when there is no default', () => {
      expect(
        getLastSetIdleCode(
          {},
          idleCodes.map((code) => ({...code, isDefault: false}))
        )?.id
      ).toBe('code1');
    });
  });

  describe('timers', () => {
    it('should return whole elapsed seconds and never a negative value', () => {
      expect(getElapsedSeconds(10_500, 1_000)).toBe(9);
      expect(getElapsedSeconds(1_000, 5_000)).toBe(0);
      expect(getElapsedSeconds(1_000, undefined)).toBe(0);
    });

    it('should format durations as hh:mm:ss', () => {
      expect(formatDuration(46)).toBe('00:00:46');
      expect(formatDuration(3723)).toBe('01:02:03');
    });
  });
});
