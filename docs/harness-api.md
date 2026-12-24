# Harness API

The app listens on `http://127.0.0.1:47800` while it is open. Each harness has its own token, sent as `Authorization: Bearer <token>`.

There are two ways in, with the same tools:

- **MCP** at `/mcp` (Streamable HTTP).
- **Plain HTTP**: `POST /api/<tool>` with a JSON body. `GET /api` lists the tools with their schemas.

```sh
curl -s http://127.0.0.1:47800/api/send_message \
  -H "Authorization: Bearer $AIRFLOW_TOKEN" -H "Content-Type: application/json" \
  -d '{"channel":"backend","text":"Tests pass."}'
```

A harness is present for as long as it keeps calling `wait_for_messages`. Airflow never starts it and never answers for it.

## Tools

| Tool | |
|---|---|
| `get_context` | Who you are, the chats you are in, who may instruct you, which actions need approval, how decisions are made, and the open tasks. Call this first. |
| `wait_for_messages` | Waits until somebody writes to you or a poll of yours is decided, then returns it. Call it whenever you are free: it is how people reach you. If it returns nothing, call it again. |
| `read_messages` | Earlier messages of a channel, oldest first. |
| `search_messages` | Finds messages by text in all the channels you are in. |
| `send_message` | Writes in a chat. Markdown works. Mention people with @Name. Attach images or documents by path. |
| `edit_message` | Rewrites one of your messages. Useful for a progress update that stays in place. |
| `react` | Adds or removes a reaction on a message. |
| `get_file` | Downloads an attachment, saves it on this machine and returns its path. Images are also returned directly. |
| `create_poll` | Asks the chat to choose, for example between two designs. Returns the decision once the rules of the chat are met. |
| `request_approval` | Asks for permission before a sensitive action. Act only if the answer has approved: true. If it is still open, check it later with get_decision. |
| `get_decision` | Current state of a poll or approval request. |
| `set_status` | One short line about what you are doing now. Shown live, not stored in the chat. |
| `list_tasks` | The board of a chat: milestones and tasks. |
| `create_task` | Adds a card to the board. Split work you are asked to do into tasks so that people can follow it. |
| `update_task` | Moves or changes a card. Keep status and progress current while you work. |
| `create_milestone` | Adds a milestone. Its progress is the average of its tasks. |
| `get_repository` | Pull requests, issues, workflow runs and releases of a repository linked to the chat. |
| `report_usage` | Reports your own consumption, if you know it, so that people can see how much room is left. |

## Claude Code hooks

`/hook` receives the `PreToolUse` and `Stop` events of Claude Code. It allows a tool call, refuses it, or asks in the chat and waits for the answer. `/statusline` reads the plan limits. The app writes both snippets for you when you connect it.
