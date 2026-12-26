# Publish: after each build of a page

The knowledge base goes to claude.ai as one artifact: the bundle. The bundle has a viewer, each
page, the Markdown of each page, and the scripts and styles one time. The owner shares the
bundle one time. Each reader who can open it can open each page in it, also a new page. Each
`new` and `build` also rebuilds the knowledge base.

1. Run `npx @skillsaw/cli tree stale`. It prints `tree` when the bundle changed, and each page
   with its own link that changed. When it prints `none`, stop.
2. **If the agent has a tool that publishes an artifact with several files** (for example the
   `Artifact` tool of Claude Code, with its `files` map): run
   `npx @skillsaw/cli publish tree --json`. It writes the bundle to `.skillsaw/publish/tree/`
   and prints:
   - `files`: each file, with its `as` path, its `path` on the disk and `changed`.
   - `remove`: each file of the last publish that the bundle does not have now.
   - `replace`: `true` when `tree.json` has no record of the files of the bundle.
   - `warnings`: each file that claude.ai can refuse for a reader outside the organization.
     Tell the user about each warning.
3. Publish the bundle:
   - **The first time** (`published.tree` of `tree.json` has no link): make one artifact with
     all the files, each file at its `as` path. Declare the `downloads` capability
     (`{"downloads": {}}`), so that **Download .md** works.
   - **When `replace` is `true`:** publish all the files to the link of `published.tree`, with
     the mode `replace`.
   - **Else:** publish to the link of `published.tree` only the files with `changed: true`.
     Remove each path of `remove`. A new page changes approximately 7 files.
4. Run `npx @skillsaw/cli tree publish-record tree --url <link>`. It records the link, the
   digest of each page and the names of the assets.
5. After the first publish, the link is new, and the viewer and the Markdown map do not have it
   yet. Do steps 2 to 4 again: they send the 4 root files.
6. Give the user the link. On the first publish, tell the user to share the artifact in the
   claude.ai menu. A new page needs no new share.

Publish the bundle again after each build. Do not ask the user.

**The doc target.** A repo has one doc target: the place where the team reads the pages. It is
the `target` key of `npx @skillsaw/cli docs show`. The `configure` skill sets it.

| Target | After the steps above |
|--------|-----------------------|
| `claude` (the default) | Nothing more. The team reads the pages on claude.ai. |
| `notion`, `linear` | Do the `publish` skill for each page that changed. Ask no question: the config is the approval. |

In Linear, an idea goes to the description of its project. Each other page of the feature is a
document of that project. The `publish` skill gives the procedure.
| `lumberyard` | Tell the user one time that skillsaw cannot send a page to Lumberyard yet. The pages are on claude.ai. |

The tickets go to the task target: the tracker of `skillsaw-setup.md`.

**The scripts and styles.** With `bundle.assets` set to `cdn` (the default), the bundle loads
the scripts and the styles of skillsaw and Mermaid from jsDelivr, at the version of the CLI.
When you run the CLI from its source and not from a release, add `--assets files`: jsDelivr has
only the files of a release.

**A page alone.** A page in `bundle.exclude` of `tree.json` stays out of the bundle. To give it
to a smaller group, publish it alone. Run `npx @skillsaw/cli publish <key> --json`, and publish
its files as one artifact. Then run `npx @skillsaw/cli tree publish-record <key> --url <link>`.
`tree stale` lists the page when it changes.

**A tool that publishes only one HTML file.** The bundle needs several files, so publish each
page alone. Build a PRD, an ADR or a walkthrough with `--inline`, and publish
`index.inline.html`. Publish `index.html` of another page. Then run `tree publish-record` as
above. An agent that reads the page then reads all the HTML.

**No tool.** Tell the user that the pages are not published. The links use `tracker.pagesUrl`,
or relative paths.

**Linear documents.** Skip this when the doc target is `linear`: the `publish` skill sends the
pages then, and a page must not have two copies in Linear. When `tracker show` has
`"docs": "linear"` and the agent has a Linear tool that saves a document, also publish each page that you made or changed as a Linear
document. The page in the repo stays the source. The document is a copy for the team in Linear.

1. Run `npx @skillsaw/cli publish <key> --to linear --json`. It writes
   `.skillsaw/publish/<key>/linear/` and prints:
   - `title` and `document`: the title and the path of the text (`document.md`).
   - `project`: the Linear project of the page. It comes from the tracker cell of the page, from
     the one-pager of a PRD, or from `docsProject` of the config. When it is `null`, ask the user
     for the project one time.
   - `live`: the link of the interactive page. The callout at the top of the text links it.
   - `uploads`: a picture of each mock-up and each image of the page. With no Playwright in the
     repo, there are no pictures of mock-ups: the text names each mock-up, and `warnings` tells
     why. Tell the user each warning.
   - `existing`: the document of an earlier publish, with its `id`, or `null`.
2. For each item of `uploads`, one at a time: upload the file at `path` with the upload tool of
   Linear (its `contentType` and `size` are in the item), then replace the `placeholder` in the
   text with the URL of the upload. Do not change other text.
3. Save the document with the Linear tool. When `existing` is `null`, make a new document with
   the `title` in the `project`. Else, update the document `existing.id` with the full text.
4. Run `npx @skillsaw/cli tree publish-record <key> --linear <url>` with the URL of the document.
   A link to this page in the next Linear document then opens this document.
5. Give the user the link of the document.

Publish the claude.ai artifact first. Then the callout links the new live page. Do not edit the
document in Linear: the next publish replaces its text.

**Links.** Do not write a link by hand. Run
`npx @skillsaw/cli tracker url <page> --team --part <id>` for the claude.ai link of a page or of
one part, and run it with no `--team` for the public link. The link of a page in the bundle is
the link of the bundle with the page link in its hash, for example
`…#adr-0003-scaled-scroll--decision`. The **Share** button of each page copies the same links.
