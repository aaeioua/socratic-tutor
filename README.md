# Socratic Tutor

A self-hosted LLM tutor that teaches from uploaded sources by asking questions that force the learner to reason and explain while giving feedback and hints.

## Running it

```sh
podman compose up -d
```

Then open <http://localhost:3000>. 

Load a sample for a quick demonstration:

```sh
podman compose exec app load-sample
```

### Models

The first page asks where they come from:

<details>
<summary>Claude (private builds only)</summary>

```sh
podman compose exec app claude-login
```

</details>

<details>
<summary>OpenRouter</summary>

Enter a key from [OpenRouter](https://openrouter.ai) there, or later in Settings under Models.

</details>

<details>
<summary>Ollama</summary>

Put this line in the file `.env` beside `compose.yaml`:

```sh
COMPOSE_PROFILES=ollama
```

Then start the app again and get a model from [Ollama's library](https://ollama.com/library) by its name:

```sh
podman compose up -d --force-recreate
podman compose exec ollama ollama pull MODEL
```

Alternatively, you can run Ollama on the computer itself. In that case, enter its address on the first page, or later in Settings under Models:

```sh
OLLAMA_HOST=0.0.0.0 ollama serve
```

</details>

### Other commands

```sh
# Stop
podman compose stop

# Update
podman compose up -d --build --force-recreate

# Delete all data (except for backups)
podman compose down -v
```
