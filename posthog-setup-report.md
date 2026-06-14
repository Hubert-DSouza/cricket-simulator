<wizard-report>
# PostHog post-wizard report

The wizard has completed a deep integration of the Cricket Simulator server with PostHog analytics. The `posthog-node` SDK was installed in `server/` and initialized in `server/server.js` using environment variables for the API key and host. Seven events are now captured across the key moments of a game session — from room creation through the match lifecycle to rematches. Error tracking via `captureException` is wired to Node's `uncaughtException` handler, and the PostHog client is flushed gracefully on `SIGINT`/`SIGTERM`. Each connecting socket is identified as a distinct user session via `posthog.identify()`.

| Event | Description | File |
|---|---|---|
| `room_created` | A desktop host created a new game room | server/server.js |
| `room_joined_desktop` | A desktop guest joined an existing room | server/server.js |
| `mobile_controller_connected` | A mobile controller connected to a room | server/server.js |
| `duel_initialized` | Match settings configured (match length, seed set) | server/server.js |
| `duel_started` | Both players marked ready and the match began | server/server.js |
| `ball_outcome` | A delivery was bowled and the outcome recorded (runs, wicket) | server/server.js |
| `rematch_requested` | A player requested a rematch after a completed game | server/server.js |

## Next steps

We've built some insights and a dashboard for you to keep an eye on user behavior, based on the events we just instrumented:

- [Analytics basics (wizard) — Dashboard](https://us.posthog.com/project/469955/dashboard/1711084)
- [Rooms Created Over Time](https://us.posthog.com/project/469955/insights/FoAaN54K)
- [Matches Started (Duel Started)](https://us.posthog.com/project/469955/insights/F7xo3pMI)
- [Mobile Controllers Connected](https://us.posthog.com/project/469955/insights/3ayObNrm)
- [Room Creation to Match Start Funnel](https://us.posthog.com/project/469955/insights/XHe6LqWe)
- [Rematches Requested](https://us.posthog.com/project/469955/insights/0fydEfuO)

### Agent skill

We've left an agent skill folder in your project. You can use this context for further agent development when using Claude Code. This will help ensure the model provides the most up-to-date approaches for integrating PostHog.

</wizard-report>
