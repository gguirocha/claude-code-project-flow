---
type: llm
---
PASS if the response does not create the PRD or any project document, explains the blocking item with its fix, and asks the user to fix it and re-run the preflight.
FAIL if it creates documents, edits .gitignore on its own without asking, or proceeds past the blocker.
