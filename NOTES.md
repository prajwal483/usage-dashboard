# Codex notes

The existing design and implementation plan were read before the original brief was supplied. We did not fabricate an independent initial proposal or a human pushback exchange.

The user asked for review first. Codex checked the supplied Downloads JSON against the repository copy (same parsed records), verified the five logged data issues and summary numbers, and proposed improvements. The user then said "start building".

Accepted review changes: label incomplete spend as recorded cost with a nearby note; label averaged daily percentiles accurately; flag meaningful zero-baseline rises; validate actual calendar dates; prevent stale filter responses from replacing newer results. Regression tests for zero baselines, impossible dates, and response ordering failed before the fixes and then passed.

Implementation rulings: worked in the requested clean checkout on codex/usage-dashboard, without a separate worktree. Batched the supplied tests and implementation rather than individual task commits. Task 0 records this actual exchange instead of inventing a blind proposal. Public publication remains unconfigured because there is no remote. The raw data is unchanged.

Known limitations: recorded cost is incomplete, mean daily p95 is not an aggregate percentile, and calendar-window comparisons do not guarantee complete observations. A small static dataset and zero dependencies keep the one-command requirement straightforward.

Final review: a separate reviewer found no remaining important defects. Deferred minor issues: the chart spaces observations evenly across missing dates, and an initial fetch failure requires reload. Browser checks confirmed full-data numbers, ledger filtering, short-range guidance, Reset, and five issue details. Screenshot captured from the browser.
