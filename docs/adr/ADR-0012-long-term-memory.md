User preferences are extracted by LangMem and stored in our Postgres table.
Project facts go in .loveable/notes.md, versioned with the code.
Memory updates are deterministic and run after each turn; the agent doesn't call memory tools.
No embeddings, because users have at most 50 memories.
LangMem may never write global rules.
