## ADDED Requirements

### Requirement: Edit prediction RPC

The server SHALL expose an edit prediction method over the environment WebSocket. Its input SHALL carry the file path, the excerpt around the cursor, the cursor offset within the excerpt, the editable range within the excerpt, and recent edit history. Its output SHALL be either "no change" or the replacement text for the editable range.

#### Scenario: Prediction with a change

- **WHEN** a client sends a valid request and the model rewrites the editable range
- **THEN** the server returns the replacement text for that range

#### Scenario: Model reports no change

- **WHEN** the model answers that nothing should change, or returns the editable range unchanged
- **THEN** the server returns "no change"

#### Scenario: Works for every connection mode

- **WHEN** the client is connected locally, directly over LAN or Tailscale, or over SSH
- **THEN** the request is served by the environment that owns the file, and the client never contacts a model endpoint itself

### Requirement: Server enforces the setting

The server SHALL reject prediction requests while `inlineSuggestionsEnabled` is `false`, without calling any model.

#### Scenario: Request while disabled

- **WHEN** a client sends a prediction request to an environment with the feature off
- **THEN** the server fails the request and makes no model call

### Requirement: Only text generators serve predictions

The server SHALL run predictions only on the text generator named by `inlineSuggestionsModelSelection`. It MUST NOT fall back to a CLI coding agent provider or to another model.

#### Scenario: Selection is a text generator

- **WHEN** the selected instance is a configured text generator
- **THEN** the prediction is sent to that generator's model API

#### Scenario: Selection is missing or not a text generator

- **WHEN** no model is selected, or the selection names a coding agent provider or a removed generator
- **THEN** the server fails the request and spawns no process

### Requirement: Bounded input

The server SHALL reject requests whose excerpt or edit history exceed fixed size limits declared in the contract.

#### Scenario: Oversized excerpt

- **WHEN** a request carries an excerpt larger than the limit
- **THEN** the request fails validation and no model call is made

### Requirement: Server-side sensitive file guard

The server SHALL refuse predictions for paths that match the sensitive file patterns, independently of the client's own exclusion.

#### Scenario: Client sends a secrets file anyway

- **WHEN** a request arrives for `.env.production`
- **THEN** the server fails the request and makes no model call

### Requirement: Cancellation reaches the model request

When the client cancels a prediction, the server SHALL interrupt the in-flight model request for it.

#### Scenario: User keeps typing

- **WHEN** the editor aborts a request because the document changed
- **THEN** the server's HTTP request to the model is aborted

### Requirement: Latency budget

The server SHALL give up on a prediction that exceeds a short fixed timeout, and SHALL cap the model's output to a size suited to rewriting the editable range. For OpenAI-compatible generators the server SHALL send the current editable text as predicted output, and SHALL still succeed against endpoints that reject or ignore that field.

#### Scenario: Slow model

- **WHEN** the model has not answered within the timeout
- **THEN** the request fails and the model call is aborted

#### Scenario: Endpoint without predicted outputs

- **WHEN** an OpenAI-compatible endpoint rejects the predicted output field
- **THEN** the server retries that generator without the field and remembers not to send it again while the server runs

### Requirement: Malformed model output is not applied

The server SHALL return "no change" when the model's answer cannot be parsed into a replacement for the editable range.

#### Scenario: Unparseable answer

- **WHEN** the model returns prose instead of the expected format
- **THEN** the server returns "no change"

### Requirement: Access control

The prediction method SHALL require the same client permission as writing a workspace file.

#### Scenario: Read-only client

- **WHEN** a client without file write permission calls the method
- **THEN** the server rejects the call

### Requirement: No retention

The server MUST NOT persist excerpts, edit history, or predictions, and MUST NOT write their contents to logs.

#### Scenario: Completed prediction

- **WHEN** a prediction completes
- **THEN** no part of the file excerpt or the model's answer is stored in the database or log files
