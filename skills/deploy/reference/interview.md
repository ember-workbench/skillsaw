# Interview: deploy

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One target is a small task: 0 to 3 gaps, and one question for each item that a person answers.

## Sources to read first

- `npx @skillsaw/cli deploy show`, and `deploy show <target>` for each target.
- The merged pull requests since the last deploy of the target, and their `rung:*` labels.
- The one-pager of the release, if the change has one.
- The release checklist file of the target, if `checklistFile` names one.

## Question bank

The option that you recommend is first.

### The deploy checklist

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which target do you deploy? | **The target that you found** (recommended): each target with a change since its last deploy, with the count of files. **Each target with a change**: one at a time, in the order of `deploy.targets`. **Another target**: the user names it. | **Required.** | The target of each command. |
| Which rung does the release have? | **The rung of the labels** (recommended): the highest `rung:*` label of the pull requests since the last deploy. No label is Feature. **Another rung**: the owner gives it, with a reason. | **Required.** | `--rung`, and the items that only a rung needs. |
| The checklist asks: (the `ask` of the item). What is its state? | **Done**: give the proof in one line. **Not done**. **Does not apply**: give the reason. | The item has a `run` command, or its `when` skips it. | `--answer <id>=done\|no\|na`. |
| A blocking item is not done: (name it). What do you do? | **Stop the deploy** (recommended): the verdict is Not ready. **Accept the risk**: only the owner, with a reason that the report keeps. | Each blocking item is done. | `--accept <id> --reason`. |

### The deploy of the code

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Do you approve these steps on (target) at (commit)? | **Yes** (recommended): list each step with its command, and the migrations first. **No**: stop. | **Required.** Ask it before the first step. | `--yes` of `deploy run`. |
| The step asks: (the `ask` of the step). Is it done? | **Done**: the step passed. **Not done**: the deploy stops. | The step has a `run` command, or its `when` skips it. | `--answer <id>=done\|no`. |
| A step failed: (name it). What do you do? | **Stop and tell the owner** (recommended): give the output of the step. **Run the rollback of the one-pager**: only the owner. | Each step passed. | The next action. The command never runs a failed step again. |

## Record

This skill makes no page. The report of each command, with `--json`, is the record. Give each
answer, each accepted item and each assumption, with its source, to the user.
