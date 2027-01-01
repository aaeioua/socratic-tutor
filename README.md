# Socratic Tutor

A self-hosted LLM tutor that teaches from uploaded sources by asking questions that force the learner to reason and explain while giving feedback and hints.

## Running it

```sh
podman compose up -d
```

Then open <http://localhost:3000>. 

Sign in with Claude:

```sh
podman compose exec app claude-login
```

Or use [OpenRouter](https://openrouter.ai) by entering a key from it in Settings under Models.

Or use [Ollama](https://ollama.com):

```sh
OLLAMA_HOST=0.0.0.0 ollama serve
```

Load a sample for a quick demonstration:

```sh
podman compose exec app load-sample
```

Other commands:

```sh
# Stop
podman compose stop

# Update
podman compose up -d --build --force-recreate

# Delete all data (except for backups)
podman compose down -v
```
