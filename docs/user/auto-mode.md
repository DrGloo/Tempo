# Auto mode

Auto picks the model for you. It chooses among the providers you have already connected, based on how strong each model is and how much usage it has left. The lead agent can also hand parts of a task to other agents, and Auto picks a model for each of them.

## Start a thread in Auto

Open the model picker in the composer and choose **Auto**. The composer then shows **Auto · <model>**, the model Auto would pick right now. When you send the first message, the server makes the final choice from its own provider status, and the composer updates if it picked something else.

After that first message the thread stays on that model. Auto never switches the lead's model between turns. If that model runs out of usage mid-thread, the usual limit handling applies, as it would on any thread.

You can also choose Auto in the mobile thread settings sheet, as a new-thread default in **Settings → Threads → New threads** or in a project's settings, and for scheduled tasks. Agents that start threads with `tempo_thread_launch` can ask for Auto too.

Auto only appears when the server you're connected to supports it. Older servers keep running threads on the model you pick.

## Leave Auto

Pick any model in the picker. The thread leaves Auto and keeps running on the model you picked. Choose **Auto** again at any time. The thread keeps its current model for its own turns, and Auto picks the models for any agents it starts.

## Agents an Auto thread starts

On an Auto thread, the lead does small tasks itself. For larger work it can start other agents without naming a model, and Auto picks one for each based on the role and how demanding the task is. The lead names a model itself only when you ask for one, when your project's instructions recommend one for that kind of work, or when only that model can do the task, and it tells you why. A review prefers a different model from the one that wrote the code, when one is available.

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

Some providers don't report how much usage you have left, and some models have no known strength rating. Auto never assumes such a model has unlimited usage or is top tier. A model with unknown usage ranks below one that reports room and above one that is nearly spent. A model with an unknown rating can run everyday tasks but is never picked for the most demanding ones. To change that, rate it in **Auto model strength**.

A model that is nearly out of usage is skipped while another connected model can do the task, including one on a different provider.

When a provider's usage was last checked a while ago, the reason line says the data may be out of date.
