# JAIOS Notion Gateway

Integration prototype for the **JenR8ed AI Operating System (JAIOS)**.

> **Current maturity: Prototype.** The repository contains a Notion webhook handler and a separate local FSAD-to-Notion sync worker. Deployment ownership, end-to-end downstream dispatch, and production security validation have not been established. Do not treat this repository as a production service.

## What is implemented in the webhook handler

- Receives Notion webhook events at `POST /api/webhook`
- Checks HMAC-SHA256 signatures using `x-notion-signature`
- Validates the event payload with Zod
- Maps selected event types to internal routing labels
- Writes a webhook-processing record to a configured Notion database

**Important limitation:** the current `routeEvent()` implementation returns routing labels; it does not execute deployment-kit actions or trigger a deployment. A successful webhook response therefore means the handler processed and logged the event, not that a downstream deployment succeeded.

## Current request flow

```
Notion Event
     |
     v
Signature Check
     |
     v
Payload Validation
     |
     v
Routing Label
     |
     v
Notion Audit Record
```

The handler does not write the raw webhook body to the audit record. The signature-validation path and error handling still require security review, including malformed signature inputs and downstream Notion API failures.

## Relationship to JAIOS

This service is intended to provide a narrow integration boundary:

**Notion is the event source; JAIOS routing is the intended control boundary; the Deploys database is the audit surface.**

It is not the JAIOS runtime itself, and the current code does not yet implement the full downstream orchestration implied by that architecture.

## Deployment status

Vercel is a documented deployment target in the repository configuration, but a verified active Vercel project and production deployment have not been established. Treat the deployment target as intended configuration, not proof of a live service. Do not publish production-readiness claims until project ownership, environment configuration, webhook delivery, downstream behavior, and security controls are independently verified.

Environment variables and secrets should be injected through a managed secret workflow rather than committed `.env` files.

## Local FSAD ↔ Notion sync worker

`jaios_sync/` runs as a separate long-lived local/container worker, not in the Vercel webhook process. Markdown added or edited under `fsad_storage/` creates or updates one worker-owned Notion page per relative path. A persisted mapping and content hash prevent duplicate pages on repeated file events or restarts.

The first 1,900 characters are displayed in one managed paragraph; the local file retains the full text. The worker polls the mapped pages' `Status` select or status property and writes `fsad_storage/.notion-status.json`, keyed by relative Markdown path. It does not overwrite Markdown or change Notion status.

Select a dedicated Notion database shared with the integration, with a `Name` title property and optionally a `Status` select/status property. The Command Center contains multiple task databases, so set `NOTION_DATABASE_ID` explicitly to the intended target. Set `NOTION_TOKEN` through Doppler; no token is stored in the repository.

Run on the machine hosting the FSAD files:

```bash
cd jaios_sync
doppler run -- docker compose up --build -d
```

The Doppler configuration must provide `NOTION_TOKEN` and `NOTION_DATABASE_ID`. `POLL_INTERVAL_SECONDS` defaults to 30. Docker Compose bind mounts `jaios_sync/fsad_storage`; mount the actual FSAD directory there if the canonical files live elsewhere. Keep the container's storage persistent: `.jaios-sync-state.json` holds the page mappings. On first start existing Markdown files are scanned. A file rename creates a new mapping, leaving its old Notion page for manual reconciliation; deletes are never propagated. Notion edits to the summary text are replaced by the next local Markdown edit.

## Related repositories

- [jaios-agentic-core](https://github.com/JenR8ed/jaios-agentic-core)
- [jenr8ed-deploy-kit](https://github.com/JenR8ed/jenr8ed-deploy-kit)
- [AI-List-Assist](https://github.com/JenR8ed/AI-List-Assist)
