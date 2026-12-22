# Webex Contact Center Widgets: Multi-region Recovery Beta

Contact Center Widgets reflect the SDK's regional recovery state, pause agent controls while recovery runs, and show Agent Desktop's recovery overlay through the existing Station Login widget using Momentum components. When the SDK needs station sign-in, agents use the same station-login form they already know.

## Beta build and prerequisites

Use the widgets beta build supplied for this feature with a Contact Center organization enabled for multi-region resiliency. This implementation uses published `@webex/contact-center@3.13.1-next.27`; the React sample uses matching `webex@3.13.1-next.27`. The widget package version for this feature must be assigned before this guide is published.

Keep your existing authentication and widgets initialization. The shared store subscribes before SDK registration, so widget consumers do not need another SDK listener or a separate recovery client.

```tsx
import {StationLogin, UserState, CallControl, store} from '@webex/cc-widgets';

await store.init({
  access_token: accessToken,
  webexConfig: {
    cc: {allowAutomatedRelogin: true}, // SDK default
  },
});

// Keep Station Login mounted so it can also display recovery progress.
function AgentWidgets() {
  return (
    <>
      <StationLogin profileMode={false} onCCSignOut={signOutOfApplication} />
      <UserState onStateChange={onStateChange} onVoiceReconnect={onVoiceReconnect} />
      <CallControl />
    </>
  );
}
```

`accessToken`, `signOutOfApplication`, `onStateChange`, and `onVoiceReconnect` come from your existing host setup. The widgets do not acquire replacement credentials. Setting `allowAutomatedRelogin` to `false` leaves station sign-in to the agent after recovery.

## What the agent sees

| SDK status | Widgets behavior |
| --- | --- |
| `recovering` | Station Login shows Agent Desktop's full-screen translucent overlay with a centered Momentum spinner and the same recovery messages. Task, call, user-state, digital-channel, and AI Assistant controls pause. |
| `ready` | Station Login resumes its normal view and task controls return using the latest store state. User State also waits while an SDK automatic Available action is pending. |
| `stationLoginRequired` | Station Login explains that the connection is restored and displays its existing station form. Other station controls stay paused until the SDK reports `ready`. |
| `unavailable` | Station Login removes the full-screen overlay, shows an inline error, and offers **Retry connection** for a terminal connection failure. An authentication failure directs the agent back to application sign-in; **Sign Out** uses the existing `onCCSignOut` callback when provided. |

The recovery overlay uses Momentum Dialog, Spinner, and Text components, with no close button while automatic recovery runs. It covers the viewport and inherits the host's Momentum theme, using the same Dialog pattern as the widgets' existing E911 prompt.

While paused, the affected widget internals are unmounted so their background effects stop. The store remains subscribed to SDK events and receives current station and replacement Task data. Controls remount after the appropriate readiness status. The SDK owns connection retries, discovery, station restoration, browser calling, and its conditional automatic Available request.

Station acceptance and browser-voice readiness are separate. Browser voice may continue reconnecting after `ready`; the usual voice controls and User State warning still apply. Active interactions and audio may be interrupted by failover or failback.

The existing React widgets and Web Components share this behavior. No custom-element names or attributes change. For example, keep `widget-cc-station-login` mounted when using Web Components so its status messages remain visible. Use the host application's sign-in controls when it owns authentication outside the widgets.

## Custom host controls

The store exposes the complete SDK snapshot as `store.regionRecoveryState`, and `store.isRecoveryBlocking` is true while its status is not `ready`. Before the first recovery snapshot, it is false and existing startup behavior applies.

Custom React controls should observe the store:

```tsx
import {observer} from 'mobx-react-lite';
import {store} from '@webex/cc-widgets';

const HostLogoutButton = observer(({onLogout}: {onLogout: () => void}) => (
  <button disabled={store.isRecoveryBlocking} onClick={onLogout}>
    Log out of station
  </button>
));
```

Pause custom task/station background requests while `isRecoveryBlocking` is true. If you provide a custom agent-state selector, also pause it while `store.regionRecoveryState?.autoAvailable` is `waitingForVoice` or `requesting`. Continue using the usual station and voice readiness rules after those actions settle.

For a custom recovery display, read `store.regionRecoveryState` reactively and replace the displayed snapshot on every update. Optional fields such as `retryAfterMs`, `operation`, and `scope` can disappear in the next snapshot. They are informational; the host does not need a retry timer.

If you omit Station Login entirely, the host must provide recovery progress, the manual station-login path, and terminal retry/sign-in controls. The shared store remains the SDK integration point.

## Recovery and cleanup

- Keep the SDK registered while automatic recovery is active. Do not reload the page or add another `register()`/`stationLogin()` retry loop.
- Let normal SDK task-removal and hydration events update the store. Use the current Tasks rather than saved Task instances from before the switch.
- Confirmed station logout and primary multi-login clear the recovery display. Replacing the SDK instance removes the old recovery listener before attaching the new one.
- A manually selected **Retry connection** uses the existing `store.registerCC()` method once. A terminal authentication failure needs the host's authentication flow.

## Beta checks

Check the four statuses above, automatic Available pending/completed states, a manual station login after `stationLoginRequired`, explicit retry after `unavailable`, and ordinary login/logout. Verify the same behavior in React and Web Component hosts.

Actual organization and regional failover/failback require service-side test triggers. Verify voice, subsequent interactions, optional realtime features, and any host-specific background requests in those drills. Local simulated events and unit tests do not establish cross-region routing or live call continuity.

For SDK-only applications, see [Web SDK Multi-region Recovery Beta](Webex_Contact_Center_SDK_Multi_Region_Recovery_Beta.md).
