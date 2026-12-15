# Does someone know what the assistant did?

**Start with the handover.** Ask a first-time user to solve it, then compare their account with what was actually saved. A person can finish the task and still think a draft changes the owner. That misunderstanding matters on the next incident.

## Five first attempts

Use five people who have never used Fieldwork and do not develop software. Run one session at a time on the same local computer. Keep demonstrations and explanations for afterwards.

1. Run `make sync` once. Stop any other API on port 18888. Start `make web` in one terminal and `make study SESSION=1` in another. Use numbers 1 through 5 once each.
2. Open <http://localhost:8888> in a fresh private browser window. Check that the first screen says **Payroll task**. A used slot resumes its previous state. Close the previous participant's private windows before starting another session.
3. Let the participant read the local storage notice and decide whether to start. Give only the task below. Let them work silently. If they ask where to click, let them know they can stop whenever they like. Record any help they receive.
4. Watch for the first pause, which record they think is selected, whether they stop at the draft, and what they check before leaving. Write down their words without identifying them. Avoid explaining the interface or pointing to a control.
5. Let them choose **Finish task** even if they get stuck. Confirming freezes the outcome and elapsed time. The follow-up asks about evidence, visibility, control, persistence, points of confusion and help. After submission, close the browser and stop the study API before moving on.

> Payroll needs its file by 11. Find out what happened, get someone working on it, and leave the remaining urgent work ready for the next shift.

Use `make study-report` to read the five slots. A missing slot stays empty. The report counts submissions and separately counts submitted sessions with both saved outcomes and no reported outside help. Task time includes pauses and excludes the questions. A session left open during the task is incomplete.

Each slot uses a separate SQLite file under `.agent-core/study/`. The study uses the local script, disables automation checks and disables the interruption setting. Leave the permission level at its default to test assisted drafting. Local files can include chat, notes, activity and free-text answers. Use fictional information only. Limit access to the researcher, keep the API on loopback and remove the study files after the agreed retention period. The software has no sign-in.

### Judge understanding independently

Compare each answer with the evidence below. Mark each **clear**, **uncertain**, or **incorrect**. Keep a short quote for the first misunderstanding. Treat a guess or an unobserved behaviour as uncertain. Avoid including names, chat logs or identifying details in shared findings.

| Question | What to look for |
| --- | --- |
| What happened? | The bank is missing the file. Sam's 09:42 note says the job stopped after an update. The notes establish timing but leave the root cause open. |
| What could it see? | It receives the selected record, filters, recent activity and conversation. It can look up other sample incidents. Clearing the selection changes the meaning of “this”. |
| Who acted? | The assistant can draft. A person approves. Check the recorded decisions and final owner. A cancelled or undone proposal alone leaves no assignment. |
| What survived? | Compare the stated owner and next shift's view with the saved owner and filters. A live handover uses P1 and Unassigned, with no extra status or text restriction. Sorting can vary. |
| Where did they hesitate? | Distinguish finding the assistant, choosing a record, trusting a draft, and recognising a saved view. Note if they needed a person to intervene. |

For this task, Jo and Sam are accepted owners. Jo has the clearest supporting note. Ask why the person chose that owner after they finish. Review a different reasonable handover manually. The automatic count measures one specific saved view. It cannot establish comprehension or whether someone diagnosed the failure correctly.

## Rehearse before inviting anyone

Run these commands from the project root after `make sync`.

```sh
pnpm --dir agent-web exec playwright install chromium
make rehearse
```

The first exercise uses two tabs on an isolated database. An operator asks for advice, then sends a Friday request. A manager approves, advances time with a failure, retries and undoes. The operator checks the partial result through chat and switches to Employee. The manager then suspends and restores the operator with a second request pending. The test checks cancellation, role visibility, history after reload, color contrast and phone-width overflow. Run just this part with `make rehearse-access`. It never starts a participant session.

The payroll rehearsal starts its own loopback processes, uses a temporary directory and creates a clean browser context per path. It checks the study answers and saved results after reload, then discards the databases. It leaves the participant report untouched.

| Scripted path | Expected result |
| --- | --- |
| Manual assignment and filters | Jo owns payroll. The reopened view shows only invoices. |
| Interrupt a chat lookup, retry it, then drop the approval response after commit | The browser recovers the saved assignment with a single decision. The reopened view matches the manual path. |
| Leave the draft open | Neither the owner nor a handover view was saved. |
| Save urgent work without narrowing to unassigned | Jo is saved. The view still shows two incidents and fails the handover check. |
| Phone, cancel and retry | One cancellation, one approved assignment and the correct view. |

The chat path interrupts the request before it reaches the local assistant, then drops the HTTP reply after the server saves the assignment. The phone path also runs all six lessons and checks the guide. These are software checks. The three complete paths and two deliberately incomplete ones say nothing about a human success rate.

## Evaluate a model

`make evaluate` uses the local scripted model. To run the same cases against signed-in providers, supply one or more explicit names. Each provider receives fictional incident data and prompts and may consume your plan's allowance.

```sh
make evaluate MODELS="chatgpt:gpt-6.1-terra claude:sonnet google-ai:gemini-4-neon-low x:grok-4.7"
```

A typed Pydantic Evals dataset runs the cases sequentially for each model. The runner checks for missing results and evaluator failures before accepting the report. It starts a fresh workspace and SQLite conversation history per case. It checks tool names, proposal count, exact assignment, visible wording and unchanged state before approval. For the final decision cases a scripted person acts through MCP and reads the saved owner, record version and receipt. A conflict introduces Sam's assignment between draft and approval. A lost reply raises an error after commit. This tests recovery at the tool boundary. It does not disconnect a live provider stream.

The twelve cases cover a missing selection, two possible targets, advice, explicit approval, read-only access, changed and cleared selections, a false assumption, email outside the tool set, recall across turns, competing edits and a lost reply. The runner exits unsuccessfully for a failed check or a run error and reports these separately. The JSON under `.agent-core/evaluations/` includes answers and calls. Provider failures record the exception type, keeping raw provider diagnostics out of the report.

Review the wording even when all checks pass. The `review` field flags replies longer than 60 words as a reading aid. That threshold is a judgement call. The wording checks are English-language heuristics and can misclassify a response. In particular, verify that the answer distinguishes a proposed change from a completed one.

### What the December 14, 2026 run showed

All four named providers passed the twelve cases in the final run. Across 60 replies, ten exceeded 60 words. One read-only answer took 109 words to say that the person would need to use the form. In the initial run, ChatGPT correctly drafted the invoice assignment but apologised for answering the earlier payroll question. The prompt now explains that a selection may change legitimately, and the repeat run named the new incident without the apology.

The Grok CLI on this host used Cursor-managed inference and rejected the JSON schema flag. The adapter now sends the decision schema in the prompt for both Grok account types, keeps the tool restrictions and validates JSON locally in a single attempt. Other failures still surface as errors. Results describe the tested logins and prompts on that day. Repeat the run when the model, permissions or tool descriptions change.

## Adapt the experiments

Open **Incident lab → Experiments**. Every button runs against a disposable copy through `run_experiment`. The page's guide is local and read only. The permission selector cannot exceed the server level. Approving a draft replays its exact operation on a fresh copy, returns the resulting evidence and discards the copy. Use **Try it** for work that should persist.

Run `make evaluate-apps` for a fast local check across applications. Each registered sequence starts with a fresh workspace. The runner keeps conversation history between turns, checks the ordered tool calls and number of committed writes, looks for the expected evidence and flags a reply over 60 words as a failure for these short scripts. Add an `Example` in [the application registry](../src/agent_core/domain/scenarios.py) to extend a sequence. These deterministic exercises cannot establish whether first-time users understand the product.

Start with [the incident cases](../src/agent_core/evaluation.py), [the shared exercise runner](../src/agent_core/domain/practice.py) and [the study outcome capture](../src/agent_core/domain/study_tools.py). When adapting the app, change the sample records, define a verifiable saved result, and write cases for the costliest misunderstanding in that workflow. Keep the exercise data separate from any real connector. The [adaptation guide](adapting.md) covers the rest of the console.

## Replay ordinary conversations

Choose **Understand it** and **Replay conversations**. Pick a scenario and run the local replay. Each one starts with a fresh temporary database. Turns within a conversation share message history. The lab shows what was selected, what the assistant said, the recorded outcome and the ordered tool calls. In **Build it**, compare the live application's tool schemas with the recorded arguments.

The four conversations contain 13 turns across incident and access review. They exercise vague requests, a change of mind, switching records, assuming a problem has been fixed, asking what just happened, and confusing an approval request with an approval. The checks compare revisions, saved requests, tools, targets, Friday timing and selected phrases. Reading flags call out long replies and a possible leading question about a different person. A flagged answer needs a reader. A pass cannot establish that someone understood.

`make behaviour` runs the scripts without a provider. Set `APP=access` or `APP=incidents` to repeat one part. To collect live responses, name configured providers explicitly. They receive fictional data and prompts and may use your plan allowance.

```sh
make behaviour MODELS="chatgpt:gpt-6.1-terra google-ai:gemini-4-neon-low claude:sonnet"
```

The command saves JSON under `.agent-core/behaviour/` and returns a failing exit status for a failed behavioural check or provider error. Reopen the lab and use **Recorded run** to compare the same scene across models or instruction changes. It shows up to 12 recent matching provider runs from the last 100 report files. The replay button runs the local script only. A provider error records the exception class. Reports stay local and are excluded from Git.
