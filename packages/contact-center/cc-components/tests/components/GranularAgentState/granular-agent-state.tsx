import React from 'react';
import {render, screen, fireEvent, waitFor} from '@testing-library/react';
import '@testing-library/jest-dom';
import {IdleCode} from '@webex/cc-store';
import {mockChannelStates} from '@webex/test-fixtures';
import GranularAgentStateComponent from '../../../src/components/GranularAgentState/granular-agent-state';
import {buildChannelViews} from '../../../src/components/GranularAgentState/granular-agent-state.utils';
import {GranularAgentStateComponentProps} from '../../../src/components/GranularAgentState/granular-agent-state.types';

const idleCodes: IdleCode[] = [
  {id: 'code1', name: 'Tea Break', isSystem: false, isDefault: false},
  {id: 'code2', name: 'Meeting', isSystem: false, isDefault: true},
];

// mockChannelStates: Idle since 1000 ms, idle code changed at 2000 ms.
const now = 1000 + 137_000; // 02:17 total idle, 02:16 on the current idle code

const renderComponent = (overrides: Partial<GranularAgentStateComponentProps> = {}) => {
  const props: GranularAgentStateComponentProps = {
    channels: buildChannelViews(mockChannelStates, idleCodes),
    idleCodes,
    now,
    hasStateChangeError: false,
    isPending: false,
    setAllAvailable: jest.fn(),
    setAllIdle: jest.fn(),
    applyChannelAvailability: jest.fn(),
    ...overrides,
  };
  render(<GranularAgentStateComponent {...props} />);
  return props;
};

const openMenu = () => fireEvent.click(screen.getByTestId('granular-state-pill'));

// mdc web components expose value/disabled as properties, not native input attributes.
const typeSearch = (value: string) => {
  const search = screen.getByTestId('granular-state-search') as HTMLElement & {value: string};
  search.value = value;
  fireEvent.input(search);
};
const isDisabled = (testId: string) => (screen.getByTestId(testId) as HTMLElement & {disabled: boolean}).disabled;

describe('GranularAgentStateComponent', () => {
  describe('pill', () => {
    it('should show the primary channel state with idle code time and total idle time', () => {
      renderComponent();
      expect(screen.getByTestId('granular-state-pill')).toHaveTextContent('Tea Break -');
      expect(screen.getByTestId('granular-state-pill-time')).toHaveTextContent('02:16/02:17');
    });

    it('should show the other channels as avatars after the primary channel', () => {
      renderComponent();
      expect(screen.getByTestId('granular-state-pill-channels')).toBeInTheDocument();
      ['chat', 'email', 'social'].forEach((channel) =>
        expect(screen.getByTestId(`granular-channel-avatar-${channel}`)).toBeInTheDocument()
      );
    });

    it('should mark a multi-channel pill and separate the other channels with a divider', () => {
      renderComponent();
      expect(screen.getByTestId('granular-state-pill')).toHaveClass('multi-channel');
      expect(screen.getByTestId('granular-state-pill-divider')).toBeInTheDocument();
    });

    it('should not mark a single-channel pill or render the divider', () => {
      renderComponent({channels: buildChannelViews({telephony: mockChannelStates.telephony}, idleCodes)});
      expect(screen.getByTestId('granular-state-pill')).not.toHaveClass('multi-channel');
      expect(screen.queryByTestId('granular-state-pill-divider')).not.toBeInTheDocument();
    });

    it('should render the state name and the timer separately and keep a stable title', () => {
      renderComponent();
      expect(screen.getByTestId('granular-state-pill-name')).toHaveTextContent('Tea Break -');
      expect(screen.getByTestId('granular-state-pill-name')).not.toHaveTextContent('02:17');
      expect(screen.getByTestId('granular-state-pill')).toHaveAttribute('title', 'Tea Break');
      expect(screen.getByTestId('granular-state-pill')).toHaveAttribute(
        'aria-label',
        'Voice: Tea Break. State Selector'
      );
    });

    it('should render nothing when there are no channels', () => {
      renderComponent({channels: []});
      expect(screen.queryByTestId('granular-agent-state-container')).not.toBeInTheDocument();
    });

    it('should show the inline error when the last request failed', () => {
      renderComponent({hasStateChangeError: true});
      expect(screen.getByRole('alert')).toHaveTextContent('Unable to change agent state');
    });
  });

  describe('hover preview', () => {
    it('should list every channel with its timers on focus and link the preview to the pill', () => {
      renderComponent();
      fireEvent.focus(screen.getByTestId('granular-state-pill'));
      const preview = screen.getByTestId('granular-state-preview');
      expect(preview).toBeInTheDocument();
      expect(screen.getByTestId('granular-state-pill')).toHaveAttribute('aria-describedby', preview.id);
      fireEvent.blur(screen.getByTestId('granular-state-pill'));
      expect(screen.queryByTestId('granular-state-preview')).not.toBeInTheDocument();
    });

    it('should dismiss the preview on Escape and show it again on a new focus', () => {
      renderComponent();
      const pill = screen.getByTestId('granular-state-pill');
      fireEvent.focus(pill);
      expect(screen.getByTestId('granular-state-preview')).toBeInTheDocument();
      fireEvent.keyDown(screen.getByTestId('granular-agent-state-container'), {key: 'Escape'});
      expect(screen.queryByTestId('granular-state-preview')).not.toBeInTheDocument();
      // A new focus interaction brings the preview back.
      fireEvent.blur(pill);
      fireEvent.focus(pill);
      expect(screen.getByTestId('granular-state-preview')).toBeInTheDocument();
    });

    it('should not reopen the preview when the menu closes while the pill keeps focus', () => {
      renderComponent();
      const pill = screen.getByTestId('granular-state-pill');
      // Focus the pill (preview shows), open the menu, then close it again.
      fireEvent.focus(pill);
      expect(screen.getByTestId('granular-state-preview')).toBeInTheDocument();
      fireEvent.click(pill);
      expect(screen.getByTestId('granular-state-panel')).toBeInTheDocument();
      fireEvent.click(pill);
      // Menu is closed and the pill still has focus, but the preview must stay hidden.
      expect(screen.queryByTestId('granular-state-panel')).not.toBeInTheDocument();
      expect(screen.queryByTestId('granular-state-preview')).not.toBeInTheDocument();
      // A fresh focus interaction still brings the preview back.
      fireEvent.blur(pill);
      fireEvent.focus(pill);
      expect(screen.getByTestId('granular-state-preview')).toBeInTheDocument();
    });

    it('should list every channel with its timers on hover and hide while the menu is open', () => {
      renderComponent();
      fireEvent.mouseEnter(screen.getByTestId('granular-agent-state-container'));
      const voice = screen.getByTestId('granular-state-preview-item-telephony');
      expect(voice).toHaveTextContent('Voice : Tea Break');
      expect(voice).toHaveTextContent('00:02:16');
      expect(voice).toHaveTextContent('Total Idle Duration');
      expect(voice).toHaveTextContent('00:02:17');

      openMenu();
      expect(screen.queryByTestId('granular-state-preview')).not.toBeInTheDocument();
    });

    it('should not show Total Idle Duration when the idle code did not change after going Idle', () => {
      renderComponent({
        channels: buildChannelViews(
          {telephony: {...mockChannelStates.telephony, lastIdleCodeChangeTimestamp: 1000}},
          idleCodes
        ),
      });
      fireEvent.mouseEnter(screen.getByTestId('granular-agent-state-container'));
      const voice = screen.getByTestId('granular-state-preview-item-telephony');
      expect(voice).toHaveTextContent('00:02:17');
      expect(voice).not.toHaveTextContent('Total Idle Duration');
    });

    it('should show "(used/total)" for an engaged digital channel and nothing for an Available one', () => {
      renderComponent({
        channels: buildChannelViews(
          {
            chat: {agentState: 'Available', pendingIdle: false, auxCodeId: '0'},
            email: {agentState: 'Engaged', pendingIdle: false, availableChannelCount: 3, totalChannelCount: 5},
          },
          idleCodes
        ),
      });
      fireEvent.mouseEnter(screen.getByTestId('granular-agent-state-container'));
      expect(screen.getByTestId('granular-state-preview-item-email')).toHaveTextContent('Email : Engaged(2/5)');
      expect(screen.getByTestId('granular-state-capacity-email')).toHaveTextContent('(2/5)');
      expect(screen.queryByTestId('granular-state-capacity-chat')).not.toBeInTheDocument();
    });

    it('should show the real state with "Pending <code>" on the next line for a pending idle channel', () => {
      renderComponent({
        channels: buildChannelViews(
          {
            email: {
              agentState: 'Engaged',
              pendingIdle: true,
              auxCodeId: 'code1',
              availableChannelCount: 3,
              totalChannelCount: 5,
            },
          },
          idleCodes
        ),
      });
      fireEvent.mouseEnter(screen.getByTestId('granular-agent-state-container'));
      const email = screen.getByTestId('granular-state-preview-item-email');
      expect(email).toHaveTextContent('Email : Engaged');
      expect(screen.getByTestId('granular-state-pending-email')).toHaveTextContent('Pending Tea Break');
      expect(screen.queryByTestId('granular-state-capacity-email')).not.toBeInTheDocument();
    });

    it('should show the archive badge instead of a presence for a wrap-up channel', () => {
      renderComponent({
        channels: buildChannelViews({chat: {agentState: 'WrapUp', pendingIdle: false, auxCodeId: ''}}, idleCodes),
      });
      expect(screen.getByTestId('granular-channel-avatar-wrapup-chat')).toBeInTheDocument();
      expect(screen.getByTestId('granular-channel-avatar-chat')).not.toHaveAttribute('presence');
    });
  });

  describe('panel positioning', () => {
    const originalInnerWidth = window.innerWidth;
    const rect = (left: number, right: number): DOMRect =>
      ({
        left,
        right,
        top: 0,
        bottom: 20,
        width: right - left,
        height: 20,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', {configurable: true, value: originalInnerWidth});
      jest.restoreAllMocks();
    });

    it('should right-align the panel when a left-aligned panel would overflow the viewport', () => {
      Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200});
      // Narrow host docked near the right edge (x: 1000..1200); the 22rem panel (~352px) overflows.
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(1000, 1200));
      jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(352);
      renderComponent();
      openMenu();
      expect(screen.getByTestId('granular-state-panel')).toHaveClass('granular-state-panel--right');
    });

    it('should keep the panel left-aligned when it fits within the viewport', () => {
      Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200});
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 200));
      jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(352);
      renderComponent();
      openMenu();
      expect(screen.getByTestId('granular-state-panel')).not.toHaveClass('granular-state-panel--right');
    });

    it('should right-align the preview when it would overflow the viewport', () => {
      Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200});
      // Narrow host docked near the right edge (x: 1000..1200); the 26.25rem preview (420px) overflows.
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(1000, 1200));
      jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(420);
      renderComponent();
      fireEvent.focus(screen.getByTestId('granular-state-pill'));
      expect(screen.getByTestId('granular-state-preview')).toHaveClass('granular-state-preview--right');
    });

    it('should keep the preview in its default position when it fits within the viewport', () => {
      Object.defineProperty(window, 'innerWidth', {configurable: true, value: 1200});
      jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect(0, 200));
      jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(420);
      renderComponent();
      fireEvent.focus(screen.getByTestId('granular-state-pill'));
      expect(screen.getByTestId('granular-state-preview')).not.toHaveClass('granular-state-preview--right');
    });
  });

  describe('menu', () => {
    it('should focus the search field when the menu opens', async () => {
      renderComponent();
      openMenu();
      await waitFor(() => expect(document.activeElement?.getAttribute('data-testid')).toBe('granular-state-search'));
    });

    it('should list idle reasons alphabetically like the desktop, whatever order the SDK returns', () => {
      renderComponent();
      openMenu();
      const names = screen.getAllByTestId(/^granular-state-idle-code-/).map((item) => item.textContent);
      expect(names).toEqual(['Meeting', 'Tea Break']);
    });

    it('should set all channels Available and close the menu', () => {
      const props = renderComponent();
      openMenu();
      fireEvent.click(screen.getByTestId('granular-state-set-available'));
      expect(props.setAllAvailable).toHaveBeenCalled();
      expect(screen.queryByTestId('granular-state-panel')).not.toBeInTheDocument();
    });

    it('should set all channels Idle with the selected reason', () => {
      const props = renderComponent();
      openMenu();
      fireEvent.click(screen.getByTestId('granular-state-idle-code-code2'));
      expect(props.setAllIdle).toHaveBeenCalledWith(idleCodes[1]);
    });

    it('should filter idle codes by search and show "No matches found"', () => {
      renderComponent();
      openMenu();
      typeSearch('meet');
      expect(screen.getByTestId('granular-state-idle-code-code2')).toBeInTheDocument();
      expect(screen.queryByTestId('granular-state-idle-code-code1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('granular-state-set-available')).not.toBeInTheDocument();

      typeSearch('zzz');
      expect(screen.getByText('No matches found')).toBeInTheDocument();
    });

    it('should hide "all channels" options and Manage Channel Availability for a single channel', () => {
      renderComponent({channels: buildChannelViews({telephony: mockChannelStates.telephony}, idleCodes)});
      openMenu();
      expect(screen.getByTestId('granular-state-set-available')).toHaveTextContent('Available');
      expect(screen.queryByText('Set as Available (all channels)')).not.toBeInTheDocument();
      expect(screen.queryByTestId('granular-state-manage-channels')).not.toBeInTheDocument();
    });

    it('should close on Escape and return focus to the pill', async () => {
      renderComponent();
      openMenu();
      await waitFor(() => expect(document.activeElement?.getAttribute('data-testid')).toBe('granular-state-search'));
      fireEvent.keyDown(document, {key: 'Escape'});
      expect(screen.queryByTestId('granular-state-panel')).not.toBeInTheDocument();
      expect(screen.getByTestId('granular-state-pill')).toHaveFocus();
    });

    it('should return focus to the pill after a selection', async () => {
      renderComponent();
      openMenu();
      await waitFor(() => expect(document.activeElement?.getAttribute('data-testid')).toBe('granular-state-search'));
      fireEvent.click(screen.getByTestId('granular-state-set-available'));
      expect(screen.getByTestId('granular-state-pill')).toHaveFocus();
    });

    it('should close on an outside click without moving focus to the pill', async () => {
      renderComponent();
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      openMenu();
      await waitFor(() => expect(document.activeElement?.getAttribute('data-testid')).toBe('granular-state-search'));
      outside.focus();
      fireEvent.mouseDown(outside);
      expect(screen.queryByTestId('granular-state-panel')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(outside);
      outside.remove();
    });

    it('should keep menu actions as buttons and disable them while a request is pending', () => {
      renderComponent({isPending: true});
      openMenu();
      const menu = screen.getByTestId('granular-state-menu');
      expect(menu).not.toHaveAttribute('role', 'menu');
      expect(screen.getByTestId('granular-state-set-available')).toBeDisabled();
      expect(screen.getByTestId('granular-state-set-available')).not.toHaveAttribute('role', 'menuitem');
      expect(screen.getByTestId('granular-state-idle-code-code1')).toBeDisabled();
    });

    it('should close when the window loses focus, like switching to another tab or window', () => {
      renderComponent();
      openMenu();
      fireEvent.blur(window);
      expect(screen.queryByTestId('granular-state-panel')).not.toBeInTheDocument();
    });
  });

  describe('manage channel availability', () => {
    const openManage = () => {
      openMenu();
      fireEvent.click(screen.getByTestId('granular-state-manage-channels'));
    };
    const toggle = (id: string, checked: boolean) =>
      fireEvent.change(screen.getByTestId(`manage-channel-availability-toggle-${id}`), {target: {checked}});

    it('should focus the back button and render no separator between All and the channels', async () => {
      renderComponent();
      openManage();
      await waitFor(() =>
        expect(document.activeElement?.getAttribute('data-testid')).toBe('manage-channel-availability-back')
      );
      expect(screen.getByTestId('manage-channel-availability').querySelector('mdc-divider')).toBeNull();
    });

    it('should let a clicked row take focus so the whole row shows the focus ring', () => {
      renderComponent();
      openManage();
      const row = screen.getByTestId('manage-channel-availability-row-telephony');
      row.focus();
      expect(row).toHaveFocus();
    });

    it('should show one row per channel with its state and keep Apply disabled until a change', () => {
      renderComponent();
      openManage();
      expect(screen.getByTestId('manage-channel-availability-row-telephony')).toHaveTextContent('State : Tea Break');
      expect(screen.getByTestId('manage-channel-availability-row-all')).toHaveTextContent('Available on all channels');
      expect(isDisabled('manage-channel-availability-apply')).toBe(true);
    });

    it('should apply only the changed channels', () => {
      const props = renderComponent();
      openManage();
      toggle('chat', true);
      expect(isDisabled('manage-channel-availability-apply')).toBe(false);
      fireEvent.click(screen.getByTestId('manage-channel-availability-apply'));
      expect(props.applyChannelAvailability).toHaveBeenCalledWith({chat: true});
    });

    it('should submit explicitly toggled channels even when the draft matches the stored state', () => {
      // Stored state can be stale while a prior request is still settling (a channel in transit).
      // Toggling All on then off returns the draft to the stored value, but the explicit "off"
      // intent must still be submitted so the hook can override the outstanding target.
      const props = renderComponent();
      openManage();
      toggle('all', true);
      toggle('all', false);
      expect(isDisabled('manage-channel-availability-apply')).toBe(false);
      fireEvent.click(screen.getByTestId('manage-channel-availability-apply'));
      expect(props.applyChannelAvailability).toHaveBeenCalledWith({
        telephony: false,
        chat: false,
        email: false,
        social: false,
      });
    });

    it('should set every channel with the All toggle', () => {
      const props = renderComponent();
      openManage();
      toggle('all', true);
      fireEvent.click(screen.getByTestId('manage-channel-availability-apply'));
      expect(props.applyChannelAvailability).toHaveBeenCalledWith({
        telephony: true,
        chat: true,
        email: true,
        social: true,
      });
    });

    it('should discard toggles and return to the menu on Cancel', () => {
      const props = renderComponent();
      openManage();
      toggle('chat', true);
      fireEvent.click(screen.getByTestId('manage-channel-availability-cancel'));
      expect(screen.getByTestId('granular-state-menu')).toBeInTheDocument();
      expect(props.applyChannelAvailability).not.toHaveBeenCalled();
    });

    it('should return to the menu on Back', () => {
      renderComponent();
      openManage();
      fireEvent.click(screen.getByTestId('manage-channel-availability-back'));
      expect(screen.getByTestId('granular-state-menu')).toBeInTheDocument();
    });

    it('should keep a toggle the agent changed when another channel availability updates', () => {
      const props: GranularAgentStateComponentProps = {
        channels: buildChannelViews(mockChannelStates, idleCodes),
        idleCodes,
        now,
        hasStateChangeError: false,
        isPending: false,
        setAllAvailable: jest.fn(),
        setAllIdle: jest.fn(),
        applyChannelAvailability: jest.fn(),
      };
      const view = render(<GranularAgentStateComponent {...props} />);
      openManage();
      toggle('chat', true);
      view.rerender(
        <GranularAgentStateComponent
          {...props}
          channels={buildChannelViews(
            {
              ...mockChannelStates,
              telephony: {...mockChannelStates.telephony, agentState: 'Available', auxCodeId: '0'},
            },
            idleCodes
          )}
        />
      );
      expect(isDisabled('manage-channel-availability-apply')).toBe(false);
      fireEvent.click(screen.getByTestId('manage-channel-availability-apply'));
      expect(props.applyChannelAvailability).toHaveBeenCalledWith({chat: true});
    });
  });
});
