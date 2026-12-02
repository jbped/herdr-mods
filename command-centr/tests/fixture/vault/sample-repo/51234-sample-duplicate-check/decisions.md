---
ticket: 51234
type: decisions
---
# 51234 decisions
Draft PRs: sample-api 101, sample-web 102 (merge together). Spec: [[sample-spec]].

| Code | Status | Date | Decision and why | Evidence |
|---|---|---|---|---|
| D1 | settled | 2026-11-02 | Create never changes an existing account. Scope set at kickoff. | [[sample-spec#Implementation Decisions]] |
| D2 | settled | 2026-11-02 | Names compare without case and without outer spaces. | [[sample-spec#Implementation Decisions]] |
| D3 | settled | 2026-11-03 | The check runs on the server, the form only shows its answer. | [[sample-spec#Implementation Decisions]] |
| D4 | settled | 2026-11-03 | A duplicate returns 409 with the field that clashed. | [[sample-findings#Messages]] |
| D5 | settled | 2026-11-04 | Edit runs the same check, skipping the account itself. | [[sample-spec#Implementation Decisions]] |
| D6 | settled | 2026-11-05 | Messages name the field, never the other account. | [[sample-findings#Messages]] |
| D7 | settled | 2026-11-06 | Imports skip the check and log clashes instead. | [[sample-spec#Further Notes]] |
| D8 | settled | 2026-11-08 | One index on the folded name backs the check. | [[sample-spec#Implementation Decisions]] |
| D9 | settled | 2026-11-10 | The web form checks on blur, debounced 300 ms. | [[sample-findings#Observations]] |
| D10 | settled | 2026-11-12 | Both PRs merge together behind no flag. | [[sample-spec#Further Notes]] |
| Q1 | open | 2026-11-20 | Should the check also fold accents, as the search box does? | [[sample-spec#Further Notes]] |
| Q2 | open | 2026-11-21 | Do archived accounts count as duplicates? | [[sample-findings#Observations]] |
| Q3 | open | 2026-11-22 | Should the 409 body list every clashing field or the first? | [[sample-findings#Messages]] |
| Q4 | open | 2026-11-23 | Is a pipe \| allowed in display names, or is it rejected? | [[sample-findings#Messages\|messages]] |
| R1 | open | 2026-11-23 | Old rows with trailing spaces may clash once names are trimmed. | [[sample-findings#Observations]] |
| F1 | settled | 2026-11-23 | Two existing pairs of accounts already clash in staging. | [[sample-findings#Observations]] |
