# HPD-RealtimeMedia

HPD-RealtimeMedia is a WebRTC audio stack for .NET with no native WebRTC library and no media
server. Answer a browser's call, get PCM frames in and out, and deploy it as one Native AOT
binary.

```csharp
await using var calls = new AudioCallHost(async (call, ct) =>
{
    await call.WaitForConnectedAsync(ct);
    while (await call.InboundAudio!.ReadAsync() is { HasFrame: true } read)
    {
        call.OutboundAudio!.TryWrite(read.Frame); // echo
    }
});
await using var webrtc = new WebRtcAudioCallEndpoint(calls, RealtimeMediaDefaults.WebRtc);

app.MapWebRtcAudioCalls(webrtc);
```

This repository is the documentation site. The code lives in
[HPD-AI-Framework](https://github.com/HPD-AI/HPD-AI-Framework) under
`dotnet/shared/src/HPD-RealtimeMedia`, vendored here at `vendor/HPD-AI-Framework`.

## Run the site

```bash
npm install
npm run dev
```

`npm run build` writes the static site to `.site-dist`, which the Pages workflow deploys.
