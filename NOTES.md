# How this was built

## Order of work

1. **Spec before code.** I wrote the design spec (`docs/superpowers/specs/`) with Claude after reading the brief and the data. The spec covers the scope, the five data issues and how to handle each one, the API, and the trend rule. I then turned it into a step-by-step plan for Codex (`docs/superpowers/plans/`).
2. **Codex reviewed the spec before building.** I gave Codex the spec and the plan, and gave it the brief afterwards. I asked it to review them before writing any code. It parsed the raw data and confirmed the five issues and the headline numbers in the spec. It then suggested five changes.
3. **Codex built it from the plan,** and I reviewed each round. You can see the rounds in the commit history: the first build, then filter-response guards and docs, then layout, then startup and HTTP error handling.

## What I skipped from the brief's process

The brief suggests asking Codex to propose its own plan and then pushing back on it. My plan had that as Task 0, but I did not do it. Codex saw my spec before the brief, so it reviewed my plan instead of proposing one. I would rather say that than reconstruct an exchange after the fact.

## What changed because of Codex's review

I accepted all five suggestions. Each one fixed something the spec had wrong or too loose:

- **"Total cost" was misleading.** One cost is negative and one row is excluded, so the total is incomplete. The tile now says *Recorded cost* and has a note under it.
- **"p95" was mislabelled.** The number is an average of daily p95 values, not a p95 over all requests. It is now called *Mean daily p95* everywhere.
- **Rises from zero were never flagged.** The rule was "at least 1.5× the previous value", which can never trigger when the previous value is 0. A meaningful rise from zero now gets flagged.
- **Impossible dates got through.** The API accepted dates like `2026-02-30`. It now checks for real calendar dates.
- **Slow responses could overwrite newer ones.** If you changed filters quickly, an older response could replace a newer one. Only the latest request now renders.

For the zero-baseline, impossible-date and response-ordering fixes, I wrote the test first, watched it fail, then fixed the code.

## Judgement calls

- **`Payments-API` on Oct 19 is excluded, not reassigned.** Its numbers look like web-gateway's (588k requests, 46 ms, $147), and web-gateway has no row that day. Merging it into payments-api by lowercasing the name would double payments-api's traffic, and moving it to web-gateway would be a guess. The issues panel names the gap instead.
- **No search box.** With eight services, the dropdown already does that job.
- **The raw data file is never modified.** All cleaning happens in memory when the server starts.

## How I checked it

- **Separate review.** A second reviewer found no important defects. It raised two minor ones, which are listed under Known limits below.
- **Browser check.** I confirmed these in a browser:
  - the full-data numbers
  - filtering to a single service (ledger)
  - the message shown when the date range is under 14 days
  - the Reset button
  - all five data issues in the issues panel

## Known limits

- Recorded cost leaves out the negative search cost and the excluded row.
- Mean daily p95 is not a true percentile over all requests.
- The 7-day windows don't check that every day has data, so a gap such as web-gateway's Oct 19 can shift a comparison.
- The chart spaces points evenly even when a day is missing.
- If the first page load fails, you have to press Reset or reload.
