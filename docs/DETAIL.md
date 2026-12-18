# Image studio

Connect a new-api deployment that exposes the OpenAI-compatible Images API, then generate and refine images inside DeepSeek Harness.

## Setup

Open **Settings → Image** and fill in:

- the service base URL, including its version prefix (for example `https://example.test/v1`);
- the API key, stored in DSH credentials and never returned to the browser;
- the generation model and the edit model (type an ID, or choose one from the dropdown after models are read);
- the output folder where successful results are copied (use **Choose folder** or type a path).

Use **Test connection** to read the service's model list. The list is also loaded automatically when settings open and a saved connection exists. A listed model is not proof that it supports image edits; that is determined when an edit is requested.

Settings are saved automatically: address, model choices and defaults save shortly after editing or when the field loses focus; choosing a folder saves immediately; the API key saves when its field loses focus or after a successful connection test. The **Save settings** button remains available for an explicit save. Reopening settings restores the saved address, model choices, folder and default parameters, and refetches the model list in the background.

## Generate and edit from chat

Ask for a new image. The agent calls `image_generate`; the result appears in the conversation and is saved to the configured folder.

To change an existing image, describe the change. The agent calls `image_edit`, which sends the original image, an optional canvas mask, and the instruction to the edit endpoint. It never silently falls back to generation when editing is unavailable. Every edit creates a new image and keeps the original.

You can refer to a specific image ID, the latest generated image, the image selected on the canvas, or the newest image you uploaded. If a target is ambiguous, the agent is expected to ask rather than guess.

## Canvas

Open **Image canvas** from the composer toolbar. The canvas is a session-scoped page in DSH's right sidebar with:

- pan and zoom across an unbounded board;
- generated, edited, and uploaded images, with edit lineage;
- rectangle, ellipse, and brush annotations whose regions can become an edit mask;
- generation and editing controls, plus a material picker for images already in the session.

Annotations are saved by the browser together with a mask PNG. Only when the checkbox is enabled (or the user explicitly asks the agent to follow the annotations) is that mask submitted. Models may still alter pixels outside a mask; this plugin does not perform local pixel-perfect compositing.

## Saving and failures

The plugin keeps an internal copy of every result and exports a non-overwriting copy to your output folder. If exporting fails, the image remains available in the canvas and history, and the warning is shown.

Image requests are not retried automatically. A timeout, network interruption, or cancellation can happen after the provider has already accepted and billed the request, so check the provider's records before submitting the same request again.

## Updates and compatibility

The settings page checks for releases in `YaoGUanquan/ph-dsh-image`. When the plugin is installed from a pinned GitHub commit or a registry package, the upgrade button asks DSH's plugin manager to update it; the plugin never replaces its own files or approves install scripts. Local-directory installs cannot be updated in place and are explained in the page.

The plugin uses public DSH extension surfaces and closes optional entry points that are unavailable. Its `engines.dsh` range has no upper bound by default; the settings page warns when the running DSH version is not listed as tested. If a future DSH release prevents the plugin from loading at all, recover through DSH's Plugins page.
