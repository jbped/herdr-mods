---
ticket: 51235
type: findings
---
# Export notes

## 2026-11-28 Approach

We stream rows instead of loading a table, because the largest table is 4 GB. The writer flushes every thousand rows.

## Results

- Staging exported in 12 minutes.
- The backup window starts at 02:00.

## Further Notes

The team is happy with the plan.

Cause: the first staging run was slow because the writer flushed after every row.

Risk: the writer holds a table lock while it runs.
