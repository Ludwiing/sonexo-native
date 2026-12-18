## Sonexo Native 0.5.5

Windows and Linux x64 update from 0.4.x and 0.5.x with **⋯ → Updates**. On a Mac with Apple silicon, **⋯ → Updates** finds the new ZIP; unzip it and replace the whole Sonexo.app. `Sonexo-Native-0.5.5-macOS-Universal.zip` is the same Apple silicon build under the name 0.4.x looks for. Intel Macs are not supported: keep 0.4.12 on them.

### GitHub sync
- **Nothing to set up.** Continue with GitHub is all it takes: Sonexo finds or creates a secret gist called *Sonexo Native library* and keeps your library there, with no repository or installation. Accounts that already use a private repository keep it.
- **Encrypted end to end.** The library is sealed with AES-128-GCM before it leaves the computer, so not even someone with the gist's link can read it. The key stays in the system keychain.
- **Link code.** On each new computer, type once the code shown in **My profile → Link code** on a computer that is already linked. Sign in with GitHub again to accept the new Gists permission.

### Listening
- **More songs find their video.** Sonexo recognizes the way videos are usually titled on YouTube, such as *Song (feat. Guest) | Official Music Video | Artist*, when the artist is credited in the title or owns the channel. Live takes, covers, remixes, reactions and videos with another guest are still skipped.

The macOS build uses an ad hoc signature without Apple notarization. Gatekeeper may block it until you allow it in System Settings.
