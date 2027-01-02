## Property tests: a rule that is true for each input

An example test checks the inputs that you thought of. A property test states a rule, and a library
makes many inputs and looks for one that breaks it. Write property tests next to example tests.
They do not replace them.

### 1. Find the rule

Use a property test for new or changed logic that has one of these rules:

| The code | The rule |
|----------|----------|
| A parser and a writer, an encoder and a decoder | The value comes back after a round trip. |
| A score, a limit, a price | The result stays in its range. A larger input never gives a better score. |
| A sort, a merge, a list of ranges | Each item is there one time, and the order is correct. |
| A change that can run two times | The second run changes nothing. |
| A fast version of slow code | The two give the same result. |
| A state machine | No sequence of events reaches a state that is not permitted. |
| A reader of text from outside | Each text gives a result or the documented error. |

Do not write one for a layout, for code that only calls a different service, or when you can name
only one or two examples. Say so in the hand-off when a criterion looks like a rule and gets no
property test.

### 2. Find the library

Use the library that the repo has. With none, name the library of this table and install it only
when the user agrees. With no agreement, write example tests for the edges of the rule.

| Language | Library |
|----------|---------|
| TypeScript, JavaScript | `fast-check` |
| Python | `hypothesis` |
| Ruby | `pbt` |
| Go | `pgregory.net/rapid` |
| Rust | `proptest` |
| C# | `CsCheck` or `FsCheck` |
| Kotlin | `io.kotest:kotest-property` |
| Solidity | The fuzz tests and the invariant tests of `forge` |
| Java | None by default. From version 1.10, `jqwik` has a clause against use by AI. Ask the user first. |

### 3. Write the test

1. Put the rule in the name of the test: "a larger value never has a better score".
2. Make the inputs directly. A filter that refuses most inputs makes a weak and slow test.
3. Include the edges: empty, zero, negative, the limit, a quote, a character that is not ASCII.
4. Do not calculate the expected value with the formula of the product. State what must be true.
5. Test the public function. Use no network, no clock and no database in the property.
6. In fast-check 5 and later, `fc.assert` gives a promise. Write `await fc.assert(…)`. With no
   `await`, the runner shows a failed property as a passed test.
7. Most libraries make 100 inputs. That can miss a defect that needs a rare input, and the test then
   fails only some of the time. When the inputs have many forms, such as trees or sequences of
   events, use 1000 or more, if the test stays below some seconds.

### 4. Prove the test

Break the product in one place that the rule covers, and run the test. It must fail. Then remove
the break. In a test-first cycle, the red step is this proof.

### 5. When a property fails

1. Read the smallest input that the library prints. Decide if the code or the rule is wrong.
2. Add that input as an example test, so that each run checks it.
3. Correct the code. Do not make the inputs narrower to get a pass, unless the contract of the
   function refuses that input.
4. Keep the seed in the report of the failure. The same seed gives the same inputs again.
