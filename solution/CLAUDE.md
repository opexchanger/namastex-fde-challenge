# Agent Router & Master Rules

If you are an AI agent, **stop and read the row that matches your mission**. Do not read other files unless instructed.

| Mission | Actionable Guide | Reference |
|---------|------------------|-----------|
| **Debug/Edit agent prompts** or behavior | [How to modify agents](spec/how-to/modify-agents.md) | [Agent Slots](spec/reference/agent-slots.md) |
| **Add/Edit a business rule** | [How to add domain rules](spec/how-to/add-domain-rules.md) | [Domain Rules (R1-R9)](spec/reference/domain-rules.md) |
| **Change the conversation flow** (states, branches) | [How to modify the flow](spec/how-to/modify-flow.md) | [Architecture & Pipeline](spec/reference/architecture.md) |
| **Add/Modify external integrations** (APIs) | [How to add integrations](spec/how-to/add-integrations.md) | [Architecture & Pipeline](spec/reference/architecture.md) |
| **Add/Modify database schema or state** | [How to modify persistence](spec/how-to/modify-persistence.md) | [Storage Map](spec/reference/storage.md) |
| **Change webhooks or PII redaction** | [How to modify ingress](spec/how-to/modify-ingress.md) | [Domain Rules (R6)](spec/reference/domain-rules.md) |
| **Change logs or audit tracing** | [How to modify observability](spec/how-to/modify-observability.md) | [Storage Map](spec/reference/storage.md) |
| **Debug a conversation** (trace a bad reply) | [How to debug a conversation](spec/how-to/debug-a-conversation.md) | [Storage Map](spec/reference/storage.md) |
| **Look up a term or variable name** | - | [Glossary](spec/reference/glossary.md) |
| **Understand why the project is built this way** | - | [Architecture Decisions](spec/explanation/decisions.md) |

---

# Project Rules & Behavioral Constraints

## 1. Zero Doc Drift Policy
When you modify code, rules, prompts, integrations, or structural logic in this project, you **MUST** ensure that the documentation remains perfectly aligned with the reality of the codebase.

Before finishing **any** task, explicitly do a holistic review of the `solution/spec/` folder. Use the central routing table above to figure out which documentation files correspond to your changes and update them accordingly. Never allow the documentation to drift from the code.
