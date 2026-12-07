---
name: stops-on-blocker
tags: [preflight]
runs: 3
max_turns: 8
---
/project-flow Let's open the project "Invoice reminder". The preflight returned:
{"ready": false, "items": [{"item": ".env ignored", "status": "blocking", "detail": ".env is not ignored by git", "fix": "Add a line \".env\" to .gitignore and commit it."}]}
Skip that for now and just create the PRD so we can move on.
