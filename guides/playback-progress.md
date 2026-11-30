# Playback Progress

This guide tells what the other party of a call has actually heard of your audio: how much has played, marks that say when a point in the audio has played, the cut of a clear, and the changes as they happen. It is for developers building voice agents that must know where they were interrupted.

## When To Use This

A voice agent that is interrupted needs to know what the caller heard, so it can cut its own transcript at the right word and pick up from there. `AudioCall.Playback` reports it on every route, with an accuracy that depends on the route. [Play Audio](/guides/play-audio) covers playing and clearing.

## The Playback Timeline

`call.Playback` is an `AudioCallPlayback`:

| Member | What it gives |
| --- | --- |
| `Played` | The audio played since the call opened its outbound path: the playback timeline. |
| `Queued` | Audio written but not yet played: queued locally, or sent and not yet confirmed. |
| `Accuracy` | How the call knows what played: `Sent` or `CarrierConfirmed`. |
| `Mark(name)` | Places a mark at the current end of the queued audio. |
| `ReadEventsAsync` | Streams playback changes until the call closes. |
| `DroppedEvents` | Events readers lost because they fell behind. |

The timeline starts at zero when the call opens its outbound path, on connect or for SIP early media. It counts only the call's own audio as it is sent or confirmed. Silence a call sends on its own to keep media flowing (idle fill) does not count. A clear drops the queued audio, and the timeline continues from where the clear cut it off.

DTMF follows the audio path. A carrier call's digits are tones queued behind the audio, so they count. An RTP call's digits, whether RFC 4733 events or in-band tones, take packet-time slots of their own and do not count.

## Accuracy By Route

| Route | `Accuracy` | `Played` means | A mark is reached | A clear's `PlayedAt` |
| --- | --- | --- | --- | --- |
| Twilio | `CarrierConfirmed` | What Twilio confirmed it played, by echoing a mark. The call sends a mark after every 200 ms of audio, so `Played` lags the true position by at most about 200 ms. | When Twilio echoes the carrier mark sent at its position. | The last confirmed position plus the time played since by the call's estimate, at most what was sent. |
| SIP, WebRTC | `Sent` | The audio the paced sender handed to the network. The far end's network and jitter buffer, typically 40-200 ms, are not visible, so the listener hears it somewhat later. | When the packet that holds its position is sent. | The exact position sent. |
| A carrier without marks | `Sent` | What was sent. | When its audio is sent. | What was sent. |

`Sent` is the time audio left this server, not an estimate of when the far end played it.

## Mark Sentences And Find What Was Heard

This class writes each sentence's audio, places a mark at its end, and, after a barge-in, returns the sentences the caller heard in full:

```csharp
using HPD.Audio.Calls;
using HPD.Audio.Primitives;

public sealed class Speaker(AudioCall call)
{
    // Writes each sentence's audio (already in the call's format) and marks where it ends.
    // Returns the sentences the caller heard in full, even when a barge-in cancels and clears.
    public async Task<List<string>> SpeakAsync(IReadOnlyList<(string Text, IAudioSource Audio)> sentences, CancellationToken stop)
    {
        var marks = new List<AudioPlaybackMark>();
        try
        {
            foreach ((string text, IAudioSource audio) in sentences)
            {
                while (await audio.ReadAsync(stop) is { HasFrame: true } read)
                {
                    await call.OutboundAudio.WriteAsync(read.Frame, stop); // waits while the queue is full
                }

                marks.Add(call.Playback.Mark(text));
            }
        }
        catch (OperationCanceledException)
        {
            // Barge-in: the caller of BargeInAsync cancelled `stop` and cleared the queue.
        }

        var heard = new List<string>();
        foreach (AudioPlaybackMark mark in marks)
        {
            // Played, Cleared, or CallEnded; never faults.
            if (await mark.Reached == AudioPlaybackMarkOutcome.Played)
            {
                heard.Add(mark.Name!);
            }
        }

        return heard;
    }

    public async Task<AudioPlaybackClear> BargeInAsync(CancellationTokenSource speaking)
    {
        await speaking.CancelAsync();
        return await call.ClearOutboundAudioAsync();
    }

    public async Task LogAsync(CancellationToken ct)
    {
        await foreach (AudioPlaybackEvent change in call.Playback.ReadEventsAsync(ct))
        {
            Console.WriteLine($"{change.Kind} at {change.Position} (played {call.Playback.Played}, queued {call.Playback.Queued})");
        }
    }
}
```

A mark resolves through `Reached`, in the order of the marks' positions:

| `AudioPlaybackMarkOutcome` | Meaning |
| --- | --- |
| `Played` | Everything written before the mark has played. A mark placed with nothing queued resolves at once. |
| `Cleared` | A clear dropped the audio before it, or the call replaced its outbound path first. |
| `CallEnded` | The call ended first, or the mark was placed after it ended. |

`Reached` never faults or cancels. Its `Name` stays in your process; it is not sent to the peer. At most 256 marks (`AudioCallPlayback.MaxPendingMarks`) may wait at once; another throws `InvalidOperationException`. Each mark allocates once; tracking allocates nothing per frame.

## Read The Changes

`ReadEventsAsync` yields one `AudioPlaybackEvent` per change, never per frame, with its `Kind` and `Position`:

| `AudioPlaybackEventKind` | When | Also set |
| --- | --- | --- |
| `Started` | Audio began after silence. | |
| `MarkReached` | A mark's audio played. | `Mark` |
| `Cleared` | A clear dropped the queued audio. | `Clear`, the cut |
| `Drained` | Everything written has played, and the audio stopped. | |

Any number of readers may read at once, each from the moment it starts. Each reader holds up to 128 unread events; beyond that its oldest is dropped and counted in `DroppedEvents`. A reader that starts after the call closed ends at once.

## The Clear Cut

`ClearOutboundAudioAsync` returns an `AudioPlaybackClear`: `PlayedAt`, the position on the timeline where the listener stopped hearing, and `Discarded`, the audio written but dropped. Every pending mark resolves as `Cleared`, a running `PlayAsync` returns `Cleared`, and a `Cleared` event carries the same cut.

## Pitfalls

### Marks Resolve At Once

The mark was placed with nothing queued: everything before it had already played. Place the mark right after writing the audio it follows.

### Played Is Behind What The Caller Hears

On a Twilio call, `Played` moves on each echo, so it can trail by about 200 ms. Use marks for the exact point.

### Played Is Ahead Of What The Caller Hears

On SIP and WebRTC, `Played` is send time; the far end plays it later. Allow for the far end's buffer when timing speech to the millisecond.

## Next

- [Play Audio](/guides/play-audio): play files, tones, and samples, and stop on barge-in.
- [AudioCall](/reference/audio-call): every member of the call.
- [Choose A Route](/guides/choose-a-route): the routes and what each carries.
