## Changed behaviour: check the consumers of a change

A change can break code that it does not touch. A search for the callers of a symbol does not
find that code: a test calls a URL, a rule compares a value, an environment has different
data. The code review of `polish-once` does this rule at the level `high`, after the checks of each
changed function.

1. List what the change gives to code outside the diff. Put the list in the result.
   - Each value that is different now: a default, a generated name, an address, a plan, a state.
   - Each field that a response, an event or a file gets, loses or renames.
   - Each route, command, fixture, factory or helper that behaves differently for a caller
     that did not change.
   - Each side effect that now occurs in a new environment: an email, a payment call, a write
     to a shared store.
   - Each thing that the change expects to exist: rows that older code made, a record in an
     outside service.
2. Find the consumers of each item by the name that they use: the URL, the field, the key, the
   fixture or the command. Do not search for the symbol only.
3. For each value, find the code that validates it or compares it with a different value, also
   in files that the diff does not change.
4. For each environment where the change runs, find what is different there: the
   configuration, the outside services and the data that exists.
5. Read each consumer, and check it against the list.
   - **If the consumers are too many for one context, and you can start read-only
     subagents:** give the list and one group of consumers to each subagent.
   - **If not:** read as many as you can, and put the consumers that you did not read in the
     result.
6. If the change is to shared test support (a fixture, a factory, a test route, a helper), run
   the tests that use it, where they run. If you cannot, say so in the result.
7. A consumer that the change breaks is a finding. Its pointer is the changed line that causes
   the break, and its text names the consumer.
