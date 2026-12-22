# Webex Contact Center Web SDK: Multi-region Recovery Beta

Keep your agent application informed while the SDK reconnects after a regional failover or failback. The SDK restores its connections and station automatically when possible; your application shows progress and pauses agent actions until recovery completes.

## Before you start

Use a Contact Center organization enabled for multi-region resiliency and an SDK build that includes the recovery API. The public API in this guide is verified against `@webex/contact-center@3.13.1-next.27`.

```sh
npm install @webex/contact-center@3.13.1-next.27
```

Continue using your existing authentication, registration, and station-login setup. There is no client-side flag that enables multi-region entitlement. `allowAutomatedRelogin` defaults to `true`; setting it to `false` leaves station sign-in to your application.

## Listen before registering

Subscribe to `REGION_RECOVERY_EVENTS.STATE_CHANGE` before calling `register()`. Its event name is `region:stateChange`, and its payload is `RegionRecoveryState`.

```javascript
import {REGION_RECOVERY_EVENTS} from '@webex/contact-center';

// webex is your existing authenticated SDK instance.
// renderRecovery updates your application's loading, error, and control state.
/** @param {import('@webex/contact-center').RegionRecoveryState} state */
const onRecovery = (state) => {
  renderRecovery(state);
};

webex.cc.on(REGION_RECOVERY_EVENTS.STATE_CHANGE, onRecovery);
await webex.cc.register();
```

Each event is a complete snapshot. Replace the previous snapshot; do not merge it. For example, a later event that omits `retryAfterMs` clears the previously displayed retry delay.

TypeScript consumers can import the payload type and derive individual field types:

```typescript
import type {RegionRecoveryState} from '@webex/contact-center';
type RecoveryStatus = RegionRecoveryState['status'];
```

## Respond to the recovery status

| Status | What your application does |
| --- | --- |
| `recovering` | Show reconnecting progress. Pause station, agent-state, task, and call actions, including background requests for those actions. Let the SDK complete recovery. |
| `ready` | Resume task actions using the latest SDK Task objects and the usual voice-readiness checks. The backend has accepted the station. |
| `stationLoginRequired` | Show your existing station sign-in form and call `stationLogin()` with the agent's chosen settings. Keep other station actions paused until `ready`. |
| `unavailable` | End the loading display and show an actionable error. For `reason: 'authentication-failed'`, use your application's sign-in flow. For other terminal failures, offer an explicit fresh `register()` attempt. |

Await registration and deregistration before starting another lifecycle operation. Your application is expected to wait during recovery. Do not start a parallel reconnect, registration loop, or station-login loop.

Requests already sent may still complete or time out. Read the latest station and Task state before retrying an action; automatically repeating a call control can duplicate an action the backend already received.

## Station readiness and browser voice

`ready` confirms station acceptance. It does not guarantee that browser audio is ready or that an existing call continued uninterrupted. Keep using the SDK's browser-voice readiness event and normal Task controls for voice actions.

The optional `autoAvailable` field reports an SDK-owned attempt to restore Available when the restored state qualifies:

| Value | Agent-state controls |
| --- | --- |
| `waitingForVoice`, `requesting` | Keep manual agent-state changes paused. The SDK is waiting for voice or completing its state request. |
| `succeeded`, `failed`, `cancelled`, or omitted | Resume the usual agent-state controls, subject to station and voice readiness. |

Do not call `setAgentState()` to duplicate that automatic action. When it fails or is cancelled, the agent can use the normal state selector after recovery.

## Common scenarios

| Scenario | SDK behavior | Application responsibility |
| --- | --- | --- |
| Temporary socket loss | Reconnects and restores an eligible signed-in session. | Reflect connection/recovery events and wait for the station outcome. |
| Organization failover or failback | Discovers the serving services, connects, and attempts station restoration. | Show progress until `ready` or an action-required status. |
| Region failover or failback | Reconnects to the serving region and attempts station restoration. | Use the same status handling; no regional URL management is needed. |
| A recognized region-mismatch `409` from subscribe | Corrects SDK routing and retries through the existing recovery flow. | Keep waiting; do not call subscribe or refresh service discovery yourself. |
| Automatic station restoration is disabled or cannot complete | Reports `stationLoginRequired`. | Use the existing station-login flow. |
| Recovery ends in authentication failure | Reports `unavailable` with `authentication-failed`. | Obtain a valid authenticated session through the application's sign-in flow. |

The SDK does not reload the consumer page. Its existing task events remove retired Tasks and provide replacement Tasks. Use those events instead of retaining old Task instances across a switch.

## Teardown and custom controls

Remove the exact listener when tearing down the SDK integration:

```javascript
await webex.cc.deregister();
webex.cc.off(REGION_RECOVERY_EVENTS.STATE_CHANGE, onRecovery);
```

Clear the application's recovery display after confirmed station logout, when replacing the SDK instance, and when the primary session moves to another login. Make progress and action-required messages accessible through a status region, and keep the existing sign-in flow keyboard accessible.

## Beta verification

Validate normal registration, station login, browser reload, temporary disconnection, and terminal authentication handling in your environment. Coordinate actual organization and regional failover/failback triggers with the service team. Check station restoration, subsequent calls, browser voice, and optional realtime features separately. A simulated recovery event verifies UI behavior; it does not verify backend routing or live call continuity.
