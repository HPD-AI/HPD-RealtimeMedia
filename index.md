---
layout: page
sidebar: false
outline: false
pageClass: hpd-home-page
title: HPD-RealtimeMedia
titleTemplate: WebRTC audio for .NET
---

<div class="hpd-home">

<section class="hpd-hero">
  <div class="hpd-wrap hpd-hero__grid">
    <div class="hpd-hero__copy">
      <div class="hpd-hero__identity">
        <span class="hpd-symbol" aria-hidden="true">
          <svg viewBox="0 0 64 64" fill="none" stroke="#A8262B" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"><path d="M9 32h8m30 0h8"/><path d="M21 25v14M28 16v32M35 23v18M42 12v40" stroke="#ED7F82"/><circle cx="12" cy="32" r="4" fill="#FFF8F8"/><circle cx="52" cy="32" r="4" fill="#FFF8F8"/></svg>
        </span>
        <span>HPD-RealtimeMedia</span>
      </div>
      <p class="hpd-eyebrow">Documentation<span class="sep">·</span>WebRTC audio for .NET</p>
      <h1>Voice calls, straight into .NET.</h1>
      <p class="hpd-hero__lead">
        Answer a browser's call in about 25 lines. PCM in, PCM out, with no native WebRTC
        stack and no media server in between.
      </p>
      <div class="hpd-hero__actions">
        <a class="hpd-button" href="./getting-started/">Answer your first call <span aria-hidden="true">→</span></a>
        <a class="hpd-text-link" href="./concepts/how-a-call-works">How a call works <span aria-hidden="true">→</span></a>
      </div>
      <p class="hpd-facts"><span>No media server</span><span>Opus bundled</span><span>Native AOT</span><span>Browser client</span></p>
    </div>
    <div class="hpd-hero__visual">
      <div class="hpd-pv" aria-hidden="true">
        <div class="hpd-ide">
          <div class="hpd-ide__bar"><span class="hpd-ide__dots"><i></i><i></i><i></i></span><b>Program.cs</b><span>Run</span></div>
          <pre class="hpd-ide__code"><code><span class="kw">var</span> calls = <span class="kw">new</span> <span class="ty">AudioCallHost</span>(<span class="kw">async</span> (call, ct) =&gt;
{
    <span class="kw">while</span> (<span class="kw">await</span> call.InboundAudio!.<span class="fn">ReadAsync</span>()
           <span class="kw">is</span> { HasFrame: <span class="kw">true</span> } read)
        call.OutboundAudio!.<span class="fn">TryWrite</span>(read.Frame);
});
<span class="kw">var</span> webrtc = <span class="kw">new</span> <span class="ty">WebRtcAudioCallEndpoint</span>(
    calls, <span class="ty">RealtimeMediaDefaults</span>.WebRtc);
app.<span class="fn">MapWebRtcAudioCalls</span>(webrtc);</code></pre>
          <div class="hpd-ide__run">
            <div class="hpd-ide__label">Call pc_7c2e…0265</div>
            <ol class="hpd-ide__events">
              <li><b>Offer</b><span>POST /offer</span><em>answered</em></li>
              <li><b>ICE</b><span>host pair</span><em>connected</em></li>
              <li><b>DTLS-SRTP</b><span>keys agreed</span><em>AES-GCM</em></li>
              <li class="ok"><b>Audio</b><span>Opus 48 kHz</span><em>flowing</em></li>
              <li class="ok"><b>ICE restart</b><span>same call</span><em>0 lost</em></li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="hpd-feature hpd-feature--alt">
  <div class="hpd-wrap hpd-feature__grid">
    <div class="hpd-feature__copy">
      <p class="hpd-eyebrow">Your code</p>
      <h2>One handler per call. <span class="hpd-quiet">Frames in, frames out.</span></h2>
      <p>
        Each call runs your handler once. Read decoded PCM from <code>InboundAudio</code>, write PCM
        to <code>OutboundAudio</code>, and return to hang up. Codecs, encryption, and packet timing
        never reach your code.
      </p>
      <a class="hpd-text-link" href="./concepts/audio-frames">Audio frames <span aria-hidden="true">→</span></a>
    </div>
    <div class="hpd-feature__visual">
      <div class="rtm-frames" role="img" aria-label="Audio frames arrive from the browser's microphone through InboundAudio into your handler, and leave through OutboundAudio to the browser's speaker.">
        <div class="rtm-frames__end rtm-frames__end--in"><b>Browser</b><span>microphone</span></div>
        <div class="rtm-flow rtm-flow--in"><span class="rtm-flow__name">InboundAudio →</span><div class="rtm-lane"><i></i><i></i><i></i><i></i></div></div>
        <div class="rtm-frames__you"><b>Your handler</b><span>PCM · 20 ms frames</span></div>
        <div class="rtm-frames__end rtm-frames__end--out"><b>Browser</b><span>speaker</span></div>
        <div class="rtm-flow rtm-flow--out"><span class="rtm-flow__name">← OutboundAudio</span><div class="rtm-lane rtm-lane--out"><i></i><i></i><i></i><i></i></div></div>
      </div>
    </div>
  </div>
</section>

<section class="hpd-feature">
  <div class="hpd-wrap hpd-feature__grid hpd-feature__grid--flip">
    <div class="hpd-feature__visual">
      <ol class="rtm-stack" role="img" aria-label="A call connects layer by layer: ICE finds a path, DTLS agrees keys, SRTP encrypts, RTP and RTCP carry packets, and Opus encodes audio.">
        <li><b>ICE · STUN · TURN</b><span>finds a path</span><code>HPD-Media.WebRTC</code></li>
        <li><b>DTLS</b><span>agrees keys</span><code>HPD-Media.Dtls.BouncyCastle</code></li>
        <li><b>SRTP · SRTCP</b><span>encrypts</span><code>HPD-Media.Srtp</code></li>
        <li><b>RTP · RTCP</b><span>carries and reports</span><code>HPD-Media.Rtp</code></li>
        <li><b>Opus · G.711</b><span>encodes audio</span><code>HPD-Audio.Codecs</code></li>
      </ol>
    </div>
    <div class="hpd-feature__copy">
      <p class="hpd-eyebrow">The stack</p>
      <h2>Every layer handled. <span class="hpd-quiet">Every layer still yours.</span></h2>
      <p>
        <code>WebRtcAudioCall</code> puts the whole protocol stack together for you. Underneath, each layer
        is its own package, tested against Chrome and coturn, ready to use on its own when you need to.
      </p>
      <a class="hpd-text-link" href="./concepts/how-a-call-works">How a call works <span aria-hidden="true">→</span></a>
    </div>
  </div>
</section>

<section class="hpd-feature hpd-feature--alt">
  <div class="hpd-wrap hpd-feature__grid">
    <div class="hpd-feature__copy">
      <p class="hpd-eyebrow">Resilience</p>
      <h2>Networks change. <span class="hpd-quiet">The call stays.</span></h2>
      <p>
        When the caller's network shifts, the client restarts ICE under the same call id. HPD moves
        the call to the new path while audio keeps flowing, and no packets are lost in the move.
      </p>
      <a class="hpd-text-link" href="./guides/restart-and-recovery">Restart and recovery <span aria-hidden="true">→</span></a>
    </div>
    <div class="hpd-feature__visual">
      <div class="rtm-restart" role="img" aria-label="Audio packets travel over the first network path, the call switches to a second path, and packets continue with zero lost.">
        <div class="rtm-restart__end"><b>Browser</b></div>
        <div class="rtm-restart__paths">
          <div class="rtm-flow"><span class="rtm-flow__name">Path 1 · :50767</span><div class="rtm-path rtm-path--a"><i></i><i></i><i></i></div></div>
          <div class="rtm-flow"><span class="rtm-flow__name">Path 2 · :56110</span><div class="rtm-path rtm-path--b"><i></i><i></i><i></i></div></div>
        </div>
        <div class="rtm-restart__end"><b>HPD</b></div>
        <p class="rtm-restart__meter"><span>same call id</span><span>lost <b>0</b></span></p>
      </div>
    </div>
  </div>
</section>

<section class="hpd-feature">
  <div class="hpd-wrap hpd-feature__grid hpd-feature__grid--flip">
    <div class="hpd-feature__visual">
      <div class="rtm-client" aria-hidden="true">
        <div class="hpd-ide">
          <div class="hpd-ide__bar"><span class="hpd-ide__dots"><i></i><i></i><i></i></span><b>call.ts</b><span>Browser</span></div>
          <pre class="hpd-ide__code"><code><span class="kw">const</span> call = <span class="kw">await</span> <span class="ty">RealtimeAudioCall</span>.<span class="fn">connect</span>({
  endpoint: <span class="st">'/offer'</span>
});
call.<span class="fn">on</span>(<span class="st">'state'</span>, state =&gt; <span class="fn">show</span>(state));</code></pre>
          <div class="rtm-client__states"><span>new</span><span>connecting</span><span>connected</span></div>
        </div>
      </div>
    </div>
    <div class="hpd-feature__copy">
      <p class="hpd-eyebrow">The browser side</p>
      <h2>Three lines in the browser. <span class="hpd-quiet">The hard parts included.</span></h2>
      <p>
        The client keeps the call id, trickles late candidates, reconnects after a drop, and plays
        the remote audio. A refused call becomes an error carrying the server's reason.
      </p>
      <a class="hpd-text-link" href="./clients/">The browser client <span aria-hidden="true">→</span></a>
    </div>
  </div>
</section>

<section class="hpd-capabilities">
  <div class="hpd-wrap">
    <div class="hpd-section-head">
      <p class="hpd-eyebrow">What comes with it</p>
      <h2>Ready for real calls.</h2>
      <p>Everything a production voice call needs, in packages you can take one at a time.</p>
    </div>
    <div class="hpd-cap-grid">
      <a class="hpd-cap" href="./guides/codecs">
        <div class="hpd-cap__words"><span class="hpd-cap__n">01 · Codecs</span><h3>Opus bundled. G.711 built in.</h3><p>libopus ships with the package, built from the pinned upstream source, so nothing needs installing.</p></div>
        <div class="hpd-cap__footer"><span>Codecs</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
      <a class="hpd-cap" href="./guides/turn-and-relay">
        <div class="hpd-cap__words"><span class="hpd-cap__n">02 · Reach</span><h3>Through strict networks.</h3><p>STUN and TURN, including relay-only calls that keep both sides' addresses private.</p></div>
        <div class="hpd-cap__footer"><span>TURN and relay</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
      <a class="hpd-cap" href="./concepts/securing">
        <div class="hpd-cap__words"><span class="hpd-cap__n">03 · Security</span><h3>Encrypted on every call.</h3><p>DTLS-SRTP with AES-GCM, the peer's certificate checked against its fingerprint.</p></div>
        <div class="hpd-cap__footer"><span>Security</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
      <a class="hpd-cap" href="./guides/call-quality">
        <div class="hpd-cap__words"><span class="hpd-cap__n">04 · Quality</span><h3>Know how the call sounds.</h3><p>Round-trip time, loss, and jitter from RTCP, on the server and in the browser.</p></div>
        <div class="hpd-cap__footer"><span>Call quality</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
      <a class="hpd-cap" href="./guides/native-aot">
        <div class="hpd-cap__words"><span class="hpd-cap__n">05 · Deploy</span><h3>One Native AOT binary.</h3><p>Trim-safe from signaling to codecs, with no reflection and no native WebRTC library.</p></div>
        <div class="hpd-cap__footer"><span>Native AOT</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
      <a class="hpd-cap" href="./clients/">
        <div class="hpd-cap__words"><span class="hpd-cap__n">06 · Clients</span><h3>One contract, every client.</h3><p>Clients are generated from the server's OpenAPI contract, in the JSON shape of pipecat's SmallWebRTC signaling.</p></div>
        <div class="hpd-cap__footer"><span>Clients</span><span class="hpd-circle-arrow" aria-hidden="true">↗</span></div>
      </a>
    </div>
  </div>
</section>

<section class="hpd-dark">
  <div class="hpd-wrap">
    <p class="hpd-eyebrow">The first hour</p>
    <h2>One call first. <span class="hpd-quiet">Then the rest of the system.</span></h2>
    <div class="hpd-dark__body">
      <div>
        <p>
          Answer a call, place one from the browser, then add relays, recovery, and a single
          deployable binary, one short page at a time.
        </p>
        <a class="hpd-button hpd-button--light" href="./getting-started/">Open Getting Started <span aria-hidden="true">→</span></a>
      </div>
      <ol class="hpd-steps">
        <li><a href="./getting-started/answer-a-browser-call"><span class="n">01</span>Answer A Browser Call<span class="go">→</span></a></li>
        <li><a href="./getting-started/call-from-the-browser"><span class="n">02</span>Call From The Browser<span class="go">→</span></a></li>
        <li><a href="./getting-started/work-with-audio"><span class="n">03</span>Work With Audio<span class="go">→</span></a></li>
        <li><a href="./guides/turn-and-relay"><span class="n">04</span>Add TURN<span class="go">→</span></a></li>
        <li><a href="./guides/restart-and-recovery"><span class="n">05</span>Restart And Recovery<span class="go">→</span></a></li>
        <li><a href="./guides/native-aot"><span class="n">06</span>Deploy With Native AOT<span class="go">→</span></a></li>
      </ol>
    </div>
  </div>
</section>

<section class="hpd-closing">
  <div class="hpd-wrap">
    <h2>Your app, on the call.<br><span class="hpd-quiet">Start with one handler.</span></h2>
    <div class="hpd-closing__actions">
      <a class="hpd-button" href="./getting-started/">Answer your first call <span aria-hidden="true">→</span></a>
      <a class="hpd-text-link" href="./reference/">Browse the reference <span aria-hidden="true">→</span></a>
    </div>
  </div>
</section>

</div>
