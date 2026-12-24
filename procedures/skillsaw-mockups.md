# Design system: before each mock-up

`idea`, `one-pager`, `design-review` and `prd` do this before they draw a screen. A mock-up
uses the design system and the application chrome of the host app. The livery is the brand
of the skillsaw page: do not use it in a mock-up.

1. Run `npx @skillsaw/cli design show`. With exit code 0, go to step 4.
2. Exit code 1: find the values. Read, in this order:
   - **Tokens:** the CSS files with the colour, space and type variables.
   - **Components:** the component catalog: Storybook, a Jig or ui-kit folder, or its docs URL.
   - **Rules:** the design rule files of the repo, for example `.claude/rules/ui-kit*.md`.
   - **Chrome:** the layout component of the app (the header, the navigation, the side bar).
     Write its static markup to one HTML file, with `<!-- skillsaw:content -->` where a screen
     goes, and the classes of the app.
   - **Claude design system:** a claude.ai design system of the team, if the user names one.
3. Give each value and its source in one line. Ask only for a value that is missing or has two
   candidates. Save:
   `npx @skillsaw/cli design set --system "<name>" --tokens <a.css,b.css> --components <path|URL> --rules <a.md> [--fonts-url <URL>] --chrome <file> [--claude <URL>]`.
4. **If `claude` is set and the agent has the Artifact tool:** read that design system again
   (`action: "read"`) before each mock-up. It wins over the files when they differ, and the
   agent tells the user what differs.
5. For each screen, run `npx @skillsaw/cli design mockup <file> --title "<screen>"`. Write the
   screen between the content markers. Use only the components of the catalog and the
   variables of the tokens. Obey each rule file.
6. Run `npx @skillsaw/cli design check <file>…`. After a change of the design system, run
   `npx @skillsaw/cli design refresh <file>…` on the old mock-ups.
