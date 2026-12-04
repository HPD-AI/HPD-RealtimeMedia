# Generate A Client

This page shows how the signaling client is generated from the server's contract, how to
regenerate it after a change, and how to add a language. It is for contributors and client
authors.

## When To Use This

- You changed the signaling surface (the WebRTC routes `MapAudioCalls` maps, the JSON types, or
  the failure reasons) and need the contract and the TypeScript client to match.
- You want a client in a language other than TypeScript.

To call the endpoint from a browser, you do not need any of this: install
`@hpd/realtime-media-client` and read [TypeScript Client](/clients/typescript/).

## The Pipeline

```text:no-line-numbers
MapAudioCalls (the server)
   |  served OpenAPI document == committed file   (contract test)
   v
contracts/hpd-realtime-media-v2.json              (OpenAPI 3.1, committed)
   |  OpenApiContractReader + RealtimeMediaSdkIrValidator
   v
IR: sdk-ir.json                                   (language-neutral)
   |  hpd-realtime-media-sdk --target typescript
   v
generated models and operations
   + the hand-written runtime from the client package
   |  committed client == fresh generation        (drift test)
   v
typescript/hpd-realtime-media-client
   |  every client runs                           (conformance)
   v
contracts/conformance/signaling.json  <-- the server's tests check it too
```

Paths are relative to the repository root. The tools live in
`dotnet/shared/src/HPD-RealtimeMedia/tools`.

### The Contract

A WebRTC route added with `AddWebRtc(options => options with { OpenApi = true })` makes the server
describe its three signaling operations as an OpenAPI 3.1 document named `hpd-realtime-media-v2`, served at `/openapi/hpd-realtime-media-v2.json`. The
committed copy is `contracts/hpd-realtime-media-v2.json`, contract version `2.3.0`. Its operations
are listed in the [Signaling API](/reference/signaling-api).

The test `OpenApiDocument_MatchesTheCommittedContract` in
`HPD.RealtimeMedia.AspNetCore.Tests` keeps the two equal. It serves the document, checks that it
has the one path `/offer` with `SendOffer`, `SendCandidates`, and `HangUp`, checks that its `AudioCallFailure`
schema matches the `AudioCallFailure` enum, and compares it with the committed file. The test project runs
on `net11.0` and `net10.0`, which write OpenAPI `3.1.2` and `3.1.1` for the same document. The
committed contract comes from `net11.0`, and the patch number is the only difference allowed.

### The IR

`OpenApiContractReader` (in `HPD-RealtimeMedia.SDK.Contract`) reads the contract into a
`RealtimeMediaSdkIr`, IR version `1.0`, and `RealtimeMediaSdkIrWriter` writes it as deterministic
JSON, `sdk-ir.json`: the types, the three operations, and the problem body with its reasons.
Generators read the IR, never the OpenAPI document.

### The Generator

`hpd-realtime-media-sdk` is the command-line program in `HPD-RealtimeMedia.SDK.Generator`. For
`--target typescript`, `TypeScriptSdkGenerator` writes:

| File | Source |
| --- | --- |
| `src/generated/models.ts`, `src/generated/services.ts`, `src/generated/index.ts` | Generated from the IR |
| `src/http.ts`, `src/call.ts`, `src/index.ts` | The hand-written runtime, copied unchanged |
| `test/call.test.mjs`, `test/fake-webrtc.mjs` | The runtime's tests, copied unchanged |
| `conformance.mjs` | The conformance runner |
| `sdk-ir.json` | The IR |
| `hpd-client.generated.json` | The manifest: generator, IR, and contract versions, both SHA-256 hashes, counts, and reasons |
| `package.json`, `tsconfig.json`, `.gitignore`, `README.md` | Package files |

The hand-written runtime lives in the client package. The generator project embeds those files
when it builds and writes them back into every generation, so you edit them in
`typescript/hpd-realtime-media-client`.

The generator writes to a staging folder, then moves each file into place, leaving `node_modules`
and `dist` alone. It prints the manifest as JSON.

### The Drift Test

`HPD.RealtimeMedia.Sdk.Tests` holds the pipeline's tests:

| Test | Checks |
| --- | --- |
| `TypeScriptClient_IsUpToDateWithTheContract` | Every file the generator would write equals the committed one; otherwise it lists the stale files. |
| `Ir_CarriesTheOperationsAndEveryReason` | The IR has `SendOffer`, `SendCandidates`, and `HangUp`, the problem media type `application/problem+json`, as many reasons as `AudioCallFailure` has values, and the same JSON on every read. |
| `Reader_RejectsAContractClientsCouldNotRelyOn` | Eleven broken contracts are refused with the expected message. |
| `ConformanceRefusals_MatchTheServerProblems` | Each refusal fixture equals the problem body the server builds for that reason. |
| `ConformanceRequests_RoundTripThroughTheServerTypes` | Each request fixture reads into the server's JSON types, and each answer serializes back to the expected result. |
| `ConformanceRequestRefusals_AreWhatTheEndpointSends` | The request fixture that expects a refusal, a hang-up of an unknown call, gets that refusal from a real `WebRtcAudioCallEndpoint`; and the file holds 19 fixtures. |

## Regenerate After A Change

Run these from the repository root, in order.

1. Rewrite the committed contract from the server. The variable makes the contract test write the
   served document before comparing:

   ```bash
   HPD_REALTIME_MEDIA_UPDATE_CONTRACT=1 dotnet test dotnet/shared/test/HPD-RealtimeMedia/HPD.RealtimeMedia.AspNetCore.Tests -f net11.0
   ```

2. Regenerate the TypeScript client from the contract:

   ```bash
   dotnet run --project dotnet/shared/src/HPD-RealtimeMedia/tools/HPD-RealtimeMedia.SDK.Generator -- --target typescript --input dotnet/shared/src/HPD-RealtimeMedia/contracts/hpd-realtime-media-v2.json --output typescript/hpd-realtime-media-client
   ```

3. Build and test the client. `npm test` builds it, runs its tests, then runs the conformance
   fixtures:

   ```bash
   cd typescript/hpd-realtime-media-client
   npm test
   ```

4. Run the pipeline tests:

   ```bash
   dotnet test dotnet/shared/test/HPD-RealtimeMedia/HPD.RealtimeMedia.Sdk.Tests
   ```

## Options

The generator's command line is
`hpd-realtime-media-sdk --target <language> --input <openapi.json> --output <directory> [--package <name>]`.

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `--target` | string | required | The language. `typescript` is implemented. `python`, `go`, and `csharp` are recognized but stop with a message that the client is planned. Anything else is an unknown target. |
| `--input` | path | required | The OpenAPI contract to read. |
| `--output` | path | required | The package folder to write into. |
| `--package` | string | `@hpd/realtime-media-client` | The package name written into `package.json`, the README, and the manifest. |

Without `--target`, `--input`, and `--output`, or when the contract is invalid, the program prints
the problem and the usage line, and exits with code 1.

## What The Contract Must Satisfy

The reader refuses a contract that a client could not rely on. It requires:

- OpenAPI `3.1`.
- On every operation, an `operationId`, a request body with exactly one media type, and exactly
  one 2xx response.
- Every refusal response references the same problem schema with the same media type, and at
  least one refusal is documented.
- The problem schema has a required `reason` that references a non-empty string enum.
- Schemas that use only `#/components/schemas/` references, string enums, and the types `object`,
  `array`, `string`, `integer`, `number`, and `boolean`. A schema may list `null` beside its
  type, but exactly one non-null type.

The validator then requires the signaling rules, and reports every rule broken at once:

- Exactly three operations, `SendOffer`, `SendCandidates`, and `HangUp`.
- `SendOffer` is a `POST` answered with 200 and a response schema.
- `SendCandidates` is a `PATCH` answered with 204 and no body.
- `HangUp` is a `DELETE` answered with 204 and no body.
- All three share one path, so a client needs a single endpoint URL.
- The offer request has `sdp`, `type`, `pc_id`, and `restart_pc`; the offer response has `sdp`,
  `type`, and `pc_id`; the candidate request has `pc_id` and `candidates`; the hang-up request
  requires `pc_id`.
- Every reference resolves to a schema in the contract.

## The Conformance Fixtures

`contracts/conformance/signaling.json` holds 27 fixtures for contract version `2.3.0`. Every
client runs them, and the server's tests check them against `WebRtcAudioCallEndpoint`'s JSON types,
the endpoint itself, and `AudioCallProblem`.

| Kind | Count | Members | A client checks |
| --- | --- | --- | --- |
| `request` | 6 | `operation`, `endpoint`, `input`, `expectedMethod`, `expectedBody`, `responseStatus`, `responseBody`, `expectedResult`; for a refused request, `responseContentType` and `expectedReason` | Calling the operation with `input` sends `expectedMethod` and `expectedBody` to `endpoint`, and returns `expectedResult` from the canned response, or throws an error with reason `expectedReason` and status `responseStatus`. |
| `refusal` | 21 | `status`, `contentType`, `body`, `expectedReason` | The response becomes an error with reason `expectedReason` and the same status. |

The request fixtures cover a new call, a renegotiation at `/calls/offer`, a `restart_pc` offer,
trickled candidates, a hang-up, and a hang-up of an unknown call (404 `unknown_call`). The refusal fixtures cover the nineteen reasons, plus two that must give
`unexpected_response` (an unknown reason and an HTML error page), which the server's test skips.

In TypeScript, `conformance.mjs` runs them against the built package: `errorFromResponse` for the
refusals, and `sendOffer`, `sendCandidates`, or `hangUp` with a fake `fetch` for the requests. A fixture of
any other kind fails the run.

## Add A Language

A new client needs four pieces:

1. **A generator over the IR.** Read `RealtimeMediaSdkIr` (through `OpenApiContractReader`) and
   write the models and the three operations, as `TypeScriptSdkGenerator` does. Wire it into the
   `--target` switch in `HPD-RealtimeMedia.SDK.Generator/Program.cs`.
2. **A hand-written runtime.** The HTTP half (send the JSON, accept only the success status, turn
   a refusal into a typed error) and, if the language has WebRTC, the call itself. In TypeScript
   these are `src/http.ts` and `src/call.ts`.
3. **A conformance runner** over `contracts/conformance/signaling.json`, like `conformance.mjs`,
   that drives the generated operations and the error mapping.
4. **A drift test**, like `TypeScriptClient_IsUpToDateWithTheContract`, that fails when the
   committed client differs from a fresh generation.

## Pitfalls

- **Editing generated files.** Files under `src/generated` carry a "Do not edit" header, and the
  next generation replaces them. Change the server, then regenerate.
- **Updating the contract on `net10.0`.** The committed contract comes from `net11.0`; pass
  `-f net11.0` when you rewrite it.
- **A changed reason list.** Adding an `AudioCallFailure` value changes the contract, the
  generated `AudioCallFailure` type, and the refusal fixtures. The server's refusal test
  expects one fixture per reason.

## Next

- [Signaling API](/reference/signaling-api): the operations the contract describes.
- [TypeScript Client API](/reference/typescript-client-api): what the TypeScript generation
  produces.
- [Clients](/clients/): how the clients and the endpoint fit together.
