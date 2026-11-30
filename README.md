# HPD-RealtimeMedia

HPD-RealtimeMedia is a WebRTC audio stack for .NET with no native WebRTC library and no media
server. Answer a browser call, a carrier phone call, or a SIP trunk call with one handler, get
PCM frames in and out, and deploy it as one Native AOT binary.

```csharp
builder.Services.AddAudioCalls(async (AudioCall call, CancellationToken ct) =>
{
    await foreach (AudioFrame frame in call.ReadAudioAsync(ct))
    {
        call.OutboundAudio.TryWrite(frame); // echo
    }
})
.AddWebRtc();

var app = builder.Build();
app.MapAudioCalls();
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
