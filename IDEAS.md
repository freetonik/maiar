# Maiar experiments

Keep the engineer focused on the software. Use the canvas to connect decisions, changes, and evidence across sessions.

## 1. Executable history

Open a terminal or run the application at an implementation node’s revision. Run today’s tests against yesterday’s code. Select three alternatives and run the same tests and benchmarks on each. Compare correctness, performance, and complexity side by side.

## 2. Context as a programmable pipeline

Connect several inputs to a node that transforms them. Summarize branches into a decision, extract constraints, request an independent critique, compress a session, or filter a diff to public API changes. Reuse the result in later prompts and keep links to its sources.

## 3. Living requirements

Write a property the implementation must maintain. Connect it to an implementation branch and check it again after relevant changes. Show its current status, the evidence, and the change that last broke it.

For a feed reader, try these requirements.

- Random post selection must complete within 100 ms.
- The reader must work without JavaScript.
- Database migrations must preserve existing feeds.

## 4. Speculative execution

Let drafts depend on unfinished work. Design the API, then implement the backend and client in parallel. Wait for both before running integration tests and requesting review. Assign agents, models, and approval points in advance. Isolate independent changes in worktrees.

## 5. Time travel with consequences

Edit an earlier prompt and highlight downstream results that may be stale. Regenerate selected results and keep the original timeline for comparison.

## 6. Agent disagreement

Give two agents the same problem independently. Ask a third to identify differences that affect behavior or engineering tradeoffs. Present each unresolved decision with the evidence for both positions.

## 7. Code archaeology

Select a function in the editor and trace it back to the prompts, requirements, decisions, and rejected alternatives that shaped it.

## 8. Attention budget

Collect the decisions that need human judgment across running tasks. Let routine progress stay on the canvas until the engineer asks for it.

## 9. Ambient agents

Attach a standing instruction to a subsystem. For example, watch for unnecessary database queries. Add a node only when there is a specific finding to inspect.

## 10. Merge knowledge without merging code

Extract a lesson from a rejected implementation and send it to the successful branch. Keep a link to the experiment and leave its code behind.

## 11. Negative context

Mark an approach to avoid and explain why. For example, a rejected solution required a database migration. Pass that constraint to future agents.

## 12. The canvas as a pull request

Share a curated part of the graph. Let reviewers inspect the code, trace decisions, compare alternatives, and branch from any point.

## Direction

Start with the history of conversations. Connect it to code, decisions, and requirements. Then let engineers coordinate execution on the same canvas. Executable history and speculative execution work together because each task needs a known starting revision.
