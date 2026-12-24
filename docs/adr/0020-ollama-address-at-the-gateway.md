# ADR 0020: LiteLLM keeps the address of Ollama, and the Console changes it

- **Status:** Accepted
- **Date:** 2026-12-23
- **Extends:** [ADR 0001](0001-litellm-unified-gateway.md)
- **Code:** `gateway/ollama_target.py`, `backend/lib/ai/modelSettings.js`,
  `backend/lib/chat/defaultModelSetting.js`, `backend/console-ui/app.js`

## Context

Ollama may run on the machine that runs Docker or on another one with a better
graphics card. The address was `OLLAMA_BASE_URL` in `.env`, so a change needed
access to the server and a new gateway container, and a wrong address showed up
only as a failed chat. The default model had the same limits.

Only LiteLLM may call Ollama. The backend therefore cannot check or use an
address itself.

## Decision

1. LiteLLM keeps the address. Each model in `config.yaml` still points to
   `OLLAMA_BASE_URL`. A callback replaces that address in every call to a
   deployment, which covers chat, embeddings and health checks.
2. The same module adds the route `/bank/ollama` to the gateway. It accepts the
   backend key only, not the master key or the key of the agent.
3. A new address is used only if an Ollama answers there. Otherwise the current
   one stays.
4. Accepted are private IP addresses, `host.docker.internal`, the host in
   `OLLAMA_BASE_URL`, and the hosts in `OLLAMA_ALLOWED_HOSTS`. Loopback,
   link-local and public addresses and other host names are refused, and so are
   paths and credentials.
5. The choice is one row in LiteLLM's own database. It is validated again when
   it is read.
6. `OLLAMA_API_KEY` belongs to `OLLAMA_BASE_URL` and is not sent to an address
   chosen in the Console.
7. The default model is a file on the shared volume, like the reasoning effort.
   It must be a model that LiteLLM offers. `AGENT_MODEL` still wins for the A2A
   agent.
8. Restore defaults returns both to the values in `.env`.

## Consequences

- Moving Ollama takes one step in the Console and no restart. The Console also
  says which models are missing on the new machine.
- The list of models is still `gateway/config.yaml`. A model that exists only on
  the other machine has to be added there.
- `litellm_check.py` tests the hook in the real image, because LiteLLM may
  change when hooks run.
- The address is read once per gateway process. More than one gateway replica
  would need to read it again after a change.
- Traffic to another machine is not encrypted unless Ollama is behind TLS.

## Alternatives

- **Change the models through LiteLLM's admin API:** it needs the master key in
  the backend, and models from `config.yaml` cannot be edited.
- **Share a file with the gateway:** the shared volume also holds the Lakera
  keys, and the gateway runs as another user.
- **Send the address with each request:** every holder of a gateway key could
  then choose where the conversation goes.
