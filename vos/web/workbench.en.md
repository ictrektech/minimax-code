# Workbench and Bunny API

Open **Settings → API documentation** in MiniMax Code. Use the model picker in the message bar. Models and model permissions come from your V-Scheduler account.

- **Project tasks.** Open Workspace files, create or open a folder and choose **Start a task here**. This sets the task’s working directory. The workspace selector and search filter the recent tasks. Open a task to continue it or select **Rename**. Tasks created before the workbench update appear in **Space**.
- **Project files.** Browse by folder, upload one or more files, preview supported text files up to 1 MiB, download a result, or choose **Attach to message** to reuse it. Markdown is rendered. HTML is displayed as source. Uploads up to 10 MiB per file retain their names. Resolve a duplicate by renaming the local file and retrying.
- **Background turns.** Send a message, then reopen MiniMax Code to reconnect to the latest active turn for the current account. Choose **Leave running** to start or open a different task. Select a running task in the sidebar to reattach. The recent tasks list holds completed transcripts. Use the Stop button to request cancellation. The VOS service must stay running for an in-progress turn.
- **Bunny.** Choose a project and model, open Bunny, enter an objective and select **Create plan**. Expand each proposed task to review or edit its title and instructions. Select **Approve and run in parallel** to start it on VOS. Expand a running batch to view results, open its conversations or browse its deliverables. **Summarize results** compares task reports with the original objective. Each task starts in its own output folder. If the batch fails or is interrupted, inspect available outputs and create a new plan for the remaining work.

## Authentication and formats

Paths below are relative to the VOS origin with MiniMax Code installed. Pass an app access token from the VOS OAuth2 authorization code and PKCE flow as `Authorization: Bearer <VOS_TOKEN>`. The gateway verifies the account before using its own project files, tasks and V-Scheduler permissions. There is no application-level role switch. JSON bodies use `Content-Type: application/json`. JSON responses use UTF-8. Query strings must be URL encoded.

Paths and names are case sensitive. Use workspace-relative paths with slash separators, at most 1,024 characters and 255 UTF-8 bytes per segment. An empty directory or workspace refers to Space. Omit optional values unless you specifically need a default. Absolute paths, empty segments, dot segments, backslashes and control characters are rejected. Paths reached through symbolic links are excluded. Use the returned relative path for files in new clients.

## Workspace and tasks

| Method and route | Request | Success |
| --- | --- | --- |
| GET `/__mc/api/v1/files` | Optional `directory` (string, default empty). | 200 `{directory,entries,truncated}`. Entries are sorted by kind then name. Each has `name`, `path` (strings) and `kind` (`directory` or `file`). `truncated` (boolean) is true above 1,000 entries. An empty directory returns `entries:[]`. |
| POST `/__mc/api/v1/folders` | `{name,directory?}`. Name is a single nonempty segment. | 201 `{path}` (string). Creates one folder. |
| POST `/__mc/api/v1/files` | `{name,contentBase64,directory?}`. Name is a single nonempty segment, content is standard padded base64 up to 10 MiB decoded, empty content creates an empty file. | 200 `{name,path,relativePath,size}`. `size` is bytes. `path` is the server path retained for old clients. Existing files are preserved. |
| GET `/__mc/api/v1/files/download` | Required `path` query string naming a regular workspace file. | 200 binary stream, `Content-Type: application/octet-stream`, `Content-Disposition: attachment`, `Content-Length` in bytes. |
| GET `/__mc/api/v1/conversations` | No inputs. | 200 `{conversations}`, at most 40 in descending last-use order. Empty history returns an empty array. |
| PATCH `/__mc/api/v1/conversations` | `{id,title}`, both strings. Id comes from history. Title must be 1–60 characters after trimming. | 200 `{conversation}`. Repeating the same title is safe. |

A conversation has string fields `id,title,workspace`, integer millisecond Unix timestamps `createdAt,updatedAt`, and `messages` containing up to 400 entries. Each message has `role` (`user` or `assistant`), `text` (string up to 20,000 characters in stored history), and numeric counts `reasoning,tools,shell` (zero when absent). Rename does not change last-use order. The file inspector’s text preview uses the download route.

## Chat and reconnect

`POST /__mc/api/v1/chat` takes:

- `prompt` (required nonblank string). The entire JSON request is limited to 1,000,000 bytes.
- `modelId` (optional string from `GET /__mc/api/v1/models`). Omitted, empty or unknown selects the first available chat model.
- `sessionId` (optional string, null or omitted starts a new session). Resume uses the stored workspace. An ID from another account returns 404.
- `workspace` (optional string). New tasks default to Space. If supplied for a resumed session, it must match the saved workspace.
- `files` (optional array of up to 20 strings, defaults empty). Each names a regular workspace file. The returned legacy absolute path is accepted for compatibility if it belongs to the current account’s workspace.
- `permissionMode` (optional `smart`, `full`, or `off`). Defaults to account settings. `smart` applies the automatic tool policy, `full` bypasses tool confirmations and `off` disables tools. Unknown values return 400.
- `background` (optional boolean, default false). True keeps running after the client disconnects. False cancels when the stream closes.

The response is HTTP 200 SSE with JSON in each `data:` line. Background requests include `X-MiniMax-Run-ID`. The gateway forwards CLI events without transforming their payloads. The UI consumes `item.started`, `item.updated`, `item.completed` and `turn.completed`. On termination, `gateway.done` contains nullable `sessionId` (string), nullable `exitCode` (integer, 0 on success), and optional `stopped:true`. A gateway failure ends the stream with `gateway.error`, containing string `code` and `message`.

| Method and route | Request and response |
| --- | --- |
| GET `/__mc/api/v1/runs` | No inputs. 200 `{runs}` for active background turns. Each entry has `id,prompt,workspace` (strings) and `sessionId` (string or null). |
| GET `/__mc/api/v1/runs?id=...` | Replays buffered SSE frames in order, then follows the live stream. The buffer holds up to 2 MiB of CLI frames. `gateway.replay_truncated` indicates an incomplete replay. Completed run streams expire after 10 minutes. |
| DELETE `/__mc/api/v1/runs?id=...` | Requests stop. 202 `{stopping}` (boolean, true if still running at the time). Stops are asynchronous. |

Up to four background turns per account can run. A saved session permits one active background turn. The configured runtime timeout defaults to 30 minutes. A container restart can interrupt work. To recover from a browser disconnection, reconnect to the existing run instead of submitting the same prompt again.

## Bunny

`GET /__mc/api/v1/bunny` returns 200 `{jobs}`, the 50 newest plans and batches. No query parameters. `POST /__mc/api/v1/bunny` accepts one action in JSON (24,000 bytes maximum):

| Action | Required fields | Optional fields | Response |
| --- | --- | --- | --- |
| `plan` | `objective` (1–4,000 characters after trimming), `modelId` (chat model ID) | `workspace` (string, empty by default) | 201 `{job}` (draft). Makes one V-Scheduler request, with a 90-second request timeout. A model response must contain 1–4 independently runnable items. |
| `approve` | `id` (job ID), `modelId` (same model as the draft) | `tasks` (1–4 objects, each with nonempty string `title,prompt`; omit to keep the draft) | 202 `{job}`. Accepts the draft once, creates per-task directories and starts the tasks in the background with Smart tool permissions. |
| `stop` | `id` (running job ID) | — | 202 `{stopping:true}`. Requests cancellation of the batch. |
| `review` | `id` (terminal job ID with results), `modelId` (same as draft) | — | 200 `{job}`. One model call summarizes the available reports and flags gaps. Repeated calls return the saved review. |

A job has string `id,objective,workspace,modelId,status`, Unix millisecond `createdAt`, nullable string `review` (up to 20,000 characters), and `tasks`. A task has string `title,prompt,status`; strings `workspace,sessionId,result` may be null until output directory, CLI session and result are available. Returned task titles and prompts have limits of 120 and 4,000 characters. Results contain up to 20,000 characters.

A job moves from `draft` to `running` on approval and finishes at `completed` (all tasks succeeded), `failed` (one or more failed), `stopped` (cancellation), or `interrupted` (service restart). Tasks move from `draft` through `queued` and `running` to the same terminal states. An interrupted batch can be reviewed but cannot be resumed. Only one approved batch per account runs at once. Poll GET to inspect current status. Creating a plan again creates another draft. Approving an existing draft again returns 409.

## Errors and examples

JSON failures contain `error` (string) and may include `detail` (string). For 401, renew VOS authorization. For 403, check the account’s access. Requests that cannot be routed return 404. Unsupported methods on Workbench routes return 405. Unexpected gateway failures return 500 `internal_error`.

| Status | Error and action |
| --- | --- |
| 400 | `invalid_path`, `invalid_name`, `invalid_attachment`, `invalid_conversation`, `invalid_permission_mode`, `empty_prompt`, `invalid_job`, `invalid_objective`, `invalid_request`, `invalid_plan`, or a JSON body parsing message. Fix the input and retry. |
| 404 | `path_not_found`, `conversation_not_found`, `run_not_found` or `job_not_found`. Refresh the listing and verify the account. |
| 409 | `file_exists` (rename local file), `workspace_mismatch` (use task workspace), `run_busy` or `bunny_busy` (wait or stop current work), `bunny_not_draft`, `bunny_not_running` or `bunny_not_reviewable` (refresh), `no_models` or `no_model` (select an available model). |
| 502 | `scheduler_unavailable`, `bunny_plan_failed` or `bunny_review_failed`. Check V-Scheduler and the chosen model or try a clearer objective. |

SSE runtime error codes are `empty_prompt`, `no_model`, `runtime_start_failed` and `runtime_failed`. A nonzero exit code signals a CLI failure. Read the displayed diagnostics and inspect recent tasks before retrying.

```bash
curl -H "Authorization: Bearer $VOS_TOKEN" "$VOS_BASE/__mc/api/v1/files?directory=reports"
curl -H "Authorization: Bearer $VOS_TOKEN" -H 'Content-Type: application/json' \
  -d '{"action":"plan","objective":"Outline and illustrate the onboarding guide","modelId":"<catalog-id>","workspace":"reports"}' \
  "$VOS_BASE/__mc/api/v1/bunny"
```

Empty result example: `{"directory":"reports","entries":[],"truncated":false}`. Duplicate upload example: HTTP 409 with `{"error":"file_exists"}`.
