import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'

const root = fileURLToPath(new URL('..', import.meta.url))

// The site's structure. Only pages that exist are listed, so the sidebar grows as pages are written.
const plan = [
  ['Start Here', [
    ['Getting Started', 'getting-started/index'],
    ['Answer A Browser Call', 'getting-started/answer-a-browser-call'],
    ['Call From The Browser', 'getting-started/call-from-the-browser'],
    ['Work With Audio', 'getting-started/work-with-audio'],
    ['Answer A Phone Call', 'getting-started/answer-a-phone-call'],
    ['Answer A SIP Trunk', 'getting-started/answer-a-sip-trunk'],
    ['Place A Phone Call', 'getting-started/place-a-phone-call'],
    ['Join A LiveKit Room', 'getting-started/join-a-livekit-room'],
    ['Troubleshooting', 'getting-started/troubleshooting']
  ]],
  ['Concepts', [
    ['How A Call Works', 'concepts/how-a-call-works'],
    ['Call Model', 'concepts/call-model'],
    ['Signaling', 'concepts/signaling'],
    ['Connecting', 'concepts/connecting'],
    ['Securing', 'concepts/securing'],
    ['Realtime Networking', 'concepts/realtime-networking'],
    ['Audio Frames', 'concepts/audio-frames'],
    ['Glossary', 'concepts/glossary']
  ]],
  ['Calls', [
    ['Call Options', 'guides/call-options'],
    ['Play Audio', 'guides/play-audio'],
    ['Playback Progress', 'guides/playback-progress'],
    ['Call Identity', 'guides/call-identity'],
    ['Place A Call', 'guides/place-a-call'],
    ['Restart And Recovery', 'guides/restart-and-recovery'],
    ['Failures And Errors', 'guides/failures-and-errors'],
    ['Multiple Endpoints', 'guides/multiple-endpoints'],
    ['DTMF', 'guides/dtmf'],
    ['DTMF Tones And RTP Events', 'guides/dtmf-tones-and-rtp'],
    ['Migrating To 3.0', 'guides/migrating-to-3']
  ]],
  ['Phone Calls', [
    ['Choose A Route', 'guides/choose-a-route'],
    ['Bridge Calls', 'guides/bridge-calls'],
    ['Bridge Audio And Latency', 'guides/bridge-audio-and-latency'],
    ['Outbound Phone Calls', 'guides/outbound-phone-calls'],
    ['Carrier Security', 'guides/carrier-security'],
    ['Answer SIP Calls', 'guides/sip-calls'],
    ['Ring And Answer SIP Calls', 'guides/sip-ring-and-answer'],
    ['Place SIP Calls', 'guides/sip-outbound-calls'],
    ['SIP Transfer And Hold', 'guides/sip-transfer-and-hold'],
    ['SIP Trunk Providers', 'guides/sip-trunk-providers'],
    ['Other SIP Providers', 'guides/sip-other-providers'],
    ['SIP Media', 'guides/sip-media'],
    ['SRTP With SDES', 'guides/srtp-sdes']
  ]],
  ['LiveKit', [
    ['LiveKit Rooms', 'guides/livekit-rooms'],
    ['Phone Calls Through LiveKit SIP', 'guides/livekit-sip'],
    ['LiveKit Server API', 'guides/livekit-server-api']
  ]],
  ['Networks And Deployment', [
    ['Network Scenarios', 'guides/network-scenarios'],
    ['Firewalls And Ports', 'guides/firewalls-and-ports'],
    ['TURN And Relay', 'guides/turn-and-relay'],
    ['ICE-TCP', 'guides/ice-tcp'],
    ['Containers', 'guides/containers'],
    ['Native AOT', 'guides/native-aot']
  ]],
  ['Video', [
    ['Video In Browser Calls', 'guides/video-in-browser-calls'],
    ['Avatars', 'guides/avatars'],
    ['An Agent That Sees', 'guides/agent-that-sees'],
    ['Record Video Calls', 'guides/record-video-calls'],
    ['Send And Receive Video', 'guides/send-and-receive-video'],
    ['Video Codecs And Payload Formats', 'guides/video-codecs-and-payload-formats']
  ]],
  ['Media', [
    ['Codecs', 'guides/codecs'],
    ['Call Quality', 'guides/call-quality'],
    ['Feedback And Congestion Control', 'guides/feedback-and-congestion-control'],
    ['Resample Audio', 'guides/resample-audio'],
    ['Allocation-Free Audio', 'guides/allocation-free-audio']
  ]],
  ['Hosting', [
    ['ASP.NET Core', 'guides/aspnet-core'],
    ['ASP.NET Core Routes', 'guides/aspnet-core-routes'],
    ['Generic Host', 'guides/generic-host'],
    ['Configuration', 'guides/configuration'],
    ['Observability', 'guides/observability'],
    ['Deploy A Phone Service', 'guides/deploy-a-phone-service'],
    ['Other Web Frameworks', 'guides/other-web-frameworks'],
    ['Debugging A Call', 'guides/debugging-a-call']
  ]],
  ['Clients', [
    ['Clients', 'clients/index'],
    ['TypeScript Client', 'clients/typescript/index'],
    ['Pipecat Clients', 'clients/pipecat'],
    ['Generate A Client', 'clients/generate-a-client']
  ]],
  ['Building Blocks', [
    ['Audio Pipeline', 'guides/audio-pipeline'],
    ['ICE Agent', 'guides/ice-agent'],
    ['Data Channels', 'guides/data-channels'],
    ['SDP Negotiation', 'guides/sdp-negotiation'],
    ['SRTP', 'guides/srtp'],
    ['RTP And RTCP', 'guides/rtp-and-rtcp']
  ]],
  ['Development', [['Development', 'development/index']]],
  ['Reference', [
    ['Packages', 'reference/index'],
    ['Call', 'reference/call'],
    ['CallHost', 'reference/call-host'],
    ['ICallDialer', 'reference/call-dialer'],
    ['Hosting Extensions', 'reference/hosting-extensions'],
    ['Configuration Schema', 'reference/configuration-schema'],
    ['Metrics And Events', 'reference/metrics-and-events'],
    ['WebRtcCall', 'reference/webrtc-call'],
    ['WebRtcCallEndpoint', 'reference/webrtc-call-endpoint'],
    ['WebRtcPeerConnection', 'reference/peer-connection'],
    ['RtpTransport', 'reference/rtp-transport'],
    ['CarrierCall', 'reference/carrier-call'],
    ['CarrierCallEndpoint', 'reference/carrier-call-endpoint'],
    ['TwilioCarrier', 'reference/twilio-carrier'],
    ['SipCall', 'reference/sip-call'],
    ['SipEndpoint', 'reference/sip-endpoint'],
    ['SIP Trunks', 'reference/sip-trunks'],
    ['LiveKit Rooms And Calls', 'reference/livekit'],
    ['SipSdpNegotiator', 'reference/sip-sdp-negotiator'],
    ['SipStack', 'reference/sip-stack'],
    ['SipInviteSession', 'reference/sip-invite-session'],
    ['SIP Registration', 'reference/sip-registration'],
    ['SIP DNS', 'reference/sip-dns'],
    ['SIP Digest', 'reference/sip-digest'],
    ['SDES', 'reference/sdes'],
    ['AudioBridge', 'reference/audio-bridge'],
    ['Audio Resampling', 'reference/audio-resampling'],
    ['Video Pipeline', 'reference/video-pipeline'],
    ['Video Primitives', 'reference/video-primitives'],
    ['Video Codecs', 'reference/video-codecs'],
    ['VP8', 'reference/vp8'],
    ['OpenH264', 'reference/openh264'],
    ['RTP Video Payload Formats', 'reference/rtp-video'],
    ['Video SDP Rules', 'reference/video-sdp'],
    ['Failure Reasons', 'reference/failure-reasons'],
    ['Signaling API', 'reference/signaling-api'],
    ['TypeScript Client API', 'reference/typescript-client-api'],
    ['Standards', 'reference/standards'],
    ['Native libopus', 'reference/native-libopus'],
    ['Compatibility', 'reference/compatibility']
  ]],
  ['Changelog', [
    ['Changelog', 'changelog/index'],
    ['Browser Video', 'changelog/2026-12-25-browser-video'],
    ['Video Pipeline', 'changelog/2026-12-24-video-pipeline'],
    ['Video Codecs And Payload Formats', 'changelog/2026-12-22-video-codecs-and-payload-formats'],
    ['TypeScript Client Hangs Up On Page Hide', 'changelog/2026-12-21-typescript-client-page-hide'],
    ['Feedback And Congestion Control', 'changelog/2026-12-20-feedback-and-congestion-control'],
    ['Realtime Media 3.0', 'changelog/2026-12-20-realtime-media-3'],
    ['LiveKit Rooms', 'changelog/2026-12-04-livekit-rooms'],
    ['ICE-TCP And TURN Over TCP/TLS', 'changelog/2026-12-04-ice-tcp-and-turn-over-tcp-tls'],
    ['Bundled Peer Connection', 'changelog/2026-12-04-bundled-peer-connection'],
    ['Data Channels', 'changelog/2026-12-04-data-channels'],
    ['RTP Stream Restarts', 'changelog/2026-11-30-rtp-stream-restarts'],
    ['Developer Experience', 'changelog/2026-11-29-developer-experience'],
    ['SIP Calls', 'changelog/2026-11-29-sip-calls'],
    ['SIP Signaling And STUN', 'changelog/2026-11-29-sip-signaling'],
    ['DTMF, SIP Media, And SDES', 'changelog/2026-11-28-dtmf-sip-media-and-sdes'],
    ['Carrier Calls', 'changelog/2026-11-28-carrier-calls'],
    ['Media Foundations', 'changelog/2026-11-28-media-foundations'],
    ['Hang-Up And Network Fixes', 'changelog/2026-11-28-hang-up-and-network-fixes'],
    ['One Call Model', 'changelog/2026-11-27-call-model']
  ]]
]

const sidebar = plan
  .map(([text, pages]) => ({
    text,
    collapsed: false,
    items: pages
      .filter(([, page]) => existsSync(`${root}${page}.md`))
      .map(([label, page]) => ({ text: label, link: '/' + page.replace(/(^|\/)index$/, '$1') }))
  }))
  .filter(group => group.items.length > 0)

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const base = process.env.GITHUB_ACTIONS && repositoryName ? `/${repositoryName}/` : '/'

export default defineConfig({
  title: 'HPD-RealtimeMedia',
  description: 'WebRTC audio calls for .NET, with no native WebRTC stack and no media server',
  base,
  srcDir: '.',
  srcExclude: ['vendor/**', 'README.md', 'WRITING_GUIDE.md', 'EXAMPLES_GUIDE.md'],
  outDir: './.site-dist',
  cacheDir: './.site-cache',
  cleanUrls: true,
  lastUpdated: true,
  appearance: 'dark',

  themeConfig: {
    logo: { light: '/logo.svg', dark: '/logo-dark.svg', alt: 'HPD-RealtimeMedia' },

    sidebar,

    nav: [
      { text: 'Start', link: '/getting-started/' },
      { text: 'Concepts', link: '/concepts/how-a-call-works' },
      { text: 'Guides', link: '/guides/codecs' },
      { text: 'Clients', link: '/clients/' },
      { text: 'Reference', link: '/reference/' },
      { text: 'Changelog', link: '/changelog/' }
    ],

    outline: {
      level: [2, 3],
      label: 'On this page'
    },

    search: {
      provider: 'local'
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/HPD-AI/hpd-ai-framework' }
    ],

    footer: {
      message: 'WebRTC audio for .NET applications.',
      copyright: 'Copyright © 2026 HPD AI'
    },

    editLink: {
      pattern: 'https://github.com/HPD-AI/HPD-RealtimeMedia/edit/main/:path',
      text: 'Edit this page'
    }
  },

  markdown: {
    theme: {
      light: 'github-light',
      dark: 'github-dark'
    },
    lineNumbers: true
  },

  head: [
    ['link', { rel: 'icon', href: `${base}favicon.svg`, type: 'image/svg+xml' }],
    ['meta', { name: 'theme-color', content: '#e5484d' }],
    ['meta', { property: 'og:title', content: 'HPD-RealtimeMedia' }],
    ['meta', { property: 'og:description', content: 'WebRTC audio calls for .NET, with no native WebRTC stack and no media server' }]
  ]
})
