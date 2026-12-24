<p align="center"><img src="ui/icon-180.png" width="96" alt=""></p>
<h1 align="center">FileDrop</h1>
<p align="center">Drop files and text between your own Windows PCs and your phone.</p>
<p align="center"><a href="https://github.com/LostGate/filedrop/releases/latest"><b>Download for Windows</b></a> · <a href="README.tr.md">Türkçe</a></p>

<p align="center"><img src="docs/demo.webp" width="640" alt="A photo is dragged to the top of the screen, a black panel opens, and the photo goes into the phone"></p>

Drag a file toward the top right of your desktop and a small panel opens. Drop it on a device and it's on its way. When something arrives, drag it from the panel to wherever you want it.

- **Works from anywhere.** Your devices find each other through [Tailscale](https://tailscale.com), so they don't have to be on the same Wi-Fi and there are no pairing codes.
- **Only your devices.** Connections are encrypted and only devices on your own Tailscale account can reach FileDrop. No file goes through a FileDrop server, because there isn't one.
- **No app store.** The phone uses a web app you add to its home screen, with notifications.
- **Opens in place.** Photos, videos, audio, PDFs and text files open on the phone without saving them first.
- **English and Turkish**, chosen by your system language.

<p align="center"><img src="docs/panel.png" alt="The panel on Windows: received files, adding a phone, settings"></p>

## Get started

You need Windows 10 or 11 and a free Tailscale account.

1. Download the setup file from [Releases](https://github.com/LostGate/filedrop/releases/latest) and run it. It isn't code-signed, so Windows SmartScreen may warn you: choose **More info > Run anyway**.
2. Open FileDrop. If Tailscale is missing, turned off or needs a permission, the panel tells you what to do next.
3. **Phone:** install Tailscale on it and sign in to the same account. On the PC, open **Settings > Add a phone** and scan the code. Then tap **Share > Add to Home Screen**, open FileDrop from the home screen and turn on notifications.
4. **Another PC:** install Tailscale and FileDrop there too.

The phone side is made for and used on iPhone. It should also work in Chrome on Android, but that hasn't been tested. There is no macOS or Linux version.

<p align="center"><img src="docs/phone.png" width="560" alt="The phone app: received files, and a note opened in place"></p>

## Using it

| | |
| --- | --- |
| Open the panel | Move the mouse to the top right corner of the desktop, or click the tray icon. It stays closed while an app covers that corner. |
| Send a file | Drag it toward the top right and drop it on a device. You can also click a device to pick files, or paste with `Ctrl+V`. |
| Send text or a link | Type it in the box, then choose a device. |
| Send from Explorer | Right-click the file, then **Send to > FileDrop - device**. On Windows 11 this is under **Show more options**. |
| Take a received file | Drag it from the panel to the desktop, a folder or another app. A copy stays in `Downloads\FileDrop`. |

Things to know:

- Files sent to a phone wait on the sending PC until the phone picks them up, so that PC has to be on. They are deleted after 7 days.
- Folders can't be sent. Zip them first.

<details>
<summary>Send from the iPhone share menu</summary>

Create a shortcut in the Shortcuts app:

1. In its details, turn on **Show in Share Sheet**.
2. Add **Repeat with Each**, with Shortcut Input as the input.
3. Inside it, add **Get Contents of URL**:
   - URL: `https://<your-pc-address>:8474/api/upload` (the address is under **Settings > Add a phone**)
   - Method: POST
   - Request Body: Form
   - New field: File, key `dosya`, value Repeat Item

</details>

## Privacy and security

- The app listens only on `127.0.0.1`. `tailscale serve` makes it available to your own tailnet over HTTPS, never to the public internet.
- Every request is checked for its address, its origin and the device that sent it.
- Phone notifications travel through Apple, Google or Mozilla as an empty signal. File names and text are never in them; the phone asks your PC directly what arrived.
- Once a day the app asks GitHub whether there is a new version. You decide when to install it, and it only installs if its signature matches. There is no other tracking or telemetry.

Found a security problem? Please open an issue without the details and ask for a private contact.

## Build it yourself

You need Node, Rust and Visual Studio Build Tools.

```
npm install
npm test
npm run dev                      # quit the installed copy first
npm run dev -- -- -- --deneme    # try it without opening it to other devices
npx tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

The setup file ends up in `src-tauri/target/release/bundle/nsis`. The app is Rust with [Tauri 2](https://tauri.app) and plain JavaScript, with no front-end framework or build step. [README.tr.md](README.tr.md) lists what each file does. Code comments are in Turkish; issues and pull requests in English or Turkish are welcome. To add a language, add a dictionary to `ui/i18n.js`.

To uninstall completely, also run `tailscale serve --https=8474 off`.

## License

[MIT](LICENSE). The PDF viewer is Mozilla's [pdf.js](https://github.com/mozilla/pdf.js), included unmodified under Apache-2.0 ([license](ui/pdf/LICENSE)). FileDrop is inspired by [PairDrop](https://github.com/schlagmichdoch/PairDrop) but shares no code with it, and it isn't affiliated with Tailscale.
