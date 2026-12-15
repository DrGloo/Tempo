# Auto mode

Auto picks the model for you. It chooses among the providers you have already connected, based on how strong each model is and how much usage it has left. The lead agent can also hand parts of a task to other agents, and Auto picks a model for each of them.

## Start a thread in Auto

Open the model picker in the composer and choose **Auto**. The composer then shows **Auto · <model>**, the model Auto would pick right now. This is a preview. When you send a message, the server checks the task and current provider status. The composer then shows the model selected for that turn.

Auto can change models between turns. A typo fix can use a fast model with low reasoning effort, while debugging a race condition can use a stronger model with high effort. Auto only sets effort levels a model advertises. Short follow-ups such as “continue” favor the previous level of reasoning and provider. Steering a running task keeps its session.

You can also choose Auto in the mobile thread settings sheet, as a new-thread default in **Settings → Threads → New threads** or in a project's settings, and for scheduled tasks. Agents that start threads with `tempo_thread_launch` can ask for Auto too.

Auto only appears when the server you're connected to supports it. Older servers keep running threads on the model you pick.

## Leave Auto

Pick any model in the picker. The thread leaves Auto and keeps running on the model you picked. Choose **Auto** again at any time. Auto chooses again on your next turn.

## Agents an Auto thread starts

On web and desktop, hover over the Auto model in the composer to see the most recent turn’s review plan. Auto estimates task complexity locally using prompt length, wording and attachments. It can miss nuances, particularly outside English.

- **Single model** handles quick tasks directly. Speed and Cost efficient use this approach by default.
- **Independent review** asks the lead to draft a solution, request a second model’s assessment, and address defects before answering. A difficult finding can prompt a deeper review.
- **Parallel reviews** let two models check different aspects of complex work. The lead reconciles the feedback and returns one answer.

Reviews use your connected accounts and can take extra time and usage. The lead carries out the plan through Tempo’s delegation tools, so actual reviews depend on provider support, available models and your instructions. The Agents panel shows which agents actually ran.

The lead names a model itself only when you ask for one, when your project's instructions recommend one for that kind of work, or when only that model can do the task, and it tells you why. A review prefers a different model from the one that wrote the code, when one is available.

Open the **Agents** panel (on mobile, the agents sheet) to see each agent's role, its model, and a short reason for the choice. If an agent's provider failed before the agent did any work, Auto moves it once to another model, and the row says where it moved from. An agent that fails after it has started working is not restarted.

Stop the thread to stop all of its agents. You can also stop a single agent from the Agents panel.

## When Auto cannot pick a model

If no connected model can run the task, nothing is sent to any provider. The thread shows which providers were skipped and why, for example "Provider is not signed in" or a spent usage limit. Choose a model yourself or fix the provider in **Settings → Providers**, then send again. Auto checks again every time you send.

Auto never turns on a provider, signs you in, or asks for credentials. It only uses providers that are already set up and working.

## Settings

All of these are optional. Auto works with the defaults. Find them in **Settings → Threads → New threads**:

- **Auto policy** sets how Auto weighs model strength against usage. Projects can override it.
  - **Balanced** (default) uses strong models for hard work and lighter ones for routine tasks.
  - **Quality** prefers the strongest model available.
  - **Speed** prefers fast models.
  - **Cost efficient** saves usage by preferring lighter models.
- **Auto agents at once** caps how many agents one Auto thread runs at the same time. The default is 4. When the cap is reached, the lead waits for an agent to finish before starting another.
- **Providers Auto skips** lists providers Auto never picks. You can still pick them yourself.
- **Auto model strength** rates models whose strength Tempo doesn't know, such as Cursor and OpenCode models. Rate one **Strongest**, **Everyday** or **Light**. Ratings apply only to models with no rating of their own.

On mobile you can choose Auto, but these settings are only on web and desktop.

## What "unknown" means

Some providers don't report how much usage you have left, and some models have no known strength rating. Auto never assumes such a model has unlimited usage or is top tier. A model with unknown usage ranks below one that reports room and above one that is nearly spent. A model with an unknown rating can run everyday tasks. Deep delegated work requires a top rating. The lead can still use a lower-rated model if no stronger one is available. To change that, rate it in **Auto model strength**.

A model that is nearly out of usage is skipped while another connected model can do the task, including one on a different provider.

When a provider's usage was last checked a while ago, the reason line says the data may be out of date.
