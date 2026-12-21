# Auto mode

Auto picks the model for you. It chooses among the providers you have already connected, based on how strong each model is and how much usage it has left. The lead agent can also hand parts of a task to other agents, and Auto picks a model for each of them.

## Start a thread in Auto

Open the model picker in the composer and choose **Auto**. The composer then shows **Auto · <model>**, the model Auto would pick right now. This is a preview. When you send a message, the server checks the task and current provider status. The composer then shows the model selected for that turn.

Auto can change models between turns. A typo fix can use a fast model with low reasoning effort, while debugging a race condition can use a stronger model with high effort. Auto only sets effort levels a model advertises. Short follow-ups such as “continue” favor the previous model and reasoning level. When the same session can resume, Auto considers the amount of history it would have to resend and any cache information the provider reports. A long conversation can stay on the same model for a quick fix with less reasoning effort. Steering a running task keeps its session.

Auto distinguishes requests to investigate a problem from requests to find a file or define a term. “Where is the production incident template?” can use a fast model. “Why does the service crash intermittently?” can get a stronger model and a review. A follow-up like “fix it” carries forward the previous task’s complexity and debugging needs. A specific new request gets its own assessment.

When Auto needs a different model and two choices rank equally, it prefers one on the current provider account. When space is tight, Tempo prioritizes the last specific request and latest reply ahead of a bare “continue”. It also looks for decisions, plans, outstanding work and test results. Messages stay in their original order. If a request or reply is too large to fit, Tempo can include a labeled excerpt from its beginning, middle and end. Details between those excerpts may be missing. The original message stays available in thread history.

You can also choose Auto in the mobile thread settings sheet, as a new-thread default in **Settings → Threads → New threads** or in a project's settings, and for scheduled tasks. Agents that start threads with `tempo_thread_launch` can ask for Auto too.

Auto only appears when the server you're connected to supports it. Older servers keep running threads on the model you pick.

## Leave Auto

Pick any model in the picker. The thread leaves Auto and keeps running on the model you picked. Choose **Auto** again at any time. Auto chooses again on your next turn.

## Agents an Auto thread starts

On web and desktop, hover over the Auto model in the composer to see whether the lead changed and which reviews were planned. On mobile, open the thread settings sheet and look under Auto. Auto estimates how much reasoning, code generation, debugging and tool use a task needs from its wording, length and attachments. It uses declared model strengths when available and falls back to model tiers. These decisions happen locally at the start of a new turn or delegated task. Reading a file or running a command inside a turn keeps the current model. Auto recognizes common requests across the interface languages, independently of your display language. Unfamiliar phrasing and mixed-language requests can still be misclassified.

- **Single model** handles quick tasks directly. Speed and Cost efficient use this approach by default.
- **Independent review** asks the lead to draft a solution, request a second model’s assessment, and address defects before answering. A difficult finding can prompt a deeper review.
- **Parallel reviews** let two models check different aspects of complex work. The lead reconciles the feedback and returns one answer.

Reviews use your connected accounts and can take extra time and usage. A plan tells you what the lead was asked to do. The **Agents** panel shows which delegated agents ran.

With **Isolated Auto reviews** on, the lead can send a focused question, a draft or diff, and check results to another eligible model. The reviewer has no tools or access to the checkout. The Auto summary shows each check’s outcome. A skipped, inconclusive or timed-out check gives no assurance about the draft. A proposed repair still needs the lead to verify and apply it.

Turning isolated reviews off prevents new checks from starting. A check already in progress can finish. Stop the thread to interrupt it.

The lead names a model itself only when you ask for one, when your project's instructions recommend one for that kind of work, or when only that model can do the task, and it tells you why. A review prefers a different model from the one that wrote the code, when one is available.

Open the **Agents** panel (on mobile, the agents sheet) to see each agent's role, its model, and a short reason for the choice. If an agent's provider failed before the agent did any work, Auto moves it once to another model, and the row says where it moved from. An agent that fails after it has started working is not restarted.

Stop the thread to stop all of its agents. You can also stop a single agent from the Agents panel.

## When Auto cannot pick a model

If no connected model can run the task, nothing is sent to any provider. The thread shows which providers were skipped and why, for example "Provider is not signed in" or a spent usage limit. Choose a model yourself or fix the provider in **Settings → Providers**, then send again. Auto checks again every time you send.

When a provider confirms that a model has hit its quota, Auto skips that model on that provider until the reported reset time, or for 15 minutes if no reset time is available. This applies across threads and clears when the server restarts. You can still pick the model manually.

Auto never turns on a provider, signs you in, or asks for credentials. It only uses providers that are already set up and working.

## Settings

All of these are optional. Auto works with the defaults. Find them in **Settings → Threads → New threads**:

- **Auto policy** sets how Auto weighs model strength against usage. Projects can override it.
  - **Balanced** (default) uses strong models for hard work and lighter ones for routine tasks.
  - **Quality** prefers the strongest model available.
  - **Speed** prefers fast models.
  - **Cost efficient** saves usage by preferring lighter models.
- **Isolated Auto reviews** lets Balanced and Quality request up to two tool-free checks per turn. Only supported Claude accounts can run these checks. If none is eligible, Auto uses a single model. Turn this off to return to the usual review guidance.
- **Retry rejected Auto turns** lets Auto try a different eligible account once when Claude or Codex confirms a refusal before work begins. The original message stays in place. A disconnect or a failure after work starts does not qualify. Both options are on by default. You can turn either one off in Auto settings for the connected environment.
- **Auto agents at once** caps how many agents one Auto thread runs at the same time. The default is 4. When the cap is reached, the lead waits for an agent to finish before starting another.
- **Providers Auto skips** lists providers Auto never picks. You can still pick them yourself.
- **Auto model strength** rates models whose strength Tempo doesn't know, such as Cursor and OpenCode models. Rate one **Strongest**, **Everyday** or **Light**. Ratings apply only to models with no rating of their own.

On mobile you can choose Auto, but these settings are only on web and desktop.

## What "unknown" means

Some providers don't report how much usage you have left, and some models have no known strength rating. Auto never assumes such a model has unlimited usage or is top tier. A model with unknown usage ranks below one that reports room and above one that is nearly spent. A model with an unknown rating can run everyday tasks. Deep delegated work requires a top rating. The lead can still use a lower-rated model if no stronger one is available. To change that, rate it in **Auto model strength**.

A model that is nearly out of usage is skipped while another connected model can do the task, including one on a different provider.

When a provider's usage was last checked a while ago, the reason line says the data may be out of date.
