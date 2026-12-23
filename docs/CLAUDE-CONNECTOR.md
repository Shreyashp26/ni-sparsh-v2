# Letting Claude use Rizzy

Rizzy includes an MCP server, so Claude Desktop or Claude Code can ask Rizzy to do things on your Mac ("open my notes", "set a reminder", "copy this page into a document").

Rizzy must be running (`npm run serve`, or the Rizzy app).

**Claude Desktop:** add this to `claude_desktop_config.json` (Settings, Developer, Edit Config), with the real path:
```json
{ "mcpServers": { "rizzy": { "command": "npx", "args": ["tsx", "/path/to/rizzy/src/mcp/server.ts"] } } }
```
**Claude Code:** `claude mcp add rizzy -- npx tsx /path/to/rizzy/src/mcp/server.ts`

**What Claude can and cannot do**
- It can call `rizzy_ask` with a plain sentence, or any single Rizzy tool.
- Harmless things (open an app, search, reminders, screenshots, documents) run straight away.
- Things that change something (typing, key presses, quitting an app, deleting reminders) **wait for you**. You approve by saying "yes" to Rizzy, or in the Rizzy app. Claude has no way to approve for you: the connector's requests are marked as coming from another program, and that channel cannot say yes.
