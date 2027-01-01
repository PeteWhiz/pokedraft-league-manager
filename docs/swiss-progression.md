# Swiss progression: integration follow-up

This contribution tests and improves the `generateSwissRound()` engine, including minimum-prior-bye eligibility, minimum unavoidable rematches and match-level audit metadata. It **does not** enable end-to-end Swiss scheduling in the live league workflow.

## Current gap

- `generateSeasonScheduleV2()` accepts `swiss` but falls back to a full round-robin schedule. Production draft completion and the QA timeout route both call that dispatcher.
- `generate_league_schedule` initializes a full season once and refuses to generate more rounds when any already exist. Switching the dispatcher to return only Swiss round one would leave the league unable to progress.
- Existing commissioner-managed schedule authorization and match-reporting/override flows need explicit Swiss lifecycle rules. A caller-supplied pairing payload or a UI button alone cannot provide authoritative pairing integrity.

## Safe next step

1. Generate only seeded Swiss round one at draft completion; preserve existing non-Swiss schedules and align normal/timeout/QA paths.
2. Provide an explicit commissioner/co-commissioner preview and publish action. Require every prior match to be finalized, no pending disputes, and a round count below the configured limit.
3. Generate from authoritative active members and finalized results, using the standings' scoring, game differential and OWP semantics. Enforce deterministic pairing and bye rules at the trusted persistence boundary, not only in the client.
4. Publish transactionally: lock progression, recheck snapshot freshness, expected next round, participant uniqueness/league ownership and bye eligibility; insert with configured best-of; mark the earlier round complete. Reject duplicate/concurrent requests and partial publication.
5. Persist actual prior meeting rounds, unavoidable-rematch reason and bye-count rationale in the audit trail. Expose exceptions to players, preserve user-JWT authorization/privacy, and prevent direct writes from bypassing structural Swiss invariants.
6. Define membership changes and post-publication result corrections without silently recalculating published fixtures. Never replace existing schedules from leagues previously configured as Swiss without an explicit decision.

## Validation before enabling live Swiss

- Unit: seeded first round, standings-dependent later rounds, omissions/duplicates, byes, unavoidable rematches and configured final round.
- Database: unauthorized member, pending/disputed result, stale snapshot, duplicate submission, cross-league participant, invalid bye, tampered audit metadata, direct-write bypass, transactional rollback.
- End-to-end: complete small Swiss season with actual reports/confirmations, next-round creation, unavoidable rematch and controlled post-publication correction; normal and timeout draft completion; regression of existing round-robin flow.

Passing the engine unit suite is not evidence that live Swiss progression is ready.
