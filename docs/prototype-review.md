# Would I use Fieldwork to prototype an enterprise app?

> This review describes the starting revision. For the implemented exercise, see [Try the handover](../README.md#try-the-handover) and [Start with one real task](adapting.md#start-with-one-real-task).

**Yes, for the shared actions and the ability to turn an answer into a saved view. I would change the default experience before putting it in front of a first-time user.** The person who knows payroll is due at 11 should be able to use that knowledge immediately. Today they also have to work out what a level, a workbench, a preview, a topic and a branch mean.

The biggest problem is confidence. Can I point at something? Will the assistant ask before changing it? Did the change happen? I got much better answers to those questions from the developer tools than from the conversation.

The tour has a good reason to talk about MCP and SQLite. The telling test was replacing that content. Even on the new incident page, the most prominent actions included **Duplicate to edit**, **New topic** and **Branch off**. The page looked locked while the records were editable. The assistant suggested building a workbench. None of that helps someone decide who should take a ticket.

I would keep the queue, a visible **Ask** button and two suggestions tied to the current task. On the queue, offer **Which urgent tickets have no owner?** and **What changed since my last visit?** Only offer the latter when that history exists. On a record, switch to **Summarise this incident** and **Draft a handover**. Keep the suggestions available after the first message. Put layout editing, the level indicator and the wire log in a separate builder view.

## The first demo I would build

Start on **Incidents** with four believable tickets. Give the participant a goal. “Payroll needs its file by 11. Find out what happened, get someone working on it and leave the queue ready for the next shift.” Give them no tour.

| Moment | What the person sees or does | What the app should do |
| --- | --- | --- |
| Find the issue | Click **INC001 · Payroll export failed** | Open details beside the queue. Keep the filter, scroll position and work notes visible. Offer **Ask about this incident**. |
| Understand it | “How urgent is this?” | “The first export was missed at 9:30. Payroll needs the file by 11. Nobody owns this yet.” Offer **Show both notes** and **Choose an owner**. |
| Hand it over | “Give this to Jo.” | Show **Assign INC001 to Jo?** with **Unassigned → Jo**, **Assign** and **Cancel**. Keep the record unchanged until confirmation. |
| Check the result | Press **Assign** | Show **Jo now owns INC001** in chat and highlight the same change on the record. Remove it from the unassigned queue. Offer **Open incident** and, where reversible, **Undo**. |
| Keep useful work | “Show me what’s still urgent and unassigned.” | Return the one remaining match, INC003, with the filters visible. **Save this view** creates **Unassigned urgent incidents**. Reopening it tomorrow runs the same filter. |

The interesting moment is when the person closes chat and carries on using something the assistant made. The existing preview and workbench machinery gets surprisingly close. A second example could start from an alert, show the associated device and recent events, and finish with an assigned investigation. Both stories need the same ability to follow a record across views.

## Where the assistant loses a first-time user

### 1. “What does it mean by this?”

On the shipped stack page, selecting a technology changes the detail panel and the context above the message box. On my incident queue, clicking **INC001** left that context at **Triage › Queue**. The incident number is plain text. Opening the edit dialog also leaves the target in local form state. A person can be looking directly at one incident while the assistant has four plausible candidates for “this.”

Make record selection part of the reusable table. Show **Asking about INC001 · Payroll export failed** above the composer with **Change** and **Clear**. Pass the same dataset, record ID and active filters to the turn. Validate the record on the server. If two records fit, offer two named choices. If the person changes selection during the answer, keep the proposal tied to the original incident.

The agent also needs a way to read related notes without moving the person's page. The four shipped level-one tools read the current console, automations and conversations. There is no general lookup for an arbitrary record or its related data. Add narrow read tools for searching, opening details and reading notes. Return record references the UI can turn into **Show note** buttons. The model currently gets a whole page from `read_console` and is explicitly told to avoid links.

See [the stack renderer](../agent-web/src/catalog/Stack.tsx), [the generic table](../agent-web/src/catalog/Records.tsx), [turn context](../src/agent_core/agent.py) and [the core tools](../src/agent_core/tools.py).

### 2. “Will it do something just because I asked?”

The header says **Agent driven, human supervised** at level two. In my run the agent assigned an incident immediately. Supervision meant I could watch. The only approval built into the workspace is for switching on an agent-authored automation. Meanwhile a read-only agent cannot even show a results card. `render_inline` has a read-only hint but is reserved for level three, alongside permanent workbench deletion.

Separate three decisions in the product.

- **Looking something up** can include showing results and evidence in chat. Leave the main page in place unless the person asks to navigate.
- **Changing a record** should produce a proposal with the target and exact change. Let the person confirm it in place. Reuse the existing typed action, check the record again and invalidate a stale proposal. Enforce this on the server so the model cannot skip the review.
- **Organising work** can start with a person choosing **Save this view**. Scheduling future work deserves its own explicit choice with frequency, destination and a way to stop it.

Keep the levels for developers. Give the person a short, accurate promise near the composer. Once confirmation exists, it can say **I can look things up and draft updates. You approve changes.** Until then, say **I can change records when you ask.** A promise in copy or a prompt alone does not change what a tool can do.

See [level enforcement](../src/agent_core/levels.py), [preview registration](../src/agent_core/tools.py) and [automation approval](../src/agent_core/workspace.py).

### 3. “It says Retry. Did Jo get the ticket?”

I assigned INC003 to Sam by hand. Then I asked the agent to assign INC001 to Jo and deliberately interrupted the reply after the tool succeeded. The row showed Jo. The green banner still celebrated my earlier change to Sam. The chat offered **Retry** and told me to check recent activity. The bottom strip said **in process** even after the turn ended. That label describes where code runs, but reads like a progress indicator.

![The table shows Jo on INC001, the previous banner names Sam, and the interrupted message offers Retry.](prototype-review/interrupted-assignment.png)

The app does two valuable things here. It preserves the request and avoids automatic replay. Finish the job by connecting the request to its outcome. Record the operation ID, target, actor, before and after values and outcome with the change. Render that result independently of the model's final sentence. Replace the earlier banner when a later change arrives.

| Known outcome | What the user should see | Primary action |
| --- | --- | --- |
| Saved, then reply interrupted | “Jo now owns INC001. I couldn’t finish my explanation.” | **View incident** |
| Rejected because someone else changed it | “Sam already took INC001. Your change wasn’t applied.” | **Review latest** |
| Outcome unknown | “I lost the connection while assigning INC001.” | **Check assignment** |
| Failed before any write | “Nothing changed. You can try again.” | **Try again** |

During a turn, replace **Working…** with meaningful progress when available, such as **Reading two work notes**. Keep raw calls, JSON, revisions, timing and polls in an optional developer view. Show an ordinary user the result of the operation. Closing chat should never be mistaken for cancelling work.

See [turn recovery](../agent-web/src/useThread.ts), [the retry prompt](../agent-web/src/FailedPrompt.tsx), [the wire display](../agent-web/src/WireLog.tsx) and [the activity transaction](../src/agent_core/workspace.py).

### 4. “Where did our conversation go?”

After two turns I opened **Conversations**. It said **No conversations yet** alongside the conversation I had just had. The directory deliberately excludes Ongoing. **New topic** then told me context had reset. The new thread had fresh message history, but I verified that the agent still received both previous assignments as recent workspace activity.

![The empty Conversations directory next to the populated Ongoing conversation in the incident prototype.](prototype-review/conversations.png)

Put the current chat first in **History**. Offer one **New chat** action. Keep **Make a copy** in a menu for people who need a fork. Explain the boundary once with **This starts a new chat. I can still see the current page and recent changes.** Show the relevant record on each proposed change so the user can see when an old conversation is about something else.

There is also a real gap in the agent's memory. During a delayed reply I clicked the Web filter. The next turn knew the current filter, yet the activity instructions said nothing had happened. [Turn context](../src/agent_core/agent.py) captures activity at the start and [record_turn](../src/agent_core/conversations.py) marks the revision at completion as seen. Advance the cursor only through activity actually supplied to the model. Flag gaps when the 50-entry history rolls over.

### 5. “I didn’t say that.”

Two features put words in the user's mouth. Clicking **Automate a check** immediately sent a first-person request specifying a table, a five-minute interval and a task. With automatic replies enabled, a manual assignment generated **You** followed by “Review my latest action and briefly explain the result. Leave the view unchanged.” The person opted into a feature. They never typed that message.

Use short, visible questions for suggestions that send immediately. For anything more involved, put the draft in the composer or open a short form. Prefer **Explain this change** beside the result. If automatic explanations are enabled, label them **Automatic explanation** and give those turns read-only tools. I verified that an automatic explanation at level two was offered the assignment tool.

The automation itself stayed off as intended. In my scripted run the reply directed me to Automations, where the first tab explains the design. The approval button lives under **Try It**. Show the proposed schedule and **Review check** directly in the conversation. The app already knows how to render the definition and how to enforce a person's decision.

See [suggestions](../src/agent_core/domain/starters.py), [automatic messages](../agent-web/src/useConsole.ts), [the transcript](../agent-web/src/lib/conversation.ts) and [automation controls](../agent-web/src/catalog/Automations.tsx).

### 6. “Am I saving what I see?”

The introduction advertises a **live preview**. On the shipped Live Forms page, I changed a row to **Explored**. The chat card still said **Try next**. Pressing **Duplicate & add** copied the whole workbench and appended another instance of the same table to the page. Both page tables then said **Explored**. There were three representations of one row on screen.

Give chat results a time and a **Refresh** action. If the result is already on the page, offer **Show on page**. Otherwise offer **Save this view** with a suggested name and explain that it will show matching records each time it opens. Reserve **Save a snapshot** for a feature that really stores the original rows. Keep page copying and block placement under **More**.

See [the introduction](../agent-web/src/Conversation.tsx), [preview controls](../agent-web/src/PreviewCard.tsx) and [copying a workbench](../agent-web/src/useWorkbenchEditor.ts).

## What I would hand the next developer

**Preserve the shared action path.** I changed six Python domain files in a temporary copy to supply pages, tables, sources, tools, suggested requests and empty automation defaults. The existing React client gave me navigation, a working assignment dialog, an agent that could call the same action, attribution, a preview and a saved workbench that survived reload. That is the strongest reason to start here. A developer can also build the manual workflow with no model and exercise the real agent loop with a scripted model.

**Give the agent a smaller job.** In the level-three incident demo, the model received 20 tools. One was about incidents. The other 19 managed the console or read its state. The [core prompt](../src/agent_core/agent.py) explains permanent deletion, branching and scheduling even when those tools are unavailable. Build instructions from the active capabilities. In triage, lead with how to find an incident, cite a note, distinguish a question from an instruction, and ask for clarification. Offer layout tools when someone chooses to build a view.

**Ship a small second example that works all the way through.** Give the incident example a reset command, seeded records and notes, a scripted happy path and a switch to interrupt the reply after a save. Make the following changes in order.

1. **One incident, several views.** [Records](../src/agent_core/domain/datasets.py) holds strings in rows. [The edit helper](../src/agent_core/forms.py) copies a table by dataset name. I modelled “Unassigned P1” as a second static report. After both assignments, a newly requested preview still showed both as unassigned. That was a consequence of my fixture design, separate from an older chat card staying fixed. Store incidents once by ID. Derive the queue, counts, selected details, notes and saved filters from those records. Start with local filtering and sorting. Persist the filter definition with the view.
2. **One record, several actions.** I bound Assign and Change status to Incidents. MCP listed both. Only Change status appeared because [form discovery](../agent-web/src/lib/operations.ts) keeps the last form per dataset. Return a list, show the primary action and put the rest in a menu. Share the same definitions with the agent's proposed changes. Add a simple owner picker and a work-note field before building more generic widgets.
3. **A clean application shell.** The incident example's **Summary** showed 14 technologies. [Projection](../src/agent_core/surface.py) always includes the stack, [the gallery](../agent-web/src/catalog/BlockGallery.tsx) lists every renderer and [the empty editor](../agent-web/src/WorkbenchControls.tsx) still suggests a Python stack table. Let each example declare its available blocks, default page, suggestions and enabled actions. Keep the validated catalog. Hide authoring controls and Wire during ordinary use. When the assistant is off, collapse its empty pane.
4. **Separate framework tests from tour content.** Running just [the level tests](../tests/test_levels.py) and [parity tests](../tests/test_parity.py) against my replacement subject produced six failures out of eight. They expect the tour's tool table, ladder and stack actions. Keep those checks with the tour. Run generic invariants and a small set of subject-provided action examples for both subjects. Prove the same saved outcome through a click and through a scripted conversation.

The existing parity test gives a scripted model the exact tool and arguments. Add a separate evaluation for decisions. Give a model the same records and three requests. “Who could take this?” should produce advice with no write. “Give this to Jo” with no selection should produce a question. With INC001 selected it should produce one proposal for INC001. Check the calls and stored state even if the reply sounds perfect.

### If the prototype needs live data

Stick with local fixtures until live data is essential to the demo. I found three pitfalls in the [adaptation recipes](adapting.md).

- Two polls and a manual Refresh returned **Resolved** while the row and form still showed **Open**. [The client](../agent-web/src/useWorkspace.ts) discards results when its workspace and automation versions and model flags match. Track source freshness separately and check the source record version on save. A forced read failure after a successful write also made the form report failure because [the snapshot is built after commit](../src/agent_core/console.py). Return a durable outcome even when a view cannot refresh.
- Opening a different page in a second tab moved the first tab and dismissed an unfinished form. [Navigation is shared](../src/agent_core/workspace.py). Give each tab a separate view by default. Share the saved work and use the initiating tab's context for the agent.
- A harmless untagged tool on a mounted test server appeared in both the level-one and unattended agent tool lists. [The level filter](../src/agent_core/levels.py) hides known higher tags. Require an explicit allowed tag before exposing a mounted tool to either agent. Keep the example self-contained.

## How I would decide whether it works

Give the payroll task to five people unfamiliar with Fieldwork, one at a time. Keep the developer view closed. Ask them to predict what will happen before they press Assign. Interrupt one reply after the save. Then ask who owns the ticket, whether they should retry, how to find the conversation and what their saved view will show after another incident arrives.

My proposed bar is four of five finishing without coaching, everyone recognising whether the assignment happened, and zero accidental repeats. Record the first point where each person hesitates. A scripted run can prove tool behaviour. Only people can tell us whether the interface gives them confidence.

**Scope.** I reviewed revision `a63af01`, ran the shipped UI and temporary incident examples in desktop Chromium, and inspected MCP results and the instructions and tools sent to a Pydantic AI `FunctionModel`. The screenshots use synthetic data. The model's choices and replies were scripted. I did not test a live provider, a vendor system or actual participants. This is an evaluation of the prototype experience. The proposed workflow and success criteria are recommendations.
