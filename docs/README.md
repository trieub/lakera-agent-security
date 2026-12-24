# Documentation

If you're new to the project, read the [project README](../README.md) and
[Architecture](ARCHITECTURE.md) first. Then open the document for your task:

| Document | Use it to |
|---|---|
| [Architecture](ARCHITECTURE.md) | Understand the components, the main flows, and the limitations |
| [Deployment](DEPLOYMENT.md) | Install, configure, and upgrade the stack |
| [Operations](OPERATIONS.md) | Monitor, back up, reset, and troubleshoot the stack |
| [Security](SECURITY.md) | Review the controls and prepare for production |
| [POC workbench](POC.md) | Run an evaluation and interpret the results |
| [API reference](API.md) | Look up endpoints, fields, and errors |
| [Coding standards](CODING_STANDARDS.md) | Check what a change must meet |
| [Architecture decisions](adr/README.md) | Learn why the system is built this way |

## Write documentation

Follow the
[Google developer documentation style guide](https://developers.google.com/style)
and the
[Google Markdown style guide](https://google.github.io/styleguide/docguide/style.html).
The following rules matter most in this repository.

### Content

- Describe the current code. Replace outdated text instead of adding to it.
  History belongs in the [changelog](../CHANGELOG.md).
- State each fact in one place, and link to it from other places.
- Change the documentation in the same commit as the code.
- Record a decision that is expensive to reverse as an
  [architecture decision record](adr/README.md).

### Language

- Address the reader as "you". Use active voice, present tense, and American
  spelling.
- State the condition or the location before the action: "In the Console, click
  **Save**."
- Use the exact label of a button or field, in bold. Use code font for commands,
  paths, settings, and values.
- Define an abbreviation where you first use it.

### Format

- Write headings in sentence case, without numbers. Start the heading of a task
  with a verb.
- Use a numbered list for steps, a bulleted list for other items, and a table
  only for short facts that have several attributes.
- Wrap text at 80 characters. Headings, tables, links, and code can be longer.

> **Caution:** The Markdown files in `backend/data/` are application data, not
> documentation. If you edit them, you change the assistant's answers and the
> test results. Each fact in them must match the rest of `backend/data/`.
