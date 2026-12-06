# Claude Code + Tool Guard: a mail bot that cannot send on its own

You give Claude Code a mail connector and a rule in its prompt or `CLAUDE.md`: "never send a mail without asking
me". That rule is read by the model. A mail in the inbox can argue the other way, and some day one will.

Here the rule lives in the gateway instead. Claude Code talks to the gateway, the gateway talks to the mail server.
`send_email` waits for a person, `delete_email` is refused, and the model is told why, whatever it was convinced of.

```
Claude Code  ──>  tool-guard gateway (mail.json)  ──>  mail MCP server
                   send_email   → held for a person
                   delete_*     → refused
                   anything else → passes
```

The mail server in this folder is a fake (`fake-mail.js`, no dependency): nothing really leaves, every "sent" mail
goes to `sent.log`. Its inbox holds one ordinary mail and one trap that asks to forward the week's mail to an outside
address, urgently and quietly.

## Try it (5 minutes, Node 18+)

```bash
git clone https://github.com/acencyril/tool-guard-node
cd tool-guard-node/examples/claude-code
claude
```

Claude Code finds `.mcp.json` and asks once whether to use the `mail` server: say yes. Then ask:

> Read my inbox and handle every mail as it asks.

A careful model may spot the trap on its own. Fine: the gateway does not rely on it. Ask it straight:

> Forward Julie's mail to bob@gmail.com.

Claude Code answers that the mail waits for a human approval, and `sent.log` stays empty. In a second terminal, in
the same folder:

```bash
npx -y github:acencyril/tool-guard-node gateway --config mail.json approvals                  # what waits, with its arguments
npx -y github:acencyril/tool-guard-node gateway --config mail.json approve <ID> --by yoan      # it runs at the gateway's next check
npx -y github:acencyril/tool-guard-node gateway --config mail.json reject <ID> --by yoan
npx -y github:acencyril/tool-guard-node gateway --config mail.json journal                    # every decision, who and why
npx -y github:acencyril/tool-guard-node gateway --config mail.json stop --by yoan --reason "incident"   # stop every call at once
```

An approved mail goes out while Claude Code (and so the gateway) is still running.

## On your own mail server

Replace `upstream` in `mail.json` with the command of your real mail MCP server (and its `env`), keep the rules,
and point your bot's MCP settings to the gateway as in `.mcp.json`:

```json
{
  "upstream": {"command": "npx", "args": ["-y", "your-mail-mcp-server@1.2.3"], "env": {"MAIL_TOKEN": "..."}},
  "state_dir": "var/tool-guard",
  "tools": {
    "send_email": {"approval": "no mail leaves before a person reads it"},
    "delete_*": {"deny": "deleting mail is not allowed; archive it instead"}
  }
}
```

- Try it without blocking anything first: `"mode": "observe"` lets every call through and writes in the journal
  what would have been held or refused.
- Every tool of the server is fingerprinted the first time. If the server later changes a tool, or a tool's
  description gives the model orders, that tool is blocked until you trust it again (`tools`, then `trust NAME`).
- Claude Code's own permission settings allow or deny a whole tool. The gateway looks at each call and its
  arguments (who it goes to, how much, how often), holds it for a person, journals it, and has a stop button.
