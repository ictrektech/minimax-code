# MiniMax Code (VOS app)

The MiniMax Code coding assistant, running on VOS. Models come straight from the ones the current VOS account already added in **V-Scheduler**, so **no MiniMax sign-in is required**.

## Getting started

1. Install this app. If `com.ictrek.v-scheduler` is missing, install it from the app store first — it provides both the model catalog and the inference gateway.
2. Open the app. The page runs inside the VOS shell and authorizes itself with your VOS account, so there is no credential to type.
3. Pick a model from the selector in the top-left corner and start chatting.

## Where models come from

The model list is the set of models the current VOS account has added in V-Scheduler. V-Scheduler filters visibility by caller identity, so what you see are your own models, including the ones marked private. Inference uses the same VOS credential, so permissions match V-Scheduler exactly.

The app never stores or displays your VOS access token and never writes it to logs.

## Language

"Settings → Language" in the top-right offers three choices:

- **Follow VOS** (default): the interface follows the VOS platform language and reacts immediately when the platform language changes.
- **简体中文**: pins Simplified Chinese.
- **English**: pins English.

## Data and cleanup

Everything is written under the private app storage directory `data/`, isolated per user:

```
data/users/<user-id>/.minimax/    sessions, configuration and runtime data
data/users/<user-id>/workspace/   that user's workspace (files produced by chats)
```

"Settings → Data" shows the space in use and offers "Clear my data". The cleanup only removes the current user's directory: other users and the application itself are untouched.

## Tool permissions

"Settings → Tool permissions" controls how freely the agent may call tools:

- **Smart** (default): the agent decides, and risky operations still ask for confirmation.
- **Allow everything**: every tool call is permitted. Suitable for a trusted internal network.
- **Disable all**: no tool call is executed; the app only does plain-text conversation.

## Troubleshooting

**The model list is empty.** Check that V-Scheduler is installed and that the current VOS account really has models added.

**"Cannot reach the inference gateway".** The V-Scheduler container may be restarting; retry shortly.

**A conversation stops unexpectedly.** The runtime limits are adjustable in the app installation parameters (`MINIMAX_CODE_MEM_LIMIT` / `MINIMAX_CODE_CPU_LIMIT`).
