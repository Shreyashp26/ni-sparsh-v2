# Letting a desktop assistant use Rizzy

Rizzy includes an MCP server, so any MCP-capable desktop assistant can ask Rizzy to do things on your Mac ("open my notes", "set a reminder", "copy this page into a document").

Rizzy must be running (`npm run serve`, or the Rizzy app).

Add it to your assistant's MCP settings, with the real path:
```json
{ "mcpServers": { "rizzy": { "command": "npx", "args": ["tsx", "/path/to/rizzy/src/mcp/server.ts"] } } }
```

**What the connected assistant can and cannot do**
- It can call `rizzy_ask` with a plain sentence, or any single Rizzy tool.
- Harmless things (open an app, search, reminders, screenshots, documents) run straight away.
- Things that change something (typing, key presses, quitting an app, deleting reminders) **wait for you**. You approve by saying "yes" to Rizzy, or in the Rizzy app. The assistant has no way to approve for you: the connector's requests are marked as coming from another program, and that channel cannot say yes.
