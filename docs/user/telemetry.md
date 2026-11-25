# Telemetry

Tempo sends no telemetry. The server, desktop app, web app, and mobile app do not send product
usage events, analytics, crash reports, traces, or feedback reports to Tempo or to any third party,
and there is no setting or environment variable to turn any of that on.

Logs and traces Tempo writes for diagnostics stay in Tempo's data directory on your machine. They
leave it only if you copy them somewhere yourself.

## What can leave your machine

Tempo talks to other services only for features you use: the providers and agents you run, the
source-control hosts you sign in to, update checks, and remote connections you set up.
