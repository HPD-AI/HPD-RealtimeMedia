# Native libopus

What the `HPD-Audio.Codecs.Opus.Native` package carries, how its libraries are built, how `HPD-Audio.Codecs.Opus` finds them, and the license they come under. This page is for developers deploying Opus calls and for anyone auditing the native code they ship.

| Runtime identifier | File in the package | Platform |
| --- | --- | --- |
| `osx-arm64` | `runtimes/osx-arm64/native/libopus.dylib` | macOS on Apple silicon |
| `osx-x64` | `runtimes/osx-x64/native/libopus.dylib` | macOS on Intel |
| `linux-x64` | `runtimes/linux-x64/native/libopus.so` | Linux x64 (glibc) |
| `linux-arm64` | `runtimes/linux-arm64/native/libopus.so` | Linux arm64 (glibc) |
| `win-x64` | `runtimes/win-x64/native/opus.dll` | Windows x64 |

Every file is libopus 1.5.2, built unmodified from the upstream release. `HPD-RealtimeMedia` references the package, so an app that installs `HPD-RealtimeMedia` gets it. On a platform outside this table, the Opus entry in `RealtimeMediaDefaults.Codecs` is unavailable, so calls offer and accept PCMU alone, and `RealtimeMediaDefaults.OpusVersion` is null.

## What The Package Contains

The package carries native files only; it has no assembly.

| Path | Contents |
| --- | --- |
| `runtimes/<rid>/native/` | One shared library per runtime identifier, from the table above. |
| `libopus-manifest.json` | The source, its digest, the build configuration, and each library's digest and compiler. See [The Manifest](#the-manifest). |
| `opus-COPYING.txt` | libopus's license, copied from the source tarball's `COPYING`. |
| `THIRD-PARTY-NOTICES.md` | The notice for libopus. |

A build for one runtime identifier, such as a Native AOT publish, puts that identifier's library in the application folder. Otherwise the libraries stay under `runtimes/<rid>/native/`. A project that references the package's project directly gets the `runtimes/` folder copied into its output. [How The Library Is Found](#how-the-library-is-found) covers both layouts.

## The Source

The build script, `pack/prepare-libopus.cs`, pins one upstream tarball:

| Item | Value |
| --- | --- |
| Version | `1.5.2` |
| URL | `https://downloads.xiph.org/releases/opus/opus-1.5.2.tar.gz` |
| SHA-256 | `65c1d2f78b9f2fb20082c38cbe47c951ad5839345876e46941612ee87f9a7ce1` |

The script downloads the tarball, checks its SHA-256, and stops with `SHA-256 mismatch` if it differs. A tarball already downloaded is reused only when its digest matches.

## The Build Configuration

The libraries are compiled with the host's C compiler from the source lists in the tarball's own `.mk` files, with the sources and defines of upstream's `Makefile.unix`. No CMake or autotools are involved.

| Setting | Value |
| --- | --- |
| Sources | `SILK_SOURCES` and `SILK_SOURCES_FLOAT` from `silk_sources.mk`; `CELT_SOURCES` from `celt_sources.mk`; `OPUS_SOURCES` and `OPUS_SOURCES_FLOAT` from `opus_sources.mk` |
| Defines | `OPUS_BUILD`, `USE_ALLOCA`, `HAVE_LRINT`, `HAVE_LRINTF`, `PACKAGE_VERSION="1.5.2"`; `DLL_EXPORT` with MSVC |
| Include paths | `include`, `silk`, `celt`, `silk/float` |
| Arithmetic | Floating point |
| Optimization | `-O2` (`/O2` with MSVC) |
| SIMD | None. Upstream's runtime-dispatched SSE, AVX, and NEON paths are left out. |
| Clang and GCC flags | `-fPIC`, `-fvisibility=hidden`, and `-ffile-prefix-map`, which removes build paths from the binary |
| MSVC flags | `/MD` |

### Per Platform

| Runtime identifier | Compiler | Target flags | Link |
| --- | --- | --- | --- |
| `osx-arm64` | `clang` | `-arch arm64 -mmacosx-version-min=11.0` | `-dynamiclib`, install name `@rpath/libopus.dylib`, `-Wl,-dead_strip` |
| `osx-x64` | `clang` | `-arch x86_64 -mmacosx-version-min=10.15` | as `osx-arm64` |
| `linux-x64`, `linux-arm64` | `cc` | none | `-shared`, soname `libopus.so.0`, `-Wl,--as-needed`, `-Wl,--gc-sections` |
| `win-x64` | `cl` | none | `/LD /MD`, `/link /OPT:REF` |

A Mac builds both macOS libraries. Linux and Windows each build their own runtime identifier, on that platform. The Linux file is named `libopus.so` and carries the soname `libopus.so.0`.

### Checks

For each library the host can load, the script loads it, checks that `opus_get_version_string` returns `libopus 1.5.2`, and checks that `opus_encoder_create`, `opus_encode`, `opus_encoder_ctl`, `opus_decoder_create`, and `opus_decode` are exported. A library built for another runtime identifier, such as `osx-x64` on an arm64 Mac, is not loaded; the script prints that the platform that runs it checks it.

## The Manifest

`libopus-manifest.json` records what was built:

| Field | Value |
| --- | --- |
| `version` | `1.5.2` |
| `source` | The tarball URL. |
| `sourceSha256` | The tarball's SHA-256. |
| `configuration` | `Makefile.unix sources and defines: floating point, USE_ALLOCA, HAVE_LRINT(F); -O2; no SIMD runtime dispatch` |
| `runtimes` | One object per runtime identifier, sorted by name. |
| `runtimes.<rid>.file` | The library's path in the package, such as `runtimes/osx-arm64/native/libopus.dylib`. |
| `runtimes.<rid>.sha256` | The library's SHA-256. |
| `runtimes.<rid>.compiler` | The first line of the compiler's version output. |

Runs on different platforms into the same output folder merge into one manifest. A manifest written for another libopus version stops the script; delete it to stage a new version.

## Required Runtime Identifiers

The package project lists five required runtime identifiers in `OpusRequiredRuntimes`: `osx-arm64`, `osx-x64`, `linux-x64`, `linux-arm64`, and `win-x64`. Packing fails until every one is staged, with an error that names the missing ones:

```text:no-line-numbers
libopus is not staged for: <rids>. Run pack/prepare-libopus.cs on each platform into obj/OpusPack before packing HPD-Audio.Codecs.Opus.Native.
```

## How The Library Is Found

`HPD-Audio.Codecs.Opus` loads libopus at run time, in `LibOpusCodecProviderFactory.TryCreate`. `RealtimeMediaDefaults` calls it with no options, once per process: when a call that lists the defaults' Opus first writes its description, or when `OpusVersion` is first read. Reading `RealtimeMediaDefaults.WebRtc` or `RealtimeMediaDefaults.Codecs` does not call it. It tries, in order:

1. **`LibOpusOptions.LibraryPath`**, when set. If that file does not load, creation fails with `libopus could not be loaded from '<path>'.` and no other location is tried.
2. **The bundled file under the application folder**: `runtimes/<rid>/native/` below `AppContext.BaseDirectory`, where `<rid>` is the running platform's runtime identifier and the file is `libopus.dylib`, `libopus.so`, or `opus.dll`.
3. **The name `opus` through the application's native library probing**, which finds a package's native assets where the build put them, such as the application folder of a runtime-specific build or beside a Native AOT executable.
4. **A system libopus**, by the names `opus`, `libopus.so.0`, `libopus.0.dylib`, `libopus.dylib`, and `opus.dll`.

When nothing loads, `TryCreate` returns false with `libopus was not found: reference HPD-Audio.Codecs.Opus.Native, install libopus, or set LibOpusOptions.LibraryPath.` A library that loads but lacks the libopus entry points is refused with `The loaded library is not libopus`.

To check which library loaded, print `RealtimeMediaDefaults.OpusVersion`:

```csharp
Console.WriteLine(RealtimeMediaDefaults.OpusVersion ?? "libopus not loaded; offering PCMU");
```

To use another libopus build, see [Use Another libopus Build](/guides/codecs#use-another-libopus-build).

## Licensing

libopus is distributed under the three-clause BSD license, copyright Xiph.Org Foundation, Skype Limited, Octasic, Jean-Marc Valin, Timothy B. Terriberry, CSIRO, Gregory Maxwell, Mark Borgerding, and Erik de Castro Lopo. The package carries the license text as `opus-COPYING.txt` and a notice as `THIRD-PARTY-NOTICES.md`.

Opus is covered by royalty-free patent licenses; see [opus-codec.org/license](https://opus-codec.org/license/).

## Rebuilding

Run the script from the package folder, `src/HPD-Audio.Codecs.Opus.Native`:

```bash
dotnet run --file pack/prepare-libopus.cs -- --output-root obj/OpusPack
```

| Argument | Effect |
| --- | --- |
| `--output-root <path>` | Required. Where `runtimes/`, the manifest, and the license are written; packing reads `obj/OpusPack`. |
| `--rid <rid>` | A runtime identifier to build. Repeat for several. Without it, a Mac builds `osx-arm64` and `osx-x64`, and other hosts build their own runtime identifier. |
| `--cc <compiler>` | The C compiler. Defaults to `clang` on macOS, `cc` on Linux, and `cl` on Windows. |

On Windows, run it from a Visual Studio developer prompt so `cl` is on the path. Run it on each platform into the same output folder, then pack. See [Development](/development/) for the repository workflow.

## Related

- [Codecs](/guides/codecs): Opus and G.711, codec order, and another libopus.
- [Native AOT](/guides/native-aot): where the library lands in a published app.
- [Packages](/reference/): where `HPD-Audio.Codecs.Opus.Native` sits in the graph.
- [Compatibility](/reference/compatibility): which platforms were verified.
