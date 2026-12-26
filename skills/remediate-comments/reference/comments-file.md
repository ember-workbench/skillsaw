# The comments file

In case (b), the review is not on GitHub. The user writes the review comments into one JSON
file, or exports them from the host of the review. `npx @skillsaw/cli remediate threads
--from-file <file>` reads it and prints the same queue as for a GitHub pull request.

| Field      | Contents                                                              |
| ---------- | --------------------------------------------------------------------- |
| `author`   | Optional. The author of the change. A thread whose last reply is from the author has an answer, and is not in the queue. |
| `comments` | A list. One entry for each thread or comment.                         |

| Comment field | Contents                                                                              |
| ------------- | ------------------------------------------------------------------------------------- |
| `id`          | A string or a number. Each id is in the file one time. The reply record names it in `thread`. |
| `author`      | The name of the reviewer.                                                             |
| `body`        | The text of the comment.                                                              |
| `path`, `line` | Optional. The file and the line of the comment. With no `path`, the comment is about the full change. |
| `bot`         | Optional. `true` for the comment of a tool.                                           |
| `resolved`    | Optional. `true`: the thread is closed, and is not in the queue.                      |
| `outdated`    | Optional. `true`: a later commit changed the code of the comment.                     |
| `replies`     | Optional. The later comments of the thread, in order: `[{ "author", "body" }]`.       |

```json
{
  "author": "ana",
  "comments": [
    {
      "id": "1",
      "author": "sam",
      "path": "src/jobs/retry.ts",
      "line": 42,
      "body": "Set the count to zero after a success."
    },
    {
      "id": "2",
      "author": "lint",
      "bot": true,
      "path": "src/jobs/queue.ts",
      "line": 12,
      "body": "The import has no use."
    },
    {
      "id": "3",
      "author": "kim",
      "body": "Does this change the job API?",
      "replies": [{ "author": "ana", "body": "No. Only `Retry` reads the count." }]
    }
  ]
}
```

The command refuses a file that is not in this format, and says which field is wrong.

When the reviewer answers a reply, add the answer to `replies` of its comment, or write a
new file for the next round. Each round reads the file again.
